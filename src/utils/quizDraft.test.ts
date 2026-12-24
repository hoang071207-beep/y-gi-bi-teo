import test from 'node:test';
import assert from 'node:assert/strict';
import type { QuestionGradeResult, QuizQuestion, UserAnswer } from '../types/study';
import {
  clearQuizDraft,
  computeReviewFilterCounts,
  filterReviewQuestions,
  getSubmitWarningSummary,
  getTimerUrgency,
  loadQuizDraft,
  mapKeyToMcqOption,
  saveQuizDraft,
} from './quizDraft';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

const SAMPLE_QUESTIONS: QuizQuestion[] = [
  {
    id: 'q1',
    subject: 'Sinh học',
    type: 'mcq',
    prompt: 'Câu 1',
    options: [
      { label: 'A', text: '1' },
      { label: 'B', text: '2' },
    ],
    correctOption: 'A',
    explanation: 'Đã có sẵn',
  },
  {
    id: 'q2',
    subject: 'Hóa học',
    type: 'mcq',
    prompt: 'Câu 2',
    options: [
      { label: 'A', text: '1' },
      { label: 'B', text: '2' },
    ],
    correctOption: 'B',
  },
  {
    id: 'q3',
    subject: 'Toán học',
    type: 'short_answer',
    prompt: 'Câu 3',
    correctAnswerText: '5',
  },
];

test('saveQuizDraft and loadQuizDraft persist, restore, expire, and clear cleanly', () => {
  const store = createMemoryStorage();
  const now = Date.parse('2026-12-24T12:00:00.000Z');
  const saved = saveQuizDraft(
    {
      quizId: 'quiz-1',
      answers: { q1: { type: 'mcq', selectedOption: 'A' } },
      currentIndex: 1,
      secondsLeft: 620,
      elapsedSeconds: 280,
      studyMode: 'practice',
      checkedQuestionIds: ['q1'],
      updatedAt: new Date(now).toISOString(),
    },
    store
  );
  assert.equal(saved, true);

  const loaded = loadQuizDraft('quiz-1', store, now + 60_000);
  assert.ok(loaded);
  assert.equal(loaded.currentIndex, 1);
  assert.equal(loaded.studyMode, 'practice');
  assert.deepEqual(loaded.checkedQuestionIds, ['q1']);

  assert.equal(loadQuizDraft('quiz-other', store, now + 60_000), null);
  assert.equal(loadQuizDraft('quiz-1', store, now + 25 * 60 * 60 * 1000), null);

  saveQuizDraft(
    {
      quizId: 'quiz-2',
      answers: {},
      currentIndex: 0,
      secondsLeft: 900,
      elapsedSeconds: 0,
      studyMode: 'exam',
      checkedQuestionIds: [],
      updatedAt: new Date(now).toISOString(),
    },
    store
  );
  clearQuizDraft('quiz-1', store);
  assert.ok(loadQuizDraft('quiz-2', store, now));
  clearQuizDraft('quiz-2', store);
  assert.equal(loadQuizDraft('quiz-2', store, now), null);
});

test('getSubmitWarningSummary counts unanswered, flagged, and locates first unanswered index', () => {
  const answers: Record<string, UserAnswer> = {
    q1: { type: 'mcq', selectedOption: 'A' },
  };
  const flagged = new Set(['q2', 'q3']);
  const summary = getSubmitWarningSummary(SAMPLE_QUESTIONS, answers, flagged);
  assert.equal(summary.totalCount, 3);
  assert.equal(summary.answeredCount, 1);
  assert.equal(summary.unansweredCount, 2);
  assert.equal(summary.flaggedCount, 2);
  assert.equal(summary.firstUnansweredIndex, 1);
});

test('filterReviewQuestions and computeReviewFilterCounts preserve original 1-based numbering', () => {
  const results: Record<string, QuestionGradeResult> = {
    q1: {
      questionId: 'q1',
      earnedPoints: 0.25,
      maxPoints: 0.25,
      isFullyCorrect: true,
      userAnswerSummary: 'Chọn A',
      correctAnswerSummary: 'Đáp án A',
    },
    q2: {
      questionId: 'q2',
      earnedPoints: 0,
      maxPoints: 0.25,
      isFullyCorrect: false,
      userAnswerSummary: 'Chọn A',
      correctAnswerSummary: 'Đáp án B',
    },
    q3: {
      questionId: 'q3',
      earnedPoints: 0,
      maxPoints: 0.5,
      isFullyCorrect: false,
      userAnswerSummary: 'Bỏ trống',
      correctAnswerSummary: '5',
    },
  };
  const flagged = new Set(['q2']);
  const aiExplains: Record<string, string> = { q2: 'Lời giải AI' };

  const counts = computeReviewFilterCounts(SAMPLE_QUESTIONS, results, flagged, aiExplains);
  assert.deepEqual(counts, { all: 3, wrong: 2, flagged: 1, unexplained: 1 });

  const wrongList = filterReviewQuestions(SAMPLE_QUESTIONS, results, flagged, aiExplains, 'wrong');
  assert.deepEqual(
    wrongList.map((item) => [item.question.id, item.originalIndex]),
    [
      ['q2', 1],
      ['q3', 2],
    ]
  );

  const unexplainedList = filterReviewQuestions(
    SAMPLE_QUESTIONS,
    results,
    flagged,
    aiExplains,
    'unexplained'
  );
  assert.deepEqual(
    unexplainedList.map((item) => item.question.id),
    ['q3']
  );
});

test('getTimerUrgency and mapKeyToMcqOption handle boundaries cleanly', () => {
  assert.equal(getTimerUrgency(600, 900), 'normal');
  assert.equal(getTimerUrgency(150, 900), 'warning');
  assert.equal(getTimerUrgency(60, 900), 'critical');
  assert.equal(getTimerUrgency(12, 900), 'critical');

  assert.equal(mapKeyToMcqOption('a'), 'A');
  assert.equal(mapKeyToMcqOption('4'), 'D');
  assert.equal(mapKeyToMcqOption('x'), null);
});
