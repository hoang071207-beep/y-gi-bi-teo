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
  'recursive/flint-v1.1:free',
];
const CEREBRAS_MODELS = ['llama-3.3-70b', 'llama3.1-8b'];
const MISTRAL_MODELS = ['mistral-small-latest'];

const explainCache = new Map<string, string>();
const MAX_CACHE_SIZE = 500;
const RATE_LIMIT_MAX = 120;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

const MAX_PROMPT_LENGTH = 6000;
const MAX_PASSAGE_LENGTH = 10000;
const MAX_OPTIONS_CONTEXT_LENGTH = 6000;
const MAX_ANSWER_SUMMARY_LENGTH = 1000;
const MAX_SUBJECT_LENGTH = 100;
const MAX_QUESTION_TYPE_LENGTH = 50;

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

const STRICT_SYSTEM_INSTRUCTION = `Bạn là gia sư chuyên luyện thi đại học khối B (Toán, Hóa, Sinh) tại Việt Nam. Nhiệm vụ duy nhất: viết lời giải SIÊU CHI TIẾT như sách giải chuẩn SGK Việt Nam (chương trình GDPT 2018) cho đúng câu hỏi được giao.

QUY TẮC BẮT BUỘC:
1. CHỈ trả lời đúng 3 mục sau (dùng xuống dòng rõ ràng cho từng bước, tổng khoảng 10-16 dòng):
Đáp án & Lời giải chi tiết:
- Trình bày từng bước rõ ràng (Bước 1, Bước 2, ...), viết đầy đủ công thức, phương trình, biến đổi trung gian cho tới kết quả cuối cùng.
- Với câu hỏi Đúng/Sai có các ý a, b, c, d: phân tích riêng từng ý a), b), c), d) vì sao Đúng hoặc Sai.
Loại trừ đáp án sai:
- Chỉ rõ từng phương án nhiễu (A, B, C, D) sai ở điểm nào; nếu là câu trả lời ngắn thì chỉ ra lỗi tính toán/bẫy đơn vị thường gặp.
Mẹo nhớ nhanh:
- 1-2 mẹo cốt lõi, công thức giải nhanh hoặc từ khóa tránh bẫy.
2. TUYỆT ĐỐI KHÔNG viết lời chào, không khen câu hỏi, không chúc học tốt, không mở bài/kết bài, không nói lan man ngoài câu hỏi.
3. Bọc mọi công thức Toán/Hóa/Sinh bằng cú pháp KaTeX inline $...$ (ví dụ: $y' = 3x^2 - 3$, $n_{H_2} = 0,1\\text{ mol}$, $P: Aa \\times Aa \\to F_1$).`;

function getSubjectGuidance(subject?: string, questionType?: string): string {
  const s = (subject || '').toLowerCase();
  const parts: string[] = [];
  if (s.includes('toán')) {
    parts.push(
      'Yêu cầu môn Toán: Nêu rõ định lý/công thức áp dụng, trình bày đầy đủ từng bước biến đổi đại số/đạo hàm/tích phân/xác suất (có xét dấu hoặc bảng biến thiên dạng chữ nếu là khảo sát hàm số) đến kết quả cuối cùng.'
    );
  } else if (s.includes('hóa')) {
    parts.push(
      'Yêu cầu môn Hóa: Viết đầy đủ phương trình hóa học đã cân bằng, tính số mol ($n$) từng chất, trình bày rõ các định luật bảo toàn (khối lượng, electron, nguyên tố, điện tích) từng bước đến kết quả.'
    );
  } else if (s.includes('sinh')) {
    parts.push(
      'Yêu cầu môn Sinh: Giải thích bản chất cơ chế sinh học chuẩn SGK; nếu có tính toán di truyền/ADN/NST/quần thể thì viết rõ công thức, sơ đồ lai ($P \\to G_P \\to F_1$) và từng bước tính đến kết quả.'
    );
  } else if (s.includes('anh') || s.includes('english')) {
    parts.push(
      'Yêu cầu môn Tiếng Anh: Giải thích rõ cấu trúc ngữ pháp, từ vựng, collocation hoặc trích dẫn câu chứa dẫn chứng trong đoạn văn (nếu có); dịch ngắn gọn sang tiếng Việt và chỉ rõ lý do loại từng phương án sai.'
    );
  }
  if (questionType === 'true_false') {
    parts.push(
      'Đây là câu Đúng/Sai 4 ý: bắt buộc giải thích riêng và kết luận Đúng/Sai cho từng ý a), b), c), d).'
    );
  }
  return parts.join('\n');
}

