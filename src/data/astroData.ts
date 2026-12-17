// Pure classical Vedic astrological terminology and static metadata ONLY.
// ZERO mock planetary charts, sample profiles, mock dashas, or hardcoded horoscopes.

export {
  SIGNS,
  SIGN_ABBR,
  SIGN_LORDS as LORDS,
  PLANET_ABBR,
  HOUSE_MEANINGS,
  ALL_D1_TO_D60_ITEMS as VARGA_INFO,
} from './astroConstants';

export const AI_MODEL = {
  name: 'AstroChat Chart Assistant',
  version: 'On-Device Deterministic + Optional Proxy',
  sizeLabel: '0 MB extra (Offline Engine)',
  notes: 'Uses strictly PII-stripped astrological telemetry from your Swiss Ephemeris calculation bundle.',
};
