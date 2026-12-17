import React from 'react';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '../theme/ThemeContext';

export const ZODIAC_PATHS = [
  'M12 21V9M12 9C11 3 4 2 4 7c0 2 1 3 3 3M12 9c1-6 8-7 8-2 0 2-1 3-3 3',
  'M6 15a6 6 0 1 0 12 0a6 6 0 1 0-12 0M5 3c3 0 3 6 7 6s4-6 7-6',
  'M5 4c4 2 10 2 14 0M5 20c4-2 10-2 14 0M9 5.5v13M15 5.5v13',
  'M4 9c3-5 11-5 16-2M20 15c-3 5-11 5-16 2M4.500 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0M13.5 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  'M4 16a3 3 0 1 0 6 0a3 3 0 1 0-6 0M10 16c0-4-3-6-2-9s8-4 8 2c0 4-3 7-2 10s4 2 5 1',
  'M3 6c2-2 4-1 4 2v10M7 8c1-3 5-3 5 0v10M12 8c1-3 5-3 5 0v8c0 3 2 5 4 5M17 14c6-4 4 5-3 7',
  'M3 20h18M3 16h5c-3-2-3-10 4-10s7 8 4 10h5',
  'M3 6c2-2 4-1 4 2v10M7 8c1-3 5-3 5 0v10M12 8c1-3 5-3 5 0v8c0 3 2 4 5 3M19 16l3 3-3 2',
  'M5 19L19 5M10 5h9v9M7 11l6 6',
  'M3 6c3 0 4 3 4 9M7 9c1-5 6-5 6 0v7c0 4-3 5-5 4M13 14c5-5 10 1 5 4-2 1-4 0-5-2',
  'M3 10l4-3 3 3 4-3 3 3 4-3M3 17l4-3 3 3 4-3 3 3 4-3',
  'M6 3c5 5 5 13 0 18M18 3c-5 5-5 13 0 18M4 12h16',
] as const;

interface ZodiacGlyphProps {
  index: number;
  size?: number;
  color?: string;
}

export const ZodiacGlyph = React.memo(function ZodiacGlyph({
  index,
  size = 22,
  color,
}: ZodiacGlyphProps) {
  const { colors } = useTheme();
  const safeIdx = ((index % 12) + 12) % 12;

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d={ZODIAC_PATHS[safeIdx]}
        stroke={color ?? colors.accent}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
});
