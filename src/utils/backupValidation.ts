export interface BackupPayload {
  profile?: Record<string, unknown>;
  quizzes?: unknown[];
  mistakes?: unknown[];
  notes?: unknown[];
  flashcards?: unknown[];
  scoreHistory?: unknown[];
  flaggedQuestions?: unknown[];
}

export type BackupValidation =
  | { ok: true; data: BackupPayload }
  | { ok: false; error: string };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isFiniteNumber = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

const QUESTION_TYPES = ['mcq', 'true_false', 'short_answer'];
const OPTION_LABELS = ['A', 'B', 'C', 'D'];
const SUB_ITEM_LABELS = ['a', 'b', 'c', 'd'];
const SUBJECTS = ['Sinh học', 'Hóa học', 'Toán học', 'Tiếng Anh', 'Khác'];
const CLINIC_STATUSES = ['Đang điều trị', 'Đã xuất viện'];

function isValidOption(o: unknown): boolean {
  return (
    isObject(o) &&
    typeof o.label === 'string' &&
    OPTION_LABELS.includes(o.label) &&
    typeof o.text === 'string'
  );
}

function isValidSubItem(s: unknown): boolean {
  return (
    isObject(s) &&
    typeof s.label === 'string' &&
    SUB_ITEM_LABELS.includes(s.label) &&
    typeof s.text === 'string' &&
    typeof s.isTrue === 'boolean'
  );
}

function isValidQuestion(q: unknown): boolean {
  return (
    isObject(q) &&
    typeof q.id === 'string' &&
    typeof q.prompt === 'string' &&
    typeof q.type === 'string' &&
    QUESTION_TYPES.includes(q.type) &&
    (q.subject === undefined || (typeof q.subject === 'string' && SUBJECTS.includes(q.subject))) &&
    (q.correctOption === undefined ||
      (typeof q.correctOption === 'string' && OPTION_LABELS.includes(q.correctOption))) &&
    (q.correctAnswerText === undefined || typeof q.correctAnswerText === 'string') &&
    (q.explanation === undefined || typeof q.explanation === 'string') &&
    (q.passage === undefined || typeof q.passage === 'string') &&
    (q.passageTitle === undefined || typeof q.passageTitle === 'string') &&
    (q.options === undefined || (Array.isArray(q.options) && q.options.every(isValidOption))) &&
    (q.subItems === undefined || (Array.isArray(q.subItems) && q.subItems.every(isValidSubItem)))
  );
}

function isValidQuiz(q: unknown): boolean {
  return (
    isObject(q) &&
    typeof q.id === 'string' &&
    typeof q.title === 'string' &&
    isFiniteNumber(q.durationMinutes) &&
    q.durationMinutes > 0 &&
    Array.isArray(q.questions) &&
    q.questions.every(isValidQuestion)
  );
}

function isValidProfile(p: unknown): boolean {
  if (!isObject(p)) return false;
  if (p.studentName !== undefined && typeof p.studentName !== 'string') return false;
  if (p.targetSchool !== undefined && typeof p.targetSchool !== 'string') return false;
  if (p.examDate !== undefined && typeof p.examDate !== 'string') return false;
  if (p.targetScore !== undefined && (!isFiniteNumber(p.targetScore) || p.targetScore < 0)) {
    return false;
  }
  if (
    p.completedShifts !== undefined &&
    (!isFiniteNumber(p.completedShifts) || p.completedShifts < 0)
  ) {
    return false;
  }
  if (
    p.totalFocusMinutes !== undefined &&
    (!isFiniteNumber(p.totalFocusMinutes) || p.totalFocusMinutes < 0)
  ) {
    return false;
  }
  return true;
}

function isValidMistake(m: unknown): boolean {
  return (
    isObject(m) &&
    typeof m.id === 'string' &&
    isValidQuestion(m.question) &&
    (m.userAnswerSummary === undefined || typeof m.userAnswerSummary === 'string') &&
    (m.diagnosis === undefined || typeof m.diagnosis === 'string') &&
    (m.note === undefined || typeof m.note === 'string') &&
    (m.consecutiveCorrect === undefined ||
      (isFiniteNumber(m.consecutiveCorrect) && m.consecutiveCorrect >= 0)) &&
    (m.status === undefined ||
      (typeof m.status === 'string' && CLINIC_STATUSES.includes(m.status))) &&
    (m.nextReviewAt === undefined || typeof m.nextReviewAt === 'string')
  );
}

