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

type HouseLayoutType = 'diamond' | 'horizTri' | 'vertTri';

interface HouseSpec {
  polygon: string;
  center: [number, number];
  numberPos: [number, number];
  layout: HouseLayoutType;
}

// Spacious 360x360 North Indian geometry with non-overlapping sign corners & planet zones
const NORTH_HOUSES: HouseSpec[] = [
  // H1 (Top diamond)
  { polygon: '180,1 270,90 180,180 90,90', center: [180, 74], numberPos: [180, 156], layout: 'diamond' },
  // H2 (Top-left triangle)
  { polygon: '1,1 180,1 90,90', center: [90, 26], numberPos: [90, 74], layout: 'horizTri' },
  // H3 (Upper-left vertical triangle)
  { polygon: '1,1 90,90 1,180', center: [32, 88], numberPos: [68, 93], layout: 'vertTri' },
  // H4 (Left diamond)
  { polygon: '1,180 90,90 180,180 90,270', center: [82, 174], numberPos: [148, 184], layout: 'diamond' },
  // H5 (Lower-left vertical triangle)
  { polygon: '1,180 90,270 1,359', center: [32, 268], numberPos: [68, 274], layout: 'vertTri' },
  // H6 (Bottom-left triangle)
  { polygon: '1,359 90,270 180,359', center: [90, 330], numberPos: [90, 294], layout: 'horizTri' },
  // H7 (Bottom diamond)
  { polygon: '90,270 180,180 270,270 180,359', center: [180, 274], numberPos: [180, 212], layout: 'diamond' },
  // H8 (Bottom-right triangle)
  { polygon: '180,359 270,270 359,359', center: [270, 330], numberPos: [270, 294], layout: 'horizTri' },
  // H9 (Lower-right vertical triangle)
  { polygon: '270,270 359,180 359,359', center: [326, 268], numberPos: [288, 274], layout: 'vertTri' },
  // H10 (Right diamond)
  { polygon: '180,180 270,90 359,180 270,270', center: [278, 174], numberPos: [212, 184], layout: 'diamond' },
  // H11 (Upper-right vertical triangle)
  { polygon: '359,1 359,180 270,90', center: [326, 88], numberPos: [288, 93], layout: 'vertTri' },
  // H12 (Top-right triangle)
  { polygon: '180,1 359,1 270,90', center: [270, 26], numberPos: [270, 74], layout: 'horizTri' },
];

