# Provenance & Licensing Notice (`PROVENANCE.md`)

## 1. Calculation Architecture & Code Provenance
- **Astronomical Kernel (`cpp/libswe/`):** Incorporates core Swiss Ephemeris C source files (`Copyright (C) 1997 - 2021 Astrodienst AG`) under Swiss Ephemeris's dual licensing model (**GNU AGPL-3.0** for free open-source builds, or **Swiss Ephemeris Professional License** for commercial binaries where `.c`/`.se1` files are fetched privately at build time). See `swisseph/LICENSE` for complete terms and restrictions on promotional naming.
- **Vedic Astrology Engine (`src/engine/`):** Independently authored TypeScript implementation derived from classical texts (`BPHS`, `Brihat Jataka`, `Jaimini Sutras`, `Tajaka Neelakanthi`, K.S. Krishnamurti Reader) and `docs/ASTRO_SPEC.md`. Zero source code was copied from GPL/AGPL Python, C++, or TypeScript astrology packages (`PyHora`, `PyJHora`, `Maitreya9`, `VedAstro`, `vedic-astrology-toolkit`); external tools are used strictly as numerical parity test oracles in dev/CI.

## 2. Embedded Data & Library Attributions
- **Geographic Database (`assets/db/astro_places.sqlite`):** Derived from [GeoNames](https://www.geonames.org/) (`IN.zip`, `cities1000.zip`, `admin1CodesASCII.txt`, `admin2Codes.txt`, `countryInfo.txt`), licensed under **[Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)**. Data is provided "as is" with known incomplete rural village/urban neighborhood coverage; manual coordinate entry is supported.
- **Pinned IANA Timezone Database (`cpp/tzdata_generated.h`):** Derived from public-domain IANA `tzdata` transitions (`1850–2100`).
- **SQLite3 Engine (`cpp/sqlite/`):** [SQLite3](https://www.sqlite.org/) amalgamation (`Public Domain`).
- **UI & Vector Icons:** Core React Native stack (`MIT`); bundled icon fonts (`FontAwesome6`, `MaterialCommunityIcons`) retain their respective font licenses.
