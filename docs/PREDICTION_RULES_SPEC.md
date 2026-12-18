# AstroChat Parashari Prediction Engine — Classical Rules & External Oracle Provenance Specification (`P0`)

## 1. Purpose & Clean-Implementation Provenance

This specification serves as the classical intermediary between historical Parashari Jyotish texts (`Brihat Parashara Hora Shastra`, `Laghu Parashari`, `Phaladeepika`) and AstroChat's TypeScript prediction engine (`src/engine/predictionInput.ts`, `src/engine/predictionRules.ts`, `src/engine/predictionEngine.ts`).

Zero source code or tables are copied from AGPL-3.0 or GPL-3.0 external repositories (`PyJHora`, `OpenJyotish`, `vedic-astrology-toolkit`). External clones reside strictly outside `AstroChat/` in `/Users/shivam/work/astrop/research/vedic-repositories/` and are studied/cross-checked purely as design and numeric validation oracles.

---

## 2. External Repository Research Summary

| Repository | Inspected Commit | License | Architecture & Implemented Features | Handling in AstroChat |
|---|---|---|---|---|
| **VedAstro** (`VedAstro/VedAstro`) | `4d14da8` | **MIT** | C# .NET 8 modular library (`HoroscopeDataListStatic.cs` rules + `EventManager.cs` timed events). Separates rule predicates from descriptions. | Pattern reference only (adapted modern non-fatalistic domain taxonomy & predicate separation). |
| **PyJHora / PyHora** (`jeganad/PyHora`) | `2be530e` | **AGPL-3.0** | Python SwissEph calculation engine (`const.sidereal_year = 365.256360417`, `dhasa/vimsottari.py`). Calculation-heavy; prediction strings external/static. | Read-only mathematical oracle for Vimshottari / Shadbala / Ashtakavarga parity. |
| **OpenJyotish** (`velteyn/OpenJyotish`) | `a0b3afd` | **GPL-3.0** | Python PyQt6 desktop app wrapping `jhora` calculations with local LLM RAG (`interpreter/engine.py`, `knowledge_base.py`). | Strictly read-only architectural reference (zero code copied; confirms deterministic structured engine boundary before any optional LLM). |
| **DashaFlow** (`adarshj322/dashaflow`) | `76b1a80` | **MIT** (`pyswisseph` dep) | Python library (`career.py`, `dasha.py` using `SIDEREAL_YEAR_DAYS = 365.2563`, `sensitivity.py`, 5-level Vimshottari). | Inspected career checklist (`H10/D10/Saturn/Sun`), metadata versioning, and year-length divergence vs `365.2425`. |
| **Vedic Astrology Toolkit** (`chethandvg/vedic-astrology-toolkit`) | `93dc589` | **AGPL-3.0-or-later + Sec. 7 NOTICE** | Dual Python CLI + TypeScript engine (`web/src/engine/promise.ts`, `predict.ts`, `PREDICTION_STUDY_PROTOCOL.md`). | Read-only validation & anti-double-counting reference (adopted separated 5-layer validation protocol, `AD_TRANSIT_OVERLAP_CAP` damping concept, and shuffled negative-control framing). |

---

## 3. Astronomical & Vimshottari Reconciliation Notes

1. **Vimshottari Year Length Convention:**
   - `AstroChat/src/engine/dasha/vimshottari.ts` defines `DAYS_PER_SAVANA_YEAR = 365.2425` (Gregorian mean tropical year).
   - `DashaFlow` uses `365.2563` and `PyJHora` uses `365.256360417` (`~0.01386 days/year` difference, or `~1.66 days` over a full 120-year cycle).
   - **Rule:** Keep AstroChat internally 100% self-consistent on `365.2425` (stamped as `calculationMeta.vimshottariYearDays: 365.2425` in `PredictionInputPayload`) while reconciling the exact `~0.01386 d/yr` factor in cross-oracle Dasha reference tests.
2. **Half-Open Interval Containment & Bounds:**
   - All 5 levels (`Mahadasha`, `Antardasha`, `Pratyantar`, `Sookshma`, `Prana`) follow strict half-open `[startJd, endJd)` (`targetJd >= startJd && targetJd < endJd`), dividing durations by `VIMSHOTTARI_YEARS[lord] / 120`.
   - Pre-birth query dates set `cycleRangeStatus: 'pre_birth'` cleanly; dates beyond `120 * 365.2425` days wrap across `cycleIndex` cleanly (`'extended_cycle'`) rather than silently returning `tree[0]`.

---

## 4. Component-Level Uncertainty & Classical Parashari Baseline Rules

1. **System Boundary:** `v1` locks strictly to **Parashari whole-sign Rashi houses** (`BPHS`, *Laghu Parashari*, *Phaladeepika*), equal dual-house lordship weighting (`Q-DualLord`), and purpose-matched BPHS Vargas (`D2` Finance, `D4`/`D12` Family/Property, `D6` Health pacing, `D9` Personality/Marriage/Dasha dignity, `D10` Career, `D24` Education). Cyclic `parivritti` divisions (`D13..D15`), KP sub-lords, and Jaimini systems (`Rashi Drishti`, unsupported `Chara Karakas`) are never mixed into Parashari rules.
2. **Decoupled Uncertainty Contract:**
   - Natal house uncertainty (`d1Lagna` / `unknown` birth time) gates `wholeSignHouse`, `lordOfHouses`, `functionalNature`, and `savByHouse`, **not** stable planetary `signIndex`, `dignity`, `nakshatra`, or `pada`.
   - Divisional chart Ascendant/house uncertainty (`ascendantUncertaintyGate.suppressed`) nullifies `ascendant` & `planets[].house`, **preserving** per-planet `signIndex` & `degInSignFloat` whenever `planetVargaSignReliable` holds (computed from actual Varga partition boundaries incl. irregular `D30` `5-5-8-7-5` / `5-7-8-5-5` cusps and body angular speed).
3. **Anti-Correlation Evidence Model (`L1..L6`):**
   - `L1_NATAL_PROMISE` (house/lord/Yogas), `L2_STRENGTH_MODIFIER` (Shadbala/BhavaBala/SAV/dignity), `L3_VARGA_CONFIRMATION`, `L4_DASHA_ACTIVATION`, `L5_TRANSIT_ACTIVATION`, `L6_CONTRADICTION_CANCELLATION`.
   - Correlated rules sharing `correlationGroupKey` collapse to at most 1 evidence unit per layer; `'strong_confluence'` requires `>= 3` distinct non-correlated layers with zero overriding uncancelled `L6` contradictions; active contradictions shift categories to `'mixed_signals'`.
4. **Domain Safety Guardrails:**
   - **Health (`F`):** Energy rhythm, sleep, rest, stress pacing ONLY — zero medical diagnoses, disease labels, or clinical claims.
   - **Finance (`C`):** Saving/earning/outlay discipline & resource balance ONLY — zero guaranteed returns, lottery, or speculative trading promises.
   - **Relationships (`D`):** *Kuja/Mangal Dosha* is NEVER shown uncontextualized — classical exemptions (`Own Sign`, `Exalted Capricorn`, `Jupiter aspect/conjunction`, sign-house exceptions) are always evaluated and surfaced transparently.
