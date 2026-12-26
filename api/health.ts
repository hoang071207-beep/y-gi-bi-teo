interface ApiRequest {
  method?: string;
}

interface ApiResponse {
  status(code: number): ApiResponse;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
}

export default function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method && req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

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

  return res.status(200).json({
    ok: true,
    hasGeminiKey,
    hasAnyAiKey: hasGeminiKey || hasFallbackProviders,
    model: (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
  });
}
