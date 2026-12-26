import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import explainQuestionHandler from './api/explain-question';
import parseQuizHandler from './api/parse-quiz';
import resolveSpotifyHandler from './api/resolve-spotify';

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req, res) => {
    const hasGeminiKey = Boolean(
      process.env.GEMINI_API_KEY?.trim() || process.env.GEMINI_API_KEYS?.trim()
    );
    const hasFallbackProviders = Boolean(
      process.env.GROQ_API_KEY?.trim() ||
        process.env.GROQ_API_KEYS?.trim() ||
        process.env.OPENROUTER_API_KEY?.trim() ||
        process.env.OPENROUTER_API_KEYS?.trim() ||
        process.env.CEREBRAS_API_KEY?.trim() ||
        process.env.MISTRAL_API_KEY?.trim()
    );
    res.json({
      ok: true,
      hasGeminiKey,
      hasAnyAiKey: hasGeminiKey || hasFallbackProviders,
      model: (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
    });
  });

  app.post('/api/resolve-spotify', async (req, res) => {
    try {
      await resolveSpotifyHandler(req as never, res as never);
    } catch (err) {
      console.error('resolve-spotify failed:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Không xử lý được yêu cầu nhạc lúc này.' });
      }
    }
  });

  app.post('/api/parse-quiz', async (req, res) => {
    try {
      await parseQuizHandler(req as never, res as never);
    } catch (err) {
      console.error('parse-quiz failed:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Lỗi máy chủ khi phân tích đề.' });
      }
    }
  });

  app.post('/api/explain-question', async (req, res) => {
    try {
      await explainQuestionHandler(req as never, res as never);
    } catch (err) {
      console.error('explain-question failed:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Lỗi máy chủ khi giải thích câu hỏi.' });
      }
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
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
