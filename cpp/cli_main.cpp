#include "AstroEngineCore.h"
#include <cmath>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <string>

namespace {
std::string jEsc(const std::string& s) {
  std::string out;
  out.reserve(s.size() + 8);
  for (char c : s) {
    if (c == '\\') out += "\\\\";
    else if (c == '"') out += "\\\"";
    else if (c == '\n') out += "\\n";
    else if (c == '\r') out += "\\r";
    else if (c == '\t') out += "\\t";
    else out += c;
  }
  return out;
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
              << "  astro_cli sql <dbDir> <op> <key> [payload]\n";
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

  if (cmd == "sql" && argc >= 5) {
    astro::initEngineCore("", argv[2]);
    std::string payload = argc >= 6 ? argv[5] : "";
    auto res = astro::execUserSqlJson(argv[3], argv[4], payload);
    std::cout << "{\"result\":\"" << jEsc(res) << "\"}\n";
    return 0;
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

  return 1;
}
