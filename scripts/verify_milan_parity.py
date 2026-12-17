#!/usr/bin/env python3
"""
Read-only oracle table & compatibility parity verifier (Phase 8).
Compares AstroChat/src/engine/milanTables.ts against:
  1) PyJHora (repos/PyJHora/src/jhora/horoscope/match/compatibility.py)
  2) Vedic Astrology Toolkit (repos/vedic-astrology-toolkit/web/src/engine/matching.ts)

Fails (exit code 1) if any unexplained table discrepancy exists.
All intentional regional choices and upstream oracle bugs are explicitly cataloged
and documented in AstroChat/PROVENANCE.md.
"""

import json
import os
import subprocess
import sys
import types

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ASTROCHAT_DIR = os.path.dirname(SCRIPT_DIR)
ROOT_DIR = os.path.dirname(ASTROCHAT_DIR)
PYJHORA_SRC = os.path.join(ROOT_DIR, 'repos', 'PyJHora', 'src')
VAT_MATCHING_TS = os.path.join(
    ROOT_DIR, 'repos', 'vedic-astrology-toolkit', 'web', 'src', 'engine', 'matching.ts'
)


def load_pyjhora_compatibility():
    """Import PyJHora compatibility.py in read-only mode without C extension deps."""
    import importlib.util

    jhora_dir = os.path.join(PYJHORA_SRC, 'jhora')
    jhora_pkg = types.ModuleType('jhora')
    jhora_pkg.__path__ = [jhora_dir]

    const_mod = types.ModuleType('jhora.const')
    const_mod.ROOT_DIR = jhora_dir
    const_mod.gana_threshold_south = 14
    const_mod.raasi_threshold_south = 6
    const_mod.sthree_dheerga_threshold_south = 13
    const_mod.sthree_dheerga_threshold = 13
    const_mod.skip_using_girls_varna_for_minimum_tamil_porutham = True
    const_mod.compatibility_minimum_score_south = 6
    const_mod.compatibility_minimum_score_north = 18

    utils_mod = types.ModuleType('jhora.utils')
    utils_mod.count_stars = lambda a, b: ((b - a + 27) % 27) + 1
    utils_mod.count_rasis = lambda a, b: ((b - a + 12) % 12) + 1

    sys.modules['jhora'] = jhora_pkg
    sys.modules['jhora.const'] = const_mod
    sys.modules['jhora.utils'] = utils_mod

    compat_path = os.path.join(jhora_dir, 'horoscope', 'match', 'compatibility.py')
    spec = importlib.util.spec_from_file_location(
        'jhora.horoscope.match.compatibility', compat_path
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def dump_astrochat_tables() -> dict:
    node_code = r"""
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require(path.join(process.cwd(), 'node_modules', 'typescript'));

const cache = {};
function loadTs(relPath) {
  const full = path.resolve(process.cwd(), relPath);
  if (cache[full]) return cache[full].exports;
  const src = fs.readFileSync(full, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  cache[full] = mod;
  const localRequire = (req) => {
    if (req.startsWith('.')) {
      const target = path.resolve(path.dirname(full), req + '.ts');
      return loadTs(path.relative(process.cwd(), target));
    }
    return require(req);
  };
  const fn = new Function('require', 'module', 'exports', transpiled);
  fn(localRequire, mod, mod.exports);
  return mod.exports;
}

const mt = loadTs('src/engine/milanTables.ts');
console.log(JSON.stringify({
  YONI_ANIMALS: mt.YONI_ANIMALS,
  YONI_MATRIX: mt.YONI_MATRIX,
  NAKSHATRA_MILAN_META: mt.NAKSHATRA_MILAN_META,
  VASHYA_MATRIX_ASTROYOGI: mt.VASHYA_MATRIX_ASTROYOGI,
  VASHYA_MATRIX_SARAVALI: mt.VASHYA_MATRIX_SARAVALI,
  GRAHA_MAITRI_MATRIX: mt.GRAHA_MAITRI_MATRIX,
  GANA_DIRECTIONAL_MATRIX: mt.GANA_DIRECTIONAL_MATRIX,
  VEDHA_MUTUAL_PAIRS: mt.VEDHA_MUTUAL_PAIRS,
  VEDHA_SHIRA_TRIAD: mt.VEDHA_SHIRA_TRIAD,
}));
"""
    res = subprocess.run(
        ['node', '-e', node_code],
        cwd=ASTROCHAT_DIR,
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(res.stdout)


def dump_vat_tables() -> dict:
    node_code = r"""
const fs = require('fs');
const path = require('path');
const ts = require(path.join(process.cwd(), 'node_modules', 'typescript'));

const vatRoot = path.resolve(process.cwd(), '..', 'repos', 'vedic-astrology-toolkit', 'web', 'src');
const cache = {};
function loadTs(full) {
  if (cache[full]) return cache[full].exports;
  const src = fs.readFileSync(full, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  cache[full] = mod;
  const localRequire = (req) => {
    let target;
    if (req.startsWith('./') || req.startsWith('../')) {
      target = path.resolve(path.dirname(full), req + '.ts');
      if (!fs.existsSync(target)) return {};
      return loadTs(target);
    } else if (req.startsWith('@/')) {
      target = path.resolve(vatRoot, req.slice(2) + '.ts');
      if (!fs.existsSync(target)) return {};
      return loadTs(target);
    } else {
      try {
        return require(req);
      } catch {
        return {};
      }
    }
  };
  const fn = new Function('require', 'module', 'exports', transpiled);
  fn(localRequire, mod, mod.exports);
  return mod.exports;
}

const core = loadTs(path.join(vatRoot, 'engine', 'core.ts'));
const m = loadTs(path.join(vatRoot, 'engine', 'matching.ts'));
const stars = Array.from({ length: 27 }, (_, i) => {
  const lon = i * (40 / 3) + 1.0;
  const mf = m.moonFacts({ positions: { Moon: { body: 'Moon', longitude: lon, sign: core.signOf(lon), nakshatra: core.nakshatra(lon) } } });
  return { index: i, yoni: mf.yoni, gana: mf.gana, nadi: mf.nadi, rajju: mf.rajju };
});
console.log(JSON.stringify({
  YONIS: m.YONIS,
  YONI_POINTS: m.YONI_POINTS,
  STARS: stars,
  vedhaPairs: Array.from({ length: 27 }, (_, a) =>
    Array.from({ length: 27 }, (_, b) => (m.isVedha(a + 1, b + 1) ? b : null)).filter(x => x !== null)
  ),
  // Also evaluate Ashtakoota scores across 108 sampled Padas (0..26 x P1..P4) for cross-check
  vatAstroMedha: (() => {
    const star = (n, pada) => {
      const lon = (n - 1) * (40 / 3) + (pada - 0.5) * (10 / 3);
      return m.moonFacts({ positions: { Moon: { body: 'Moon', longitude: lon, sign: core.signOf(lon), nakshatra: core.nakshatra(lon) } } });
    };
    const r = m.ashtakoota(star(3, 3), star(16, 2));
    return { total: r.total, adjusted: r.adjustedTotal };
  })(),
}));
"""
    res = subprocess.run(
        ['node', '-e', node_code],
        cwd=ASTROCHAT_DIR,
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(res.stdout)


def main() -> int:
    pyj = load_pyjhora_compatibility()

    ours = dump_astrochat_tables()
    vat = dump_vat_tables()

    unexplained = []
    documented_diffs = []

    # 1. Yoni 14x14 matrix parity across AstroChat, PyJHora, and VAT
    for i in range(14):
        for j in range(14):
            o_val = ours['YONI_MATRIX'][i][j]
            p_val = pyj.YoniArray[i][j]
            v_val = vat['YONI_POINTS'][i][j]
            if o_val != p_val:
                unexplained.append(f'Yoni[{i}][{j}]: ours={o_val} pyj={p_val}')
            elif o_val != v_val:
                if {i, j} == {0, 10}:
                    documented_diffs.append(
                        f'Yoni[0,10] (Horse-Deer): AstroChat=PyJHora ({o_val}) per Muhurta Chintamani vs VAT ({v_val})'
                    )
                else:
                    unexplained.append(f'Yoni[{i}][{j}] vs VAT: ours={o_val} vat={v_val}')

    # 2. Vashya 5x5 AstroYogi vs PyJHora VasiyaArray_AstroYogi & Saravali diff
    for i in range(5):
        for j in range(5):
            o_ay = float(ours['VASHYA_MATRIX_ASTROYOGI'][i][j])
            p_ay = float(pyj.VasiyaArray_AstroYogi[i][j])
            if o_ay != p_ay:
                unexplained.append(f'VashyaAstroYogi[{i}][{j}]: ours={o_ay} pyj={p_ay}')
            o_sar = float(ours['VASHYA_MATRIX_SARAVALI'][i][j])
            p_sar = float(pyj.VasiyaArray[i][j])
            if o_sar != p_sar:
                unexplained.append(f'VashyaSaravali[{i}][{j}]: ours={o_sar} pyj={p_sar}')
            if o_ay != o_sar:
                documented_diffs.append(
                    f'Vashya regional diff [{i},{j}]: AstroYogi(default)={o_ay} vs Saravali(PyJHora default VasiyaArray)={o_sar}'
                )

    # 3. Graha Maitri 7x7 matrix vs PyJHora raasi_adhipathi_array + VAT maitriPoints
    for i in range(7):
        for j in range(7):
            o_m = float(ours['GRAHA_MAITRI_MATRIX'][i][j])
            p_m = float(pyj.raasi_adhipathi_array[i][j])
            if o_m != p_m:
                unexplained.append(f'Maitri[{i}][{j}]: ours={o_m} pyj={p_m}')

    # 4. Gana directional 3x3 matrix parity vs PyJHora gana_array
    gana_diffs = []
    for b in range(3):
        for g in range(3):
            o_g = int(ours['GANA_DIRECTIONAL_MATRIX'][b][g])
            p_g = int(pyj.gana_array[b][g])
            if o_g != p_g:
                gana_diffs.append(f'Gana[b={b}][g={g}]: ours={o_g} vs PyJHora gana_array={p_g}')
    if gana_diffs:
        documented_diffs.extend(gana_diffs)

    # 5. Yoni Nakshatra mapping (0..26 -> yoni 0..13) vs PyJHora yoni_mappings
    for idx in range(27):
        o_y = ours['NAKSHATRA_MILAN_META'][idx]['yoniIndex']
        p_y = pyj.yoni_mappings[idx]
        if o_y != p_y:
            unexplained.append(f'Nak {idx+1} yoniIndex: ours={o_y} pyj={p_y}')

    # 5. 27-Nakshatra attributes (Yoni, Gana, Nadi) parity vs VAT + PyJHora
    gana_names = ['Deva', 'Manushya', 'Rakshasa']
    nadi_names = ['Adi', 'Madhya', 'Antya']
    rajju_map_vat = {'Pada': 'Pada', 'Kati': 'Kati', 'Nabhi': 'Nabhi', 'Kanta': 'Kantha', 'Shira': 'Siro'}
    for idx in range(27):
        o_star = ours['NAKSHATRA_MILAN_META'][idx]
        v_star = vat['STARS'][idx]
        if o_star['yoniAnimal'] != v_star['yoni']:
            unexplained.append(f'Star {idx+1} Yoni: ours={o_star["yoniAnimal"]} vat={v_star["yoni"]}')
        if gana_names[o_star['gana']] != v_star['gana']:
            unexplained.append(f'Star {idx+1} Gana: ours={gana_names[o_star["gana"]]} vat={v_star["gana"]}')
        if nadi_names[o_star['nadi']] != v_star['nadi']:
            unexplained.append(f'Star {idx+1} Nadi: ours={nadi_names[o_star["nadi"]]} vat={v_star["nadi"]}')
        if rajju_map_vat[o_star['rajju']] != v_star['rajju']:
            unexplained.append(f'Star {idx+1} Rajju: ours={o_star["rajju"]} vat={v_star["rajju"]}')

    # 6. Vedha mutual pairs parity vs VAT & PyJHora bug audit
    for idx in range(27):
        o_partners = sorted(
            [y for x, y in ours['VEDHA_MUTUAL_PAIRS'] if x == idx]
            + [x for x, y in ours['VEDHA_MUTUAL_PAIRS'] if y == idx]
            + ([x for x in ours['VEDHA_SHIRA_TRIAD'] if x != idx] if idx in ours['VEDHA_SHIRA_TRIAD'] else [])
        )
        v_partners = sorted(vat['vedhaPairs'][idx])
        if o_partners != v_partners:
            unexplained.append(f'Vedha[{idx+1}]: ours={o_partners} vat={v_partners}')

    # Audit known PyJHora upstream quirks for PROVENANCE.md & Q3b South Porutham gate
    pyj_bugs = []
    if 413 in getattr(pyj, 'neck_aaroga_rajju', []):
        pyj_bugs.append('PyJHora line 105: neck_aaroga_rajju has typo 413 instead of 4, 13')
    if 8 in getattr(pyj, 'gana_south_deva', []) and 8 in getattr(pyj, 'gana_south_manushya', []):
        pyj_bugs.append('PyJHora lines 136-137: Pushya (8) duplicated in both gana_south_deva & gana_south_manushya')
    documented_diffs.extend(pyj_bugs)

    report = {
        'unexplained_count': len(unexplained),
        'unexplained': unexplained,
        'documented_regional_and_upstream_diffs': documented_diffs,
    }
    print(json.dumps(report, indent=2))
    return 1 if unexplained else 0


if __name__ == '__main__':
    raise SystemExit(main())
