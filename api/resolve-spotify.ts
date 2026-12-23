interface ApiRequest {
  method?: string;
  body?: unknown;
}

interface ApiResponse {
  status(code: number): ApiResponse;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
}

interface SpotifyOEmbed {
  title?: string;
  thumbnail_url?: string;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

async function fetchSpotifyMetadata(shareUrl: string): Promise<{
  title: string;
  subtitle: string;
  thumbnailUrl?: string;
  tracks: string[];
}> {
  let title = '';
  let thumbnailUrl: string | undefined;

  try {
    const oembedRes = await fetch(
      `https://open.spotify.com/oembed?url=${encodeURIComponent(shareUrl)}`
    );
    if (oembedRes.ok) {
      const oembed = (await oembedRes.json()) as SpotifyOEmbed;
      title = oembed.title?.trim() ?? '';
      thumbnailUrl = oembed.thumbnail_url;
    }
  } catch {
    // Fallback to HTML meta scraping below
  }

  let subtitle = '';
  const tracks: string[] = [];

  try {
    const pageRes = await fetch(shareUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
    });
    if (pageRes.ok) {
      const html = await pageRes.text();
      const ogTitle = html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i)?.[1];
      const ogDesc = html.match(/<meta\s+property="og:description"\s+content="([^"]+)"/i)?.[1];
      if (!title && ogTitle) title = decodeHtmlEntities(ogTitle);
      if (ogDesc) subtitle = decodeHtmlEntities(ogDesc);

      // Extract track names from Spotify playlist/album HTML if present
      const trackMatches = [...html.matchAll(/<meta\s+name="music:song"\s+content="([^"]+)"/gi)];
      if (trackMatches.length > 0 && title) {
        tracks.push(title);
      }
    }
  } catch {
    // Ignore page fetch errors
  }

  return {
    title: title || 'Danh sách phát Spotify',
    subtitle,
    thumbnailUrl,
    tracks,
  };
}

async function searchYouTubeVideoId(query: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
        },
      }
    );
    if (!res.ok) return null;
    const html = await res.text();
    const match = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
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

  const body = (rawBody ?? {}) as { shareUrl?: string; type?: string };
  const shareUrl = body.shareUrl?.trim() ?? '';
  if (!shareUrl.startsWith('https://open.spotify.com/')) {
    return res.status(400).json({ error: 'Link Spotify không hợp lệ.' });
  }

  const meta = await fetchSpotifyMetadata(shareUrl);
  const artistPart = meta.subtitle
    ? meta.subtitle.split('·')[0]?.replace(/^Listen to\s+/i, '').trim()
    : '';
  const searchQuery = [meta.title, artistPart, body.type === 'playlist' ? 'playlist mix' : 'official audio']
    .filter(Boolean)
    .join(' ');

  const youtubeVideoId = await searchYouTubeVideoId(searchQuery);

  return res.status(200).json({
    title: meta.title,
    subtitle: meta.subtitle,
    thumbnailUrl: meta.thumbnailUrl,
    youtubeVideoId,
  });
}
