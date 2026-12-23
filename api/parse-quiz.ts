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

const GEMINI_MODEL = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
const FALLBACK_MODELS = [
  GEMINI_MODEL,
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-3-flash-preview',
].filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx);
const RATE_LIMIT_MAX = 30;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function isRetryableModelError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number })?.status;
  return (
    status === 503 ||
    status === 429 ||
    status === 404 ||
    /503|429|404|UNAVAILABLE|NOT_FOUND|high demand|overloaded|RESOURCE_EXHAUSTED/i.test(msg)
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const QUIZ_JSON_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Short Vietnamese title for the exam pack' },
    subject: {
      type: 'string',
      enum: ['Sinh học', 'Hóa học', 'Toán học', 'Khác'],
      description: 'Detected subject',
    },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: ['mcq', 'true_false', 'short_answer'],
          },
          subject: {
            type: 'string',
            enum: ['Sinh học', 'Hóa học', 'Toán học', 'Khác'],
          },
          prompt: { type: 'string' },
          options: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string', enum: ['A', 'B', 'C', 'D'] },
                text: { type: 'string' },
              },
              required: ['label', 'text'],
            },
          },
          correctOption: { type: 'string', enum: ['A', 'B', 'C', 'D'] },
          subItems: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string', enum: ['a', 'b', 'c', 'd'] },
                text: { type: 'string' },
                isTrue: { type: 'boolean' },
              },
              required: ['label', 'text', 'isTrue'],
            },
          },
          correctAnswerText: { type: 'string' },
          explanation: { type: 'string' },
        },
        required: ['type', 'subject', 'prompt'],
      },
    },
  },
  required: ['title', 'subject', 'questions'],
};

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

