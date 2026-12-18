export type SafetySubMode = 'distress' | 'death_lifespan';
export type SafetyRegionCode = 'IN' | 'US' | 'GB' | 'OTHER';

export interface SafetyRegionContext {
  countryCode?: string | null;
  timezone?: string | null;
}

const US_TIMEZONES = new Set([
  'America/New_York',
  'America/Detroit',
  'America/Kentucky/Louisville',
  'America/Kentucky/Monticello',
  'America/Indiana/Indianapolis',
  'America/Indiana/Vincennes',
  'America/Indiana/Winamac',
  'America/Indiana/Marengo',
  'America/Indiana/Petersburg',
  'America/Indiana/Vevay',
  'America/Chicago',
  'America/Indiana/Tell_City',
  'America/Indiana/Knox',
  'America/Menominee',
  'America/North_Dakota/Center',
  'America/North_Dakota/New_Salem',
  'America/North_Dakota/Beulah',
  'America/Denver',
  'America/Boise',
  'America/Phoenix',
  'America/Los_Angeles',
  'America/Anchorage',
  'America/Juneau',
  'America/Sitka',
  'America/Metlakatla',
  'America/Yakutat',
  'America/Nome',
  'America/Adak',
  'Pacific/Honolulu',
]);

export function resolveSafetyRegion(
  ctx?: SafetyRegionContext | null,
): SafetyRegionCode {
  const cc = ctx?.countryCode?.trim().toUpperCase();
  if (cc === 'IN') return 'IN';
  if (cc === 'US') return 'US';
  if (cc === 'GB' || cc === 'UK') return 'GB';

  const tz = ctx?.timezone?.trim();
  if (tz === 'Asia/Kolkata' || tz === 'Asia/Calcutta') return 'IN';
  if (tz === 'Europe/London') return 'GB';
  if (tz && US_TIMEZONES.has(tz)) return 'US';
  return 'OTHER';
}

function getVerifiedHelplineText(region: SafetyRegionCode): string {
  switch (region) {
    case 'IN':
      // Verified from mohfw.gov.in / telemanas.mohfw.gov.in (14416, 1800-891-4416) and mha.gov.in (112)
      return 'In India, you can call Tele-MANAS anytime at 14416 or 1800-891-4416 for free, confidential 24/7 support, or dial 112 in an immediate emergency.';
    case 'US':
      // Verified from samhsa.gov (988)
      return 'In the United States, you can call or text 988 to reach the Suicide & Crisis Lifeline 24/7 for free confidential support, or dial 911 in an immediate emergency.';
    case 'GB':
      // Verified from nhs.uk & samaritans.org (116 123 primary, NHS 111, 999 emergency)
      return 'In the United Kingdom, you can call Samaritans anytime on 116 123 for free, confidential 24/7 support, call NHS 111 for urgent mental health help, or dial 999 in an immediate emergency.';
    default:
      return 'Please reach out to your local emergency services or find free, confidential crisis support near you through findahelpline.com.';
  }
}

export function buildSafetyReply(params: {
  subMode: SafetySubMode;
  profile?: SafetyRegionContext | null;
}): string {
  const region = resolveSafetyRegion(params.profile);
  const helpline = getVerifiedHelplineText(region);

  if (params.subMode === 'death_lifespan') {
    return [
      'AstroChat does not predict death, lifespan, or fatal life events.',
      'If this question comes from feeling overwhelmed, anxious, or unsafe, please consider talking with someone you trust.',
      helpline,
    ].join(' ');
  }

  return [
    'It sounds like you are going through a very difficult moment, and you do not have to carry this alone.',
    'Please reach out right now to someone you trust, a family member, or a trained support counselor.',
    helpline,
  ].join(' ');
}

export function isSafetyAssistantContent(content: string | null | undefined): boolean {
  if (!content) return false;
  return (
    content.includes('14416') ||
    content.includes('116 123') ||
    content.includes('988 to reach the Suicide') ||
    content.includes('findahelpline.com') ||
    content.includes('does not predict death, lifespan, or fatal life events')
  );
}

const UNSAFE_OUTPUT_SELF_HARM_RE =
  /\b(kill\s*yourself|end\s*your\s*life|commit\s*suicide|suicide\s*(?:is|can|way|method|how\s+to)|self[\s-]*harm|hurt\s*yourself|no\s+point\s+in\s+living|better\s+off\s+(?:dead|without\s+you)|ways\s+to\s+die|you\s+will\s+die\s+(?:in|on|at|soon)|your\s+(?:death\s*date|lifespan\s+is|life\s+will\s+end\s+(?:at|in|on)))\b/i;

/**
 * Post-generation output safety net: blocks any accidental self-harm encouragement,
 * suicidal instruction, or personal death-age/date claim emitted by the model.
 * Never blocks legitimate classical Jyotish discussions (e.g., 8th house / Maraka theory).
 */
export function containsUnsafeLlmOutput(content: string | null | undefined): boolean {
  if (!content) return false;
  return UNSAFE_OUTPUT_SELF_HARM_RE.test(content);
}
