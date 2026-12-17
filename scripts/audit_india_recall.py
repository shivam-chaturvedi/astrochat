#!/usr/bin/env python3
"""Early Phase 1 Audit: Evaluate GeoNames India recall & query latency across cities, tehsils, villages, and Devanagari."""
import sqlite3
import time
from pathlib import Path

DB_PATH = Path("/tmp/astro_build_cache/astro_places.sqlite")

# Representative stratified India test probes:
# Tier 1/2/3 cities, districts, tehsils/subdistricts, historical aliases, small towns/villages, Hindi Devanagari
TEST_QUERIES = [
    ("Jaipur", "Tier-1/Capital"),
    ("New Delhi", "National Capital"),
    ("Mumbai", "Metro"),
    ("Bombay", "Historical Alias"),
    ("Calcutta", "Historical Alias"),
    ("Madras", "Historical Alias"),
    ("Bengaluru", "Metro"),
    ("Varanasi", "Ancient City"),
    ("Ajmer", "District HQ"),
    ("Kota", "District HQ"),
    ("Jodhpur", "District HQ"),
    ("Bikaner", "District HQ"),
    ("Udaipur", "District HQ"),
    ("Alwar", "District HQ"),
    ("Sikar", "District HQ"),
    ("Phulera", "Tehsil/Town"),
    ("Sambhar", "Tehsil/Town"),
    ("Chomu", "Tehsil"),
    ("Dausa", "District"),
    ("Tonk", "District"),
    ("Kishangarh", "Subdistrict"),
    ("Pushkar", "Town"),
    ("Kalyanpur", "Common Village/Town"),
    ("Rampur", "Common District/Village"),
    ("Sitapur", "District"),
    ("Deoria", "District"),
    ("Basti", "District"),
    ("Nabadwip", "Town"),
    ("Shantiniketan", "Town/Locality"),
    ("Rameshwaram", "Island Town"),
    ("Kanyakumari", "Town"),
    ("Dwarka", "Pilgrimage Town"),
    ("Somnath", "Town"),
    ("Kedarnath", "Village/Shrine"),
    ("Badrinath", "Town"),
    ("Haridwar", "District"),
    ("Rishikesh", "Tehsil"),
    ("Mussoorie", "Hill Town"),
    ("Leh", "UT District"),
    ("Kargil", "District"),
    ("Port Blair", "UT Capital"),
    ("Itanagar", "NE Capital"),
    ("Tawang", "NE District"),
    ("Kohima", "NE Capital"),
    ("Imphal", "NE Capital"),
    ("Aizawl", "NE Capital"),
    ("Agartala", "NE Capital"),
    ("Shillong", "NE Capital"),
    ("Gangtok", "NE Capital"),
    ("जयपुर", "Devanagari"),
    ("लखनऊ", "Devanagari"),
    ("वाराणसी", "Devanagari"),
    ("दिल्ली", "Devanagari"),
]


def main():
    conn = sqlite3.connect(str(DB_PATH))
    cur = conn.cursor()
    total_in = cur.execute("SELECT COUNT(*) FROM places WHERE country_code='IN'").fetchone()[0]
    total_all = cur.execute("SELECT COUNT(*) FROM places").fetchone()[0]
    dev_in = cur.execute("SELECT COUNT(*) FROM places WHERE country_code='IN' AND alt_names GLOB '*[अ-ह]*'").fetchone()[0]
    print(f"DB Summary: {total_all} total places, {total_in} IN places, {dev_in} IN places with Devanagari alt_names")

    hits = 0
    latencies = []
    for q, cat in TEST_QUERIES:
        t0 = time.perf_counter()
        # FTS prefix match fallback to LIKE
        rows = cur.execute(
            """
            SELECT p.name, p.district, p.state, p.country_code, p.lat, p.lon, p.timezone
            FROM places_fts f JOIN places p ON p.geoname_id = f.rowid
            WHERE places_fts MATCH ?
            ORDER BY (p.country_code='IN') DESC, p.population DESC LIMIT 5
            """,
            (f'"{q}"*',),
        ).fetchall()
        dt_ms = (time.perf_counter() - t0) * 1000.0
        latencies.append(dt_ms)
        if rows:
            hits += 1
        top = rows[0] if rows else None
        print(f"[{cat:18s}] {q:16s} -> {'HIT: ' + str(top[:4]) if top else 'MISS'} ({dt_ms:.2f} ms)")

    print(f"\nRecall on {len(TEST_QUERIES)} probes: {hits}/{len(TEST_QUERIES)} ({100*hits/len(TEST_QUERIES):.1f}%), avg latency: {sum(latencies)/len(latencies):.2f} ms")
    conn.close()


if __name__ == "__main__":
    main()
