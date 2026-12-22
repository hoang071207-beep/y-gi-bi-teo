import crypto from 'node:crypto';

export function safeParseJson<T = unknown>(rawText: string): T {
  let cleaned = rawText.trim();

  // Strip ```json ... ``` or ``` ... ``` fences anywhere wrapping the JSON
  cleaned = cleaned
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  // If still wrapped or prefixed/suffixed with stray prose, extract outermost JSON object/array
  const firstBrace = cleaned.indexOf('{');
  const firstBracket = cleaned.indexOf('[');
  const hasBrace = firstBrace >= 0;
  const hasBracket = firstBracket >= 0;

  if (hasBrace || hasBracket) {
    const startIdx =
      hasBrace && hasBracket
        ? Math.min(firstBrace, firstBracket)
        : hasBrace
          ? firstBrace
          : firstBracket;
    const isArray = cleaned[startIdx] === '[';
    const lastIdx = cleaned.lastIndexOf(isArray ? ']' : '}');
    if (lastIdx > startIdx && startIdx > 0) {
      cleaned = cleaned.slice(startIdx, lastIdx + 1).trim();
    } else if (lastIdx > startIdx && lastIdx < cleaned.length - 1) {
      cleaned = cleaned.slice(startIdx, lastIdx + 1).trim();
    }
  }

  return JSON.parse(cleaned) as T;
}

export interface RateLimitEntry {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options?: {
  maxRequests?: number;
  windowMs?: number;
  maxTrackedIps?: number;
}) {
  const maxRequests = options?.maxRequests ?? 30;
  const windowMs = options?.windowMs ?? 60 * 60 * 1000;
  const maxTrackedIps = options?.maxTrackedIps ?? 5000;
  const buckets = new Map<string, RateLimitEntry>();

  return {
    consume(ip: string, nowMs: number = Date.now()): {
      allowed: boolean;
      remaining: number;
      retryAfterSeconds: number;
    } {
      const key = ip || 'unknown';
      const existing = buckets.get(key);

      if (!existing || nowMs >= existing.resetAt) {
        if (!existing && buckets.size >= maxTrackedIps) {
          const oldestKey = buckets.keys().next().value;
          if (oldestKey !== undefined) buckets.delete(oldestKey);
        }
        buckets.set(key, { count: 1, resetAt: nowMs + windowMs });
        return {
          allowed: true,
          remaining: Math.max(0, maxRequests - 1),
          retryAfterSeconds: Math.ceil(windowMs / 1000),
        };
      }

      if (existing.count >= maxRequests) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
        };
      }

      existing.count += 1;
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - existing.count),
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
      };
    },
    clear() {
      buckets.clear();
    },
  };
}

export class BoundedExplainCache {
  private readonly cache = new Map<string, string>();
  private readonly maxSize: number;

  constructor(maxSize = 500) {
    this.maxSize = maxSize;
  }

  static buildKey(params: {
    subject?: string;
    prompt: string;
    correctAnswerSummary?: string;
  }): string {
    const norm = (v?: string) => (v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    return `${norm(params.subject)}|${norm(params.prompt)}|${norm(params.correctAnswerSummary)}`;
  }

  get(key: string): string | undefined {
    const val = this.cache.get(key);
    if (val === undefined) return undefined;
    // Refresh recency for LRU behavior
    this.cache.delete(key);
    this.cache.set(key, val);
    return val;
  }

  set(key: string, value: string): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxSize) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, value);
  }

  get size(): number {
    return this.cache.size;
  }
}

export function verifyPasscode(
  providedPasscode: string | undefined,
  expectedPasscode: string | undefined
): boolean {
  const expected = expectedPasscode?.trim() ?? '';
  if (!expected) return true;
  const provided = providedPasscode?.trim() ?? '';
  if (!provided) return false;

  const expectedHash = crypto.createHash('sha256').update(expected).digest();
  const providedHash = crypto.createHash('sha256').update(provided).digest();
  return crypto.timingSafeEqual(expectedHash, providedHash);
}
