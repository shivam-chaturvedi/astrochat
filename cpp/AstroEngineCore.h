#pragma once
#include "TzResolver.h"
#include <string>
#include <vector>

namespace astro {

struct NativeInitOutput {
  std::string swephVersion;
  std::string tzdataVersion;
  std::string ephemerisAssetHash;
  int placesCount;
};

struct BatchRequest {
  int year;
  int month;
  int day;
  int hour;
  int minute;
  int second;
  std::string ianaTimezone;
  bool hasManualOffset;
  int32_t manualOffsetMinutes;
  int dstFold;
  double latitude;
  double longitude;
  double altitudeMeters;
  int ayanamsaCode;   // 1 = Lahiri, 3 = Raman, 5 = KP, 27 = True Citra, 7 = Yukteshwar
  int nodeMode;       // 0 = Mean Node, 1 = True Node
  int houseSystem;    // 'P' Placidus, 'W' Whole sign
  int sunriseFlags;   // 0 = Apparent upper limb w/ refraction, 256|512 = Hindu center geometric
  int ephemModeReq;   // 0 = SWIEPH_STRICT, 1 = ALLOW_MOSEPH_EXPLICIT
  bool includeSensitivityScan;
};

struct PlaceSearchHit {
  int64_t geonameId;
  std::string name;
  std::string district;
  std::string state;
  std::string countryCode;
  std::string countryName;
  double latitude;
  double longitude;
  std::string timezone;
  int64_t population;
  std::string featureCode;
};

// Packed array layout size for computeBirthBatch:
// [0..13]:   meta (jdUt1, jdTt, deltaTSec, ayanamsaDeg, tzOffsetMin, dstStatus, ephemModeUsed,
//                  utcY, utcM, utcD, utcH, utcMin, utcSec, birthEpochSec)  -> 14
// [14..61]:  12 bodies * 4 (lon, lat, distAu, speedLon) -> 48
//            Order: Su(0), Mo(1), Ma(2), Me(3), Ju(4), Ve(5), Sa(6), Ra(7), Ke(8), Ur(9), Ne(10), Pl(11)
// [62..75]:  Asc, MC, 12 cusps -> 14
// [76..81]:  prevSunriseJd, sunriseJd, sunsetJd, nextSunriseJd, moonriseJd, moonsetJd -> 6 (NaN if polar)
// [82..88]:  sensitivity margins (min): d1Lagna, d9Lagna, d10Lagna, d60Lagna, moonNak, moonPada, dashaLord -> 7
constexpr int kBatchFloatCount = 89;

NativeInitOutput initEngineCore(const std::string& epheDir, const std::string& dbDir);
std::vector<double> computeBirthBatch(const BatchRequest& req);
std::vector<double> computeInstantProbe(double jdUt1, int ayanamsaCode, int nodeMode, double latitude, double longitude);
std::vector<double> computeTransitScanBatch(double startJd, double endJd, double stepDays, int ayanamsaCode, int nodeMode);
std::vector<double> findPanchangaCrossingsBatch(double birthJd, int ayanamsaCode);

ResolvedLocalTime resolveUtcToLocalCore(int64_t utcEpochSec, const std::string& ianaTimezone);
// Returns [utcEpochSec, jdUt1, jdTt, offsetMinutes, dstStatus]
std::vector<double> resolveWallClockToUtcCore(
    int year, int month, int day, int hour, int minute, int second,
    const std::string& ianaTimezone, int dstFold);
// Returns [M_d_jdUt1, M_next_jdUt1, sr_d_jdUt1 (NaN if none), ss_d_jdUt1 (NaN if none), B_d_jdUt1, B_next_jdUt1, statusCode (0=astro,1=midnight_sun,2=polar_night)]
std::vector<double> computeVedicDayBoundsCore(
    int year, int month, int day, const std::string& ianaTimezone,
    double latitude, double longitude, int sunriseFlags);

std::vector<PlaceSearchHit> searchPlacesDb(const std::string& query, const std::string& countryBias, int limit);

// Guarded relational SQLite primitives (astro_user.sqlite)
void rollbackOrphanedUserTx();
void setTxWatchdogTtlMsForTest(int64_t ttlMs);
std::string dbQuickCheckCore();
std::string dbQuarantineCorruptCore();
void dbPruneQuarantineFilesCore(int maxAgeDays, int maxCount);
std::string dbBeginTxCore();
std::string dbCommitTxCore(const std::string& txToken);
std::string dbRollbackTxCore(const std::string& txToken);
std::string dbQueryCore(const std::string& sql, const std::string& paramsJson, const std::string& txToken);
std::string dbExecCore(const std::string& sql, const std::string& paramsJson, const std::string& txToken);
std::string dbExecTransactionBatchCore(const std::string& opsJson);
std::string dbExecScriptCore(const std::string& sqlScript, const std::string& txToken);
std::string dbPurgeAllFilesCore();
std::string checkLocalModelFileCore(
    const std::string& filename,
    const std::string& overrideBaseDir = "");

// Lightweight timezone/DST probe for Birth Form UI without full batch synthesis
// Returns [offsetMinutes, dstStatus]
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
    int dstFold);

std::vector<double> computeVargaLagnaMarginsCore(
    double jdUt1,
    int ayanamsaCode,
    double latitude,
    double longitude,
    int houseSystem,
    const std::vector<int>& vargaNumbers);

} // namespace astro
