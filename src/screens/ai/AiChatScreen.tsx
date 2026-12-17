import React, { useEffect, useRef, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppBar } from '../../components/AppBar';
import { AppIcon } from '../../components/AppIcon';
import { IconButton } from '../../components/IconButton';
import { Orb } from '../../components/Orb';
import { ScreenBackground } from '../../components/ScreenBackground';
import { AI_NON_ADVISORY_DISCLAIMER } from '../../engine/aiContext';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { ChatMessage } from '../../types/astro';
import { AiStackParamList } from '../../types/navigation';
import { formatChatTimestamp } from '../../utils/timeNormalization';

type Props = NativeStackScreenProps<AiStackParamList, 'AiChat'>;

const SUGGESTED_QUESTIONS = [
  'What does my current Dasha mean for me?',
  'How does my career outlook look?',
  'What should I know about marriage and relationships?',
];

export function AiChatScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const {
    activeProfile,
    activeBundle,
    chatMessages,
    isAiResponding,
    sendChatMessage,
    clearChatHistory,
  } = useAppState();

  const [draft, setDraft] = useState('');
  const listRef = useRef<FlatList<ChatMessage>>(null);

  const profileName = activeProfile?.name ?? 'Chart';
  const lagnaSign = activeBundle?.lagnaSign ?? activeProfile?.lagnaSign ?? '—';
  const moonSign = activeBundle?.planets[1]?.sign ?? activeProfile?.moonSign ?? '—';
  const dashaSummary = activeBundle?.dashaSummary ?? activeProfile?.dashaSummary ?? '—';

  useEffect(() => {
    if (chatMessages.length > 0 || isAiResponding) {
      const timer = setTimeout(() => {
        listRef.current?.scrollToEnd({ animated: true });
      }, 80);
      return () => clearTimeout(timer);
    }
  }, [chatMessages.length, isAiResponding]);

  const handleSend = () => {
    const text = draft.trim();
    if (!text || isAiResponding) return;
    setDraft('');
    sendChatMessage(text);
  };

  const renderMessage = ({ item }: { item: ChatMessage }) => {
    const isUser = item.role === 'user';
    if (isUser) {
      return (
        <View
          style={[
            styles.userBubble,
            {
              backgroundColor: colors.accent,
              borderColor: colors.accent,
            },
          ]}
        >
          <Text style={[styles.msgText, { color: colors.on }]}>{item.text}</Text>
          {item.timestamp ? (
            <Text style={[styles.msgTime, { color: colors.on }]}>
              {formatChatTimestamp(item.timestamp)}
            </Text>
          ) : null}
        </View>
      );
    }

    return (
      <View
        style={[
          styles.aiBubble,
          {
            backgroundColor: colors.glass,
            borderColor: colors.line,
          },
        ]}
      >
        <View style={styles.aiHeader}>
          <AppIcon name="ai-chat" size={13} color={colors.accent} />
          <Text style={[styles.aiLabel, { color: colors.accent }]}>
            Astrologer
          </Text>
          {item.timestamp ? (
            <Text style={[styles.msgTime, { color: colors.muted }]}>
              {` · ${formatChatTimestamp(item.timestamp)}`}
            </Text>
          ) : null}
        </View>
        <Text style={[styles.msgText, { color: colors.text }]}>{item.text}</Text>
      </View>
    );
  };

  const canSend = draft.trim().length > 0 && !isAiResponding;

  return (
    <ScreenBackground>
      <AppBar
        title={profileName}
        sub="On this phone · Works offline"
        onBack={() => navigation.goBack()}
        right={
          <IconButton
            icon="plus"
            onPress={clearChatHistory}
            accessibilityLabel="New conversation"
          />
        }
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
            { borderRightWidth: 1, borderRightColor: colors.line },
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
            { borderRightWidth: 1, borderRightColor: colors.line },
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

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {chatMessages.length === 0 && !isAiResponding ? (
          <View style={styles.emptyChatWrap}>
            <Orb size={86} />
            <Text style={[TYPOGRAPHY.emptyTitle, styles.emptyTitle, { color: colors.text }]}>
              {`Ask about ${profileName}'s Kundli`}
            </Text>
            <Text style={[TYPOGRAPHY.bodySm, styles.emptyDesc, { color: colors.muted }]}>
              {`Ask about career, marriage, finances, health, or Dasha periods.\n${AI_NON_ADVISORY_DISCLAIMER}`}
            </Text>
            <View style={styles.promptList}>
              {SUGGESTED_QUESTIONS.map(prompt => (
                <Pressable
                  key={prompt}
                  onPress={() => sendChatMessage(prompt)}
                  android_ripple={{ color: colors.ripple }}
                  style={({ pressed }) => [
                    styles.promptItem,
                    {
                      backgroundColor: colors.glass,
                      borderColor: colors.line,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Text style={[TYPOGRAPHY.bodySm, styles.promptText, { color: colors.text }]}>
                    {prompt}
                  </Text>
                  <AppIcon name="arrow-right" size={13} color={colors.accent} />
                </Pressable>
              ))}
            </View>
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={chatMessages}
            keyExtractor={item => item.id}
            renderItem={renderMessage}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.listContent}
            ListFooterComponent={
              isAiResponding ? (
                <View
                  style={[
                    styles.aiBubble,
                    styles.thinkingBubble,
                    {
                      backgroundColor: colors.glass,
                      borderColor: colors.line,
                    },
                  ]}
                >
                  <Orb size={20} spin />
                  <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted }]}>
                    Reading chart...
                  </Text>
                </View>
              ) : undefined
            }
          />
        )}

        {/* ChatGPT-style multiline composer */}
        <View
          style={[
            styles.composerWrap,
            {
              borderTopColor: colors.line,
              backgroundColor: colors.bar,
            },
          ]}
        >
          <View style={[styles.composerBox, { borderColor: colors.line, backgroundColor: colors.glass }]}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder="Message AI Astrologer..."
              placeholderTextColor={colors.muted}
              multiline
              maxLength={1000}
              style={[TYPOGRAPHY.input, styles.composerInput, { color: colors.text }]}
              selectionColor={colors.accent}
            />
            <Pressable
              onPress={handleSend}
              disabled={!canSend}
              accessibilityRole="button"
              accessibilityLabel="Send message"
              style={({ pressed }) => [
                styles.sendBtn,
                {
                  backgroundColor: canSend ? colors.accent : colors.glass2,
                  opacity: pressed && canSend ? 0.8 : 1,
                },
              ]}
            >
              <AppIcon
                name="send"
                size={15}
                color={canSend ? colors.on : colors.muted}
              />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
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
  contextSmall: {
    fontSize: 11,
  },
  contextVal: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 1,
  },
  emptyChatWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.xl,
  },
  emptyTitle: {
    marginTop: 16,
    textAlign: 'center',
  },
  emptyDesc: {
    marginTop: 6,
    textAlign: 'center',
    marginBottom: 20,
  },
  promptList: {
    width: '100%',
    gap: SPACING.sm,
  },
  promptItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: SPACING.base,
    paddingVertical: 12,
    borderWidth: 1,
    borderRadius: RADII.lg,
    overflow: 'hidden',
  },
  promptText: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.base,
    paddingBottom: SPACING.lg,
    gap: 12,
  },
  userBubble: {
    alignSelf: 'flex-end',
    maxWidth: '84%',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    borderBottomRightRadius: 4,
    borderWidth: 1,
  },
  aiBubble: {
    alignSelf: 'flex-start',
    maxWidth: '90%',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderBottomLeftRadius: 4,
    borderWidth: 1,
  },
  aiHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 5,
  },
  aiLabel: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  msgText: {
    fontSize: 14,
    lineHeight: 22,
  },
  msgTime: {
    fontSize: 10.5,
    opacity: 0.72,
    marginTop: 4,
    alignSelf: 'flex-end',
  },
  thinkingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  composerWrap: {
    borderTopWidth: 1,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 10,
  },
  composerBox: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    borderWidth: 1,
    borderRadius: RADII.xl,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
  },
  composerInput: {
    flex: 1,
    minHeight: 38,
    maxHeight: 112,
    paddingTop: 8,
    paddingBottom: 8,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
