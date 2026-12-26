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
    title: { type: 'string', description: 'Short Vietnamese or exam title for the exam pack' },
    subject: {
      type: 'string',
      enum: ['Sinh học', 'Hóa học', 'Toán học', 'Tiếng Anh', 'Khác'],
      description: 'Detected subject',
    },
    passages: {
      type: 'array',
      description:
        'Shared reading passages, cloze texts, flyers, leaflets, or case-study contexts used by multiple questions. Include each shared passage ONCE here and reference it via passageId on questions.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Short unique ID such as p1, p2, p3' },
          title: {
            type: 'string',
            description:
              'Short instruction or heading, e.g. "Read the following passage (Questions 6–10)"',
          },
          content: {
            type: 'string',
            description:
              'Full passage text preserving paragraph breaks (\\n\\n), numbered blanks like (6)______, insertion markers [I]-[IV], and wrapping underlined words/sentences with <u>...</u>',
          },
        },
        required: ['id', 'content'],
      },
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
            enum: ['Sinh học', 'Hóa học', 'Toán học', 'Tiếng Anh', 'Khác'],
          },
          passageId: {
            type: 'string',
            description: 'Optional ID matching an entry in top-level passages[]',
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
                isTrue: { type: 'boolean', nullable: true },
              },
              required: ['label', 'text'],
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
    .replace(/^[\s\S]*?<\/think>/i, '')
    .replace(/<think>[\s\S]*$/i, '')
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
      max_tokens: 8192,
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

const ALLOWED_SUBJECTS = new Set(['Sinh học', 'Hóa học', 'Toán học', 'Tiếng Anh', 'Khác']);
const ALLOWED_QUESTION_TYPES = new Set(['mcq', 'true_false', 'short_answer']);
const OPTION_LABELS = ['A', 'B', 'C', 'D'] as const;
const SUB_ITEM_LABELS = ['a', 'b', 'c', 'd'] as const;
const MAX_TEXT_LENGTH = 150_000;

function toOptionalBool(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^(?:true|t|đ|đúng|dung|d|1|yes)$/iu.test(trimmed)) return true;
    if (/^(?:false|f|s|sai|0|no)$/iu.test(trimmed)) return false;
  }
  return undefined;
}

