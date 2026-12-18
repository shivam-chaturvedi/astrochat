#include "TzResolver.h"
#include "tzdata_generated.h"

#include <algorithm>
#include <cmath>
#include <cstdio>

namespace astro {

// Howard Hinnant's civil-from-days / days-from-civil algorithm (Public Domain)
static int64_t daysFromCivil(int64_t y, unsigned m, unsigned d) {
  y -= m <= 2;
  const int64_t era = (y >= 0 ? y : y - 399) / 400;
  const unsigned yoe = static_cast<unsigned>(y - era * 400);
  const unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097 + static_cast<int64_t>(doe) - 719468;
}

static void civilFromDays(int64_t z, int& yOut, int& mOut, int& dOut) {
  z += 719468;
  const int64_t era = (z >= 0 ? z : z - 146096) / 146097;
  const unsigned doe = static_cast<unsigned>(z - era * 146097);
  const unsigned yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
  const int64_t y = static_cast<int64_t>(yoe) + era * 400;
  const unsigned doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  const unsigned mp = (5 * doy + 2) / 153;
  const unsigned d = doy - (153 * mp + 2) / 5 + 1;
  const unsigned m = mp + (mp < 10 ? 3 : -9);
  yOut = static_cast<int>(y + (m <= 2));
  mOut = static_cast<int>(m);
  dOut = static_cast<int>(d);
}

int64_t civilToEpochSec(int year, int month, int day, int hour, int minute, int second) {
  int64_t days = daysFromCivil(year, static_cast<unsigned>(month), static_cast<unsigned>(day));
  return days * 86400LL + static_cast<int64_t>(hour) * 3600LL + static_cast<int64_t>(minute) * 60LL + static_cast<int64_t>(second);
}

void epochSecToCivil(int64_t epochSec, int& year, int& month, int& day, int& hour, int& minute, int& second) {
  int64_t days = epochSec >= 0 ? epochSec / 86400LL : (epochSec - 86399LL) / 86400LL;
  int64_t rem = epochSec - days * 86400LL;
  civilFromDays(days, year, month, day);
  hour = static_cast<int>(rem / 3600LL);
  rem %= 3600LL;
  minute = static_cast<int>(rem / 60LL);
  second = static_cast<int>(rem % 60LL);
}

static std::string formatOffsetLabel(int32_t offsetSec, const char* prefix) {
  int32_t absSec = offsetSec >= 0 ? offsetSec : -offsetSec;
  int32_t hh = absSec / 3600;
  int32_t mm = (absSec % 3600) / 60;
  int32_t ss = absSec % 60;
  char buf[64];
  if (ss != 0) {
    std::snprintf(buf, sizeof(buf), "%s UTC%c%02d:%02d:%02d", prefix, offsetSec >= 0 ? '+' : '-', hh, mm, ss);
  } else {
    std::snprintf(buf, sizeof(buf), "%s UTC%c%02d:%02d", prefix, offsetSec >= 0 ? '+' : '-', hh, mm);
  }
  return std::string(buf);
}

static const astro_tz::TzZoneEntry* findZone(const std::string& name) {
  uint32_t lo = 0;
  uint32_t hi = astro_tz::kTzZoneCount;
  while (lo < hi) {
    uint32_t mid = lo + (hi - lo) / 2;
    int cmp = name.compare(astro_tz::kTzZones[mid].name);
    if (cmp == 0) return &astro_tz::kTzZones[mid];
    if (cmp < 0) hi = mid;
    else lo = mid + 1;
  }
  return nullptr;
}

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
    int dstFold) {
  int64_t localSec = civilToEpochSec(year, month, day, hour, minute, second);
  ResolvedTime res{};
  res.tzdataVersion = astro_tz::kTzdataVersion;

  if (hasManualOffset) {
    res.offsetSec = manualOffsetMinutes * 60;
    res.utcEpochSec = localSec - static_cast<int64_t>(res.offsetSec);
    res.dstStatus = DstStatus::MANUAL_OVERRIDE;
    res.zoneRule = formatOffsetLabel(res.offsetSec, "Recorded");
    int sInt = 0;
    epochSecToCivil(res.utcEpochSec, res.utcYear, res.utcMonth, res.utcDay, res.utcHour, res.utcMinute, sInt);
    res.utcSecond = static_cast<double>(sInt);
    return res;
  }

  std::string lookupName = ianaTimezone.empty() ? "Asia/Kolkata" : ianaTimezone;
  if (lookupName == "Asia/Calcutta") lookupName = "Asia/Kolkata";
  const auto* zone = findZone(lookupName);
  if (!zone) {
    // Try Asia/Kolkata fallback for unrecognized strings only with explicit status
    res.offsetSec = 19800; // +05:30
    res.utcEpochSec = localSec - res.offsetSec;
    res.dstStatus = DstStatus::FALLBACK_OFFSET;
    res.zoneRule = formatOffsetLabel(res.offsetSec, lookupName.c_str());
    int sInt = 0;
    epochSecToCivil(res.utcEpochSec, res.utcYear, res.utcMonth, res.utcDay, res.utcHour, res.utcMinute, sInt);
    res.utcSecond = static_cast<double>(sInt);
    return res;
  }

  const astro_tz::TzTransition* trs = &astro_tz::kTzTransitions[zone->offset];
  const uint32_t count = zone->count;

  // Approximate index search: check intervals i in [0..count-1] where localSec fits [beginLocal, endLocal)
  int matchIndices[4];
  int matchCount = 0;
  for (uint32_t i = 0; i < count; ++i) {
    int64_t utcCand = localSec - static_cast<int64_t>(trs[i].offsetSec);
    bool geStart = (i == 0) ? true : (utcCand >= trs[i].utcEpochSec);
    bool ltEnd = (i + 1 == count) ? true : (utcCand < trs[i + 1].utcEpochSec);
    if (geStart && ltEnd && matchCount < 4) {
      matchIndices[matchCount++] = static_cast<int>(i);
    }
  }

  if (matchCount >= 2) {
    int chosenIdx = (dstFold == 1) ? matchIndices[1] : matchIndices[0];
    const auto& tr = trs[chosenIdx];
    res.offsetSec = tr.offsetSec;
    res.utcEpochSec = localSec - static_cast<int64_t>(tr.offsetSec);
    res.dstStatus = (dstFold == 1) ? DstStatus::FOLD_1 : DstStatus::FOLD_0;
    res.zoneRule = formatOffsetLabel(tr.offsetSec, lookupName.c_str());
  } else if (matchCount == 1) {
    const auto& tr = trs[matchIndices[0]];
    res.offsetSec = tr.offsetSec;
    res.utcEpochSec = localSec - static_cast<int64_t>(tr.offsetSec);
    res.dstStatus = tr.isDst ? DstStatus::DST : DstStatus::STANDARD;
    res.zoneRule = formatOffsetLabel(tr.offsetSec, lookupName.c_str());
  } else {
    // Nonexistent local clock time inside a forward gap: snap to post-transition rule
    uint32_t chosen = 0;
    for (uint32_t i = 0; i < count; ++i) {
      int64_t utcCand = localSec - static_cast<int64_t>(trs[i].offsetSec);
      if (utcCand >= trs[i].utcEpochSec) chosen = i;
    }
    uint32_t nextIdx = (chosen + 1 < count) ? (chosen + 1) : chosen;
    const auto& tr = trs[nextIdx];
    res.offsetSec = tr.offsetSec;
    res.utcEpochSec = tr.utcEpochSec; // Snap deterministically to transition instant
    res.dstStatus = DstStatus::GAP_ADJUSTED;
    res.zoneRule = formatOffsetLabel(tr.offsetSec, lookupName.c_str());
  }

  int sInt = 0;
  epochSecToCivil(res.utcEpochSec, res.utcYear, res.utcMonth, res.utcDay, res.utcHour, res.utcMinute, sInt);
  res.utcSecond = static_cast<double>(sInt);
  return res;
}

