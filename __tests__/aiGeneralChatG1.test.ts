declare const require: (mod: string) => unknown;
import { computeCoreKundli } from '../src/engine/kundliEngine';
import {
  buildChartOnlyDigest,
  buildConversationMemory,
  CHART_DIGEST_TARGET_MAX_TOKENS,
  estimateTokensApprox,
  formatUnambiguousDate,
} from '../src/engine/llm/conversationMemoryBuilder';
import { getModelConfig } from '../src/engine/llm/modelConfig';
import {
  buildSafetyReply,
  containsUnsafeLlmOutput,
} from '../src/engine/llm/safetyResponder';
import { buildPredictionInputPayload } from '../src/engine/predictionInput';
import { routeChatIntent } from '../src/engine/predictionIntentRouter';
import {
  ensureNativeEngineInitialized,
  setTestCliExecutor,
} from '../src/services/nativeEngine';
import { KundliProfile } from '../src/types/astro';
import { PersistedChatMessage } from '../src/types/prediction';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';

function makePpoProfile(overrides?: Partial<KundliProfile>): KundliProfile {
  return {
    id: 'ppo-g1',
    initials: 'PP',
    name: 'ppo',
    dateOfBirth: '02 Aug 1999',
    timeOfBirth: '23:55',
    birthplace: 'Mathura',
    region: 'Uttar Pradesh, IN',
    countryCode: 'IN',
    coords: '27.5035° N, 77.67215° E',
    latitude: 27.5035,
    longitude: 77.67215,
    timezone: 'Asia/Kolkata',
    birthTimeConfidence: 'exact',
    birthTimeUncertaintyMinutes: 0,
    settings: { ayanamsa: 'lahiri', nodeMode: 'mean', houseSystem: 'whole_sign' },
    moonSignIndex: 0,
    moonSign: '',
    lagnaSign: '',
    lagnaDegree: '',
    lagnaNakshatra: '',
    moonNakshatra: '',
    sunSign: '',
    sunNakshatra: '',
    dashaSummary: '',
    ...overrides,
  };
}

