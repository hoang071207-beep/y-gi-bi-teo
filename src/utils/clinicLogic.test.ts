import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMistakeCase,
  recordMistakeReview,
  filterMistakeCases,
  getClinicStats,
} from './clinicLogic';
import type { QuizQuestion } from '../types/study';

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

test('graduates mistake case after 3 consecutive passes (1d -> 3d -> 7d) and resets streak on fail', () => {
  const t0 = new Date('2026-12-22T08:00:00Z');
  let item = createMistakeCase({
    question: sampleQuestion,
    userAnswerSummary: 'Chọn B',
    diagnosis: 'Bị bẫy từ khóa',
    now: t0,
  });

  assert.equal(item.status, 'Đang điều trị');
  assert.equal(item.consecutiveCorrect, 0);
  // Initial interval: 1 day (24h)
  assert.equal(
    new Date(item.nextReviewAt).getTime() - t0.getTime(),
    24 * 3600 * 1000
  );

  const t1 = new Date('2026-12-23T08:00:00Z');
  item = recordMistakeReview(item, true, t1);
  assert.equal(item.consecutiveCorrect, 1);
  assert.equal(item.status, 'Đang điều trị');
  // Second interval: 3 days (72h)
  assert.equal(
    new Date(item.nextReviewAt).getTime() - t1.getTime(),
    72 * 3600 * 1000
  );

  const t2 = new Date('2026-12-26T08:00:00Z');
  item = recordMistakeReview(item, true, t2);
  assert.equal(item.consecutiveCorrect, 2);
  // Third interval: 7 days (168h)
  assert.equal(
    new Date(item.nextReviewAt).getTime() - t2.getTime(),
    168 * 3600 * 1000
  );

  // Fail resets streak back to 0 and 1-day interval
  const tFail = new Date('2026-12-27T08:00:00Z');
  item = recordMistakeReview(item, false, tFail);
  assert.equal(item.consecutiveCorrect, 0);
  assert.equal(
    new Date(item.nextReviewAt).getTime() - tFail.getTime(),
    24 * 3600 * 1000
  );

  // 3 consecutive passes graduate
  item = recordMistakeReview(item, true);
  item = recordMistakeReview(item, true);
  item = recordMistakeReview(item, true);
  assert.equal(item.consecutiveCorrect, 3);
  assert.equal(item.status, 'Đã xuất viện');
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
