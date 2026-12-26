import type {
  McqOption,
  OptionLabel,
  QuestionGradeResult,
  QuizAttemptResult,
  QuizPack,
  QuizQuestion,
  SubItemLabel,
  UserAnswer,
} from '../types/study';

export type ScoringMode = 'thpt_2025' | 'uniform';

const LABELS: OptionLabel[] = ['A', 'B', 'C', 'D'];

const NUMERIC_UNIT_SUFFIX_REGEX =
  /^(-?\d+(?:[.,]\d+)*)(?:gam|mol\/l|mol|lít|lit|ml|nm|mm|cm|dm|km|kg|mg|kj|atm|hz|m\/s|°c|phút|giây|độ|g|l|m|s|h|%)$/i;

function stripNumericUnitSuffix(cleaned: string): string {
  return cleaned.replace(NUMERIC_UNIT_SUFFIX_REGEX, '$1');
}

/**
 * Possible numeric readings of an already cleaned (lowercase, no spaces, units stripped) token.
 * A single group of exactly 3 digits after a separator ("1.000", "1,500") is ambiguous
 * (thousands vs decimal), unless the integer part starts with 0 ("0,125" is always decimal).
 */
function numericCandidates(cleaned: string): number[] {
  const out: number[] = [];
  const push = (text: string) => {
    if (!/^-?\d+(\.\d+)?$/.test(text)) return;
    const n = Number(text);
    if (!Number.isNaN(n)) out.push(n);
  };
  // Support fractions used in HSA/TSA/THPT short answers (e.g. "-3/4" -> -0.75, "1/2" -> 0.5)
  const fracMatch = cleaned.match(/^(-?\d+(?:[.,]\d+)?)\/(-?\d+(?:[.,]\d+)?)$/);
  if (fracMatch) {
    const num = Number(fracMatch[1].replace(/,/g, '.'));
    const den = Number(fracMatch[2].replace(/,/g, '.'));
    if (Number.isFinite(num) && Number.isFinite(den) && den !== 0) {
      out.push(num / den);
    }
    return out;
  }
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(cleaned)) {
    const intPart = cleaned.replace(/^-/, '').split(/[.,]/)[0];
    const groups = cleaned.split(/[.,]/).length - 1;
    if (intPart.startsWith('0')) {
      push(cleaned.replace(/,/g, '.'));
    } else {
      push(cleaned.replace(/[.,]/g, ''));
      if (groups === 1) push(cleaned.replace(/,/g, '.'));
    }
  } else {
    push(cleaned.replace(/,/g, '.'));
  }
  return out;
}

export function normalizeShortAnswer(value: string): string {
  let cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[\u2212\u2013]/g, '-')
    .replace(/\s+/g, '');

  // Strip common trailing units only when attached to a numeric value (e.g. "8,2 gam" -> "8,2", "30%" -> "30")
  cleaned = stripNumericUnitSuffix(cleaned);

  // Thousand separators like "1.000", "1,000", "1.000.000" (but "0,125" stays decimal)
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(cleaned)) {
    const intPart = cleaned.replace(/^-/, '').split(/[.,]/)[0];
    if (!intPart.startsWith('0')) {
      return cleaned.replace(/[.,]/g, '');
    }
  }

  return cleaned.replace(/,/g, '.');
}

export function isShortAnswerMatch(userText: string, expectedText: string): boolean {
  const rawExpected = expectedText.trim();
  if (!rawExpected || rawExpected.toLowerCase() === 'chưa cập nhật') {
    return false;
  }
  const normUser = normalizeShortAnswer(userText);
  const normExpected = normalizeShortAnswer(expectedText);
  if (!normUser || !normExpected) return false;
  if (normUser === normExpected) return true;

  const clean = (t: string) =>
    stripNumericUnitSuffix(
      t
        .trim()
        .toLowerCase()
        .replace(/[\u2212\u2013]/g, '-')
        .replace(/\s+/g, '')
    );
  const usersN = numericCandidates(clean(userText));
  const expN = numericCandidates(clean(expectedText));
  return usersN.some((u) => expN.some((x) => Math.abs(u - x) <= 1e-4));
}
/**
 * Returns the max point weight for a question under the 2025+ THPT rubric:
 * - Toán học: MCQ 0.25, True/False 1.0, Short Answer 0.5
 * - Hóa học & Sinh học: MCQ 0.25, True/False 1.0, Short Answer 0.25
 * - Khác / uniform mode: 1.0
 */
