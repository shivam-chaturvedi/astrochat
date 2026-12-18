import {
  PLANET_ABBR,
  VIMSHOTTARI_ORDER,
  VIMSHOTTARI_YEARS,
} from '../../data/astroConstants';
import { DashaNode, DashaTransitionItem } from '../../types/astro';
import {
  PredictionInputPayload,
  SerializedDashaPeriod,
} from '../../types/prediction';
import { nakshatraOf } from '../core';
import { formatJdInOffset, jdToDate } from '../../utils/timeNormalization';

export const DAYS_PER_SAVANA_YEAR = 365.2425;
export const DAYS_PER_VIMSHOTTARI_CYCLE = 120 * DAYS_PER_SAVANA_YEAR;

function jdToUtcIsoExact(jdUt: number): string {
  return jdToDate(jdUt).toISOString();
}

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
      range: `${formatJdInOffset(cursor, offsetMin, 'date')} to ${formatJdInOffset(subEnd, offsetMin, 'date')}`,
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
      range: `${formatJdInOffset(cursor, offsetMin, 'date')} to ${formatJdInOffset(mdEnd, offsetMin, 'date')}`,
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
            title: `${md}-${siblingAd.planet} Antardasha`,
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
              title: `${md}-${ad}-${sibPd.planet} Pratyantar`,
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
    dashaSummary: `${md.slice(0, 2)}-${ad.slice(0, 2)}-${pd.slice(0, 2)}`,
    upcomingTransitions: upcomingTransitions.slice(0, 8),
  };
}

/**
 * Authoritative Target-Date Vimshottari Dasha Resolver (Phase P2).
 * Always resolves strictly against `targetJdUt` using half-open [startJd, endJd),
 * Gregorian solar year 365.2425 days/year, Moon Nakshatra birth balance,
 * pre_birth / >120y extended_cycle bounds, exact 5-level active expansion, and UTC ISOs.
 */