ResolvedLocalTime resolveUtcToLocal(int64_t utcEpochSec, const std::string& ianaTimezone) {
  ResolvedLocalTime res{};
  res.utcEpochSec = utcEpochSec;
  res.tzdataVersion = astro_tz::kTzdataVersion;
  res.isFallback = false;

  std::string lookupName = ianaTimezone;
  if (lookupName == "Asia/Calcutta") lookupName = "Asia/Kolkata";
  const auto* zone = lookupName.empty() ? nullptr : findZone(lookupName);

  if (!zone || zone->count == 0) {
    res.offsetSec = 19800; // +05:30 fallback only flagged via isFallback & FALLBACK_OFFSET
    res.dstStatus = DstStatus::FALLBACK_OFFSET;
    res.isFallback = true;
    res.zoneRule = formatOffsetLabel(res.offsetSec, lookupName.empty() ? "UNKNOWN" : lookupName.c_str());
    epochSecToCivil(utcEpochSec + static_cast<int64_t>(res.offsetSec), res.year, res.month, res.day, res.hour, res.minute, res.second);
    return res;
  }

  const astro_tz::TzTransition* trs = &astro_tz::kTzTransitions[zone->offset];
  const uint32_t count = zone->count;

  // Binary search first transition strictly > utcEpochSec; step back 1 for active rule
  const astro_tz::TzTransition* it = std::upper_bound(
      trs,
      trs + count,
      utcEpochSec,
      [](int64_t targetUtc, const astro_tz::TzTransition& tr) { return targetUtc < tr.utcEpochSec; });

  size_t idx = (it == trs) ? 0 : static_cast<size_t>((it - trs) - 1);
  const auto& tr = trs[idx];
  res.offsetSec = tr.offsetSec;
  res.dstStatus = tr.isDst ? DstStatus::DST : DstStatus::STANDARD;
  res.zoneRule = formatOffsetLabel(tr.offsetSec, lookupName.c_str());
  epochSecToCivil(utcEpochSec + static_cast<int64_t>(tr.offsetSec), res.year, res.month, res.day, res.hour, res.minute, res.second);
  return res;
}

} // namespace astro
