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
  const good = validateBackupPayload({
    quizzes: [{ id: 'q', title: 't', questions: [{ id: '1', type: 'mcq', prompt: 'p' }] }],
    mistakes: [],
    flashcards: [{ id: 'f' }],
  });
  assert.equal(good.ok, true);
});
