import { Platform } from 'react-native';

export type ThemeMode = 'dark' | 'light';
export type ThemePreference = ThemeMode | 'system';

export interface ThemeColors {
  bg: string;
  app: string;
  glow1: string;
  glow2: string;
  glass: string;
  glass2: string;
  line: string;
  text: string;
  muted: string;
  accent: string;
  on: string;
  accentSoft: string;
  good: string;
  goodSoft: string;
  warn: string;
  warnSoft: string;
  bad: string;
  badSoft: string;
  bar: string;
  star: string;
  scrim: string;
  cardHighlight: string;
  switchThumb: string;
  ripple: string;
}

export const DARK_COLORS: ThemeColors = {
  bg: '#050505',
  app: '#0c0c0c',
  glow1: '#2b2517',
  glow2: '#171717',
  glass: 'rgba(255, 255, 255, 0.055)',
  glass2: 'rgba(255, 255, 255, 0.11)',
  line: 'rgba(255, 255, 255, 0.11)',
  text: '#f7f7f7',
  muted: '#a3a3a3',
  accent: '#d9ae52',
  on: '#141005',
  accentSoft: 'rgba(217, 174, 82, 0.13)',
  good: '#55cf98',
  goodSoft: 'rgba(85, 207, 152, 0.14)',
  warn: '#f08c4a',
  warnSoft: 'rgba(240, 140, 74, 0.14)',
  bad: '#f0646c',
  badSoft: 'rgba(240, 100, 108, 0.14)',
  bar: 'rgba(14, 14, 14, 0.94)',
  star: '#ffffff',
  scrim: 'rgba(0, 0, 0, 0.66)',
  cardHighlight: 'rgba(255, 255, 255, 0.06)',
  switchThumb: '#ffffff',
  ripple: 'rgba(255, 255, 255, 0.08)',
};

export const LIGHT_COLORS: ThemeColors = {
  bg: '#ececec',
  app: '#f6f6f6',
  glow1: '#e6e6e6',
  glow2: '#efefef',
  glass: 'rgba(255, 255, 255, 0.82)',
  glass2: '#ffffff',
  line: 'rgba(0, 0, 0, 0.11)',
  text: '#0e0e0e',
  muted: '#606060',
  accent: '#86640f',
  on: '#ffffff',
  accentSoft: 'rgba(134, 100, 15, 0.10)',
  good: '#13805a',
  goodSoft: 'rgba(19, 128, 90, 0.14)',
  warn: '#b34f0e',
  warnSoft: 'rgba(179, 79, 14, 0.14)',
  bad: '#bb2b36',
  badSoft: 'rgba(187, 43, 54, 0.14)',
  bar: 'rgba(255, 255, 255, 0.94)',
  star: '#86640f',
  scrim: 'rgba(0, 0, 0, 0.54)',
  cardHighlight: 'rgba(255, 255, 255, 0.7)',
  switchThumb: '#ffffff',
  ripple: 'rgba(0, 0, 0, 0.06)',
};

export const SPACING = {
  xxs: 3,
  xs: 6,
  sm: 8,
  md: 12,
  base: 14,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const RADII = {
  xs: 3,
  sm: 4,
  md: 5,
  lg: 6,
  xl: 8,
  sheet: 10,
  full: 9999,
} as const;

const baseFontFamily = Platform.select({
  ios: undefined, // SF Pro Text / Display system default
  android: 'sans-serif',
  default: undefined,
});

export const TYPOGRAPHY = {
  heroTitle: {
    fontFamily: baseFontFamily,
    fontSize: 27,
    fontWeight: '700' as const,
    letterSpacing: -0.68,
    lineHeight: 32,
  },
  h1: {
    fontFamily: baseFontFamily,
    fontSize: 25,
    fontWeight: '700' as const,
    letterSpacing: -0.62,
    lineHeight: 31,
  },
  appBarTitle: {
    fontFamily: baseFontFamily,
    fontSize: 22,
    fontWeight: '700' as const,
    letterSpacing: -0.48,
    lineHeight: 27,
  },
  verdict: {
    fontFamily: baseFontFamily,
    fontSize: 22,
    fontWeight: '700' as const,
    letterSpacing: -0.44,
    lineHeight: 28,
  },
  question: {
    fontFamily: baseFontFamily,
    fontSize: 19,
    fontWeight: '700' as const,
    letterSpacing: -0.38,
    lineHeight: 26,
  },
  emptyTitle: {
    fontFamily: baseFontFamily,
    fontSize: 18,
    fontWeight: '600' as const,
    letterSpacing: -0.2,
    lineHeight: 24,
  },
  rowTitle: {
    fontFamily: baseFontFamily,
    fontSize: 15,
    fontWeight: '600' as const,
    letterSpacing: -0.15,
    lineHeight: 20,
  },
  readingBody: {
    fontFamily: baseFontFamily,
    fontSize: 14,
    fontWeight: '400' as const,
    lineHeight: 24,
  },
  button: {
    fontFamily: baseFontFamily,
    fontSize: 14,
    fontWeight: '600' as const,
    lineHeight: 18,
  },
  input: {
    fontFamily: baseFontFamily,
    fontSize: 14,
    fontWeight: '400' as const,
    lineHeight: 20,
  },
  label: {
    fontFamily: baseFontFamily,
    fontSize: 13,
    fontWeight: '600' as const,
    lineHeight: 18,
  },
  val: {
    fontFamily: baseFontFamily,
    fontSize: 13,
    fontWeight: '600' as const,
    lineHeight: 18,
    fontVariant: ['tabular-nums' as const],
  },
  bodySm: {
    fontFamily: baseFontFamily,
    fontSize: 12.5,
    fontWeight: '400' as const,
    lineHeight: 19.5,
  },
  sub: {
    fontFamily: baseFontFamily,
    fontSize: 12,
    fontWeight: '400' as const,
    lineHeight: 16,
  },
  chip: {
    fontFamily: baseFontFamily,
    fontSize: 12,
    fontWeight: '500' as const,
    lineHeight: 16,
  },
  tag: {
    fontFamily: baseFontFamily,
    fontSize: 11,
    fontWeight: '600' as const,
    lineHeight: 14,
  },
  navLabel: {
    fontFamily: baseFontFamily,
    fontSize: 11,
    fontWeight: '500' as const,
    lineHeight: 14,
  },
} as const;
