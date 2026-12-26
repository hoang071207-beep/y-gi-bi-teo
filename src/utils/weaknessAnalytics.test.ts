import test from 'node:test';
import assert from 'node:assert/strict';
import { computeB00Estimate, computeWeaknessAnalytics } from './weaknessAnalytics';
import type { MistakeCase, ScoreHistoryEntry } from '../types/study';

test('computes weakness analytics separated by subject and 3 question types', () => {
  const history: ScoreHistoryEntry[] = [
    {
      id: 'h1',
      quizId: 'q-bio',
      quizTitle: 'Di truyền học',
      subject: 'Sinh học',
      scoreOutOfTen: 6.5,
      correctCount: 2,
      totalCount: 4,
      elapsedSeconds: 300,
      submittedAt: '2026-12-20T10:00:00Z',
      questionStats: [
        { questionId: 'b1', subject: 'Sinh học', type: 'mcq', earnedPoints: 1, maxPoints: 1, isFullyCorrect: true },
        { questionId: 'b2', subject: 'Sinh học', type: 'mcq', earnedPoints: 1, maxPoints: 1, isFullyCorrect: true },
        { questionId: 'b3', subject: 'Sinh học', type: 'true_false', earnedPoints: 0.25, maxPoints: 1, isFullyCorrect: false },
        { questionId: 'b4', subject: 'Sinh học', type: 'short_answer', earnedPoints: 0, maxPoints: 1, isFullyCorrect: false },
      ],
    },
    {
      id: 'h2',
      quizId: 'q-math',
      quizTitle: 'Hàm số & Cực trị',
      subject: 'Toán học',
      scoreOutOfTen: 9,
      correctCount: 9,
      totalCount: 10,
      elapsedSeconds: 600,
      submittedAt: '2026-12-21T10:00:00Z',
      // Legacy entry without questionStats
    },
  ];

  const mistakes: MistakeCase[] = [
    {
      id: 'm1',
      question: {
        id: 'b4',
        type: 'short_answer',
        subject: 'Sinh học',
        prompt: 'Tính số nu loại G',
        correctAnswerText: '900',
      },
      userAnswerSummary: '800',
      diagnosis: 'Tính ẩu',
      note: '',
      consecutiveCorrect: 0,
      status: 'Đang điều trị',
      createdAt: '2026-12-20T11:00:00Z',
      nextReviewAt: '2026-12-21T11:00:00Z',
    },
  ];

  const report = computeWeaknessAnalytics(history, mistakes);

  const math = report.bySubject.find((b) => b.key === 'Toán học');
  const chem = report.bySubject.find((b) => b.key === 'Hóa học');
  const bio = report.bySubject.find((b) => b.key === 'Sinh học');

  assert.equal(math?.accuracyPercent, 90);
  assert.equal(chem?.accuracyPercent, null);
  assert.equal(bio?.accuracyPercent, 56);
  assert.equal(bio?.activeMistakeCount, 1);

  const mcq = report.byQuestionType.find((t) => t.key === 'mcq');
  const tf = report.byQuestionType.find((t) => t.key === 'true_false');
  const shortAns = report.byQuestionType.find((t) => t.key === 'short_answer');

  assert.equal(mcq?.accuracyPercent, 100);
  assert.equal(tf?.accuracyPercent, 25);
  assert.equal(shortAns?.accuracyPercent, 0);

  assert.equal(report.weakestSubject?.key, 'Sinh học');
  assert.equal(report.weakestQuestionType?.key, 'short_answer');
  assert.equal(report.weakestTopics[0]?.topicTitle, 'Di truyền học');
  assert.equal(report.topDiagnoses[0]?.diagnosis, 'Tính ẩu');
});

test('computes B00 estimated total out of 30 and gap to target', () => {
  const history: ScoreHistoryEntry[] = [
    {
      id: '1',
      quizId: 'q1',
      quizTitle: 'Toán 1',
      subject: 'Toán học',
      scoreOutOfTen: 9.2,
      correctCount: 9,
      totalCount: 10,
      elapsedSeconds: 100,
      submittedAt: '2026-12-20T10:00:00Z',
    },
    {
      id: '2',
      quizId: 'q2',
      quizTitle: 'Hóa 1',
      subject: 'Hóa học',
      scoreOutOfTen: 9.0,
      correctCount: 9,
      totalCount: 10,
      elapsedSeconds: 100,
      submittedAt: '2026-12-20T11:00:00Z',
    },
    {
      id: '3',
      quizId: 'q3',
      quizTitle: 'Sinh 1',
      subject: 'Sinh học',
      scoreOutOfTen: 8.8,
      correctCount: 9,
      totalCount: 10,
      elapsedSeconds: 100,
      submittedAt: '2026-12-20T12:00:00Z',
    },
  ];
  const est = computeB00Estimate(history, 28.5);
  assert.equal(est.subjectsCovered, 3);
  assert.equal(est.estimatedTotal, 27);
  assert.equal(est.gapToTarget, 1.5);
});

test('excludes clinic-retry-* alongside clinic-reexam-* from B00 estimates and weakestTopics', () => {
  const history: ScoreHistoryEntry[] = [
    {
      id: 'h-real',
      quizId: 'quiz-chem-1',
      quizTitle: 'Đề Hóa chuẩn',
      subject: 'Hóa học',
      scoreOutOfTen: 8.5,
      correctCount: 17,
      totalCount: 20,
      elapsedSeconds: 600,
      submittedAt: '2026-12-20T10:00:00Z',
    },
    {
      id: 'h-retry',
      quizId: 'clinic-retry-12345',
      quizTitle: 'Ôn câu sai: Đề Hóa chuẩn (3 câu)',
      subject: 'Hóa học',
      scoreOutOfTen: 3.33,
      correctCount: 1,
      totalCount: 3,
      elapsedSeconds: 90,
      submittedAt: '2026-12-21T10:00:00Z',
    },
  ];
  const est = computeB00Estimate(history, 28);
  const chem = est.subjects.find((s) => s.subject === 'Hóa học');
  assert.equal(chem?.latestScore, 8.5);
  assert.equal(chem?.bestScore, 8.5);

  const report = computeWeaknessAnalytics(history, []);
  assert.equal(report.weakestTopics.length, 1);
  assert.equal(report.weakestTopics[0].topicTitle, 'Đề Hóa chuẩn');
});
