import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import {
  BoundedExplainCache,
  createRateLimiter,
  safeParseJson,
  verifyPasscode,
} from './src/utils/serverHelpers';

const PORT = Number(process.env.PORT) || 3000;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

const aiRateLimiter = createRateLimiter({
  maxRequests: 30,
  windowMs: 60 * 60 * 1000,
});
const explainCache = new BoundedExplainCache(500);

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

function guardAiRoute(req: express.Request, res: express.Response): boolean {
  const expectedPasscode = process.env.APP_PASSCODE;
  const providedPasscode = req.get('x-app-passcode');
  if (!verifyPasscode(providedPasscode, expectedPasscode)) {
    res.status(401).json({
      code: 'PASSCODE_REQUIRED',
      error:
        'Cần nhập đúng mã truy cập (APP_PASSCODE) để dùng tính năng AI. Bạn vẫn có thể dùng chế độ Phân tích nhanh (Offline) hoàn toàn miễn phí.',
    });
    return false;
  }

  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  const rate = aiRateLimiter.consume(clientIp);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    res.status(429).json({
      code: 'RATE_LIMITED',
      error:
        'Bạn đã dùng hết 30 lượt AI trong giờ này. Hãy chuyển sang nút "Phân tích nhanh (Offline)" cho file Word/.txt hoặc thử lại sau ít phút nhé!',
    });
    return false;
  }

  return true;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
      requiresPasscode: Boolean(process.env.APP_PASSCODE?.trim()),
    });
  });

  app.post('/api/parse-quiz', async (req, res) => {
    if (!guardAiRoute(req, res)) return;

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        error:
          'Chưa cấu hình GEMINI_API_KEY cho tính năng AI đọc ảnh/PDF. Bạn vẫn có thể dùng nút "Phân tích nhanh (Offline)" cho file .docx/.txt/.md/.csv/.json hoặc văn bản thuần.',
      });
    }

    const { text, fileBase64, mimeType, fileName, titleHint } = req.body as {
      text?: string;
      fileBase64?: string;
      mimeType?: string;
      fileName?: string;
      titleHint?: string;
    };

    if ((!text || !text.trim()) && !fileBase64) {
      return res.status(400).json({
        error: 'Vui lòng dán nội dung câu hỏi hoặc tải lên một tệp đề thi.',
      });
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const systemInstruction = `Bạn là trợ lý chuyển đổi đề thi THPT / đại học khối B (Toán, Hóa, Sinh) tại Việt Nam sang JSON có cấu trúc.
Quy tắc bắt buộc:
1. Trích xuất ĐẦY ĐỦ tất cả câu hỏi có trong tài liệu hoặc văn bản theo đúng thứ tự.
2. Phân loại đúng dạng câu hỏi:
   - "mcq": trắc nghiệm 4 lựa chọn A, B, C, D (điền options và correctOption).
   - "true_false": câu hỏi Đúng/Sai gồm 4 ý a, b, c, d (điền subItems với isTrue: true/false).
   - "short_answer": câu trả lời ngắn / tự luận điền số (điền correctAnswerText).
3. Nếu đáp án nằm ở bảng đáp án cuối tài liệu hoặc đánh dấu (*, gạch chân, tô đậm), hãy ghép chính xác về từng câu.
4. Viết phần explanation ngắn gọn, rõ ràng bằng tiếng Việt để học sinh hiểu vì sao chọn đáp án đó (nếu đề chưa có lời giải, hãy giải thích ngắn gọn chính xác).`;

      const promptText = `Hãy phân tích nội dung đề thi sau (tên file gợi ý: ${fileName || 'Không rõ'}, tiêu đề gợi ý: ${titleHint || 'Đề ôn thi'}) và xuất JSON theo schema.${text ? `\n\nNội dung văn bản:\n${text}` : ''}`;

      const inputContent: Array<Record<string, unknown>> = [];
      if (fileBase64 && mimeType) {
        if (mimeType.startsWith('image/')) {
          inputContent.push({
            type: 'image',
            mime_type: mimeType,
            data: fileBase64,
          });
        } else {
          inputContent.push({
            type: 'document',
            mime_type: mimeType,
            data: fileBase64,
          });
        }
      }
      inputContent.push({
        type: 'text',
        text: promptText,
      });

      const interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        input: inputContent as never,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: QUIZ_JSON_SCHEMA,
        },
        store: false,
      });

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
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

      return res.json({
        title: parsed.title || titleHint || 'Đề thi trích xuất bằng AI',
        subject: parsed.subject || 'Khác',
        questions,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Lỗi không xác định khi phân tích đề.';
      return res.status(500).json({
        error: `Không thể phân tích tài liệu qua AI: ${message}`,
      });
    }
  });

  app.post('/api/explain-question', async (req, res) => {
    const expectedPasscode = process.env.APP_PASSCODE;
    if (!verifyPasscode(req.get('x-app-passcode'), expectedPasscode)) {
      return res.status(401).json({
        code: 'PASSCODE_REQUIRED',
        error:
          'Cần nhập đúng mã truy cập (APP_PASSCODE) để dùng tính năng Giải thích bằng AI.',
      });
    }

    const { prompt, correctAnswerSummary, subject } = req.body as {
      prompt?: string;
      correctAnswerSummary?: string;
      subject?: string;
    };

    if (!prompt?.trim()) {
      return res.status(400).json({ error: 'Thiếu nội dung câu hỏi cần giải thích.' });
    }

    const cacheKey = BoundedExplainCache.buildKey({
      subject,
      prompt,
      correctAnswerSummary,
    });
    const cachedExplanation = explainCache.get(cacheKey);
    if (cachedExplanation) {
      return res.json({ explanation: cachedExplanation, cached: true });
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const rate = aiRateLimiter.consume(clientIp);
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
        error: 'Chưa cấu hình GEMINI_API_KEY trong phần Secrets để dùng giải thích AI.',
      });
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        input: `Môn: ${subject || 'Khối B'}\nCâu hỏi: ${prompt}\nĐáp án chuẩn: ${correctAnswerSummary || 'Chưa rõ'}\n\nHãy giải thích ngắn gọn (3-5 câu), dễ hiểu vì sao đáp án đó đúng và chỉ ra mẹo tránh bẫy nếu có.`,
        system_instruction:
          'Bạn là gia sư ôn thi đại học khối B (Toán, Hóa, Sinh) tận tâm, giải thích súc tích, chuẩn kiến thức sách giáo khoa Việt Nam bằng tiếng Việt.',
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const explanation = interaction.output_text?.trim();
      if (!explanation) {
        return res.status(502).json({ error: 'Không nhận được lời giải từ AI.' });
      }
      explainCache.set(cacheKey, explanation);
      return res.json({ explanation, cached: false });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Lỗi kết nối AI.';
      return res.status(500).json({ error: `Không thể tạo giải thích: ${message}` });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((error) => {
  console.error('Failed to start server:', error);
  process.exit(1);
});
