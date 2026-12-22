import test from 'node:test';
import assert from 'node:assert/strict';
import { getDaysSince, shouldShowBackupReminder } from './backupReminder';

test('shows backup reminder only when >7 days elapsed and not recently dismissed', () => {
  const now = new Date('2026-12-22T12:00:00Z');

  assert.equal(
    shouldShowBackupReminder(
      {
        trackingStartedAt: '2026-12-01T00:00:00Z',
        lastBackupAt: '2026-12-20T00:00:00Z',
      },
      now
    ),
    false
  );

  assert.equal(
    shouldShowBackupReminder(
      {
        trackingStartedAt: '2026-12-01T00:00:00Z',
        lastBackupAt: '2026-12-14T00:00:00Z',
      },
      now
    ),
    true
  );

  assert.equal(
    shouldShowBackupReminder(
      {
        trackingStartedAt: '2026-12-10T00:00:00Z',
      },
      now
    ),
    true
  );

  assert.equal(
    shouldShowBackupReminder(
      {
        trackingStartedAt: '2026-12-10T00:00:00Z',
        dismissedAt: '2026-12-20T00:00:00Z',
      },
      now
    ),
    false
  );

  assert.equal(getDaysSince('2026-12-15T12:00:00Z', now), 7);
});
