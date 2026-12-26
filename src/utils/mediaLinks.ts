export type ParsedYouTubeMedia =
  | {
      ok: true;
      type: 'video' | 'playlist';
      id: string;
      normalizedUrl: string;
      /** Video khởi đầu khi link là dạng watch?v=...&list=... */
      startVideoId?: string;
    }
  | { ok: false; error: string };

export type ParsedSpotifyMedia =
  | {
      ok: true;
      type: 'playlist' | 'track' | 'album';
      id: string;
      shareUrl: string;
      embedUrl: string;
    }
  | { ok: false; error: string };

const YT_ID_REGEX = /^[a-zA-Z0-9_-]{6,64}$/;
const SPOTIFY_ID_REGEX = /^[a-zA-Z0-9]{10,40}$/;

function isNonEmbeddableYouTubeList(listId: string): boolean {
  const upper = listId.toUpperCase();
  return upper === 'WL' || upper === 'LL' || upper === 'LM' || upper.startsWith('RD');
}

export function parseYouTubeUrl(rawInput: string): ParsedYouTubeMedia {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: 'Hãy dán link video hoặc playlist YouTube vào ô trên.' };
  }

  // Allow bare ID if user pastes an 11-char video ID directly
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return {
      ok: true,
      type: 'video',
      id: trimmed,
      normalizedUrl: `https://www.youtube.com/watch?v=${trimmed}`,
    };
  }

  let url: URL;
  try {
    url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return {
      ok: false,
      error: 'Link YouTube chưa đúng định dạng (ví dụ: https://youtu.be/... hoặc https://www.youtube.com/watch?v=...).',
    };
  }

  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  const isYouTubeHost =
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtu.be';

  if (!isYouTubeHost) {
    return {
      ok: false,
      error: 'Chỉ hỗ trợ link từ youtube.com hoặc youtu.be.',
    };
  }

  const listId = url.searchParams.get('list')?.trim();
  const hasPlayableList = Boolean(
    listId && YT_ID_REGEX.test(listId) && !isNonEmbeddableYouTubeList(listId)
  );
  if (url.pathname.startsWith('/playlist') && hasPlayableList && listId) {
    return {
      ok: true,
      type: 'playlist',
      id: listId,
      normalizedUrl: `https://www.youtube.com/playlist?list=${listId}`,
    };
  }

  let videoId: string | null = null;
  if (host === 'youtu.be') {
    videoId = url.pathname.split('/').filter(Boolean)[0] ?? null;
  } else if (url.pathname.startsWith('/watch')) {
    videoId = url.searchParams.get('v');
  } else if (url.pathname.startsWith('/shorts/') || url.pathname.startsWith('/embed/') || url.pathname.startsWith('/live/')) {
    videoId = url.pathname.split('/').filter(Boolean)[1] ?? null;
  }

  // Keep playlist context when user pastes a watch?v=...&list=... or youtu.be/...?list=... URL
  if (hasPlayableList && listId) {
    const validStartVideo = videoId && YT_ID_REGEX.test(videoId) ? videoId : undefined;
    return {
      ok: true,
      type: 'playlist',
      id: listId,
      startVideoId: validStartVideo,
      normalizedUrl: validStartVideo
        ? `https://www.youtube.com/watch?v=${validStartVideo}&list=${listId}`
        : `https://www.youtube.com/playlist?list=${listId}`,
    };
  }

  if (videoId && YT_ID_REGEX.test(videoId)) {
    return {
      ok: true,
      type: 'video',
      id: videoId,
      normalizedUrl: `https://www.youtube.com/watch?v=${videoId}`,
    };
  }

  return {
    ok: false,
    error: 'Không tìm thấy mã video hoặc playlist trong link YouTube này.',
  };
}

export function parseSpotifyUrl(rawInput: string): ParsedSpotifyMedia {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'Hãy dán link playlist, bài hát hoặc album Spotify (open.spotify.com/...).',
    };
  }

  // Support spotify:playlist:<id> URI format
  const uriMatch = trimmed.match(/^spotify:(playlist|track|album):([a-zA-Z0-9]+)$/i);
  if (uriMatch) {
    const type = uriMatch[1].toLowerCase() as 'playlist' | 'track' | 'album';
    const id = uriMatch[2];
    return {
      ok: true,
      type,
      id,
      shareUrl: `https://open.spotify.com/${type}/${id}`,
      embedUrl: `https://open.spotify.com/embed/${type}/${id}?utm_source=generator`,
    };
  }

  let url: URL;
  try {
    url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return {
      ok: false,
      error: 'Link Spotify chưa đúng định dạng (ví dụ: https://open.spotify.com/playlist/...).',
    };
  }

  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host !== 'open.spotify.com') {
    return {
      ok: false,
      error: 'Chỉ hỗ trợ link từ open.spotify.com (playlist, bài hát hoặc album).',
    };
  }

  // Strip optional locale prefix (/intl-vi/...), embed prefix (/embed/...), or /user/<name>/...
  let parts = url.pathname
    .split('/')
    .filter(Boolean)
    .filter((seg) => !seg.startsWith('intl-'));

  if (parts[0]?.toLowerCase() === 'embed') {
    parts = parts.slice(1);
  }
  if (parts[0]?.toLowerCase() === 'user' && parts.length >= 4) {
    parts = parts.slice(2);
  }

  const type = parts[0]?.toLowerCase();
  const id = parts[1];
  if (
    (type === 'playlist' || type === 'track' || type === 'album') &&
    id &&
    SPOTIFY_ID_REGEX.test(id)
  ) {
    return {
      ok: true,
      type,
      id,
      shareUrl: `https://open.spotify.com/${type}/${id}`,
      embedUrl: `https://open.spotify.com/embed/${type}/${id}?utm_source=generator`,
    };
  }

  return {
    ok: false,
    error: 'Link Spotify cần trỏ tới một playlist, track hoặc album hợp lệ.',
  };
}

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}
