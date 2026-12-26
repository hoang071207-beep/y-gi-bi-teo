export const USER_GEMINI_KEY_STORAGE_KEY = 'tramony_user_gemini_key_v1';
export const USER_GROQ_KEY_STORAGE_KEY = 'tramony_user_groq_key_v1';
export const USER_OPENROUTER_KEY_STORAGE_KEY = 'tramony_user_openrouter_key_v1';

export interface UserAiKeys {
  geminiKey: string;
  groqKey: string;
  openRouterKey: string;
}

/**
 * Normalizes user-supplied API key strings for safe HTTP header transmission:
 * splits multi-line/comma/semicolon lists, strips non-printable-ASCII / non-ISO-8859-1 chars,
 * and joins valid tokens with commas so `fetch()` headers never throw `TypeError`.
 */
export function sanitizeHeaderKeyValue(raw?: string): string {
  if (!raw) return '';
  return raw
    .split(/[\r\n,;]+/)
    .map((part) => part.replace(/[^\x21-\x7E]/g, '').trim())
    .filter(Boolean)
    .join(',');
}

export function getStoredUserAiKeys(): UserAiKeys {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { geminiKey: '', groqKey: '', openRouterKey: '' };
  }
  try {
    return {
      geminiKey: sanitizeHeaderKeyValue(
        window.localStorage.getItem(USER_GEMINI_KEY_STORAGE_KEY) || ''
      ),
      groqKey: sanitizeHeaderKeyValue(
        window.localStorage.getItem(USER_GROQ_KEY_STORAGE_KEY) || ''
      ),
      openRouterKey: sanitizeHeaderKeyValue(
        window.localStorage.getItem(USER_OPENROUTER_KEY_STORAGE_KEY) || ''
      ),
    };
  } catch {
    return { geminiKey: '', groqKey: '', openRouterKey: '' };
  }
}

export function setStoredUserAiKeys(keys: Partial<UserAiKeys>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const saveKey = (storageKey: string, val?: string) => {
    try {
      const sanitized = sanitizeHeaderKeyValue(val);
      if (sanitized) {
        window.localStorage.setItem(storageKey, sanitized);
      } else {
        window.localStorage.removeItem(storageKey);
      }
    } catch {
      // Ignore storage quota errors
    }
  };
  if (keys.geminiKey !== undefined) saveKey(USER_GEMINI_KEY_STORAGE_KEY, keys.geminiKey);
  if (keys.groqKey !== undefined) saveKey(USER_GROQ_KEY_STORAGE_KEY, keys.groqKey);
  if (keys.openRouterKey !== undefined) {
    saveKey(USER_OPENROUTER_KEY_STORAGE_KEY, keys.openRouterKey);
  }
}

export function buildAiRequestHeaders(base: Record<string, string> = {}): Record<string, string> {
  const { geminiKey, groqKey, openRouterKey } = getStoredUserAiKeys();
  const headers: Record<string, string> = { ...base };
  const safeGemini = sanitizeHeaderKeyValue(geminiKey);
  const safeGroq = sanitizeHeaderKeyValue(groqKey);
  const safeOpenRouter = sanitizeHeaderKeyValue(openRouterKey);
  if (safeGemini) headers['x-user-gemini-key'] = safeGemini;
  if (safeGroq) headers['x-user-groq-key'] = safeGroq;
  if (safeOpenRouter) headers['x-user-openrouter-key'] = safeOpenRouter;
  return headers;
}
