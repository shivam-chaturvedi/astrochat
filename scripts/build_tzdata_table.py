#!/usr/bin/env python3
"""Builds compact pinned IANA timezone transition header (1850..2100) for C++.

Usage:
  python3 scripts/build_tzdata_table.py --out cpp/tzdata_generated.h
"""
import argparse
import datetime
import zoneinfo
from pathlib import Path

START_EPOCH = int(datetime.datetime(1850, 1, 1, 0, 0, tzinfo=datetime.timezone.utc).timestamp())
END_EPOCH = int(datetime.datetime(2100, 1, 1, 0, 0, tzinfo=datetime.timezone.utc).timestamp())


def extract_transitions(tz_name: str):
    zi = zoneinfo.ZoneInfo(tz_name)
    # Sample at 6-hour resolution or inspect _ttinfo / Binary search around transitions:
    # Actually Python's ZoneInfo uses standard TZif2/TZif3 files! Read /usr/share/zoneinfo or tzdata directly,
    # or sample/bisect cleanly over 1850..2100 daily (and refine every transition to the exact second!).
    transitions = []
    cur_t = START_EPOCH
    dt0 = datetime.datetime.fromtimestamp(cur_t, datetime.timezone.utc).astimezone(zi)
    cur_off = int(dt0.utcoffset().total_seconds())
    cur_dst = 1 if (dt0.dst() and dt0.dst().total_seconds() != 0) else 0
    transitions.append((START_EPOCH, cur_off, cur_dst))

    step = 86400 * 10  # 10-day coarse step (safe: no DST flips twice within 10 days cleanly)
    t = START_EPOCH + step
    while t <= END_EPOCH:
        dt = datetime.datetime.fromtimestamp(t, datetime.timezone.utc).astimezone(zi)
        off = int(dt.utcoffset().total_seconds())
        dst = 1 if (dt.dst() and dt.dst().total_seconds() != 0) else 0
        if off != cur_off or dst != cur_dst:
            # Binary search exact second in (t - step, t]
            lo = t - step
            hi = t
            while lo + 1 < hi:
                mid = (lo + hi) // 2
                dm = datetime.datetime.fromtimestamp(mid, datetime.timezone.utc).astimezone(zi)
                m_off = int(dm.utcoffset().total_seconds())
                m_dst = 1 if (dm.dst() and dm.dst().total_seconds() != 0) else 0
                if m_off == cur_off and m_dst == cur_dst:
                    lo = mid
                else:
                    hi = mid
            transitions.append((hi, off, dst))
            cur_off, cur_dst = off, dst
        t += step
    return transitions


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    args = parser.parse_args()

    zones = sorted(
        z for z in zoneinfo.available_timezones()
        if not z.startswith("SystemV/") and z != "Factory" and z != "localtime"
    )
    # Prioritize valid IANA names + UTC/Etc
    tz_ver = "2026a-pyzoneinfo"
    try:
        import importlib.metadata
        tz_ver = importlib.metadata.version("tzdata")
    except Exception:
        # Check /usr/share/zoneinfo/+VERSION if macOS provides it
        ver_file = Path("/usr/share/zoneinfo/+VERSION")
        if ver_file.exists():
            tz_ver = ver_file.read_text().strip()

    all_trans = []
    zone_entries = []
    for z in zones:
        trs = extract_transitions(z)
        start_idx = len(all_trans)
        all_trans.extend(trs)
        zone_entries.append((z, start_idx, len(trs)))

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8") as f:
        f.write("// Auto-generated pinned IANA tzdata transition tables (1850..2100 UTC)\n")
        f.write("// Do not edit manually. Regenerate via scripts/build_tzdata_table.py\n")
        f.write("#pragma once\n#include <cstdint>\n\nnamespace astro_tz {\n\n")
        f.write(f'constexpr const char* kTzdataVersion = "{tz_ver}";\n\n')
        f.write("struct TzTransition {\n  int64_t utcEpochSec;\n  int32_t offsetSec;\n  uint8_t isDst;\n};\n\n")
        f.write("struct TzZoneEntry {\n  const char* name;\n  uint32_t offset;\n  uint32_t count;\n};\n\n")
        f.write("static const TzTransition kTzTransitions[] = {\n")
        for ep, off, dst in all_trans:
            f.write(f"  {{{ep}LL, {off}, {dst}}},\n")
        f.write("};\n\nstatic const TzZoneEntry kTzZones[] = {\n")
        for name, start_idx, count in zone_entries:
            f.write(f'  {{"{name}", {start_idx}u, {count}u}},\n')
        f.write("};\n\n")
        f.write(f"constexpr uint32_t kTzZoneCount = {len(zone_entries)}u;\n\n}} // namespace astro_tz\n")
    print(f"Generated {out_path} ({len(zone_entries)} zones, {len(all_trans)} transitions, ver={tz_ver})")


if __name__ == "__main__":
    main()
