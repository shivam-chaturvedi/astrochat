import {
  PLANET_ABBR,
  VIMSHOTTARI_ORDER,
  VIMSHOTTARI_YEARS,
} from '../../data/astroConstants';
import { DashaNode, DashaTransitionItem } from '../../types/astro';
import { nakshatraOf } from '../core';
import { formatJdInOffset } from '../../utils/timeNormalization';

const DAYS_PER_SAVANA_YEAR = 365.2425;

export function computeActiveMahadashaEndJd(
  moonLonSidereal: number,
  birthJdUt: number,
  nowJdUt: number,
): number {
  const nak = nakshatraOf(moonLonSidereal);
  const startLord = nak.lord;
  const startIdx = VIMSHOTTARI_ORDER.indexOf(
    startLord as (typeof VIMSHOTTARI_ORDER)[number],
  );
  const mdFullYears = VIMSHOTTARI_YEARS[startLord];
  const elapsedYears = nak.fractionElapsed * mdFullYears;
  let cursor = birthJdUt - elapsedYears * DAYS_PER_SAVANA_YEAR;

  for (let i = 0; i < 9; i++) {
    const mdLord = VIMSHOTTARI_ORDER[(startIdx + i) % 9];
    const mdEnd = cursor + VIMSHOTTARI_YEARS[mdLord] * DAYS_PER_SAVANA_YEAR;
    if (nowJdUt >= cursor && nowJdUt < mdEnd) {
      return mdEnd;
    }
    cursor = mdEnd;
  }
  return 0;
}

function buildChildrenRecursive(
  lord: string,
  startJd: number,
  endJd: number,
  levelIndex: number,
  maxDepth: number,
  offsetMin: number,
  nowJd: number,
  parentId: string,
): DashaNode[] | undefined {
  if (levelIndex >= maxDepth) return undefined;
  const levels: DashaNode['level'][] = [
    'Mahadasha',
    'Antardasha',
    'Pratyantar',
    'Sookshma',
    'Prana',
  ];
  const levelName = levels[levelIndex];
  const duration = endJd - startJd;
  const idx = VIMSHOTTARI_ORDER.indexOf(
    lord as (typeof VIMSHOTTARI_ORDER)[number],
  );
  const children: DashaNode[] = [];
  let cursor = startJd;

  for (let i = 0; i < 9; i++) {
    const subLord = VIMSHOTTARI_ORDER[(idx + i) % 9];
    const subDur = duration * (VIMSHOTTARI_YEARS[subLord] / 120);
    const subEnd = cursor + subDur;
    const isActive = nowJd >= cursor && nowJd < subEnd;
    const id = `${parentId}-${subLord}`;

    // Always build up to depth 3 (Pratyantar) for all active chains or depth 2 (AD) for non-active MDs
    const shouldDescend =
      levelIndex + 1 < maxDepth && (isActive || levelIndex + 1 <= 2);

    children.push({
      id,
      planet: subLord,
      lordAbbr: PLANET_ABBR[subLord] ?? subLord.slice(0, 2),
      range: `${formatJdInOffset(cursor, offsetMin, 'date')} – ${formatJdInOffset(subEnd, offsetMin, 'date')}`,
      startIso: formatJdInOffset(cursor, offsetMin, 'datetime'),
      endIso: formatJdInOffset(subEnd, offsetMin, 'datetime'),
      startJd: cursor,
      endJd: subEnd,
      level: levelName,
      active: isActive,
      children: shouldDescend
        ? buildChildrenRecursive(
            subLord,
            cursor,
            subEnd,
            levelIndex + 1,
            maxDepth,
            offsetMin,
            nowJd,
            id,
          )
        : undefined,
    });
    cursor = subEnd;
  }

  return children;
}

