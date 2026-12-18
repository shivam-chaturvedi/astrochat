import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionButton } from '../../components/ActionButton';
import { AppBar } from '../../components/AppBar';
import { AppIcon } from '../../components/AppIcon';
import { BottomSheetModal } from '../../components/BottomSheetModal';
import { ChipBar, ChipItem } from '../../components/ChipBar';
import { GlassCard } from '../../components/GlassCard';
import { IconButton } from '../../components/IconButton';
import { JatakSwitcherSheet } from '../../components/JatakSwitcherSheet';
import { ListRow } from '../../components/ListRow';
import { Orb } from '../../components/Orb';
import {
  DevTraceInlinePill,
  PredictionCard,
} from '../../components/PredictionCard';
import { ProgressMeter } from '../../components/ProgressMeter';
import { ScreenBackground } from '../../components/ScreenBackground';
import { AiChatSkeleton } from '../../components/skeletons/ScreenSkeletons';
import { getAppEnv } from '../../config/appEnv';
import { DEFAULT_OFFLINE_MODEL_ID } from '../../engine/llm/modelConfig';
import { getActiveModelProvider } from '../../engine/llm/modelProvider';
import { isSafetyAssistantContent } from '../../engine/llm/safetyResponder';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AiStackParamList } from '../../types/navigation';
import { PersistedChatMessage } from '../../types/prediction';

type AiChatScreenProps = Partial<
  NativeStackScreenProps<AiStackParamList, 'AiChat'>
> & {
  onBack?: () => void;
};

const QUICK_PROMPTS: ChipItem<string>[] = [
  { label: 'Full Overview', value: 'Give me an overview of my chart' },
  { label: 'Career', value: 'How is my career growth right now?' },
  { label: 'Relationships', value: 'What does my chart show for relationships and marriage?' },
  { label: 'Finance', value: 'How are my finances and savings discipline looking?' },
  { label: 'Current Dasha', value: 'Explain my current Mahadasha and Gochara transits' },
  { label: 'Next Year', value: 'What shifts for my career next year?' },
  { label: 'Energy & Routine', value: 'How should I pace my health and daily energy?' },
  { label: 'Education', value: 'What does D24 show for my education and skills?' },
];

const REVEAL_CHARS_PER_SEC = 120;
const REVEAL_TICK_MS = 16;

function advanceGraphemeSafeIndex(text: string, targetCount: number): number {
  if (targetCount >= text.length) return text.length;
  const intlAny = Intl as unknown as {
    Segmenter?: new (
      locale?: string,
      opts?: { granularity: 'grapheme' },
    ) => { segment: (s: string) => Iterable<{ index: number; segment: string }> };
  };
  if (typeof intlAny?.Segmenter === 'function') {
    const seg = new intlAny.Segmenter('en', { granularity: 'grapheme' });
    let lastEnd = 0;
    for (const part of seg.segment(text)) {
      const end = part.index + part.segment.length;
      if (end > targetCount && lastEnd > 0) {
        return lastEnd;
      }
      lastEnd = end;
    }
    return text.length;
  }
  let idx = targetCount;
  while (idx < text.length) {
    const cp = text.charCodeAt(idx);
    // Avoid splitting UTF-16 surrogate pairs or Indic combining marks / Virama / ZWJ
    if (
      (cp >= 0xdc00 && cp <= 0xdfff) ||
      (cp >= 0x0900 && cp <= 0x0903) ||
      (cp >= 0x093a && cp <= 0x094f) ||
      (cp >= 0x0962 && cp <= 0x0963) ||
      cp === 0x200c ||
      cp === 0x200d
    ) {
      idx++;
      continue;
    }
    break;
  }
  return idx;
}

