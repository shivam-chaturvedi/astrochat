# AstroChat Independent Vedic Astrology Mathematical Specification (`docs/ASTRO_SPEC.md`)

> Derived strictly from classical Vedic astronomy texts (**Brihat Parashara Hora Shastra [BPHS]**, **Brihat Jataka**, **Saravali**, **Jaimini Sutras**, **Tajaka Neelakanthi**, **K.S. Krishnamurti Reader**) and standard astronomical geometry. Used as the sole specification source for `AstroChat/src/engine/`.

## 1. Coordinates & Normalization
- Sidereal zodiac `0°..360°`: `0=Aries .. 11=Pisces`.
- Canonical wrap: `norm360(x) = ((x % 360) + 360) % 360`.
- Sign index `s = floor(norm360(lon) / 30)` (`0..11`); degree within sign `d = norm360(lon) - s * 30` (`[0, 30)`).
- Shortest angular arc: `deltaArc(a, b) = abs(((a - b + 180) % 360 + 360) % 360 - 180)` (`[0°, 180°]`).
- Nakshatra (`1..27`): arc `13°20' = 40/3°`; `nakIdx = floor(lon * 3 / 40)` (`0..26`); Pada (`1..4`): `floor((lon - nakIdx * 40/3) / (10/3)) + 1`.

## 2. Divisional Charts (`D1..D60`)
- **20 Classical Parashara Vargas (`BPHS Ch. 6`):**
  - Let `odd = (s % 2 === 0)` (Aries=0 odd), `mode = s % 3` (Movable=0, Fixed=1, Dual=2), `element = s % 4` (Fire=0, Earth=1, Air=2, Water=3), `k = floor(d * N / 30)`.
  - `D1`: `s`
  - `D2` (Hora): `odd ? (k === 0 ? 4 : 3) : (k === 0 ? 3 : 4)`
  - `D3` (Drekkana): `(s + 4 * k) % 12`
  - `D4` (Chaturthamsa): `(s + 3 * k) % 12`
  - `D5` (Panchamsa): `(odd ? [0, 10, 8, 2, 6] : [1, 5, 11, 9, 7])[k]`
  - `D6` (Shashthamsa): `((odd ? 0 : 6) + k) % 12`
  - `D7` (Saptamsa): `(s + (odd ? 0 : 6) + k) % 12`
  - `D8` (Ashtamsa): `([0, 8, 4][mode] + k) % 12`
  - `D9` (Navamsa): `([0, 9, 6, 3][element] + k) % 12`
  - `D10` (Dasamsa): `(s + (odd ? 0 : 8) + k) % 12`
  - `D11` (Rudramsa): `((12 - s) + k) % 12` (anti-zodiacal start from Aries + `k` steps)
  - `D12` (Dwadasamsa): `(s + k) % 12`
  - `D16` (Shodasamsa): `([0, 4, 8][mode] + k) % 12`
  - `D20` (Vimsamsa): `([0, 8, 4][mode] + k) % 12`
  - `D24` (Chaturvimsamsa): `((odd ? 4 : 3) + k) % 12`
  - `D27` (Bhamsha): `([0, 3, 6, 9][element] + k) % 12`
  - `D30` (Trimsamsa): Unequal spans — Odd `[0,5) Ar, [5,10) Aq, [10,18) Sg, [18,25) Ge, [25,30) Li`; Even `[0,5) Ta, [5,12) Vi, [12,20) Pi, [20,25) Cp, [25,30) Sc`
  - `D40` (Khavedamsa): `((odd ? 0 : 6) + k) % 12`
  - `D45` (Akshavedamsa): `([0, 4, 8][mode] + k) % 12`
  - `D60` (Shashtiamsa): `(s + k) % 12`
- **Other 40 Divisions (`D13..D59` outside classical set):** Continuous **Parivritti Cyclic** formula `floor((norm360(lon) * N) / 30) % 12`, explicitly labeled `ruleType = 'parivritti_cyclic'`.

## 3. Houses, Aspects & KP Sub-Lords
- **Sripati Bhava Madhya:** Midpoints equal Placidus `1..12` cusps; Sandhi halfway in circular arc between adjacent cusps (`norm360(c_prev + fwdDiff/2)`).
- **Graha Drishti (`BPHS Ch. 26`):** All planets aspect 7th sign (`+6`); Mars `+3, +7` (4th, 8th); Jupiter `+4, +8` (5th, 9th); Saturn `+2, +9` (3rd, 10th); Rahu/Ketu `+4, +8`.
- **Rashi Drishti (`Jaimini`):** Movable signs aspect Fixed except adjacent (`+3, +6, +9` excluding `+1/-1` neighbor); Fixed signs aspect Movable except adjacent; Dual signs aspect other Duals.
- **KP Sign / Star / Sub / Sub-Sub:** Subdivide each `13°20'` Nakshatra proportionally to Vimshottari `120y` weights starting with the Nakshatra lord.
- **4-Fold KP Significators (`A`→`D`):** For house `H`: (`A`) Planets in Nakshatra of any occupant of `H`; (`B`) Occupants of `H`; (`C`) Planets in Nakshatra of `H`'s cusp Sign Lord; (`D`) `H`'s Sign Lord (bhava-cusp boundaries).

