import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSeedItemsById } from './seedMerge';

test('merges only unseen seed items without overwriting user data or deleted seeds', () => {
  const current = [
    { id: 'seed-1', title: 'User edited seed 1' },
    { id: 'user-1', title: 'User custom quiz' },
  ];
  const seeds = [
    { id: 'seed-1', title: 'Original seed 1' },
    { id: 'seed-2', title: 'Deleted by user earlier' },
    { id: 'seed-3', title: 'Brand new seed 3' },
  ];
  const seenSeedIds = ['seed-1', 'seed-2'];

  const result = mergeSeedItemsById(current, seeds, seenSeedIds);
  assert.equal(result.addedCount, 1);
  assert.deepEqual(result.items, [
    { id: 'seed-1', title: 'User edited seed 1' },
    { id: 'user-1', title: 'User custom quiz' },
    { id: 'seed-3', title: 'Brand new seed 3' },
  ]);
  assert.deepEqual(result.nextSeenSeedIds, ['seed-1', 'seed-2', 'seed-3']);
});
