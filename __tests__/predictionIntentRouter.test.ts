import {
  parseTargetDateFromQuery,
  routeChatIntent,
} from '../src/engine/predictionIntentRouter';

describe('Deterministic Prediction Intent Router (Phase P4)', () => {
  const fixedNow = new Date('2026-06-15T10:00:00.000Z');

  it('maps direct, Hinglish & Jyotish terms to exact prediction categories', () => {
    expect(routeChatIntent('How is my career growth looking?', { now: fixedNow }).categories).toContain('career');
    expect(routeChatIntent('Tell me about shadi and manglik check', { now: fixedNow }).categories).toContain('relationships');
    expect(routeChatIntent('Will my savings and wealth improve?', { now: fixedNow }).categories).toContain('finance');
    expect(routeChatIntent('How are my studies and exam preparation?', { now: fixedNow }).categories).toContain('education');
    expect(routeChatIntent('How should I pace my sleep and stress?', { now: fixedNow }).categories).toContain('health');
    expect(routeChatIntent('Any property or ghar buying notes?', { now: fixedNow }).categories).toContain('family_property');
    expect(routeChatIntent('Describe my lagna and moon personality', { now: fixedNow }).categories).toContain('personality');
    expect(routeChatIntent('What mahadasha and sade sati am I in?', { now: fixedNow }).categories).toContain('current_period');
    expect(routeChatIntent('What upcoming transit shifts are ahead?', { now: fixedNow }).categories).toContain('upcoming_periods');
  });

  it('handles multi-topic questions & complete chart overviews', () => {
    const multi = routeChatIntent('Analyze my career and marriage prospects', { now: fixedNow });
    expect(multi.categories).toEqual(expect.arrayContaining(['career', 'relationships']));
    expect(multi.isOverview).toBe(false);

    const overview = routeChatIntent('Give me an overview of my full chart', { now: fixedNow });
    expect(overview.isOverview).toBe(true);
    expect(overview.categories).toHaveLength(9);
  });

  it('parses past, present, and future relative or explicit target dates', () => {
    expect(parseTargetDateFromQuery('next year career outlook', fixedNow).targetDate.getUTCFullYear()).toBe(2027);
    expect(parseTargetDateFromQuery('last year dasha summary', fixedNow).targetDate.getUTCFullYear()).toBe(2025);
    expect(parseTargetDateFromQuery('what happens in 2032?', fixedNow).targetDate.getUTCFullYear()).toBe(2032);
    expect(parseTargetDateFromQuery('on 2028-03-14 what shifts?', fixedNow).targetDate.toISOString().slice(0, 10)).toBe('2028-03-14');
  });

  it('preserves conversation context on short follow-up questions', () => {
    const followWhy = routeChatIntent('why?', {
      lastCategories: ['relationships'],
      now: fixedNow,
    });
    expect(followWhy.isFollowUpWhy).toBe(true);
    expect(followWhy.categories).toEqual(['relationships']);

    const followTime = routeChatIntent('what about next year?', {
      lastCategories: ['career'],
      now: fixedNow,
    });
    expect(followTime.categories).toEqual(['career']);
    expect(followTime.targetDate.getUTCFullYear()).toBe(2027);
  });
});
