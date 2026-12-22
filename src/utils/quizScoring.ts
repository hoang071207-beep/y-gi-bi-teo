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

const LABELS: OptionLabel[] = ['A', 'B', 'C', 'D'];

export function normalizeShortAnswer(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/,/g, '.');
}

export function isShortAnswerMatch(userText: string, expectedText: string): boolean {
  const normUser = normalizeShortAnswer(userText);
  const normExpected = normalizeShortAnswer(expectedText);
  if (!normUser || !normExpected) return false;
  if (normUser === normExpected) return true;

  const numUser = Number(normUser);
  const numExpected = Number(normExpected);
  if (!Number.isNaN(numUser) && !Number.isNaN(numExpected)) {
    return Math.abs(numUser - numExpected) <= 1e-4;
  }
  return false;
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
  answer?: UserAnswer
): QuestionGradeResult {
  if (question.type === 'mcq') {
    const selected = answer?.type === 'mcq' ? answer.selectedOption : undefined;
    const expected = question.correctOption ?? 'A';
    const isCorrect = selected === expected;
    return {
      questionId: question.id,
      earnedPoints: isCorrect ? 1 : 0,
      maxPoints: 1,
      isFullyCorrect: isCorrect,
      userAnswerSummary: selected ? `Chọn ${selected}` : 'Bỏ trống',
      correctAnswerSummary: `Đáp án ${expected}`,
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
      maxPoints: 1,
      isFullyCorrect,
      correctSubCount,
      userAnswerSummary: userSummaryParts.join(' · '),
      correctAnswerSummary: correctSummaryParts.join(' · '),
    };
  }

  const userText = answer?.type === 'short_answer' ? answer.text : '';
  const expectedText = question.correctAnswerText ?? '';
  const isCorrect = isShortAnswerMatch(userText, expectedText);

  return {
    questionId: question.id,
    earnedPoints: isCorrect ? 1 : 0,
    maxPoints: 1,
    isFullyCorrect: isCorrect,
    userAnswerSummary: userText.trim() ? userText.trim() : 'Bỏ trống',
    correctAnswerSummary: expectedText,
  };
}

export function gradeQuizAttempt(
  quiz: QuizPack,
  answers: Record<string, UserAnswer>,
  elapsedSeconds: number
): QuizAttemptResult {
  const questionResults: Record<string, QuestionGradeResult> = {};
  let totalEarned = 0;
  let totalMax = 0;
  let correctCount = 0;

  for (const question of quiz.questions) {
    const res = gradeQuestion(question, answers[question.id]);
    questionResults[question.id] = res;
    totalEarned += res.earnedPoints;
    totalMax += res.maxPoints;
    if (res.isFullyCorrect) correctCount++;
  }

  const scoreOutOfTen =
    totalMax > 0 ? Number(((totalEarned / totalMax) * 10).toFixed(2)) : 0;

  return {
    quizId: quiz.id,
    quizTitle: quiz.title,
    submittedAt: new Date().toISOString(),
    elapsedSeconds,
    totalEarned: Number(totalEarned.toFixed(2)),
    totalMax,
    scoreOutOfTen,
    correctCount,
    totalCount: quiz.questions.length,
    questionResults,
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
        const correctOrigLabel = q.correctOption ?? 'A';
        const correctOptText = q.options.find((o) => o.label === correctOrigLabel)?.text;
        const shuffled = [...q.options];
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        const remapped: McqOption[] = shuffled.map((opt, idx) => ({
          label: LABELS[idx] ?? opt.label,
          text: opt.text,
        }));
        q.options = remapped;
        if (correctOptText !== undefined) {
          const found = remapped.find((o) => o.text === correctOptText);
          if (found) q.correctOption = found.label;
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
