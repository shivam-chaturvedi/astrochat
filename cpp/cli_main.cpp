#include "AstroEngineCore.h"
#include <cmath>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <string>
#include <unordered_map>

namespace {
std::string jEsc(const std::string& s) {
  std::string out;
  out.reserve(s.size() + 8);
  for (unsigned char c : s) {
    if (c == '\\') out += "\\\\";
    else if (c == '"') out += "\\\"";
    else if (c == '\n') out += "\\n";
    else if (c == '\r') out += "\\r";
    else if (c == '\t') out += "\\t";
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

std::string parseJsonStrTok(const std::string& s, size_t& i) {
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

std::unordered_map<std::string, std::string> parseSimpleObjLine(const std::string& s) {
  std::unordered_map<std::string, std::string> map;
  size_t i = 0;
  auto skipW = [&]() {
    while (i < s.size() && (s[i] == ' ' || s[i] == '\t' || s[i] == '\r' || s[i] == '\n')) ++i;
  };
  skipW();
  if (i >= s.size() || s[i] != '{') return map;
  ++i;
  while (i < s.size()) {
    skipW();
    if (i >= s.size() || s[i] == '}') break;
    if (s[i] == ',') { ++i; continue; }
    if (s[i] != '"') break;
    std::string k = parseJsonStrTok(s, i);
    skipW();
    if (i >= s.size() || s[i] != ':') break;
    ++i;
    skipW();
    if (i >= s.size()) break;
    if (s[i] == '"') {
      map[k] = parseJsonStrTok(s, i);
    } else {
      size_t start = i;
      while (i < s.size() && s[i] != ',' && s[i] != '}') ++i;
      map[k] = s.substr(start, i - start);
    }
  }
  return map;
}

void printDoubleVec(const std::vector<double>& v) {
  std::cout << std::setprecision(15) << "[";
  for (size_t i = 0; i < v.size(); ++i) {
    if (i > 0) std::cout << ",";
    if (std::isnan(v[i]) || std::isinf(v[i])) std::cout << "null";
    else std::cout << v[i];
  }
  std::cout << "]\n";
}

bool extractJsonStr(const std::string& json, const std::string& key, std::string& out) {
  std::string pat = "\"" + key + "\":\"";
  auto pos = json.find(pat);
  if (pos == std::string::npos) return false;
  pos += pat.size();
  auto end = json.find('"', pos);
  if (end == std::string::npos) return false;
  out = json.substr(pos, end - pos);
  return true;
}

bool extractJsonNum(const std::string& json, const std::string& key, double& out) {
  std::string pat = "\"" + key + "\":";
  auto pos = json.find(pat);
  if (pos == std::string::npos) return false;
  pos += pat.size();
  while (pos < json.size() && json[pos] == ' ') ++pos;
  if (pos >= json.size()) return false;
  char* endPtr = nullptr;
  out = std::strtod(json.c_str() + pos, &endPtr);
  return endPtr != json.c_str() + pos;
}

bool extractJsonBool(const std::string& json, const std::string& key, bool& out) {
  std::string pat = "\"" + key + "\":";
  auto pos = json.find(pat);
  if (pos == std::string::npos) return false;
  pos += pat.size();
  while (pos < json.size() && json[pos] == ' ') ++pos;
  if (json.compare(pos, 4, "true") == 0) { out = true; return true; }
  if (json.compare(pos, 5, "false") == 0) { out = false; return true; }
  return false;
}
} // namespace

int main(int argc, char** argv) {
  if (argc < 2) {
    std::cerr << "Usage:\n"
              << "  astro_cli init <dbDir>\n"
              << "  astro_cli batch_json <json> <dbDir>\n"
              << "  astro_cli instant <jd> <ayan> <node> <lat> <lon> <dbDir>\n"
              << "  astro_cli scan <startJd> <endJd> <step> <ayan> <node> <dbDir>\n"
              << "  astro_cli panchanga <jd> <ayan> <dbDir>\n"
              << "  astro_cli search_json <dbDir> <query> [bias] [limit]\n"
              << "  astro_cli db_worker <dbDir>\n";
    return 1;
  }

  std::string cmd = argv[1];

  if (cmd == "init" && argc >= 3) {
    auto info = astro::initEngineCore("", argv[2]);
    std::cout << "{\"swephVersion\":\"" << jEsc(info.swephVersion)
              << "\",\"tzdataVersion\":\"" << jEsc(info.tzdataVersion)
              << "\",\"ephemerisAssetHash\":\"" << jEsc(info.ephemerisAssetHash)
              << "\",\"placesCount\":" << info.placesCount << "}\n";
    return 0;
  }

  if (cmd == "batch_json" && argc >= 4) {
    astro::initEngineCore("", argv[3]);
    std::string j = argv[2];
    astro::BatchRequest req{};
    double d = 0;
    bool b = false;
    std::string s;
    req.year = extractJsonNum(j, "year", d) ? static_cast<int>(d) : 2000;
    req.month = extractJsonNum(j, "month", d) ? static_cast<int>(d) : 1;
    req.day = extractJsonNum(j, "day", d) ? static_cast<int>(d) : 1;
    req.hour = extractJsonNum(j, "hour", d) ? static_cast<int>(d) : 12;
    req.minute = extractJsonNum(j, "minute", d) ? static_cast<int>(d) : 0;
    req.second = extractJsonNum(j, "second", d) ? static_cast<int>(d) : 0;
    req.ianaTimezone = extractJsonStr(j, "ianaTimezone", s) ? s : "UTC";
    req.hasManualOffset = extractJsonBool(j, "hasManualOffset", b) ? b : false;
    req.manualOffsetMinutes = extractJsonNum(j, "manualOffsetMinutes", d) ? static_cast<int32_t>(d) : 0;
    req.dstFold = extractJsonNum(j, "dstFold", d) ? static_cast<int>(d) : 0;
    req.latitude = extractJsonNum(j, "latitude", d) ? d : 0.0;
    req.longitude = extractJsonNum(j, "longitude", d) ? d : 0.0;
    req.altitudeMeters = extractJsonNum(j, "altitudeMeters", d) ? d : 0.0;
    req.ayanamsaCode = extractJsonNum(j, "ayanamsaCode", d) ? static_cast<int>(d) : 1;
    req.nodeMode = extractJsonNum(j, "nodeMode", d) ? static_cast<int>(d) : 0;
    req.houseSystem = extractJsonNum(j, "houseSystem", d) ? static_cast<int>(d) : 'P';
    req.sunriseFlags = extractJsonNum(j, "sunriseFlags", d) ? static_cast<int>(d) : (256 | 512);
    req.ephemModeReq = extractJsonNum(j, "ephemModeReq", d) ? static_cast<int>(d) : 1;
    req.includeSensitivityScan = extractJsonBool(j, "includeSensitivityScan", b) ? b : true;
    printDoubleVec(astro::computeBirthBatch(req));
    return 0;
  }

  if (cmd == "instant" && argc >= 8) {
    astro::initEngineCore("", argv[7]);
    printDoubleVec(astro::computeInstantProbe(
        std::stod(argv[2]), std::stoi(argv[3]), std::stoi(argv[4]),
        std::stod(argv[5]), std::stod(argv[6])));
    return 0;
  }

  if (cmd == "scan" && argc >= 8) {
    astro::initEngineCore("", argv[7]);
    printDoubleVec(astro::computeTransitScanBatch(
        std::stod(argv[2]), std::stod(argv[3]), std::stod(argv[4]),
        std::stoi(argv[5]), std::stoi(argv[6])));
    return 0;
  }

  if (cmd == "panchanga" && argc >= 5) {
    astro::initEngineCore("", argv[4]);
    printDoubleVec(astro::findPanchangaCrossingsBatch(std::stod(argv[2]), std::stoi(argv[3])));
    return 0;
  }

  if (cmd == "search_json" && argc >= 4) {
    astro::initEngineCore("", argv[2]);
    std::string bias = argc >= 5 ? argv[4] : "IN";
    int limit = argc >= 6 ? std::stoi(argv[5]) : 40;
    auto hits = astro::searchPlacesDb(argv[3], bias, limit);
    std::cout << "[";
    for (size_t i = 0; i < hits.size(); ++i) {
      const auto& h = hits[i];
      if (i > 0) std::cout << ",";
      std::cout << "{\"geonameId\":" << h.geonameId
                << ",\"name\":\"" << jEsc(h.name) << "\""
                << ",\"district\":\"" << jEsc(h.district) << "\""
                << ",\"state\":\"" << jEsc(h.state) << "\""
                << ",\"countryCode\":\"" << jEsc(h.countryCode) << "\""
                << ",\"countryName\":\"" << jEsc(h.countryName) << "\""
                << ",\"latitude\":" << std::setprecision(7) << h.latitude
                << ",\"longitude\":" << std::setprecision(7) << h.longitude
                << ",\"timezone\":\"" << jEsc(h.timezone) << "\""
                << ",\"population\":" << h.population
                << ",\"featureCode\":\"" << jEsc(h.featureCode) << "\"}";
    }
    std::cout << "]\n";
    return 0;
  }

  if (cmd == "resolve_time_preview" && argc >= 12) {
    try {
      printDoubleVec(astro::resolveTimePreviewCore(
          std::stoi(argv[2]),
          std::stoi(argv[3]),
          std::stoi(argv[4]),
          std::stoi(argv[5]),
          std::stoi(argv[6]),
          std::stoi(argv[7]),
          argv[8],
          std::string(argv[9]) == "1" || std::string(argv[9]) == "true",
          std::stoi(argv[10]),
          std::stoi(argv[11])));
      return 0;
    } catch (const std::exception& ex) {
      std::cerr << ex.what() << "\n";
      return 2;
    }
  }

  if (cmd == "db_worker" && argc >= 3) {
    astro::initEngineCore("", argv[2]);
    std::string line;
    while (std::getline(std::cin, line)) {
      if (line.empty()) continue;
      auto obj = parseSimpleObjLine(line);
      std::string op = obj["op"];
      try {
        if (op == "quick_check") {
          std::string res = astro::dbQuickCheckCore();
          std::cout << "{\"ok\":true,\"raw\":" << res << "}\n" << std::flush;
        } else if (op == "quarantine_corrupt") {
          std::string res = astro::dbQuarantineCorruptCore();
          std::cout << "{\"ok\":true,\"raw\":" << res << "}\n" << std::flush;
        } else if (op == "prune_quarantine") {
          int days = obj.count("maxAgeDays") ? std::stoi(obj["maxAgeDays"]) : 14;
          int cnt = obj.count("maxCount") ? std::stoi(obj["maxCount"]) : 1;
          astro::dbPruneQuarantineFilesCore(days, cnt);
          std::cout << "{\"ok\":true}\n" << std::flush;
        } else if (op == "begin_tx") {
          std::string tok = astro::dbBeginTxCore();
          std::cout << "{\"ok\":true,\"txToken\":\"" << jEsc(tok) << "\"}\n" << std::flush;
        } else if (op == "commit_tx") {
          std::string res = astro::dbCommitTxCore(obj["txToken"]);
          std::cout << "{\"ok\":true,\"raw\":" << res << "}\n" << std::flush;
        } else if (op == "rollback_tx") {
          std::string res = astro::dbRollbackTxCore(obj["txToken"]);
          std::cout << "{\"ok\":true,\"raw\":" << res << "}\n" << std::flush;
        } else if (op == "query") {
          std::string res = astro::dbQueryCore(obj["sql"], obj["paramsJson"], obj["txToken"]);
          std::cout << "{\"ok\":true,\"raw\":" << res << "}\n" << std::flush;
        } else if (op == "exec") {
          std::string res = astro::dbExecCore(obj["sql"], obj["paramsJson"], obj["txToken"]);
          std::cout << "{\"ok\":true,\"raw\":" << res << "}\n" << std::flush;
        } else if (op == "exec_batch") {
          std::string res = astro::dbExecTransactionBatchCore(obj["opsJson"]);
          std::cout << "{\"ok\":true,\"raw\":" << res << "}\n" << std::flush;
        } else if (op == "exec_script") {
          std::string res = astro::dbExecScriptCore(obj["sqlScript"], obj["txToken"]);
          std::cout << "{\"ok\":true,\"raw\":" << res << "}\n" << std::flush;
        } else if (op == "purge_all") {
          std::string res = astro::dbPurgeAllFilesCore();
          std::cout << "{\"ok\":true,\"raw\":" << res << "}\n" << std::flush;
        } else if (op == "check_model") {
          std::string fn = obj.count("filename") ? obj["filename"] : "";
          std::string overrideDir = obj.count("dbDir") ? obj["dbDir"] : "";
          std::string res = astro::checkLocalModelFileCore(fn, overrideDir);
          std::cout << "{\"ok\":true,\"raw\":" << res << "}\n" << std::flush;
        } else if (op == "reinit") {
          astro::initEngineCore("", obj.count("dbDir") ? obj["dbDir"] : argv[2]);
          std::cout << "{\"ok\":true}\n" << std::flush;
        } else if (op == "simulate_invalidate") {
          astro::rollbackOrphanedUserTx();
          std::cout << "{\"ok\":true}\n" << std::flush;
        } else if (op == "set_watchdog_ttl_ms") {
          int64_t ms = obj.count("ttlMs") ? std::stoll(obj["ttlMs"]) : 10000;
          astro::setTxWatchdogTtlMsForTest(ms);
          std::cout << "{\"ok\":true}\n" << std::flush;
        } else if (op == "quit") {
          std::cout << "{\"ok\":true}\n" << std::flush;
          break;
        } else {
          std::cout << "{\"ok\":false,\"error\":\"UNKNOWN_WORKER_OP\"}\n" << std::flush;
        }
      } catch (const std::exception& ex) {
        std::cout << "{\"ok\":false,\"error\":\"" << jEsc(ex.what()) << "\"}\n" << std::flush;
      }
    }
    return 0;
  }

  if (cmd == "varga_margins" && argc >= 9) {
    astro::initEngineCore("", argv[8]);
    std::vector<int> vargas;
    std::stringstream ss(argv[7]);
    std::string tok;
    while (std::getline(ss, tok, ',')) {
      if (!tok.empty()) vargas.push_back(std::stoi(tok));
    }
    printDoubleVec(astro::computeVargaLagnaMarginsCore(
        std::stod(argv[2]),
        std::stoi(argv[3]),
        std::stod(argv[4]),
        std::stod(argv[5]),
        std::stoi(argv[6]),
        vargas));
    return 0;
  }

  if (cmd == "utc_to_local" && argc >= 4) {
    try {
      auto r = astro::resolveUtcToLocalCore(std::stoll(argv[2]), argv[3]);
      printDoubleVec({
          static_cast<double>(r.year),
          static_cast<double>(r.month),
          static_cast<double>(r.day),
          static_cast<double>(r.hour),
          static_cast<double>(r.minute),
          static_cast<double>(r.second),
          static_cast<double>(r.offsetSec) / 60.0,
          static_cast<double>(r.dstStatus),
          static_cast<double>(r.utcEpochSec),
      });
      return 0;
    } catch (const std::exception& ex) {
      std::cerr << ex.what() << "\n";
      return 2;
    }
  }

  if (cmd == "wall_to_utc" && argc >= 10) {
    try {
      printDoubleVec(astro::resolveWallClockToUtcCore(
          std::stoi(argv[2]),
          std::stoi(argv[3]),
          std::stoi(argv[4]),
          std::stoi(argv[5]),
          std::stoi(argv[6]),
          std::stoi(argv[7]),
          argv[8],
          std::stoi(argv[9])));
      return 0;
    } catch (const std::exception& ex) {
      std::cerr << ex.what() << "\n";
      return 2;
    }
  }

  if (cmd == "day_bounds" && argc >= 9) {
    try {
      printDoubleVec(astro::computeVedicDayBoundsCore(
          std::stoi(argv[2]),
          std::stoi(argv[3]),
          std::stoi(argv[4]),
          argv[5],
          std::stod(argv[6]),
          std::stod(argv[7]),
          std::stoi(argv[8])));
      return 0;
    } catch (const std::exception& ex) {
      std::cerr << ex.what() << "\n";
      return 2;
    }
  }

  if (cmd == "search" && argc >= 4) {
    auto info = astro::initEngineCore("", argv[2]);
    std::cout << "DB Places: " << info.placesCount << " | TZ ver: " << info.tzdataVersion << "\n";
    std::string bias = argc >= 5 ? argv[4] : "IN";
    int limit = argc >= 6 ? std::stoi(argv[5]) : 5;
    auto hits = astro::searchPlacesDb(argv[3], bias, limit);
    for (const auto& h : hits) {
      std::cout << h.geonameId << "\t" << h.name << "\t" << h.district << "\t" << h.state
                << "\t" << h.countryCode << "\t" << h.latitude << "\t" << h.longitude << "\t" << h.timezone << "\n";
    }
    return 0;
  }

  if (cmd == "birth" && argc >= 11) {
    std::string epheDir = argc >= 14 ? argv[13] : "";
    std::string dbDir = argc >= 15 ? argv[14] : "";
    auto info = astro::initEngineCore(epheDir, dbDir);

    astro::BatchRequest req{};
    req.year = std::stoi(argv[2]);
    req.month = std::stoi(argv[3]);
    req.day = std::stoi(argv[4]);
    req.hour = std::stoi(argv[5]);
    req.minute = std::stoi(argv[6]);
    req.second = std::stoi(argv[7]);
    req.ianaTimezone = argv[8];
    req.hasManualOffset = false;
    req.manualOffsetMinutes = 0;
    req.dstFold = 0;
    req.latitude = std::stod(argv[9]);
    req.longitude = std::stod(argv[10]);
    req.altitudeMeters = 0.0;
    req.ayanamsaCode = argc >= 12 ? std::stoi(argv[11]) : 1;
    req.nodeMode = argc >= 13 ? std::stoi(argv[12]) : 0;
    req.houseSystem = 'P';
    req.sunriseFlags = 256 | 512;
    req.ephemModeReq = 1;
    req.includeSensitivityScan = true;

    auto out = astro::computeBirthBatch(req);
    std::cout << std::fixed << std::setprecision(9);
    std::cout << "{\"swephVersion\":\"" << info.swephVersion << "\",\"tzdataVersion\":\"" << info.tzdataVersion
              << "\",\"jdUt1\":" << out[0] << ",\"jdTt\":" << out[1] << ",\"deltaTSec\":" << out[2]
              << ",\"ayanamsaDeg\":" << out[3] << ",\"tzOffsetMin\":" << out[4]
              << ",\"dstStatus\":" << static_cast<int>(out[5]) << ",\"ephemModeUsed\":" << static_cast<int>(out[6])
              << ",\"ascendant\":" << out[62] << ",\"mc\":" << out[63]
              << ",\"d1MarginMin\":" << out[82] << ",\"d9MarginMin\":" << out[83]
              << ",\"d60MarginMin\":" << out[85] << ",\"moonNakMarginMin\":" << out[86] << ",\"bodies\":[";
    for (int i = 0; i < 12; ++i) {
      if (i > 0) std::cout << ",";
      std::cout << "{\"lon\":" << out[14 + i * 4] << ",\"speed\":" << out[14 + i * 4 + 3] << "}";
    }
    std::cout << "]}\n";
    return 0;
  }

  if (cmd == "check_model" && argc >= 4) {
    std::cout << astro::checkLocalModelFileCore(argv[2], argv[3]) << "\n";
    return 0;
  }

  return 1;
}
