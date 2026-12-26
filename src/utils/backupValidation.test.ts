import test from 'node:test';
import assert from 'node:assert/strict';
import { validateBackupPayload } from './backupValidation';

test('rejects corrupt backups and accepts well-formed ones', () => {
  assert.equal(validateBackupPayload(null).ok, false);
  assert.equal(validateBackupPayload([]).ok, false);
  assert.equal(validateBackupPayload({}).ok, false);
  assert.equal(validateBackupPayload({ quizzes: [null] }).ok, false);
  assert.equal(validateBackupPayload({ quizzes: 'x' }).ok, false);
  assert.equal(
    validateBackupPayload({ quizzes: [{ id: 'q', title: 't', questions: [{ id: '1', type: 'bad', prompt: 'p' }] }] }).ok,
    false
  );
  assert.equal(validateBackupPayload({ flaggedQuestions: [{ question: null }] }).ok, false);
  // Missing front/back on flashcards must be rejected
  assert.equal(validateBackupPayload({ flashcards: [{ id: 'f' }] }).ok, false);
  // Missing or non-positive durationMinutes on quiz must be rejected
  assert.equal(
    validateBackupPayload({
      quizzes: [{ id: 'q', title: 't', questions: [{ id: '1', type: 'mcq', prompt: 'p' }] }],
    }).ok,
    false
  );
  assert.equal(
    validateBackupPayload({
      quizzes: [{ id: 'q', title: 't', durationMinutes: -5, questions: [] }],
    }).ok,
    false
  );
  // Corrupted options/subItems, mistakes, notes, scoreHistory, profile must be rejected
  assert.equal(
    validateBackupPayload({
      quizzes: [
        {
          id: 'q',
          title: 't',
          durationMinutes: 30,
          questions: [{ id: '1', type: 'mcq', prompt: 'p', options: [null] }],
        },
      ],
    }).ok,
    false
  );
  assert.equal(
    validateBackupPayload({
      quizzes: [
        {
          id: 'q',
          title: 't',
          durationMinutes: 30,
          questions: [
            { id: '1', type: 'true_false', prompt: 'p', subItems: [{ label: 'a', text: 'x', isTrue: 'yes' }] },
          ],
        },
      ],
    }).ok,
    false
  );
  assert.equal(validateBackupPayload({ mistakes: [{ id: 'm1' }] }).ok, false);
  assert.equal(validateBackupPayload({ notes: [{ id: 'n1', text: 123 }] }).ok, false);
  assert.equal(validateBackupPayload({ profile: { targetScore: 'abc' } }).ok, false);
  assert.equal(validateBackupPayload({ scoreHistory: [{ id: 's1' }] }).ok, false);

  const good = validateBackupPayload({
    profile: { studentName: 'An', targetScore: 28.5, completedShifts: 3, totalFocusMinutes: 75 },
    quizzes: [
      {
        id: 'q',
        title: 't',
        durationMinutes: 45,
        questions: [
          {
            id: '1',
            type: 'mcq',
            prompt: 'p',
            options: [
              { label: 'A', text: 'One' },
              { label: 'B', text: 'Two' },
            ],
            correctOption: 'A',
          },
        ],
      },
    ],
    mistakes: [
      {
        id: 'm1',
        question: { id: '1', type: 'mcq', prompt: 'p' },
        diagnosis: 'Tính ẩu',
        note: '',
        consecutiveCorrect: 1,
        status: 'Đang điều trị',
      },
    ],
    notes: [{ id: 'n1', text: 'Cố lên!', author: 'Me', category: 'Động viên' }],
    flashcards: [{ id: 'f', front: 'Câu hỏi', back: 'Đáp án', mastered: false }],
    scoreHistory: [
      {
        id: 'h1',
        quizId: 'q',
        quizTitle: 't',
        subject: 'Sinh học',
        scoreOutOfTen: 9.5,
        correctCount: 9,
        totalCount: 10,
        elapsedSeconds: 300,
        submittedAt: '2026-12-22T10:00:00Z',
      },
    ],
    flaggedQuestions: [
      { question: { id: '1', type: 'mcq', prompt: 'p' }, flaggedAt: '2026-12-22T10:00:00Z' },
    ],
  });
  assert.equal(good.ok, true);

  const withEnglishPassage = validateBackupPayload({
    quizzes: [
      {
        id: 'eng-1',
        title: 'Đề Tiếng Anh 1116',
        durationMinutes: 50,
        questions: [
          {
            id: 'q1',
            type: 'mcq',
            subject: 'Tiếng Anh',
            prompt: 'Chọn đáp án đúng cho chỗ trống (6).',
            passageTitle: 'Read the following passage (Questions 6–10)',
            passage: 'Money has many ironies...',
            options: [
              { label: 'A', text: 'opt A' },
              { label: 'B', text: 'opt B' },
            ],
            correctOption: 'A',
          },
        ],
      },
    ],
  });
  assert.equal(withEnglishPassage.ok, true);
});
