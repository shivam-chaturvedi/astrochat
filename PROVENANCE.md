# Provenance & Licensing Notice (`PROVENANCE.md`)

## 1. Calculation Architecture & Code Provenance
- **Astronomical Kernel (`cpp/libswe/`):** Incorporates core Swiss Ephemeris C source files (`Copyright (C) 1997 - 2021 Astrodienst AG`) under Swiss Ephemeris's dual licensing model (**GNU AGPL-3.0** for free open-source builds, or **Swiss Ephemeris Professional License** for commercial binaries where `.c`/`.se1` files are fetched privately at build time). See `swisseph/LICENSE` for complete terms and restrictions on promotional naming.
- **Vedic Astrology Engine (`src/engine/`):** Independently authored TypeScript implementation derived from classical texts (`BPHS`, `Brihat Jataka`, `Jaimini Sutras`, `Tajaka Neelakanthi`, K.S. Krishnamurti Reader) and `docs/ASTRO_SPEC.md`. Zero source code was copied from GPL/AGPL Python, C++, or TypeScript astrology packages (`PyHora`, `PyJHora`, `Maitreya9`, `VedAstro`, `vedic-astrology-toolkit`); external tools are used strictly as numerical parity test oracles in dev/CI.

## 2. Embedded Data & Library Attributions
- **Geographic Database (`assets/db/astro_places.sqlite`):** Derived from [GeoNames](https://www.geonames.org/) (`IN.zip`, `cities1000.zip`, `admin1CodesASCII.txt`, `admin2Codes.txt`, `countryInfo.txt`), licensed under **[Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)**. Data is provided "as is" with known incomplete rural village/urban neighborhood coverage; manual coordinate entry is supported.
- **Pinned IANA Timezone Database (`cpp/tzdata_generated.h`):** Derived from public-domain IANA `tzdata` transitions (`1850–2100`).
- **SQLite3 Engine (`cpp/sqlite/`):** [SQLite3](https://www.sqlite.org/) amalgamation (`Public Domain`).
- **On-Device LLM Runtime (`llama.rn@0.13.0`):** `llama.rn` `0.13.0` (MIT; `package.json` SHA-256 `87d7a02dc62437f60af0505eb521a8be5541ea7b615ccd8b2fa5cd8d899daea8`; Android prebuilt `llama-rn-android-jni-libs.tar.gz` SHA-256 `c175f6ed8762c9e1a7ddd88cb6d97b38c347e0e9bc700dc71529c4e8f0f06098`; Release/Play builds compile from source with `rnllamaBuildFromSource=true`).
- **Offline Language Model Weights (`LFM2.5-350M-Q4_K_M.gguf`):** LiquidAI `LFM2.5-350M` (`Q4_K_M`, `229,312,224` bytes, SHA-256 `7e6f72643caafc9a68256686638c4d7916f2cec76d1df478d4c3ddcd95a6aed4`), distributed under **LFM Open License v1.0 (`lfm1.0`)** (free commercial use under $10M USD annual gross revenue; separate on-demand Play AI Pack payload `ai-pack-llm`).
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

## 4. Horoscope & Transit Oracle Parity (`scripts/verify_horoscope_parity.py`)
- **Gochara, Vedha & Caster Rules:** `GOCHARA_FAVORABLE_FROM_MOON` (Venus `{11:3, 12:6}` *Phaladeepika* order; Rahu/Ketu `{3,6,11}` receiving Vedha without casting Vedha) matches `repos/vedic-astrology-toolkit/web/src/engine/gochara.ts`.
- **Janma-Rashi `Chandrabala` vs `PyJHora drik.chandrabalam`:** Verified that `PyJHora drik.py:3073` computes `[1,3,6,7,10]` from Udaya Lagna (Muhurta), whereas AstroChat implements Janma-Rashi `Chandrabala` (`{1,3,6,7,10,11}`) from *Phaladeepika Ch. 26*.
- **Sunrise Convention (`sunriseFlags`):** Defaults to `768` (Hindu geometric solar disk center) with `0` (apparent upper limb w/ refraction) configurable in Preferences.
- **Ashtakavarga & Kakshya:** `SAV === 337` and `KAKSHYA_LORDS = [Saturn, Jupiter, Mars, Sun, Venus, Mercury, Moon, Lagna]` verified.

## 5. AI Astrologer Prediction Engine & External Corpus (`docs/PREDICTION_RULES_SPEC.md`)
- **Research Corpus (`/Users/shivam/work/astrop/research/vedic-repositories/`):**
  - `VedAstro` (`4d14da8`, MIT) — domain taxonomy & predicate separation pattern reference.
  - `PyJHora` (`jeganad/PyHora` `2be530e`, AGPL-3.0) — read-only calculation & Vimshottari parity oracle (`sidereal_year = 365.256360417`).
  - `OpenJyotish` (`velteyn/OpenJyotish` `a0b3afd`, GPL-3.0) — read-only architectural reference (zero code copied).
  - `DashaFlow` (`adarshj322/dashaflow` `76b1a80`, MIT) — reference checklist (`career.py`, `SIDEREAL_YEAR_DAYS = 365.2563`).
  - `vedic-astrology-toolkit` (`93dc589`, AGPL-3.0-or-later + Sec. 7 `NOTICE`) — read-only validation protocol & anti-correlation methodology reference.
- **Clean Rule Derivation:** All AstroChat prediction rules (`src/engine/predictionRules.ts`) and adapters (`src/engine/predictionInput.ts`) are authored independently in TypeScript from classical texts per `docs/PREDICTION_RULES_SPEC.md`, locking `DAYS_PER_SAVANA_YEAR = 365.2425` internally and strictly separating deterministic engine output from any future optional LLM formatting.