export function resolveVimshottariForTargetDate(params: {
  moonLonSidereal: number;
  birthJdUt: number;
  targetJdUt: number;
}): PredictionInputPayload['dashaSystems']['vimshottari'] {
  const { moonLonSidereal, birthJdUt, targetJdUt } = params;
  const targetQueryUtcIso = jdToUtcIsoExact(targetJdUt);

  if (
    !Number.isFinite(moonLonSidereal) ||
    !Number.isFinite(birthJdUt) ||
    !Number.isFinite(targetJdUt)
  ) {
    throw new Error('resolveVimshottariForTargetDate requires finite numeric inputs.');
  }

  const nak = nakshatraOf(moonLonSidereal);
  const startLord = nak.lord;
  const startIdx = VIMSHOTTARI_ORDER.indexOf(
    startLord as (typeof VIMSHOTTARI_ORDER)[number],
  );
  const mdFullYears = VIMSHOTTARI_YEARS[startLord];
  const firstMdStartJd =
    birthJdUt - nak.fractionElapsed * mdFullYears * DAYS_PER_SAVANA_YEAR;

  const isPreBirth = targetJdUt < birthJdUt;
  const cycleIndex = isPreBirth
    ? 0
    : Math.max(
        0,
        Math.floor((targetJdUt - firstMdStartJd) / DAYS_PER_VIMSHOTTARI_CYCLE),
      );
  const cycleRangeStatus: PredictionInputPayload['dashaSystems']['vimshottari']['cycleRangeStatus'] =
    isPreBirth
      ? 'pre_birth'
      : cycleIndex > 0
        ? 'extended_cycle'
        : 'in_primary_120y_cycle';

  const cycleStartJd = firstMdStartJd + cycleIndex * DAYS_PER_VIMSHOTTARI_CYCLE;
  const LEVELS: SerializedDashaPeriod['level'][] = [
    'Mahadasha',
    'Antardasha',
    'Pratyantar',
    'Sookshma',
    'Prana',
  ];

  const expandSerializedChildren = (
    parentLord: string,
    startJd: number,
    endJd: number,
    levelIdx: number,
    maxDepth: number,
    parentId: string,
  ): SerializedDashaPeriod[] | undefined => {
    if (levelIdx >= maxDepth) return undefined;
    const duration = endJd - startJd;
    const idx = VIMSHOTTARI_ORDER.indexOf(
      parentLord as (typeof VIMSHOTTARI_ORDER)[number],
    );
    const items: SerializedDashaPeriod[] = [];
    let cursor = startJd;
    for (let i = 0; i < 9; i++) {
      const subLord = VIMSHOTTARI_ORDER[(idx + i) % 9];
      const subDur = duration * (VIMSHOTTARI_YEARS[subLord] / 120);
      const subEnd = cursor + subDur;
      const active = !isPreBirth && targetJdUt >= cursor && targetJdUt < subEnd;
      const id = `${parentId}-${subLord}`;
      const elapsedFraction =
        targetJdUt <= cursor
          ? 0
          : targetJdUt >= subEnd
            ? 1
            : (targetJdUt - cursor) / subDur;

      // Keep active branch expanded down to Prana (depth 5); sibling branches expand AD at depth 2 and PD at depth 3 within active MD
      const canDescend =
        levelIdx + 1 < maxDepth && (active || levelIdx + 1 <= 2);

      items.push({
        id,
        planet: subLord,
        level: LEVELS[levelIdx],
        active,
        expansionDepth: (maxDepth >= 5 ? 5 : 2) as 2 | 5,
        startJd: cursor,
        endJd: subEnd,
        startUtcIso: jdToUtcIsoExact(cursor),
        endUtcIso: jdToUtcIsoExact(subEnd),
        durationDays: subDur,
        elapsedFraction,
        children: canDescend
          ? expandSerializedChildren(
              subLord,
              cursor,
              subEnd,
              levelIdx + 1,
              maxDepth,
              id,
            )
          : undefined,
      });
      cursor = subEnd;
    }
    return items;
  };

  const mahadashas: SerializedDashaPeriod[] = [];
  let cursor = cycleStartJd;
  for (let i = 0; i < 9; i++) {
    const mdLord = VIMSHOTTARI_ORDER[(startIdx + i) % 9];
    const mdDur = VIMSHOTTARI_YEARS[mdLord] * DAYS_PER_SAVANA_YEAR;
    const mdEnd = cursor + mdDur;
    const active = !isPreBirth && targetJdUt >= cursor && targetJdUt < mdEnd;
    const maxDepth = active ? 5 : 2;
    const id = `md-${cycleIndex}-${mdLord}-${i}`;
    const elapsedFraction =
      targetJdUt <= cursor
        ? 0
        : targetJdUt >= mdEnd
          ? 1
          : (targetJdUt - cursor) / mdDur;

    mahadashas.push({
      id,
      planet: mdLord,
      level: 'Mahadasha',
      active,
      expansionDepth: maxDepth,
      startJd: cursor,
      endJd: mdEnd,
      startUtcIso: jdToUtcIsoExact(cursor),
      endUtcIso: jdToUtcIsoExact(mdEnd),
      durationDays: mdDur,
      elapsedFraction,
      children: expandSerializedChildren(mdLord, cursor, mdEnd, 1, maxDepth, id),
    });
    cursor = mdEnd;
  }

  let activeChainAtTarget: PredictionInputPayload['dashaSystems']['vimshottari']['activeChainAtTarget'] =
    null;
  const upcomingTransitions: PredictionInputPayload['dashaSystems']['vimshottari']['upcomingTransitions'] =
    [];

  if (!isPreBirth) {
    const activeMdIdx = mahadashas.findIndex(n => n.active);
    const activeMd = activeMdIdx >= 0 ? mahadashas[activeMdIdx] : undefined;
    if (activeMd) {
      for (let j = activeMdIdx + 1; j < mahadashas.length; j++) {
        const nxtMd = mahadashas[j];
        if (nxtMd.startJd > targetJdUt) {
          upcomingTransitions.push({
            level: 'Mahadasha',
            title: `${nxtMd.planet} Mahadasha begins`,
            jdUt1: nxtMd.startJd,
            utcIso: nxtMd.startUtcIso,
            daysUntilTarget: nxtMd.startJd - targetJdUt,
          });
          break;
        }
      }
      if (activeMdIdx === mahadashas.length - 1) {
        const nextCycleMdStart = cursor;
        const firstLordNext = VIMSHOTTARI_ORDER[startIdx % 9];
        upcomingTransitions.push({
          level: 'Mahadasha',
          title: `${firstLordNext} Mahadasha (Next Cycle) begins`,
          jdUt1: nextCycleMdStart,
          utcIso: jdToUtcIsoExact(nextCycleMdStart),
          daysUntilTarget: nextCycleMdStart - targetJdUt,
        });
      }

      const activeAd = activeMd.children?.find(n => n.active);
      if (activeAd) {
        for (const sibAd of activeMd.children ?? []) {
          if (sibAd.startJd > targetJdUt) {
            upcomingTransitions.push({
              level: 'Antardasha',
              title: `${activeMd.planet}-${sibAd.planet} Antardasha`,
              jdUt1: sibAd.startJd,
              utcIso: sibAd.startUtcIso,
              daysUntilTarget: sibAd.startJd - targetJdUt,
            });
            if (upcomingTransitions.length >= 4) break;
          }
        }
        const activePd = activeAd.children?.find(n => n.active);
        if (activePd) {
          for (const sibPd of activeAd.children ?? []) {
            if (sibPd.startJd > targetJdUt) {
              upcomingTransitions.push({
                level: 'Pratyantar',
                title: `${activeMd.planet}-${activeAd.planet}-${sibPd.planet} Pratyantar`,
                jdUt1: sibPd.startJd,
                utcIso: sibPd.startUtcIso,
                daysUntilTarget: sibPd.startJd - targetJdUt,
              });
              break;
            }
          }
          const activeSd = activePd.children?.find(n => n.active);
          if (activeSd) {
            for (const sibSd of activePd.children ?? []) {
              if (sibSd.startJd > targetJdUt) {
                upcomingTransitions.push({
                  level: 'Sookshma',
                  title: `${activeMd.planet}-${activeAd.planet}-${activePd.planet}-${sibSd.planet} Sookshma`,
                  jdUt1: sibSd.startJd,
                  utcIso: sibSd.startUtcIso,
                  daysUntilTarget: sibSd.startJd - targetJdUt,
                });
                break;
              }
            }
            const activePrana = activeSd.children?.find(n => n.active);
            if (activePrana) {
              for (const sibPr of activeSd.children ?? []) {
                if (sibPr.startJd > targetJdUt) {
                  upcomingTransitions.push({
                    level: 'Prana',
                    title: `${activeMd.planet}-${activeAd.planet}-${activePd.planet}-${activeSd.planet}-${sibPr.planet} Prana`,
                    jdUt1: sibPr.startJd,
                    utcIso: sibPr.startUtcIso,
                    daysUntilTarget: sibPr.startJd - targetJdUt,
                  });
                  break;
                }
              }
              activeChainAtTarget = {
                md: activeMd.planet,
                ad: activeAd.planet,
                pd: activePd.planet,
                sd: activeSd.planet,
                prana: activePrana.planet,
                mdStartJd: activeMd.startJd,
                mdEndJd: activeMd.endJd,
                adStartJd: activeAd.startJd,
                adEndJd: activeAd.endJd,
                pdStartJd: activePd.startJd,
                pdEndJd: activePd.endJd,
                sdStartJd: activeSd.startJd,
                sdEndJd: activeSd.endJd,
                pranaStartJd: activePrana.startJd,
                pranaEndJd: activePrana.endJd,
                mdStartUtcIso: activeMd.startUtcIso,
                mdEndUtcIso: activeMd.endUtcIso,
                adStartUtcIso: activeAd.startUtcIso,
                adEndUtcIso: activeAd.endUtcIso,
                pdStartUtcIso: activePd.startUtcIso,
                pdEndUtcIso: activePd.endUtcIso,
                sdStartUtcIso: activeSd.startUtcIso,
                sdEndUtcIso: activeSd.endUtcIso,
                pranaStartUtcIso: activePrana.startUtcIso,
                pranaEndUtcIso: activePrana.endUtcIso,
                mdDurationDays: activeMd.durationDays,
                adDurationDays: activeAd.durationDays,
                pdDurationDays: activePd.durationDays,
                sdDurationDays: activeSd.durationDays,
                pranaDurationDays: activePrana.durationDays,
                mdRemainingDays: Math.max(0, activeMd.endJd - targetJdUt),
                adRemainingDays: Math.max(0, activeAd.endJd - targetJdUt),
                pdRemainingDays: Math.max(0, activePd.endJd - targetJdUt),
                sdRemainingDays: Math.max(0, activeSd.endJd - targetJdUt),
                pranaRemainingDays: Math.max(0, activePrana.endJd - targetJdUt),
              };
            }
          }
        }
      }
    }
  }

  upcomingTransitions.sort((a, b) => a.jdUt1 - b.jdUt1);

  return {
    system: 'vimshottari_120y',
    targetQueryJdUt1: targetJdUt,
    targetQueryUtcIso,
    cycleRangeStatus,
    cycleIndex,
    activeChainAtTarget,
    mahadashas,
    upcomingTransitions: upcomingTransitions.slice(0, 10),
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
        range: `${formatJdInOffset(cursor, offsetMin, 'date')} to ${formatJdInOffset(end, offsetMin, 'date')}`,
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
      range: `${formatJdInOffset(cursor, offsetMin, 'date')} to ${formatJdInOffset(end, offsetMin, 'date')}`,
      active: nowJdUt >= cursor && nowJdUt < end,
    });
    cursor = end;
  }
  return rows;
}