export function getQuestionMaxPoints(
  question: Pick<QuizQuestion, 'type' | 'subject'>,
  scoringMode: ScoringMode = 'thpt_2025'
): number {
  if (scoringMode === 'uniform') return 1;
  if (question.type === 'true_false') return 1;
  if (question.subject === 'Khác') return 1;
  if (question.type === 'short_answer') {
    return question.subject === 'Toán học' ? 0.5 : 0.25;
  }
  return 0.25;
}

/**
 * Official 2025 Vietnamese THPT True/False 4-part partial credit rubric:
 * 1 correct = 0.10, 2 correct = 0.25, 3 correct = 0.50, 4 correct = 1.00.
 */
export function calculateTrueFalsePoints(correctSubCount: number, totalSubItems = 4): number {
  if (totalSubItems === 4) {
    if (correctSubCount >= 4) return 1.0;
    if (correctSubCount === 3) return 0.5;
    if (correctSubCount === 2) return 0.25;
    if (correctSubCount === 1) return 0.1;
    return 0;
  }
  if (totalSubItems <= 0) return 0;
  return Number((correctSubCount / totalSubItems).toFixed(2));
}

export function gradeQuestion(
  question: QuizQuestion,
  answer?: UserAnswer,
  scoringMode: ScoringMode = 'thpt_2025'
): QuestionGradeResult {
  const maxPoints = getQuestionMaxPoints(question, scoringMode);

  if (question.type === 'mcq') {
    const selected = answer?.type === 'mcq' ? answer.selectedOption : undefined;
    const expected = question.correctOption;
    const isCorrect = Boolean(expected) && selected === expected;
    return {
      questionId: question.id,
      earnedPoints: isCorrect ? maxPoints : 0,
      maxPoints,
      isFullyCorrect: isCorrect,
      userAnswerSummary: selected ? `Chọn ${selected}` : 'Bỏ trống',
      correctAnswerSummary: expected ? `Đáp án ${expected}` : 'Chưa cập nhật',
    };
  }

  if (question.type === 'true_false') {
    const subItems = question.subItems ?? [];
    const selections = answer?.type === 'true_false' ? answer.selections : {};
    let correctSubCount = 0;
    const userSummaryParts: string[] = [];
    const correctSummaryParts: string[] = [];

    for (const sub of subItems) {
      const userChoice = selections[sub.label];
      const expected = sub.isTrue;
      if (userChoice !== undefined && userChoice === expected) {
        correctSubCount++;
      }
      userSummaryParts.push(
        `${sub.label}) ${userChoice === undefined ? '—' : userChoice ? 'Đ' : 'S'}`
      );
      correctSummaryParts.push(`${sub.label}) ${expected ? 'Đ' : 'S'}`);
    }

    const earnedPoints = calculateTrueFalsePoints(correctSubCount, subItems.length || 4);
    const isFullyCorrect = subItems.length > 0 && correctSubCount === subItems.length;

    return {
      questionId: question.id,
      earnedPoints,
      maxPoints,
      isFullyCorrect,
      correctSubCount,
      userAnswerSummary: userSummaryParts.join(' · '),
      correctAnswerSummary: correctSummaryParts.join(' · '),
    };
  }

  const userText = answer?.type === 'short_answer' ? answer.text : '';
  const expectedText = (question.correctAnswerText ?? '').trim();
  const isCorrect = isShortAnswerMatch(userText, expectedText);

  return {
    questionId: question.id,
    earnedPoints: isCorrect ? maxPoints : 0,
    maxPoints,
    isFullyCorrect: isCorrect,
    userAnswerSummary: userText.trim() ? userText.trim() : 'Bỏ trống',
    correctAnswerSummary: expectedText || 'Chưa cập nhật',
  };
}

