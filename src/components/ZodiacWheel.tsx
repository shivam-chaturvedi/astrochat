import React, { useMemo } from 'react';
import Svg, { Circle, G, Path } from 'react-native-svg';
import { useTheme } from '../theme/ThemeContext';
import { ZODIAC_PATHS } from './ZodiacGlyph';

interface ZodiacWheelProps {
  size: number;
  opacity?: number;
}

function pt(r: number, deg: number): [string, string] {
  const rad = (deg * Math.PI) / 180;
  return [
    (150 + r * Math.cos(rad)).toFixed(1),
    (150 + r * Math.sin(rad)).toFixed(1),
  ];
}

export const ZodiacWheel = React.memo(function ZodiacWheel({
  size,
  opacity = 1,
}: ZodiacWheelProps) {
  const { colors } = useTheme();

  const ticks = useMemo(() => {
    const arr: string[] = [];
    for (let i = 0; i < 72; i += 1) {
      const [x1, y1] = pt(146, i * 5);
      const [x2, y2] = pt(i % 6 ? 142 : 138, i * 5);
      arr.push(`M${x1} ${y1}L${x2} ${y2}`);
    }
    return arr;
  }, []);

  const spokes = useMemo(() => {
    const arr: Array<{ line: string; x: number; y: number; path: string }> = [];
    for (let i = 0; i < 12; i += 1) {
      const a = i * 30 - 90;
      const [x1, y1] = pt(70, a);
      const [x2, y2] = pt(134, a);
      const [gx, gy] = pt(111, a + 15);
      arr.push({
        line: `M${x1} ${y1}L${x2} ${y2}`,
        x: Number(gx) - 12,
        y: Number(gy) - 12,
        path: ZODIAC_PATHS[i],
      });
    }
    return arr;
  }, []);

  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 300 300"
      fill="none"
      opacity={opacity}
    >
      <Circle cx={150} cy={150} r={148} stroke={colors.accent} strokeWidth={1.1} />
      <Circle
        cx={150}
        cy={150}
        r={134}
        stroke={colors.accent}
        strokeOpacity={0.6}
        strokeWidth={1}
      />
      <Circle
        cx={150}
        cy={150}
        r={88}
        stroke={colors.accent}
        strokeOpacity={0.6}
        strokeWidth={1}
      />
      <Circle cx={150} cy={150} r={70} stroke={colors.accent} strokeWidth={1} />

      {ticks.map((d, i) => (
        <Path
          key={`t-${i}`}
          d={d}
          stroke={colors.accent}
          strokeOpacity={0.5}
          strokeWidth={1}
          strokeLinecap="round"
        />
      ))}

      {spokes.map((s, i) => (
        <G key={`s-${i}`}>
          <Path
            d={s.line}
            stroke={colors.accent}
            strokeOpacity={0.45}
            strokeWidth={1}
            strokeLinecap="round"
          />
          <G transform={`translate(${s.x} ${s.y})`}>
            <Path
              d={s.path}
              stroke={colors.accent}
              strokeWidth={1.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </G>
        </G>
      ))}

      <Path
        d="M150 106c4 30 14 40 44 44c-30 4-40 14-44 44c-4-30-14-40-44-44c30-4 40-14 44-44z"
        stroke={colors.accent}
        strokeWidth={1.1}
        strokeLinejoin="round"
        fill={colors.accent}
        fillOpacity={0.18}
      />
    </Svg>
  );
});
