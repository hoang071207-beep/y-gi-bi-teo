import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateTrueFalsePoints,
  gradeQuestion,
  gradeQuizAttempt,
  isShortAnswerMatch,
  shuffleQuizQuestions,
} from './quizScoring';
import type { QuizPack } from '../types/study';

test('calculates 2025 THPT True/False partial credit rubric accurately', () => {
  assert.equal(calculateTrueFalsePoints(0, 4), 0);
  assert.equal(calculateTrueFalsePoints(1, 4), 0.1);
  assert.equal(calculateTrueFalsePoints(2, 4), 0.25);
  assert.equal(calculateTrueFalsePoints(3, 4), 0.5);
  assert.equal(calculateTrueFalsePoints(4, 4), 1.0);
});

test('normalizes Vietnamese decimal commas, units, thousand separators, and rejects placeholder', () => {
  assert.equal(isShortAnswerMatch('8,2', '8.2'), true);
  assert.equal(isShortAnswerMatch(' 24,50 ', '24.5'), true);
  assert.equal(isShortAnswerMatch('8,2 gam', '8,2'), true);
  assert.equal(isShortAnswerMatch('1.000', '1000'), true);
  assert.equal(isShortAnswerMatch('−12,5', '-12.5'), true);
  assert.equal(isShortAnswerMatch('9,1', '8,2'), false);
  assert.equal(isShortAnswerMatch('Chưa cập nhật', 'Chưa cập nhật'), false);
});

test('grades mixed MCQ, True/False, and Short Answer quiz accurately under 2025 THPT weights', () => {
  const quiz: QuizPack = {
    id: 'test-quiz',
    title: 'Đề tổng hợp Sinh',
    subject: 'Sinh học',
    durationMinutes: 15,
    createdAt: '2026-12-22T00:00:00Z',
    sourceType: 'sample',
    questions: [
      {
        id: 'q1',
        type: 'mcq',
        subject: 'Sinh học',
        prompt: 'Q1',
        options: [
          { label: 'A', text: 'Opt A' },
          { label: 'B', text: 'Opt B' },
        ],
        correctOption: 'B',
      },
      {
        id: 'q2',
        type: 'true_false',
        subject: 'Sinh học',
        prompt: 'Q2',
        subItems: [
          { label: 'a', text: 's1', isTrue: true },
          { label: 'b', text: 's2', isTrue: false },
          { label: 'c', text: 's3', isTrue: true },
          { label: 'd', text: 's4', isTrue: false },
        ],
      },
      {
        id: 'q3',
        type: 'short_answer',
        subject: 'Sinh học',
        prompt: 'Q3',
        correctAnswerText: '12,5',
      },
    ],
  };

  // Sinh học: MCQ = 0.25, TF = 1.0 (3/4 -> 0.5), Short = 0.25 => totalEarned = 1.0 / 1.5
  const result = gradeQuizAttempt(
    quiz,
    {
      q1: { type: 'mcq', selectedOption: 'B' },
      q2: { type: 'true_false', selections: { a: true, b: false, c: true, d: true } },
      q3: { type: 'short_answer', text: '12.5' },
    },
    120
  );

  assert.equal(result.totalEarned, 1);
  assert.equal(result.totalMax, 1.5);
  assert.equal(result.correctCount, 2);
  assert.equal(result.scoreOutOfTen, 6.67);

  // Uniform mode keeps 1 point per question
  const uniformResult = gradeQuizAttempt(
    quiz,
    {
      q1: { type: 'mcq', selectedOption: 'B' },
      q2: { type: 'true_false', selections: { a: true, b: false, c: true, d: true } },
      q3: { type: 'short_answer', text: '12.5' },
    },
    120,
    'uniform'
  );
  assert.equal(uniformResult.totalEarned, 2.5);
  assert.equal(uniformResult.totalMax, 3);
  assert.equal(uniformResult.scoreOutOfTen, 8.33);
});

test('applies 0.5 weight to Toán học short answer questions', () => {
  const mathQuiz: QuizPack = {
    id: 'math-quiz',
    title: 'Đề Toán',
    subject: 'Toán học',
    durationMinutes: 15,
    createdAt: '2026-12-22T00:00:00Z',
    sourceType: 'sample',
    questions: [
      {
        id: 'm1',
        type: 'short_answer',
        subject: 'Toán học',
        prompt: 'Tìm x',
        correctAnswerText: '5',
      },
    ],
  };
  const res = gradeQuizAttempt(mathQuiz, { m1: { type: 'short_answer', text: '5' } }, 30);
  assert.equal(res.totalEarned, 0.5);
  assert.equal(res.totalMax, 0.5);
  assert.equal(res.scoreOutOfTen, 10);
});

