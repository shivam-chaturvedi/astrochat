import React, { useMemo } from 'react';
import {
  GestureResponderEvent,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, { G, Line, Polygon, Rect, Text as SvgText } from 'react-native-svg';
import { useTheme } from '../theme/ThemeContext';
import { ComputedDivisionalChart } from '../types/astro';

interface KundliChartProps {
  chart?: ComputedDivisionalChart | null;
  referenceSignIndex?: number | null;
  selectedIndex?: number | null;
  showDegrees?: boolean;
  onSelectCell?: (signIndex: number, houseNumber: number) => void;
}

const NORTH_CENTERS: Array<[number, number]> = [
  [150, 70],
  [75, 32],
  [32, 72],
  [75, 145],
  [32, 222],
  [75, 262],
  [150, 218],
  [225, 262],
  [268, 222],
  [225, 145],
  [268, 72],
  [225, 32],
];

const NORTH_NUMBERS: Array<[number, number]> = [
  [150, 130],
  [75, 62],
  [60, 79],
  [130, 154],
  [60, 229],
  [75, 246],
  [150, 176],
  [225, 246],
  [240, 229],
  [170, 154],
  [240, 79],
  [225, 62],
];

const NORTH_POLYGONS = [
  '150,1 225,75 150,150 75,75',
  '1,1 150,1 75,75',
  '1,1 75,75 1,150',
  '1,150 75,75 150,150 75,225',
  '1,150 75,225 1,299',
  '1,299 75,225 150,299',
  '75,225 150,150 225,225 150,299',
  '150,299 225,225 299,299',
  '225,225 299,150 299,299',
  '150,150 225,75 299,150 225,225',
  '299,1 299,150 225,75',
  '150,1 299,1 225,75',
];

const NORTH_POLYGON_PTS: Array<Array<[number, number]>> = NORTH_POLYGONS.map(poly =>
  poly.split(' ').map(pair => {
    const [x, y] = pair.split(',').map(Number);
    return [x, y];
  }),
);

function pointInPolygon(px: number, py: number, poly: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function renderPlanetStack(
  x: number,
  y: number,
  items: Array<{ label: string; isAsc?: boolean }>,
  textColor: string,
  accentColor: string,
) {
  return items.map((item, idx) => {
    const posX = items.length > 2 ? x + (idx % 2 ? 15 : -15) : x;
    const posY =
      items.length > 2 ? y + Math.floor(idx / 2) * 13 : y + idx * 13;
    return (
      <SvgText
        key={`${item.label}-${idx}`}
        x={posX}
        y={posY}
        fill={item.isAsc ? accentColor : textColor}
        fontSize={items.length > 4 ? 9.5 : 10.5}
        fontWeight={item.isAsc ? '700' : '600'}
        textAnchor="middle"
      >
        {item.label}
      </SvgText>
    );
  });
}

export const KundliChart = React.memo(function KundliChart({
  chart = null,
  referenceSignIndex = null,
  selectedIndex = null,
  showDegrees = false,
  onSelectCell,
}: KundliChartProps) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const chartSize = Math.min(width - 62, 340);

  const natalAsc = chart?.ascSignIndex ?? 0;
  const activeAsc =
    typeof referenceSignIndex === 'number' && referenceSignIndex >= 0
      ? referenceSignIndex % 12
      : natalAsc;
  const isRotated = activeAsc !== natalAsc;

  const bySign = useMemo(() => {
    const buckets: Array<Array<{ label: string; isAsc?: boolean }>> = Array.from(
      { length: 12 },
      () => [],
    );
    buckets[natalAsc].push({ label: 'Asc', isAsc: true });
    if (!chart) return buckets;
    for (const p of chart.planets) {
      const marker = p.isRetrograde ? '*' : p.isCombust ? '^' : '';
      const degTxt = showDegrees ? ` ${p.degree}°` : '';
      buckets[p.signIndex].push({
        label: `${p.abbr}${marker}${degTxt}`,
      });
    }
    return buckets;
  }, [chart, natalAsc, showDegrees]);

  const handleChartPress = (e: GestureResponderEvent) => {
    if (!onSelectCell) return;
    const { locationX, locationY } = e.nativeEvent;
    const svgX = (locationX / chartSize) * 300;
    const svgY = (locationY / chartSize) * 300;
    for (let h = 0; h < NORTH_POLYGON_PTS.length; h++) {
      if (pointInPolygon(svgX, svgY, NORTH_POLYGON_PTS[h])) {
        const signIdx = (activeAsc + h) % 12;
        onSelectCell(signIdx, h + 1);
        return;
      }
    }
  };

  return (
    <View style={styles.container}>
      <Pressable onPress={onSelectCell ? handleChartPress : undefined}>
        <Svg
          width={chartSize}
          height={chartSize}
          viewBox="0 0 300 300"
          pointerEvents="none"
        >
          {NORTH_POLYGONS.map((pts, h) => {
            const signIdx = (activeAsc + h) % 12;
            const isSel =
              selectedIndex === signIdx || (isRotated && h === 0);
            return (
              <Polygon
                key={`np-${h}`}
                points={pts}
                fill={isSel ? colors.accentSoft : 'transparent'}
              />
            );
          })}

        <Rect
          x={1}
          y={1}
          width={298}
          height={298}
          stroke={colors.accent}
          strokeWidth={1}
          strokeOpacity={0.55}
          fill="none"
        />
        <Line
          x1={1}
          y1={1}
          x2={299}
          y2={299}
          stroke={colors.accent}
          strokeWidth={1}
          strokeOpacity={0.55}
        />
        <Line
          x1={299}
          y1={1}
          x2={1}
          y2={299}
          stroke={colors.accent}
          strokeWidth={1}
          strokeOpacity={0.55}
        />
        <Line
          x1={150}
          y1={1}
          x2={1}
          y2={150}
          stroke={colors.accent}
          strokeWidth={1}
          strokeOpacity={0.55}
        />
        <Line
          x1={1}
          y1={150}
          x2={150}
          y2={299}
          stroke={colors.accent}
          strokeWidth={1}
          strokeOpacity={0.55}
        />
        <Line
          x1={150}
          y1={299}
          x2={299}
          y2={150}
          stroke={colors.accent}
          strokeWidth={1}
          strokeOpacity={0.55}
        />
        <Line
          x1={299}
          y1={150}
          x2={150}
          y2={1}
          stroke={colors.accent}
          strokeWidth={1}
          strokeOpacity={0.55}
        />

        {NORTH_CENTERS.map((c, h) => {
          const signIdx = (activeAsc + h) % 12;
          const list = bySign[signIdx];
          return (
            <G key={`nh-${h}`} pointerEvents="none">
              <SvgText
                x={NORTH_NUMBERS[h][0]}
                y={NORTH_NUMBERS[h][1]}
                fill={colors.muted}
                fontSize={9}
                fontWeight="600"
                textAnchor="middle"
              >
                {String(signIdx + 1)}
              </SvgText>
              {renderPlanetStack(c[0], c[1], list, colors.text, colors.accent)}
            </G>
          );
        })}
        </Svg>
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
