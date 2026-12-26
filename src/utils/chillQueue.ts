export interface YouTubeTrackItem {
  videoId: string;
  title: string;
  channel?: string;
}

/**
 * Returns the next or previous item in a YouTube track queue, wrapping around cleanly.
 * Returns null if the queue has no other distinct track to navigate to.
 */
export function resolveYouTubeTrackStep(
  queue: YouTubeTrackItem[],
  currentVideoId: string | null | undefined,
  dir: -1 | 1
): { item: YouTubeTrackItem; index: number } | null {
  if (queue.length === 0) return null;
  if (queue.length === 1) {
    if (currentVideoId && queue[0].videoId === currentVideoId) return null;
    return { item: queue[0], index: 0 };
  }

  const currentIdx = currentVideoId
    ? queue.findIndex((item) => item.videoId === currentVideoId)
    : -1;

  const nextIdx =
    currentIdx >= 0
      ? (currentIdx + dir + queue.length) % queue.length
      : dir > 0
        ? 0
        : queue.length - 1;

  const item = queue[nextIdx];
  return item ? { item, index: nextIdx } : null;
}

/**
 * Merges a track into a queue without duplicating videoId.
 * If already present, updates metadata in place and returns its existing index.
 * Otherwise prepends it at index 0 (capped at maxItems).
 */
export function upsertYouTubeQueueTrack(
  queue: YouTubeTrackItem[],
  track: YouTubeTrackItem,
  maxItems = 15
): { queue: YouTubeTrackItem[]; index: number } {
  const existingIdx = queue.findIndex((item) => item.videoId === track.videoId);
  if (existingIdx >= 0) {
    const nextQueue = queue.map((item, idx) =>
      idx === existingIdx
        ? {
            videoId: item.videoId,
            title: track.title || item.title,
            channel: track.channel ?? item.channel,
          }
        : item
    );
    return { queue: nextQueue, index: existingIdx };
  }
  const nextQueue = [track, ...queue].slice(0, maxItems);
  return { queue: nextQueue, index: 0 };
}

/**
 * Picks the next playable track after an embed error, skipping any already-failed video IDs.
 */
export function findNextPlayableTrack(
  queue: YouTubeTrackItem[],
  currentVideoId: string | null | undefined,
  failedVideoIds: ReadonlySet<string>
): { item: YouTubeTrackItem; index: number } | null {
  if (queue.length === 0) return null;
  const startIdx = currentVideoId
    ? queue.findIndex((item) => item.videoId === currentVideoId)
    : -1;

  for (let offset = 1; offset <= queue.length; offset++) {
    const idx = ((startIdx >= 0 ? startIdx : -1) + offset) % queue.length;
    const candidate = queue[idx];
    if (candidate && candidate.videoId !== currentVideoId && !failedVideoIds.has(candidate.videoId)) {
      return { item: candidate, index: idx };
    }
  }
  return null;
}

export interface SpotifyTrackLike {
  title: string;
  artist: string;
  youtubeVideoId?: string | null;
}

export interface SpotifyResolvedLike {
  youtubeVideoId?: string | null;
  tracks?: SpotifyTrackLike[];
  currentTrackIndex?: number;
}

/**
 * Resolves the exact active Spotify track index and video ID without leaking track 0's ID
 * when another playlist track is currently selected and waiting for resolution.
 */
export function resolveSpotifyActiveTrack(
  resolved: SpotifyResolvedLike | null | undefined
): {
  trackIndex: number;
  track: SpotifyTrackLike | null;
  videoId: string | null;
} {
  if (!resolved) {
    return { trackIndex: 0, track: null, videoId: null };
  }
  const tracks = resolved.tracks ?? [];
  if (tracks.length === 0) {
    return {
      trackIndex: 0,
      track: null,
      videoId: resolved.youtubeVideoId ?? null,
    };
  }
  const safeIdx = Math.max(
    0,
    Math.min(resolved.currentTrackIndex ?? 0, tracks.length - 1)
  );
  const track = tracks[safeIdx] ?? null;
  return {
    trackIndex: safeIdx,
    track,
    videoId: track?.youtubeVideoId ?? null,
  };
}

/**
 * Picks the next untried Spotify track index after an embed error, avoiding infinite loops.
 */
export function findNextUntriedIndex(
  total: number,
  currentIndex: number,
  failedIndices: ReadonlySet<number>
): number | null {
  if (total <= 1) return null;
  for (let offset = 1; offset < total; offset++) {
    const idx = (currentIndex + offset) % total;
    if (!failedIndices.has(idx)) {
      return idx;
    }
  }
  return null;
}