function getHeader(req: ApiRequest, name: string): string | undefined {
  const val = req.headers[name.toLowerCase()];
  return Array.isArray(val) ? val[0] : val;
}

function isInvalidKeyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number })?.status;
  return (
    status === 401 ||
    status === 403 ||
    /\b(?:401|403)\b|API_KEY_INVALID|invalid_api_key|permission denied|HTTP 401|HTTP 403/i.test(msg)
  );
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

function sanitizeExplanation(raw: string): string {
  const withoutThink = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^[\s\S]*?<\/think>/i, '')
    .replace(/<think>[\s\S]*$/i, '')
    .trim();
  const lines = withoutThink
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Drop leading chitchat/greetings if any model still outputs them
  while (
    lines.length > 1 &&
    /^(chào|xin chào|dưới đây|đây là|câu hỏi này|tuyệt vời|rất vui|oke|ok\b|chắc chắn)/i.test(
      lines[0].replace(/^\*+/, '')
    )
  ) {
    lines.shift();
  }
  // Drop trailing sign-off lines
  while (
    lines.length > 1 &&
    /^(chúc bạn|hy vọng|nếu bạn cần|hãy hỏi thêm|cố gắng lên)/i.test(
      lines[lines.length - 1].replace(/^\*+/, '')
    )
  ) {
    lines.pop();
  }

  return lines.join('\n').trim();
}

