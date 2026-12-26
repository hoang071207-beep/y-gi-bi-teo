import test from 'node:test';
import assert from 'node:assert/strict';
import explainHandler from '../../api/explain-question';
import parseQuizHandler from '../../api/parse-quiz';
import healthHandler from '../../api/health';
import resolveSpotifyHandler from '../../api/resolve-spotify';

function createMockRes() {
  let statusCode = 200;
  let body: unknown = undefined;
  const headers: Record<string, string> = {};
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
  };
  return {
    res,
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body as Record<string, unknown>;
    },
    headers,
  };
}

test('api/explain-question validates body types, caps lengths, and enforces IP rate limiting', async () => {
  // Non-string prompt -> 400 (not 500)
  const r1 = createMockRes();
  await explainHandler(
    { method: 'POST', headers: { 'x-real-ip': '10.0.0.1' }, body: { prompt: 12345 } },
    r1.res
  );
  assert.equal(r1.statusCode, 400);

  // Non-string optional field -> 400
  const r2 = createMockRes();
  await explainHandler(
    {
      method: 'POST',
      headers: { 'x-real-ip': '10.0.0.1' },
      body: { prompt: 'Câu 1?', optionsContext: ['A', 'B'] },
    },
    r2.res
  );
  assert.equal(r2.statusCode, 400);

  // Oversized prompt -> 400
  const r3 = createMockRes();
  await explainHandler(
    {
      method: 'POST',
      headers: { 'x-real-ip': '10.0.0.1' },
      body: { prompt: 'a'.repeat(7000) },
    },
    r3.res
  );
  assert.equal(r3.statusCode, 400);

  // Rate limiting triggers 429 with Retry-After after 120 requests from same IP
  const savedKeys = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_API_KEYS: process.env.GEMINI_API_KEYS,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GROQ_API_KEYS: process.env.GROQ_API_KEYS,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    OPENROUTER_API_KEYS: process.env.OPENROUTER_API_KEYS,
    CEREBRAS_API_KEY: process.env.CEREBRAS_API_KEY,
    MISTRAL_API_KEY: process.env.MISTRAL_API_KEY,
  };
  try {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEYS;
    delete process.env.GROQ_API_KEY;
    delete process.env.GROQ_API_KEYS;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_API_KEYS;
    delete process.env.CEREBRAS_API_KEY;
    delete process.env.MISTRAL_API_KEY;

    let hit429 = false;
    let retryAfter = '';
    for (let i = 0; i < 125; i++) {
      const rr = createMockRes();
      await explainHandler(
        { method: 'POST', headers: { 'x-real-ip': '10.99.99.99' }, body: { prompt: `Q ${i}` } },
        rr.res
      );
      if (rr.statusCode === 429) {
        hit429 = true;
        retryAfter = rr.headers['retry-after'] ?? '';
        break;
      }
    }
    assert.equal(hit429, true);
    assert.ok(Number(retryAfter) > 0);
  } finally {
    for (const [k, v] of Object.entries(savedKeys)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('api/parse-quiz validates mimeType/text length and normalizes 0 short answer, null elements, optional isTrue, and orphan </think>', async () => {
  // Invalid mimeType type -> 400
  const rBadMime = createMockRes();
  await parseQuizHandler(
    {
      method: 'POST',
      headers: { 'x-real-ip': '10.1.0.1' },
      body: { text: 'Câu 1?', mimeType: 123 },
    },
    rBadMime.res
  );
  assert.equal(rBadMime.statusCode, 400);

  // Oversized text -> 400
  const rLong = createMockRes();
  await parseQuizHandler(
    {
      method: 'POST',
      headers: { 'x-real-ip': '10.1.0.1' },
      body: { text: 'x'.repeat(160_000) },
    },
    rLong.res
  );
  assert.equal(rLong.statusCode, 400);

  // End-to-end normalization via mocked Groq fallback
  const originalFetch = globalThis.fetch;
  const savedEnv = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_API_KEYS: process.env.GEMINI_API_KEYS,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
  };
  try {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEYS;
    delete process.env.GROQ_API_KEY;

    globalThis.fetch = (async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content:
                  'internal thoughts</think>' +
                  JSON.stringify({
                    title: 'Đề test',
                    subject: 'InvalidSubject',
                    questions: [
                      null,
                      {
                        type: 'short_answer',
                        subject: 'Toán học',
                        prompt: 'Tính 1 - 1',
                        correctAnswerText: 0,
                      },
                      {
                        type: 'true_false',
                        subject: 'Sinh học',
                        prompt: 'Xét các ý:',
                        subItems: [
                          null,
                          { label: 'a', text: 'Ý 1' }, // missing isTrue -> answerMissing
                          { label: 'b', text: 'Ý 2', isTrue: true },
                        ],
                      },
                      {
                        type: 'bogus_type',
                        subject: 'Hóa học',
                        prompt: 'Chọn đáp án',
                        options: [
                          null,
                          { label: 'A', text: 'A. Natri' },
                          { label: 'Z', text: 'Kali' },
                        ],
                        correctOption: 'A',
                      },
                    ],
                  }),
              },
            },
          ],
        }),
      }) as Response) as typeof fetch;

    const rOk = createMockRes();
    await parseQuizHandler(
      {
        method: 'POST',
        headers: {
          'x-real-ip': '10.1.0.2',
          'x-user-groq-key': 'gsk_fake_test_key',
        },
        body: { text: 'Câu 1: Tính 1 - 1?' },
      },
      rOk.res
    );

    assert.equal(rOk.statusCode, 200);
    assert.equal(rOk.body.subject, 'Khác');
    const qs = rOk.body.questions as Array<Record<string, unknown>>;
    assert.equal(qs.length, 3);

    // Numeric 0 short answer preserved & not marked missing
    assert.equal(qs[0].correctAnswerText, '0');
    assert.equal(qs[0].answerMissing, undefined);

    // True/False with missing isTrue marks answerMissing: true and filters null
    assert.equal(qs[1].type, 'true_false');
    assert.equal(qs[1].answerMissing, true);
    assert.equal((qs[1].subItems as unknown[]).length, 2);

    // Invalid type inferred to mcq, null option filtered, invalid label normalized
    assert.equal(qs[2].type, 'mcq');
    const opts = qs[2].options as Array<{ label: string; text: string }>;
    assert.equal(opts.length, 2);
    assert.equal(opts[0].label, 'A');
    assert.equal(opts[0].text, 'Natri');
    assert.equal(opts[1].label, 'B');
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('api/health detects plural GROQ_API_KEYS and OPENROUTER_API_KEYS', () => {
  const saved = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_API_KEYS: process.env.GEMINI_API_KEYS,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GROQ_API_KEYS: process.env.GROQ_API_KEYS,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    OPENROUTER_API_KEYS: process.env.OPENROUTER_API_KEYS,
    CEREBRAS_API_KEY: process.env.CEREBRAS_API_KEY,
    MISTRAL_API_KEY: process.env.MISTRAL_API_KEY,
  };
  try {
    for (const k of Object.keys(saved)) delete process.env[k];
    process.env.GROQ_API_KEYS = 'gsk_1,gsk_2';
    const r = createMockRes();
    healthHandler({ method: 'GET' }, r.res);
    assert.equal(r.statusCode, 200);
    assert.equal(r.body.hasGeminiKey, false);
    assert.equal(r.body.hasAnyAiKey, true);
    assert.equal(typeof r.body.model, 'string');
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('api/resolve-spotify accepts Spotify /embed/ and /user/.../playlist/ URLs and safely decodes HTML entities', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes('open.spotify.com/embed/')) {
        return { ok: false, status: 404, text: async () => '' } as Response;
      }
      if (u.includes('open.spotify.com/oembed')) {
        return { ok: false, status: 404, json: async () => ({}) } as Response;
      }
      if (u.includes('open.spotify.com/playlist/')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            '<meta property="og:title" content="Lofi &apos;Chill&#x27; &#99999999;"><meta property="og:description" content="A &amp; B">',
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        text: async () => '"videoRenderer":{"videoId":"abcdefghijk","title":{"runs":[{"text":"Test"}]},"ownerText":{"runs":[{"text":"Ch"}]}}',
      } as Response;
    }) as typeof fetch;

    const r1 = createMockRes();
    await resolveSpotifyHandler(
      {
        method: 'POST',
        headers: { 'x-real-ip': '10.2.0.1' },
        body: { shareUrl: 'https://open.spotify.com/embed/playlist/37i9dQZF1DX8Uebhn9wzrS' },
      },
      r1.res
    );
    assert.equal(r1.statusCode, 200);
    assert.equal(r1.body.title, "Lofi 'Chill' &#99999999;");
    assert.equal(r1.body.subtitle, 'A & B');

    const r2 = createMockRes();
    await resolveSpotifyHandler(
      {
        method: 'POST',
        headers: { 'x-real-ip': '10.2.0.2' },
        body: { shareUrl: 'https://open.spotify.com/user/spotify/playlist/37i9dQZF1DX8Uebhn9wzrS' },
      },
      r2.res
    );
    assert.equal(r2.statusCode, 200);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('api/parse-quiz hydrates shared passages by passageId, supports Tiếng Anh, and keeps blank-prompt cloze questions', async () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_API_KEYS: process.env.GEMINI_API_KEYS,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GROQ_API_KEYS: process.env.GROQ_API_KEYS,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    OPENROUTER_API_KEYS: process.env.OPENROUTER_API_KEYS,
  };
  try {
    for (const k of Object.keys(savedEnv)) delete process.env[k];
    globalThis.fetch = (async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: 'Đề Tiếng Anh THPT 2026 - Mã đề 1116',
                  subject: 'Tiếng Anh',
                  passages: [
                    {
                      id: 'p1',
                      title: 'Read the following passage (Questions 1–2)',
                      content: 'Money has many ironies: (1)______. The gain <u>relinquished</u> matters.',
                    },
                  ],
                  questions: [
                    {
                      type: 'mcq',
                      subject: 'Tiếng Anh',
                      passageId: 'p1',
                      prompt: '',
                      options: [
                        { label: 'A', text: 'you might assume' },
                        { label: 'B', text: 'you might be assumed' },
                      ],
                      correctOption: 'A',
                    },
                  ],
                }),
              },
            },
          ],
        }),
      }) as Response) as typeof fetch;

    const rOk = createMockRes();
    await parseQuizHandler(
      {
        method: 'POST',
        headers: {
          'x-real-ip': '10.3.0.1',
          'x-user-groq-key': 'gsk_fake_eng_key',
        },
        body: { text: 'Question 1. A. you might assume B. you might be assumed' },
      },
      rOk.res
    );

    assert.equal(rOk.statusCode, 200);
    assert.equal(rOk.body.subject, 'Tiếng Anh');
    const qs = rOk.body.questions as Array<Record<string, unknown>>;
    assert.equal(qs.length, 1);
    assert.ok(String(qs[0].prompt).length > 0);
    assert.equal(qs[0].passageTitle, 'Read the following passage (Questions 1–2)');
    assert.ok(String(qs[0].passage).includes('<u>relinquished</u>'));
    assert.equal(qs[0].correctOption, 'A');

    // explain-question validates non-string passage with 400
    const rBadPassage = createMockRes();
    await explainHandler(
      {
        method: 'POST',
        headers: { 'x-real-ip': '10.3.0.2' },
        body: { prompt: 'Test', passage: 12345 },
      },
      rBadPassage.res
    );
    assert.equal(rBadPassage.statusCode, 400);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
