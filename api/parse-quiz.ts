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
const GEMINI_VISION_MODELS = [
  'gemini-3-flash-preview',
  GEMINI_MODEL,
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
].filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx);

const GROQ_MODELS = [
  'llama-3.3-70b-versatile',
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-20b',
  'llama-3.1-8b-instant',
];
const OPENROUTER_MODELS = [
  'openrouter/free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'z-ai/glm-5.3:free',
];

function isInvalidKeyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number })?.status;
  return (
    status === 401 ||
    status === 403 ||
    /\b(?:401|403)\b|API_KEY_INVALID|invalid_api_key|permission denied|HTTP 401|HTTP 403/i.test(msg)
  );
}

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

function splitApiKeys(...sources: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const src of sources) {
    if (!src) continue;
    for (const raw of src.split(/[,\n;]+/)) {
      const trimmed = raw.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        keys.push(trimmed);
      }
    }
  }
  return keys;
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
  const safeLabel = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const prefixRe = new RegExp(`^[*✅✓✔☑●•→\\s]*${safeLabel}[.)\\]:\\-]+\\s*`, 'iu');
  const cleaned = trimmed
    .replace(prefixRe, '')
    .replace(/\s*[✅✔✓☑]+\s*(?:\([^)]*(?:đáp\s*án|hệ\s*thống|đúng)[^)]*\))?\s*$/iu, '')
    .replace(/\s*\*\s*$/, '')
    .trim();
  return cleaned || trimmed;
}

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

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

async function callOpenAICompatibleJson(params: {
  url: string;
  apiKey: string;
  model: string;
  systemInstruction: string;
  userPrompt: string;
  extraHeaders?: Record<string, string>;
  timeoutMs?: number;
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
    signal: AbortSignal.timeout(params.timeoutMs ?? 25000),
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
  try {
    return await handleParseQuiz(req, res);
  } catch (err) {
    console.error('parse-quiz unexpected error:', err);
    return res.status(500).json({
      error: 'Máy chủ gặp lỗi không mong muốn khi phân tích đề. Bạn thử lại hoặc dùng "Phân tích nhanh (Offline)" nhé.',
    });
  }
}

function toBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    return /^(?:true|t|đ|đúng|dung|d|1|yes)$/iu.test(value.trim());
  }
  return false;
}

