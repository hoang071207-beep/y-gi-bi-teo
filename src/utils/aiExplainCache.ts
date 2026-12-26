import type { QuizQuestion } from '../types/study';

export const AI_EXPLAIN_CACHE_KEY = 'tramony_ai_explain_cache_v1';
const MAX_LOCAL_CACHE_ENTRIES = 500;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): StorageLike | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  return window.localStorage;
}

function normalizeText(value?: string): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function buildQuestionExplainKeys(
  question: Pick<QuizQuestion, 'id' | 'subject' | 'prompt'> &
    Partial<Pick<QuizQuestion, 'passage'>>,
  correctAnswerSummary?: string
): { idKey: string; contentKey: string } {
  const idKey = `id:${question.id}`;
  const passagePart = normalizeText(question.passage).slice(0, 200);
  const contentKey = `fp:${normalizeText(question.subject)}|${normalizeText(
    question.prompt
  )}|${normalizeText(correctAnswerSummary)}${passagePart ? `|${passagePart}` : ''}`;
  return { idKey, contentKey };
}

function readCacheMap(storage: StorageLike | null): Record<string, string> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(AI_EXPLAIN_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, string>;
  } catch {
    return {};
  }
}

export function getCachedAiExplanation(
  question: Pick<QuizQuestion, 'id' | 'subject' | 'prompt' | 'explanation'> &
    Partial<Pick<QuizQuestion, 'passage'>>,
  correctAnswerSummary?: string,
  storage: StorageLike | null = defaultStorage()
): string | undefined {
  if (question.explanation?.trim()) {
    return question.explanation.trim();
  }
  const map = readCacheMap(storage);
  const { idKey, contentKey } = buildQuestionExplainKeys(
    question,
    correctAnswerSummary
  );
  return map[contentKey] ?? map[idKey];
}

export function setCachedAiExplanation(
  question: Pick<QuizQuestion, 'id' | 'subject' | 'prompt'> &
    Partial<Pick<QuizQuestion, 'passage'>>,
  correctAnswerSummary: string | undefined,
  explanation: string,
  storage: StorageLike | null = defaultStorage()
): void {
  const trimmed = explanation.trim();
  if (!storage || !trimmed) return;

  const map = readCacheMap(storage);
  const { idKey, contentKey } = buildQuestionExplainKeys(
    question,
    correctAnswerSummary
  );
  map[idKey] = trimmed;
  map[contentKey] = trimmed;

  const keys = Object.keys(map);
  if (keys.length > MAX_LOCAL_CACHE_ENTRIES) {
    const excess = keys.length - MAX_LOCAL_CACHE_ENTRIES;
    for (let i = 0; i < excess; i++) {
      delete map[keys[i]];
    }
  }

  try {
    storage.setItem(AI_EXPLAIN_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota exceeded on private browsing Safari
  }
}
