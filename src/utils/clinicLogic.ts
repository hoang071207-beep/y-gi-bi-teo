import type {
  MistakeCase,
  MistakeDiagnosis,
  QuizQuestion,
  Subject,
} from '../types/study';

const REVIEW_INTERVAL_HOURS = [24, 72, 168]; // 1 ngày -> 3 ngày -> 7 ngày
export const GRADUATION_STREAK = 3;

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

export function recordMistakeReview(
  mistake: MistakeCase,
  passed: boolean,
  now: Date = new Date()
): MistakeCase {
  const nextStreak = passed ? mistake.consecutiveCorrect + 1 : 0;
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

export function formatNextReviewStatus(
  mistake: MistakeCase,
  now: Date = new Date()
): string {
  if (mistake.status === 'Đã xuất viện') return 'Đã thuộc vững (xuất viện)';
  const diffMs = new Date(mistake.nextReviewAt).getTime() - now.getTime();
  if (diffMs <= 0) return 'Đến hạn ôn hôm nay';
  const days = Math.ceil(diffMs / (24 * 3600 * 1000));
  return `Nhắc lại sau ${days} ngày`;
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
      const hay = `${item.question.prompt} ${item.note} ${item.diagnosis}`.toLowerCase();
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