function isValidNote(n: unknown): boolean {
  return (
    isObject(n) &&
    typeof n.id === 'string' &&
    typeof n.text === 'string' &&
    (n.author === undefined || typeof n.author === 'string') &&
    (n.category === undefined || typeof n.category === 'string') &&
    (n.createdAt === undefined || typeof n.createdAt === 'string')
  );
}

function isValidFlashcard(f: unknown): boolean {
  return (
    isObject(f) &&
    typeof f.id === 'string' &&
    typeof f.front === 'string' &&
    typeof f.back === 'string' &&
    (f.subject === undefined || (typeof f.subject === 'string' && SUBJECTS.includes(f.subject))) &&
    (f.mastered === undefined || typeof f.mastered === 'boolean')
  );
}

function isValidQuestionStat(s: unknown): boolean {
  return (
    isObject(s) &&
    typeof s.questionId === 'string' &&
    typeof s.subject === 'string' &&
    typeof s.type === 'string' &&
    QUESTION_TYPES.includes(s.type) &&
    isFiniteNumber(s.earnedPoints) &&
    isFiniteNumber(s.maxPoints) &&
    typeof s.isFullyCorrect === 'boolean'
  );
}

function isValidScoreHistory(e: unknown): boolean {
  return (
    isObject(e) &&
    typeof e.id === 'string' &&
    typeof e.quizId === 'string' &&
    typeof e.quizTitle === 'string' &&
    typeof e.subject === 'string' &&
    isFiniteNumber(e.scoreOutOfTen) &&
    isFiniteNumber(e.correctCount) &&
    isFiniteNumber(e.totalCount) &&
    isFiniteNumber(e.elapsedSeconds) &&
    typeof e.submittedAt === 'string' &&
    (e.questionStats === undefined ||
      (Array.isArray(e.questionStats) && e.questionStats.every(isValidQuestionStat)))
  );
}

function isValidFlaggedQuestion(f: unknown): boolean {
  return (
    isObject(f) &&
    isValidQuestion(f.question) &&
    (f.flaggedAt === undefined || typeof f.flaggedAt === 'string') &&
    (f.quizTitle === undefined || typeof f.quizTitle === 'string')
  );
}

/** Validates a parsed backup file before it overwrites any app state. */
export function validateBackupPayload(parsed: unknown): BackupValidation {
  if (!isObject(parsed)) {
    return { ok: false, error: 'Tệp không phải là bản sao lưu hợp lệ (cần là một đối tượng JSON).' };
  }

  const knownKeys = ['profile', 'quizzes', 'mistakes', 'notes', 'flashcards', 'scoreHistory', 'flaggedQuestions'];
  if (!knownKeys.some((k) => parsed[k] !== undefined)) {
    return { ok: false, error: 'Tệp JSON không chứa dữ liệu Trạm Ôn Y nào (thiếu quizzes, mistakes, flashcards...).' };
  }

  if (parsed.profile !== undefined && !isValidProfile(parsed.profile)) {
    return { ok: false, error: 'Mục "profile" trong tệp sao lưu có trường không hợp lệ.' };
  }

  const arrayChecks: Array<[string, (item: unknown) => boolean]> = [
    ['quizzes', isValidQuiz],
    ['mistakes', isValidMistake],
    ['notes', isValidNote],
    ['flashcards', isValidFlashcard],
    ['scoreHistory', isValidScoreHistory],
    ['flaggedQuestions', isValidFlaggedQuestion],
  ];

  for (const [key, check] of arrayChecks) {
    const value = parsed[key];
    if (value === undefined) continue;
    if (!Array.isArray(value)) {
      return { ok: false, error: `Mục "${key}" trong tệp sao lưu phải là danh sách.` };
    }
    const badIndex = value.findIndex((item) => !check(item));
    if (badIndex !== -1) {
      return { ok: false, error: `Mục "${key}" có phần tử số ${badIndex + 1} bị hỏng nên không thể khôi phục.` };
    }
  }

  return { ok: true, data: parsed as BackupPayload };
}
