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
const GEMINI_MODELS = [
  GEMINI_MODEL,
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-3-flash-preview',
].filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx);

const GROQ_MODELS = ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'];
const OPENROUTER_MODELS = [
  'meta-llama/llama-3.3-70b-instruct:free',
  'google/gemma-3-27b-it:free',
];

const RATE_LIMIT_MAX = 30;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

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

const ANSWER_KEY_JSON_SCHEMA = {
  type: 'object',
  properties: {
    answers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          number: { type: 'integer', description: '1-based question number' },
          correctOption: { type: 'string', enum: ['A', 'B', 'C', 'D'] },
          trueFalseMap: {
            type: 'object',
            properties: {
              a: { type: 'boolean' },
              b: { type: 'boolean' },
              c: { type: 'boolean' },
              d: { type: 'boolean' },
            },
          },
          correctAnswerText: { type: 'string' },
          explanation: { type: 'string' },
        },
        required: ['number'],
      },
    },
  },
  required: ['answers'],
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

function getGeminiKeys(): string[] {
  const rawList = [
    ...(process.env.GEMINI_API_KEYS || '').split(/[,\n;]+/),
    process.env.GEMINI_API_KEY || '',
  ];
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const raw of rawList) {
    const trimmed = raw.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      keys.push(trimmed);
    }
  }
  return keys;
}

function safeParseJson<T>(raw: string): T {
  const cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  const jsonSlice =
    firstBrace !== -1 && lastBrace > firstBrace
      ? cleaned.slice(firstBrace, lastBrace + 1)
      : cleaned;
  return JSON.parse(jsonSlice) as T;
}

function cleanOptionText(label: string, text: string): string {
  const trimmed = text.trim();
  const prefixRe = new RegExp(`^[*✓✔●•→\\s]*${label}[\\.)\\]:\\s-]+`, 'i');
  return trimmed.replace(prefixRe, '').trim() || trimmed;
}