test('shuffles MCQ options while preserving the right answer label mapping', () => {
  const questions = [
    {
      id: 'q1',
      type: 'mcq' as const,
      subject: 'Hóa học' as const,
      prompt: 'Chọn chất đúng',
      options: [
        { label: 'A' as const, text: 'Sai 1' },
        { label: 'B' as const, text: 'Đáp án đúng' },
        { label: 'C' as const, text: 'Sai 2' },
        { label: 'D' as const, text: 'Sai 3' },
      ],
      correctOption: 'B' as const,
    },
  ];

  const shuffled = shuffleQuizQuestions(questions, false, true, () => 0.1);
  const matchedOption = shuffled[0].options?.find(
    (o) => o.label === shuffled[0].correctOption
  );
  assert.equal(matchedOption?.text, 'Đáp án đúng');
});

test('decimal with 3 fractional digits and extra units are graded correctly', () => {
  assert.equal(isShortAnswerMatch('0,125', '125'), false);
  assert.equal(isShortAnswerMatch('0,125', '0.125'), true);
  assert.equal(isShortAnswerMatch('1,500', '1.5'), true);
  assert.equal(isShortAnswerMatch('1.000.000', '1000000'), true);
  assert.equal(isShortAnswerMatch('5 kg', '5'), true);
  assert.equal(isShortAnswerMatch('10 m/s', '10'), true);
  assert.equal(isShortAnswerMatch('10 mg', '10'), true);
  assert.equal(isShortAnswerMatch('0,5 mol/l', '0,5'), true);
  assert.equal(isShortAnswerMatch('25 °C', '25'), true);
  assert.equal(isShortAnswerMatch('2 atm', '2'), true);
  assert.equal(isShortAnswerMatch('50 Hz', '50'), true);
  assert.equal(isShortAnswerMatch('3 kJ', '3'), true);
});

test('gradeQuestion marks MCQ with unset correctOption as incorrect with Chưa cập nhật', () => {
  const result = gradeQuestion(
    {
      id: 'q-missing',
      type: 'mcq',
      subject: 'Sinh học',
      prompt: 'Câu chưa có đáp án?',
      options: [
        { label: 'A', text: 'Một' },
        { label: 'B', text: 'Hai' },
      ],
      answerMissing: true,
    },
    { type: 'mcq', selectedOption: 'A' },
    'thpt_2025'
  );
  assert.equal(result.isFullyCorrect, false);
  assert.equal(result.earnedPoints, 0);
  assert.equal(result.correctAnswerSummary, 'Chưa cập nhật');
});

test('shuffleQuizQuestions preserves undefined correctOption and answerMissing without fabricating A', () => {
  const shuffled = shuffleQuizQuestions(
    [
      {
        id: 'q-unanswered',
        type: 'mcq',
        subject: 'Hóa học',
        prompt: 'Câu chưa có đáp án?',
        options: [
          { label: 'A', text: 'Một' },
          { label: 'B', text: 'Hai' },
          { label: 'C', text: 'Ba' },
          { label: 'D', text: 'Bốn' },
        ],
        answerMissing: true,
      },
    ],
    false,
    true,
    () => 0.25
  );
  assert.equal(shuffled[0].correctOption, undefined);
  assert.equal(shuffled[0].answerMissing, true);
  assert.equal(shuffled[0].options?.length, 4);
});

test('does not strip trailing letters from non-numeric short answers and returns Chưa cập nhật for empty expected', () => {
  assert.equal(isShortAnswerMatch('m', 'm'), true);
  assert.equal(isShortAnswerMatch('g', 'g'), true);
  assert.equal(isShortAnswerMatch('h', 'h'), true);
  assert.equal(isShortAnswerMatch('nhôm', 'nhô'), false);
  assert.equal(isShortAnswerMatch('đồng', 'đồn'), false);
  assert.equal(isShortAnswerMatch('phenol', 'pheno'), false);
  assert.equal(isShortAnswerMatch('H2S', 'H2'), false);
  assert.equal(isShortAnswerMatch('H2S', 'h2s'), true);

  const emptyRes = gradeQuestion(
    {
      id: 'sa-empty',
      type: 'short_answer',
      subject: 'Toán học',
      prompt: 'Tính x',
      correctAnswerText: '',
      answerMissing: true,
    },
    { type: 'short_answer', text: '5' }
  );
  assert.equal(emptyRes.isFullyCorrect, false);
  assert.equal(emptyRes.correctAnswerSummary, 'Chưa cập nhật');
});
