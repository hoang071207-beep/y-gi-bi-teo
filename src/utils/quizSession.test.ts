import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTrackSlideDirection,
  resolveMatchingAttemptResult,
  shouldClearAttemptOnStartQuiz,
} from './quizSession';
import { gradeQuizAttempt } from './quizScoring';
import type { QuizAttemptResult, QuizPack, UserAnswer } from '../types/study';

const SAMPLE_RESULT: QuizAttemptResult = {
  quizId: 'quiz-bio-1',
  quizTitle: 'Đề Sinh học 01',
  submittedAt: '2026-05-01T10:00:00.000Z',
  elapsedSeconds: 320,
  totalEarned: 8,
  totalMax: 10,
  scoreOutOfTen: 8,
  correctCount: 8,
  totalCount: 10,
  questionResults: {},
};

test('resolveMatchingAttemptResult returns saved result only when quizId matches activeQuiz', () => {
  assert.equal(resolveMatchingAttemptResult(null, SAMPLE_RESULT), null);
  assert.equal(resolveMatchingAttemptResult({ id: 'quiz-bio-1' }, null), null);
  assert.equal(resolveMatchingAttemptResult({ id: 'quiz-chem-2' }, SAMPLE_RESULT), null);
  assert.deepEqual(
    resolveMatchingAttemptResult({ id: 'quiz-bio-1' }, SAMPLE_RESULT),
    SAMPLE_RESULT
  );
});

test('shouldClearAttemptOnStartQuiz preserves result for same quiz and clears for another quiz', () => {
  // Returning to the same submitted quiz -> keep results view
  assert.equal(
    shouldClearAttemptOnStartQuiz({
      currentQuizId: 'quiz-bio-1',
      nextQuizId: 'quiz-bio-1',
      savedResult: SAMPLE_RESULT,
    }),
    false
  );

  // Switching to a different quiz -> clear saved result
  assert.equal(
    shouldClearAttemptOnStartQuiz({
      currentQuizId: 'quiz-bio-1',
      nextQuizId: 'quiz-chem-2',
      savedResult: SAMPLE_RESULT,
    }),
    true
  );

  // No current quiz selected yet, but stale saved result for another quiz -> clear
  assert.equal(
    shouldClearAttemptOnStartQuiz({
      currentQuizId: null,
      nextQuizId: 'quiz-chem-2',
      savedResult: SAMPLE_RESULT,
    }),
    true
  );

  // No saved result -> nothing to clear
  assert.equal(
    shouldClearAttemptOnStartQuiz({
      currentQuizId: 'quiz-bio-1',
      nextQuizId: 'quiz-chem-2',
      savedResult: null,
    }),
    false
  );
});

test('computeTrackSlideDirection respects explicit direction and index comparison', () => {
  assert.equal(computeTrackSlideDirection({ prevIndex: 0, nextIndex: 3, explicitDir: -1 }), -1);
  assert.equal(computeTrackSlideDirection({ prevIndex: 3, nextIndex: 0, explicitDir: 1 }), 1);
  assert.equal(computeTrackSlideDirection({ prevIndex: 1, nextIndex: 2 }), 1);
  assert.equal(computeTrackSlideDirection({ prevIndex: 2, nextIndex: 1 }), -1);
  assert.equal(computeTrackSlideDirection({ prevIndex: 2, nextIndex: 2 }), 1);
});

test('gradeQuizAttempt snapshots user answers immutably so tab-switch restore preserves MCQ and True/False review', () => {
  const quiz: QuizPack = {
    id: 'quiz-mixed-1',
    title: 'Đề hỗn hợp',
    subject: 'Sinh học',
    durationMinutes: 15,
    createdAt: '2026-05-01T09:00:00.000Z',
    sourceType: 'sample',
    questions: [
      {
        id: 'q-mcq',
        type: 'mcq',
        subject: 'Sinh học',
        prompt: 'Câu 1',
        options: [
          { label: 'A', text: 'Opt A' },
          { label: 'B', text: 'Opt B' },
        ],
        correctOption: 'A',
      },
      {
        id: 'q-tf',
        type: 'true_false',
        subject: 'Sinh học',
        prompt: 'Câu 2',
        subItems: [
          { label: 'a', text: 'Ý a', isTrue: true },
          { label: 'b', text: 'Ý b', isTrue: false },
          { label: 'c', text: 'Ý c', isTrue: true },
          { label: 'd', text: 'Ý d', isTrue: false },
        ],
      },
    ],
  };

  const answers: Record<string, UserAnswer> = {
    'q-mcq': { type: 'mcq', selectedOption: 'B' },
    'q-tf': { type: 'true_false', selections: { a: true, b: false, c: false, d: false } },
  };

  const result = gradeQuizAttempt(quiz, answers, 95);

  // Mutate original answers object to ensure snapshot is isolated
  if (answers['q-tf'].type === 'true_false') {
    answers['q-tf'].selections.a = false;
  }

  const restored = resolveMatchingAttemptResult(quiz, result);
  assert.ok(restored?.answers);
  assert.deepEqual(restored.answers['q-mcq'], { type: 'mcq', selectedOption: 'B' });
  assert.deepEqual(restored.answers['q-tf'], {
    type: 'true_false',
    selections: { a: true, b: false, c: false, d: false },
  });
});
