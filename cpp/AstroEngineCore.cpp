#include "AstroEngineCore.h"
#include "NativePaths.h"
#include "tzdata_generated.h"
#include "sqlite/sqlite3.h"

extern "C" {
#include "libswe/swephexp.h"
}

#ifndef SEFLG_EPHMASK
#define SEFLG_EPHMASK (SEFLG_JPLEPH | SEFLG_SWIEPH | SEFLG_MOSEPH)
#endif

#include <algorithm>
#include <cctype>
#include <cerrno>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <dirent.h>
#include <limits>
#include <mutex>
#include <sstream>
#include <stdexcept>
#include <sys/stat.h>
#include <unistd.h>
#include <unordered_map>
#include <vector>

namespace astro {

namespace {

std::mutex g_ephem_mutex;
std::mutex g_places_mutex;
std::mutex g_user_db_mutex;

sqlite3* g_places_db = nullptr;
sqlite3* g_user_db = nullptr;
std::string g_user_db_dir;
std::string g_user_db_path;
std::string g_active_tx_token;
std::chrono::steady_clock::time_point g_tx_started_at{};
int64_t g_tx_watchdog_ttl_ms = 10000;
uint64_t g_tx_counter = 0;

bool g_has_se1_files = false;
std::string g_ephe_dir;

double norm360(double x) {
  double r = std::fmod(x, 360.0);
  return r < 0.0 ? r + 360.0 : r;
}

double forwardArc(double fromDeg, double toDeg) {
  return norm360(toDeg - fromDeg);
}

bool fileExists(const std::string& path) {
  FILE* f = std::fopen(path.c_str(), "rb");
  if (!f) return false;
  std::fclose(f);
  return true;
}

int getEpheFlag(int reqMode) {
  if (g_has_se1_files) {
    return SEFLG_SWIEPH;
  }
  if (reqMode == 0) {
    throw std::runtime_error("EPHE_FILE_MISSING: SWIEPH_STRICT requested but .se1 files were not found.");
  }
  return SEFLG_MOSEPH;
}

// Evaluate sidereal Ascendant quickly for sensitivity scans (mutex must already be held!)
double evalAscendant(double jdUt1, int epheFlag, double lat, double lon, int hsys) {
  double cusps[13] = {0};
  double ascmc[10] = {0};
  int32 flags = epheFlag | SEFLG_SIDEREAL;
  int rc = swe_houses_ex(jdUt1, flags, lat, lon, hsys, cusps, ascmc);
  if (rc < 0) return std::numeric_limits<double>::quiet_NaN();
  return norm360(ascmc[0]);
}

// Binary search exact JD offset (within [loMin, hiMin]) where floor(func(t) / spanDeg) changes
double bisectBoundaryMinutes(
    double jd0,
    double startMin,
    double endMin,
    int baseBucket,
    double spanDeg,
    bool forward,
    int epheFlag,
    double lat,
    double lon,
    int hsys,
    bool isMoon,
    int ayanCode) {
  (void)ayanCode;
  auto evalDeg = [&](double dtMin) -> double {
    double jd = jd0 + dtMin / 1440.0;
    if (isMoon) {
      double xx[6] = {0};
      char serr[AS_MAXCH] = {0};
      swe_calc_ut(jd, SE_MOON, epheFlag | SEFLG_SIDEREAL | SEFLG_SPEED, xx, serr);
      return norm360(xx[0]);
    }
    return evalAscendant(jd, epheFlag, lat, lon, hsys);
  };

  auto inSameBucket = [&](double dtMin) -> bool {
    double deg = evalDeg(dtMin);
    if (std::isnan(deg)) return true;
    int b = static_cast<int>(std::floor(deg / spanDeg));
    return b == baseBucket;
  };

  // Coarse expansion from 0 to endMin (or startMin for backward)
  double step = std::min(1.0, std::max(0.05, spanDeg * 2.0));
  double prev = 0.0;
  double curr = forward ? step : -step;
  double limit = forward ? endMin : startMin;
  bool found = false;

  for (int i = 0; i < 400; ++i) {
    if ((forward && curr > limit) || (!forward && curr < limit)) {
      curr = limit;
      if (!inSameBucket(curr)) found = true;
      break;
    }
    if (!inSameBucket(curr)) {
      found = true;
      break;
    }
    prev = curr;
    curr = forward ? (curr + step) : (curr - step);
    step = std::min(step * 1.4, 30.0);
  }

  if (!found) {
    return std::abs(limit);
  }

  double lo = forward ? prev : curr;
  double hi = forward ? curr : prev;
  for (int iter = 0; iter < 18; ++iter) {
    double mid = 0.5 * (lo + hi);
    bool same = inSameBucket(mid);
    if (forward) {
      if (same) lo = mid;
      else hi = mid;
    } else {
      if (same) hi = mid;
      else lo = mid;
    }
  }
  return forward ? hi : std::abs(lo);
}

double nearestMarginMinutes(
    double jd0,
    double deg0,
    double spanDeg,
    int maxWindowMin,
    int epheFlag,
    double lat,
    double lon,
    int hsys,
    bool isMoon,
    int ayanCode) {
  int baseBucket = static_cast<int>(std::floor(norm360(deg0) / spanDeg));
  double fwd = bisectBoundaryMinutes(jd0, -maxWindowMin, maxWindowMin, baseBucket, spanDeg, true, epheFlag, lat, lon, hsys, isMoon, ayanCode);
  double bwd = bisectBoundaryMinutes(jd0, -maxWindowMin, maxWindowMin, baseBucket, spanDeg, false, epheFlag, lat, lon, hsys, isMoon, ayanCode);
  return std::min(fwd, bwd);
}

int vargaAscBucket(double deg, int varga) {
  double n = norm360(deg);
  if (varga == 1) {
    return static_cast<int>(std::floor(n / 30.0)) % 12;
  }
  if (varga == 30) {
    int s = static_cast<int>(std::floor(n / 30.0)) % 12;
    double d = std::fmod(n, 30.0);
    bool isOdd = (s % 2 == 0);
    int part = 0;
    if (isOdd) {
      if (d < 5.0) part = 0;
      else if (d < 10.0) part = 1;
      else if (d < 18.0) part = 2;
      else if (d < 25.0) part = 3;
      else part = 4;
    } else {
      if (d < 5.0) part = 0;
      else if (d < 12.0) part = 1;
      else if (d < 20.0) part = 2;
      else if (d < 25.0) part = 3;
      else part = 4;
    }
    return s * 5 + part;
  }
  double span = 30.0 / static_cast<double>(varga);
  return static_cast<int>(std::floor(n / span));
}

double bisectIrregularVargaMinutes(
    double jd0,
    int baseBucket,
    int varga,
    double maxWindowMin,
    bool forward,
    int epheFlag,
    double lat,
    double lon,
    int hsys) {
  auto inSameBucket = [&](double dtMin) -> bool {
    double deg = evalAscendant(jd0 + dtMin / 1440.0, epheFlag, lat, lon, hsys);
    if (std::isnan(deg)) return true;
    return vargaAscBucket(deg, varga) == baseBucket;
  };
  double step = 0.25;
  double prev = 0.0;
  double curr = forward ? step : -step;
  double limit = forward ? maxWindowMin : -maxWindowMin;
  bool found = false;
  for (int i = 0; i < 400; ++i) {
    if ((forward && curr > limit) || (!forward && curr < limit)) {
      curr = limit;
      if (!inSameBucket(curr)) found = true;
      break;
    }
    if (!inSameBucket(curr)) {
      found = true;
      break;
    }
    prev = curr;
    curr = forward ? (curr + step) : (curr - step);
    step = std::min(step * 1.4, 20.0);
  }
  if (!found) return maxWindowMin;
  double lo = forward ? prev : curr;
  double hi = forward ? curr : prev;
  for (int iter = 0; iter < 18; ++iter) {
    double mid = 0.5 * (lo + hi);
    bool same = inSameBucket(mid);
    if (forward) {
      if (same) lo = mid;
      else hi = mid;
    } else {
      if (same) hi = mid;
      else lo = mid;
    }
  }
  return forward ? hi : std::abs(lo);
}

std::string jsonEscape(const std::string& s) {
  std::string out;
  out.reserve(s.size() + 8);
  for (unsigned char c : s) {
    if (c == '\\') out += "\\\\";
    else if (c == '"') out += "\\\"";
    else if (c == '\n') out += "\\n";
    else if (c == '\r') out += "\\r";
    else if (c == '\t') out += "\\t";
    else if (c == '\b') out += "\\b";
    else if (c == '\f') out += "\\f";
    else if (c < 0x20) {
      char buf[8];
      std::snprintf(buf, sizeof(buf), "\\u%04x", c);
      out += buf;
    } else {
      out += static_cast<char>(c);
    }
  }
  return out;
}



void skipWs(const std::string& s, size_t& i) {
  while (i < s.size() && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r')) ++i;
}

std::string parseJsonStringLiteral(const std::string& s, size_t& i) {
  std::string out;
  if (i >= s.size() || s[i] != '"') return out;
  ++i;
  while (i < s.size()) {
    char c = s[i++];
    if (c == '"') return out;
    if (c == '\\' && i < s.size()) {
      char esc = s[i++];
      switch (esc) {
        case '"': out.push_back('"'); break;
        case '\\': out.push_back('\\'); break;
        case '/': out.push_back('/'); break;
        case 'b': out.push_back('\b'); break;
        case 'f': out.push_back('\f'); break;
        case 'n': out.push_back('\n'); break;
        case 'r': out.push_back('\r'); break;
        case 't': out.push_back('\t'); break;
        case 'u': {
          if (i + 4 <= s.size()) {
            unsigned int cp = 0;
            for (int k = 0; k < 4; ++k) {
              char h = s[i + k];
              cp <<= 4;
              if (h >= '0' && h <= '9') cp |= static_cast<unsigned int>(h - '0');
              else if (h >= 'a' && h <= 'f') cp |= static_cast<unsigned int>(h - 'a' + 10);
              else if (h >= 'A' && h <= 'F') cp |= static_cast<unsigned int>(h - 'A' + 10);
            }
            i += 4;
            if (cp < 0x80) out.push_back(static_cast<char>(cp));
            else if (cp < 0x800) {
              out.push_back(static_cast<char>(0xC0 | (cp >> 6)));
              out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
            } else {
              out.push_back(static_cast<char>(0xE0 | (cp >> 12)));
              out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
              out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
            }
          }
          break;
        }
        default: out.push_back(esc); break;
      }
    } else {
      out.push_back(c);
    }
  }
  return out;
}

struct DynJsonVal {
  enum Kind { J_NULL, J_BOOL, J_INT, J_DOUBLE, J_STRING, J_ARRAY, J_OBJECT };
  Kind kind = J_NULL;
  bool boolVal = false;
  int64_t intVal = 0;
  double doubleVal = 0.0;
  std::string strVal;
  std::vector<DynJsonVal> arrVal;
  std::unordered_map<std::string, DynJsonVal> objVal;
};

DynJsonVal parseDynJson(const std::string& s, size_t& i) {
  skipWs(s, i);
  DynJsonVal out{};
  if (i >= s.size()) return out;
  char c = s[i];
  if (c == 'n' && s.compare(i, 4, "null") == 0) {
    i += 4;
    out.kind = DynJsonVal::J_NULL;
    return out;
  }
  if (c == 't' && s.compare(i, 4, "true") == 0) {
    i += 4;
    out.kind = DynJsonVal::J_BOOL;
    out.boolVal = true;
    return out;
  }
  if (c == 'f' && s.compare(i, 5, "false") == 0) {
    i += 5;
    out.kind = DynJsonVal::J_BOOL;
    out.boolVal = false;
    return out;
  }
  if (c == '"') {
    out.kind = DynJsonVal::J_STRING;
    out.strVal = parseJsonStringLiteral(s, i);
    return out;
  }
  if (c == '[') {
    ++i;
    out.kind = DynJsonVal::J_ARRAY;
    while (i < s.size()) {
      skipWs(s, i);
      if (i >= s.size() || s[i] == ']') {
        if (i < s.size()) ++i;
        break;
      }
      if (s[i] == ',') { ++i; continue; }
      out.arrVal.push_back(parseDynJson(s, i));
    }
    return out;
  }
  if (c == '{') {
    ++i;
    out.kind = DynJsonVal::J_OBJECT;
    while (i < s.size()) {
      skipWs(s, i);
      if (i >= s.size() || s[i] == '}') {
        if (i < s.size()) ++i;
        break;
      }
      if (s[i] == ',') { ++i; continue; }
      if (s[i] != '"') break;
      std::string k = parseJsonStringLiteral(s, i);
      skipWs(s, i);
      if (i >= s.size() || s[i] != ':') break;
      ++i;
      out.objVal[std::move(k)] = parseDynJson(s, i);
    }
    return out;
  }
  size_t start = i;
  if (s[i] == '-') ++i;
  bool isFloat = false;
  while (i < s.size()) {
    char ch = s[i];
    if (std::isdigit(static_cast<unsigned char>(ch))) {
      ++i;
    } else if (ch == '.' || ch == 'e' || ch == 'E' || ch == '+' || ch == '-') {
      isFloat = true;
      ++i;
    } else {
      break;
    }
  }
  std::string numTok = s.substr(start, i - start);
  if (!numTok.empty()) {
    if (!isFloat) {
      errno = 0;
      char* endPtr = nullptr;
      long long iv = std::strtoll(numTok.c_str(), &endPtr, 10);
      if (errno == 0 && endPtr == numTok.c_str() + numTok.size()) {
        out.kind = DynJsonVal::J_INT;
        out.intVal = static_cast<int64_t>(iv);
        out.doubleVal = static_cast<double>(iv);
        return out;
      }
    }
    out.kind = DynJsonVal::J_DOUBLE;
    out.doubleVal = std::strtod(numTok.c_str(), nullptr);
  }
  return out;
}

void bindJsonParams(sqlite3_stmt* stmt, const DynJsonVal& paramsArr) {
  if (paramsArr.kind == DynJsonVal::J_NULL) return;
  if (paramsArr.kind != DynJsonVal::J_ARRAY) {
    throw std::runtime_error("INVALID_SQL_PARAMS: expected JSON array");
  }
  for (size_t idx = 0; idx < paramsArr.arrVal.size(); ++idx) {
    int colIdx = static_cast<int>(idx + 1);
    const auto& v = paramsArr.arrVal[idx];
    switch (v.kind) {
      case DynJsonVal::J_NULL:
        sqlite3_bind_null(stmt, colIdx);
        break;
      case DynJsonVal::J_BOOL:
        sqlite3_bind_int64(stmt, colIdx, v.boolVal ? 1 : 0);
        break;
      case DynJsonVal::J_INT:
        sqlite3_bind_int64(stmt, colIdx, v.intVal);
        break;
      case DynJsonVal::J_DOUBLE:
        if (std::isfinite(v.doubleVal)) sqlite3_bind_double(stmt, colIdx, v.doubleVal);
        else sqlite3_bind_null(stmt, colIdx);
        break;
      case DynJsonVal::J_STRING:
        sqlite3_bind_text(stmt, colIdx, v.strVal.data(), static_cast<int>(v.strVal.size()), SQLITE_TRANSIENT);
        break;
      default:
        throw std::runtime_error("INVALID_SQL_PARAM: nested arrays/objects cannot bind directly");
    }
  }
}

void configureUserDbPragmasLocked(sqlite3* db) {
  if (!db) return;
  sqlite3_exec(
      db,
      "PRAGMA journal_mode = WAL;"
      "PRAGMA synchronous = NORMAL;"
      "PRAGMA busy_timeout = 5000;"
      "PRAGMA foreign_keys = ON;"
      "PRAGMA temp_store = MEMORY;",
      nullptr,
      nullptr,
      nullptr);
}

void forceRollbackOrphanedTxLocked() {
  if (g_user_db && !g_active_tx_token.empty()) {
    sqlite3_exec(g_user_db, "ROLLBACK;", nullptr, nullptr, nullptr);
  }
  g_active_tx_token.clear();
}

void clearExpiredTxLocked() {
  if (g_active_tx_token.empty()) return;
  auto elapsedMs = std::chrono::duration_cast<std::chrono::milliseconds>(
      std::chrono::steady_clock::now() - g_tx_started_at).count();
  if (elapsedMs >= g_tx_watchdog_ttl_ms) {
    if (g_user_db) {
      sqlite3_exec(g_user_db, "ROLLBACK;", nullptr, nullptr, nullptr);
    }
    g_active_tx_token.clear();
  }
}

void validateTxAccessLocked(const std::string& txToken, bool requireActive) {
  clearExpiredTxLocked();
  if (!g_user_db) {
    throw std::runtime_error("USER_DB_NOT_INIT");
  }
  if (requireActive) {
    if (g_active_tx_token.empty() || txToken != g_active_tx_token) {
      throw std::runtime_error("TX_LEASE_VIOLATION: active transaction lease required");
    }
  } else {
    if (!g_active_tx_token.empty() && txToken != g_active_tx_token) {
      throw std::runtime_error("TX_LEASE_VIOLATION: out-of-band DB access rejected during active transaction");
    }
  }
}

bool removeFileIfExists(const std::string& p) {
  if (p.empty()) return true;
  if (std::remove(p.c_str()) == 0) return true;
  return errno == ENOENT;
}

void pruneQuarantineFilesLocked(const std::string& dbDir, int maxAgeDays, int maxCount) {
  if (dbDir.empty()) return;
  DIR* dir = opendir(dbDir.c_str());
  if (!dir) return;
  struct QuarantineFile {
    std::string path;
    time_t mtime;
  };
  std::vector<QuarantineFile> files;
  const std::string prefix = "astro_user.corrupt.";
  const time_t nowSec = std::time(nullptr);
  const double maxAgeSec = static_cast<double>(std::max(1, maxAgeDays)) * 86400.0;

  while (struct dirent* ent = readdir(dir)) {
    std::string name(ent->d_name);
    if (name.rfind(prefix, 0) == 0) {
      std::string fullPath = dbDir + "/" + name;
      struct stat st{};
      time_t mt = nowSec;
      if (stat(fullPath.c_str(), &st) == 0) {
        mt = st.st_mtime;
      }
      if (maxAgeDays > 0 && std::difftime(nowSec, mt) > maxAgeSec) {
        removeFileIfExists(fullPath);
      } else {
        files.push_back({fullPath, mt});
      }
    }
  }
  closedir(dir);

  std::sort(files.begin(), files.end(), [](const QuarantineFile& a, const QuarantineFile& b) {
    if (a.mtime != b.mtime) return a.mtime > b.mtime;
    return a.path > b.path;
  });
  for (size_t i = static_cast<size_t>(std::max(0, maxCount)); i < files.size(); ++i) {
    removeFileIfExists(files[i].path);
  }
}

std::string serializeQueryResult(sqlite3_stmt* stmt) {
  int colCount = sqlite3_column_count(stmt);
  std::ostringstream oss;
  oss << "{\"columns\":[";
  for (int c = 0; c < colCount; ++c) {
    if (c > 0) oss << ",";
    const char* name = sqlite3_column_name(stmt, c);
    oss << "\"" << jsonEscape(name ? name : "") << "\"";
  }
  oss << "],\"rows\":[";
  bool firstRow = true;
  while (true) {
    int rc = sqlite3_step(stmt);
    if (rc == SQLITE_ROW) {
      if (!firstRow) oss << ",";
      firstRow = false;
      oss << "[";
      for (int c = 0; c < colCount; ++c) {
        if (c > 0) oss << ",";
        int t = sqlite3_column_type(stmt, c);
        if (t == SQLITE_NULL) {
          oss << "null";
        } else if (t == SQLITE_INTEGER) {
          oss << sqlite3_column_int64(stmt, c);
        } else if (t == SQLITE_FLOAT) {
          double v = sqlite3_column_double(stmt, c);
          if (std::isfinite(v)) {
            std::ostringstream numOss;
            numOss.precision(15);
            numOss << v;
            oss << numOss.str();
          } else {
            oss << "null";
          }
        } else if (t == SQLITE_TEXT) {
          const unsigned char* txt = sqlite3_column_text(stmt, c);
          int bytes = sqlite3_column_bytes(stmt, c);
          std::string str(txt ? reinterpret_cast<const char*>(txt) : "", static_cast<size_t>(std::max(0, bytes)));
          oss << "\"" << jsonEscape(str) << "\"";
        } else {
          throw std::runtime_error("UNSUPPORTED_SQLITE_BLOB_COLUMN");
        }
      }
      oss << "]";
    } else if (rc == SQLITE_DONE) {
      break;
    } else {
      throw std::runtime_error(std::string("SQLITE_STEP_ERROR: ") + sqlite3_errmsg(g_user_db));
    }
  }
  oss << "]}";
  return oss.str();
}

double computeRiseSet(double jdUt0, int ipl, int rsmi, int epheFlag, double lat, double lon, double alt) {
  double geopos[3] = {lon, lat, alt};
  double tret = 0.0;
  char serr[AS_MAXCH] = {0};
  int rc = swe_rise_trans(jdUt0, ipl, nullptr, epheFlag, rsmi, geopos, 1013.25, 15.0, &tret, serr);
  if (rc < 0) return std::numeric_limits<double>::quiet_NaN();
  return tret;
}

} // namespace

void rollbackOrphanedUserTx() {
  std::lock_guard<std::mutex> lock(g_user_db_mutex);
  forceRollbackOrphanedTxLocked();
}

void setTxWatchdogTtlMsForTest(int64_t ttlMs) {
  std::lock_guard<std::mutex> lock(g_user_db_mutex);
  g_tx_watchdog_ttl_ms = std::max<int64_t>(50, ttlMs);
}

NativeInitOutput initEngineCore(const std::string& epheDir, const std::string& dbDir) {
  std::scoped_lock lock(g_ephem_mutex, g_places_mutex, g_user_db_mutex);

  g_ephe_dir = epheDir;
  std::string resolvedDbDir = dbDir.empty() ? getDefaultAppDataDir() : dbDir;
  g_has_se1_files = false;
  if (!epheDir.empty()) {
    std::string probe = epheDir + "/sepl_18.se1";
    std::string probeMoon = epheDir + "/semo_18.se1";
    if (fileExists(probe) && fileExists(probeMoon)) {
      g_has_se1_files = true;
      swe_set_ephe_path(const_cast<char*>(epheDir.c_str()));
    } else {
      swe_set_ephe_path(nullptr);
    }
  } else {
    swe_set_ephe_path(nullptr);
  }

  char verBuf[64] = {0};
  swe_version(verBuf);

  if (g_places_db) {
    sqlite3_close(g_places_db);
    g_places_db = nullptr;
  }
  forceRollbackOrphanedTxLocked();
  if (g_user_db) {
    sqlite3_close(g_user_db);
    g_user_db = nullptr;
  }

  if (!resolvedDbDir.empty()) {
    g_user_db_dir = resolvedDbDir;
    std::string placesPath = resolvedDbDir + "/astro_places.sqlite";
    if (fileExists(placesPath)) {
      sqlite3_open_v2(placesPath.c_str(), &g_places_db, SQLITE_OPEN_READONLY | SQLITE_OPEN_NOMUTEX, nullptr);
    }

    g_user_db_path = resolvedDbDir + "/astro_user.sqlite";
    if (sqlite3_open_v2(g_user_db_path.c_str(), &g_user_db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_NOMUTEX, nullptr) == SQLITE_OK) {
      configureUserDbPragmasLocked(g_user_db);
    }
  }

  int placesCount = 0;
  if (g_places_db) {
    sqlite3_stmt* stmt = nullptr;
    if (sqlite3_prepare_v2(g_places_db, "SELECT COUNT(*) FROM places", -1, &stmt, nullptr) == SQLITE_OK) {
      if (sqlite3_step(stmt) == SQLITE_ROW) {
        placesCount = sqlite3_column_int(stmt, 0);
      }
      sqlite3_finalize(stmt);
    }
  }

  NativeInitOutput out{};
  out.swephVersion = verBuf;
  out.tzdataVersion = astro_tz::kTzdataVersion;
  out.ephemerisAssetHash = g_has_se1_files ? "SE1_1800_2400" : "MOSHIER_DE404_ANALYTICAL";
  out.placesCount = placesCount;
  return out;
}

std::vector<double> computeBirthBatch(const BatchRequest& req) {
  std::lock_guard<std::mutex> lock(g_ephem_mutex);

  int epheFlag = getEpheFlag(req.ephemModeReq);
  ResolvedTime rt = resolveWallClockTime(
      req.year, req.month, req.day, req.hour, req.minute, req.second,
      req.ianaTimezone, req.hasManualOffset, req.manualOffsetMinutes, req.dstFold);

  double dret[2] = {0};
  char serr[AS_MAXCH] = {0};
  int rcUtc = swe_utc_to_jd(rt.utcYear, rt.utcMonth, rt.utcDay, rt.utcHour, rt.utcMinute, rt.utcSecond, SE_GREG_CAL, dret, serr);
  if (rcUtc < 0) {
    throw std::runtime_error(std::string("swe_utc_to_jd failed: ") + serr);
  }
  double jdTt = dret[0];
  double jdUt1 = dret[1];
  double deltaT = (jdTt - jdUt1) * 86400.0;

  swe_set_sid_mode(req.ayanamsaCode, 0.0, 0.0);

  double ayanamsa = 0.0;
  int rcAyan = swe_get_ayanamsa_ex_ut(jdUt1, epheFlag, &ayanamsa, serr);
  if ((rcAyan & SEFLG_EPHMASK) != epheFlag) {
    throw std::runtime_error("EPHE_MODE_MISMATCH: Swiss Ephemeris downgraded unexpectedly during ayanamsa lookup.");
  }

  std::vector<double> out(kBatchFloatCount, std::numeric_limits<double>::quiet_NaN());
  out[0] = jdUt1;
  out[1] = jdTt;
  out[2] = deltaT;
  out[3] = ayanamsa;
  out[4] = static_cast<double>(rt.offsetSec) / 60.0;
  out[5] = static_cast<double>(rt.dstStatus);
  out[6] = (epheFlag == SEFLG_SWIEPH) ? 1.0 : 2.0;
  out[7] = static_cast<double>(rt.utcYear);
  out[8] = static_cast<double>(rt.utcMonth);
  out[9] = static_cast<double>(rt.utcDay);
  out[10] = static_cast<double>(rt.utcHour);
  out[11] = static_cast<double>(rt.utcMinute);
  out[12] = rt.utcSecond;
  out[13] = static_cast<double>(rt.utcEpochSec);

  const int nodeSweId = (req.nodeMode == 1) ? SE_TRUE_NODE : SE_MEAN_NODE;
  const int bodyIds[11] = {
      SE_SUN, SE_MOON, SE_MARS, SE_MERCURY, SE_JUPITER, SE_VENUS, SE_SATURN,
      nodeSweId, SE_URANUS, SE_NEPTUNE, SE_PLUTO,
  };
  const int slotMap[11] = {0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11};

  int calcFlags = epheFlag | SEFLG_SPEED | SEFLG_SIDEREAL;
  double moonLon = 0.0;

  for (int i = 0; i < 11; ++i) {
    double xx[6] = {0};
    int rc = swe_calc_ut(jdUt1, bodyIds[i], calcFlags, xx, serr);
    if (rc < 0 || (rc & SEFLG_EPHMASK) != epheFlag) {
      throw std::runtime_error(std::string("swe_calc_ut failed or mode mismatch: ") + serr);
    }
    int base = 14 + slotMap[i] * 4;
    out[base + 0] = norm360(xx[0]);
    out[base + 1] = xx[1];
    out[base + 2] = xx[2];
    out[base + 3] = xx[3];
    if (bodyIds[i] == SE_MOON) moonLon = out[base + 0];
  }
  // Ketu at slot 8 = Rahu + 180
  int raBase = 14 + 7 * 4;
  int keBase = 14 + 8 * 4;
  out[keBase + 0] = norm360(out[raBase + 0] + 180.0);
  out[keBase + 1] = -out[raBase + 1];
  out[keBase + 2] = out[raBase + 2];
  out[keBase + 3] = out[raBase + 3];

  // Houses (default Placidus 'P' gives authentic KP cusps & Sripati midpoints; Asc = ascmc[0], MC = ascmc[1])
  double cusps[13] = {0};
  double ascmc[10] = {0};
  int hsysChar = req.houseSystem > 0 ? req.houseSystem : 'P';
  int rcHouses = swe_houses_ex(jdUt1, epheFlag | SEFLG_SIDEREAL, req.latitude, req.longitude, hsysChar, cusps, ascmc);
  if (rcHouses < 0) {
    throw std::runtime_error("swe_houses_ex failed for supplied coordinates/date");
  }
  double ascLon = norm360(ascmc[0]);
  out[62] = ascLon;
  out[63] = norm360(ascmc[1]);
  for (int h = 0; h < 12; ++h) {
    out[64 + h] = norm360(cusps[h + 1]);
  }

  // Sunrise/sunset/moonrise/moonset around local birth day
  // Resolve true local midnight via pinned tzdata when not using manual constant offset (fixes DST midnight +-1h shift)
  int64_t localMidEpoch = req.hasManualOffset
      ? (civilToEpochSec(req.year, req.month, req.day, 0, 0, 0) - static_cast<int64_t>(rt.offsetSec))
      : resolveWallClockTime(req.year, req.month, req.day, 0, 0, 0, req.ianaTimezone, false, 0, 0).utcEpochSec;
  int mY, mM, mD, mH, mMin, mS;
  epochSecToCivil(localMidEpoch, mY, mM, mD, mH, mMin, mS);
  double jdMidDret[2] = {0};
  swe_utc_to_jd(mY, mM, mD, mH, mMin, static_cast<double>(mS), SE_GREG_CAL, jdMidDret, serr);
  double jdLocalMidnightUt = jdMidDret[1];

  int riseOpt = req.sunriseFlags; // 0 for apparent refraction, (SE_BIT_DISC_CENTER|SE_BIT_NO_REFRACTION) for geometric center
  double srToday = computeRiseSet(jdLocalMidnightUt, SE_SUN, SE_CALC_RISE | riseOpt, epheFlag, req.latitude, req.longitude, req.altitudeMeters);
  if (std::isnan(srToday) || srToday > jdUt1) {
    // Bracket previous sunrise
    out[76] = computeRiseSet(jdLocalMidnightUt - 1.2, SE_SUN, SE_CALC_RISE | riseOpt, epheFlag, req.latitude, req.longitude, req.altitudeMeters);
    out[77] = srToday;
  } else {
    out[76] = srToday;
    out[77] = srToday;
  }
  out[78] = computeRiseSet(jdLocalMidnightUt, SE_SUN, SE_CALC_SET | riseOpt, epheFlag, req.latitude, req.longitude, req.altitudeMeters);
  out[79] = computeRiseSet(jdLocalMidnightUt + 0.9, SE_SUN, SE_CALC_RISE | riseOpt, epheFlag, req.latitude, req.longitude, req.altitudeMeters);
  out[80] = computeRiseSet(jdLocalMidnightUt, SE_MOON, SE_CALC_RISE | riseOpt, epheFlag, req.latitude, req.longitude, req.altitudeMeters);
  out[81] = computeRiseSet(jdLocalMidnightUt, SE_MOON, SE_CALC_SET | riseOpt, epheFlag, req.latitude, req.longitude, req.altitudeMeters);

  // If today's sunrise is AFTER birthJd, fetch previous day's sunset if needed via out[76]
  if (req.includeSensitivityScan) {
    out[82] = nearestMarginMinutes(jdUt1, ascLon, 30.0, 240, epheFlag, req.latitude, req.longitude, hsysChar, false, req.ayanamsaCode);
    out[83] = nearestMarginMinutes(jdUt1, ascLon, 30.0 / 9.0, 60, epheFlag, req.latitude, req.longitude, hsysChar, false, req.ayanamsaCode);
    out[84] = nearestMarginMinutes(jdUt1, ascLon, 3.0, 60, epheFlag, req.latitude, req.longitude, hsysChar, false, req.ayanamsaCode);
    out[85] = nearestMarginMinutes(jdUt1, ascLon, 0.5, 15, epheFlag, req.latitude, req.longitude, hsysChar, false, req.ayanamsaCode);
    out[86] = nearestMarginMinutes(jdUt1, moonLon, 40.0 / 3.0, 1440, epheFlag, req.latitude, req.longitude, hsysChar, true, req.ayanamsaCode);
    out[87] = nearestMarginMinutes(jdUt1, moonLon, 10.0 / 3.0, 720, epheFlag, req.latitude, req.longitude, hsysChar, true, req.ayanamsaCode);
    out[88] = out[86]; // Vimshottari Dasha Mahadasha lord flips identically on Nakshatra cusps
  }

  return out;
}

std::vector<double> computeInstantProbe(double jdUt1, int ayanamsaCode, int nodeMode, double latitude, double longitude) {
  std::lock_guard<std::mutex> lock(g_ephem_mutex);
  int epheFlag = g_has_se1_files ? SEFLG_SWIEPH : SEFLG_MOSEPH;
  swe_set_sid_mode(ayanamsaCode, 0.0, 0.0);

  char serr[AS_MAXCH] = {0};
  double ayanamsa = 0.0;
  swe_get_ayanamsa_ex_ut(jdUt1, epheFlag, &ayanamsa, serr);

  // [0] ayanamsa, [1..18] 9 grahas (lon, speed), [19] Ascendant
  std::vector<double> out(20, 0.0);
  out[0] = ayanamsa;
  const int nodeSweId = (nodeMode == 1) ? SE_TRUE_NODE : SE_MEAN_NODE;
  const int ids[8] = {SE_SUN, SE_MOON, SE_MARS, SE_MERCURY, SE_JUPITER, SE_VENUS, SE_SATURN, nodeSweId};
  for (int i = 0; i < 8; ++i) {
    double xx[6] = {0};
    int rc = swe_calc_ut(jdUt1, ids[i], epheFlag | SEFLG_SIDEREAL | SEFLG_SPEED, xx, serr);
    if (rc < 0 || (rc & SEFLG_EPHMASK) != epheFlag) {
      throw std::runtime_error(std::string("computeInstantProbe swe_calc_ut failed or mode mismatch: ") + serr);
    }
    out[1 + i * 2] = norm360(xx[0]);
    out[2 + i * 2] = xx[3];
  }
  out[17] = norm360(out[15] + 180.0);
  out[18] = out[16];

  double cusps[13] = {0}, ascmc[10] = {0};
  swe_houses_ex(jdUt1, epheFlag | SEFLG_SIDEREAL, latitude, longitude, 'W', cusps, ascmc);
  out[19] = norm360(ascmc[0]);
  return out;
}

std::vector<double> computeTransitScanBatch(double startJd, double endJd, double stepDays, int ayanamsaCode, int nodeMode) {
  std::lock_guard<std::mutex> lock(g_ephem_mutex);
  if (stepDays <= 0.0 || endJd < startJd) return {};
  int epheFlag = g_has_se1_files ? SEFLG_SWIEPH : SEFLG_MOSEPH;
  swe_set_sid_mode(ayanamsaCode, 0.0, 0.0);

  const int nodeSweId = (nodeMode == 1) ? SE_TRUE_NODE : SE_MEAN_NODE;
  const int ids[8] = {SE_SUN, SE_MOON, SE_MARS, SE_MERCURY, SE_JUPITER, SE_VENUS, SE_SATURN, nodeSweId};
  char serr[AS_MAXCH] = {0};
  std::vector<double> out;
  int steps = static_cast<int>(std::floor((endJd - startJd) / stepDays)) + 1;
  if (steps > 4000) steps = 4000;
  out.reserve(steps * 19);

  for (int s = 0; s < steps; ++s) {
    double jd = startJd + s * stepDays;
    out.push_back(jd);
    double raLon = 0.0, raSpd = 0.0;
    for (int i = 0; i < 8; ++i) {
      double xx[6] = {0};
      int rc = swe_calc_ut(jd, ids[i], epheFlag | SEFLG_SIDEREAL | SEFLG_SPEED, xx, serr);
      if (rc < 0 || (rc & SEFLG_EPHMASK) != epheFlag) {
        throw std::runtime_error(std::string("computeTransitScanBatch swe_calc_ut failed or mode mismatch: ") + serr);
      }
      double lon = norm360(xx[0]);
      out.push_back(lon);
      out.push_back(xx[3]);
      if (i == 7) {
        raLon = lon;
        raSpd = xx[3];
      }
    }
    out.push_back(norm360(raLon + 180.0));
    out.push_back(raSpd);
  }
  return out;
}

std::vector<double> findPanchangaCrossingsBatch(double birthJd, int ayanamsaCode) {
  std::lock_guard<std::mutex> lock(g_ephem_mutex);
  int epheFlag = g_has_se1_files ? SEFLG_SWIEPH : SEFLG_MOSEPH;
  swe_set_sid_mode(ayanamsaCode, 0.0, 0.0);
  char serr[AS_MAXCH] = {0};

  auto evalPair = [&](double jd, double& sunLon, double& moonLon) {
    double xxS[6] = {0}, xxM[6] = {0};
    swe_calc_ut(jd, SE_SUN, epheFlag | SEFLG_SIDEREAL, xxS, serr);
    swe_calc_ut(jd, SE_MOON, epheFlag | SEFLG_SIDEREAL, xxM, serr);
    sunLon = norm360(xxS[0]);
    moonLon = norm360(xxM[0]);
  };

  auto findEnd = [&](int mode, double spanDeg, double maxLookaheadDays) -> double {
    double su0 = 0, mo0 = 0;
    evalPair(birthJd, su0, mo0);
    auto metric = [&](double su, double mo) {
      if (mode == 0 || mode == 3) return norm360(mo - su); // Tithi (12°) or Karana (6°)
      if (mode == 1) return mo;                             // Nakshatra (40/3°)
      return norm360(su + mo);                              // Nitya Yoga (40/3°)
    };
    double m0 = metric(su0, mo0);
    int idx0 = static_cast<int>(std::floor(m0 / spanDeg));
    double target = (idx0 + 1) * spanDeg;

    double lo = birthJd;
    double hi = birthJd + maxLookaheadDays;
    // Narrow bracket with 2h steps first so forwardArc stays unambiguous < 180°
    double step = 1.0 / 12.0;
    double prevJd = birthJd;
    for (int k = 1; k <= 36; ++k) {
      double t = birthJd + k * step;
      double s, m;
      evalPair(t, s, m);
      double val = metric(s, m);
      double arcDone = forwardArc(m0, val);
      double needed = target - m0;
      if (arcDone >= needed) {
        lo = prevJd;
        hi = t;
        break;
      }
      prevJd = t;
    }
    for (int it = 0; it < 20; ++it) {
      double mid = 0.5 * (lo + hi);
      double s, m;
      evalPair(mid, s, m);
      double val = metric(s, m);
      double arcDone = forwardArc(m0, val);
      if (arcDone < (target - m0)) lo = mid;
      else hi = mid;
    }
    return 0.5 * (lo + hi);
  };

  // [tithiEndJd, nakshatraEndJd, yogaEndJd, karanaEndJd]
  return {
      findEnd(0, 12.0, 2.0),
      findEnd(1, 40.0 / 3.0, 2.0),
      findEnd(2, 40.0 / 3.0, 2.0),
      findEnd(3, 6.0, 1.5),
  };
}

ResolvedLocalTime resolveUtcToLocalCore(int64_t utcEpochSec, const std::string& ianaTimezone) {
  ResolvedLocalTime res = resolveUtcToLocal(utcEpochSec, ianaTimezone);
  if (res.isFallback || res.dstStatus == DstStatus::FALLBACK_OFFSET) {
    throw std::invalid_argument("UNKNOWN_TIMEZONE: unrecognized IANA timezone '" + ianaTimezone + "'");
  }
  return res;
}

std::vector<double> resolveWallClockToUtcCore(
    int year, int month, int day, int hour, int minute, int second,
    const std::string& ianaTimezone, int dstFold) {
  if (year < 1850 || year > 2100) {
    throw std::out_of_range("TZ_YEAR_OUT_OF_RANGE: supported range is 1850..2100");
  }
  ResolvedTime rt = resolveWallClockTime(year, month, day, hour, minute, second, ianaTimezone, false, 0, dstFold);
  if (rt.dstStatus == DstStatus::FALLBACK_OFFSET) {
    throw std::invalid_argument("UNKNOWN_TIMEZONE: unrecognized IANA timezone '" + ianaTimezone + "'");
  }
  double dret[2] = {0};
  char serr[AS_MAXCH] = {0};
  int rc = swe_utc_to_jd(rt.utcYear, rt.utcMonth, rt.utcDay, rt.utcHour, rt.utcMinute, rt.utcSecond, SE_GREG_CAL, dret, serr);
  if (rc < 0) {
    throw std::runtime_error(std::string("swe_utc_to_jd failed: ") + serr);
  }
  return {
      static_cast<double>(rt.utcEpochSec),
      dret[1], // jdUt1
      dret[0], // jdTt
      static_cast<double>(rt.offsetSec) / 60.0,
      static_cast<double>(rt.dstStatus),
  };
}

std::vector<double> computeVedicDayBoundsCore(
    int year, int month, int day, const std::string& ianaTimezone,
    double latitude, double longitude, int sunriseFlags) {
  std::lock_guard<std::mutex> lock(g_ephem_mutex);
  if (year < 1850 || year > 2100) {
    throw std::out_of_range("TZ_YEAR_OUT_OF_RANGE: supported range is 1850..2100");
  }

  int64_t nextDaySec = civilToEpochSec(year, month, day, 0, 0, 0) + 86400LL;
  int ny = 0, nm = 0, nd = 0, nh = 0, nmin = 0, ns = 0;
  epochSecToCivil(nextDaySec, ny, nm, nd, nh, nmin, ns);

  ResolvedTime rt0 = resolveWallClockTime(year, month, day, 0, 0, 0, ianaTimezone, false, 0, 0);
  ResolvedTime rt1 = resolveWallClockTime(ny, nm, nd, 0, 0, 0, ianaTimezone, false, 0, 0);
  if (rt0.dstStatus == DstStatus::FALLBACK_OFFSET || rt1.dstStatus == DstStatus::FALLBACK_OFFSET) {
    throw std::invalid_argument("UNKNOWN_TIMEZONE: unrecognized IANA timezone '" + ianaTimezone + "'");
  }

  char serr[AS_MAXCH] = {0};
  double d0[2] = {0}, d1[2] = {0};
  if (swe_utc_to_jd(rt0.utcYear, rt0.utcMonth, rt0.utcDay, rt0.utcHour, rt0.utcMinute, rt0.utcSecond, SE_GREG_CAL, d0, serr) < 0 ||
      swe_utc_to_jd(rt1.utcYear, rt1.utcMonth, rt1.utcDay, rt1.utcHour, rt1.utcMinute, rt1.utcSecond, SE_GREG_CAL, d1, serr) < 0) {
    throw std::runtime_error(std::string("swe_utc_to_jd failed: ") + serr);
  }
  double jdM0 = d0[1];
  double jdM1 = d1[1];

  int epheFlag = g_has_se1_files ? SEFLG_SWIEPH : SEFLG_MOSEPH;
  double srRaw = computeRiseSet(jdM0, SE_SUN, SE_CALC_RISE | sunriseFlags, epheFlag, latitude, longitude, 0.0);
  double sr0 = (std::isfinite(srRaw) && srRaw >= jdM0 && srRaw < jdM1) ? srRaw : std::numeric_limits<double>::quiet_NaN();

  int64_t day2Sec = nextDaySec + 86400LL;
  int y2 = 0, m2 = 0, d2 = 0, h2 = 0, min2 = 0, s2 = 0;
  epochSecToCivil(day2Sec, y2, m2, d2, h2, min2, s2);
  ResolvedTime rt2 = resolveWallClockTime(y2, m2, d2, 0, 0, 0, ianaTimezone, false, 0, 0);
  double d2arr[2] = {0};
  swe_utc_to_jd(rt2.utcYear, rt2.utcMonth, rt2.utcDay, rt2.utcHour, rt2.utcMinute, rt2.utcSecond, SE_GREG_CAL, d2arr, serr);
  double jdM2 = d2arr[1];
  double sr1Raw = computeRiseSet(jdM1, SE_SUN, SE_CALC_RISE | sunriseFlags, epheFlag, latitude, longitude, 0.0);
  double sr1 = (std::isfinite(sr1Raw) && sr1Raw >= jdM1 && sr1Raw < jdM2) ? sr1Raw : std::numeric_limits<double>::quiet_NaN();

  double b0 = std::isfinite(sr0) ? sr0 : jdM0;
  double b1 = std::isfinite(sr1) ? sr1 : jdM1;

  double ssRaw = std::isfinite(sr0)
      ? computeRiseSet(sr0, SE_SUN, SE_CALC_SET | sunriseFlags, epheFlag, latitude, longitude, 0.0)
      : std::numeric_limits<double>::quiet_NaN();
  double ss0 = (std::isfinite(ssRaw) && std::isfinite(sr0) && ssRaw > sr0 && ssRaw <= b1)
      ? ssRaw
      : std::numeric_limits<double>::quiet_NaN();

  double statusCode = 0.0; // 0 = astronomical
  if (!std::isfinite(sr0) || !std::isfinite(ss0)) {
    double jdMid = 0.5 * (jdM0 + jdM1);
    double xeq[6] = {0};
    swe_calc_ut(jdMid, SE_SUN, epheFlag | SEFLG_EQUATORIAL, xeq, serr);
    double declDeg = xeq[1];
    statusCode = (latitude * declDeg > 0.0) ? 1.0 : 2.0; // 1 = polar_midnight_sun, 2 = polar_night
  }

  return {jdM0, jdM1, sr0, ss0, b0, b1, statusCode};
}

std::vector<PlaceSearchHit> searchPlacesDb(const std::string& query, const std::string& countryBias, int limit) {
  std::lock_guard<std::mutex> lock(g_places_mutex);
  std::vector<PlaceSearchHit> results;
  if (!g_places_db) return results;
  if (limit <= 0 || limit > 60) limit = 25;

  std::string trimmed;
  for (char c : query) {
    if (c == '"' || c == '\'' || c == '*' || c == ';') continue;
    trimmed.push_back(c);
  }
  while (!trimmed.empty() && std::isspace(static_cast<unsigned char>(trimmed.front()))) trimmed.erase(trimmed.begin());
  while (!trimmed.empty() && std::isspace(static_cast<unsigned char>(trimmed.back()))) trimmed.pop_back();

  sqlite3_stmt* stmt = nullptr;
  std::string bias = countryBias.empty() ? "IN" : countryBias;

  if (trimmed.empty()) {
    const char* sql =
        "SELECT geoname_id, name, district, state, country_code, country_name, lat, lon, timezone, population, feature_code "
        "FROM places "
        "ORDER BY (country_code = ?) DESC, population DESC "
        "LIMIT ?";
    if (sqlite3_prepare_v2(g_places_db, sql, -1, &stmt, nullptr) == SQLITE_OK) {
      sqlite3_bind_text(stmt, 1, bias.c_str(), -1, SQLITE_TRANSIENT);
      sqlite3_bind_int(stmt, 2, limit);
    }
  } else {
    // Build prefix token FTS5 query + norm prefix priority
    std::string ftsQuery;
    std::string word;
    for (size_t i = 0; i <= trimmed.size(); ++i) {
      if (i == trimmed.size() || std::isspace(static_cast<unsigned char>(trimmed[i]))) {
        if (!word.empty()) {
          if (!ftsQuery.empty()) ftsQuery += " ";
          ftsQuery += "\"" + word + "\"*";
          word.clear();
        }
      } else {
        word.push_back(trimmed[i]);
      }
    }

    const char* sql =
        "SELECT p.geoname_id, p.name, p.district, p.state, p.country_code, p.country_name, p.lat, p.lon, p.timezone, p.population, p.feature_code "
        "FROM places_fts f "
        "JOIN places p ON p.geoname_id = f.rowid "
        "WHERE places_fts MATCH ? "
        "ORDER BY (p.country_code = ? AND p.population >= 100000) DESC, "
        "         (LOWER(p.ascii_name) = LOWER(?)) DESC, "
        "         (p.feature_code LIKE 'P%') DESC, "
        "         (p.norm_name LIKE LOWER(?) || '%') DESC, "
        "         (p.country_code = ?) DESC, "
        "         p.population DESC "
        "LIMIT ?";
    if (sqlite3_prepare_v2(g_places_db, sql, -1, &stmt, nullptr) == SQLITE_OK) {
      sqlite3_bind_text(stmt, 1, ftsQuery.c_str(), -1, SQLITE_TRANSIENT);
      sqlite3_bind_text(stmt, 2, bias.c_str(), -1, SQLITE_TRANSIENT);
      sqlite3_bind_text(stmt, 3, trimmed.c_str(), -1, SQLITE_TRANSIENT);
      sqlite3_bind_text(stmt, 4, trimmed.c_str(), -1, SQLITE_TRANSIENT);
      sqlite3_bind_text(stmt, 5, bias.c_str(), -1, SQLITE_TRANSIENT);
      sqlite3_bind_int(stmt, 6, limit);
    }
  }

  if (stmt) {
    while (sqlite3_step(stmt) == SQLITE_ROW) {
      PlaceSearchHit h{};
      h.geonameId = sqlite3_column_int64(stmt, 0);
      auto colText = [&](int col) -> std::string {
        const unsigned char* t = sqlite3_column_text(stmt, col);
        return t ? reinterpret_cast<const char*>(t) : "";
      };
      h.name = colText(1);
      h.district = colText(2);
      h.state = colText(3);
      h.countryCode = colText(4);
      h.countryName = colText(5);
      h.latitude = sqlite3_column_double(stmt, 6);
      h.longitude = sqlite3_column_double(stmt, 7);
      h.timezone = colText(8);
      h.population = sqlite3_column_int64(stmt, 9);
      h.featureCode = colText(10);
      results.push_back(std::move(h));
    }
    sqlite3_finalize(stmt);
  }

  // Fuzzy prefix fallback when FTS5 yields 0 hits (short typo tolerance)
  if (results.empty() && trimmed.size() >= 3) {
    std::string prefix = trimmed.substr(0, std::min<size_t>(3, trimmed.size()));
    const char* likeSql =
        "SELECT geoname_id, name, district, state, country_code, country_name, lat, lon, timezone, population, feature_code "
        "FROM places "
        "WHERE norm_name LIKE LOWER(?) || '%' OR alt_names LIKE '%' || ? || '%' "
        "ORDER BY (country_code = ?) DESC, population DESC "
        "LIMIT ?";
    sqlite3_stmt* lstmt = nullptr;
    if (sqlite3_prepare_v2(g_places_db, likeSql, -1, &lstmt, nullptr) == SQLITE_OK) {
      sqlite3_bind_text(lstmt, 1, prefix.c_str(), -1, SQLITE_TRANSIENT);
      sqlite3_bind_text(lstmt, 2, prefix.c_str(), -1, SQLITE_TRANSIENT);
      sqlite3_bind_text(lstmt, 3, bias.c_str(), -1, SQLITE_TRANSIENT);
      sqlite3_bind_int(lstmt, 4, limit);
      while (sqlite3_step(lstmt) == SQLITE_ROW) {
        PlaceSearchHit h{};
        h.geonameId = sqlite3_column_int64(lstmt, 0);
        auto colText = [&](int col) -> std::string {
          const unsigned char* t = sqlite3_column_text(lstmt, col);
          return t ? reinterpret_cast<const char*>(t) : "";
        };
        h.name = colText(1);
        h.district = colText(2);
        h.state = colText(3);
        h.countryCode = colText(4);
        h.countryName = colText(5);
        h.latitude = sqlite3_column_double(lstmt, 6);
        h.longitude = sqlite3_column_double(lstmt, 7);
        h.timezone = colText(8);
        h.population = sqlite3_column_int64(lstmt, 9);
        h.featureCode = colText(10);
        results.push_back(std::move(h));
      }
      sqlite3_finalize(lstmt);
    }
  }

  return results;
}

std::string dbQuickCheckCore() {
  std::lock_guard<std::mutex> lock(g_user_db_mutex);
  clearExpiredTxLocked();
  if (!g_user_db) {
    return "{\"ok\":false,\"result\":\"USER_DB_NOT_INIT\"}";
  }
  configureUserDbPragmasLocked(g_user_db);
  sqlite3_stmt* stmt = nullptr;
  std::string detail = "error";
  if (sqlite3_prepare_v2(g_user_db, "PRAGMA quick_check(1);", -1, &stmt, nullptr) == SQLITE_OK) {
    if (sqlite3_step(stmt) == SQLITE_ROW) {
      const unsigned char* txt = sqlite3_column_text(stmt, 0);
      detail = txt ? reinterpret_cast<const char*>(txt) : "ok";
    }
    sqlite3_finalize(stmt);
  } else {
    detail = sqlite3_errmsg(g_user_db);
  }
  bool ok = (detail == "ok");
  return std::string("{\"ok\":") + (ok ? "true" : "false") + ",\"result\":\"" + jsonEscape(detail) + "\"}";
}

void dbPruneQuarantineFilesCore(int maxAgeDays, int maxCount) {
  std::lock_guard<std::mutex> lock(g_user_db_mutex);
  pruneQuarantineFilesLocked(g_user_db_dir, maxAgeDays, maxCount);
}

std::string dbQuarantineCorruptCore() {
  std::lock_guard<std::mutex> lock(g_user_db_mutex);
  forceRollbackOrphanedTxLocked();
  if (g_user_db) {
    sqlite3_close(g_user_db);
    g_user_db = nullptr;
  }
  if (g_user_db_dir.empty() || g_user_db_path.empty()) {
    throw std::runtime_error("USER_DB_PATH_EMPTY");
  }
  auto nowMs = std::chrono::duration_cast<std::chrono::milliseconds>(
      std::chrono::system_clock::now().time_since_epoch()).count();
  std::string quarantineName = "astro_user.corrupt." + std::to_string(nowMs) + ".sqlite";
  std::string quarantinePath = g_user_db_dir + "/" + quarantineName;
  if (fileExists(quarantinePath)) {
    quarantinePath = g_user_db_dir + "/astro_user.corrupt." + std::to_string(nowMs) + "_1.sqlite";
  }
  if (fileExists(g_user_db_path)) {
    if (std::rename(g_user_db_path.c_str(), quarantinePath.c_str()) != 0) {
      removeFileIfExists(g_user_db_path);
    }
  }
  removeFileIfExists(g_user_db_path + "-wal");
  removeFileIfExists(g_user_db_path + "-shm");
  removeFileIfExists(g_user_db_path + "-journal");
  pruneQuarantineFilesLocked(g_user_db_dir, 14, 1);

  if (sqlite3_open_v2(g_user_db_path.c_str(), &g_user_db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_NOMUTEX, nullptr) != SQLITE_OK) {
    std::string err = g_user_db ? sqlite3_errmsg(g_user_db) : "open_failed";
    if (g_user_db) {
      sqlite3_close(g_user_db);
      g_user_db = nullptr;
    }
    throw std::runtime_error("USER_DB_REOPEN_FAILED: " + err);
  }
  configureUserDbPragmasLocked(g_user_db);
  return std::string("{\"ok\":true,\"quarantineFile\":\"") + jsonEscape(quarantineName) + "\"}";
}

std::string dbBeginTxCore() {
  std::lock_guard<std::mutex> lock(g_user_db_mutex);
  clearExpiredTxLocked();
  if (!g_user_db) throw std::runtime_error("USER_DB_NOT_INIT");
  if (!g_active_tx_token.empty()) {
    throw std::runtime_error("TX_LEASE_VIOLATION: active transaction already in progress");
  }
  char* errMsg = nullptr;
  int rc = sqlite3_exec(g_user_db, "BEGIN IMMEDIATE;", nullptr, nullptr, &errMsg);
  if (rc != SQLITE_OK) {
    std::string err = errMsg ? errMsg : sqlite3_errmsg(g_user_db);
    if (errMsg) sqlite3_free(errMsg);
    throw std::runtime_error("BEGIN_TX_FAILED: " + err);
  }
  g_active_tx_token = "tx_" + std::to_string(++g_tx_counter);
  g_tx_started_at = std::chrono::steady_clock::now();
  return g_active_tx_token;
}

std::string dbCommitTxCore(const std::string& txToken) {
  std::lock_guard<std::mutex> lock(g_user_db_mutex);
  validateTxAccessLocked(txToken, true);
  char* errMsg = nullptr;
  int rc = sqlite3_exec(g_user_db, "COMMIT;", nullptr, nullptr, &errMsg);
  if (rc != SQLITE_OK) {
    std::string err = errMsg ? errMsg : sqlite3_errmsg(g_user_db);
    if (errMsg) sqlite3_free(errMsg);
    sqlite3_exec(g_user_db, "ROLLBACK;", nullptr, nullptr, nullptr);
    g_active_tx_token.clear();
    throw std::runtime_error("COMMIT_TX_FAILED: " + err);
  }
  g_active_tx_token.clear();
  return "{\"ok\":true}";
}

std::string dbRollbackTxCore(const std::string& txToken) {
  std::lock_guard<std::mutex> lock(g_user_db_mutex);
  clearExpiredTxLocked();
  if (g_active_tx_token.empty()) {
    return "{\"ok\":true,\"alreadyCleared\":true}";
  }
  if (txToken != g_active_tx_token) {
    throw std::runtime_error("TX_LEASE_VIOLATION: rollback token mismatch");
  }
  if (g_user_db) {
    sqlite3_exec(g_user_db, "ROLLBACK;", nullptr, nullptr, nullptr);
  }
  g_active_tx_token.clear();
  return "{\"ok\":true,\"alreadyCleared\":false}";
}

std::string dbQueryCore(const std::string& sql, const std::string& paramsJson, const std::string& txToken) {
  std::lock_guard<std::mutex> lock(g_user_db_mutex);
  validateTxAccessLocked(txToken, false);
  size_t pos = 0;
  DynJsonVal emptyArr{};
  emptyArr.kind = DynJsonVal::J_ARRAY;
  DynJsonVal params = paramsJson.empty() ? std::move(emptyArr) : parseDynJson(paramsJson, pos);

  sqlite3_stmt* stmt = nullptr;
  if (sqlite3_prepare_v2(g_user_db, sql.c_str(), -1, &stmt, nullptr) != SQLITE_OK) {
    throw std::runtime_error(std::string("SQLITE_PREPARE_ERROR: ") + sqlite3_errmsg(g_user_db));
  }
  try {
    bindJsonParams(stmt, params);
    std::string res = serializeQueryResult(stmt);
    sqlite3_finalize(stmt);
    stmt = nullptr;
    return res;
  } catch (...) {
    if (stmt) {
      sqlite3_finalize(stmt);
      stmt = nullptr;
    }
    throw;
  }
}

std::string dbExecCore(const std::string& sql, const std::string& paramsJson, const std::string& txToken) {
  std::lock_guard<std::mutex> lock(g_user_db_mutex);
  validateTxAccessLocked(txToken, false);
  size_t pos = 0;
  DynJsonVal emptyArr{};
  emptyArr.kind = DynJsonVal::J_ARRAY;
  DynJsonVal params = paramsJson.empty() ? std::move(emptyArr) : parseDynJson(paramsJson, pos);

  sqlite3_stmt* stmt = nullptr;
  if (sqlite3_prepare_v2(g_user_db, sql.c_str(), -1, &stmt, nullptr) != SQLITE_OK) {
    throw std::runtime_error(std::string("SQLITE_PREPARE_ERROR: ") + sqlite3_errmsg(g_user_db));
  }
  try {
    bindJsonParams(stmt, params);
    int rc = sqlite3_step(stmt);
    if (rc != SQLITE_DONE && rc != SQLITE_ROW) {
      std::string err = sqlite3_errmsg(g_user_db);
      sqlite3_finalize(stmt);
      stmt = nullptr;
      throw std::runtime_error("SQLITE_EXEC_ERROR: " + err);
    }
    sqlite3_finalize(stmt);
    stmt = nullptr;
    int changes = sqlite3_changes(g_user_db);
    int64_t lastRowId = sqlite3_last_insert_rowid(g_user_db);
    std::ostringstream oss;
    oss << "{\"ok\":true,\"changes\":" << changes << ",\"lastInsertRowId\":" << lastRowId << "}";
    return oss.str();
  } catch (...) {
    if (stmt) {
      sqlite3_finalize(stmt);
      stmt = nullptr;
    }
    throw;
  }
}

std::string dbExecTransactionBatchCore(const std::string& opsJson) {
  std::lock_guard<std::mutex> lock(g_user_db_mutex);
  validateTxAccessLocked("", false);

  size_t pos = 0;
  DynJsonVal ops = parseDynJson(opsJson, pos);
  if (ops.kind != DynJsonVal::J_ARRAY) {
    throw std::runtime_error("INVALID_BATCH_OPS: expected JSON array");
  }

  char* errMsg = nullptr;
  if (sqlite3_exec(g_user_db, "BEGIN IMMEDIATE;", nullptr, nullptr, &errMsg) != SQLITE_OK) {
    std::string err = errMsg ? errMsg : sqlite3_errmsg(g_user_db);
    if (errMsg) sqlite3_free(errMsg);
    throw std::runtime_error("BATCH_BEGIN_FAILED: " + err);
  }

  try {
    std::ostringstream oss;
    oss << "{\"ok\":true,\"results\":[";
    for (size_t idx = 0; idx < ops.arrVal.size(); ++idx) {
      const auto& item = ops.arrVal[idx];
      if (item.kind != DynJsonVal::J_OBJECT) {
        throw std::runtime_error("INVALID_BATCH_ITEM: expected object");
      }
      auto sqlIt = item.objVal.find("sql");
      if (sqlIt == item.objVal.end() || sqlIt->second.kind != DynJsonVal::J_STRING) {
        throw std::runtime_error("INVALID_BATCH_ITEM: missing sql string");
      }
      DynJsonVal params{};
      params.kind = DynJsonVal::J_ARRAY;
      auto paramsIt = item.objVal.find("params");
      if (paramsIt != item.objVal.end()) {
        params = paramsIt->second;
      }

      sqlite3_stmt* stmt = nullptr;
      if (sqlite3_prepare_v2(g_user_db, sqlIt->second.strVal.c_str(), -1, &stmt, nullptr) != SQLITE_OK) {
        throw std::runtime_error(std::string("SQLITE_PREPARE_ERROR: ") + sqlite3_errmsg(g_user_db));
      }
      int changes = 0;
      try {
        bindJsonParams(stmt, params);
        int rc = sqlite3_step(stmt);
        while (rc == SQLITE_ROW) rc = sqlite3_step(stmt);
        if (rc != SQLITE_DONE) {
          std::string err = sqlite3_errmsg(g_user_db);
          sqlite3_finalize(stmt);
          stmt = nullptr;
          throw std::runtime_error("SQLITE_EXEC_ERROR: " + err);
        }
        sqlite3_finalize(stmt);
        stmt = nullptr;
        changes = sqlite3_changes(g_user_db);
      } catch (...) {
        if (stmt) {
          sqlite3_finalize(stmt);
          stmt = nullptr;
        }
        throw;
      }
      if (idx > 0) oss << ",";
      oss << "{\"changes\":" << changes << "}";
    }
    if (sqlite3_exec(g_user_db, "COMMIT;", nullptr, nullptr, &errMsg) != SQLITE_OK) {
      std::string err = errMsg ? errMsg : sqlite3_errmsg(g_user_db);
      if (errMsg) sqlite3_free(errMsg);
      throw std::runtime_error("BATCH_COMMIT_FAILED: " + err);
    }
    oss << "]}";
    return oss.str();
  } catch (...) {
    sqlite3_exec(g_user_db, "ROLLBACK;", nullptr, nullptr, nullptr);
    throw;
  }
}

std::string dbExecScriptCore(const std::string& sqlScript, const std::string& txToken) {
  std::lock_guard<std::mutex> lock(g_user_db_mutex);
  validateTxAccessLocked(txToken, false);
  char* errMsg = nullptr;
  int rc = sqlite3_exec(g_user_db, sqlScript.c_str(), nullptr, nullptr, &errMsg);
  if (rc != SQLITE_OK) {
    std::string err = errMsg ? errMsg : sqlite3_errmsg(g_user_db);
    if (errMsg) sqlite3_free(errMsg);
    throw std::runtime_error("SQLITE_SCRIPT_ERROR: " + err);
  }
  return "{\"ok\":true}";
}

std::string dbPurgeAllFilesCore() {
  std::lock_guard<std::mutex> lock(g_user_db_mutex);
  forceRollbackOrphanedTxLocked();
  if (g_user_db) {
    sqlite3_close(g_user_db);
    g_user_db = nullptr;
  }
  if (!g_user_db_path.empty()) {
    removeFileIfExists(g_user_db_path);
    removeFileIfExists(g_user_db_path + "-wal");
    removeFileIfExists(g_user_db_path + "-shm");
    removeFileIfExists(g_user_db_path + "-journal");
  }
  if (!g_user_db_dir.empty()) {
    pruneQuarantineFilesLocked(g_user_db_dir, 0, 0);
    DIR* dir = opendir(g_user_db_dir.c_str());
    if (dir) {
      while (struct dirent* ent = readdir(dir)) {
        std::string name(ent->d_name);
        if (name == "astro_places.sqlite" || name == "astro_places.version" || name == "models") continue;
        bool isExportOrTemp =
            name.rfind("astro_user.", 0) == 0 ||
            (name.size() > 12 && name.compare(name.size() - 12, 12, ".export.json") == 0) ||
            (name.size() > 4 && name.compare(name.size() - 4, 4, ".tmp") == 0);
        if (isExportOrTemp) {
          removeFileIfExists(g_user_db_dir + "/" + name);
        }
      }
      closedir(dir);
    }
  }
  if (!g_user_db_path.empty()) {
    if (sqlite3_open_v2(g_user_db_path.c_str(), &g_user_db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_NOMUTEX, nullptr) == SQLITE_OK) {
      configureUserDbPragmasLocked(g_user_db);
    }
  }
  return "{\"ok\":true}";
}

std::string checkLocalModelFileCore(
    const std::string& filename,
    const std::string& overrideBaseDir) {
  auto failJson = [](const std::string& err) -> std::string {
    return std::string("{\"exists\":false,\"path\":null,\"byteSize\":0,\"validHeader\":false,\"ggufVersion\":0,\"error\":\"") +
           jsonEscape(err) + "\"}";
  };
  if (filename.empty() || filename == "." || filename == ".." ||
      filename.find('/') != std::string::npos ||
      filename.find('\\') != std::string::npos ||
      filename.find('\0') != std::string::npos) {
    return failJson("INVALID_MODEL_FILENAME");
  }

  std::string baseDir = !overrideBaseDir.empty()
                            ? overrideBaseDir
                            : (!g_user_db_dir.empty() ? g_user_db_dir : getDefaultAppDataDir());
  if (baseDir.empty()) {
    return failJson("UNAVAILABLE_DATA_DIR");
  }

  std::string fullPath = baseDir + "/models/" + filename;
  struct stat st {};
  if (stat(fullPath.c_str(), &st) != 0 || !S_ISREG(st.st_mode)) {
    return "{\"exists\":false,\"path\":null,\"byteSize\":0,\"validHeader\":false,\"ggufVersion\":0}";
  }

  uint64_t byteSize = st.st_size > 0 ? static_cast<uint64_t>(st.st_size) : 0ULL;
  bool validHeader = false;
  uint32_t ggufVersion = 0;

  FILE* fp = fopen(fullPath.c_str(), "rb");
  if (fp) {
    unsigned char hdr[8] = {0};
    if (fread(hdr, 1, 8, fp) == 8) {
      if (hdr[0] == 'G' && hdr[1] == 'G' && hdr[2] == 'U' && hdr[3] == 'F') {
        ggufVersion = static_cast<uint32_t>(hdr[4]) |
                      (static_cast<uint32_t>(hdr[5]) << 8) |
                      (static_cast<uint32_t>(hdr[6]) << 16) |
                      (static_cast<uint32_t>(hdr[7]) << 24);
        validHeader = (byteSize > 0ULL && ggufVersion >= 2 && ggufVersion <= 10);
      }
    }
    fclose(fp);
  }

  std::ostringstream oss;
  oss << "{\"exists\":true,\"path\":\"" << jsonEscape(fullPath) << "\","
      << "\"byteSize\":" << byteSize << ","
      << "\"validHeader\":" << (validHeader ? "true" : "false") << ","
      << "\"ggufVersion\":" << ggufVersion << "}";
  return oss.str();
}

std::vector<double> resolveTimePreviewCore(
    int year,
    int month,
    int day,
    int hour,
    int minute,
    int second,
    const std::string& ianaTimezone,
    bool hasManualOffset,
    int32_t manualOffsetMinutes,
    int dstFold) {
  ResolvedTime rt = resolveWallClockTime(
      year, month, day, hour, minute, second,
      ianaTimezone, hasManualOffset, manualOffsetMinutes, dstFold);
  return {
      static_cast<double>(rt.offsetSec) / 60.0,
      static_cast<double>(rt.dstStatus),
  };
}

std::vector<double> computeVargaLagnaMarginsCore(
    double jdUt1,
    int ayanamsaCode,
    double latitude,
    double longitude,
    int houseSystem,
    const std::vector<int>& vargaNumbers) {
  std::lock_guard<std::mutex> lock(g_ephem_mutex);
  int epheFlag = g_has_se1_files ? SEFLG_SWIEPH : SEFLG_MOSEPH;
  swe_set_sid_mode(ayanamsaCode, 0.0, 0.0);
  int hsysChar = houseSystem ? houseSystem : 'P';
  double ascLon = evalAscendant(jdUt1, epheFlag, latitude, longitude, hsysChar);

  std::vector<double> out;
  out.reserve(vargaNumbers.size());
  for (int v : vargaNumbers) {
    if (std::isnan(ascLon) || v < 1 || v > 60) {
      out.push_back(std::numeric_limits<double>::quiet_NaN());
      continue;
    }
    if (v == 30) {
      int baseB = vargaAscBucket(ascLon, 30);
      double fwd = bisectIrregularVargaMinutes(jdUt1, baseB, 30, 120.0, true, epheFlag, latitude, longitude, hsysChar);
      double bwd = bisectIrregularVargaMinutes(jdUt1, baseB, 30, 120.0, false, epheFlag, latitude, longitude, hsysChar);
      out.push_back(std::min(fwd, bwd));
    } else {
      double span = 30.0 / static_cast<double>(v);
      int windowMin = v <= 2 ? 240 : (v <= 24 ? 60 : 30);
      double margin = nearestMarginMinutes(jdUt1, ascLon, span, windowMin, epheFlag, latitude, longitude, hsysChar, false, ayanamsaCode);
      out.push_back(margin);
    }
  }
  return out;
}

} // namespace astro
