import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMistakeCase,
  recordMistakeReview,
  upsertMistakeCase,
  filterMistakeCases,
  getClinicStats,
  selectQuickClinicQuestions,
} from './clinicLogic';
import type { FlaggedQuestionItem, QuizQuestion } from '../types/study';

const sampleQuestion: QuizQuestion = {
  id: 'q-bio',
  type: 'mcq',
  subject: 'Sinh học',
  prompt: 'Operon Lac gồm các thành phần nào?',
  options: [
    { label: 'A', text: 'P, O, Z, Y, A' },
    { label: 'B', text: 'R, P, O' },
  ],
  correctOption: 'A',
};

test('graduates mistake case after 3 consecutive passes and resets streak on fail', () => {
  const t0 = new Date('2026-12-22T08:00:00Z');
  let item = createMistakeCase({
    question: sampleQuestion,
    userAnswerSummary: 'Chọn B',
    diagnosis: 'Bị bẫy từ khóa',
    now: t0,
  });

  assert.equal(item.status, 'Đang điều trị');
  assert.equal(item.consecutiveCorrect, 0);

  item = recordMistakeReview(item, true, new Date('2026-12-22T20:00:00Z'));
  assert.equal(item.consecutiveCorrect, 1);
  assert.equal(item.status, 'Đang điều trị');

  // Fail resets streak
  item = recordMistakeReview(item, false, new Date('2026-12-23T08:00:00Z'));
  assert.equal(item.consecutiveCorrect, 0);

  // 3 consecutive passes graduate & cap streak at 3
  item = recordMistakeReview(item, true);
  item = recordMistakeReview(item, true);
  item = recordMistakeReview(item, true);
  assert.equal(item.consecutiveCorrect, 3);
  assert.equal(item.status, 'Đã xuất viện');

  // Upserting same prompt reopens graduated case without duplicating
  const updated = upsertMistakeCase([item], {
    question: { ...sampleQuestion, id: 'q-bio-reimport' },
    userAnswerSummary: 'Chọn C',
    diagnosis: 'Tính ẩu',
    now: new Date('2026-12-24T08:00:00Z'),
  });
  assert.equal(updated.length, 1);
  assert.equal(updated[0].status, 'Đang điều trị');
  assert.equal(updated[0].consecutiveCorrect, 0);
});

test('filters and computes stats for clinic cases', () => {
  const past = new Date('2026-12-20T00:00:00Z');
  const now = new Date('2026-12-22T00:00:00Z');
  const c1 = createMistakeCase({
    question: sampleQuestion,
    userAnswerSummary: 'Chọn B',
    diagnosis: 'Quên lý thuyết',
    now: past,
  });
  let c2 = createMistakeCase({
    question: { ...sampleQuestion, id: 'q-chem', subject: 'Hóa học', prompt: 'Ester' },
    userAnswerSummary: 'Chọn C',
    diagnosis: 'Tính ẩu',
    now: past,
  });
  c2 = recordMistakeReview(c2, true, now);
  c2 = recordMistakeReview(c2, true, now);
  c2 = recordMistakeReview(c2, true, now);

  const stats = getClinicStats([c1, c2], now);
  assert.equal(stats.activeCount, 1);
  assert.equal(stats.graduatedCount, 1);
  assert.equal(stats.dueCount, 1);

  const filtered = filterMistakeCases([c1, c2], {
    subject: 'Sinh học',
    status: 'Đang điều trị',
  });
  assert.equal(filtered.length, 1);
});

test('selects quick clinic questions prioritizing due mistakes, then flagged, then upcoming', () => {
  const now = new Date('2026-12-22T12:00:00Z');
  const q1: QuizQuestion = { ...sampleQuestion, id: 'due-1', subject: 'Sinh học', prompt: 'Due 1' };
  const q2: QuizQuestion = { ...sampleQuestion, id: 'upcoming-1', subject: 'Hóa học', prompt: 'Upcoming 1' };
  const q3: QuizQuestion = { ...sampleQuestion, id: 'flagged-1', subject: 'Toán học', prompt: 'Flagged 1' };

  const cDue = {
    ...createMistakeCase({
      question: q1,
      userAnswerSummary: 'B',
      diagnosis: 'Quên lý thuyết',
      now: new Date('2026-12-20T00:00:00Z'),
    }),
    nextReviewAt: '2026-12-21T00:00:00Z',
  };

  const cUpcoming = {
    ...createMistakeCase({
      question: q2,
      userAnswerSummary: 'C',
      diagnosis: 'Tính ẩu',
      now,
    }),
    nextReviewAt: '2026-12-25T00:00:00Z',
  };

  const flagged: FlaggedQuestionItem[] = [
    { question: q1, flaggedAt: '2026-12-22T09:00:00Z' }, // duplicate with due-1
    { question: q3, flaggedAt: '2026-12-22T10:00:00Z' },
  ];

  const pickedAll = selectQuickClinicQuestions({
    mistakes: [cUpcoming, cDue],
    flaggedQuestions: flagged,
    limit: 5,
    now,
  });

  assert.deepEqual(
    pickedAll.questions.map((q) => q.id),
    ['due-1', 'flagged-1', 'upcoming-1']
  );
  assert.equal(pickedAll.dueCount, 1);
  assert.equal(pickedAll.flaggedCount, 1);
  assert.equal(pickedAll.otherActiveCount, 1);

  const pickedMathOnly = selectQuickClinicQuestions({
    mistakes: [cUpcoming, cDue],
    flaggedQuestions: flagged,
    limit: 5,
    subjectFilter: 'Toán học',
    now,
  });
  assert.deepEqual(
    pickedMathOnly.questions.map((q) => q.id),
    ['flagged-1']
  );
});

test('upsertMistakeCase supports clearing note, refreshing explanation, and preserving streak on metadata edit', () => {
  const t0 = new Date('2026-12-22T08:00:00Z');
  let item = createMistakeCase({
    question: sampleQuestion,
    userAnswerSummary: 'Chọn B',
    diagnosis: 'Bị bẫy từ khóa',
    note: 'Ghi chú cũ',
    now: t0,
  });
  item = recordMistakeReview(item, true, new Date('2026-12-23T08:00:00Z'));
  item = recordMistakeReview(item, true, new Date('2026-12-24T08:00:00Z'));
  assert.equal(item.consecutiveCorrect, 2);

  const edited = upsertMistakeCase([item], {
    question: { ...sampleQuestion, explanation: 'Lời giải mới từ AI' },
    userAnswerSummary: 'Chọn B',
    diagnosis: 'Quên lý thuyết',
    note: '',
    preserveProgress: true,
    now: new Date('2026-12-24T09:00:00Z'),
  });
  assert.equal(edited.length, 1);
  assert.equal(edited[0].note, '');
  assert.equal(edited[0].diagnosis, 'Quên lý thuyết');
  assert.equal(edited[0].consecutiveCorrect, 2);
  assert.equal(edited[0].nextReviewAt, item.nextReviewAt);
  assert.equal(edited[0].question.explanation, 'Lời giải mới từ AI');
});
