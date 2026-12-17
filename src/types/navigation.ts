import {
  AnalysisSubTab,
  HoroscopePeriod,
  KundliDetailTab,
} from './astro';

export type KundliStackParamList = {
  Profiles: undefined;
  ProfileForm: {
    mode: 'create' | 'edit';
    profileId?: string;
  };
  LocationSearch: {
    target: 'profileForm' | 'milan1' | 'milan2';
  };
  KundliDetail: {
    profileId?: string;
    initialTab?: KundliDetailTab;
    initialSub?: AnalysisSubTab;
    showUpcoming?: boolean;
    showHouses?: boolean;
  };
};

export type AiStackParamList = {
  AiEntry: undefined;
  AiSetup: undefined;
  AiDownload: undefined;
  AiReady: undefined;
  AiUnsupported: undefined;
  AiPickProfile: undefined;
  AiChat: undefined;
};

export type MilanStackParamList = {
  MilanSetup: undefined;
  MilanLocationSearch: {
    target: 'milan1' | 'milan2';
  };
  MilanResult: undefined;
  KootaDetail: {
    kootaId: string;
  };
  Observations: undefined;
};

export type HoroscopeStackParamList = {
  HoroscopeHome: undefined;
  HoroPickProfile: undefined;
  HoroCategory: {
    categoryId: string;
    period: HoroscopePeriod;
  };
  Notifications: undefined;
  Preferences: undefined;
};

export type RootTabParamList = {
  KundliTab: undefined;
  AiTab: undefined;
  MilanTab: undefined;
  HoroscopeTab: undefined;
};