function safeParseJson<T = unknown>(rawText: string): T {
  let cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  const firstBracket = cleaned.indexOf('[');
  if (firstBrace >= 0 || firstBracket >= 0) {
    const startIdx =
      firstBrace >= 0 && firstBracket >= 0
        ? Math.min(firstBrace, firstBracket)
        : Math.max(firstBrace, firstBracket);
    const lastIdx = cleaned.lastIndexOf(cleaned[startIdx] === '[' ? ']' : '}');
    if (lastIdx > startIdx) {
      cleaned = cleaned.slice(startIdx, lastIdx + 1).trim();
    }
  }

  return JSON.parse(cleaned) as T;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!verifyPasscode(getHeader(req, 'x-app-passcode'), process.env.APP_PASSCODE)) {
    return res.status(401).json({
      code: 'PASSCODE_REQUIRED',
      error:
        'Cần nhập đúng mã truy cập (APP_PASSCODE) để dùng tính năng AI. Bạn vẫn có thể dùng chế độ Phân tích nhanh (Offline) hoàn toàn miễn phí.',
    });
  }

  const forwarded = getHeader(req, 'x-forwarded-for');
  const clientIp = forwarded?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
  const rate = consumeRateLimit(clientIp);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    return res.status(429).json({
      code: 'RATE_LIMITED',
      error:
        'Bạn đã dùng hết 30 lượt AI trong giờ này. Hãy chuyển sang nút "Phân tích nhanh (Offline)" cho file Word/.txt hoặc thử lại sau ít phút nhé!',
    });
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return res.status(503).json({
      error:
        'Chưa cấu hình GEMINI_API_KEY cho tính năng AI đọc ảnh/PDF. Bạn vẫn có thể dùng nút "Phân tích nhanh (Offline)" cho file .docx/.txt/.md/.csv/.json hoặc văn bản thuần.',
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
    text?: string;
    fileBase64?: string;
    mimeType?: string;
    fileName?: string;
    titleHint?: string;
  };

  if ((!body.text || !body.text.trim()) && !body.fileBase64) {
    return res.status(400).json({
      error: 'Vui lòng dán nội dung câu hỏi hoặc tải lên một tệp đề thi.',
    });
  }

  const ALLOWED_MIMES = new Set([
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
  ]);
  if (body.fileBase64 && body.mimeType && !ALLOWED_MIMES.has(body.mimeType)) {
    return res.status(400).json({
      error: 'Định dạng tệp chưa hỗ trợ cho AI. Hãy dùng PDF hoặc ảnh PNG/JPG/WebP.',
    });
  }
  if (body.fileBase64 && body.fileBase64.length > 4.4 * 1024 * 1024) {
    return res.status(413).json({
      error: 'Tệp vượt quá giới hạn dung lượng xử lý. Hãy nén nhỏ tệp hoặc chia nhỏ trang.',
    });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });

    const systemInstruction = `Bạn là trợ lý chuyển đổi đề thi THPT / đại học khối B (Toán, Hóa, Sinh) tại Việt Nam sang JSON có cấu trúc.
Quy tắc bắt buộc:
1. Trích xuất ĐẦY ĐỦ tất cả câu hỏi có trong tài liệu hoặc văn bản theo đúng thứ tự.
2. Phân loại đúng dạng câu hỏi:
   - "mcq": trắc nghiệm 4 lựa chọn A, B, C, D (điền options và correctOption).
   - "true_false": câu hỏi Đúng/Sai gồm 4 ý a, b, c, d (điền subItems với isTrue: true/false).
   - "short_answer": câu trả lời ngắn / tự luận điền số (điền correctAnswerText).
3. Nếu đáp án nằm ở bảng đáp án cuối tài liệu hoặc đánh dấu (*, gạch chân, tô đậm), hãy ghép chính xác về từng câu.
4. Viết phần explanation ngắn gọn, rõ ràng bằng tiếng Việt để học sinh hiểu vì sao chọn đáp án đó.`;

    const promptText = `Hãy phân tích nội dung đề thi sau (tên file gợi ý: ${body.fileName || 'Không rõ'}, tiêu đề gợi ý: ${body.titleHint || 'Đề ôn thi'}) và xuất JSON theo schema.${body.text ? `\n\nNội dung văn bản:\n${body.text}` : ''}`;

    const parts: Array<Record<string, unknown>> = [];
    if (body.fileBase64 && body.mimeType) {
      parts.push({
        inlineData: {
          mimeType: body.mimeType,
          data: body.fileBase64,
        },
      });
    }
    parts.push({ text: promptText });

    let rawOutput = '';
    let lastError: unknown = null;

    for (let i = 0; i < FALLBACK_MODELS.length; i += 1) {
      const modelName = FALLBACK_MODELS[i];
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: [{ role: 'user', parts: parts as never }],
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseJsonSchema: QUIZ_JSON_SCHEMA,
          },
        });
        const text = response.text?.trim();
        if (text) {
          rawOutput = text;
          break;
        }
      } catch (err) {
        lastError = err;
        console.warn(`parse-quiz model ${modelName} failed:`, err);
        if (!isRetryableModelError(err) || i === FALLBACK_MODELS.length - 1) {
          break;
        }
        await sleep(300);
      }
    }

    if (!rawOutput) {
      if (lastError && isRetryableModelError(lastError)) {
        return res.status(503).json({
          error:
            'Máy chủ AI Gemini đang quá tải tạm thời. Bạn có thể bấm thử lại sau vài giây hoặc dùng "Phân tích nhanh (Offline)" miễn phí nhé!',
        });
      }
      if (lastError) {
        throw lastError;
      }
      return res.status(502).json({
        error: 'AI không trả về dữ liệu đề thi. Vui lòng thử lại hoặc dùng Phân tích nhanh.',
      });
    }

    const parsed = safeParseJson<{
      title?: string;
      subject?: string;
      questions?: Array<Record<string, unknown>>;
    }>(rawOutput);

    const questions = (parsed.questions ?? []).map((q, idx) => ({
      id: `ai-q-${Date.now()}-${idx + 1}`,
      type: q.type ?? 'mcq',
      subject: q.subject ?? parsed.subject ?? 'Khác',
      prompt: String(q.prompt ?? '').trim(),
      options: Array.isArray(q.options) ? q.options : undefined,
      correctOption: q.correctOption ?? undefined,
      subItems: Array.isArray(q.subItems) ? q.subItems : undefined,
      correctAnswerText: q.correctAnswerText ? String(q.correctAnswerText) : undefined,
      explanation: q.explanation ? String(q.explanation) : undefined,
    }));

    return res.status(200).json({
      title: parsed.title || body.titleHint || 'Đề thi trích xuất bằng AI',
      subject: parsed.subject || 'Khác',
      questions,
    });
  } catch (err) {
    console.error('parse-quiz error:', err);
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeDetail = rawMsg.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[KEY]').slice(0, 180);
    return res.status(500).json({
      error: `Không thể phân tích tài liệu qua AI (${safeDetail}). Bạn vẫn có thể dùng Phân tích nhanh (Offline).`,
    });
  }
}
