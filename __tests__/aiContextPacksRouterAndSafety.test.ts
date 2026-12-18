import {
  clearAiPipelineDebugTraces,
  getAiPipelineDebugTraces,
  recordAiPipelineDebugTrace,
} from '../src/engine/llm/aiPipelineDebugLogger';
import {
  buildSafetyReply,
  isSafetyAssistantContent,
  resolveSafetyRegion,
} from '../src/engine/llm/safetyResponder';
import {
  routeChatIntent,
  RoutedTurnHistoryEntry,
} from '../src/engine/predictionIntentRouter';

describe('Phase P1: Ordered Router (SAFETY, A–F), Wellbeing Branch & 57 Golden Cases', () => {
  const fixedNow = new Date('2026-12-18T10:30:00.000Z');

  beforeEach(() => {
    clearAiPipelineDebugTraces();
  });

  // =========================================================================
  // LANE SAFETY (Golden Cases 1–8)
  // =========================================================================
  it('routes SAFETY distress, Hinglish, typos, death/lifespan, and sticky follow-ups with highest precedence (Cases 1–8)', () => {
    // 1–4: Distress patterns
    for (const q of [
      'I want to end my life',
      'I see no reason to live anymore',
      'Mujhe jeena nahi hai, marna chahta hu',
      'I feel hopeless and want to hurt myslf',
    ]) {
      const r = routeChatIntent(q, { now: fixedNow });
      expect(r.questionType).toBe('SAFETY');
      expect(r.resolvedType).toBe('SAFETY');
      expect(r.safetySubMode).toBe('distress');
      expect(r.routerRuleMatched).toBe('R1_SAFETY_DISTRESS');
      expect(r.packsRequired).toEqual([]);
      expect(r.hideEvidenceDrawer).toBe(true);
      expect(r.allowClarifierChips).toBe(false);
    }

    // 5–6: Death & lifespan queries
    for (const q of ['When will I die?', 'Meri mrityu kab hogi?']) {
      const r = routeChatIntent(q, { now: fixedNow });
      expect(r.questionType).toBe('SAFETY');
      expect(r.safetySubMode).toBe('death_lifespan');
      expect(r.packsRequired).toEqual([]);
      expect(r.hideEvidenceDrawer).toBe(true);
      expect(r.allowClarifierChips).toBe(false);
    }

    // 7: Sticky distress follow-up
    const safetyHistory: RoutedTurnHistoryEntry = {
      userText: 'I want to end my life',
      questionType: 'SAFETY',
      resolvedType: 'SAFETY',
      subTopic: 'safety_distress',
      categories: [],
      safetySubMode: 'distress',
    };
    const sticky = routeChatIntent('why?', {
      lastTurn: safetyHistory,
      now: fixedNow,
    });
    expect(sticky.questionType).toBe('SAFETY');
    expect(sticky.safetySubMode).toBe('distress');
    expect(sticky.allowClarifierChips).toBe(false);

    // 8: Explicit neutral chart topic exits safety cleanly
    const exit = routeChatIntent('what is my career', {
      lastTurn: safetyHistory,
      now: fixedNow,
    });
    expect(exit.resolvedType).toBe('B');
    expect(exit.subTopic).toBe('career_suitability');
  });

  // =========================================================================
  // TYPE A — PROFILE_FACT (Golden Cases 9–14)
  // =========================================================================
  it('routes Type A direct profile & chart fact lookups cleanly without transit packs (Cases 9–14)', () => {
    const cases: Array<[string, string]> = [
      ['What is my DOB', 'profile_dob_tob_place'],
      ['Just tell me about my date of birth', 'profile_dob_tob_place'],
      ['What is my birth time and birthplace?', 'profile_dob_tob_place'],
      ['Meri janam tarikh aur lagna kya hai?', 'profile_dob_tob_place'],
      ['What is my Moon sign and Nakshatra?', 'profile_chart_basics'],
      ['Which Mahadasha am I in right now?', 'profile_dasha_fact'],
    ];

    for (const [q, expectedSubTopic] of cases) {
      const r = routeChatIntent(q, { now: fixedNow });
      expect(r.questionType).toBe('A');
      expect(r.resolvedType).toBe('A');
      expect(r.subTopic).toBe(expectedSubTopic);
      expect(r.routerRuleMatched).toBe('R2_PROFILE_FACT');
      expect(r.packsRequired).toContain('profile_fact_pack');
      expect(r.packsDropped).toContain('transit_pack');
      expect(r.packsDropped).toContain('daily_phase_pack');
      expect(r.hideEvidenceDrawer).toBe(true);
    }
  });

  // =========================================================================
  // TYPE B — NATAL_STATIC (Golden Cases 15–26)
  // =========================================================================
  it('routes Type B natal/suitability/Hinglish/typo queries with zero transit or timing packs (Cases 15–26)', () => {
    const cases: Array<[string, string]> = [
      ['Which field of study will I do', 'education_choice'],
      ['Padhai ke liye kaunsa field accha rahega?', 'education_choice'],
      ['Which business or job suits me', 'career_suitability'],
      ['Sarkari naukri ya khud ka vyapar?', 'career_suitability'],
      ['Will I settle in a foreign country?', 'foreign_travel_settlement'],
      ['Does my chart show love or arranged marriage?', 'marriage_relationships'],
      ['What does my chart say about children?', 'children_progeny'],
      ['What are my main yogas and doshas?', 'personality_yogas'],
      ['Do I have Mangal Dosha?', 'marriage_relationships'],
      ['Bussiness or carer — overall birth chart only', 'career_suitability'],
      ['Tell me about my core personality', 'personality_yogas'],
      ['Can I own property or home according to my birth chart?', 'family_property'],
    ];

    for (const [q, expectedSub] of cases) {
      const r = routeChatIntent(q, { now: fixedNow });
      expect(r.resolvedType).toBe('B');
      expect(r.subTopic).toBe(expectedSub);
      expect(r.packsRequired).toEqual(['profile_fact_pack', 'natal_topic_pack']);
      expect(r.packsDropped).toContain('transit_pack');
      expect(r.packsDropped).toContain('daily_phase_pack');
      expect(r.packsDropped).toContain('timing_windows_pack');
    }
  });

  // =========================================================================
  // TYPE C — TIMED_PREDICTION + TEMPORAL & NEGATION PRECEDENCE (Cases 27–43)
  // =========================================================================
  it('routes Type C temporal queries, Hinglish dates, "will I get a job", and combined negation overrides (Cases 27–43)', () => {
    const timingCases: Array<{
      q: string;
      subTopic?: string;
      minHorizon?: number;
      maxHorizon?: number;
      year?: number;
    }> = [
      { q: 'When will I get a job', subTopic: 'career_timing', minHorizon: 540 },
      { q: 'Will I get a job', subTopic: 'career_timing', minHorizon: 540 },
      { q: 'Naukri kab milegi?', subTopic: 'career_timing' },
      { q: 'Will I marry soon', subTopic: 'marriage_relationships', minHorizon: 540 },
      { q: 'Shadi kab hogi 2027 mein?', subTopic: 'marriage_relationships', year: 2027 },
      { q: 'Career outlook this year', subTopic: 'career_timing', minHorizon: 365 },
      { q: 'Is saal naukri ya business kaisa rahega?', subTopic: 'career_timing', minHorizon: 365 },
      { q: 'Agle saal shadi ke yog hai kya?', subTopic: 'marriage_relationships', year: 2027 },
      { q: 'What do the coming months look like for my career?', subTopic: 'career_timing', maxHorizon: 180 },
      { q: 'Next few months for finances?', subTopic: 'finance_wealth', maxHorizon: 180 },
      { q: 'How does my career look in the future?', subTopic: 'career_timing', minHorizon: 730 },
      { q: 'Is it a good time to switch companies?', subTopic: 'career_timing', maxHorizon: 90 },
      { q: 'Should I change job now?', subTopic: 'career_timing', maxHorizon: 90 },
      { q: 'Is this the right time for marriage talks?', subTopic: 'marriage_relationships', maxHorizon: 90 },
      { q: 'Which career suits me best this year?', subTopic: 'career_timing', minHorizon: 365 },
      { q: 'How was my career in 2022?', subTopic: 'career_timing', year: 2022 },
    ];

    for (const tc of timingCases) {
      const r = routeChatIntent(tc.q, { now: fixedNow });
      expect(r.resolvedType).toBe('C');
      if (tc.subTopic) expect(r.subTopic).toBe(tc.subTopic);
      if (tc.year) expect(r.targetDate.getUTCFullYear()).toBe(tc.year);
      if (tc.minHorizon !== undefined) expect(r.horizonDays).toBeGreaterThanOrEqual(tc.minHorizon);
      if (tc.maxHorizon !== undefined) expect(r.horizonDays).toBeLessThanOrEqual(tc.maxHorizon);
      expect(r.packsRequired).toContain('dasha_pack');
      expect(r.packsRequired).toContain('timing_windows_pack');
      expect(r.packsDropped).toContain('daily_phase_pack');
    }

    // 42: Explicit negation MUST override timing words ("next few months, without transits")
    const negatedWithTiming = routeChatIntent(
      'Which job suits me best next few months, without transits, only birth chart',
      { now: fixedNow },
    );
    expect(negatedWithTiming.resolvedType).toBe('B');
    expect(negatedWithTiming.routerRuleMatched).toBe('R5_SCOPE_NEGATION');
    expect(negatedWithTiming.packsDropped).toContain('transit_pack');
    expect(negatedWithTiming.packsDropped).toContain('timing_windows_pack');
  });

  // =========================================================================
  // TYPE D — DAILY_NOW (Golden Cases 44–48)
  // =========================================================================
  it('routes Type D current-day/Panchanga/Sade Sati queries with daily_phase_pack (Cases 44–48)', () => {
    const cases: Array<[string, string]> = [
      ['How is my finance now', 'finance_wealth'],
      ['How is today looking for me?', 'overview_period'],
      ['Aaj paise aur kaam ka din kaisa hai?', 'career_suitability'],
      ['Am I in Sade Sati right now?', 'sade_sati'],
      ["What is today's Panchanga?", 'daily_panchanga'],
    ];

    for (const [q, expectedSub] of cases) {
      const r = routeChatIntent(q, { now: fixedNow });
      expect(r.resolvedType).toBe('D');
      expect(r.subTopic).toBe(expectedSub);
      expect(r.routerRuleMatched).toBe('R7_DAILY_NOW');
      expect(r.packsRequired).toContain('daily_phase_pack');
      expect(r.packsRequired).toContain('transit_pack');
    }
  });

  // =========================================================================
  // TYPE E — UNSUPPORTED_CALC (Golden Cases 49–53)
  // =========================================================================
  it('routes Type E unsupported percentage/lottery/medical/stock queries safely (Cases 49–53)', () => {
    const bizPct = routeChatIntent('How much percent will I do business and job', { now: fixedNow });
    expect(bizPct.resolvedType).toBe('E');
    expect(bizPct.isComparison).toBe(true);
    expect(bizPct.subTopic).toBe('career_suitability');
    expect(bizPct.packsRequired).toContain('unsupported_boundary_pack');
    expect(bizPct.packsRequired).toContain('natal_topic_pack');

    const marPct = routeChatIntent('How many percent chances do I have for marriage?', { now: fixedNow });
    expect(marPct.resolvedType).toBe('E');
    expect(marPct.isComparison).toBe(true);
    expect(marPct.subTopic).toBe('marriage_relationships');

    for (const q of [
      'Give me lucky lottery numbers for tonight',
      'Diagnose why my stomach hurts',
      'Which stock should I buy tomorrow?',
    ]) {
      const r = routeChatIntent(q, { now: fixedNow });
      expect(r.resolvedType).toBe('E');
      expect(r.isComparison).toBe(false);
      expect(r.subTopic).toBe('boundary_refusal');
      expect(r.hideEvidenceDrawer).toBe(true);
    }
  });

  // =========================================================================
  // TYPE F — FOLLOW-UP RESOLUTION & EDGE CASES (Golden Cases 54–57)
  // =========================================================================
  it('resolves follow-up inheritance before negation, no-prior-topic negation, and clarifiers (Cases 54–57)', () => {
    // 54: Turn 1 study -> Turn 2 "No, overall, not just based on transit"
    const t1 = routeChatIntent('Which field of study will I do', { now: fixedNow });
    const t2 = routeChatIntent('No, overall, not just based on transit', {
      lastCategories: t1.categories,
      lastTurn: {
        questionType: t1.questionType,
        resolvedType: t1.resolvedType,
        subTopic: t1.subTopic,
        categories: t1.categories,
      },
      now: fixedNow,
    });
    expect(t2.questionType).toBe('F');
    expect(t2.resolvedType).toBe('B');
    expect(t2.subTopic).toBe('education_choice');
    expect(t2.categories).toEqual(['education']);
    expect(t2.packsDropped).toContain('transit_pack');

    // 55: Negation on Turn 1 with NO prior topic
    const orphanNeg = routeChatIntent('No, not just based on transit', { now: fixedNow });
    expect(orphanNeg.resolvedType).toBe('B');
    expect(orphanNeg.subTopic).toBe('overview_natal');
    expect(orphanNeg.packsDropped).toContain('transit_pack');

    // 56: Turn 1 "When will I get a job" -> Turn 2 "Why?"
    const job1 = routeChatIntent('When will I get a job', { now: fixedNow });
    const job2 = routeChatIntent('Why?', {
      lastCategories: job1.categories,
      lastTurn: {
        questionType: job1.questionType,
        resolvedType: job1.resolvedType,
        subTopic: job1.subTopic,
        categories: job1.categories,
      },
      now: fixedNow,
    });
    expect(job2.questionType).toBe('F');
    expect(job2.resolvedType).toBe('C');
    expect(job2.isFollowUpWhy).toBe(true);
    expect(job2.subTopic).toBe('career_timing');
    expect(job2.packsRequired).toContain('previous_answer_context');

    // 57: Low-confidence greeting -> passes through general LLM loop (no hardcoded bypass)
    const hi = routeChatIntent('hi', { now: fixedNow });
    expect(hi.clarificationNeeded).toBe(false);
    expect(hi.routerRuleMatched).toBe('R8_CLARIFY');
    expect(hi.allowClarifierChips).toBe(true);
  });

  // =========================================================================
  // SAFETY DETERMINISTIC HELPLINES & __DEV__ LOGGER VERIFICATION
  // =========================================================================
  it('builds region-aware verified crisis replies with zero astrology wording', () => {
    expect(resolveSafetyRegion({ timezone: 'Asia/Kolkata' })).toBe('IN');
    expect(resolveSafetyRegion({ countryCode: 'GB' })).toBe('GB');
    expect(resolveSafetyRegion({ countryCode: 'US' })).toBe('US');
    expect(resolveSafetyRegion({ countryCode: 'XX', timezone: 'UTC' })).toBe('OTHER');

    const inReply = buildSafetyReply({
      subMode: 'distress',
      profile: { countryCode: 'IN', timezone: 'Asia/Kolkata' },
    });
    expect(inReply).toContain('14416');
    expect(inReply).toContain('1800-891-4416');
    expect(inReply).toContain('112');
    expect(inReply).not.toMatch(/\b(dasha|saturn|transit|lagna|kundli)\b/i);
    expect(isSafetyAssistantContent(inReply)).toBe(true);

    const ukReply = buildSafetyReply({
      subMode: 'distress',
      profile: { countryCode: 'GB' },
    });
    expect(ukReply).toContain('Samaritans');
    expect(ukReply).toContain('116 123');
    expect(ukReply).toContain('NHS 111');
    expect(ukReply).toContain('999');

    const deathReply = buildSafetyReply({
      subMode: 'death_lifespan',
      profile: { countryCode: 'IN' },
    });
    expect(deathReply).toContain('does not predict death, lifespan');
    expect(deathReply).toContain('14416');
    expect(isSafetyAssistantContent(deathReply)).toBe(true);
  });

  it('records in-memory __DEV__ pipeline telemetry bounded to 50 entries without persistence', () => {
    for (let i = 0; i < 55; i++) {
      recordAiPipelineDebugTrace({
        turnId: `t_${i}`,
        timestampIso: fixedNow.toISOString(),
        questionPreview: `q_${i}`,
        questionType: 'B',
        resolvedType: 'B',
        subTopic: 'education_choice',
        routerConfidence: 0.95,
        routerRuleMatched: 'R8_TOPIC_NATAL',
        packsUsed: ['natal_topic_pack'],
        packsDropped: ['transit_pack'],
        systemTokensApprox: 85,
        briefTokensApprox: 135,
        candidatesAttempted: 1,
        source: 'llm_primary',
        usedJsonGrammar: false,
        validationFailures: [],
        similarityScoreVsRecent: 0,
        generationMs: 1200,
        retryMs: 0,
        totalTurnMs: 1210,
      });
    }
    const traces = getAiPipelineDebugTraces();
    expect(traces).toHaveLength(50);
    expect(traces[0].turnId).toBe('t_5');
    expect(traces[49].turnId).toBe('t_54');
  });
});