async function callOpenAICompatibleJson(params: {
  url: string;
  apiKey: string;
  model: string;
  systemInstruction: string;
  userPrompt: string;
  extraHeaders?: Record<string, string>;
}): Promise<string> {
  const res = await fetch(params.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.apiKey}`,
      ...(params.extraHeaders ?? {}),
    },
    body: JSON.stringify({
      model: params.model,
      temperature: 0.1,
      max_tokens: 6000,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: params.userPrompt },
      ],
    }),
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 140)}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content?.trim() || '';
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
        'Cần nhập đúng mã truy cập (APP_PASSCODE) để dùng tính năng AI. Bạn vẫn có thể dùng Phân tích nhanh (Offline) hoàn toàn miễn phí.',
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

  let rawBody = req.body;
  if (typeof rawBody === 'string') {
    try {
      rawBody = JSON.parse(rawBody);
    } catch {
      return res.status(400).json({ error: 'Dữ liệu gửi lên không đúng định dạng JSON.' });
    }
  }

  const body = (rawBody ?? {}) as {
    mode?: 'quiz' | 'answer_key';
    text?: string;
    fileBase64?: string;
    mimeType?: string;
    fileName?: string;
    titleHint?: string;
    questionCount?: number;
  };

  if ((!body.text || !body.text.trim()) && !body.fileBase64) {
    return res.status(400).json({
      error: 'Vui lòng dán nội dung câu hỏi hoặc tải lên một tệp đề thi.',
    });
  }
  if (body.fileBase64 && body.fileBase64.length > 4.4 * 1024 * 1024) {
    return res.status(413).json({
      error: 'Tệp vượt quá giới hạn dung lượng xử lý. Hãy nén nhỏ tệp hoặc chia nhỏ trang.',
    });
  }

  const geminiKeys = getGeminiKeys();
  const groqKey = process.env.GROQ_API_KEY?.trim() || '';
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim() || '';

  const hasBinary = Boolean(body.fileBase64 && body.mimeType);
  if (!geminiKeys.length && (hasBinary || (!groqKey && !openRouterKey))) {
    return res.status(503).json({
      error:
        'Chưa cấu hình GEMINI_API_KEY trong Environment Variables cho tính năng AI đọc ảnh/PDF. Bạn vẫn có thể dùng "Phân tích nhanh (Offline)" cho file .docx/.txt.',
    });
  }

  const isAnswerKeyMode = body.mode === 'answer_key';

  const systemInstruction = isAnswerKeyMode
    ? `Bạn là trợ lý trích xuất BẢNG ĐÁP ÁN đề thi THPT / đại học khối B (Toán, Hóa, Sinh) sang JSON chính xác tuyệt đối.
Quy tắc bắt buộc:
1. Trích xuất ĐẦY ĐỦ số thứ tự câu (number: 1, 2, 3...) và đáp án tương ứng từ bảng đáp án, ảnh chụp hoặc văn bản.
2. Với câu trắc nghiệm: điền "correctOption" ("A"|"B"|"C"|"D").
3. Với câu Đúng/Sai 4 ý: điền "trueFalseMap": {"a": true/false, "b": true/false, "c": true/false, "d": true/false}.
4. Với câu trả lời ngắn: điền "correctAnswerText" (giữ nguyên số/dấu phẩy).
5. Chỉ điền "explanation" nếu tài liệu có sẵn lời giải; nếu không có thì để trống.`
    : `Bạn là trợ lý chuyển đổi đề thi THPT / đại học khối B (Toán, Hóa, Sinh) tại Việt Nam sang JSON có cấu trúc chính xác tuyệt đối.
Quy tắc bắt buộc:
1. Trích xuất ĐẦY ĐỦ 100% tất cả câu hỏi theo đúng thứ tự, GIỮ NGUYÊN VĂN nội dung câu hỏi và công thức (bọc công thức bằng $...$ nếu cần). Không bỏ sót, không tự chế thêm câu.
2. Phân loại đúng dạng câu hỏi:
   - "mcq": trắc nghiệm 4 lựa chọn A, B, C, D. Điền options (không lặp lại chữ "A."/"B." ở đầu text).
   - "true_false": câu Đúng/Sai 4 ý a, b, c, d (điền subItems).
   - "short_answer": câu trả lời ngắn / điền số (điền correctAnswerText).
3. NHẬN DIỆN ĐÁP ÁN TRỰC QUAN CỰC KỲ CẨN THẬN (đặc biệt trên ảnh chụp & PDF):
   - Quan sát kỹ từng đáp án A, B, C, D (và a, b, c, d): nếu một phương án được **IN ĐẬM (bold)**, **GẠCH CHÂN (underlined)**, **TÔ MÀU / HIGHLIGHT** (đỏ, xanh, vàng), **KHOANH TRÒN**, hoặc có **KÝ HIỆU** kế bên (*, ✓, ✔, ●, →, [x]), thì ĐÓ CHÍNH LÀ ĐÁP ÁN ĐÚNG — hãy điền ngay vào "correctOption" (hoặc isTrue).
   - Nếu có bảng đáp án ở cuối tài liệu, hãy ghép chính xác về từng câu.
   - Nếu câu hỏi KHÔNG có bất kỳ dấu hiệu đáp án nào trong tài liệu, HÃY ĐỂ TRỐNG "correctOption" / "correctAnswerText" (đừng đoán bừa) để người dùng nạp file đáp án riêng.
4. CHỈ điền "explanation" khi tài liệu gốc ĐÃ CÓ SẴN lời giải. Nếu tài liệu chưa có lời giải, hãy để trống (không tự viết thêm để tránh cắt ngang JSON).`;

  const promptText = isAnswerKeyMode
    ? `Trích xuất toàn bộ đáp án theo đúng số thứ tự câu (gợi ý số câu trong đề: ${body.questionCount || 'không rõ'}, tên file: ${body.fileName || 'Không rõ'}) và xuất JSON đúng schema.${body.text ? `\n\nNội dung bảng đáp án:\n${body.text}` : ''}`
    : `Phân tích nội dung đề thi sau (tên file: ${body.fileName || 'Không rõ'}, tiêu đề gợi ý: ${body.titleHint || 'Đề ôn thi'}) và xuất JSON đúng schema.${body.text ? `\n\nNội dung văn bản:\n${body.text}` : ''}`;

  const schema = isAnswerKeyMode ? ANSWER_KEY_JSON_SCHEMA : QUIZ_JSON_SCHEMA;
  const parts: Array<Record<string, unknown>> = [];
  if (hasBinary) {
    parts.push({
      inlineData: {
        mimeType: body.mimeType,
        data: body.fileBase64,
      },
    });
  }
  parts.push({ text: promptText });

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

  let rawOutput = '';
  let lastError: unknown = null;
  const deadline = Date.now() + 48000;
  const hasTime = () => Date.now() < deadline;

  // Tier 1: Gemini (multi-key × multi-model, supports images, PDFs, and text)
  for (const apiKey of geminiKeys) {
    if (rawOutput || !hasTime()) break;
    const ai = new GoogleGenAI({ apiKey });
    for (const modelName of GEMINI_MODELS) {
      if (!hasTime()) break;
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model: modelName,
            contents: [{ role: 'user', parts: parts as never }],
            config: {
              systemInstruction,
              temperature: 0.1,
              maxOutputTokens: 8192,
              responseMimeType: 'application/json',
              responseJsonSchema: schema,
            },
          }),
          20000,
          `Gemini(${modelName})`
        );
        const text = response.text?.trim();
        if (text) {
          rawOutput = text;
          break;
        }
      } catch (err) {
        lastError = err;
        console.warn(`parse-quiz Gemini(${modelName}) failed:`, err instanceof Error ? err.message : err);
      }
    }
  }

  // Tier 2 & 3: Groq & OpenRouter fallback for text-only inputs
  if (!rawOutput && !hasBinary && body.text?.trim()) {
    const jsonSchemaHint = `${promptText}\n\nCHỈ trả về một đối tượng JSON hợp lệ duy nhất đúng cấu trúc { ${isAnswerKeyMode ? '"answers": [...]' : '"title", "subject", "questions": [...]'} }, không kèm giải thích ngoài JSON.`;
    if (groqKey) {
      for (const model of GROQ_MODELS) {
        try {
          rawOutput = await callOpenAICompatibleJson({
            url: 'https://api.groq.com/openai/v1/chat/completions',
            apiKey: groqKey,
            model,
            systemInstruction,
            userPrompt: jsonSchemaHint,
          });
          if (rawOutput) break;
        } catch (err) {
          lastError = err;
          console.warn(`parse-quiz Groq(${model}) failed:`, err instanceof Error ? err.message : err);
        }
      }
    }
    if (!rawOutput && openRouterKey) {
      for (const model of OPENROUTER_MODELS) {
        try {
          rawOutput = await callOpenAICompatibleJson({
            url: 'https://openrouter.ai/api/v1/chat/completions',
            apiKey: openRouterKey,
            model,
            systemInstruction,
            userPrompt: jsonSchemaHint,
            extraHeaders: {
              'HTTP-Referer': 'https://tram-on-y.vercel.app',
              'X-Title': 'Tram On Y',
            },
          });
          if (rawOutput) break;
        } catch (err) {
          lastError = err;
          console.warn(`parse-quiz OpenRouter(${model}) failed:`, err instanceof Error ? err.message : err);
        }
      }
    }
  }

  if (!rawOutput) {
    const rawMsg = lastError instanceof Error ? lastError.message : '';
    const isBusy = /503|429|UNAVAILABLE|high demand|overloaded/i.test(rawMsg);
    return res.status(isBusy ? 503 : 502).json({
      error: isBusy
        ? 'Máy chủ AI đang quá tải tạm thời. Bạn có thể bấm thử lại sau vài giây hoặc dùng "Phân tích nhanh (Offline)" miễn phí nhé!'
        : 'AI chưa trích xuất được dữ liệu từ tài liệu này. Bạn thử chụp ảnh rõ hơn hoặc dùng "Phân tích nhanh (Offline)".',
    });
  }

  try {
    if (isAnswerKeyMode) {
      const parsed = safeParseJson<{
        answers?: Array<{
          number?: number;
          correctOption?: string;
          trueFalseMap?: Record<string, boolean>;
          correctAnswerText?: string;
          explanation?: string;
        }>;
      }>(rawOutput);
      return res.status(200).json({ answers: Array.isArray(parsed.answers) ? parsed.answers : [] });
    }

    const parsed = safeParseJson<{
      title?: string;
      subject?: string;
      questions?: Array<Record<string, unknown>>;
    }>(rawOutput);

    const questions = (parsed.questions ?? [])
      .map((q, idx) => {
        const rawOpts = Array.isArray(q.options)
          ? (q.options as Array<{ label?: string; text?: string }>).map((o) => {
              const label = String(o.label ?? 'A').toUpperCase().slice(0, 1);
              return { label, text: cleanOptionText(label, String(o.text ?? '')) };
            })
          : undefined;
        const rawSubs = Array.isArray(q.subItems)
          ? (q.subItems as Array<{ label?: string; text?: string; isTrue?: boolean }>).map((s) => {
              const label = String(s.label ?? 'a').toLowerCase().slice(0, 1);
              return {
                label,
                text: cleanOptionText(label, String(s.text ?? '')),
                isTrue: Boolean(s.isTrue),
              };
            })
          : undefined;
        const rawCorrectOpt =
          typeof q.correctOption === 'string' && /^[A-D]$/i.test(q.correctOption.trim())
            ? q.correctOption.trim().toUpperCase()
            : undefined;

        return {
          id: `ai-q-${Date.now()}-${idx + 1}`,
          type: q.type ?? 'mcq',
          subject: q.subject ?? parsed.subject ?? 'Khác',
          prompt: String(q.prompt ?? '').trim(),
          options: rawOpts,
          correctOption: rawCorrectOpt,
          subItems: rawSubs,
          correctAnswerText: q.correctAnswerText ? String(q.correctAnswerText).trim() : undefined,
          explanation: q.explanation ? String(q.explanation).trim() : undefined,
        };
      })
      .filter((q) => Boolean(q.prompt));

    return res.status(200).json({
      title: parsed.title || body.titleHint || 'Đề thi trích xuất bằng AI',
      subject: parsed.subject || 'Khác',
      questions,
    });
  } catch (err) {
    console.error('parse-quiz JSON parse error:', err);
    return res.status(500).json({
      error:
        'Dữ liệu AI trả về chưa trọn vẹn (đề có thể quá dài). Bạn thử chia nhỏ trang hoặc dùng "Phân tích nhanh (Offline)" nhé.',
    });
  }
}
