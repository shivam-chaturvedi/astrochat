import React, { useMemo, useState } from 'react';
import {
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActionButton } from '../../components/ActionButton';
import { AppBar } from '../../components/AppBar';
import { AppIcon } from '../../components/AppIcon';
import { EmptyState } from '../../components/EmptyState';
import { GlassCard } from '../../components/GlassCard';
import { Orb } from '../../components/Orb';
import { ScreenBackground } from '../../components/ScreenBackground';
import { TagBadge } from '../../components/TagBadge';
import {
  AI_NON_ADVISORY_DISCLAIMER,
  buildPiiStrippedAiContext,
} from '../../engine/aiContext';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { AiStackParamList } from '../../types/navigation';

type Props = NativeStackScreenProps<AiStackParamList, 'AiChat'>;

export function AiChatScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const {
    activeProfile,
    activeBundle,
    activeGochara,
    showToast,
  } = useAppState();
  const [showTelemetry, setShowTelemetry] = useState(true);

  const profileName = activeProfile?.name ?? 'Chart';
  const lagnaSign = activeBundle?.lagnaSign ?? activeProfile?.lagnaSign ?? '—';
  const moonSign = activeBundle?.planets[1]?.sign ?? activeProfile?.moonSign ?? '—';
  const dashaSummary = activeBundle?.dashaSummary ?? activeProfile?.dashaSummary ?? '—';

  const aiContext = useMemo(() => {
    if (!activeProfile || !activeBundle) return null;
    return buildPiiStrippedAiContext({
      profile: activeProfile,
      bundle: activeBundle,
      gochara: activeGochara,
    });
  }, [activeProfile, activeBundle, activeGochara]);

  const contextJson = useMemo(
    () => (aiContext ? JSON.stringify(aiContext, null, 2) : ''),
    [aiContext],
  );

  const handleShareTelemetry = async () => {
    if (!contextJson) return;
    try {
      await Share.share({
        title: 'PII-Free Kundli Telemetry',
        message: contextJson,
      });
    } catch {
      showToast('Unable to share chart telemetry right now');
    }
  };

  return (
    <ScreenBackground>
      <AppBar
        title={profileName}
        sub="AI Astrologer · Telemetry Ready"
        onBack={() => navigation.goBack()}
      />

      {/* Moon, Lagna and Dasha context bar */}
      <View
        style={[
          styles.contextStrip,
          {
            borderColor: colors.line,
            backgroundColor: colors.glass,
          },
        ]}
      >
        <View
          style={[
            styles.contextCell,
            styles.cellDivider,
            { borderRightColor: colors.line },
          ]}
        >
          <Text style={[styles.contextSmall, { color: colors.muted }]}>
            Lagna
          </Text>
          <Text style={[styles.contextVal, { color: colors.text }]}>
            {lagnaSign}
          </Text>
        </View>
        <View
          style={[
            styles.contextCell,
            styles.cellDivider,
            { borderRightColor: colors.line },
          ]}
        >
          <Text style={[styles.contextSmall, { color: colors.muted }]}>
            Moon
          </Text>
          <Text style={[styles.contextVal, { color: colors.text }]}>
            {moonSign}
          </Text>
        </View>
        <View style={styles.contextCell}>
          <Text style={[styles.contextSmall, { color: colors.muted }]}>
            Dasha
          </Text>
          <Text
            style={[styles.contextVal, { color: colors.text }]}
            numberOfLines={1}
          >
            {dashaSummary}
          </Text>
        </View>
      </View>

      {!activeProfile || !activeBundle || !aiContext ? (
        <EmptyState
          icon="ai-chat"
          title="Select a computed chart"
          description="Choose a Kundli profile to inspect its PII-stripped Swiss Ephemeris telemetry."
        />
      ) : (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollBody}
          showsVerticalScrollIndicator={false}
        >
          <GlassCard style={styles.statusCard}>
            <View style={styles.statusHeader}>
              <Orb size={36} />
              <View style={styles.statusTextWrap}>
                <Text style={[TYPOGRAPHY.emptyTitle, { color: colors.text }]}>
                  AI Backend Not Connected
                </Text>
                <TagBadge label="No canned replies" tone="warn" />
              </View>
            </View>
            <Text style={[TYPOGRAPHY.bodySm, styles.bodyCopy, { color: colors.muted }]}>
              No local or remote LLM backend is configured in this open-source build. Canned keyword answers have been removed so the app never returns scripted interpretations.
            </Text>
            <Text style={[TYPOGRAPHY.bodySm, styles.disclaimerText, { color: colors.muted }]}>
              {AI_NON_ADVISORY_DISCLAIMER}
            </Text>
          </GlassCard>

          <GlassCard style={styles.telemetryCard}>
            <View style={styles.telemetryTop}>
              <View style={styles.telemetryTitleRow}>
                <AppIcon name="shield-check" size={16} color={colors.accent} />
                <Text style={[TYPOGRAPHY.label, { color: colors.text }]}>
                  PII-Stripped Telemetry Preview
                </Text>
              </View>
              <TagBadge label="0 PII fields" tone="good" />
            </View>
            <Text style={[TYPOGRAPHY.bodySm, styles.telemetryNote, { color: colors.muted }]}>
              Name, exact birthdate string, and birthplace city are omitted before any future LLM prompt.
            </Text>

            <View style={styles.actionRow}>
              <View style={styles.flex}>
                <ActionButton
                  title={showTelemetry ? 'Hide JSON' : 'Show JSON'}
                  variant="ghost"
                  onPress={() => setShowTelemetry(v => !v)}
                />
              </View>
              <View style={styles.flex}>
                <ActionButton
                  title="Share JSON"
                  icon="send"
                  onPress={handleShareTelemetry}
                />
              </View>
            </View>

            {showTelemetry ? (
              <View
                style={[
                  styles.jsonBox,
                  {
                    backgroundColor: colors.glass2,
                    borderColor: colors.line,
                  },
                ]}
              >
                <Text style={[styles.jsonText, { color: colors.text }]} selectable>
                  {contextJson}
                </Text>
              </View>
            ) : null}
          </GlassCard>
        </ScrollView>
      )}
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  contextStrip: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderBottomWidth: 1,
  },
  contextCell: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  cellDivider: {
    borderRightWidth: 1,
  },
  contextSmall: {
    fontSize: 11,
  },
  contextVal: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 1,
  },
  scrollBody: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.base,
    paddingBottom: 28,
    gap: SPACING.md,
  },
  statusCard: {
    padding: SPACING.base,
    gap: 10,
  },
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  statusTextWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  bodyCopy: {
    lineHeight: 20,
  },
  disclaimerText: {
    fontSize: 12,
    lineHeight: 18,
  },
  telemetryCard: {
    padding: SPACING.base,
    gap: 10,
  },
  telemetryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  telemetryTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  telemetryNote: {
    lineHeight: 17,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  jsonBox: {
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 12,
  },
  jsonText: {
    fontFamily: 'monospace',
    fontSize: 11.5,
    lineHeight: 17,
  },
});
