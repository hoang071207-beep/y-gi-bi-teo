import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BoundedExplainCache,
  createRateLimiter,
  safeParseJson,
  verifyPasscode,
} from './serverHelpers';

test('safeParseJson strips markdown fences and whitespace cleanly', () => {
  const wrapped = "```json\n  { \"title\": \"Đề Sinh\", \"questions\": [1, 2] } \n```";
  const parsed = safeParseJson<{ title: string; questions: number[] }>(wrapped);
  assert.equal(parsed.title, 'Đề Sinh');
  assert.deepEqual(parsed.questions, [1, 2]);

  const withPreamble = "Đây là kết quả:\n```\n{\"ok\":true}\n```\nChúc học tốt!";
  assert.deepEqual(safeParseJson<{ ok: boolean }>(withPreamble), { ok: true });
});

test('createRateLimiter caps requests at 30 per hour per IP and resets after window', () => {
  const limiter = createRateLimiter({ maxRequests: 30, windowMs: 3600_000 });
  const start = 1_000_000;

  for (let i = 0; i < 30; i++) {
    const res = limiter.consume('1.2.3.4', start + i * 1000);
    assert.equal(res.allowed, true);
  }

  const blocked = limiter.consume('1.2.3.4', start + 40_000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);

  // Different IP is still allowed
  assert.equal(limiter.consume('5.6.7.8', start + 40_000).allowed, true);

  // Same IP allowed again after 1 hour
  assert.equal(limiter.consume('1.2.3.4', start + 3600_001).allowed, true);
});

test('BoundedExplainCache evicts oldest entry when exceeding 500 items', () => {
  const cache = new BoundedExplainCache(500);
  for (let i = 0; i < 500; i++) {
    cache.set(`key-${i}`, `val-${i}`);
  }
  assert.equal(cache.size, 500);

  // Touch key-0 so key-1 becomes oldest
  assert.equal(cache.get('key-0'), 'val-0');
  cache.set('key-500', 'val-500');

  assert.equal(cache.size, 500);
  assert.equal(cache.get('key-0'), 'val-0');
  assert.equal(cache.get('key-1'), undefined);
  assert.equal(cache.get('key-500'), 'val-500');
});

test('verifyPasscode skips check when unset and enforces exact match when set', () => {
  assert.equal(verifyPasscode(undefined, undefined), true);
  assert.equal(verifyPasscode('', ''), true);
  assert.equal(verifyPasscode(undefined, 'secret-y-2026'), false);
  assert.equal(verifyPasscode('wrong', 'secret-y-2026'), false);
  assert.equal(verifyPasscode('secret-y-2026', 'secret-y-2026'), true);
});
