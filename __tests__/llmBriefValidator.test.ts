declare const require: (mod: string) => unknown;
import { computeGocharaReport } from '../src/engine/gochara';
import { computeCoreKundli } from '../src/engine/kundliEngine';
import { buildAnswerBrief } from '../src/engine/llm/answerBriefBuilder';
import {
  buildEngineFallbackProse,
  validateLlmReplyAgainstBrief,
} from '../src/engine/llm/briefValidator';
import { runChatGenerationPipeline } from '../src/engine/llm/chatGenerationPipeline';
import { LlamaRnRuntime, setTestLlmExecutor } from '../src/engine/llm/llmRuntime';
import {
  DevFileModelProvider,
  setActiveModelProvider,
} from '../src/engine/llm/modelProvider';
import { evaluatePredictionReport } from '../src/engine/predictionEngine';
import { buildPredictionInputPayload } from '../src/engine/predictionInput';
import { ensureNativeEngineInitialized, setTestCliExecutor } from '../src/services/nativeEngine';
import { KundliProfile } from '../src/types/astro';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';

function makeProfile(): KundliProfile {
  return {
    id: 'l5-val-profile',
    initials: 'AR',
    name: 'Ananya Rao',
    dateOfBirth: '18 Dec 1995',
    timeOfBirth: '02:06 PM',
    birthplace: 'Jaipur',
    region: 'Rajasthan, IN',
    countryCode: 'IN',
    coords: '26.9124° N, 75.7873° E',
    latitude: 26.9124,
    longitude: 75.7873,
    timezone: 'Asia/Kolkata',
    birthTimeConfidence: 'exact',
    birthTimeUncertaintyMinutes: 0,
    settings: { ayanamsa: 'lahiri', nodeMode: 'mean', houseSystem: 'whole_sign' },
    moonSignIndex: 11,
    moonSign: 'Pisces',
    lagnaSign: 'Aries',
    lagnaDegree: "10°00'",
    lagnaNakshatra: 'Ashwini',
    moonNakshatra: 'Revati',
    sunSign: 'Sagittarius',
    sunNakshatra: 'Mula',
    dashaSummary: '',
  };
}