export function computeVimshottariDasha(
  moonLonSidereal: number,
  birthJdUt: number,
  offsetMin: number,
  nowJdUt: number,
): {
  tree: DashaNode[];
  activeChain: {
    md: string;
    ad: string;
    pd: string;
    sd: string;
    prana: string;
  };
  dashaSummary: string;
  upcomingTransitions: DashaTransitionItem[];
} {
  const nak = nakshatraOf(moonLonSidereal);
  const startLord = nak.lord;
  const startIdx = VIMSHOTTARI_ORDER.indexOf(
    startLord as (typeof VIMSHOTTARI_ORDER)[number],
  );
  const mdFullYears = VIMSHOTTARI_YEARS[startLord];
  const elapsedYears = nak.fractionElapsed * mdFullYears;
  const firstMdStartJd = birthJdUt - elapsedYears * DAYS_PER_SAVANA_YEAR;

  const tree: DashaNode[] = [];
  let cursor = firstMdStartJd;

  // Compute full 120-year cycle from virtual Mahadasha start
  for (let i = 0; i < 9; i++) {
    const mdLord = VIMSHOTTARI_ORDER[(startIdx + i) % 9];
    const mdDur = VIMSHOTTARI_YEARS[mdLord] * DAYS_PER_SAVANA_YEAR;
    const mdEnd = cursor + mdDur;
    const isActive = nowJdUt >= cursor && nowJdUt < mdEnd;
    const id = `md-${mdLord}-${i}`;
    // Expand deeper levels (up to level 5 = Prana) when active so UI can inspect active sub-periods
    const maxDepth = isActive ? 5 : 2;

    tree.push({
      id,
      planet: mdLord,
      lordAbbr: PLANET_ABBR[mdLord] ?? mdLord.slice(0, 2),
      range: `${formatJdInOffset(cursor, offsetMin, 'date')} – ${formatJdInOffset(mdEnd, offsetMin, 'date')}`,
      startIso: formatJdInOffset(cursor, offsetMin, 'datetime'),
      endIso: formatJdInOffset(mdEnd, offsetMin, 'datetime'),
      startJd: cursor,
      endJd: mdEnd,
      level: 'Mahadasha',
      active: isActive,
      children: buildChildrenRecursive(
        mdLord,
        cursor,
        mdEnd,
        1,
        maxDepth,
        offsetMin,
        nowJdUt,
        id,
      ),
    });

    cursor = mdEnd;
  }

  // Extract active chain + upcoming transitions strictly from computed tree
  let md = startLord;
  let ad = startLord;
  let pd = startLord;
  let sd = startLord;
  let prana = startLord;
  const upcomingTransitions: DashaTransitionItem[] = [];

  const activeMd = tree.find(n => n.active) ?? tree[0];
  if (activeMd) {
    md = activeMd.planet;
    const nextMdIdx = tree.indexOf(activeMd) + 1;
    if (nextMdIdx < tree.length) {
      const nxt = tree[nextMdIdx];
      upcomingTransitions.push({
        id: `tr-${nxt.id}`,
        title: `${nxt.planet} Mahadasha begins`,
        subtitle: `Follows ${activeMd.planet} Mahadasha`,
        dateLabel: formatJdInOffset(nxt.startJd, offsetMin, 'date'),
        daysUntil: Math.max(0, Math.round(nxt.startJd - nowJdUt)),
        jd: nxt.startJd,
      });
    }

    const activeAd = activeMd.children?.find(n => n.active);
    if (activeAd) {
      ad = activeAd.planet;
      for (const siblingAd of activeMd.children ?? []) {
        if (siblingAd.startJd > nowJdUt) {
          upcomingTransitions.push({
            id: `tr-${siblingAd.id}`,
            title: `${md} – ${siblingAd.planet} Antardasha`,
            subtitle: `Sub-period shift inside ${md} MD`,
            dateLabel: formatJdInOffset(siblingAd.startJd, offsetMin, 'date'),
            daysUntil: Math.max(0, Math.round(siblingAd.startJd - nowJdUt)),
            jd: siblingAd.startJd,
          });
          if (upcomingTransitions.length >= 6) break;
        }
      }

      const activePd = activeAd.children?.find(n => n.active);
      if (activePd) {
        pd = activePd.planet;
        for (const sibPd of activeAd.children ?? []) {
          if (sibPd.startJd > nowJdUt) {
            upcomingTransitions.push({
              id: `tr-${sibPd.id}`,
              title: `${md}–${ad}–${sibPd.planet} Pratyantar`,
              subtitle: `Fine timing window`,
              dateLabel: formatJdInOffset(sibPd.startJd, offsetMin, 'date'),
              daysUntil: Math.max(0, Math.round(sibPd.startJd - nowJdUt)),
              jd: sibPd.startJd,
            });
            break;
          }
        }
        const activeSd = activePd.children?.find(n => n.active);
        if (activeSd) {
          sd = activeSd.planet;
          const activePr = activeSd.children?.find(n => n.active);
          if (activePr) prana = activePr.planet;
        }
      }
    }
  }

  upcomingTransitions.sort((a, b) => a.jd - b.jd);

  return {
    tree,
    activeChain: { md, ad, pd, sd, prana },
    dashaSummary: `${md.slice(0, 2)}–${ad.slice(0, 2)}–${pd.slice(0, 2)}`,
    upcomingTransitions: upcomingTransitions.slice(0, 8),
  };
}

