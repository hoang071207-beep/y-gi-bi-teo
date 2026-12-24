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

export interface ResolvedSpotifyTrack {
  title: string;
  artist: string;
  youtubeVideoId?: string | null;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function parseSpotifyTypeAndId(shareUrl: string): { type: string; id: string } | null {
  const match = shareUrl.match(
    /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|playlist|album)\/([a-zA-Z0-9]+)/i
  );
  if (!match) return null;
  return { type: match[1].toLowerCase(), id: match[2] };
}

async function fetchSpotifyEmbedData(
  type: string,
  id: string
): Promise<{
  title: string;
  subtitle: string;
  thumbnailUrl?: string;
  tracks: ResolvedSpotifyTrack[];
} | null> {
  try {
    const embedUrl = `https://open.spotify.com/embed/${type}/${id}`;
    const res = await fetch(embedUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const nextDataMatch = html.match(/<script\s+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
    if (!nextDataMatch?.[1]) return null;

    const parsed = JSON.parse(nextDataMatch[1]) as {
      props?: {
        pageProps?: {
          state?: {
            data?: {
              entity?: {
                name?: string;
                title?: string;
                subtitle?: string;
                artists?: Array<{ name?: string }>;
                coverArt?: { sources?: Array<{ url?: string }> };
                visualIdentity?: { image?: Array<{ url?: string }> };
                trackList?: Array<{
                  title?: string;
                  subtitle?: string;
                }>;
              };
            };
          };
        };
      };
    };

    const entity = parsed.props?.pageProps?.state?.data?.entity;
    if (!entity) return null;

    const entityTitle = (entity.name || entity.title || '').trim();
    const thumbnailUrl =
      entity.coverArt?.sources?.[0]?.url || entity.visualIdentity?.image?.[0]?.url;

    const tracks: ResolvedSpotifyTrack[] = [];
    if (Array.isArray(entity.trackList) && entity.trackList.length > 0) {
      for (const item of entity.trackList.slice(0, 100)) {
        const tTitle = (item.title || '').trim();
        const tArtist = (item.subtitle || '').replace(/\u00a0/g, ' ').trim();
        if (tTitle) {
          tracks.push({ title: tTitle, artist: tArtist });
        }
      }
    } else if (entityTitle) {
      const artistNames = Array.isArray(entity.artists)
        ? entity.artists
            .map((a) => a.name?.trim())
            .filter(Boolean)
            .join(', ')
        : (entity.subtitle || '').trim();
      tracks.push({ title: entityTitle, artist: artistNames });
    }

    return {
      title: entityTitle || 'Danh sách phát Spotify',
      subtitle:
        tracks.length > 1
          ? `${tracks.length} bài hát`
          : tracks[0]?.artist || entity.subtitle || '',
      thumbnailUrl,
      tracks,
    };
  } catch {
    return null;
  }
}

async function fetchSpotifyOEmbedFallback(shareUrl: string): Promise<{
  title: string;
  subtitle: string;
  thumbnailUrl?: string;
  tracks: ResolvedSpotifyTrack[];
}> {
  let title = '';
  let thumbnailUrl: string | undefined;

  try {
    const oembedRes = await fetch(
      `https://open.spotify.com/oembed?url=${encodeURIComponent(shareUrl)}`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (oembedRes.ok) {
      const oembed = (await oembedRes.json()) as SpotifyOEmbed;
      title = oembed.title?.trim() ?? '';
      thumbnailUrl = oembed.thumbnail_url;
    }
  } catch {
    // Ignore
  }

  let subtitle = '';
  try {
    const pageRes = await fetch(shareUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (pageRes.ok) {
      const html = await pageRes.text();
      const ogTitle = html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i)?.[1];
      const ogDesc = html.match(/<meta\s+property="og:description"\s+content="([^"]+)"/i)?.[1];
      if (!title && ogTitle) title = decodeHtmlEntities(ogTitle);
      if (ogDesc) subtitle = decodeHtmlEntities(ogDesc);
    }
  } catch {
    // Ignore
  }

  const artistPart = subtitle
    ? subtitle.split('·')[0]?.replace(/^Listen to\s+/i, '').trim()
    : '';

  return {
    title: title || 'Danh sách phát Spotify',
    subtitle,
    thumbnailUrl,
    tracks: title ? [{ title, artist: artistPart }] : [],
  };
}

interface YouTubeSearchResult {
  videoId: string;
  title: string;
  channel: string;
}

async function searchYouTubeResults(query: string, limit = 6): Promise<YouTubeSearchResult[]> {
  try {
    const res = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
        },
        signal: AbortSignal.timeout(9000),
      }
    );
    if (!res.ok) return [];
    const html = await res.text();
    const results: YouTubeSearchResult[] = [];
    const seen = new Set<string>();

    // Extract structured videoRenderer objects from ytInitialData
    const rendererRegex =
      /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"[\s\S]*?"title":\{"runs":\[\{"text":"((?:\\.|[^"\\])+)"\}[\s\S]*?"ownerText":\{"runs":\[\{"text":"((?:\\.|[^"\\])+)"\}/g;
    let m: RegExpExecArray | null;
    while ((m = rendererRegex.exec(html)) !== null) {
      const videoId = m[1];
      if (!videoId || seen.has(videoId)) continue;
      seen.add(videoId);
      const unescapeJson = (s: string) => {
        try {
          return JSON.parse(`"${s}"`) as string;
        } catch {
          return s;
        }
      };
      results.push({
        videoId,
        title: unescapeJson(m[2]),
        channel: unescapeJson(m[3]),
      });
      if (results.length >= limit) break;
    }

    // Fallback to bare videoId matches if regex missed any
    if (results.length === 0) {
      const bare = [...html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g)];
      for (const bm of bare) {
        const videoId = bm[1];
        if (!videoId || seen.has(videoId)) continue;
        seen.add(videoId);
        results.push({ videoId, title: query, channel: 'YouTube' });
        if (results.length >= limit) break;
      }
    }
    return results;
  } catch {
    return [];
  }
}