## 4. Birth-Time Uncertainty Sensitivity
- Compute nearest boundary distance in degrees for D1 Lagna, D2..D60 Lagnas (`30/N` width, or unequal D30 boundaries), Moon Nakshatra (`40/3°`), and Moon Pada (`10/3°`).
- Convert angular margin to time margin in minutes using local instantaneous Lagna angular velocity (`dAsc/dt` evaluated natively at `birthJd ± 1m`) and Moon speed `speedLon / 1440`.

## 5. Dashas, Panchanga, Shadbala, Ashtakavarga, Gochara, Varshaphal & Ashtakoota
- **Vimshottari (120y):** Anchor `MD_start = birthJd - elapsedFrac * MD_years * yearDays` (`365.25636d` sidereal default or configurable `365.2425`/`360d`); expand subperiods proportionally over full period.
- **Yogini (36y):** `((nak_1based + 3) % 8)` mapped to `1..8` Yoginis.
- **Ashtottari (108y):** Unequal Ardra-seeded 8-planet Nakshatra cycle.
- **Panchanga:** Vara bounded by local preceding/next sunrise; `Tithi = floor(((Mo - Su) mod 360) / 12) + 1`; `Yoga = floor(((Mo + Su) mod 360) / (40/3)) + 1`; `Karana` per `6°` half-tithi; Rahu/Yamaganda/Gulika by weekday eighth of daylight; Abhijit centered at solar noon `(sunrise + sunset)/2 ± daySpan/30`.
- **Shadbala:** Sthana (Uchcha, Saptavargaja, Ojhayugma, Kendradi, Drekkana), Dig (shortest arc `<= 180°` from directional house point), Kala (Natonnata, Paksha, Tribhaga, Varsha/Masa/Vara/Hora, Ayana `[0..60]` via wrapped declination/longitude, Yuddha), Cheshta (synodic elongation/retrograde wrapped), Naisargika, Drik. Sum in Virupas / 60 = Rupas.
- **Ashtakavarga (`BPHS Ch. 66–72`):** Standard 8-source Parashara bindu matrices; `SAV = sum(Su..Sa)` totaling exact **337** bindus; Trikona & Ekadhipatya Shodhana reductions + Shodhya Pinda.
- **Gochara & Varshaphal:** Transit house from Natal Moon (`1..12`), Sade Sati (`12, 1, 2` from Moon), Ashtama Shani (`8`), Tarabala (`((transitNak - birthNak) mod 27) mod 9 + 1`), Chandrabala; Varshaphal Solar Return (`Sun_transit == Sun_natal + 360 * years`), Muntha (`(lagna + completedYears) % 12`), Year Lord (`MunthaLord, LagnaLord, TrirashiPati, Varshesh` Panchavargiya strength).
- **Ashtakoota (36 max):** Standard Varna(1), Vashya(2, split Sagittarius/Capricorn halves), Tara(3), Yoni(4, 14x14 matrix), Graha Maitri(5), Gana(6), Bhakoot(7 w/ same-lord/friendly-lord exception flags), Nadi(8 w/ exception flags), plus South 10-Porutham & Natal + Moon + Venus Manglik with B.V. Raman exceptions.

