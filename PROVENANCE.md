# Provenance & Licensing Notice (`PROVENANCE.md`)

## 1. Calculation Architecture & Code Provenance
- **Astronomical Kernel (`cpp/libswe/`):** Incorporates core Swiss Ephemeris C source files (`Copyright (C) 1997 - 2021 Astrodienst AG`) under Swiss Ephemeris's dual licensing model (**GNU AGPL-3.0** for free open-source builds, or **Swiss Ephemeris Professional License** for commercial binaries where `.c`/`.se1` files are fetched privately at build time). See `swisseph/LICENSE` for complete terms and restrictions on promotional naming.
- **Vedic Astrology Engine (`src/engine/`):** Independently authored TypeScript implementation derived from classical texts (`BPHS`, `Brihat Jataka`, `Jaimini Sutras`, `Tajaka Neelakanthi`, K.S. Krishnamurti Reader) and `docs/ASTRO_SPEC.md`. Zero source code was copied from GPL/AGPL Python, C++, or TypeScript astrology packages (`PyHora`, `PyJHora`, `Maitreya9`, `VedAstro`, `vedic-astrology-toolkit`); external tools are used strictly as numerical parity test oracles in dev/CI.

## 2. Embedded Data & Library Attributions
- **Geographic Database (`assets/db/astro_places.sqlite`):** Derived from [GeoNames](https://www.geonames.org/) (`IN.zip`, `cities1000.zip`, `admin1CodesASCII.txt`, `admin2Codes.txt`, `countryInfo.txt`), licensed under **[Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)**. Data is provided "as is" with known incomplete rural village/urban neighborhood coverage; manual coordinate entry is supported.
- **Pinned IANA Timezone Database (`cpp/tzdata_generated.h`):** Derived from public-domain IANA `tzdata` transitions (`1850–2100`).
- **SQLite3 Engine (`cpp/sqlite/`):** [SQLite3](https://www.sqlite.org/) amalgamation (`Public Domain`).
- **UI & Vector Icons:** Core React Native stack (`MIT`); bundled icon fonts (`FontAwesome6`, `MaterialCommunityIcons`) retain their respective font licenses.

## 3. Kundli Milan Oracle Parity & Documented Regional Differences
Verified via `scripts/verify_milan_parity.py` (`0` unexplained table discrepancies against `PyJHora` and `vedic-astrology-toolkit` dev oracles):
- **Yoni (`14×14` Matrix):** `196/196` cells match `PyJHora YoniArray` (`Muhurta Chintamani`); `194/196` match `VAT YONI_POINTS`, with documented regional split on `Horse–Deer` (`[0,10]` / `[10,0]`): AstroChat & PyJHora score `1`, whereas VAT scores `3`.
- **Vashya (`5×5` Matrix):** Adopted default `VASHYA_MATRIX_ASTROYOGI` matches `PyJHora VasiyaArray_AstroYogi` (`25/25`). `VASHYA_MATRIX_SARAVALI` matches `PyJHora VasiyaArray` (`25/25`); the `11` differing cells between the two regional traditions are documented and configurable.
- **Graha Maitri (`7×7`), Directional Gana (`3×3`), Nakshatra Meta (`27`), Vedha (`12 pairs + 5/14/23 triad`):** `100%` parity across all entries.
- **Known Upstream Bugs Identified (NOT Copied):**
  - `PyJHora compatibility.py:105`: `neck_aaroga_rajju = [413, 22]` (missing comma for `[4, 13, 22]`).
  - `PyJHora compatibility.py:136–137`: Nakshatra `8` (Pushya) duplicated in both `gana_south_deva` and `gana_south_manushya`.
  - `PyJHora compatibility.py:315`: `dina_porutham_south` computes from `count_from_boy` rather than `count_from_girl`.
- **Decision Q3b (South 10-Porutham):** Deferred cleanly to follow-ups due to unresolved regional threshold variance (`Stree Deergha > 7` vs `>= 10` vs `> 13`, `Rasi > 6` vs exception rules) and upstream oracle discrepancies above.
