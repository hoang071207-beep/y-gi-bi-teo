export const USER_GEMINI_KEY_STORAGE_KEY = 'tramony_user_gemini_key_v1';
export const USER_GROQ_KEY_STORAGE_KEY = 'tramony_user_groq_key_v1';
export const USER_OPENROUTER_KEY_STORAGE_KEY = 'tramony_user_openrouter_key_v1';

export interface UserAiKeys {
  geminiKey: string;
  groqKey: string;
  openRouterKey: string;
}

export function getStoredUserAiKeys(): UserAiKeys {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { geminiKey: '', groqKey: '', openRouterKey: '' };
  }
  try {
    return {
      geminiKey: (window.localStorage.getItem(USER_GEMINI_KEY_STORAGE_KEY) || '').trim(),
      groqKey: (window.localStorage.getItem(USER_GROQ_KEY_STORAGE_KEY) || '').trim(),
      openRouterKey: (
        window.localStorage.getItem(USER_OPENROUTER_KEY_STORAGE_KEY) || ''
      ).trim(),
    };
  } catch {
    return { geminiKey: '', groqKey: '', openRouterKey: '' };
  }
}

export function setStoredUserAiKeys(keys: Partial<UserAiKeys>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const saveKey = (storageKey: string, val?: string) => {
    try {
      const trimmed = (val ?? '').trim();
      if (trimmed) {
        window.localStorage.setItem(storageKey, trimmed);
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
  if (geminiKey) headers['x-user-gemini-key'] = geminiKey;
  if (groqKey) headers['x-user-groq-key'] = groqKey;
  if (openRouterKey) headers['x-user-openrouter-key'] = openRouterKey;
  return headers;
}