const NORTH_POLYGON_PTS: Array<Array<[number, number]>> = NORTH_HOUSES.map(h =>
  h.polygon.split(' ').map(pair => {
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

function renderHousePlanets(
  layout: HouseLayoutType,
  x: number,
  y: number,
  items: Array<{ label: string; isAsc?: boolean }>,
  textColor: string,
  accentColor: string,
) {
  if (items.length === 0) return null;

  // Vertical side triangles (H3, H5, H9, H11) keep a single clean vertical column inside the wide outer band
  if (layout === 'vertTri') {
    const stepY = items.length >= 4 ? 11.5 : 13.5;
    const fontSize = items.length >= 4 ? 9 : 10;
    const startY = y - ((items.length - 1) * stepY) / 2;
    return items.map((item, idx) => (
      <SvgText
        key={`${item.label}-${idx}`}
        x={x}
        y={startY + idx * stepY}
        fill={item.isAsc ? accentColor : textColor}
        fontSize={fontSize}
        fontWeight={item.isAsc ? '700' : '600'}
        textAnchor="middle"
      >
        {item.label}
      </SvgText>
    ));
  }

  // Horizontal corner triangles (H2, H6, H8, H12) spread cleanly along the wide edge first
  if (layout === 'horizTri') {
    const useTwoCols = items.length >= 2;
    const cols = useTwoCols ? 2 : 1;
    const rows = Math.ceil(items.length / cols);
    const colOffset = items.length >= 4 ? 26 : 30;
    const rowStep = items.length >= 5 ? 11.5 : 13;
    const fontSize = items.length >= 4 ? 9 : 10;
    const startY = y - ((rows - 1) * rowStep) / 2;
    return items.map((item, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const posX = useTwoCols ? x + (col === 0 ? -colOffset : colOffset) : x;
      const posY = startY + row * rowStep;
      return (
        <SvgText
          key={`${item.label}-${idx}`}
          x={posX}
          y={posY}
          fill={item.isAsc ? accentColor : textColor}
          fontSize={fontSize}
          fontWeight={item.isAsc ? '700' : '600'}
          textAnchor="middle"
        >
          {item.label}
        </SvgText>
      );
    });
  }

  // Central/side diamonds (H1, H4, H7, H10) expand cleanly around centroid with generous 2-col separation
  const useTwoCols = items.length > 2;
  const cols = useTwoCols ? 2 : 1;
  const rows = Math.ceil(items.length / cols);
  const colOffset = 28;
  const rowStep = items.length >= 5 ? 12.5 : 14;
  const fontSize = items.length >= 5 ? 9.5 : 10.5;
  const startY = y - ((rows - 1) * rowStep) / 2;

  return items.map((item, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const posX = useTwoCols ? x + (col === 0 ? -colOffset : colOffset) : x;
    const posY = startY + row * rowStep;
    return (
      <SvgText
        key={`${item.label}-${idx}`}
        x={posX}
        y={posY}
        fill={item.isAsc ? accentColor : textColor}
        fontSize={fontSize}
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
  const chartWidth = Math.min(width - 48, 410);
  const chartHeight = Math.round(chartWidth * 1.04);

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
    const svgX = (locationX / chartWidth) * 360;
    const svgY = (locationY / chartHeight) * 360;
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
          width={chartWidth}
          height={chartHeight}
          viewBox="0 0 360 360"
          preserveAspectRatio="none"
          pointerEvents="none"
        >
          {NORTH_HOUSES.map((spec, h) => {
            const signIdx = (activeAsc + h) % 12;
            const isSel =
              selectedIndex === signIdx || (isRotated && h === 0);
            return (
              <Polygon
                key={`np-${h}`}
                points={spec.polygon}
                fill={isSel ? colors.accentSoft : 'transparent'}
              />
            );
          })}

          <Rect
            x={1}
            y={1}
            width={358}
            height={358}
            stroke={colors.accent}
            strokeWidth={1}
            strokeOpacity={0.55}
            fill="none"
          />
          <Line
            x1={1}
            y1={1}
            x2={359}
            y2={359}
            stroke={colors.accent}
            strokeWidth={1}
            strokeOpacity={0.55}
          />
          <Line
            x1={359}
            y1={1}
            x2={1}
            y2={359}
            stroke={colors.accent}
            strokeWidth={1}
            strokeOpacity={0.55}
          />
          <Line
            x1={180}
            y1={1}
            x2={1}
            y2={180}
            stroke={colors.accent}
            strokeWidth={1}
            strokeOpacity={0.55}
          />
          <Line
            x1={1}
            y1={180}
            x2={180}
            y2={359}
            stroke={colors.accent}
            strokeWidth={1}
            strokeOpacity={0.55}
          />
          <Line
            x1={180}
            y1={359}
            x2={359}
            y2={180}
            stroke={colors.accent}
            strokeWidth={1}
            strokeOpacity={0.55}
          />
          <Line
            x1={359}
            y1={180}
            x2={180}
            y2={1}
            stroke={colors.accent}
            strokeWidth={1}
            strokeOpacity={0.55}
          />

          {NORTH_HOUSES.map((spec, h) => {
            const signIdx = (activeAsc + h) % 12;
            const list = bySign[signIdx];
            return (
              <G key={`nh-${h}`} pointerEvents="none">
                <SvgText
                  x={spec.numberPos[0]}
                  y={spec.numberPos[1]}
                  fill={colors.muted}
                  fontSize={10}
                  fontWeight="700"
                  textAnchor="middle"
                >
                  {String(signIdx + 1)}
                </SvgText>
                {renderHousePlanets(
                  spec.layout,
                  spec.center[0],
                  spec.center[1],
                  list,
                  colors.text,
                  colors.accent,
                )}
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