export function AiChatScreen({ navigation, onBack }: AiChatScreenProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList<PersistedChatMessage>>(null);
  const resolvedBack =
    onBack ?? (navigation?.canGoBack() ? () => navigation.goBack() : undefined);

  const {
    profiles,
    activeProfile,
    setActiveProfileId,
    activeBundle,
    conversationsByJatak,
    activeConversationId,
    activeMessages,
    isSendingChat,
    chatStatusStage,
    pendingUserQuestion,
    revealMessageId,
    clearRevealMessage,
    stopActiveAiGeneration,
    modelState,
    aiRuntimeState,
    retryAiSetup,
    startNewConversation,
    switchConversation,
    clearActiveConversation,
    deleteActiveConversation,
    sendAiQuestion,
  } = useAppState();

  const [inputText, setInputText] = useState('');
  const [switcherVisible, setSwitcherVisible] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [downloadConfirmVisible, setDownloadConfirmVisible] = useState(false);
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [confirmDeleteThread, setConfirmDeleteThread] = useState(false);
  const [revealedCharCount, setRevealedCharCount] = useState<number | null>(null);
  const [reduceMotionEnabled, setReduceMotionEnabled] = useState(false);
  const [isNearBottom, setIsNearBottom] = useState(true);
  const isNearBottomRef = useRef(true);

  useEffect(() => {
    let mounted = true;
    if (typeof AccessibilityInfo?.isReduceMotionEnabled === 'function') {
      void AccessibilityInfo.isReduceMotionEnabled()
        .then(enabled => {
          if (mounted) setReduceMotionEnabled(Boolean(enabled));
        })
        .catch(() => {});
    }
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!revealMessageId || reduceMotionEnabled) {
      setRevealedCharCount(null);
      return;
    }
    const targetMsg = activeMessages.find(m => m.id === revealMessageId);
    if (!targetMsg || !targetMsg.content) {
      setRevealedCharCount(null);
      return;
    }
    const fullText = targetMsg.content;
    const step = Math.max(
      2,
      Math.round((REVEAL_CHARS_PER_SEC * REVEAL_TICK_MS) / 1000),
    );
    let cursor = advanceGraphemeSafeIndex(fullText, step);
    setRevealedCharCount(cursor);
    const timer = setInterval(() => {
      cursor = advanceGraphemeSafeIndex(fullText, cursor + step);
      if (cursor >= fullText.length) {
        clearInterval(timer);
        setRevealedCharCount(null);
        clearRevealMessage?.();
      } else {
        setRevealedCharCount(cursor);
      }
    }, REVEAL_TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }, [revealMessageId, activeMessages, reduceMotionEnabled, clearRevealMessage]);

  const flushReveal = () => {
    if (revealMessageId) {
      setRevealedCharCount(null);
      clearRevealMessage?.();
    }
  };

  const jatakConvs = useMemo(() => {
    if (!activeProfile) return [];
    return conversationsByJatak[activeProfile.id] ?? [];
  }, [activeProfile, conversationsByJatak]);

  const suppressQuickChipsForSafety = useMemo(() => {
    const lastAssistant = [...activeMessages]
      .reverse()
      .find(m => m.role === 'assistant');
    return Boolean(
      lastAssistant?.evidenceMeta?.isSafetyTurn ||
        isSafetyAssistantContent(lastAssistant?.content),
    );
  }, [activeMessages]);

  const latestAssistantMsgId = useMemo(() => {
    const lastAssistant = [...activeMessages]
      .reverse()
      .find(m => m.role === 'assistant');
    return lastAssistant?.id ?? null;
  }, [activeMessages]);

  const profileName = activeProfile?.name ?? 'Select Jatak';
  const lagnaSign = activeBundle?.lagnaSign ?? activeProfile?.lagnaSign ?? 'Pending';
  const moonSign = activeBundle?.planets[1]?.sign ?? activeProfile?.moonSign ?? 'Pending';
  const dashaSummary =
    activeBundle?.dashaSummary ?? activeProfile?.dashaSummary ?? 'Pending';

  const isDevEnv = getAppEnv() === 'development';

  const isChatModelReady =
    modelState?.status === 'ready' &&
    (aiRuntimeState ? aiRuntimeState === 'runtime_ready' : true);

  const totalSizeMb = Math.max(
    1,
    Math.round((modelState?.totalBytes || 229312224) / 1_000_000),
  );

  const effectiveStatusLabel = (() => {
    if (!modelState) return 'Checking your offline AI assistant...';
    if (modelState.status === 'ready') {
      if (aiRuntimeState === 'error_runtime') {
        return 'Your AI assistant could not start right now. Please tap Try Again.';
      }
      if (aiRuntimeState === 'initializing_runtime') {
        return 'Starting your private AI astrologer on your device...';
      }
      return 'Offline AI Assistant Ready';
    }
    if (modelState.status === 'downloading') {
      const doneMb = Math.min(
        totalSizeMb,
        Math.round(Math.max(0, modelState.downloadedBytes) / 1_000_000),
      );
      return `Downloading offline AI assistant (${modelState.progressPct}% · ${doneMb} of ${totalSizeMb} MB). Once saved, your conversations stay private on your phone and you can chat anytime.`;
    }
    if (modelState.status === 'verifying') {
      return 'Checking your downloaded assistant files...';
    }
    if (modelState.status === 'waiting_for_wifi') {
      return `Waiting for Wi-Fi to download the ${totalSizeMb} MB offline assistant. Connect to Wi-Fi, or tap below to download using mobile data.`;
    }
    if (modelState.status === 'requires_user_confirmation') {
      return `Google Play needs your permission to download ${totalSizeMb} MB over mobile data, or you can connect to Wi-Fi.`;
    }
    if (modelState.status === 'download_failed') {
      if (modelState.error === 'INSUFFICIENT_STORAGE') {
        return 'Not enough free storage on your phone. Please free up about 280 MB and tap Try Again.';
      }
      if (modelState.error === 'DOWNLOAD_CANCELED') {
        return 'Download paused. Tap Try Again whenever you are ready to finish setup.';
      }
      return 'Could not download the offline assistant right now. Check your internet connection and tap Try Again.';
    }
    if (modelState.status === 'unavailable') {
      return 'Offline AI setup is temporarily unavailable. Please tap Try Again shortly.';
    }
    return `Download a one-time ${totalSizeMb} MB offline assistant so AstroChat can answer any question from your birth chart.`;
  })();

  const showBenefitsList =
    modelState?.status === 'not_downloaded' ||
    modelState?.status === 'downloading' ||
    modelState?.status === 'waiting_for_wifi' ||
    modelState?.status === 'requires_user_confirmation';

  const modelGateCard = !isChatModelReady && modelState ? (
    <GlassCard padded style={styles.gateCard}>
      <View style={styles.gateHeader}>
        <AppIcon
          name={
            modelState.status === 'download_failed' ||
            modelState.status === 'unavailable' ||
            aiRuntimeState === 'error_runtime'
              ? 'triangle-alert'
              : 'cpu'
          }
          size={18}
          color={
            modelState.status === 'download_failed' ||
            modelState.status === 'unavailable' ||
            aiRuntimeState === 'error_runtime'
              ? colors.bad
              : colors.accent
          }
        />
        <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text, flex: 1 }]}>
          {modelState.status === 'download_failed' ||
          modelState.status === 'unavailable' ||
          aiRuntimeState === 'error_runtime'
            ? 'Setup Could Not Finish'
            : modelState.status === 'ready'
              ? 'Preparing Your AI Astrologer'
              : 'Offline AI Astrologer Setup'}
        </Text>
      </View>
      <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted, marginBottom: 8 }]}>
        {effectiveStatusLabel}
      </Text>
      {showBenefitsList ? (
        <View
          style={[
            styles.benefitsBox,
            { backgroundColor: colors.glass2, borderColor: colors.line },
          ]}
        >
          <Text style={[TYPOGRAPHY.bodySm, { color: colors.text }]}>
            • Your chats and birth details stay private on your phone
          </Text>
          <Text style={[TYPOGRAPHY.bodySm, { color: colors.text }]}>
            • Works 100% offline with unlimited questions once saved
          </Text>
          <Text style={[TYPOGRAPHY.bodySm, { color: colors.text }]}>
            • Delivered securely via Google Play one-time download
          </Text>
        </View>
      ) : null}
      {modelState.status === 'downloading' ? (
        <ProgressMeter
          percent={modelState.progressPct}
          style={styles.gateProgress}
        />
      ) : null}
      <View style={styles.gateActions}>
        {modelState.status === 'not_downloaded' ? (
          <ActionButton
            title={`Download AI Assistant (${totalSizeMb} MB)`}
            icon="download"
            onPress={() => setDownloadConfirmVisible(true)}
          />
        ) : modelState.status === 'waiting_for_wifi' ||
          modelState.status === 'requires_user_confirmation' ? (
          <>
            <ActionButton
              title="Download Using Mobile Data"
              icon="download"
              onPress={() => {
                void getActiveModelProvider()
                  .requestCellularOrConsent(DEFAULT_OFFLINE_MODEL_ID)
                  .catch(() => {});
              }}
            />
            <ActionButton
              title="Retry Wi-Fi Check"
              icon="wifi"
              variant="ghost"
              onPress={() => {
                void getActiveModelProvider()
                  .requestInstall(DEFAULT_OFFLINE_MODEL_ID, { wifiOnly: true })
                  .catch(() => {});
              }}
            />
          </>
        ) : modelState.status === 'download_failed' ||
          modelState.status === 'unavailable' ||
          aiRuntimeState === 'error_runtime' ? (
          <ActionButton
            title="Retry AI Setup"
            icon="refresh-cw"
            onPress={() => {
              if (modelState.status === 'download_failed') {
                setDownloadConfirmVisible(true);
              } else if (retryAiSetup) {
                void retryAiSetup().catch(() => {});
              } else {
                setDownloadConfirmVisible(true);
              }
            }}
          />
        ) : modelState.status === 'downloading' ? (
          <ActionButton
            title="Cancel Download"
            variant="ghost"
            onPress={() => {
              void getActiveModelProvider()
                .cancelInstall?.(DEFAULT_OFFLINE_MODEL_ID)
                ?.catch(() => {});
            }}
          />
        ) : null}
      </View>
    </GlassCard>
  ) : null;

  const scrollToLatest = (animated = true) => {
    isNearBottomRef.current = true;
    setIsNearBottom(true);
    setTimeout(() => {
      listRef.current?.scrollToEnd?.({ animated });
    }, 60);
  };

  useEffect(() => {
    if (activeMessages.length > 0 || isSendingChat || pendingUserQuestion) {
      scrollToLatest(true);
    }
  }, [activeMessages.length, isSendingChat, pendingUserQuestion]);

  const handleChatScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    const distanceFromBottom =
      contentSize.height - (contentOffset.y + layoutMeasurement.height);
    const near = distanceFromBottom <= 56;
    if (near !== isNearBottomRef.current) {
      isNearBottomRef.current = near;
      setIsNearBottom(near);
    }
  };

  const handleSend = async (promptOverride?: string) => {
    const query = (promptOverride ?? inputText).trim();
    if (!query || isSendingChat) return;
    if (!promptOverride) setInputText('');
    scrollToLatest(true);
    await sendAiQuestion(query);
    scrollToLatest(true);
  };

  return (
    <ScreenBackground>
      <AppBar
        title={profileName}
        sub="Personal Chart Reading"
        onBack={resolvedBack}
        right={
          <View style={styles.headerActions}>
            <Pressable
              onPress={() => setSwitcherVisible(true)}
              accessibilityRole="button"
              accessibilityLabel="Switch Jatak profile"
              style={[
                styles.switchPill,
                { backgroundColor: colors.glass, borderColor: colors.line },
              ]}
            >
              <AppIcon name="user-round" size={13} color={colors.accent} />
              <AppIcon name="chevron-down" size={11} color={colors.muted} />
            </Pressable>
            <IconButton
              icon="plus"
              onPress={() => {
                startNewConversation('New Consultation');
              }}
              accessibilityLabel="New chat thread"
            />
            <IconButton
              icon="ellipsis-vertical"
              onPress={() => setMenuVisible(true)}
              accessibilityLabel="Chat history and options"
            />
          </View>
        }
      />

      {/* Compact Lagna / Moon / Active Dasha strip */}
      <View
        style={[
          styles.contextStrip,
          { borderColor: colors.line, backgroundColor: colors.glass },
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

      {isDevEnv && isChatModelReady ? (
        <Pressable
          onPress={() => {
            void getActiveModelProvider()
              .resetSimulationForPreview?.(DEFAULT_OFFLINE_MODEL_ID)
              ?.catch(() => {});
          }}
          accessibilityRole="button"
          accessibilityLabel="Preview First-Time Download UI"
          style={({ pressed }) => [
            styles.devPreviewBar,
            {
              borderBottomColor: colors.line,
              backgroundColor: colors.accentSoft,
              opacity: pressed ? 0.78 : 1,
            },
          ]}
        >
          <AppIcon name="download" size={14} color={colors.accent} />
          <Text style={[TYPOGRAPHY.bodySm, { color: colors.accent, fontWeight: '700' }]}>
            Preview First-Time Download UI (Dev)
          </Text>
        </Pressable>
      ) : null}

      {modelGateCard}

      {!activeProfile || !activeBundle ? (
        <AiChatSkeleton />
      ) : (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
        >
          <FlatList
            ref={listRef}
            data={activeMessages}
            keyExtractor={item => item.id}
            style={styles.flex}
            contentContainerStyle={styles.chatContent}
            showsVerticalScrollIndicator={false}
            onScroll={handleChatScroll}
            scrollEventThrottle={16}
            onContentSizeChange={() => {
              if (isNearBottomRef.current) {
                listRef.current?.scrollToEnd?.({ animated: true });
              }
            }}
            onScrollBeginDrag={flushReveal}
            ListFooterComponent={
              isSendingChat ? (
                <View style={styles.thinkingWrap}>
                  {pendingUserQuestion ? (
                    <View style={styles.userRow}>
                      <View
                        style={[
                          styles.userBubble,
                          { backgroundColor: colors.accent },
                        ]}
                      >
                        <Text style={[TYPOGRAPHY.bodySm, { color: colors.on }]}>
                          {pendingUserQuestion}
                        </Text>
                      </View>
                    </View>
                  ) : null}
                  <GlassCard style={styles.thinkingCard}>
                    <ActivityIndicator size="small" color={colors.accent} />
                    <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted }]}>
                      {chatStatusStage || 'Thinking through your chart...'}
                    </Text>
                  </GlassCard>
                </View>
              ) : undefined
            }
            ListEmptyComponent={
              isSendingChat ? undefined : (
              <View style={styles.welcomeWrap}>
                <Orb size={72} />
                <Text style={[TYPOGRAPHY.emptyTitle, { color: colors.text, textAlign: 'center' }]}>
                  Personal Astrology Consultation
                </Text>
                <Text
                  style={[
                    TYPOGRAPHY.bodySm,
                    { color: colors.muted, textAlign: 'center', lineHeight: 20 },
                  ]}
                >
                  Ask about {activeProfile.name}'s career, marriage, finances,
                  health pacing, or future Dasha windows based on your saved
                  birth chart.
                </Text>
              </View>
              )
            }
            renderItem={({ item }) => {
              if (item.role === 'user') {
                return (
                  <View style={styles.userRow}>
                    <View
                      style={[
                        styles.userBubble,
                        { backgroundColor: colors.accent },
                      ]}
                    >
                      <Text style={[TYPOGRAPHY.bodySm, { color: colors.on }]}>
                        {item.content}
                      </Text>
                    </View>
                  </View>
                );
              }
              const displayContent =
                item.id === revealMessageId && revealedCharCount !== null
                  ? item.content.slice(0, revealedCharCount)
                  : item.content;
              const showClarifyChips =
                !isSendingChat &&
                !suppressQuickChipsForSafety &&
                item.id === latestAssistantMsgId &&
                Array.isArray(item.suggestedReplies) &&
                item.suggestedReplies.length >= 2;
              const clarifyChipItems = showClarifyChips
                ? item.suggestedReplies!.map(opt => ({ label: opt, value: opt }))
                : [];
              if (item.report) {
                return (
                  <View style={styles.assistantWrap}>
                    <Pressable onPress={flushReveal}>
                      <PredictionCard
                        report={item.report}
                        proseText={displayContent}
                        evidenceMeta={item.evidenceMeta}
                        debugTrace={item.debugTrace}
                      />
                    </Pressable>
                    {showClarifyChips ? (
                      <ChipBar
                        items={clarifyChipItems}
                        onSelect={val => {
                          void handleSend(val);
                        }}
                        style={{ marginTop: 8, marginBottom: 4 }}
                      />
                    ) : null}
                  </View>
                );
              }
              return (
                <View style={styles.assistantWrap}>
                  <Pressable onPress={flushReveal}>
                    <GlassCard style={styles.fallbackCard}>
                      <Text style={[TYPOGRAPHY.bodySm, { color: colors.text }]}>
                        {displayContent}
                      </Text>
                      {item.evidenceMeta?.showBirthDetailsCaption ? (
                        <Text
                          style={{
                            fontSize: 11.5,
                            color: colors.muted,
                            marginTop: 6,
                          }}
                        >
                          Source: From your saved birth details
                        </Text>
                      ) : item.evidenceMeta?.legacyTopicChipOnly &&
                        item.queryCategories?.length ? (
                        <Text
                          style={{
                            fontSize: 11.5,
                            color: colors.muted,
                            marginTop: 6,
                          }}
                        >
                          Topic focus:{' '}
                          {item.queryCategories
                            .map(c => c.replace(/_/g, ' '))
                            .join(', ')}
                        </Text>
                      ) : null}
                      {!item.evidenceMeta?.isSafetyTurn && item.debugTrace ? (
                        <DevTraceInlinePill trace={item.debugTrace} />
                      ) : null}
                    </GlassCard>
                  </Pressable>
                  {showClarifyChips ? (
                    <ChipBar
                      items={clarifyChipItems}
                      onSelect={val => {
                        void handleSend(val);
                      }}
                      style={{ marginTop: 8, marginBottom: 4 }}
                    />
                  ) : null}
                </View>
              );
            }}
          />

          {!isNearBottom && activeMessages.length > 0 ? (
            <View pointerEvents="box-none" style={styles.scrollBottomFloatingWrap}>
              <Pressable
                onPress={() => scrollToLatest(true)}
                accessibilityRole="button"
                accessibilityLabel="Scroll to latest message"
                style={({ pressed }) => [
                  styles.scrollBottomBtn,
                  {
                    backgroundColor: colors.bar,
                    borderColor: colors.line,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <AppIcon name="arrow-down" size={18} color={colors.text} />
              </Pressable>
            </View>
          ) : null}

          {/* Quick-Prompt Chips & Native Composer */}
          <View
            style={[
              styles.composerContainer,
              {
                borderTopColor: colors.line,
                backgroundColor: colors.app,
                paddingBottom: Math.max(insets.bottom, 8),
              },
            ]}
          >
            {!suppressQuickChipsForSafety && isChatModelReady ? (
              <ChipBar
                items={QUICK_PROMPTS}
                onSelect={prompt => {
                  void handleSend(prompt);
                }}
                style={styles.chipRow}
              />
            ) : null}
            <View style={styles.inputRow}>
              <TextInput
                value={inputText}
                onChangeText={val => {
                  setInputText(val);
                  if (val.trim().length > 0 && isNearBottomRef.current) {
                    listRef.current?.scrollToEnd?.({ animated: true });
                  }
                }}
                onFocus={() => scrollToLatest(true)}
                placeholder={
                  isChatModelReady
                    ? `Ask about ${activeProfile.name}'s chart...`
                    : 'Offline AI setup required above before chatting...'
                }
                placeholderTextColor={colors.muted}
                style={[
                  styles.textInput,
                  {
                    color: colors.text,
                    backgroundColor: colors.glass,
                    borderColor: colors.line,
                    opacity: isChatModelReady ? 1 : 0.6,
                  },
                ]}
                returnKeyType="send"
                onSubmitEditing={() => {
                  if (isChatModelReady) {
                    void handleSend();
                  }
                }}
                editable={!isSendingChat && isChatModelReady}
                multiline={false}
              />
              <Pressable
                onPress={() => {
                  if (isSendingChat) {
                    stopActiveAiGeneration?.();
                  } else if (isChatModelReady) {
                    void handleSend();
                  }
                }}
                disabled={!isSendingChat && (!isChatModelReady || !inputText.trim())}
                accessibilityRole="button"
                accessibilityLabel={isSendingChat ? 'Stop response' : 'Send question'}
                style={({ pressed }) => [
                  styles.sendBtn,
                  {
                    backgroundColor: isSendingChat
                      ? colors.glass2
                      : !isChatModelReady || !inputText.trim()
                        ? colors.glass2
                        : colors.accent,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                {isSendingChat ? (
                  <AppIcon name="close" size={16} color={colors.accent} />
                ) : (
                  <AppIcon
                    name="send"
                    size={16}
                    color={isChatModelReady && inputText.trim() ? colors.on : colors.muted}
                  />
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      )}

      {/* Jatak Switcher Sheet */}
      <JatakSwitcherSheet
        visible={switcherVisible}
        profiles={profiles}
        activeProfileId={activeProfile?.id ?? null}
        onSelect={id => setActiveProfileId(id)}
        onClose={() => setSwitcherVisible(false)}
      />

      {/* Conversation History & Options Sheet */}
      <BottomSheetModal
        visible={menuVisible}
        onClose={() => setMenuVisible(false)}
        variant="sheet"
      >
        <View style={styles.menuSheet}>
          <Text style={[TYPOGRAPHY.emptyTitle, { color: colors.text }]}>
            Consultations · {profileName}
          </Text>
          <Text style={[TYPOGRAPHY.sub, { color: colors.muted, marginBottom: 12 }]}>
            Saved strictly to this chart profile
          </Text>

          <ScrollView style={styles.convScroll} showsVerticalScrollIndicator={false}>
            {jatakConvs.length === 0 ? (
              <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted, paddingVertical: 8 }]}>
                No saved messages for {profileName} yet. Ask any question below to start.
              </Text>
            ) : (
              jatakConvs.map(c => {
                const isCurr = c.id === activeConversationId;
                return (
                  <GlassCard key={c.id}>
                    <ListRow
                      lead={
                        <AppIcon
                          name="message-square"
                          size={15}
                          color={isCurr ? colors.accent : colors.muted}
                        />
                      }
                      title={c.title}
                      sub={`${c.messageCount} messages`}
                      end={
                        isCurr ? (
                          <AppIcon name="check" size={14} color={colors.accent} />
                        ) : undefined
                      }
                      onPress={() => {
                        switchConversation(c.id);
                        setMenuVisible(false);
                      }}
                      last
                    />
                  </GlassCard>
                );
              })
            )}
          </ScrollView>

          <View style={styles.menuActions}>
            {isDevEnv ? (
              <ActionButton
                title="Preview First-Time Download (Dev)"
                icon="download"
                variant="ghost"
                onPress={() => {
                  setMenuVisible(false);
                  void getActiveModelProvider()
                    .resetSimulationForPreview?.(DEFAULT_OFFLINE_MODEL_ID)
                    ?.catch(() => {});
                }}
              />
            ) : null}
            <ActionButton
              title="Clear Current Chat"
              icon="refresh-cw"
              variant="ghost"
              disabled={!activeConversationId || activeMessages.length === 0}
              onPress={() => {
                setMenuVisible(false);
                setConfirmClearChat(true);
              }}
            />
            <ActionButton
              title="Delete Thread"
              icon="trash-2"
              variant="danger"
              disabled={!activeConversationId}
              onPress={() => {
                setMenuVisible(false);
                setConfirmDeleteThread(true);
              }}
            />
          </View>
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={confirmClearChat}
        onClose={() => setConfirmClearChat(false)}
        variant="dialog"
      >
        <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text, marginBottom: 6 }]}>
          Clear current chat?
        </Text>
        <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted, marginBottom: 14 }]}>
          {`Remove all messages in this consultation for ${profileName}?`}
        </Text>
        <View style={styles.menuActions}>
          <ActionButton
            title="Cancel"
            variant="ghost"
            onPress={() => setConfirmClearChat(false)}
          />
          <ActionButton
            title="Clear Chat"
            icon="refresh-cw"
            variant="danger"
            onPress={() => {
              setConfirmClearChat(false);
              void clearActiveConversation();
            }}
          />
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={downloadConfirmVisible}
        onClose={() => setDownloadConfirmVisible(false)}
        variant="dialog"
      >
        <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text, marginBottom: 6 }]}>
          {`Download Offline AI Assistant (${totalSizeMb} MB)?`}
        </Text>
        <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted, marginBottom: 10 }]}>
          {`This will download the ${totalSizeMb} MB offline AI assistant from Google Play. Once saved, all conversations stay locally on your phone and you can chat indefinitely.`}
        </Text>
        <Text
          style={[
            TYPOGRAPHY.bodySm,
            { color: colors.text, fontWeight: '600', marginBottom: 12 },
          ]}
        >
          Do you want to download it over Wi-Fi or mobile data?
        </Text>
        <View style={styles.menuActions}>
          <ActionButton
            title="Download over Wi-Fi Only"
            icon="wifi"
            onPress={() => {
              setDownloadConfirmVisible(false);
              void getActiveModelProvider()
                .requestInstall(DEFAULT_OFFLINE_MODEL_ID, { wifiOnly: true })
                .catch(() => {});
            }}
          />
          <ActionButton
            title="Download Using Mobile Data / Internet"
            icon="download"
            variant="ghost"
            onPress={() => {
              setDownloadConfirmVisible(false);
              void getActiveModelProvider()
                .requestInstall(DEFAULT_OFFLINE_MODEL_ID, { wifiOnly: false })
                .catch(() => {});
            }}
          />
          <ActionButton
            title="Cancel"
            variant="ghost"
            onPress={() => setDownloadConfirmVisible(false)}
          />
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={confirmDeleteThread}
        onClose={() => setConfirmDeleteThread(false)}
        variant="dialog"
      >
        <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text, marginBottom: 6 }]}>
          Delete thread?
        </Text>
        <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted, marginBottom: 14 }]}>
          {`Permanently delete this consultation thread for ${profileName}?`}
        </Text>
        <View style={styles.menuActions}>
          <ActionButton
            title="Cancel"
            variant="ghost"
            onPress={() => setConfirmDeleteThread(false)}
          />
          <ActionButton
            title="Delete Thread"
            icon="trash-2"
            variant="danger"
            onPress={() => {
              setConfirmDeleteThread(false);
              void deleteActiveConversation();
            }}
          />
        </View>
      </BottomSheetModal>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  switchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADII.full,
    borderWidth: 1,
  },
  contextStrip: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderBottomWidth: 1,
  },
  contextCell: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  gateCard: {
    marginHorizontal: SPACING.lg,
    marginTop: 8,
    marginBottom: 4,
  },
  devPreviewBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: SPACING.lg,
    borderBottomWidth: 1,
  },
  gateHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  benefitsBox: {
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 4,
    marginBottom: 10,
  },
  gateProgress: {
    marginBottom: 10,
  },
  gateActions: {
    gap: 8,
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
  chatContent: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.base,
    gap: SPACING.sm,
  },
  welcomeWrap: {
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 14,
    gap: 10,
  },
  userRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginVertical: 4,
  },
  userBubble: {
    maxWidth: '82%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: RADII.lg,
  },
  assistantWrap: {
    width: '100%',
    marginVertical: 2,
  },
  thinkingWrap: {
    gap: 8,
  },
  thinkingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  fallbackCard: {
    padding: SPACING.base,
  },
  scrollBottomFloatingWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 120,
    alignItems: 'center',
    zIndex: 20,
  },
  scrollBottomBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
  },
  composerContainer: {
    borderTopWidth: 1,
    paddingTop: 8,
    paddingHorizontal: SPACING.lg,
  },
  chipRow: {
    marginBottom: 8,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  textInput: {
    flex: 1,
    minHeight: 44,
    maxHeight: 96,
    borderRadius: RADII.lg,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuSheet: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 4,
    gap: 6,
  },
  convScroll: {
    maxHeight: 220,
  },
  menuActions: {
    gap: 8,
    marginTop: 8,
  },
});
