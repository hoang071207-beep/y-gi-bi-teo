import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';

interface ApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  socket?: { remoteAddress?: string };
}

interface ApiResponse {
  status(code: number): ApiResponse;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
}

const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const RATE_LIMIT_MAX = 30;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const explainCache = new Map<string, string>();
const MAX_CACHE_SIZE = 500;

function getHeader(req: ApiRequest, name: string): string | undefined {
  const val = req.headers[name.toLowerCase()];
  return Array.isArray(val) ? val[0] : val;
}

function verifyPasscode(provided?: string, expected?: string): boolean {
  const exp = expected?.trim() ?? '';
  if (!exp) return true;
  const prov = provided?.trim() ?? '';
  if (!prov) return false;
  const expHash = crypto.createHash('sha256').update(exp).digest();
  const provHash = crypto.createHash('sha256').update(prov).digest();
  return crypto.timingSafeEqual(expHash, provHash);
}

function consumeRateLimit(ip: string): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const key = ip || 'unknown';
  const existing = rateBuckets.get(key);
  if (!existing || now >= existing.resetAt) {
    if (!existing && rateBuckets.size >= 5000) {
      const oldest = rateBuckets.keys().next().value;
      if (oldest !== undefined) rateBuckets.delete(oldest);
    }
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfterSeconds: Math.ceil(RATE_LIMIT_WINDOW_MS / 1000) };
  }
  if (existing.count >= RATE_LIMIT_MAX) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  existing.count += 1;
  return {
    allowed: true,
    retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
  };
}

function buildCacheKey(subject?: string, prompt?: string, summary?: string): string {
  const norm = (v?: string) => (v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return `${norm(subject)}|${norm(prompt)}|${norm(summary)}`;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!verifyPasscode(getHeader(req, 'x-app-passcode'), process.env.APP_PASSCODE)) {
    return res.status(401).json({
      code: 'PASSCODE_REQUIRED',
      error: 'Cần nhập đúng mã truy cập (APP_PASSCODE) để dùng tính năng Giải thích bằng AI.',
    });
  }

  let rawBody = req.body;
  if (typeof rawBody === 'string') {
    try {
      rawBody = JSON.parse(rawBody);
    } catch {
      return res.status(400).json({ error: 'Dữ liệu gửi lên không đúng định dạng JSON.' });
    }
  }

  const body = (rawBody ?? {}) as {
    prompt?: string;
    correctAnswerSummary?: string;
    subject?: string;
  };

  if (!body.prompt?.trim()) {
    return res.status(400).json({ error: 'Thiếu nội dung câu hỏi cần giải thích.' });
  }

  const cacheKey = buildCacheKey(body.subject, body.prompt, body.correctAnswerSummary);
  const cached = explainCache.get(cacheKey);
  if (cached) {
    explainCache.delete(cacheKey);
    explainCache.set(cacheKey, cached);
    return res.status(200).json({ explanation: cached, cached: true });
  }

  const forwarded = getHeader(req, 'x-forwarded-for');
  const clientIp = forwarded?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
  const rate = consumeRateLimit(clientIp);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    return res.status(429).json({
      code: 'RATE_LIMITED',
      error:
        'Bạn đã dùng hết 30 lượt AI trong giờ này. Bạn vẫn có thể tự ôn đáp án chuẩn hoặc thử lại sau ít phút nhé!',
    });
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return res.status(503).json({
      error: 'Chưa cấu hình GEMINI_API_KEY trong phần Environment Variables để dùng giải thích AI.',
    });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `Môn: ${body.subject || 'Khối B'}\nCâu hỏi: ${body.prompt}\nĐáp án chuẩn: ${body.correctAnswerSummary || 'Chưa rõ'}\n\nHãy giải thích ngắn gọn (3-5 câu), dễ hiểu vì sao đáp án đó đúng và chỉ ra mẹo tránh bẫy nếu có.`,
      config: {
        systemInstruction:
          'Bạn là gia sư ôn thi đại học khối B (Toán, Hóa, Sinh) tận tâm, giải thích súc tích, chuẩn kiến thức sách giáo khoa Việt Nam bằng tiếng Việt.',
      },
    });

    const explanation = response.text?.trim();
    if (!explanation) {
      return res.status(502).json({ error: 'Không nhận được lời giải từ AI.' });
    }
    if (explainCache.size >= MAX_CACHE_SIZE) {
      const oldest = explainCache.keys().next().value;
      if (oldest !== undefined) explainCache.delete(oldest);
    }
    explainCache.set(cacheKey, explanation);
    return res.status(200).json({ explanation, cached: false });
  } catch (err) {
    console.error('explain-question error:', err);
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeDetail = rawMsg.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[KEY]').slice(0, 180);
    return res.status(500).json({
      error: `Không thể tạo giải thích từ AI lúc này (${safeDetail}).`,
    });
  }
}
