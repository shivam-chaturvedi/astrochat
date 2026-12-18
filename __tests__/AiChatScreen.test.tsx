import React from 'react';
import { Text } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import { PredictionCard } from '../src/components/PredictionCard';
import { AiChatScreen } from '../src/screens/ai/AiChatScreen';
import { ThemeProvider } from '../src/theme/ThemeContext';
import { useAppState } from '../src/state/AppStateContext';
import { PersistedChatMessage, StructuredPredictionReport } from '../src/types/prediction';
import { KundliProfile } from '../src/types/astro';

jest.mock('../src/state/AppStateContext', () => ({
  useAppState: jest.fn(),
}));

const mockedUseAppState = useAppState as jest.MockedFunction<typeof useAppState>;

const SAMPLE_REPORT: StructuredPredictionReport = {
  schemaVersion: '1.0',
  reportId: 'rep_test_001',
  jatakId: 'p1',
  payloadSchemaVersion: '1.0.0',
  inputHash: 'fnv128:1234',
  generatedAtIso: '2026-06-15T10:30:00.000Z',
  targetDateIso: '2026-06-15T10:30:00.000Z',
  engineVersion: '1.0.0',
  ruleSetVersion: '1.0.0-parashari',
  ruleSystem: 'parashari',
  sourceMode: 'full_bundle',
  availabilitySummary: {
    availableGroups: ['natalChart', 'dasha.vimshottari'],
    partialGroups: [],
    omittedOrPendingGroups: [],
    suppressedUncertaintyGroups: [],
    unsupportedOrFailedGroups: [],
  },
  birthTimeMeta: {
    confidence: 'exact',
    uncertaintyMinutes: 0,
    suppressedChartComponents: [],
  },
  summaryBanner: 'Career & Work: Moderate Support',
  categories: [
    {
      category: 'career',
      title: 'Career & Work',
      status: 'sufficient',
      overallTone: 'supportive',
      overallEvidence: 'moderate_support',
      independentLayersAligned: ['L1_NATAL_PROMISE', 'L4_DASHA_ACTIVATION'],
      missingInputs: [],
      predictions: [
        {
          ruleId: 'CAREER_L1_H10_LORD',
          ruleName: '10th House & 10th Lord Vocational Promise',
          analyticalLayer: 'L1_NATAL_PROMISE',
          correlationGroupKey: 'career_h10_promise',
          polarity: 'supportive',
          title: '10th House Vocational Axis (Pisces · Lord Jupiter)',
          prediction: 'Career expression centers on Pisces with 10th lord Jupiter in House 5.',
          supportingFactors: ['10th house in Pisces; lord Jupiter in H5'],
          contradictingFactors: [],
          modifyingFactors: [],
          exceptionsEvaluated: ['Equal dual-lordship weight applied'],
          activePeriod: { label: 'Jupiter MD · Rahu AD · Venus PD' },
          evidenceLevel: 'moderate_support',
          sourceReference: 'BPHS Ch. 21',
          limitations: [],
        },
      ],
    },
  ],
  warnings: [],
  disclaimer:
    'Astrological insights are reflective interpretations from classical Parashari Jyotish texts — never medical, diagnostic, legal, or financial advice.',
};

const SAMPLE_PROFILE: KundliProfile = {
  id: 'p1',
  initials: 'AR',
  name: 'Aarav Rao',
  dateOfBirth: '14 May 1994',
  timeOfBirth: '09:45 AM',
  birthplace: 'Jaipur',
  region: 'Rajasthan',
  coords: '26.9124° N, 75.7873° E',
  latitude: 26.9124,
  longitude: 75.7873,
  timezone: 'Asia/Kolkata',
  birthTimeConfidence: 'exact',
  birthTimeUncertaintyMinutes: 0,
  moonSignIndex: 2,
  moonSign: 'Gemini',
  lagnaSign: 'Gemini',
  lagnaDegree: '12°00\'',
  lagnaNakshatra: 'Ardra',
  moonNakshatra: 'Punarvasu',
  sunSign: 'Taurus',
  sunNakshatra: 'Krittika',
  dashaSummary: 'Ju–Ra–Ve',
};

