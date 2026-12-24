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

const QUESTION_TYPES = ['mcq', 'true_false', 'short_answer'];

function isValidQuestion(q: unknown): boolean {
  return (
    isObject(q) &&
    typeof q.id === 'string' &&
    typeof q.prompt === 'string' &&
    typeof q.type === 'string' &&
    QUESTION_TYPES.includes(q.type) &&
    (q.options === undefined || Array.isArray(q.options)) &&
    (q.subItems === undefined || Array.isArray(q.subItems))
  );
}

function isValidQuiz(q: unknown): boolean {
  return (
    isObject(q) &&
    typeof q.id === 'string' &&
    typeof q.title === 'string' &&
    Array.isArray(q.questions) &&
    q.questions.every(isValidQuestion)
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

  if (parsed.profile !== undefined && !isObject(parsed.profile)) {
    return { ok: false, error: 'Mục "profile" trong tệp sao lưu bị hỏng.' };
  }

  const arrayChecks: Array<[string, (item: unknown) => boolean]> = [
    ['quizzes', isValidQuiz],
    ['mistakes', (m) => isObject(m) && typeof m.id === 'string'],
    ['notes', isObject],
    ['flashcards', (f) => isObject(f) && typeof f.id === 'string'],
    ['scoreHistory', isObject],
    ['flaggedQuestions', (f) => isObject(f) && isObject(f.question) && typeof f.question.id === 'string'],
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