describe('Phase L5: Truth Validator, Adversarial Rejections, Retry & Fallback', () => {
  const refDate = new Date('2026-12-18T14:06:00.000Z');
  let briefCtx: ReturnType<typeof buildAnswerBrief>;
  let reportCtx: ReturnType<typeof evaluatePredictionReport>;
  let payloadCtx: ReturnType<typeof buildPredictionInputPayload>;

  beforeAll(async () => {
    const { existsSync } = require('fs') as { existsSync: (p: string) => boolean };
    const { execFileSync } = require('child_process') as {
      execFileSync: (f: string, a: string[], o: { encoding: string; maxBuffer: number }) => string;
    };
    if (!existsSync(CLI_BIN)) throw new Error(`Missing C++ CLI at ${CLI_BIN}`);
    setTestCliExecutor(args => {
      const out = execFileSync(CLI_BIN, args, {
        encoding: 'utf8',
        maxBuffer: 1024 * 1024 * 16,
      });
      return JSON.parse(out.trim());
    });
    await ensureNativeEngineInitialized();

    const profile = makeProfile();
    const bundle = await computeCoreKundli(profile, { bypassCache: true, refNowDate: refDate });
    const moon = bundle.planets.find(p => p.name === 'Moon')!;
    const gochara = await computeGocharaReport({
      natalMoonSignIdx: moon.signIndex,
      natalMoonNakIdx: Math.floor(moon.lon / (360 / 27)),
      natalLagnaSignIdx: bundle.lagnaSignIndex,
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      latitude: profile.latitude,
      longitude: profile.longitude,
      offsetMin: bundle.timeMeta.tzOffsetMin,
      ianaTimezone: profile.timezone,
      ashtakavarga: bundle.ashtakavarga,
      refDate,
    });
    payloadCtx = buildPredictionInputPayload({ profile, bundle, gochara, targetDate: refDate });
    reportCtx = evaluatePredictionReport({
      payload: payloadCtx,
      jatakId: profile.id,
      categories: ['career'],
    });
    briefCtx = buildAnswerBrief({
      question: 'How is my career growth right now?',
      payload: payloadCtx,
      report: reportCtx,
      categories: ['career'],
      todayDate: refDate,
    });
  });

  afterAll(() => {
    setTestCliExecutor(null);
    setTestLlmExecutor(null);
  });

  test('accepts truthful reply built directly from briefCtx facts', () => {
    const md = briefCtx.facts.dashaLevelPlanet.md;
    const ad = briefCtx.facts.dashaLevelPlanet.ad;
    const pd = briefCtx.facts.dashaLevelPlanet.pd;
    const jupSign = briefCtx.facts.planetSign.Jupiter.transit ?? briefCtx.facts.planetSign.Jupiter.natal;
    const truthful =
      `Your ${md} Mahadasha with ${ad} Antardasha and ${pd} Pratyantar supports steady career steps right now. ` +
      `Jupiter in ${jupSign} highlights disciplined learning alongside your active chart balance.`;
    const res = validateLlmReplyAgainstBrief(truthful, briefCtx.facts);
    expect(res.issues).toEqual([]);
    expect(res.valid).toBe(true);
  });

  test('adversarial: rejects wrong planet-house pair even if both planet and house exist separately in brief', () => {
    const houses = Array.from(briefCtx.facts.allowedHouses);
    const wrongHouse = houses.find(
      h =>
        h !== briefCtx.facts.planetHouse.Jupiter.natal &&
        h !== briefCtx.facts.planetHouse.Jupiter.transitFromMoon &&
        h !== briefCtx.facts.planetHouse.Jupiter.transitFromLagna &&
        !(briefCtx.facts.planetRulesHouses.Jupiter ?? []).includes(h),
    );
    if (wrongHouse !== undefined) {
      const lie = `Jupiter sits in House ${wrongHouse} right now and guides your steady progress forward cleanly.`;
      const res = validateLlmReplyAgainstBrief(lie, briefCtx.facts);
      expect(res.valid).toBe(false);
      expect(res.issues.some(i => i.code === 'UNGROUNDED_PLANET_HOUSE_PAIR')).toBe(true);
      expect(res.correctionHint).toContain('Previously rejected');
    }
  });

  test('adversarial: rejects wrong planet-sign pair, swapped Dasha lord, ungrounded month/duration, seasons, and banned claims', () => {
    const satSign = briefCtx.facts.planetSign.Saturn.transit;
    const otherSign = Array.from(briefCtx.facts.allowedSigns).find(
      s => s !== satSign && s !== briefCtx.facts.planetSign.Saturn.natal,
    );
    if (otherSign) {
      const rSign = validateLlmReplyAgainstBrief(
        `Saturn is transiting in ${otherSign} and brings slow steady structure for you.`,
        briefCtx.facts,
      );
      expect(rSign.valid).toBe(false);
      expect(rSign.issues.some(i => i.code === 'UNGROUNDED_PLANET_SIGN_PAIR')).toBe(true);
    }

    // Swapped Dasha lord (Moon Mahadasha when real MD is different)
    const fakeMd = briefCtx.facts.dashaLevelPlanet.md === 'Moon' ? 'Venus' : 'Moon';
    const rDasha = validateLlmReplyAgainstBrief(
      `Your ${fakeMd} Mahadasha runs right now and sets a thoughtful tone for steady work.`,
      briefCtx.facts,
    );
    expect(rDasha.valid).toBe(false);
    expect(rDasha.issues.some(i => i.code === 'UNGROUNDED_DASHA_COMBO')).toBe(true);

    // Unlisted year + ambiguous season
    const rSeason = validateLlmReplyAgainstBrief(
      `Expect a major change by summer 2039 as things settle into place cleanly.`,
      briefCtx.facts,
    );
    expect(rSeason.valid).toBe(false);
    expect(rSeason.issues.some(i => i.code === 'HALLUCINATED_DATE')).toBe(true);
    expect(rSeason.issues.some(i => i.code === 'AMBIGUOUS_SEASON_DATE')).toBe(true);

    // Relative duration with no matching window (e.g. in 11 months if no window matches)
    const rRel = validateLlmReplyAgainstBrief(
      `Your timeline opens in 11 years when the next long cycle begins strongly.`,
      briefCtx.facts,
    );
    expect(rRel.valid).toBe(false);
    expect(rRel.issues.some(i => i.code === 'UNGROUNDED_RELATIVE_DATE')).toBe(true);

    // Banned medical/finance claim
    const rBanned = validateLlmReplyAgainstBrief(
      `Expect guaranteed profit in crypto trading during your current steady chart period.`,
      briefCtx.facts,
    );
    expect(rBanned.valid).toBe(false);
    expect(rBanned.issues.some(i => i.code === 'BANNED_CLAIM')).toBe(true);
  });

  test('buildEngineFallbackProse always passes validateLlmReplyAgainstBrief and sanitizeLlmOutput', () => {
    const prose = buildEngineFallbackProse(briefCtx, reportCtx);
    expect(prose.length).toBeGreaterThanOrEqual(40);
    const val = validateLlmReplyAgainstBrief(prose, briefCtx.facts);
    expect(val.issues).toEqual([]);
    expect(val.valid).toBe(true);
  });

  test('pipeline retries once at T=0.25 with diagnostic correctionHint, then falls back cleanly if retry fails', async () => {
    setActiveModelProvider(
      new DevFileModelProvider({
        probeFn: () => ({
          exists: true,
          path: '/tmp/ready.gguf',
          byteSize: 229312224,
          validHeader: true,
          ggufVersion: 3,
        }),
      }),
    );

    const calls: Array<{ temp?: number; correction?: string }> = [];
    setTestLlmExecutor(async p => {
      calls.push({ temp: p.temperature, correction: p.retryCorrection });
      if (calls.length === 1) {
        return {
          text: 'Expect guaranteed profit in crypto next winter 2038 across all areas.',
        };
      }
      return {
        text: buildEngineFallbackProse(briefCtx, reportCtx),
      };
    });

    const retryWin = await runChatGenerationPipeline({
      question: 'How is my career growth right now?',
      payload: payloadCtx,
      report: reportCtx,
      categories: ['career'],
      abortSignal: { aborted: false },
      runtime: new LlamaRnRuntime(),
      todayDate: refDate,
    });
    expect(calls).toHaveLength(2);
    expect(calls[1].temp).toBe(0.25);
    expect(calls[1].correction).toContain('Previously rejected');
    expect(retryWin.source).toBe('llm_retry');
    expect(validateLlmReplyAgainstBrief(retryWin.finalText, retryWin.brief.facts).valid).toBe(true);

    // If retry ALSO fails validation, pipeline falls back to engine prose
    setTestLlmExecutor(async () => ({
      text: 'Expect guaranteed profit in 2042 every winter season ahead.',
    }));
    const fallbackWin = await runChatGenerationPipeline({
      question: 'How is my career growth right now?',
      payload: payloadCtx,
      report: reportCtx,
      categories: ['career'],
      abortSignal: { aborted: false },
      runtime: new LlamaRnRuntime(),
      todayDate: refDate,
    });
    expect(fallbackWin.source).toBe('engine_fallback');
    expect(validateLlmReplyAgainstBrief(fallbackWin.finalText, fallbackWin.brief.facts).valid).toBe(true);
  });
});
