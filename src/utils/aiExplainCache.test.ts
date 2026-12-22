import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCachedAiExplanation,
  setCachedAiExplanation,
  type StorageLike,
} from './aiExplainCache';

function createMemoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
}

test('caches AI explanations by both question ID and content fingerprint', () => {
  const storage = createMemoryStorage();
  const q1 = {
    id: 'q-101',
    subject: 'Sinh học' as const,
    prompt: 'Quá trình nhân đôi ADN diễn ra theo nguyên tắc nào?',
  };

  assert.equal(getCachedAiExplanation(q1, 'Đáp án A', storage), undefined);

  setCachedAiExplanation(
    q1,
    'Đáp án A',
    'Nhân đôi ADN diễn ra theo nguyên tắc bổ sung và bán bảo tồn.',
    storage
  );

  // Hit by exact ID
  assert.match(
    getCachedAiExplanation(q1, 'Đáp án A', storage) ?? '',
    /bán bảo tồn/
  );

  // Hit by content fingerprint even when re-imported with a brand new ID
  const reimported = {
    id: 'q-999-new',
    subject: 'Sinh học' as const,
    prompt: '  Quá trình nhân đôi ADN diễn ra theo nguyên tắc nào? ',
  };
  assert.match(
    getCachedAiExplanation(reimported, 'đáp án a', storage) ?? '',
    /bán bảo tồn/
  );
});
