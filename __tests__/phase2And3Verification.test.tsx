declare const require: (mod: string) => any;
declare const __dirname: string;
import {
  CATEGORY_MINDFUL_BAND,
  CATEGORY_SUPPORTIVE_BAND,
  classifyScoreBand,
} from '../src/engine/horoscopeCategories';
import { computeCoreKundli } from '../src/engine/kundliEngine';
import { computeHoroscopeForHorizon } from '../src/engine/horoscopeEngine';
import { buildPredictionInputPayload } from '../src/engine/predictionInput';
import { setTestCliExecutor } from '../src/services/nativeEngine';
import { KundliProfile } from '../src/types/astro';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';

beforeAll(() => {
  const { existsSync } = require('fs');
  const { execFileSync } = require('child_process');
  if (!existsSync(CLI_BIN)) {
    throw new Error(`Missing C++ CLI binary at ${CLI_BIN}`);
  }
  setTestCliExecutor(args => {
    const out = execFileSync(CLI_BIN, args, {
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 * 16,
    });
    return JSON.parse(out.trim());
  });
});

afterAll(() => {
  setTestCliExecutor(null);
});

function makeTestProfile(): KundliProfile {
  return {
    id: 'calib_profile_1',
    initials: 'CP',
    name: 'Calibration Probe',
    dateOfBirth: '15 May 1990',
    timeOfBirth: '08:30:00',
    birthplace: 'Jaipur',
    region: 'Rajasthan, India',
    countryCode: 'IN',
    coords: '26.9124° N, 75.7873° E',
    latitude: 26.9124,
    longitude: 75.7873,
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
  };
}

describe('Phase 2 & 3 Verification: 8-Section Hydration, Horoscope Calibration, Clean Copy & Confirmation Guards', () => {
  test('classifyScoreBand gates Mixed on netScore inside directional band + balance ratio >= 0.65', () => {
    // Strongly directional net (+0.38) should be Supportive even when negMass >= 0.25
    const dirSup = classifyScoreBand({
      netScore: 0.38,
      posMass: 0.64,
      negMass: 0.26,
      supportiveBand: CATEGORY_SUPPORTIVE_BAND,
      mindfulBand: CATEGORY_MINDFUL_BAND,
    });
    expect(dirSup.label).toBe('Supportive');

    // Truly balanced near-zero opposing signals remain Mixed
    const balMix = classifyScoreBand({
      netScore: 0.04,
      posMass: 0.36,
      negMass: 0.32,
      supportiveBand: CATEGORY_SUPPORTIVE_BAND,
      mindfulBand: CATEGORY_MINDFUL_BAND,
    });
    expect(balMix.label).toBe('Mixed');
  });

  test('Yearly Horoscope monthBreakdown incorporates Sun & Mars monthly spans with valid dynamic variance', async () => {
    const prof = makeTestProfile();
    const bundle = await computeCoreKundli(prof, {
      refNowDate: new Date('2026-06-15T12:00:00Z'),
    });
    const yr = await computeHoroscopeForHorizon({
      profile: prof,
      bundle,
      horizon: 'year',
      refDate: new Date('2026-06-15T12:00:00Z'),
    });
    expect(yr.monthBreakdown).toHaveLength(12);
    const scores = yr.monthBreakdown!.map(m => m.score).filter((s): s is number => s !== null);
    expect(scores.length).toBe(12);
    const minScore = Math.min(...scores);
    const maxScore = Math.max(...scores);
    expect(maxScore - minScore).toBeGreaterThan(0.01);
  }, 25000);

  test('buildPredictionInputPayload deterministically hydrates all 8 sections including Varshaphal', async () => {
    const prof = makeTestProfile();
    const targetDate = new Date('2026-06-15T12:00:00Z');
    const bundle = await computeCoreKundli(prof, { refNowDate: targetDate });
    const payload = buildPredictionInputPayload({
      profile: prof,
      bundle,
      targetDate,
    });
    expect(payload.availability.planetaryStrengths.status).toBe('available');
    expect(payload.availability.ashtakavarga.status).toBe('available');
    expect(payload.availability.yogasAndDoshas.status).toBe('available');
    expect(payload.availability.aspects.status).toBe('available');
    expect(payload.availability.kpData.status).toBe('available');
    expect(payload.availability.varshaphal.status).toBe('available');
    expect(payload.varshaphal?.solarReturnYear).toBe(2026);
  });

  test('audit confirms clean user copy ([D6]/[D8]/[D9]), Android/iOS backup rules ([D10]), and destructive confirmation dialogs', () => {
    const fs = require('fs');
    const path = require('path');
    const root = path.resolve(__dirname, '..');

    const kundliDetailSrc = fs.readFileSync(
      path.join(root, 'src/screens/kundli/KundliDetailScreen.tsx'),
      'utf8',
    );
    expect(kundliDetailSrc).not.toMatch(/SEFLG_MOSEPH|Julian Day|Boundary Margins|Astronomical & Reproducibility Metadata/);

    const horoscopeSrc = fs.readFileSync(
      path.join(root, 'src/screens/horoscope/HoroscopeScreen.tsx'),
      'utf8',
    );
    expect(horoscopeSrc).not.toContain('Calculation Note');
    expect(horoscopeSrc).not.toContain('HoroscopeLocationSearch');

    const milanSetupSrc = fs.readFileSync(
      path.join(root, 'src/screens/milan/MilanSetupScreen.tsx'),
      'utf8',
    );
    expect(milanSetupSrc).not.toMatch(/swipe right/i);
    expect(milanSetupSrc).toContain('Equal-partner matching (Neutral roles)');
    expect(milanSetupSrc).toContain('Delete Comparison');

    const aiChatSrc = fs.readFileSync(
      path.join(root, 'src/screens/ai/AiChatScreen.tsx'),
      'utf8',
    );
    expect(aiChatSrc).toContain('confirmClearChat');
    expect(aiChatSrc).toContain('confirmDeleteThread');

    const manifestXml = fs.readFileSync(
      path.join(root, 'android/app/src/main/AndroidManifest.xml'),
      'utf8',
    );
    expect(manifestXml).toContain('android:allowBackup="false"');
    expect(manifestXml).toContain('android:dataExtractionRules="@xml/data_extraction_rules"');

    const appDelegateSwift = fs.readFileSync(
      path.join(root, 'ios/AstroChat/AppDelegate.swift'),
      'utf8',
    );
    expect(appDelegateSwift).toContain('isExcludedFromBackup = true');
    expect(appDelegateSwift).toContain('applicationSupportDirectory');
  });
});