## 6. Kundli Milan (Ashtakoota, Kuja Dosha & Uncertainty Window)
- **Varna (1 pt):** `Water=3 (Brahmin)`, `Fire=2 (Kshatriya)`, `Earth=1 (Vaishya)`, `Air=0 (Shudra)`. Directional: `groomRank >= brideRank ? 1 : 0`; Symmetric: `1`.
- **Vashya (2 pts, 15.0° split):** Sagittarius `[0°,15°)=Manava(1)`, `[15°,30°)=Chatushpada(0)`; Capricorn `[0°,15°)=Chatushpada(0)`, `[15°,30°)=Jalachara(2)`. Adopted default matrix is mainstream *AstroYogi / DrikPanchang*; optional *Saravali* matrix preserved as setting.
- **Tara (3 pts):** Bidirectional count `((n2 - n1 + 27) % 27) + 1`, remainder `((count - 1) % 9) + 1`; `badTaras = {3 Vipat, 5 Pratyari, 7 Vadha}` -> `1.5` each good direction.
- **Yoni (4 pts):** 14×14 symmetric Muhurta Chintamani matrix across `[Horse..Lion]`; diagonal `= 4`, 7 sworn enemies `= 0`.
- **Graha Maitri (5 pts):** Derived programmatically from `getNaturalRelation(lordA, lordB)` in `src/engine/dignities.ts`: same/F+F = `5`, F+N = `4`, N+N = `3`, F+E = `1`, N+E = `0.5`, E+E = `0`.
- **Gana (6 pts):** Directional Bride × Groom table `[[6,6,0],[5,6,0],[1,0,6]]`; Parihara exemption (`adjustedScore=6`, preserving `rawScore`) if `Maitri >= 4`.
- **Bhakoot (7 pts):** Bad Rashi distances `{2-12, 5-9, 6-8}` give `rawScore = 0`; mainstream exemptions (`same_lord` or `Maitri >= 4`) set `adjustedScore = 7` (strict optional mode also requires `D9 Maitri >= 4`).
- **Nadi (8 pts):** Same Nadi gives `rawScore = 0`; N1 (same dual-sign Nakshatra, different Rashis) & N2 (same Rashi, different Nakshatras) set `adjustedScore = 8`. Contested N3 (same Rashi + Nakshatra, different Padas) defaults to non-exempt with explanatory note.
- **Kuja (Manglik) Dosha:** Houses `[1, 2, 4, 7, 8, 12]` checked from Lagna, Moon, Venus. Own/exalted Mars (`Ar, Sc, Cp`), `(house, sign)` rules (`H1 Ar/Le/Aq`, `H2 Ge/Vi`, `H4 Ar/Sc`, `H7 Cn/Cp`, `H8 Sg/Pi`, `H12 Ta/Li`), Yogakaraka Lagna (`Cn, Le`), and Jupiter conjunction/5th/7th/9th Drishti exempt. Unknown birth time or uncertainty `> d1LagnaMargin` marks Lagna reference `"Unreliable"` and derives `effectiveActive` solely from Moon and Venus.
- **Hand-Worked Boundary Verification Case 1 (`Sagittarius 14.9°` vs `Capricorn 15.0°` + Ashwini vs Bharani):**
  - Partner 1 (`Bride`): Moon `254.9°` (`Sagittarius 14.9°`, `Purva Ashadha`, Nak `19`, Pada `1`) → `Fire=Kshatriya(2)`, `deg < 15.0° => Vashya Manava(1)`, `Monkey (M)`, `Manushya(1)`, `Madhya(1)`, lord `Jupiter`.
  - Partner 2 (`Groom`): Moon `285.0°` (`Capricorn 15.0°`, `Shravana`, Nak `21`, Pada `2`) → `Earth=Vaishya(1)`, `deg >= 15.0° => Vashya Jalachara(2)`, `Monkey (F)`, `Deva(0)`, `Antya(2)`, lord `Saturn`.
  - Scores: `Varna = 0` (`Vaishya 1 < Kshatriya 2`), `Vashya = 1.5` (`Manava × Jalachara`), `Tara`: B→G `c=3` (`Vipat`, 0), G→B `c=26` (`8=Mitra`, 1.5) = `1.5`, `Yoni = 4` (`Monkey×Monkey`), `Maitri = 0.5` (`Ju` Neutral, `Sa` Enemy? `getNaturalRelation(Ju,Sa)=Neutral`, `(Sa,Ju)=Neutral` → Wait: Saturn sees Sun/Moon/Mars as Enemy, Jupiter as Neutral; Jupiter sees Saturn as Neutral → check `Maitri[Ju][Sa] = 3`! `3.0`), `Gana = 5` (`Bride Manushya × Groom Deva`), `Bhakoot = 0` (`2-12`, unexempted since `Maitri=3`), `Nadi = 8` (`Madhya != Antya`). **Total `raw = adjusted = 23.0 / 36`**!
- **Hand-Worked Boundary Verification Case 2 (`BHAKOOT 6-8 Exempt` + `Dual-sign Krittika N1`):**
  - Bride Moon `27.0°` (`Aries`, `Krittika P1`, Nak `2`, Antya Nadi, lord `Mars`) vs Groom Moon `31.0°` (`Taurus`, `Krittika P2`, Nak `2`, Antya Nadi, lord `Venus`): `Bhakoot = 2-12` (`raw=0`, unexempted since Mars–Venus Maitri `= 3`), `Nadi`: same Nak `2` (`Krittika`, dual-sign!) & different signs `Aries vs Taurus` → `raw=0`, **N1 fires → `adjusted = 8`**!