// Yogini Dasha: 36-year cycle [(nakshatra_1based + 3) % 8]
const YOGINI_SEQ = [
  { yogini: 'Mangala', lord: 'Moon', years: 1 },
  { yogini: 'Pingala', lord: 'Sun', years: 2 },
  { yogini: 'Dhanya', lord: 'Jupiter', years: 3 },
  { yogini: 'Bhramari', lord: 'Mars', years: 4 },
  { yogini: 'Bhadrika', lord: 'Mercury', years: 5 },
  { yogini: 'Ulka', lord: 'Saturn', years: 6 },
  { yogini: 'Siddha', lord: 'Venus', years: 7 },
  { yogini: 'Sankata', lord: 'Rahu', years: 8 },
];

export function computeYoginiDashaSummary(
  moonLonSidereal: number,
  birthJdUt: number,
  offsetMin: number,
  nowJdUt: number,
) {
  const nak = nakshatraOf(moonLonSidereal);
  const seqIdx = (nak.index + 1 + 2) % 8;
  const firstItem = YOGINI_SEQ[seqIdx];
  let cursor = birthJdUt - nak.fractionElapsed * firstItem.years * DAYS_PER_SAVANA_YEAR;
  const rows: Array<{
    id: string;
    yogini: string;
    lord: string;
    range: string;
    active: boolean;
  }> = [];

  for (let i = 0; i < 16; i++) {
    const item = YOGINI_SEQ[(seqIdx + i) % 8];
    const end = cursor + item.years * DAYS_PER_SAVANA_YEAR;
    const active = nowJdUt >= cursor && nowJdUt < end;
    if (end >= birthJdUt) {
      rows.push({
        id: `yog-${i}-${item.yogini}`,
        yogini: item.yogini,
        lord: item.lord,
        range: `${formatJdInOffset(cursor, offsetMin, 'date')} – ${formatJdInOffset(end, offsetMin, 'date')}`,
        active,
      });
    }
    cursor = end;
    if (rows.length >= 8 && cursor > nowJdUt + 10 * DAYS_PER_SAVANA_YEAR) break;
  }
  return rows;
}

// Ashtottari Dasha: 108-year 8-lord cycle (Su 6, Mo 15, Ma 8, Me 17, Sa 10, Ju 19, Ra 12, Ve 21)
const ASHTOTTARI_SEQ = [
  { lord: 'Sun', years: 6 },
  { lord: 'Moon', years: 15 },
  { lord: 'Mars', years: 8 },
  { lord: 'Mercury', years: 17 },
  { lord: 'Saturn', years: 10 },
  { lord: 'Jupiter', years: 19 },
  { lord: 'Rahu', years: 12 },
  { lord: 'Venus', years: 21 },
];

export function computeAshtottariDashaSummary(
  moonLonSidereal: number,
  birthJdUt: number,
  offsetMin: number,
  nowJdUt: number,
) {
  const nak = nakshatraOf(moonLonSidereal);
  // Ardra(5) maps to Rahu -> offset from Ardra in 28-nak scheme mapped across 8 lords
  const mappedIdx = (nak.index - 5 + 27) % 8;
  const first = ASHTOTTARI_SEQ[mappedIdx];
  let cursor = birthJdUt - nak.fractionElapsed * first.years * DAYS_PER_SAVANA_YEAR;
  const rows: Array<{ id: string; lord: string; range: string; active: boolean }> = [];
  for (let i = 0; i < 8; i++) {
    const item = ASHTOTTARI_SEQ[(mappedIdx + i) % 8];
    const end = cursor + item.years * DAYS_PER_SAVANA_YEAR;
    rows.push({
      id: `ash-${i}-${item.lord}`,
      lord: item.lord,
      range: `${formatJdInOffset(cursor, offsetMin, 'date')} – ${formatJdInOffset(end, offsetMin, 'date')}`,
      active: nowJdUt >= cursor && nowJdUt < end,
    });
    cursor = end;
  }
  return rows;
}