function normalizeSubjectValue(value: unknown, fallback = 'Khác'): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (ALLOWED_SUBJECTS.has(trimmed)) return trimmed;
  }
  return ALLOWED_SUBJECTS.has(fallback) ? fallback : 'Khác';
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

  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return res.status(400).json({ error: 'Dữ liệu gửi lên không hợp lệ.' });
  }

  const body = rawBody as {
    mode?: unknown;
    text?: unknown;
    fileBase64?: unknown;
    mimeType?: unknown;
    fileName?: unknown;
    titleHint?: unknown;
    questionCount?: unknown;
  };

  if (body.mode !== undefined && body.mode !== 'quiz' && body.mode !== 'answer_key') {
    return res.status(400).json({ error: 'Trường mode không hợp lệ (chỉ hỗ trợ quiz hoặc answer_key).' });
  }
  if (body.text !== undefined && typeof body.text !== 'string') {
    return res.status(400).json({ error: 'Trường text phải là chuỗi văn bản.' });
  }
  if (body.fileBase64 !== undefined && typeof body.fileBase64 !== 'string') {
    return res.status(400).json({ error: 'Trường fileBase64 không hợp lệ.' });
  }
  if (body.mimeType !== undefined && typeof body.mimeType !== 'string') {
    return res.status(400).json({ error: 'Trường mimeType phải là chuỗi văn bản.' });
  }
  if (body.fileName !== undefined && typeof body.fileName !== 'string') {
    return res.status(400).json({ error: 'Trường fileName phải là chuỗi văn bản.' });
  }
  if (body.titleHint !== undefined && typeof body.titleHint !== 'string') {
    return res.status(400).json({ error: 'Trường titleHint phải là chuỗi văn bản.' });
  }

  if (body.text && body.text.length > MAX_TEXT_LENGTH) {
    return res.status(400).json({
      error: 'Văn bản quá dài để AI xử lý một lần (tối đa 150.000 ký tự). Hãy chia nhỏ đề hoặc dùng "Phân tích nhanh (Offline)".',
    });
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

  const normalizedMime = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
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
    ? `Bạn là trợ lý trích xuất BẢNG ĐÁP ÁN đề thi THPT 2025/2026, ĐGNL (HSA, V-ACT, TSA) và đại học (Toán, Lý, Hóa, Sinh, Tiếng Anh và các môn khác) sang JSON chính xác tuyệt đối.
Quy tắc bắt buộc:
1. Trích xuất ĐẦY ĐỦ số thứ tự câu (number: 1, 2, 3...) và đáp án tương ứng từ bảng đáp án, ảnh chụp hoặc văn bản (kể cả bảng nhiều cột "1. C | 2. D", bảng 2 hàng Câu/Chọn, hoặc bảng Đúng/Sai 5 hàng a/b/c/d chuẩn Bộ GD&ĐT).
2. Với câu trắc nghiệm: điền "correctOption" ("A"|"B"|"C"|"D").
3. Với câu Đúng/Sai 4 ý: điền "trueFalseMap": {"a": true/false, "b": true/false, "c": true/false, "d": true/false}.
4. Với câu trả lời ngắn: điền "correctAnswerText" (giữ nguyên số âm, dấu phẩy thập phân hoặc phân số như "-3/4", "12,5").
5. Chỉ điền "explanation" nếu tài liệu có sẵn lời giải; nếu không có thì để trống.`
    : `Bạn là trợ lý chuyển đổi MỌI dạng đề thi THPT 2025/2026 (GDPT 2018), ĐGNL (HSA, V-ACT, TSA), Azota/McMix và đại học tại Việt Nam (Toán, Hóa, Sinh, Tiếng Anh, Lý, Sử, Địa, GDKTPL, Tin học, Y Dược...) sang JSON có cấu trúc chính xác tuyệt đối.
Quy tắc bắt buộc:
1. Trích xuất ĐẦY ĐỦ 100% tất cả câu hỏi theo đúng thứ tự (từ câu 1 tới câu cuối), GIỮ NGUYÊN VĂN nội dung câu hỏi và công thức (bọc công thức Toán/Hóa/Sinh bằng $...$ nếu cần; với tiền tệ tiếng Anh như $5,000 giữ nguyên không bọc LaTeX). Nếu câu hỏi kèm bảng số liệu nhỏ trong ảnh/PDF, tóm tắt thành văn bản/bảng gọn dễ đọc ngay trong ngữ liệu/câu hỏi. Không bỏ sót, không tự chế thêm câu. Bỏ qua dòng chân trang / tiêu đề trang lặp lại ("Trang 1/4", "Mã đề thi...", "THE END", "HẾT", "Thí sinh không được sử dụng tài liệu").
2. ĐOẠN VĂN / NGỮ LIỆU CHÙM CÂU HỎI (áp dụng cho cả Tiếng Anh đọc hiểu/điền khuyết/flyer/leaflet lẫn chùm câu hỏi THPT 2025 / ĐGNL HSA / V-ACT / TSA như "Dựa vào thông tin dưới đây để trả lời các câu từ X đến Y", thí nghiệm khoa học, bảng số liệu):
   - Đặt MỖI ngữ liệu dùng chung ĐÚNG 1 LẦN vào mảng "passages" ở cấp cao nhất với "id" ngắn ("p1", "p2", "p3"...), "title" ngắn gọn, và "content" giữ nguyên xuống dòng (\\n\\n), chỗ trống đánh số (6)______, ký hiệu chèn câu [I]-[IV].
   - BẮT BUỘC bọc các từ/câu được GẠCH CHÂN trong bài đọc bằng thẻ <u>...</u> (ví dụ: <u>relinquished</u>, <u>they</u>) để học sinh thấy đúng từ được hỏi.
   - Trên từng câu hỏi thuộc ngữ liệu đó, chỉ điền "passageId": "p1" (KHÔNG chép lặp lại cả đoạn văn vào từng câu để tránh tràn JSON).
   - Với câu điền khuyết không có lời dẫn sau số câu (VD: "Question 6. A. ... B. ..."), ghi "prompt" ngắn gọn là "Chọn đáp án đúng để điền vào chỗ trống (6)." kèm đúng "passageId".
3. Phân loại đúng dạng câu hỏi:
   - "mcq": trắc nghiệm 4 lựa chọn A, B, C, D. Điền options (không lặp lại chữ "A."/"B." ở đầu text).
     * LƯU Ý CÂU SẮP XẾP TIẾNG ANH (có các câu nhỏ a. b. c. d. e. kèm 4 phương án A. B. C. D.): đây là "type": "mcq", đưa toàn bộ a., b., c., d., e. (mỗi ý 1 dòng \\n) vào "prompt" và 4 phương án vào "options". KHÔNG xếp nhầm sang "true_false".
   - "true_false": câu Đúng/Sai 4 ý a, b, c, d (Phần II THPT 2025 hoặc TSA — điền subItems).
   - "short_answer": câu trả lời ngắn / điền số (Phần III THPT 2025, HSA, TSA — điền correctAnswerText, giữ nguyên dấu âm/phân số như "-3/4", "12,5").
4. NHẬN DIỆN ĐÁP ÁN TRỰC QUAN & BẢNG ĐÁP ÁN CUỐI TRANG CỰC KỲ CẨN THẬN:
   - Nếu có bảng đáp án cuối trang (VD: "ĐÁP ÁN CHÍNH THỨC", "HẾT" + bảng Câu/Chọn, bảng Đ/S 5 hàng a/b/c/d): kiểm tra **Mã đề** ở trang đầu (nếu có nhiều mã đề trong bảng đáp án, CHỈ lấy đúng mã đề khớp đề thi) và ghép đủ 100% vào từng câu.
   - Nếu có phần "Lời giải" kèm "Chọn A" / "Đáp án đúng là B", trích xuất chính xác đáp án đó.
   - Trên ảnh chụp/PDF không có bảng đáp án cuối, soi kỹ từng phương án A, B, C, D (và a, b, c, d): nếu có duy nhất MỘT phương án được **CHỮ ĐỎ / ĐỔI MÀU**, **KHOANH TRÒN TAY**, **IN ĐẬM**, **GẠCH CHÂN**, **TÔ MÀU / HIGHLIGHT**, **ĐÓNG KHUNG**, **TÔ ĐEN** hoặc có ký hiệu (*, ✓, ✔, ●, →, [x], Ⓐ–Ⓓ), đó chính là đáp án đúng.
   - Chỉ để trống đáp án khi câu hoàn toàn sạch và không có bảng đáp án đi kèm.
5. CHỈ điền "explanation" khi tài liệu gốc ĐÃ CÓ SẴN lời giải. Nếu tài liệu chưa có lời giải, hãy để trống để JSON gọn và không bị cắt ngang.`;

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
  const deadline = Date.now() + 55000;
  const hasTime = () => Date.now() < deadline;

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
              maxOutputTokens: 32768,
              responseMimeType: 'application/json',
              responseJsonSchema: schema,
            },
          }),
          Math.max(4000, Math.min(hasBinary ? 45000 : 22000, deadline - Date.now())),
          `Gemini(${modelName})`
        );
        const text = response.text?.trim();
        if (text && hasUsefulExtraction(text)) {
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
  "subject": "Sinh học | Hóa học | Toán học | Tiếng Anh | Khác",
  "passages": [
    { "id": "p1", "title": "Tiêu đề/chỉ dẫn bài đọc (tùy chọn)", "content": "Nội dung đoạn văn chung, giữ nguyên <u>từ gạch chân</u>" }
  ],
  "questions": [
    {
      "type": "mcq | true_false | short_answer",
      "subject": "Sinh học | Hóa học | Toán học | Tiếng Anh | Khác",
      "passageId": "p1 (tùy chọn, nếu thuộc đoạn văn chung)",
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
                'HTTP-Referer': 'https://tram-on-y.id.vn',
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
          const tfEntries =
            a?.trueFalseMap && typeof a.trueFalseMap === 'object' && !Array.isArray(a.trueFalseMap)
              ? Object.entries(a.trueFalseMap)
                  .filter(([k]) => /^[a-d]$/i.test(k))
                  .map(([k, v]) => [k.toLowerCase(), toOptionalBool(v)] as const)
                  .filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean')
              : [];
          const tfMap: Record<string, boolean> | undefined =
            tfEntries.length > 0 ? Object.fromEntries(tfEntries) : undefined;
          const answerTextRaw =
            a?.correctAnswerText !== undefined && a?.correctAnswerText !== null
              ? String(a.correctAnswerText).trim()
              : '';
          return {
            number: num,
            correctOption: opt,
            trueFalseMap: tfMap,
            correctAnswerText: answerTextRaw !== '' ? answerTextRaw : undefined,
            explanation: a?.explanation ? String(a.explanation).trim() : undefined,
          };
        })
        .filter((a) => Number.isFinite(a.number) && a.number >= 1);
      return res.status(200).json({ answers });
    }

    const parsed = safeParseJson<{
      title?: string;
      subject?: string;
      passages?: Array<Record<string, unknown>>;
      questions?: Array<Record<string, unknown>>;
    }>(rawOutput);

    const passageMap = new Map<string, { title?: string; content: string }>();
    if (Array.isArray(parsed.passages)) {
      for (const p of parsed.passages) {
        if (!p || typeof p !== 'object' || Array.isArray(p)) continue;
        const pId = typeof p.id === 'string' ? p.id.trim() : '';
        const pContent = typeof p.content === 'string' ? p.content.trim() : '';
        const pTitle = typeof p.title === 'string' && p.title.trim() ? p.title.trim() : undefined;
        if (pId && pContent) {
          passageMap.set(pId, { title: pTitle, content: pContent });
        }
      }
    }

    const parsedSubject = normalizeSubjectValue(parsed.subject, 'Khác');
    const rawQuestions = Array.isArray(parsed.questions) ? parsed.questions : [];
    const questions = rawQuestions
      .filter((q): q is Record<string, unknown> => Boolean(q && typeof q === 'object' && !Array.isArray(q)))
      .map((q, idx) => {
        const rawOpts = Array.isArray(q.options)
          ? q.options
              .filter(
                (o): o is Record<string, unknown> =>
                  Boolean(o && typeof o === 'object' && !Array.isArray(o))
              )
              .slice(0, 4)
              .map((o, oIdx) => {
                const candidate = String(o.label ?? '').trim().toUpperCase().slice(0, 1);
                const label = (OPTION_LABELS as readonly string[]).includes(candidate)
                  ? candidate
                  : OPTION_LABELS[oIdx] ?? 'A';
                return { label, text: cleanOptionText(label, String(o.text ?? '')) };
              })
          : undefined;

        let missingSubBool = false;
        const rawSubs = Array.isArray(q.subItems)
          ? q.subItems
              .filter(
                (s): s is Record<string, unknown> =>
                  Boolean(s && typeof s === 'object' && !Array.isArray(s))
              )
              .slice(0, 4)
              .map((s, sIdx) => {
                const candidate = String(s.label ?? '').trim().toLowerCase().slice(0, 1);
                const label = (SUB_ITEM_LABELS as readonly string[]).includes(candidate)
                  ? candidate
                  : SUB_ITEM_LABELS[sIdx] ?? 'a';
                const parsedBool = toOptionalBool(s.isTrue);
                if (parsedBool === undefined) missingSubBool = true;
                return {
                  label,
                  text: cleanOptionText(label, String(s.text ?? '')),
                  isTrue: parsedBool ?? false,
                };
              })
          : undefined;

        const rawCorrectOpt =
          typeof q.correctOption === 'string' && /^[A-D]$/i.test(q.correctOption.trim())
            ? q.correctOption.trim().toUpperCase()
            : undefined;

        const qType =
          typeof q.type === 'string' && ALLOWED_QUESTION_TYPES.has(q.type)
            ? q.type
            : rawSubs && rawSubs.length > 0
              ? 'true_false'
              : rawOpts && rawOpts.length >= 2
                ? 'mcq'
                : 'short_answer';

        const rawAnswerText =
          q.correctAnswerText !== undefined && q.correctAnswerText !== null
            ? String(q.correctAnswerText).trim()
            : '';

        const answerMissing =
          (qType === 'mcq' && !rawCorrectOpt) ||
          (qType === 'true_false' && (!rawSubs || rawSubs.length === 0 || missingSubBool)) ||
          (qType === 'short_answer' && rawAnswerText === '');

        const passageId = typeof q.passageId === 'string' ? q.passageId.trim() : '';
        const linkedPassage = passageId ? passageMap.get(passageId) : undefined;
        const resolvedPassage =
          linkedPassage?.content ||
          (typeof q.passage === 'string' && q.passage.trim() ? q.passage.trim() : undefined);
        const resolvedPassageTitle =
          linkedPassage?.title ||
          (typeof q.passageTitle === 'string' && q.passageTitle.trim()
            ? q.passageTitle.trim()
            : undefined);

        let promptText = String(q.prompt ?? q.question ?? q.content ?? '').trim();
        if (!promptText && rawOpts && rawOpts.length >= 2) {
          promptText = resolvedPassage
            ? `Chọn đáp án đúng cho câu ${idx + 1} dựa vào đoạn văn trên.`
            : `Câu ${idx + 1} — Chọn đáp án đúng.`;
        }

        return {
          id: `ai-q-${Date.now()}-${idx + 1}`,
          type: qType,
          subject: normalizeSubjectValue(q.subject, parsedSubject),
          prompt: promptText,
          passage: resolvedPassage,
          passageTitle: resolvedPassageTitle,
          options: rawOpts && rawOpts.length > 0 ? rawOpts : undefined,
          correctOption: rawCorrectOpt,
          subItems: rawSubs && rawSubs.length > 0 ? rawSubs : undefined,
          correctAnswerText: rawAnswerText !== '' ? rawAnswerText : undefined,
          answerMissing: answerMissing || undefined,
          explanation: q.explanation ? String(q.explanation).trim() : undefined,
        };
      })
      .filter((q) => Boolean(q.prompt));

    return res.status(200).json({
      title:
        (typeof parsed.title === 'string' && parsed.title.trim()) ||
        (typeof body.titleHint === 'string' && body.titleHint.trim()) ||
        'Đề thi trích xuất bằng AI',
      subject: parsedSubject,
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
