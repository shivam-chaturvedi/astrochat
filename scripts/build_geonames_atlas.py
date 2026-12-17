#!/usr/bin/env python3
"""Build compact offline GeoNames SQLite FTS5 atlas (.sqlite in cache, .sqlite.gz in APK assets)."""
import argparse
import gzip
import io
import sqlite3
import unicodedata
import zipfile
from pathlib import Path

HINDI_ALIASES = {
    "Delhi": "दिल्ली | नई दिल्ली",
    "New Delhi": "नई दिल्ली | दिल्ली",
    "Mumbai": "मुंबई | बंबई | Bombay",
    "Jaipur": "जयपुर",
    "Lucknow": "लखनऊ",
    "Varanasi": "वाराणसी | बनारस | काशी | Banaras | Kashi",
    "Kolkata": "कोलकाता | कलकत्ता | Calcutta",
    "Bengaluru": "बेंगलुरु | बैंगलोर | Bangalore",
    "Chennai": "चेन्नई | मद्रास | Madras",
    "Hyderabad": "हैदराबाद",
    "Pune": "पुणे | पूना | Poona",
    "Ahmedabad": "अहमदाबाद",
    "Surat": "सूरत",
    "Ajmer": "अजमेर",
    "Kota": "कोटा",
    "Jodhpur": "जोधपुर",
    "Udaipur": "उदयपुर",
    "Bikaner": "बीकानेर",
    "Patna": "पटना",
    "Bhopal": "भोपाल",
    "Indore": "इंदौर",
    "Kanpur": "कानपुर",
    "Agra": "आगरा",
    "Nagpur": "नागपुर",
    "Amritsar": "अमृतसर",
    "Chandigarh": "चंडीगढ़",
    "Haridwar": "हरिद्वार",
    "Rishikesh": "ऋषिकेश",
    "Prayagraj": "प्रयागराज | इलाहाबाद | Allahabad",
    "Ayodhya": "अयोध्या",
    "Mathura": "मथुरा",
    "Guwahati": "गुवाहाटी",
    "Thiruvananthapuram": "तिरुवनंतपुरम | Trivandrum",
    "Kochi": "कोच्चि | Cochin",
}


def fold_ascii(s: str) -> str:
    nfkd = unicodedata.normalize("NFKD", s)
    stripped = "".join(c for c in nfkd if not unicodedata.combining(c))
    return " ".join(stripped.lower().strip().split())


def filter_alt_names(name: str, raw: str) -> str:
    kept = []
    seen = set()
    extra = HINDI_ALIASES.get(name, "")
    combined = f"{extra},{raw}" if extra else raw
    for part in combined.replace("|", ",").split(","):
        p = part.strip()
        if not p or len(p) < 2 or len(p) > 36:
            continue
        has_devanagari = any("\u0900" <= ch <= "\u097F" for ch in p)
        is_latin = all(ord(ch) < 384 for ch in p)
        if not (has_devanagari or is_latin):
            continue
        key = p.lower()
        if key not in seen:
            seen.add(key)
            kept.append(p)
        if len(kept) >= 4:
            break
    return " ".join(kept)


def load_lookup_maps(cache: Path):
    admin1, admin2, countries = {}, {}, {}
    for line in (cache / "admin1CodesASCII.txt").read_text(encoding="utf-8", errors="ignore").splitlines():
        cols = line.split("\t")
        if len(cols) >= 2:
            admin1[cols[0]] = cols[1]
    for line in (cache / "admin2Codes.txt").read_text(encoding="utf-8", errors="ignore").splitlines():
        cols = line.split("\t")
        if len(cols) >= 2:
            admin2[cols[0]] = cols[1]
    for line in (cache / "countryInfo.txt").read_text(encoding="utf-8", errors="ignore").splitlines():
        if not line or line.startswith("#"):
            continue
        cols = line.split("\t")
        if len(cols) >= 5:
            countries[cols[0]] = cols[4]
    return admin1, admin2, countries


