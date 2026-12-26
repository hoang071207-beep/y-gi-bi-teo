import type {
  FlaggedQuestionItem,
  MistakeCase,
  MistakeDiagnosis,
  QuizQuestion,
  Subject,
} from '../types/study';

const REVIEW_INTERVAL_HOURS = [24, 72, 168]; // 1 -> 3 -> 7 days
export const GRADUATION_STREAK = 3;

export function normalizePromptKey(
  q: Pick<QuizQuestion, 'subject' | 'prompt'> & Partial<Pick<QuizQuestion, 'passage'>>
): string {
  const base = `${q.subject}|${q.prompt.trim().toLowerCase().replace(/\s+/g, ' ')}`;
  const passageSnippet = q.passage?.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 140);
  return passageSnippet ? `${base}|${passageSnippet}` : base;
}

export function createMistakeCase(params: {
  question: QuizQuestion;
  userAnswerSummary: string;
  diagnosis: MistakeDiagnosis;
  note?: string;
  now?: Date;
}): MistakeCase {
  const now = params.now ?? new Date();
  const nextReview = new Date(now.getTime() + REVIEW_INTERVAL_HOURS[0] * 3600 * 1000);
  return {
    id: `case-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    question: params.question,
    userAnswerSummary: params.userAnswerSummary,
    diagnosis: params.diagnosis,
    note: params.note?.trim() ?? '',
    consecutiveCorrect: 0,
    status: 'Đang điều trị',
    createdAt: now.toISOString(),
    nextReviewAt: nextReview.toISOString(),
  };
}

export function upsertMistakeCase(
  existing: MistakeCase[],
  params: {
    question: QuizQuestion;
    userAnswerSummary: string;
    diagnosis: MistakeDiagnosis;
    note?: string;
    now?: Date;
    /** Keep existing healing streak/status/schedule when editing metadata on an already-saved case. */
    preserveProgress?: boolean;
  }
): MistakeCase[] {
  const now = params.now ?? new Date();
  const targetKey = normalizePromptKey(params.question);
  const matchIdx = existing.findIndex(
    (m) => m.question.id === params.question.id || normalizePromptKey(m.question) === targetKey
  );

  if (matchIdx === -1) {
    return [createMistakeCase(params), ...existing];
  }

  const nextReviewAt = new Date(
    now.getTime() + REVIEW_INTERVAL_HOURS[0] * 3600 * 1000
  ).toISOString();

  return existing.map((m, idx) =>
    idx === matchIdx
      ? {
          ...m,
          question: {
            ...params.question,
            explanation: params.question.explanation?.trim() || m.question.explanation,
          },
          userAnswerSummary: params.userAnswerSummary,
          diagnosis: params.diagnosis,
          note: params.note !== undefined ? params.note.trim() : m.note,
          consecutiveCorrect: params.preserveProgress ? m.consecutiveCorrect : 0,
          status: params.preserveProgress ? m.status : 'Đang điều trị',
          nextReviewAt: params.preserveProgress ? m.nextReviewAt : nextReviewAt,
        }
      : m
  );
}

export function recordMistakeReview(
  mistake: MistakeCase,
  passed: boolean,
  now: Date = new Date()
): MistakeCase {
  const nextStreak = passed
    ? Math.min(GRADUATION_STREAK, mistake.consecutiveCorrect + 1)
    : 0;
  const graduated = nextStreak >= GRADUATION_STREAK;
  const intervalHours =
    REVIEW_INTERVAL_HOURS[Math.min(nextStreak, REVIEW_INTERVAL_HOURS.length - 1)];
  const nextReviewAt = new Date(now.getTime() + intervalHours * 3600 * 1000).toISOString();

  return {
    ...mistake,
    consecutiveCorrect: nextStreak,
    status: graduated ? 'Đã xuất viện' : 'Đang điều trị',
    lastReviewedAt: now.toISOString(),
    nextReviewAt,
  };
}

export function isCaseDue(mistake: MistakeCase, now: Date = new Date()): boolean {
  if (mistake.status === 'Đã xuất viện') return false;
  return new Date(mistake.nextReviewAt).getTime() <= now.getTime();
}

export function filterMistakeCases(
  cases: MistakeCase[],
  filters: {
    subject: Subject | 'Tất cả';
    status: 'Tất cả' | 'Đang điều trị' | 'Đã xuất viện';
    searchQuery?: string;
  }
): MistakeCase[] {
  const q = (filters.searchQuery ?? '').trim().toLowerCase();
  return cases.filter((item) => {
    if (filters.subject !== 'Tất cả' && item.question.subject !== filters.subject) {
      return false;
    }
    if (filters.status !== 'Tất cả' && item.status !== filters.status) {
      return false;
    }
    if (q) {
      const hay = `${item.question.prompt} ${item.question.passage ?? ''} ${item.note} ${item.diagnosis}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function getClinicStats(cases: MistakeCase[], now: Date = new Date()) {
  const active = cases.filter((c) => c.status === 'Đang điều trị');
  const graduated = cases.filter((c) => c.status === 'Đã xuất viện');
  const due = active.filter((c) => isCaseDue(c, now));
  return {
    total: cases.length,
    activeCount: active.length,
    graduatedCount: graduated.length,
    dueCount: due.length,
  };
}

export interface QuickClinicSelection {
  questions: QuizQuestion[];
  dueCount: number;
  flaggedCount: number;
  otherActiveCount: number;
}

/**
 * Selects up to 5 or 10 questions for a quick mobile clinic session,
 * prioritizing due mistake cases first, then flagged uncertain questions,
 * then other active mistake cases not yet due.
 */
export function selectQuickClinicQuestions(params: {
  mistakes: MistakeCase[];
  flaggedQuestions: FlaggedQuestionItem[];
  limit: 5 | 10;
  subjectFilter?: Subject | 'Tất cả';
  now?: Date;
}): QuickClinicSelection {
  const {
    mistakes,
    flaggedQuestions,
    limit,
    subjectFilter = 'Tất cả',
    now = new Date(),
  } = params;

  const matchesSubject = (q: QuizQuestion) =>
    subjectFilter === 'Tất cả' || q.subject === subjectFilter;

  const flaggedIdSet = new Set(flaggedQuestions.map((f) => f.question.id));
  const selectedIds = new Set<string>();
  const questions: QuizQuestion[] = [];
  let dueCount = 0;
  let flaggedCount = 0;
  let otherActiveCount = 0;

  const activeCases = mistakes.filter(
    (m) => m.status === 'Đang điều trị' && matchesSubject(m.question)
  );

  const dueCases = activeCases
    .filter((m) => isCaseDue(m, now))
    .sort((a, b) => {
      const aFlag = flaggedIdSet.has(a.question.id) ? 0 : 1;
      const bFlag = flaggedIdSet.has(b.question.id) ? 0 : 1;
      if (aFlag !== bFlag) return aFlag - bFlag;
      return new Date(a.nextReviewAt).getTime() - new Date(b.nextReviewAt).getTime();
    });

  for (const item of dueCases) {
    if (questions.length >= limit) break;
    if (selectedIds.has(item.question.id)) continue;
    selectedIds.add(item.question.id);
    questions.push(item.question);
    dueCount += 1;
  }

  const sortedFlagged = [...flaggedQuestions]
    .filter((f) => matchesSubject(f.question))
    .sort(
      (a, b) =>
        new Date(b.flaggedAt).getTime() - new Date(a.flaggedAt).getTime()
    );

  for (const item of sortedFlagged) {
    if (questions.length >= limit) break;
    if (selectedIds.has(item.question.id)) continue;
    selectedIds.add(item.question.id);
    questions.push(item.question);
    flaggedCount += 1;
  }

  const upcomingCases = activeCases
    .filter((m) => !isCaseDue(m, now))
    .sort(
      (a, b) =>
        new Date(a.nextReviewAt).getTime() - new Date(b.nextReviewAt).getTime()
    );

  for (const item of upcomingCases) {
    if (questions.length >= limit) break;
    if (selectedIds.has(item.question.id)) continue;
    selectedIds.add(item.question.id);
    questions.push(item.question);
    otherActiveCount += 1;
  }

  return {
    questions,
    dueCount,
    flaggedCount,
    otherActiveCount,
  };
}
