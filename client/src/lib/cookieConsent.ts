export interface CookieConsentPreferences {
  version: number;
  essential: true;
  analytics: boolean;
  updatedAt: string;
}

const STORAGE_KEY = 'cim_cookie_consent_v1';
export const COOKIE_CONSENT_UPDATED_EVENT = 'cim:cookie-consent-updated';
export const OPEN_COOKIE_SETTINGS_EVENT = 'cim:open-cookie-settings';

export function getCookieConsent(): CookieConsentPreferences | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CookieConsentPreferences>;
    if (typeof parsed.analytics !== 'boolean' || !parsed.updatedAt) {
      return null;
    }
    return {
      version: Number(parsed.version ?? 1),
      essential: true,
      analytics: parsed.analytics,
      updatedAt: String(parsed.updatedAt),
    };
  } catch {
    return null;
  }
}

export function saveCookieConsent(analytics: boolean): CookieConsentPreferences {
  const prefs: CookieConsentPreferences = {
    version: 1,
    essential: true,
    analytics,
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / private mode errors
  }
  window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_UPDATED_EVENT, { detail: prefs }));
  return prefs;
}

export function openCookieSettings(): void {
  window.dispatchEvent(new CustomEvent(OPEN_COOKIE_SETTINGS_EVENT));
}