async function searchYouTubeVideoIds(query: string, limit = 4): Promise<string[]> {
  const results = await searchYouTubeResults(query, limit);
  return results.map((r) => r.videoId);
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

  const body = (rawBody ?? {}) as {
    shareUrl?: string;
    type?: string;
    trackQuery?: string;
    youtubeSearchQuery?: string;
  };

  // Direct YouTube song search (for YouTube tab search bar)
  if (body.youtubeSearchQuery?.trim()) {
    const results = await searchYouTubeResults(body.youtubeSearchQuery.trim(), 6);
    return res.status(200).json({ results });
  }

  // On-demand single track resolution (used when switching Next/Prev inside a Spotify playlist)
  if (body.trackQuery?.trim()) {
    const youtubeVideoIds = await searchYouTubeVideoIds(`${body.trackQuery.trim()} audio lyrics`);
    return res.status(200).json({
      youtubeVideoId: youtubeVideoIds[0] ?? null,
      youtubeVideoIds,
    });
  }

  const shareUrl = body.shareUrl?.trim() ?? '';
  if (!shareUrl.startsWith('https://open.spotify.com/')) {
    return res.status(400).json({ error: 'Link Spotify không hợp lệ.' });
  }

  const parsed = parseSpotifyTypeAndId(shareUrl);
  const embedMeta = parsed ? await fetchSpotifyEmbedData(parsed.type, parsed.id) : null;
  const meta =
    embedMeta && embedMeta.tracks.length > 0
      ? embedMeta
      : await fetchSpotifyOEmbedFallback(shareUrl);

  const firstTrack = meta.tracks[0];
  const firstQuery = firstTrack
    ? [firstTrack.title, firstTrack.artist, 'audio lyrics'].filter(Boolean).join(' ')
    : `${meta.title} audio`;

  const firstVideoIds = await searchYouTubeVideoIds(firstQuery);
  const firstVideoId = firstVideoIds[0] ?? null;
  if (firstTrack) {
    firstTrack.youtubeVideoId = firstVideoId;
  }

  return res.status(200).json({
    title: meta.title,
    subtitle: meta.subtitle,
    thumbnailUrl: meta.thumbnailUrl,
    youtubeVideoId: firstVideoId,
    youtubeVideoIds: firstVideoIds,
    tracks: meta.tracks,
  });
}
