#pragma once
#include <cstdint>
#include <string>

namespace astro {

enum class DstStatus : int {
  STANDARD = 0,
  DST = 1,
  FOLD_0 = 2,
  FOLD_1 = 3,
  GAP_ADJUSTED = 4,
  MANUAL_OVERRIDE = 5,
  FALLBACK_OFFSET = 6,
};

struct ResolvedTime {
  int64_t utcEpochSec;
  int32_t offsetSec;
  DstStatus dstStatus;
  std::string zoneRule;
  std::string tzdataVersion;
  int utcYear;
  int utcMonth;
  int utcDay;
  int utcHour;
  int utcMinute;
  double utcSecond;
};

struct ResolvedLocalTime {
  int64_t utcEpochSec;
  int32_t offsetSec;
  DstStatus dstStatus;
  std::string zoneRule;
  std::string tzdataVersion;
  int year;
  int month;
  int day;
  int hour;
  int minute;
  int second;
  bool isFallback;
};

// Converts proleptic/Gregorian calendar date-time to UTC epoch seconds (1970-01-01 00:00:00)
int64_t civilToEpochSec(int year, int month, int day, int hour, int minute, int second);
void epochSecToCivil(int64_t epochSec, int& year, int& month, int& day, int& hour, int& minute, int& second);

// Deterministic pinned tzdata lookup (1850..2100); returns FALLBACK_OFFSET (6) if timezone name is unknown and no manual override given.
ResolvedTime resolveWallClockTime(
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

// O(log N) binary search over pinned kTzTransitions converting UTC epoch -> local civil wall clock & offset.
ResolvedLocalTime resolveUtcToLocal(int64_t utcEpochSec, const std::string& ianaTimezone);

} // namespace astro
