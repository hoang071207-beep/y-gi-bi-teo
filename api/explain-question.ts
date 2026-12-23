import { GoogleGenAI } from '@google/genai';
import {
  BoundedExplainCache,
  createRateLimiter,
  verifyPasscode,
} from '../src/utils/serverHelpers.js';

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

const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const rateLimiter = createRateLimiter({ maxRequests: 30, windowMs: 60 * 60 * 1000 });
const explainCache = new BoundedExplainCache(500);

function getHeader(req: ApiRequest, name: string): string | undefined {
  const val = req.headers[name.toLowerCase()];
  return Array.isArray(val) ? val[0] : val;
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

  const cacheKey = BoundedExplainCache.buildKey({
    subject: body.subject,
    prompt: body.prompt,
    correctAnswerSummary: body.correctAnswerSummary,
  });
  const cached = explainCache.get(cacheKey);
  if (cached) {
    return res.status(200).json({ explanation: cached, cached: true });
  }

  const forwarded = getHeader(req, 'x-forwarded-for');
  const clientIp = forwarded?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
  const rate = rateLimiter.consume(clientIp);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    return res.status(429).json({
      code: 'RATE_LIMITED',
      error:
        'Bạn đã dùng hết 30 lượt AI trong giờ này. Bạn vẫn có thể tự ôn đáp án chuẩn hoặc thử lại sau ít phút nhé!',
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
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
    explainCache.set(cacheKey, explanation);
    return res.status(200).json({ explanation, cached: false });
  } catch (err) {
    console.error('explain-question error:', err);
    return res.status(500).json({
      error: 'Không thể tạo giải thích từ AI lúc này. Vui lòng thử lại sau.',
    });
  }
}
