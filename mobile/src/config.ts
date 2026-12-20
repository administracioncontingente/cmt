import Constants from 'expo-constants';

const DEFAULT_PORTAL_URL = 'https://cmt-agsch.vercel.app';

const rawEnvUrl = process.env.EXPO_PUBLIC_PORTAL_URL;
const rawExtraUrl = (Constants.expoConfig?.extra as { portalUrl?: string } | undefined)
  ?.portalUrl;

export const PORTAL_BASE_URL = (rawEnvUrl || rawExtraUrl || DEFAULT_PORTAL_URL)
  .trim()
  .replace(/\/+$/, '');

export const PORTAL_ENTRY_URL = `${PORTAL_BASE_URL}/portal`;

export const PORTAL_ORIGIN = (() => {
  try {
    return new URL(PORTAL_BASE_URL).origin;
  } catch {
    return DEFAULT_PORTAL_URL;
  }
})();

export const BACKGROUND_LOCATION_TASK = 'AGSCH_BACKGROUND_LOCATION_NOTIFICATION';
export const LOCATION_CHANNEL_ID = 'location-requests';

/**
 * Validates that a WebView event URL belongs to the trusted Portal origin.
 */
export function isTrustedPortalUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.origin === PORTAL_ORIGIN;
  } catch {
    return false;
  }
}
