import React from 'react';
import { StyleSheet, View } from 'react-native';
import { GlassCard } from '../GlassCard';
import { SkeletonBox } from '../SkeletonBox';
import { RADII, SPACING } from '../../theme/tokens';

export function ProfilesSkeleton() {
  return (
    <View style={styles.wrap}>
      <SkeletonBox height={132} style={styles.hero} />
      {[0, 1, 2].map(i => (
        <GlassCard key={i} padded style={styles.card}>
          <View style={styles.rowBetween}>
            <View style={styles.row}>
              <SkeletonBox height={44} style={styles.avatarSquare} />
              <View style={styles.col}>
                <SkeletonBox height={16} style={styles.line60} />
                <SkeletonBox height={12} style={styles.line45} />
              </View>
            </View>
            <SkeletonBox height={22} style={styles.pill} />
          </View>
          <View style={styles.row}>
            <SkeletonBox height={12} style={styles.line30} />
            <SkeletonBox height={12} style={styles.line30} />
          </View>
        </GlassCard>
      ))}
    </View>
  );
}

export function KundliDetailSkeleton() {
  return (
    <View style={styles.wrap}>
      <SkeletonBox height={40} style={styles.bar} />
      <GlassCard padded style={styles.card}>
        <SkeletonBox height={268} style={styles.chart} />
      </GlassCard>
      <GlassCard padded style={styles.card}>
        <SkeletonBox height={16} style={styles.line45} />
        <SkeletonBox height={14} style={styles.line80} />
        <SkeletonBox height={14} style={styles.line70} />
      </GlassCard>
    </View>
  );
}

export function MilanSkeleton() {
  return (
    <View style={styles.milanWrap}>
      <GlassCard padded style={styles.card}>
        <SkeletonBox height={20} style={styles.line55} />
        <SkeletonBox height={42} style={styles.line30} />
        <SkeletonBox height={16} style={styles.line80} />
      </GlassCard>
      <GlassCard padded style={styles.card}>
        {[0, 1, 2, 3].map(i => (
          <View key={i} style={styles.kootaRow}>
            <SkeletonBox height={14} style={styles.line45} />
            <SkeletonBox height={14} style={styles.pill} />
          </View>
        ))}
      </GlassCard>
    </View>
  );
}

export function HoroscopeSkeleton() {
  return (
    <View style={styles.horoscopeWrap}>
      <GlassCard padded style={styles.card}>
        <View style={styles.rowBetween}>
          <SkeletonBox height={16} style={styles.line45} />
          <SkeletonBox height={20} style={styles.pill} />
        </View>
        <SkeletonBox height={18} style={styles.line80} />
        <SkeletonBox height={14} style={styles.line70} />
        <SkeletonBox height={14} style={styles.line55} />
      </GlassCard>
      {[0, 1, 2, 3].map(i => (
        <GlassCard key={i} padded style={styles.card}>
          <View style={styles.rowBetween}>
            <SkeletonBox height={15} style={styles.line55} />
            <SkeletonBox height={22} style={styles.pill} />
          </View>
          <SkeletonBox height={12} style={styles.line80} />
        </GlassCard>
      ))}
    </View>
  );
}

export function AiChatSkeleton() {
  return (
    <View style={styles.wrap}>
      <View style={styles.userStubRow}>
        <SkeletonBox height={42} style={styles.userBubbleStub} />
      </View>
      <GlassCard padded style={styles.card}>
        <SkeletonBox height={14} style={styles.line45} />
        <SkeletonBox height={14} style={styles.line95} />
        <SkeletonBox height={14} style={styles.line80} />
        <SkeletonBox height={14} style={styles.line60} />
      </GlassCard>
    </View>
  );
}

export function LocationSearchSkeleton() {
  return (
    <View style={styles.locWrap}>
      {[0, 1, 2, 3, 4].map(i => (
        <GlassCard key={i} padded style={styles.card}>
          <SkeletonBox height={15} style={styles.line45} />
          <SkeletonBox height={12} style={styles.line70} />
        </GlassCard>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 8,
    gap: 10,
  },
  milanWrap: {
    gap: 10,
    marginTop: 8,
  },
  horoscopeWrap: {
    gap: 10,
    marginTop: 4,
  },
  locWrap: {
    gap: 8,
    marginTop: 8,
  },
  hero: {
    borderRadius: RADII.lg,
    marginBottom: 4,
  },
  card: {
    marginBottom: 4,
  },
  bar: {
    borderRadius: RADII.full,
    marginBottom: 4,
  },
  chart: {
    borderRadius: RADII.md,
    marginBottom: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 8,
  },
  kootaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  col: {
    flex: 1,
    gap: 6,
  },
  avatarSquare: {
    width: 44,
    borderRadius: RADII.md,
    marginBottom: 0,
  },
  pill: {
    width: 68,
    borderRadius: RADII.full,
    marginBottom: 0,
  },
  userStubRow: {
    alignItems: 'flex-end',
  },
  userBubbleStub: {
    width: '68%',
    borderRadius: RADII.lg,
    marginBottom: 4,
  },
  line30: { width: '30%', borderRadius: RADII.xs, marginBottom: 4 },
  line45: { width: '45%', borderRadius: RADII.xs, marginBottom: 4 },
  line55: { width: '55%', borderRadius: RADII.xs, marginBottom: 4 },
  line60: { width: '60%', borderRadius: RADII.xs, marginBottom: 4 },
  line70: { width: '70%', borderRadius: RADII.xs, marginBottom: 4 },
  line80: { width: '80%', borderRadius: RADII.xs, marginBottom: 4 },
  line95: { width: '95%', borderRadius: RADII.xs, marginBottom: 4 },
});
