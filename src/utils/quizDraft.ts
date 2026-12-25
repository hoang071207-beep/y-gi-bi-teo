import type {
  OptionLabel,
  QuestionGradeResult,
  QuizQuestion,
  UserAnswer,
} from '../types/study';
import { isQuestionAnswered } from './quizScoring';

export type QuizStudyMode = 'exam' | 'practice';
export type ReviewFilterMode = 'all' | 'wrong' | 'flagged' | 'unexplained';
export type TimerUrgency = 'normal' | 'warning' | 'critical';

export interface QuizDraftState {
  quizId: string;
  answers: Record<string, UserAnswer>;
  currentIndex: number;
  secondsLeft: number;
  elapsedSeconds: number;
  studyMode: QuizStudyMode;
  checkedQuestionIds: string[];
  updatedAt: string;
}

export const QUIZ_DRAFT_STORAGE_KEY = 'tramony_quiz_draft_v1';
const DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function resolveStorage(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function saveQuizDraft(
  draft: QuizDraftState,
  storage?: StorageLike
): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    store.setItem(QUIZ_DRAFT_STORAGE_KEY, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function loadAnyQuizDraft(
  storage?: StorageLike,
  nowMs: number = Date.now()
): QuizDraftState | null {
  const store = resolveStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(QUIZ_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<QuizDraftState>;
    if (
      !parsed ||
      typeof parsed.quizId !== 'string' ||
      !parsed.quizId.trim() ||
      typeof parsed.answers !== 'object' ||
      parsed.answers === null
    ) {
      return null;
    }
    const updatedTs = parsed.updatedAt ? Date.parse(parsed.updatedAt) : NaN;
    if (Number.isFinite(updatedTs) && nowMs - updatedTs > DRAFT_MAX_AGE_MS) {
      store.removeItem(QUIZ_DRAFT_STORAGE_KEY);
      return null;
    }
    return {
      quizId: parsed.quizId,
      answers: parsed.answers as Record<string, UserAnswer>,
      currentIndex:
        typeof parsed.currentIndex === 'number' && parsed.currentIndex >= 0
          ? Math.floor(parsed.currentIndex)
          : 0,
      secondsLeft:
        typeof parsed.secondsLeft === 'number' && parsed.secondsLeft >= 0
          ? Math.floor(parsed.secondsLeft)
          : 0,
      elapsedSeconds:
        typeof parsed.elapsedSeconds === 'number' && parsed.elapsedSeconds >= 0
          ? Math.floor(parsed.elapsedSeconds)
          : 0,
      studyMode: parsed.studyMode === 'practice' ? 'practice' : 'exam',
      checkedQuestionIds: Array.isArray(parsed.checkedQuestionIds)
        ? parsed.checkedQuestionIds.filter((id): id is string => typeof id === 'string')
        : [],
      updatedAt:
        typeof parsed.updatedAt === 'string'
          ? parsed.updatedAt
          : new Date(nowMs).toISOString(),
    };
  } catch {
    return null;
  }
}

export function loadQuizDraft(
  quizId: string,
  storage?: StorageLike,
  nowMs: number = Date.now()
): QuizDraftState | null {
  const draft = loadAnyQuizDraft(storage, nowMs);
  if (!draft || draft.quizId !== quizId) return null;
  return draft;
}

export function clearQuizDraft(quizId?: string, storage?: StorageLike): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    if (quizId) {
      const raw = store.getItem(QUIZ_DRAFT_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<QuizDraftState>;
      if (typeof parsed?.quizId === 'string' && parsed.quizId !== quizId) return;
    }
    store.removeItem(QUIZ_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export interface SubmitWarningSummary {
  totalCount: number;
  answeredCount: number;
  unansweredCount: number;
  flaggedCount: number;
  firstUnansweredIndex: number;
}

export function getSubmitWarningSummary(
  questions: QuizQuestion[],
  answers: Record<string, UserAnswer>,
  flaggedIds: ReadonlySet<string>
): SubmitWarningSummary {
  let answeredCount = 0;
  let flaggedCount = 0;
  let firstUnansweredIndex = -1;

  questions.forEach((q, idx) => {
    const answered = isQuestionAnswered(q, answers[q.id]);
    if (answered) {
      answeredCount += 1;
    } else if (firstUnansweredIndex === -1) {
      firstUnansweredIndex = idx;
    }
    if (flaggedIds.has(q.id)) {
      flaggedCount += 1;
    }
  });

  return {
    totalCount: questions.length,
    answeredCount,
    unansweredCount: Math.max(0, questions.length - answeredCount),
    flaggedCount,
    firstUnansweredIndex,
  };
}

export function getTimerUrgency(
  secondsLeft: number,
  totalDurationSeconds: number
): TimerUrgency {
  if (secondsLeft <= 60) return 'critical';
  const warningThreshold = Math.min(180, Math.max(61, Math.round(totalDurationSeconds * 0.2)));
  if (secondsLeft <= warningThreshold) return 'warning';
  return 'normal';
}

export function mapKeyToMcqOption(key: string): OptionLabel | null {
  const norm = key.trim().toUpperCase();
  if (norm === 'A' || norm === '1') return 'A';
  if (norm === 'B' || norm === '2') return 'B';
  if (norm === 'C' || norm === '3') return 'C';
  if (norm === 'D' || norm === '4') return 'D';
  return null;
}

export interface ReviewFilterCounts {
  all: number;
  wrong: number;
  flagged: number;
  unexplained: number;
}

export function computeReviewFilterCounts(
  questions: QuizQuestion[],
  questionResults: Record<string, QuestionGradeResult>,
  flaggedIds: ReadonlySet<string>,
  aiExplanations: Record<string, string>
): ReviewFilterCounts {
  let wrong = 0;
  let flagged = 0;
  let unexplained = 0;

  for (const q of questions) {
    const res = questionResults[q.id];
    if (res && !res.isFullyCorrect) wrong += 1;
    if (flaggedIds.has(q.id)) flagged += 1;
    if (!q.explanation?.trim() && !aiExplanations[q.id]?.trim()) unexplained += 1;
  }

  return {
    all: questions.length,
    wrong,
    flagged,
    unexplained,
  };
}

export function filterReviewQuestions(
  questions: QuizQuestion[],
  questionResults: Record<string, QuestionGradeResult>,
  flaggedIds: ReadonlySet<string>,
  aiExplanations: Record<string, string>,
  filter: ReviewFilterMode
): Array<{ question: QuizQuestion; originalIndex: number }> {
  const result: Array<{ question: QuizQuestion; originalIndex: number }> = [];
  questions.forEach((question, originalIndex) => {
    const qRes = questionResults[question.id];
    if (filter === 'wrong' && (!qRes || qRes.isFullyCorrect)) return;
    if (filter === 'flagged' && !flaggedIds.has(question.id)) return;
    if (
      filter === 'unexplained' &&
      (Boolean(question.explanation?.trim()) || Boolean(aiExplanations[question.id]?.trim()))
    ) {
      return;
    }
    result.push({ question, originalIndex });
  });
  return result;
}