def iter_zip_tsv(zip_path: Path, inner_name: str):
    with zipfile.ZipFile(zip_path, "r") as zf:
        with zf.open(inner_name, "r") as raw_f:
            for line in io.TextIOWrapper(raw_f, encoding="utf-8", errors="ignore"):
                yield line.rstrip("\r\n").split("\t")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", default="/tmp/astro_build_cache")
    parser.add_argument("--out-raw", default="/tmp/astro_build_cache/astro_places.sqlite")
    parser.add_argument("--out-gz", default="android/app/src/main/assets/db/astro_places.sqlite.gz")
    args = parser.parse_args()

    cache = Path(args.cache)
    raw_out = Path(args.out_raw)
    gz_out = Path(args.out_gz)
    gz_out.parent.mkdir(parents=True, exist_ok=True)
    for f in (raw_out, gz_out):
        if f.exists():
            f.unlink()

    admin1, admin2, countries = load_lookup_maps(cache)
    places = {}
    in_keep_a = {"ADM1", "ADM2", "ADM3", "ADM4"}

    # Pass 1: Worldwide cities1000 (>1,000 pop + admin seats)
    for cols in iter_zip_tsv(cache / "cities1000.zip", "cities1000.txt"):
        if len(cols) < 18:
            continue
        gid = int(cols[0])
        name, ascii_n, alt_raw = cols[1], cols[2], cols[3]
        lat, lon = float(cols[4]), float(cols[5])
        cc, a1, a2 = cols[8], cols[10], cols[11]
        fcode = cols[7]
        pop = int(cols[14]) if cols[14].isdigit() else 0
        tz = cols[17] or ""
        if not tz:
            continue
        s_name = admin1.get(f"{cc}.{a1}", "")
        d_name = admin2.get(f"{cc}.{a1}.{a2}", "")
        clean_name = ascii_n or name
        places[gid] = (
            gid, name, clean_name, fold_ascii(clean_name),
            filter_alt_names(name, alt_raw), d_name, s_name, cc, countries.get(cc, cc),
            round(lat, 5), round(lon, 5), tz, pop, fcode,
        )

    # Pass 2: ALL Indian populated places (villages, towns, cities) + States/Districts/Tehsils (ADM1..4)
    for cols in iter_zip_tsv(cache / "IN.zip", "IN.txt"):
        if len(cols) < 18:
            continue
        gid = int(cols[0])
        if gid in places:
            continue
        fclass, fcode = cols[6], cols[7]
        if not (fclass == "P" or (fclass == "A" and fcode in in_keep_a)):
            continue
        name, ascii_n, alt_raw = cols[1], cols[2], cols[3]
        lat, lon = float(cols[4]), float(cols[5])
        cc, a1, a2 = cols[8], cols[10], cols[11]
        pop = int(cols[14]) if cols[14].isdigit() else 0
        tz = cols[17] or "Asia/Kolkata"
        s_name = admin1.get(f"{cc}.{a1}", "")
        d_name = admin2.get(f"{cc}.{a1}.{a2}", "")
        clean_name = ascii_n or name
        # Keep alt_names compact on pop==0 villages to minimize APK size while keeping Devanagari/Latin names
        alts = filter_alt_names(name, alt_raw) if (pop > 0 or fclass == "A" or name in HINDI_ALIASES) else ""
        places[gid] = (
            gid, name, clean_name, fold_ascii(clean_name),
            alts, d_name, s_name, cc, countries.get(cc, "India"),
            round(lat, 5), round(lon, 5), tz, pop, fcode,
        )

    conn = sqlite3.connect(str(raw_out))
    cur = conn.cursor()
    cur.execute("PRAGMA page_size = 4096")
    cur.execute("PRAGMA journal_mode = OFF")
    cur.execute("PRAGMA synchronous = OFF")
    cur.execute(
        """
        CREATE TABLE places (
          geoname_id INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          ascii_name TEXT NOT NULL,
          norm_name TEXT NOT NULL,
          alt_names TEXT NOT NULL,
          district TEXT NOT NULL,
          state TEXT NOT NULL,
          country_code TEXT NOT NULL,
          country_name TEXT NOT NULL,
          lat REAL NOT NULL,
          lon REAL NOT NULL,
          timezone TEXT NOT NULL,
          population INTEGER NOT NULL,
          feature_code TEXT NOT NULL
        )
        """
    )
    cur.executemany("INSERT INTO places VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)", places.values())
    cur.execute(
        """
        CREATE VIRTUAL TABLE places_fts USING fts5(
          name, norm_name, alt_names, district, state,
          content='places', content_rowid='geoname_id', tokenize='unicode61 remove_diacritics 2'
        )
        """
    )
    cur.execute("INSERT INTO places_fts(places_fts) VALUES('rebuild')")
    cur.execute("CREATE INDEX idx_places_norm ON places(norm_name)")
    conn.commit()
    cur.execute("VACUUM")
    conn.close()

    with open(raw_out, "rb") as f_in, gzip.open(gz_out, "wb", compresslevel=6) as f_out:
        while True:
            chunk = f_in.read(1 << 20)
            if not chunk:
                break
            f_out.write(chunk)

    raw_mb = raw_out.stat().st_size / (1024 * 1024)
    gz_mb = gz_out.stat().st_size / (1024 * 1024)
    in_cnt = sum(1 for r in places.values() if r[7] == "IN")
    print(f"Built {raw_out} ({len(places)} total, {in_cnt} IN): {raw_mb:.2f} MB raw -> {gz_out}: {gz_mb:.2f} MB gzipped")


if __name__ == "__main__":
    main()