async function handleParseQuiz(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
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

  if (body.text !== undefined && typeof body.text !== 'string') {
    return res.status(400).json({ error: 'Trường text phải là chuỗi văn bản.' });
  }
  if (body.fileBase64 !== undefined && typeof body.fileBase64 !== 'string') {
    return res.status(400).json({ error: 'Trường fileBase64 không hợp lệ.' });
  }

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

  const normalizedMime = body.mimeType?.trim().toLowerCase() ?? '';
  if (body.fileBase64 && (!normalizedMime || !ALLOWED_MIME_TYPES.has(normalizedMime))) {
    return res.status(400).json({
      error: 'Định dạng tệp chưa được AI hỗ trợ (chỉ hỗ trợ PDF, JPG, PNG, WebP).',
    });
  }

  const clientIp =
    getHeader(req, 'x-real-ip')?.trim() ||
    getHeader(req, 'x-vercel-forwarded-for')?.split(',')[0]?.trim() ||
    getHeader(req, 'x-forwarded-for')?.split(',')[0]?.trim() ||
    req.socket?.remoteAddress ||
    'unknown';
  const rate = consumeRateLimit(clientIp);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    return res.status(429).json({
      code: 'RATE_LIMITED',
      error:
        'Bạn đã dùng hết 30 lượt AI trong giờ này. Hãy chuyển sang nút "Phân tích nhanh (Offline)" cho file Word/.txt hoặc thử lại sau ít phút nhé!',
    });
  }

  const geminiKeys = splitApiKeys(
    getHeader(req, 'x-user-gemini-key'),
    process.env.GEMINI_API_KEYS,
    process.env.GEMINI_API_KEY
  );
  const groqKeys = splitApiKeys(
    getHeader(req, 'x-user-groq-key'),
    process.env.GROQ_API_KEYS,
    process.env.GROQ_API_KEY
  );
  const openRouterKeys = splitApiKeys(
    getHeader(req, 'x-user-openrouter-key'),
    process.env.OPENROUTER_API_KEYS,
    process.env.OPENROUTER_API_KEY
  );

  const hasBinary = Boolean(body.fileBase64 && normalizedMime);
  if (!geminiKeys.length && (hasBinary || (!groqKeys.length && !openRouterKeys.length))) {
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
   - Soi kỹ từng ký tự A, B, C, D (và a, b, c, d) trong mỗi câu: chỉ cần MỘT phương án có dấu **KHOANH TRÒN** (vòng tròn/elip bằng bút mực, bút bi xanh/đỏ/đen, bút chì nét mảnh quanh chữ cái A/B/C/D hoặc quanh cả phương án), **IN ĐẬM (bold)**, **GẠCH CHÂN (underlined)**, **TÔ MÀU / HIGHLIGHT / ĐỔI MÀU CHỮ**, **ĐÓNG KHUNG**, **TÔ ĐEN CHẤM TRÒN**, hoặc có **KÝ HIỆU** kế bên (*, ✓, ✔, ●, →, [x], Ⓐ/Ⓑ/Ⓒ/Ⓓ), thì ĐÓ CHÍNH LÀ ĐÁP ÁN ĐÚNG — bắt buộc điền chữ cái đó vào "correctOption" (hoặc isTrue).
   - Hãy kiểm tra kỹ các nét khoanh tay quanh chữ A, B, C, D trước khi kết luận thiếu đáp án!
   - Nếu có bảng đáp án ở cuối tài liệu, hãy ghép chính xác về từng câu.
   - Chỉ để trống "correctOption" / "correctAnswerText" khi câu hỏi hoàn toàn sạch, KHÔNG có bất kỳ dấu khoanh, tô màu, gạch chân hay đánh dấu nào.
4. CHỈ điền "explanation" khi tài liệu gốc ĐÃ CÓ SẴN lời giải. Nếu tài liệu chưa có lời giải, hãy để trống (không tự viết thêm để tránh cắt ngang JSON).`;

  const promptText = isAnswerKeyMode
    ? `Trích xuất toàn bộ đáp án theo đúng số thứ tự câu (gợi ý số câu trong đề: ${body.questionCount || 'không rõ'}, tên file: ${body.fileName || 'Không rõ'}) và xuất JSON đúng schema.${body.text ? `\n\nNội dung bảng đáp án:\n${body.text}` : ''}`
    : `Phân tích nội dung đề thi sau (tên file: ${body.fileName || 'Không rõ'}, tiêu đề gợi ý: ${body.titleHint || 'Đề ôn thi'}) và xuất JSON đúng schema.${body.text ? `\n\nNội dung văn bản:\n${body.text}` : ''}`;

  const schema = isAnswerKeyMode ? ANSWER_KEY_JSON_SCHEMA : QUIZ_JSON_SCHEMA;
  const parts: Array<Record<string, unknown>> = [];
  if (hasBinary) {
    parts.push({
      inlineData: {
        mimeType: normalizedMime,
        data: body.fileBase64,
      },
    });
  }
  parts.push({ text: promptText });

  let rawOutput = '';
  let lastError: unknown = null;
  const deadline = Date.now() + 48000;
  const hasTime = () => Date.now() < deadline;

  // Tier 1: Gemini (prefer stronger vision model first when reading PDF/image scans)
  const geminiQueue = hasBinary ? GEMINI_VISION_MODELS : GEMINI_MODELS;
  for (const apiKey of geminiKeys) {
    if (rawOutput || !hasTime()) break;
    const ai = new GoogleGenAI({ apiKey });
    for (const modelName of geminiQueue) {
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
          Math.max(3000, Math.min(20000, deadline - Date.now())),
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
        if (isInvalidKeyError(err)) break;
      }
    }
  }

  // Tier 2 & 3: Groq & OpenRouter fallback for text-only inputs (rotates across user/server keys)
  if (!rawOutput && !hasBinary && body.text?.trim() && hasTime()) {
    const schemaGuide = isAnswerKeyMode
      ? `{
  "answers": [
    { "number": 1, "correctOption": "A", "trueFalseMap": {"a": true, "b": false, "c": true, "d": false}, "correctAnswerText": "", "explanation": "" }
  ]
}`
      : `{
  "title": "Tên đề thi",
  "subject": "Sinh học | Hóa học | Toán học | Khác",
  "questions": [
    {
      "type": "mcq | true_false | short_answer",
      "subject": "Sinh học | Hóa học | Toán học | Khác",
      "prompt": "Nguyên văn câu hỏi",
      "options": [{"label": "A", "text": "..."}, {"label": "B", "text": "..."}, {"label": "C", "text": "..."}, {"label": "D", "text": "..."}],
      "correctOption": "A | B | C | D",
      "subItems": [{"label": "a", "text": "...", "isTrue": true}],
      "correctAnswerText": "",
      "explanation": ""
    }
  ]
}`;
    const jsonSchemaHint = `${promptText}\n\nBẮT BUỘC trả về DUY NHẤT một đối tượng JSON hợp lệ đúng chính xác các tên khóa trong mẫu sau (không bọc markdown, không giải thích):\n${schemaGuide}`;
    const hasUsefulExtraction = (jsonText: string): boolean => {
      try {
        const parsed = safeParseJson<{ questions?: unknown[]; answers?: unknown[] }>(jsonText);
        return isAnswerKeyMode
          ? Array.isArray(parsed.answers) && parsed.answers.length > 0
          : Array.isArray(parsed.questions) && parsed.questions.length > 0;
      } catch {
        return false;
      }
    };
    if (groqKeys.length > 0) {
      for (const gKey of groqKeys) {
        if (rawOutput || !hasTime()) break;
        for (const model of GROQ_MODELS) {
          if (!hasTime()) break;
          try {
            const candidate = await callOpenAICompatibleJson({
              url: 'https://api.groq.com/openai/v1/chat/completions',
              apiKey: gKey,
              model,
              systemInstruction,
              userPrompt: jsonSchemaHint,
              timeoutMs: Math.max(4000, Math.min(25000, deadline - Date.now())),
            });
            if (candidate && hasUsefulExtraction(candidate)) {
              rawOutput = candidate;
              break;
            }
          } catch (err) {
            lastError = err;
            console.warn(`parse-quiz Groq(${model}) failed:`, err instanceof Error ? err.message : err);
            if (isInvalidKeyError(err)) break;
          }
        }
      }
    }
    if (!rawOutput && openRouterKeys.length > 0 && hasTime()) {
      for (const orKey of openRouterKeys) {
        if (rawOutput || !hasTime()) break;
        for (const model of OPENROUTER_MODELS) {
          if (!hasTime()) break;
          try {
            const candidate = await callOpenAICompatibleJson({
              url: 'https://openrouter.ai/api/v1/chat/completions',
              apiKey: orKey,
              model,
              systemInstruction,
              userPrompt: jsonSchemaHint,
              timeoutMs: Math.max(4000, Math.min(25000, deadline - Date.now())),
              extraHeaders: {
                'HTTP-Referer': 'https://tram-on-y.vercel.app',
                'X-Title': 'Tram On Y',
              },
            });
            if (candidate && hasUsefulExtraction(candidate)) {
              rawOutput = candidate;
              break;
            }
          } catch (err) {
            lastError = err;
            console.warn(`parse-quiz OpenRouter(${model}) failed:`, err instanceof Error ? err.message : err);
            if (isInvalidKeyError(err)) break;
          }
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
          number?: number | string;
          correctOption?: string;
          trueFalseMap?: Record<string, boolean>;
          correctAnswerText?: string;
          explanation?: string;
        }>;
      }>(rawOutput);
      const answers = (Array.isArray(parsed.answers) ? parsed.answers : [])
        .map((a) => {
          const num = Number(String(a?.number ?? '').replace(/\D/g, ''));
          const opt =
            typeof a?.correctOption === 'string' && /^[A-D]$/i.test(a.correctOption.trim())
              ? a.correctOption.trim().toUpperCase()
              : undefined;
          const tfMap: Record<string, boolean> | undefined =
            a?.trueFalseMap && typeof a.trueFalseMap === 'object'
              ? Object.fromEntries(
                  Object.entries(a.trueFalseMap)
                    .filter(([k]) => /^[a-d]$/i.test(k))
                    .map(([k, v]) => [k.toLowerCase(), toBool(v)])
                )
              : undefined;
          return {
            number: num,
            correctOption: opt,
            trueFalseMap: tfMap && Object.keys(tfMap).length > 0 ? tfMap : undefined,
            correctAnswerText:
              a?.correctAnswerText !== undefined && a?.correctAnswerText !== null
                ? String(a.correctAnswerText).trim() || undefined
                : undefined,
            explanation: a?.explanation ? String(a.explanation).trim() : undefined,
          };
        })
        .filter((a) => Number.isFinite(a.number) && a.number >= 1);
      return res.status(200).json({ answers });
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
                isTrue: toBool(s.isTrue),
              };
            })
          : undefined;
        const rawCorrectOpt =
          typeof q.correctOption === 'string' && /^[A-D]$/i.test(q.correctOption.trim())
            ? q.correctOption.trim().toUpperCase()
            : undefined;

        const qType = q.type ?? 'mcq';
        const rawAnswerText = q.correctAnswerText ? String(q.correctAnswerText).trim() : '';
        const answerMissing =
          (qType === 'mcq' && !rawCorrectOpt) ||
          (qType === 'short_answer' && !rawAnswerText);

        return {
          id: `ai-q-${Date.now()}-${idx + 1}`,
          type: qType,
          subject: q.subject ?? parsed.subject ?? 'Khác',
          prompt: String(q.prompt ?? q.question ?? q.content ?? '').trim(),
          options: rawOpts,
          correctOption: rawCorrectOpt,
          subItems: rawSubs,
          correctAnswerText: rawAnswerText || undefined,
          answerMissing: answerMissing || undefined,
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