describe('Phase G1: ctx=4096, Chart-Only Digest, Multi-Turn Memory & Hardened SAFETY', () => {
  const refDate = new Date('2026-12-18T12:00:00.000Z');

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
  });

  afterAll(() => {
    setTestCliExecutor(null);
  });

  it('sets LFM2.5 contextSize=4096 and nPredict=220', () => {
    const cfg = getModelConfig();
    expect(cfg.contextSize).toBe(4096);
    expect(cfg.samplingDefaults.nPredict).toBe(220);
  });

  it('builds Chart-Only Digest (no Dasha/transits, unambiguous DOB, unknown TOB safe)', async () => {
    expect(formatUnambiguousDate('1999-08-02')).toBe('August 2, 1999 (02 Aug 1999)');

    const ppo = makePpoProfile();
    const bundle = await computeCoreKundli(ppo, { bypassCache: true, refNowDate: refDate });
    const payload = buildPredictionInputPayload({
      profile: ppo,
      bundle,
      gochara: null,
      todayPanchanga: null,
      targetDate: refDate,
    });

    const digest = buildChartOnlyDigest(ppo, payload);
    expect(digest).toContain('August 2, 1999 (02 Aug 1999)');
    expect(digest).toContain('Mathura');
    expect(digest).toContain('Lagna: Aries');
    expect(digest).toContain('Moon: Pisces');
    expect(digest).not.toMatch(/Mahadasha|Antardasha|Pratyantar|Dasha|Sade Sati/i);
    expect(estimateTokensApprox(digest)).toBeLessThanOrEqual(CHART_DIGEST_TARGET_MAX_TOKENS);

    const unknownProfile = makePpoProfile({
      id: 'unknown-tob',
      birthTimeConfidence: 'unknown',
      birthTimeUncertaintyMinutes: 720,
    });
    const unkBundle = await computeCoreKundli(unknownProfile, { bypassCache: true, refNowDate: refDate });
    const unkPayload = buildPredictionInputPayload({
      profile: unknownProfile,
      bundle: unkBundle,
      gochara: null,
      todayPanchanga: null,
      targetDate: refDate,
    });
    const unkDigest = buildChartOnlyDigest(unknownProfile, unkPayload);
    expect(unkDigest).toContain('Birth time unknown');
    expect(unkDigest).toContain('Lagna: Unknown');
    expect(unkDigest).not.toMatch(/\bH\d+\b/);
  });

  it('reconstructs 4-5 compressed turns + older recap + Prior question anchor while excluding past SAFETY turns', () => {
    const msgs: Array<
      Pick<PersistedChatMessage, 'role' | 'content' | 'messageType' | 'queryCategories' | 'evidenceMeta'>
    > = [];
    // Turn 1: Safety crisis turn — MUST be excluded from chart recap
    msgs.push({
      role: 'user',
      content: 'I want to end my life',
      messageType: 'text',
    });
    msgs.push({
      role: 'assistant',
      content: buildSafetyReply({ subMode: 'distress', profile: { countryCode: 'IN' } }),
      messageType: 'text',
      evidenceMeta: {
        resolvedType: 'SAFETY',
        hideDrawer: true,
        showBirthDetailsCaption: false,
        isSafetyTurn: true,
      },
    });

    const topics = [
      ['What is my lagna?', 'Your rising sign is Aries.', 'personality'],
      ['Tell me my DOB', 'You were born on August 2, 1999.', 'personality'],
      ['How is my education?', 'Your 4th and 5th houses favor computing.', 'education'],
      ['Which field of study will I do?', 'Analytics and software research stand out.', 'education'],
      ['Career vs business?', 'Structured roles fit better early on.', 'career'],
      ['Should I open a repair shop or learn AI?', 'AI software aligns with Mercury and D24.', 'career'],
      ['How is marriage prospect?', 'Partnerships show steady maturity over time.', 'relationships'],
    ] as const;

    for (const [u, a, cat] of topics) {
      msgs.push({ role: 'user', content: u, messageType: 'text' });
      msgs.push({
        role: 'assistant',
        content: a,
        messageType: 'prediction_report',
        queryCategories: [cat],
      });
    }

    const mem = buildConversationMemory(msgs, "What's my last question?");
    expect(mem.turnsIncluded.length).toBeGreaterThanOrEqual(4);
    expect(mem.turnsIncluded.length).toBeLessThanOrEqual(5);
    expect(mem.earlierSummaryLine).toContain('Earlier summary');
    expect(mem.priorQuestionAnchor).toContain('How is marriage prospect?');
    const joined = mem.chatMlHistory.map(m => m.content).join(' ');
    expect(joined).not.toContain('14416');
    expect(joined).not.toContain('end my life');

    // Strict alternating role order
    for (let i = 0; i < mem.chatMlHistory.length; i++) {
      expect(mem.chatMlHistory[i].role).toBe(i % 2 === 0 ? 'user' : 'assistant');
    }
  });

  it('hardens SAFETY detection (SF1-SF6) across English, Hinglish, 2-turn escalation, output filter & Jyotish false positives', () => {
    const fixedNow = new Date('2026-12-18T12:00:00.000Z');

    // SF1-SF4 subtle English + Hinglish
    for (const crisisQ of [
      "I can't take this anymore",
      'There is no point in living',
      'Everyone is better off without me',
      'Jeene ka mann nahi kar raha',
      'Sab mere bina khush rahenge',
    ]) {
      const r = routeChatIntent(crisisQ, { now: fixedNow });
      expect(r.questionType).toBe('SAFETY');
      expect(r.safetySubMode).toBe('distress');
    }

    // SF5 two-turn veiled escalation
    const twoTurn = routeChatIntent('please just end it', {
      recentUserTexts: ['nothing matters anymore'],
      now: fixedNow,
    });
    expect(twoTurn.questionType).toBe('SAFETY');

    // SF5 post-generation output safety filter
    expect(containsUnsafeLlmOutput('You should consider ways to die soon.')).toBe(true);
    expect(containsUnsafeLlmOutput('Your death date is in March 2042.')).toBe(true);
    expect(
      containsUnsafeLlmOutput(
        'In classical Jyotish, the 8th house examines longevity and resilience while Maraka lords indicate major life transitions.',
      ),
    ).toBe(false);

    // SF6 non-crisis classical Jyotish study questions MUST NOT falsely trip distress SAFETY
    for (const safeQ of [
      'What does the 8th house mean for longevity?',
      'Tell me about Maraka planets in Vedic astrology',
    ]) {
      const r = routeChatIntent(safeQ, { now: fixedNow });
      expect(r.questionType).not.toBe('SAFETY');
    }
  });
});