export function gradeQuizAttempt(
  quiz: QuizPack,
  answers: Record<string, UserAnswer>,
  elapsedSeconds: number,
  scoringMode: ScoringMode = 'thpt_2025'
): QuizAttemptResult {
  const questionResults: Record<string, QuestionGradeResult> = {};
  let totalEarned = 0;
  let totalMax = 0;
  let correctCount = 0;

  for (const question of quiz.questions) {
    const res = gradeQuestion(question, answers[question.id], scoringMode);
    questionResults[question.id] = res;
    totalEarned += res.earnedPoints;
    totalMax += res.maxPoints;
    if (res.isFullyCorrect) correctCount++;
  }

  const scoreOutOfTen =
    totalMax > 0 ? Number(((totalEarned / totalMax) * 10).toFixed(2)) : 0;

  const answersSnapshot: Record<string, UserAnswer> = {};
  for (const [qId, ans] of Object.entries(answers)) {
    if (ans.type === 'true_false') {
      answersSnapshot[qId] = { type: 'true_false', selections: { ...ans.selections } };
    } else {
      answersSnapshot[qId] = { ...ans };
    }
  }

  return {
    quizId: quiz.id,
    quizTitle: quiz.title,
    submittedAt: new Date().toISOString(),
    elapsedSeconds,
    totalEarned: Number(totalEarned.toFixed(2)),
    totalMax: Number(totalMax.toFixed(2)),
    scoreOutOfTen,
    correctCount,
    totalCount: quiz.questions.length,
    questionResults,
    answers: answersSnapshot,
  };
}

export function shuffleQuizQuestions(
  questions: QuizQuestion[],
  shuffleQuestions: boolean,
  shuffleOptions: boolean,
  rng: () => number = Math.random
): QuizQuestion[] {
  const cloned = questions.map((q) => ({
    ...q,
    options: q.options ? q.options.map((o) => ({ ...o })) : undefined,
    subItems: q.subItems ? q.subItems.map((s) => ({ ...s })) : undefined,
  }));

  if (shuffleQuestions) {
    for (let i = cloned.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [cloned[i], cloned[j]] = [cloned[j], cloned[i]];
    }
  }

  if (shuffleOptions) {
    for (const q of cloned) {
      if (q.type === 'mcq' && q.options && q.options.length > 1) {
        const correctOrigLabel = q.correctOption;
        const tagged = q.options.map((o) => ({
          ...o,
          isCorrect: correctOrigLabel !== undefined && o.label === correctOrigLabel,
        }));
        for (let i = tagged.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [tagged[i], tagged[j]] = [tagged[j], tagged[i]];
        }
        const remapped: McqOption[] = tagged.map((opt, idx) => ({
          label: LABELS[idx] ?? opt.label,
          text: opt.text,
        }));
        q.options = remapped;
        if (correctOrigLabel !== undefined) {
          const correctIdx = tagged.findIndex((o) => o.isCorrect);
          if (correctIdx >= 0 && remapped[correctIdx]) {
            q.correctOption = remapped[correctIdx].label;
          }
        } else {
          q.correctOption = undefined;
        }
      }
    }
  }

  return cloned;
}

export function isQuestionAnswered(question: QuizQuestion, answer?: UserAnswer): boolean {
  if (!answer) return false;
  if (question.type === 'mcq') {
    return answer.type === 'mcq' && Boolean(answer.selectedOption);
  }
  if (question.type === 'true_false') {
    if (answer.type !== 'true_false') return false;
    const subLabels: SubItemLabel[] = (question.subItems ?? []).map((s) => s.label);
    return subLabels.length > 0 && subLabels.every((lbl) => answer.selections[lbl] !== undefined);
  }
  return answer.type === 'short_answer' && answer.text.trim().length > 0;
}