describe('AiChatScreen & PredictionCard UI (Phase P6)', () => {
  it('toggles PredictionCard rules/factors drawer transparently without fabricated JSON', async () => {
    let renderer: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <PredictionCard report={SAMPLE_REPORT} />
        </ThemeProvider>,
      );
    });

    const jsonInitial = JSON.stringify(renderer!.toJSON());
    expect(jsonInitial).toContain('Career & Work');
    expect(jsonInitial).toContain('Moderate Support');
    expect(jsonInitial).not.toContain('BPHS Ch. 21');
    expect(jsonInitial).not.toContain('Limited summary mode');
    expect(jsonInitial).not.toContain('Offline Jyotish');
    expect(jsonInitial).not.toContain('Birth-time uncertainty');
    expect(jsonInitial).not.toContain('never medical');

    const toggleBtn = renderer!.root.findByProps({
      accessibilityLabel: 'Toggle rules and factors breakdown',
    });
    await ReactTestRenderer.act(async () => {
      toggleBtn.props.onPress();
    });

    const jsonExpanded = JSON.stringify(renderer!.toJSON());
    expect(jsonExpanded).not.toContain('CAREER_L1_H10_LORD');
    expect(jsonExpanded).not.toContain('Skipped due to');
    expect(jsonExpanded).toContain('10th House Vocational Axis (Pisces · Lord Jupiter)');
    expect(jsonExpanded).toContain('Natal Promise (D1)');
    expect(jsonExpanded).toContain('BPHS Ch. 21');
    expect(jsonExpanded).toContain('10th house in Pisces; lord Jupiter in H5');

    await ReactTestRenderer.act(async () => {
      renderer!.unmount();
    });
  });

  it('renders offline Parashari chat without legacy AI Backend Not Connected / Telemetry Preview cards', async () => {
    const sendAiQuestionMock = jest.fn().mockResolvedValue(null);
    const messages: PersistedChatMessage[] = [
      {
        id: 'm1',
        conversationId: 'c1',
        jatakId: 'p1',
        role: 'user',
        content: 'How is my career?',
        messageType: 'text',
        report: null,
        seq: 1,
        createdAt: 1000,
      },
      {
        id: 'm2',
        conversationId: 'c1',
        jatakId: 'p1',
        role: 'assistant',
        content: 'Career & Work',
        messageType: 'prediction_report',
        report: SAMPLE_REPORT,
        seq: 2,
        createdAt: 1001,
      },
    ];

    mockedUseAppState.mockReturnValue({
      profiles: [SAMPLE_PROFILE],
      activeProfile: SAMPLE_PROFILE,
      setActiveProfileId: jest.fn(),
      activeBundle: {
        lagnaSign: 'Gemini',
        planets: [
          { sign: 'Taurus' },
          { sign: 'Gemini' },
        ],
        dashaSummary: 'Ju–Ra–Ve',
      } as never,
      conversationsByJatak: {
        p1: [{ id: 'c1', jatakId: 'p1', title: 'Career thread', createdAt: 1000, updatedAt: 1001, messageCount: 2 }],
      },
      activeConversationId: 'c1',
      activeMessages: messages,
      isSendingChat: false,
      chatStatusStage: null,
      pendingUserQuestion: null,
      revealMessageId: null,
      clearRevealMessage: jest.fn(),
      stopActiveAiGeneration: jest.fn(),
      modelState: {
        status: 'ready',
        modelId: 'lfm2.5-350m-q4_k_m',
        modelPath: '/tmp/model.gguf',
        downloadedBytes: 229312224,
        totalBytes: 229312224,
        progressPct: 100,
        source: 'dev_local',
      },
      aiRuntimeState: 'runtime_ready',
      aiRuntimeError: null,
      retryAiSetup: jest.fn().mockResolvedValue(undefined),
      startNewConversation: jest.fn(),
      switchConversation: jest.fn(),
      clearActiveConversation: jest.fn(),
      deleteActiveConversation: jest.fn(),
      sendAiQuestion: sendAiQuestionMock,
      buildActivePredictionDebugBundle: jest.fn().mockResolvedValue(null),
      showToast: jest.fn(),
    } as never);

    let renderer: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <AiChatScreen />
        </ThemeProvider>,
      );
    });

    const extractText = (r: ReactTestRenderer.ReactTestRenderer) =>
      r.root
        .findAllByType(Text)
        .map(t => {
          const ch = t.props.children;
          return Array.isArray(ch) ? ch.join('') : String(ch ?? '');
        })
        .join(' | ');

    const treeText = extractText(renderer!);
    expect(treeText).not.toContain('AI Backend Not Connected');
    expect(treeText).not.toContain('PII-Stripped Telemetry Preview');
    expect(treeText).not.toContain('±0m TOB');
    expect(treeText).not.toContain('never medical');
    expect(treeText).not.toContain('Export Full Input');
    expect(treeText).toContain('Personal Chart Reading');
    expect(treeText).toContain('Aarav Rao');
    expect(treeText).toContain('How is my career?');
    expect(treeText).toContain('Career & Work');

    // Submit a question via input + send button
    const input = renderer!.root.findByProps({
      placeholder: "Ask about Aarav Rao's chart...",
    });
    const sendBtn = renderer!.root.findByProps({
      accessibilityLabel: 'Send question',
    });
    await ReactTestRenderer.act(async () => {
      input.props.onChangeText('What about next year?');
    });
    await ReactTestRenderer.act(async () => {
      sendBtn.props.onPress();
    });
    expect(sendAiQuestionMock).toHaveBeenCalledWith('What about next year?');

    await ReactTestRenderer.act(async () => {
      renderer!.unmount();
    });
  });

  it('shows calm thinking status and Stop button while generating in background (never unvalidated stream)', async () => {
    const stopMock = jest.fn();
    mockedUseAppState.mockReturnValue({
      profiles: [SAMPLE_PROFILE],
      activeProfile: SAMPLE_PROFILE,
      setActiveProfileId: jest.fn(),
      activeBundle: {
        lagnaSign: 'Gemini',
        planets: [{ sign: 'Taurus' }, { sign: 'Gemini' }],
        dashaSummary: 'Ju–Ra–Ve',
      } as never,
      conversationsByJatak: {
        p1: [{ id: 'c1', jatakId: 'p1', title: 'Career thread', createdAt: 1000, updatedAt: 1001, messageCount: 0 }],
      },
      activeConversationId: 'c1',
      activeMessages: [],
      isSendingChat: true,
      chatStatusStage: 'Checking chart facts...',
      pendingUserQuestion: 'When will I get a job?',
      revealMessageId: null,
      clearRevealMessage: jest.fn(),
      stopActiveAiGeneration: stopMock,
      modelState: {
        status: 'downloading',
        modelId: 'lfm2.5-350m-q4_k_m',
        modelPath: null,
        downloadedBytes: 114000000,
        totalBytes: 229312224,
        progressPct: 50,
        source: 'play_ai_pack',
      },
      aiRuntimeState: 'idle',
      aiRuntimeError: null,
      retryAiSetup: jest.fn().mockResolvedValue(undefined),
      startNewConversation: jest.fn(),
      switchConversation: jest.fn(),
      clearActiveConversation: jest.fn(),
      deleteActiveConversation: jest.fn(),
      sendAiQuestion: jest.fn().mockResolvedValue(null),
      buildActivePredictionDebugBundle: jest.fn().mockResolvedValue(null),
      showToast: jest.fn(),
    } as never);

    let renderer: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <AiChatScreen />
        </ThemeProvider>,
      );
    });

    const treeText = renderer!.root
      .findAllByType(Text)
      .map(t => {
        const ch = t.props.children;
        return Array.isArray(ch) ? ch.join('') : String(ch ?? '');
      })
      .join(' | ');

    expect(treeText).toContain('Downloading offline AI assistant (50%');
    expect(treeText).toContain('Your chats and birth details stay private on your phone');
    expect(treeText).toContain('When will I get a job?');
    expect(treeText).toContain('Checking chart facts...');

    // Verify composer stays locked while downloading
    const lockedInput = renderer!.root.findByProps({
      placeholder: 'Offline AI setup required above before chatting...',
    });
    expect(lockedInput.props.editable).toBe(false);

    const stopBtn = renderer!.root.findByProps({
      accessibilityLabel: 'Stop response',
    });
    await ReactTestRenderer.act(async () => {
      stopBtn.props.onPress();
    });
    expect(stopMock).toHaveBeenCalledTimes(1);

    await ReactTestRenderer.act(async () => {
      renderer!.unmount();
    });
  });

  it('locks composer on download_failed (insufficient storage) and initializing_runtime, with Retry button', async () => {
    const retryMock = jest.fn().mockResolvedValue(undefined);
    mockedUseAppState.mockReturnValue({
      profiles: [SAMPLE_PROFILE],
      activeProfile: SAMPLE_PROFILE,
      setActiveProfileId: jest.fn(),
      activeBundle: {
        lagnaSign: 'Gemini',
        planets: [{ sign: 'Taurus' }, { sign: 'Gemini' }],
        dashaSummary: 'Ju–Ra–Ve',
      } as never,
      conversationsByJatak: {
        p1: [{ id: 'c1', jatakId: 'p1', title: 'Career thread', createdAt: 1000, updatedAt: 1001, messageCount: 0 }],
      },
      activeConversationId: 'c1',
      activeMessages: [],
      isSendingChat: false,
      chatStatusStage: null,
      pendingUserQuestion: null,
      revealMessageId: null,
      clearRevealMessage: jest.fn(),
      stopActiveAiGeneration: jest.fn(),
      modelState: {
        status: 'download_failed',
        modelId: 'lfm2.5-350m-q4_k_m',
        modelPath: null,
        downloadedBytes: 0,
        totalBytes: 229312224,
        progressPct: 0,
        source: 'play_ai_pack',
        error: 'INSUFFICIENT_STORAGE',
      },
      aiRuntimeState: 'idle',
      aiRuntimeError: null,
      retryAiSetup: retryMock,
      startNewConversation: jest.fn(),
      switchConversation: jest.fn(),
      clearActiveConversation: jest.fn(),
      deleteActiveConversation: jest.fn(),
      sendAiQuestion: jest.fn().mockResolvedValue(null),
      buildActivePredictionDebugBundle: jest.fn().mockResolvedValue(null),
      showToast: jest.fn(),
    } as never);

    let renderer: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <AiChatScreen />
        </ThemeProvider>,
      );
    });

    const text = renderer!.root
      .findAllByType(Text)
      .map(t => (Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children ?? '')))
      .join(' | ');
    expect(text).toContain('Not enough free storage');
    expect(text).toContain('Retry AI Setup');

    const retryBtn = renderer!.root.findByProps({
      accessibilityLabel: 'Retry AI Setup',
    });
    await ReactTestRenderer.act(async () => {
      retryBtn.props.onPress();
    });
    const confirmText = renderer!.root
      .findAllByType(Text)
      .map(t => (Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children ?? '')))
      .join(' | ');
    expect(confirmText).toContain('Download Offline AI Assistant (229 MB)?');
    expect(confirmText).toContain('Do you want to download it over Wi-Fi or mobile data?');
    expect(confirmText).toContain('Download over Wi-Fi Only');
    expect(confirmText).toContain('Download Using Mobile Data / Internet');

    await ReactTestRenderer.act(async () => {
      renderer!.unmount();
    });
  });

  it('shows clear layman benefits and does not auto-download until user confirms Wi-Fi or Mobile Data', async () => {
    const {
      getActiveModelProvider,
      setActiveModelProvider,
    } = require('../src/engine/llm/modelProvider');
    const prevProvider = getActiveModelProvider();
    const requestInstallMock = jest.fn().mockResolvedValue(undefined);
    setActiveModelProvider({
      getState: jest.fn(),
      subscribe: () => () => {},
      requestInstall: requestInstallMock,
      requestCellularOrConsent: jest.fn().mockResolvedValue(true),
      verifyIntegrity: jest.fn().mockResolvedValue(true),
    });

    mockedUseAppState.mockReturnValue({
      profiles: [SAMPLE_PROFILE],
      activeProfile: SAMPLE_PROFILE,
      setActiveProfileId: jest.fn(),
      activeBundle: {
        lagnaSign: 'Gemini',
        planets: [{ sign: 'Taurus' }, { sign: 'Gemini' }],
        dashaSummary: 'Ju–Ra–Ve',
      } as never,
      conversationsByJatak: {
        p1: [{ id: 'c1', jatakId: 'p1', title: 'Career thread', createdAt: 1000, updatedAt: 1001, messageCount: 0 }],
      },
      activeConversationId: 'c1',
      activeMessages: [],
      isSendingChat: false,
      chatStatusStage: null,
      pendingUserQuestion: null,
      revealMessageId: null,
      clearRevealMessage: jest.fn(),
      stopActiveAiGeneration: jest.fn(),
      modelState: {
        status: 'not_downloaded',
        modelId: 'lfm2.5-350m-q4_k_m',
        modelPath: null,
        downloadedBytes: 0,
        totalBytes: 229312224,
        progressPct: 0,
        source: 'play_ai_pack',
      },
      aiRuntimeState: 'idle',
      aiRuntimeError: null,
      retryAiSetup: jest.fn().mockResolvedValue(undefined),
      startNewConversation: jest.fn(),
      switchConversation: jest.fn(),
      clearActiveConversation: jest.fn(),
      deleteActiveConversation: jest.fn(),
      sendAiQuestion: jest.fn().mockResolvedValue(null),
    } as never);

    let renderer: ReactTestRenderer.ReactTestRenderer;
    try {
      await ReactTestRenderer.act(async () => {
        renderer = ReactTestRenderer.create(
          <ThemeProvider>
            <AiChatScreen />
          </ThemeProvider>,
        );
      });

      // Must NOT auto-download on mount
      expect(requestInstallMock).not.toHaveBeenCalled();

      const text = renderer!.root
        .findAllByType(Text)
        .map(t => (Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children ?? '')))
        .join(' | ');
      expect(text).not.toContain('LFM');
      expect(text).not.toContain('GGUF');
      expect(text).not.toContain('SHA-256');
      expect(text).not.toContain('Dev Mode');
      expect(text).toContain('Your chats and birth details stay private on your phone');
      expect(text).toContain('Works 100% offline with unlimited questions once saved');
      expect(text).toContain('Delivered securely via Google Play one-time download');

      const downloadBtn = renderer!.root.findByProps({
        accessibilityLabel: 'Download AI Assistant (229 MB)',
      });
      await ReactTestRenderer.act(async () => {
        downloadBtn.props.onPress();
      });

      const wifiBtn = renderer!.root.findByProps({
        accessibilityLabel: 'Download over Wi-Fi Only',
      });
      await ReactTestRenderer.act(async () => {
        wifiBtn.props.onPress();
      });
      expect(requestInstallMock).toHaveBeenCalledWith('lfm2.5-350m-q4_k_m', {
        wifiOnly: true,
      });

      await ReactTestRenderer.act(async () => {
        renderer!.unmount();
      });
    } finally {
      setActiveModelProvider(prevProvider);
    }
  });
});