function buildCacheKey(
  subject?: string,
  prompt?: string,
  summary?: string,
  optionsText?: string,
  passage?: string
): string {
  const norm = (v?: string) => (v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const passagePart = norm(passage).slice(0, 300);
  return `${norm(subject)}|${norm(prompt)}|${norm(summary)}|${norm(optionsText)}${passagePart ? `|${passagePart}` : ''}`;
}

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

async function callOpenAICompatible(params: {
  url: string;
  apiKey: string;
  model: string;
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
      temperature: 0.15,
      max_tokens: 1400,
      messages: [
        { role: 'system', content: STRICT_SYSTEM_INSTRUCTION },
        { role: 'user', content: params.userPrompt },
      ],
    }),
    signal: AbortSignal.timeout(params.timeoutMs ?? 10000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 140)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = sanitizeExplanation(data.choices?.[0]?.message?.content?.trim() || '');
  if (!content) {
    throw new Error('Empty AI content after removing <think>');
  }
  return content;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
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
    prompt?: unknown;
    passage?: unknown;
    correctAnswerSummary?: unknown;
    subject?: unknown;
    optionsContext?: unknown;
    questionType?: unknown;
    forceRefresh?: unknown;
  };

  if (typeof body.prompt !== 'string' || !body.prompt.trim()) {
    return res.status(400).json({ error: 'Thiếu nội dung câu hỏi cần giải thích (phải là chuỗi văn bản).' });
  }
  if (body.passage !== undefined && typeof body.passage !== 'string') {
    return res.status(400).json({ error: 'Trường passage phải là chuỗi văn bản.' });
  }
  if (body.correctAnswerSummary !== undefined && typeof body.correctAnswerSummary !== 'string') {
    return res.status(400).json({ error: 'Trường correctAnswerSummary phải là chuỗi văn bản.' });
  }
  if (body.subject !== undefined && typeof body.subject !== 'string') {
    return res.status(400).json({ error: 'Trường subject phải là chuỗi văn bản.' });
  }
  if (body.optionsContext !== undefined && typeof body.optionsContext !== 'string') {
    return res.status(400).json({ error: 'Trường optionsContext phải là chuỗi văn bản.' });
  }
  if (body.questionType !== undefined && typeof body.questionType !== 'string') {
    return res.status(400).json({ error: 'Trường questionType phải là chuỗi văn bản.' });
  }
  if (body.forceRefresh !== undefined && typeof body.forceRefresh !== 'boolean') {
    return res.status(400).json({ error: 'Trường forceRefresh phải là giá trị boolean.' });
  }

  const promptText = body.prompt.trim();
  const passageText = (body.passage ?? '').trim();
  const optionsContextText = (body.optionsContext ?? '').trim();
  const correctAnswerSummaryText = (body.correctAnswerSummary ?? '').trim();
  const subjectText = (body.subject ?? '').trim();
  const questionTypeText = (body.questionType ?? '').trim();

  if (
    promptText.length > MAX_PROMPT_LENGTH ||
    passageText.length > MAX_PASSAGE_LENGTH ||
    optionsContextText.length > MAX_OPTIONS_CONTEXT_LENGTH ||
    correctAnswerSummaryText.length > MAX_ANSWER_SUMMARY_LENGTH ||
    subjectText.length > MAX_SUBJECT_LENGTH ||
    questionTypeText.length > MAX_QUESTION_TYPE_LENGTH
  ) {
    return res.status(400).json({
      error: 'Nội dung câu hỏi hoặc phương án vượt quá giới hạn độ dài cho phép.',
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
      error: 'Bạn đã hỏi gia sư AI quá nhanh trong giờ này. Vui lòng đợi ít phút rồi thử lại nhé!',
    });
  }

  const cacheKey = `v2|${buildCacheKey(
    subjectText,
    promptText,
    correctAnswerSummaryText,
    optionsContextText,
    passageText
  )}`;
  const cached = body.forceRefresh ? undefined : explainCache.get(cacheKey);
  if (cached) {
    explainCache.delete(cacheKey);
    explainCache.set(cacheKey, cached);
    return res.status(200).json({ explanation: cached, cached: true });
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
  const cerebrasKey = process.env.CEREBRAS_API_KEY?.trim() || '';
  const mistralKey = process.env.MISTRAL_API_KEY?.trim() || '';

  if (
    !geminiKeys.length &&
    !groqKeys.length &&
    !openRouterKeys.length &&
    !cerebrasKey &&
    !mistralKey
  ) {
    return res.status(503).json({
      error:
        'Chưa cấu hình API Key AI (GEMINI_API_KEY / GROQ_API_KEY / OPENROUTER_API_KEY) trong Environment Variables trên máy chủ.',
    });
  }

  const subjectGuidance = getSubjectGuidance(subjectText, questionTypeText);
  const userPrompt = [
    `Môn: ${subjectText || 'Khối B'}`,
    subjectGuidance,
    passageText ? `Ngữ liệu / Đoạn văn kèm theo:\n${passageText}` : '',
    `Câu hỏi: ${promptText}`,
    optionsContextText ? `Các phương án:\n${optionsContextText}` : '',
    `Đáp án chuẩn: ${correctAnswerSummaryText || 'Chưa rõ'}`,
  ]
    .filter(Boolean)
    .join('\n');

  let rawExplanation = '';
  const deadline = Date.now() + 38000;
  const hasTime = () => Date.now() < deadline;
  const timeCap = (capMs: number) => Math.max(2500, Math.min(capMs, deadline - Date.now()));

  const tryGemini = async (apiKey: string, modelName: string): Promise<string> => {
    const ai = new GoogleGenAI({ apiKey });
    const response = await withTimeout(
      ai.models.generateContent({
        model: modelName,
        contents: userPrompt,
        config: {
          systemInstruction: STRICT_SYSTEM_INSTRUCTION,
          temperature: 0.15,
          maxOutputTokens: 1400,
        },
      }),
      timeCap(7500),
      `Gemini(${modelName})`
    );
    return sanitizeExplanation(response.text?.trim() || '');
  };

  // Tier 1a: Primary Gemini key × top 2 fast models (strict 7.5s cap each)
  let primaryGeminiKeyInvalid = false;
  if (geminiKeys.length > 0 && hasTime()) {
    for (const modelName of GEMINI_MODELS.slice(0, 2)) {
      if (!hasTime()) break;
      try {
        rawExplanation = await tryGemini(geminiKeys[0], modelName);
        if (rawExplanation) break;
      } catch (err) {
        console.warn(`explain-question Gemini(${modelName}) failed:`, err instanceof Error ? err.message : err);
        if (isInvalidKeyError(err)) {
          primaryGeminiKeyInvalid = true;
          break;
        }
      }
    }
  }

  // Tier 2: Groq (free, ultra-fast ~0.8s — rotates across user/server keys!)
  if (!rawExplanation && groqKeys.length > 0 && hasTime()) {
    for (const gKey of groqKeys) {
      if (rawExplanation || !hasTime()) break;
      for (const model of GROQ_MODELS) {
        if (!hasTime()) break;
        try {
          rawExplanation = await callOpenAICompatible({
            url: 'https://api.groq.com/openai/v1/chat/completions',
            apiKey: gKey,
            model,
            userPrompt,
            timeoutMs: timeCap(8500),
          });
          if (rawExplanation) break;
        } catch (err) {
          console.warn(`explain-question Groq(${model}) failed:`, err instanceof Error ? err.message : err);
          if (isInvalidKeyError(err)) break;
        }
      }
    }
  }

  // Tier 1b: Remaining Gemini keys / fallback models
  if (!rawExplanation && geminiKeys.length > 0 && hasTime()) {
    for (let kIdx = 0; kIdx < geminiKeys.length; kIdx += 1) {
      if (rawExplanation || !hasTime()) break;
      if (kIdx === 0 && primaryGeminiKeyInvalid) continue;
      const modelsToTry = kIdx === 0 ? GEMINI_MODELS.slice(2) : GEMINI_MODELS;
      for (const modelName of modelsToTry) {
        if (!hasTime()) break;
        try {
          rawExplanation = await tryGemini(geminiKeys[kIdx], modelName);
          if (rawExplanation) break;
        } catch (err) {
          console.warn(`explain-question Gemini-backup(${modelName}) failed:`, err instanceof Error ? err.message : err);
          if (isInvalidKeyError(err)) break;
        }
      }
    }
  }

  // Tier 3: OpenRouter (:free models — rotates across keys)
  if (!rawExplanation && openRouterKeys.length > 0 && hasTime()) {
    for (const orKey of openRouterKeys) {
      if (rawExplanation || !hasTime()) break;
      for (const model of OPENROUTER_MODELS) {
        if (!hasTime()) break;
        try {
          rawExplanation = await callOpenAICompatible({
            url: 'https://openrouter.ai/api/v1/chat/completions',
            apiKey: orKey,
            model,
            userPrompt,
            timeoutMs: timeCap(12000),
            extraHeaders: {
              'HTTP-Referer': 'https://tram-on-y.id.vn',
              'X-Title': 'Tram On Y',
            },
          });
          if (rawExplanation) break;
        } catch (err) {
          console.warn(`explain-question OpenRouter(${model}) failed:`, err instanceof Error ? err.message : err);
          if (isInvalidKeyError(err)) break;
        }
      }
    }
  }

  // Tier 4a: Cerebras (free tier)
  if (!rawExplanation && cerebrasKey && hasTime()) {
    for (const model of CEREBRAS_MODELS) {
      if (!hasTime()) break;
      try {
        rawExplanation = await callOpenAICompatible({
          url: 'https://api.cerebras.ai/v1/chat/completions',
          apiKey: cerebrasKey,
          model,
          userPrompt,
          timeoutMs: timeCap(8000),
        });
        if (rawExplanation) break;
      } catch (err) {
        console.warn(`explain-question Cerebras(${model}) failed:`, err instanceof Error ? err.message : err);
        if (isInvalidKeyError(err)) break;
      }
    }
  }

  // Tier 4b: Mistral (free tier)
  if (!rawExplanation && mistralKey && hasTime()) {
    for (const model of MISTRAL_MODELS) {
      if (!hasTime()) break;
      try {
        rawExplanation = await callOpenAICompatible({
          url: 'https://api.mistral.ai/v1/chat/completions',
          apiKey: mistralKey,
          model,
          userPrompt,
          timeoutMs: timeCap(8000),
        });
        if (rawExplanation) break;
      } catch (err) {
        console.warn(`explain-question Mistral(${model}) failed:`, err instanceof Error ? err.message : err);
        if (isInvalidKeyError(err)) break;
      }
    }
  }

  if (!rawExplanation) {
    return res.status(503).json({
      error:
        'Các máy chủ AI miễn phí đều đang bận tạm thời. Bạn đợi 5–10 giây rồi bấm "Thử hỏi lại gia sư AI" nhé!',
    });
  }

  const explanation = sanitizeExplanation(rawExplanation);
  if (!explanation) {
    return res.status(502).json({ error: 'Không nhận được lời giải hợp lệ từ AI.' });
  }

  if (explainCache.size >= MAX_CACHE_SIZE) {
    const oldest = explainCache.keys().next().value;
    if (oldest !== undefined) explainCache.delete(oldest);
  }
  explainCache.set(cacheKey, explanation);
  return res.status(200).json({ explanation, cached: false });
  } catch (err) {
    console.error('explain-question unhandled error:', err);
    return res.status(500).json({
      error: 'Máy chủ AI gặp sự cố tạm thời. Bạn bấm "Thử hỏi lại gia sư AI" sau vài giây nhé!',
    });
  }
}
