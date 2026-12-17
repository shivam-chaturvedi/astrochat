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
#include <cmath>
#include <cstdio>
#include <cstring>
#include <limits>
#include <mutex>
#include <stdexcept>

namespace astro {

namespace {

std::mutex g_engine_mutex;
sqlite3* g_places_db = nullptr;
sqlite3* g_user_db = nullptr;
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

double computeRiseSet(double jdUt0, int ipl, int rsmi, int epheFlag, double lat, double lon, double alt) {
  double geopos[3] = {lon, lat, alt};
  double tret = 0.0;
  char serr[AS_MAXCH] = {0};
  int rc = swe_rise_trans(jdUt0, ipl, nullptr, epheFlag, rsmi, geopos, 1013.25, 15.0, &tret, serr);
  if (rc < 0) return std::numeric_limits<double>::quiet_NaN();
  return tret;
}

} // namespace

NativeInitOutput initEngineCore(const std::string& epheDir, const std::string& dbDir) {
  std::lock_guard<std::mutex> lock(g_engine_mutex);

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
  if (!resolvedDbDir.empty()) {
    std::string placesPath = resolvedDbDir + "/astro_places.sqlite";
    if (fileExists(placesPath)) {
      sqlite3_open_v2(placesPath.c_str(), &g_places_db, SQLITE_OPEN_READONLY | SQLITE_OPEN_NOMUTEX, nullptr);
    }

    if (g_user_db) {
      sqlite3_close(g_user_db);
      g_user_db = nullptr;
    }
    std::string userPath = resolvedDbDir + "/astro_user.sqlite";
    if (sqlite3_open_v2(userPath.c_str(), &g_user_db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_NOMUTEX, nullptr) == SQLITE_OK) {
      const char* ddl =
          "CREATE TABLE IF NOT EXISTS kv_store ("
          "  namespace TEXT NOT NULL,"
          "  key TEXT NOT NULL,"
          "  value_json TEXT NOT NULL,"
          "  updated_at INTEGER NOT NULL,"
          "  PRIMARY KEY (namespace, key)"
          ");";
      sqlite3_exec(g_user_db, ddl, nullptr, nullptr, nullptr);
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
  std::lock_guard<std::mutex> lock(g_engine_mutex);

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
  int64_t localMidEpoch = civilToEpochSec(req.year, req.month, req.day, 0, 0, 0) - static_cast<int64_t>(rt.offsetSec);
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
  std::lock_guard<std::mutex> lock(g_engine_mutex);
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
    swe_calc_ut(jdUt1, ids[i], epheFlag | SEFLG_SIDEREAL | SEFLG_SPEED, xx, serr);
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
  std::lock_guard<std::mutex> lock(g_engine_mutex);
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
      swe_calc_ut(jd, ids[i], epheFlag | SEFLG_SIDEREAL | SEFLG_SPEED, xx, serr);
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
  std::lock_guard<std::mutex> lock(g_engine_mutex);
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

std::vector<PlaceSearchHit> searchPlacesDb(const std::string& query, const std::string& countryBias, int limit) {
  std::lock_guard<std::mutex> lock(g_engine_mutex);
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

std::string execUserSqlJson(const std::string& op, const std::string& key, const std::string& payload) {
  std::lock_guard<std::mutex> lock(g_engine_mutex);
  if (!g_user_db) return "{\"ok\":false,\"error\":\"USER_DB_NOT_INIT\"}";

  // Separate namespace and key safely
  std::string ns = "app";
  std::string itemKey = key;
  size_t colon = key.find(':');
  if (colon != std::string::npos) {
    ns = key.substr(0, colon);
    itemKey = key.substr(colon + 1);
  }

  if (op == "get") {
    sqlite3_stmt* stmt = nullptr;
    if (sqlite3_prepare_v2(g_user_db, "SELECT value_json FROM kv_store WHERE namespace=? AND key=?", -1, &stmt, nullptr) == SQLITE_OK) {
      sqlite3_bind_text(stmt, 1, ns.c_str(), -1, SQLITE_TRANSIENT);
      sqlite3_bind_text(stmt, 2, itemKey.c_str(), -1, SQLITE_TRANSIENT);
      if (sqlite3_step(stmt) == SQLITE_ROW) {
        const unsigned char* val = sqlite3_column_text(stmt, 0);
        std::string res = val ? reinterpret_cast<const char*>(val) : "null";
        sqlite3_finalize(stmt);
        return res;
      }
      sqlite3_finalize(stmt);
    }
    return "null";
  }

  if (op == "set") {
    sqlite3_stmt* stmt = nullptr;
    const char* sql =
        "INSERT INTO kv_store(namespace, key, value_json, updated_at) VALUES(?,?,?,strftime('%s','now')) "
        "ON CONFLICT(namespace, key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at";
    if (sqlite3_prepare_v2(g_user_db, sql, -1, &stmt, nullptr) == SQLITE_OK) {
      sqlite3_bind_text(stmt, 1, ns.c_str(), -1, SQLITE_TRANSIENT);
      sqlite3_bind_text(stmt, 2, itemKey.c_str(), -1, SQLITE_TRANSIENT);
      sqlite3_bind_text(stmt, 3, payload.c_str(), -1, SQLITE_TRANSIENT);
      int rc = sqlite3_step(stmt);
      sqlite3_finalize(stmt);
      return rc == SQLITE_DONE ? "{\"ok\":true}" : "{\"ok\":false}";
    }
    return "{\"ok\":false}";
  }

  if (op == "del") {
    sqlite3_stmt* stmt = nullptr;
    if (sqlite3_prepare_v2(g_user_db, "DELETE FROM kv_store WHERE namespace=? AND key=?", -1, &stmt, nullptr) == SQLITE_OK) {
      sqlite3_bind_text(stmt, 1, ns.c_str(), -1, SQLITE_TRANSIENT);
      sqlite3_bind_text(stmt, 2, itemKey.c_str(), -1, SQLITE_TRANSIENT);
      sqlite3_step(stmt);
      sqlite3_finalize(stmt);
    }
    return "{\"ok\":true}";
  }

  if (op == "purge_all") {
    sqlite3_exec(g_user_db, "DELETE FROM kv_store; VACUUM;", nullptr, nullptr, nullptr);
    return "{\"ok\":true}";
  }

  return "{\"ok\":false,\"error\":\"UNKNOWN_OP\"}";
}

} // namespace astro
