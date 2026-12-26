import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  ChevronUp,
  CloudRain,
  Disc3,
  ExternalLink,
  Link2,
  Loader2,
  Maximize2,
  Minimize2,
  Music2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume1,
  Volume2,
  VolumeX,
  X,
  Youtube,
} from 'lucide-react';
import { CHILL_CHANNELS, type ChillChannelConfig } from '../config/chillChannels';
import {
  isIOSDevice,
  parseSpotifyUrl,
  parseYouTubeUrl,
} from '../utils/mediaLinks';
import { RainAudioEngine } from '../utils/rainAudio';
import { computeTrackSlideDirection } from '../utils/quizSession';
import {
  findNextPlayableTrack,
  findNextUntriedIndex,
  resolveSpotifyActiveTrack,
  resolveYouTubeTrackStep,
  upsertYouTubeQueueTrack,
  type YouTubeTrackItem,
} from '../utils/chillQueue';
import {
  SPRING_ISLAND,
  SPRING_ISLAND_BOUNCE,
  SPRING_SNAPPY,
} from './MotionPrimitives';

const TRACK_TITLE_VARIANTS = {
  enter: (dir: 1 | -1) => ({
    x: dir * 20,
    opacity: 0,
  }),
  center: {
    x: 0,
    opacity: 1,
  },
  exit: (dir: 1 | -1) => ({
    x: dir * -20,
    opacity: 0,
  }),
};

const TRACK_TITLE_TRANSITION = {
  x: { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const },
  opacity: { duration: 0.16, ease: 'easeOut' as const },
};

const ISLAND_MORPH_TRANSITION = {
  duration: 0.26,
  ease: [0.22, 1, 0.36, 1] as const,
};

function normalizeSearch(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

const CHILL_STORAGE_KEY = 'tramony_chill_player_v1';

interface SpotifyTrackItem {
  title: string;
  artist: string;
  youtubeVideoId?: string | null;
}

interface SpotifyResolvedInfo {
  shareUrl: string;
  title: string;
  subtitle?: string;
  thumbnailUrl?: string;
  youtubeVideoId?: string | null;
  tracks?: SpotifyTrackItem[];
  currentTrackIndex?: number;
}

type ChillViewMode = 'expanded' | 'mini' | 'pill';

type YouTubeHistoryItem = YouTubeTrackItem;

interface PersistedChillState {
  channelId: string;
  volume: number;
  isCollapsed: boolean;
  viewMode: ChillViewMode;
  syncWithShift: boolean;
  autoPlayOnOpen: boolean;
  customYouTubeUrl: string;
  customYouTubeUrls: Record<string, string>;
  youtubeChannelQueues: Record<string, YouTubeHistoryItem[]>;
  youtubeChannelIndices: Record<string, number>;
  customSpotifyUrl: string;
  spotifyResolved?: SpotifyResolvedInfo | null;
  spotifyQueue: SpotifyResolvedInfo[];
  youtubeHistory: YouTubeHistoryItem[];
}

const DEFAULT_CHILL_STATE: PersistedChillState = {
  channelId: CHILL_CHANNELS[0].id, // Xương Rồng — Dangrangto
  volume: 60,
  isCollapsed: true,
  viewMode: 'pill',
  syncWithShift: true,
  autoPlayOnOpen: true,
  customYouTubeUrl: '',
  customYouTubeUrls: {},
  youtubeChannelQueues: {},
  youtubeChannelIndices: {},
  customSpotifyUrl: '',
  spotifyResolved: null,
  spotifyQueue: [],
  youtubeHistory: [],
};

function sanitizeYouTubeTrackList(raw: unknown, maxItems: number): YouTubeHistoryItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const cleaned: YouTubeHistoryItem[] = [];
  for (const item of raw) {
    if (
      item &&
      typeof item === 'object' &&
      typeof (item as YouTubeHistoryItem).videoId === 'string' &&
      (item as YouTubeHistoryItem).videoId.trim()
    ) {
      const videoId = (item as YouTubeHistoryItem).videoId.trim();
      if (seen.has(videoId)) continue;
      seen.add(videoId);
      cleaned.push({
        videoId,
        title:
          typeof (item as YouTubeHistoryItem).title === 'string' &&
          (item as YouTubeHistoryItem).title.trim()
            ? (item as YouTubeHistoryItem).title.trim()
            : 'Video YouTube',
        channel:
          typeof (item as YouTubeHistoryItem).channel === 'string'
            ? (item as YouTubeHistoryItem).channel
            : undefined,
      });
      if (cleaned.length >= maxItems) break;
    }
  }
  return cleaned;
}

function loadChillState(): PersistedChillState {
  try {
    const raw = window.localStorage.getItem(CHILL_STORAGE_KEY);
    if (!raw) return DEFAULT_CHILL_STATE;
    const parsed = JSON.parse(raw) as Partial<PersistedChillState>;
    const validChannel = CHILL_CHANNELS.some((c) => c.id === parsed.channelId)
      ? (parsed.channelId as string)
      : DEFAULT_CHILL_STATE.channelId;
    const isCollapsed =
      typeof parsed.isCollapsed === 'boolean'
        ? parsed.isCollapsed
        : DEFAULT_CHILL_STATE.isCollapsed;
    const viewMode: ChillViewMode =
      parsed.viewMode === 'expanded' || parsed.viewMode === 'mini' || parsed.viewMode === 'pill'
        ? parsed.viewMode
        : isCollapsed
          ? 'pill'
          : 'expanded';
    const legacyCustomYt =
      typeof parsed.customYouTubeUrl === 'string' ? parsed.customYouTubeUrl.trim() : '';
    const customYouTubeUrls: Record<string, string> = {};
    if (parsed.customYouTubeUrls && typeof parsed.customYouTubeUrls === 'object') {
      for (const [k, v] of Object.entries(parsed.customYouTubeUrls)) {
        if (typeof v === 'string' && v.trim()) {
          customYouTubeUrls[k] = v.trim();
        }
      }
    } else if (legacyCustomYt) {
      const activeCh = CHILL_CHANNELS.find((c) => c.id === validChannel);
      const targetId = activeCh?.kind === 'youtube' ? activeCh.id : 'hoc-dem';
      customYouTubeUrls[targetId] = legacyCustomYt;
    }

    const youtubeChannelQueues: Record<string, YouTubeHistoryItem[]> = {};
    if (parsed.youtubeChannelQueues && typeof parsed.youtubeChannelQueues === 'object') {
      for (const [k, v] of Object.entries(parsed.youtubeChannelQueues)) {
        const list = sanitizeYouTubeTrackList(v, 12);
        if (list.length > 0) youtubeChannelQueues[k] = list;
      }
    }

    const youtubeChannelIndices: Record<string, number> = {};
    if (parsed.youtubeChannelIndices && typeof parsed.youtubeChannelIndices === 'object') {
      for (const [k, v] of Object.entries(parsed.youtubeChannelIndices)) {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          youtubeChannelIndices[k] = Math.floor(v);
        }
      }
    }

    return {
      channelId: validChannel,
      volume:
        typeof parsed.volume === 'number'
          ? Math.max(0, Math.min(100, parsed.volume))
          : DEFAULT_CHILL_STATE.volume,
      isCollapsed: viewMode !== 'expanded',
      viewMode,
      syncWithShift:
        typeof parsed.syncWithShift === 'boolean'
          ? parsed.syncWithShift
          : DEFAULT_CHILL_STATE.syncWithShift,
      autoPlayOnOpen:
        typeof parsed.autoPlayOnOpen === 'boolean'
          ? parsed.autoPlayOnOpen
          : DEFAULT_CHILL_STATE.autoPlayOnOpen,
      customYouTubeUrl: legacyCustomYt,
      customYouTubeUrls,
      youtubeChannelQueues,
      youtubeChannelIndices,
      customSpotifyUrl:
        typeof parsed.customSpotifyUrl === 'string' ? parsed.customSpotifyUrl : '',
      spotifyResolved: parsed.spotifyResolved ?? null,
      spotifyQueue: Array.isArray(parsed.spotifyQueue)
        ? parsed.spotifyQueue.filter((item) => item && typeof item.shareUrl === 'string').slice(0, 20)
        : [],
      youtubeHistory: sanitizeYouTubeTrackList(parsed.youtubeHistory, 15),
    };
  } catch {
    return DEFAULT_CHILL_STATE;
  }
}

interface YTPlayerInstance {
  playVideo(): void;
  pauseVideo(): void;
  mute?: () => void;
  unMute?: () => void;
  previousVideo?: () => void;
  nextVideo?: () => void;
  setVolume(vol: number): void;
  loadVideoById(id: string): void;
  cueVideoById?: (id: string) => void;
  loadPlaylist(opts: { list: string; listType: 'playlist'; index?: number }): void;
  cuePlaylist?: (opts: { list: string; listType: 'playlist'; index?: number }) => void;
  getVideoData?: () => { video_id?: string; title?: string; author?: string };
  destroy(): void;
}

interface YTWindow extends Window {
  YT?: {
    Player: new (
      el: HTMLElement | string,
      opts: {
        width?: string | number;
        height?: string | number;
        videoId?: string;
        playerVars?: Record<string, string | number>;
        events?: {
          onReady?: () => void;
          onStateChange?: (e: { data: number }) => void;
          onError?: () => void;
        };
      }
    ) => YTPlayerInstance;
    PlayerState?: {
      PLAYING: number;
      PAUSED: number;
      ENDED: number;
      CUED?: number;
    };
  };
  onYouTubeIframeAPIReady?: () => void;
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  const w = window as YTWindow;
  if (w.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve, reject) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      ytApiPromise = null;
      reject(new Error('Đang ngoại tuyến — không thể tải YouTube.'));
      return;
    }
    const prevCallback = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      resolve();
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      ytApiPromise = null;
      reject(new Error('Không thể tải trình phát YouTube lúc này.'));
    };
    document.head.appendChild(script);
  });

  return ytApiPromise;
}

interface ChillMiniPlayerProps {
  shiftRunning: boolean;
}

export const ChillMiniPlayer: React.FC<ChillMiniPlayerProps> = ({
  shiftRunning,
}) => {
  const [state, setState] = useState<PersistedChillState>(loadChillState);
  const [isPlaying, setIsPlaying] = useState(false);
  const [manuallyStopped, setManuallyStopped] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [isResolvingSpotify, setIsResolvingSpotify] = useState(false);

  const [ytDraft, setYtDraft] = useState(
    () => state.customYouTubeUrls[state.channelId] ?? ''
  );
  const [spotifyDraft, setSpotifyDraft] = useState(state.customSpotifyUrl);
  const [ytInputError, setYtInputError] = useState<string | null>(null);
  const [spotifyInputError, setSpotifyInputError] = useState<string | null>(null);
  const [spotifySearchQuery, setSpotifySearchQuery] = useState('');
  const [ytSearchQuery, setYtSearchQuery] = useState('');
  const [ytSearchResults, setYtSearchResults] = useState<YouTubeHistoryItem[]>([]);
  const [isSearchingYt, setIsSearchingYt] = useState(false);
  const [loadingYtChannelId, setLoadingYtChannelId] = useState<string | null>(null);
  const [liveYtTitle, setLiveYtTitle] = useState<string | null>(null);
  const [trackDir, setTrackDir] = useState<1 | -1>(1);
  const [trackChangeTick, setTrackChangeTick] = useState(0);

  const triggerTrackSlide = useCallback((dir: 1 | -1) => {
    setTrackDir(dir);
    setTrackChangeTick((t) => t + 1);
  }, []);

  const isIOS = useMemo(() => isIOSDevice(), []);
  const asideRef = useRef<HTMLElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rainRef = useRef<RainAudioEngine | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const ytPlayerIdRef = useRef<string | null>(null);
  const ytMountTokenRef = useRef(0);
  const audioPlayReqIdRef = useRef(0);
  const pendingPlayRef = useRef<{
    type: 'video' | 'playlist';
    id: string;
    startVideoId?: string;
  } | null>(null);
  const wantPlayRef = useRef(false);
  const fallbackVideoIdsRef = useRef<string[]>([]);
  const failedYtIdsRef = useRef<Set<string>>(new Set());
  const failedSpotifyTrackIdxsRef = useRef<Set<number>>(new Set());
  const autoFetchedChannelsRef = useRef<Set<string>>(new Set());
  const channelFetchReqRef = useRef<Record<string, number>>({});
  const onVideoEndedRef = useRef<() => void>(() => {});
  const onYouTubeErrorRef = useRef<() => void>(() => {});
  const playTrackRequestIdRef = useRef(0);
  const spotifyApplyReqIdRef = useRef(0);
  const prevShiftRunningRef = useRef(shiftRunning);
  const userInteractedRef = useRef(false);
  const userManuallyPausedRef = useRef(false);
  const volumeRef = useRef(state.volume);
  volumeRef.current = state.volume;
  const lastNonZeroVolumeRef = useRef(state.volume > 0 ? state.volume : 60);
  if (state.volume > 0) {
    lastNonZeroVolumeRef.current = state.volume;
  }
  const latestStateRef = useRef(state);
  latestStateRef.current = state;

  const currentChannel: ChillChannelConfig = useMemo(
    () => CHILL_CHANNELS.find((c) => c.id === state.channelId) ?? CHILL_CHANNELS[0],
    [state.channelId]
  );
  const currentChannelKindRef = useRef(currentChannel.kind);
  currentChannelKindRef.current = currentChannel.kind;

  const activeSpotifyMedia = useMemo(() => {
    const raw = state.customSpotifyUrl.trim() || currentChannel.spotifyUrl?.trim() || '';
    if (!raw) return null;
    const parsed = parseSpotifyUrl(raw);
    return parsed.ok ? parsed : null;
  }, [currentChannel.spotifyUrl, state.customSpotifyUrl]);

  const spotifyTracks = state.spotifyResolved?.tracks ?? [];
  const spotifyActive = useMemo(
    () => resolveSpotifyActiveTrack(state.spotifyResolved),
    [state.spotifyResolved]
  );
  const spotifyTrackIdx = spotifyActive.trackIndex;
  const activeSpotifyTrack = spotifyActive.track;

  const channelCustomYouTubeUrl =
    currentChannel.kind === 'youtube'
      ? (state.customYouTubeUrls[currentChannel.id] ?? '').trim()
      : '';

  const currentYouTubeQueue = useMemo(() => {
    if (currentChannel.kind !== 'youtube') return [];
    const saved = state.youtubeChannelQueues[currentChannel.id] ?? [];
    if (saved.length > 0) return saved;
    return currentChannel.defaultSearchQuery ? [] : state.youtubeHistory;
  }, [
    currentChannel.defaultSearchQuery,
    currentChannel.id,
    currentChannel.kind,
    state.youtubeChannelQueues,
    state.youtubeHistory,
  ]);

  const currentYouTubeTrackIdx = Math.max(
    0,
    Math.min(
      state.youtubeChannelIndices[currentChannel.id] ?? 0,
      Math.max(0, currentYouTubeQueue.length - 1)
    )
  );
  const activeYouTubeQueueTrack =
    currentChannel.kind === 'youtube' ? (currentYouTubeQueue[currentYouTubeTrackIdx] ?? null) : null;

  const activeYouTubeMedia = useMemo(() => {
    if (currentChannel.kind === 'spotify') {
      if (spotifyActive.videoId) {
        return {
          type: 'video' as const,
          id: spotifyActive.videoId,
          startVideoId: undefined as string | undefined,
          isCustom: true,
        };
      }
      return null;
    }
    if (currentChannel.kind !== 'youtube') return null;
    if (channelCustomYouTubeUrl) {
      const parsed = parseYouTubeUrl(channelCustomYouTubeUrl);
      if (parsed.ok) {
        return {
          type: parsed.type,
          id: parsed.id,
          startVideoId: parsed.startVideoId,
          isCustom: true,
        };
      }
    }
    if (currentChannel.youtubeId?.trim()) {
      return {
        type: currentChannel.youtubeType ?? 'video',
        id: currentChannel.youtubeId.trim(),
        startVideoId: undefined as string | undefined,
        isCustom: false,
      };
    }
    if (activeYouTubeQueueTrack) {
      return {
        type: 'video' as const,
        id: activeYouTubeQueueTrack.videoId,
        startVideoId: undefined as string | undefined,
        isCustom: false,
      };
    }
    return null;
  }, [
    activeYouTubeQueueTrack,
    channelCustomYouTubeUrl,
    currentChannel,
    spotifyActive.videoId,
  ]);

  const useSpotifyEmbed =
    currentChannel.kind === 'spotify' &&
    Boolean(activeSpotifyMedia) &&
    !activeYouTubeMedia &&
    spotifyTracks.length === 0 &&
    !isResolvingSpotify;

  // Keep YouTube mount slot alive across Spotify track switches so resolving track N never destroys YT.Player
  const showYouTubeFrame =
    currentChannel.kind === 'youtube' ||
    (currentChannel.kind === 'spotify' &&
      !useSpotifyEmbed &&
      Boolean(activeSpotifyMedia || activeYouTubeMedia));

  // Spotify plays audio-only without showing any MV video box!
  // Also hide the YouTube visual box when a YouTube channel has no media loaded yet.
  const hideYouTubeVideoBox = currentChannel.kind === 'spotify' || !activeYouTubeMedia;

  const isBusyLoading =
    (currentChannel.kind === 'spotify' && isResolvingSpotify) ||
    (currentChannel.kind === 'youtube' && loadingYtChannelId === currentChannel.id);

  const viewMode: ChillViewMode = state.viewMode;
  const isPillMode = viewMode === 'pill';
  const isMiniMode = viewMode === 'mini';
  const isCompactVideoBox =
    isMiniMode && showYouTubeFrame && !hideYouTubeVideoBox && Boolean(activeYouTubeMedia);

  // Sync draft YouTube URL input when switching between YouTube channels
  useEffect(() => {
    if (currentChannel.kind === 'youtube') {
      setYtDraft(state.customYouTubeUrls[currentChannel.id] ?? '');
      setYtInputError(null);
    }
  }, [currentChannel.id, currentChannel.kind, state.customYouTubeUrls]);

  // Preload YouTube IFrame API eagerly when online
  useEffect(() => {
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void loadYouTubeIframeApi().catch(() => {});
    }
  }, []);

  // Debounced localStorage persistence so dragging volume stays locked at 60fps
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(CHILL_STORAGE_KEY, JSON.stringify(latestStateRef.current));
      } catch {
        // Ignore Safari private mode quota error
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [state]);

  // Flush latest state on tab close and clean up all media engines on unmount
  useEffect(() => {
    const flushState = () => {
      try {
        window.localStorage.setItem(CHILL_STORAGE_KEY, JSON.stringify(latestStateRef.current));
      } catch {
        // Ignore
      }
    };
    window.addEventListener('beforeunload', flushState);
    return () => {
      window.removeEventListener('beforeunload', flushState);
      flushState();
      audioRef.current?.pause();
      rainRef.current?.dispose();
      try {
        ytPlayerRef.current?.destroy();
      } catch {
        // Ignore
      }
      ytPlayerRef.current = null;
    };
  }, []);

  const stopRain = useCallback(() => {
    rainRef.current?.stop();
  }, []);

  const pauseAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
  }, []);

  const startAudio = useCallback(
    async (url: string) => {
      const el = audioRef.current;
      if (!el) return;
      const playReqId = ++audioPlayReqIdRef.current;
      setMediaError(null);
      setAutoplayBlocked(false);
      if (!isIOS) {
        const vol = volumeRef.current;
        el.volume = Math.max(0, Math.min(1, vol / 100));
        el.muted = vol === 0;
      }
      if (el.getAttribute('src') !== url) {
        el.setAttribute('src', url);
        el.load();
      }
      try {
        await el.play();
        if (
          playReqId !== audioPlayReqIdRef.current ||
          currentChannelKindRef.current !== 'audio'
        ) {
          el.pause();
          return;
        }
        setIsPlaying(true);
        setAutoplayBlocked(false);
      } catch (err) {
        if (
          playReqId !== audioPlayReqIdRef.current ||
          currentChannelKindRef.current !== 'audio' ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          return;
        }
        setIsPlaying(false);
        setAutoplayBlocked(true);
      }
    },
    [isIOS]
  );

  const pauseYouTube = useCallback(() => {
    ytMountTokenRef.current += 1;
    wantPlayRef.current = false;
    pendingPlayRef.current = null;
    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.pauseVideo();
      } catch {
        // Ignore
      }
    }
  }, []);

  const mountAndPlayYouTube = useCallback(
    async (
      media: { type: 'video' | 'playlist'; id: string; startVideoId?: string },
      autoStart = true
    ) => {
      const mountToken = ++ytMountTokenRef.current;
      setMediaError(null);
      setAutoplayBlocked(false);
      wantPlayRef.current = autoStart;

      try {
        await loadYouTubeIframeApi();
      } catch (err) {
        if (mountToken !== ytMountTokenRef.current) return;
        const isYtActive =
          currentChannelKindRef.current === 'youtube' ||
          currentChannelKindRef.current === 'spotify';
        if (!isYtActive) return;
        setIsPlaying(false);
        setMediaError(
          err instanceof Error
            ? err.message
            : 'Không thể kết nối YouTube. Bạn có thể chuyển sang kênh Mưa để nghe offline.'
        );
        return;
      }

      // Abort if a newer mount/pause happened or user switched away while awaiting API load
      const isYtActiveNow =
        currentChannelKindRef.current === 'youtube' ||
        currentChannelKindRef.current === 'spotify';
      if (mountToken !== ytMountTokenRef.current || !isYtActiveNow) {
        return;
      }

      const effectiveAutoStart =
        autoStart && wantPlayRef.current && !userManuallyPausedRef.current;

      const w = window as YTWindow;
      if (!w.YT?.Player || !ytContainerRef.current) {
        if (effectiveAutoStart) pendingPlayRef.current = media;
        return;
      }

      const mediaKey =
        media.type === 'playlist' && media.startVideoId
          ? `playlist:${media.id}:${media.startVideoId}`
          : `${media.type}:${media.id}`;

      const canReuseExisting =
        Boolean(ytPlayerRef.current) &&
        ytReadyRef.current &&
        Boolean(ytContainerRef.current.querySelector('iframe')) &&
        !(media.type === 'playlist' && media.startVideoId && ytPlayerIdRef.current !== mediaKey);

      if (canReuseExisting && ytPlayerRef.current) {
        try {
          if (ytPlayerIdRef.current !== mediaKey) {
            if (effectiveAutoStart) {
              if (media.type === 'playlist') {
                ytPlayerRef.current.loadPlaylist({ list: media.id, listType: 'playlist' });
              } else {
                ytPlayerRef.current.loadVideoById(media.id);
              }
            } else if (media.type === 'playlist') {
              ytPlayerRef.current.cuePlaylist?.({ list: media.id, listType: 'playlist' });
            } else {
              ytPlayerRef.current.cueVideoById?.(media.id);
            }
            ytPlayerIdRef.current = mediaKey;
          }
          if (!isIOS) {
            const vol = volumeRef.current;
            if (vol === 0) {
              ytPlayerRef.current.mute?.();
              ytPlayerRef.current.setVolume(0);
            } else {
              ytPlayerRef.current.unMute?.();
              ytPlayerRef.current.setVolume(vol);
            }
          }
          if (effectiveAutoStart) {
            if (volumeRef.current > 0) ytPlayerRef.current.unMute?.();
            ytPlayerRef.current.playVideo();
            setIsPlaying(true);
          } else {
            ytPlayerRef.current.pauseVideo();
            setIsPlaying(false);
          }
          return;
        } catch {
          // Fall through to recreate
        }
      }

      try {
        ytPlayerRef.current?.destroy();
      } catch {
        // Ignore
      }
      ytReadyRef.current = false;
      ytPlayerIdRef.current = mediaKey;

      // Create a fresh child mount slot so YT.Player never detaches ytContainerRef.current!
      ytContainerRef.current.innerHTML = '';
      const mountSlot = document.createElement('div');
      ytContainerRef.current.appendChild(mountSlot);

      // Single videos never use native loop (it would stop ENDED events and trap playlists
      // on track 1); repeat / auto-advance is handled in onVideoEndedRef using fresh render values.
      const playerVars: Record<string, string | number> = {
        autoplay: effectiveAutoStart ? 1 : 0,
        playsinline: 1,
        rel: 0,
        modestbranding: 1,
        loop: media.type === 'playlist' ? 1 : 0,
      };
      if (media.type === 'playlist') {
        playerVars.listType = 'playlist';
        playerVars.list = media.id;
      }

      ytPlayerRef.current = new w.YT.Player(mountSlot, {
        width: '100%',
        height: '100%',
        videoId:
          media.type === 'video'
            ? media.id
            : media.startVideoId
              ? media.startVideoId
              : undefined,
        playerVars,
        events: {
          onReady: () => {
            ytReadyRef.current = true;
            try {
              const vol = volumeRef.current;
              if (!isIOS) {
                if (vol === 0) {
                  ytPlayerRef.current?.mute?.();
                  ytPlayerRef.current?.setVolume(0);
                } else {
                  ytPlayerRef.current?.unMute?.();
                  ytPlayerRef.current?.setVolume(vol);
                }
              }
              const readyTitle = ytPlayerRef.current?.getVideoData?.()?.title?.trim();
              if (readyTitle) setLiveYtTitle(readyTitle);
            } catch {
              // Ignore
            }
            const shouldPlay =
              !userManuallyPausedRef.current &&
              (wantPlayRef.current || Boolean(pendingPlayRef.current));
            if (shouldPlay) {
              pendingPlayRef.current = null;
              try {
                if (volumeRef.current > 0) ytPlayerRef.current?.unMute?.();
                ytPlayerRef.current?.playVideo();
                setIsPlaying(true);
              } catch {
                setAutoplayBlocked(true);
                setIsPlaying(false);
              }
            } else {
              pendingPlayRef.current = null;
              try {
                ytPlayerRef.current?.pauseVideo();
              } catch {
                // Ignore
              }
              setIsPlaying(false);
            }
          },
          onStateChange: (e) => {
            const ps = w.YT?.PlayerState;
            if (!ps) return;
            const isYouTubeChannelActive =
              currentChannelKindRef.current === 'youtube' ||
              currentChannelKindRef.current === 'spotify';
            if (e.data === ps.PLAYING) {
              if (!isYouTubeChannelActive) {
                try {
                  ytPlayerRef.current?.pauseVideo();
                } catch {
                  // Ignore
                }
                return;
              }
              userManuallyPausedRef.current = false;
              wantPlayRef.current = true;
              setManuallyStopped(false);
              setIsPlaying(true);
              setAutoplayBlocked(false);
              try {
                const vData = ytPlayerRef.current?.getVideoData?.();
                const vTitle = vData?.title?.trim();
                const vId = vData?.video_id?.trim();
                if (vTitle) {
                  setLiveYtTitle(vTitle);
                  if (vId && currentChannelKindRef.current === 'youtube') {
                    setState((prev) => {
                      const idx = prev.youtubeHistory.findIndex(
                        (h) => h.videoId === vId && h.title === 'Video YouTube riêng'
                      );
                      if (idx < 0) return prev;
                      const nextHist = prev.youtubeHistory.map((h, i) =>
                        i === idx ? { ...h, title: vTitle } : h
                      );
                      return { ...prev, youtubeHistory: nextHist };
                    });
                  }
                }
              } catch {
                // Ignore
              }
            } else if (e.data === ps.PAUSED) {
              if (!isYouTubeChannelActive) return;
              wantPlayRef.current = false;
              setIsPlaying(false);
            } else if (ps.CUED !== undefined && e.data === ps.CUED) {
              if (!isYouTubeChannelActive) return;
              try {
                const vData = ytPlayerRef.current?.getVideoData?.();
                const vTitle = vData?.title?.trim();
                const vId = vData?.video_id?.trim();
                if (vTitle) {
                  setLiveYtTitle(vTitle);
                  if (vId && currentChannelKindRef.current === 'youtube') {
                    setState((prev) => {
                      const idx = prev.youtubeHistory.findIndex(
                        (h) => h.videoId === vId && h.title === 'Video YouTube riêng'
                      );
                      if (idx < 0) return prev;
                      const nextHist = prev.youtubeHistory.map((h, i) =>
                        i === idx ? { ...h, title: vTitle } : h
                      );
                      return { ...prev, youtubeHistory: nextHist };
                    });
                  }
                }
              } catch {
                // Ignore
              }
            } else if (e.data === ps.ENDED) {
              if (!isYouTubeChannelActive) return;
              setIsPlaying(false);
              onVideoEndedRef.current();
            }
          },
          onError: () => {
            onYouTubeErrorRef.current();
          },
        },
      });
    },
    [isIOS]
  );

  // Pre-mount YouTube player whenever showYouTubeFrame is active (single persistent container!)
  useEffect(() => {
    if (!showYouTubeFrame || !activeYouTubeMedia || !ytContainerRef.current) {
      return;
    }
    const mediaKey =
      activeYouTubeMedia.type === 'playlist' && activeYouTubeMedia.startVideoId
        ? `playlist:${activeYouTubeMedia.id}:${activeYouTubeMedia.startVideoId}`
        : `${activeYouTubeMedia.type}:${activeYouTubeMedia.id}`;
    const hasIframe = Boolean(ytContainerRef.current.querySelector('iframe'));
    if (!ytPlayerRef.current || ytPlayerIdRef.current !== mediaKey || !hasIframe) {
      const shouldStart = Boolean(pendingPlayRef.current) || wantPlayRef.current;
      void mountAndPlayYouTube(
        {
          type: activeYouTubeMedia.type,
          id: activeYouTubeMedia.id,
          startVideoId: activeYouTubeMedia.startVideoId,
        },
        shouldStart
      );
    }
  }, [activeYouTubeMedia, mountAndPlayYouTube, showYouTubeFrame]);

  const ensureAndPlayYouTube = useCallback(
    (media: { type: 'video' | 'playlist'; id: string; startVideoId?: string }) => {
      userManuallyPausedRef.current = false;
      wantPlayRef.current = true;
      setManuallyStopped(false);
      if (!ytContainerRef.current) {
        pendingPlayRef.current = media;
        return;
      }
      const mediaKey =
        media.type === 'playlist' && media.startVideoId
          ? `playlist:${media.id}:${media.startVideoId}`
          : `${media.type}:${media.id}`;
      const hasIframe = Boolean(ytContainerRef.current.querySelector('iframe'));
      if (
        hasIframe &&
        ytPlayerRef.current &&
        ytReadyRef.current &&
        ytPlayerIdRef.current === mediaKey
      ) {
        try {
          const vol = volumeRef.current;
          if (!isIOS) {
            if (vol === 0) {
              ytPlayerRef.current.mute?.();
              ytPlayerRef.current.setVolume(0);
            } else {
              ytPlayerRef.current.unMute?.();
              ytPlayerRef.current.setVolume(vol);
            }
          } else if (vol > 0) {
            ytPlayerRef.current.unMute?.();
          }
          ytPlayerRef.current.playVideo();
          setIsPlaying(true);
          setAutoplayBlocked(false);
          return;
        } catch {
          // Fall through
        }
      }
      void mountAndPlayYouTube(media, true);
    },
    [isIOS, mountAndPlayYouTube]
  );

  // Clean up detached YT.Player cleanly whenever YouTube frame unmounts (switching to audio/rain)
  useEffect(() => {
    if (showYouTubeFrame) return;
    ytMountTokenRef.current += 1;
    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.destroy();
      } catch {
        // Ignore
      }
      ytPlayerRef.current = null;
    }
    ytReadyRef.current = false;
    ytPlayerIdRef.current = null;
  }, [showYouTubeFrame]);

  // Flush pending playback once ytContainerRef is mounted
  useEffect(() => {
    if (!showYouTubeFrame || !ytContainerRef.current) return;
    const pending = pendingPlayRef.current;
    if (pending) {
      pendingPlayRef.current = null;
      void mountAndPlayYouTube(pending, true);
    }
  }, [mountAndPlayYouTube, showYouTubeFrame]);

  const fetchYouTubeChannelQueue = useCallback(
    async (
      channel: ChillChannelConfig,
      opts?: { autoPlay?: boolean; forceRefresh?: boolean }
    ) => {
      if (channel.kind !== 'youtube' || !channel.defaultSearchQuery) return;
      const reqId = (channelFetchReqRef.current[channel.id] ?? 0) + 1;
      channelFetchReqRef.current[channel.id] = reqId;
      setLoadingYtChannelId(channel.id);
      setMediaError(null);

      try {
        const res = await fetch('/api/resolve-spotify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            youtubeSearchQuery: channel.defaultSearchQuery,
            limit: 8,
          }),
        });
        if (channelFetchReqRef.current[channel.id] !== reqId) return;
        const stillViewingChannel =
          latestStateRef.current.channelId === channel.id &&
          currentChannelKindRef.current === 'youtube';
        if (!res.ok) {
          if (stillViewingChannel) {
            setMediaError(
              `Không tải được danh sách cho kênh "${channel.label}". Bạn có thể bấm làm mới hoặc dán link YouTube bên dưới.`
            );
          }
          return;
        }
        const data = (await res.json()) as { results?: YouTubeHistoryItem[] };
        const results = sanitizeYouTubeTrackList(data.results, 12);
        if (results.length === 0) {
          if (stillViewingChannel) {
            setMediaError(
              `Chưa tìm thấy bài hát cho kênh "${channel.label}". Bạn có thể tìm hoặc dán link YouTube bên dưới.`
            );
          }
          return;
        }
        autoFetchedChannelsRef.current.add(channel.id);
        failedYtIdsRef.current.clear();
        setState((prev) => {
          const nextCustomUrls = { ...prev.customYouTubeUrls };
          if (opts?.forceRefresh) {
            delete nextCustomUrls[channel.id];
          }
          return {
            ...prev,
            customYouTubeUrls: nextCustomUrls,
            youtubeChannelQueues: {
              ...prev.youtubeChannelQueues,
              [channel.id]: results,
            },
            youtubeChannelIndices: {
              ...prev.youtubeChannelIndices,
              [channel.id]: 0,
            },
          };
        });
        if (!stillViewingChannel) return;
        setLiveYtTitle(results[0].title);
        if (opts?.autoPlay && !userManuallyPausedRef.current) {
          fallbackVideoIdsRef.current = [];
          pauseAudio();
          stopRain();
          ensureAndPlayYouTube({ type: 'video', id: results[0].videoId });
        }
      } catch {
        if (
          channelFetchReqRef.current[channel.id] === reqId &&
          latestStateRef.current.channelId === channel.id
        ) {
          setMediaError(
            `Không kết nối được để tải danh sách "${channel.label}". Bạn có thể chuyển sang kênh Mưa (Offline).`
          );
        }
      } finally {
        if (channelFetchReqRef.current[channel.id] === reqId) {
          setLoadingYtChannelId((curr) => (curr === channel.id ? null : curr));
        }
      }
    },
    [ensureAndPlayYouTube, pauseAudio, stopRain]
  );

  // Auto-populate YouTube channel playlist when opening Học đêm / Học sáng / Việt indie chill
  useEffect(() => {
    if (
      currentChannel.kind !== 'youtube' ||
      channelCustomYouTubeUrl ||
      currentChannel.youtubeId?.trim() ||
      (state.youtubeChannelQueues[currentChannel.id]?.length ?? 0) > 0 ||
      !currentChannel.defaultSearchQuery ||
      autoFetchedChannelsRef.current.has(currentChannel.id)
    ) {
      return;
    }
    void fetchYouTubeChannelQueue(currentChannel, {
      autoPlay: wantPlayRef.current && !userManuallyPausedRef.current,
    });
  }, [
    channelCustomYouTubeUrl,
    currentChannel,
    fetchYouTubeChannelQueue,
    state.youtubeChannelQueues,
  ]);

  const playSpotifyTrackAtRef = useRef<
    (index: number, explicitDir?: 1 | -1, overrideResolved?: SpotifyResolvedInfo) => Promise<void>
  >(async () => {});

  const startCurrentChannel = useCallback(async () => {
    userManuallyPausedRef.current = false;
    setManuallyStopped(false);
    setMediaError(null);
    setAutoplayBlocked(false);

    if (currentChannel.kind === 'audio') {
      stopRain();
      pauseYouTube();
      if (currentChannel.audioUrl) {
        await startAudio(currentChannel.audioUrl);
      }
      return;
    }

    if (currentChannel.kind === 'rain') {
      pauseAudio();
      pauseYouTube();
      if (!rainRef.current) rainRef.current = new RainAudioEngine();
      try {
        await rainRef.current.start(volumeRef.current);
        if (currentChannelKindRef.current === 'rain') {
          setIsPlaying(true);
        }
      } catch {
        if (currentChannelKindRef.current === 'rain') {
          setIsPlaying(false);
          setAutoplayBlocked(true);
        }
      }
      return;
    }

    pauseAudio();
    stopRain();
    if (!activeYouTubeMedia) {
      if (currentChannel.kind === 'spotify' && spotifyTracks.length > 0) {
        void playSpotifyTrackAtRef.current(spotifyTrackIdx);
        return;
      }
      if (currentChannel.kind === 'youtube' && currentChannel.defaultSearchQuery) {
        wantPlayRef.current = true;
        void fetchYouTubeChannelQueue(currentChannel, { autoPlay: true });
        return;
      }
      setIsPlaying(false);
      if (currentChannel.kind === 'youtube') {
        setMediaError(
          `Kênh "${currentChannel.label}" chưa có ID YouTube. Hãy dán link YouTube bên dưới hoặc chuyển sang kênh Mưa.`
        );
      } else {
        setState((prev) => ({ ...prev, viewMode: 'expanded' }));
      }
      return;
    }
    ensureAndPlayYouTube({
      type: activeYouTubeMedia.type,
      id: activeYouTubeMedia.id,
      startVideoId: activeYouTubeMedia.startVideoId,
    });
  }, [
    activeYouTubeMedia,
    currentChannel,
    ensureAndPlayYouTube,
    fetchYouTubeChannelQueue,
    pauseAudio,
    pauseYouTube,
    spotifyTrackIdx,
    spotifyTracks.length,
    startAudio,
    stopRain,
  ]);

  const stopAllPlayback = useCallback(
    (manual = false) => {
      wantPlayRef.current = false;
      if (manual) {
        userManuallyPausedRef.current = true;
        setManuallyStopped(true);
        playTrackRequestIdRef.current += 1;
        spotifyApplyReqIdRef.current += 1;
        setIsResolvingSpotify(false);
      }
      pendingPlayRef.current = null;
      pauseAudio();
      stopRain();
      pauseYouTube();
      setIsPlaying(false);
      setAutoplayBlocked(false);
    },
    [pauseAudio, pauseYouTube, stopRain]
  );

  // Auto-start active channel on first user gesture outside the player & text inputs
  useEffect(() => {
    if (!state.autoPlayOnOpen || userInteractedRef.current) return;
    const handleFirstTap = (e: Event) => {
      if (userInteractedRef.current) return;
      const target = e.target as HTMLElement | null;
      // Ignore taps inside the player itself so Pill Play onClick never double-toggles (start -> immediate stop)
      if (target && asideRef.current?.contains(target)) {
        userInteractedRef.current = true;
        window.removeEventListener('pointerdown', handleFirstTap);
        window.removeEventListener('keydown', handleFirstTap);
        return;
      }
      if (e.type === 'keydown' && target) {
        const tag = target.tagName?.toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }
      userInteractedRef.current = true;
      window.removeEventListener('pointerdown', handleFirstTap);
      window.removeEventListener('keydown', handleFirstTap);

      if (!userManuallyPausedRef.current && !isPlaying) {
        if (currentChannel.kind === 'audio' && currentChannel.audioUrl) {
          void startAudio(currentChannel.audioUrl);
        } else if (currentChannel.kind === 'rain') {
          if (!rainRef.current) rainRef.current = new RainAudioEngine();
          void rainRef.current
            .start(volumeRef.current)
            .then(() => {
              if (currentChannelKindRef.current === 'rain') setIsPlaying(true);
            })
            .catch(() => {
              if (currentChannelKindRef.current === 'rain') {
                setIsPlaying(false);
                setAutoplayBlocked(true);
              }
            });
        } else if (activeYouTubeMedia) {
          ensureAndPlayYouTube({
            type: activeYouTubeMedia.type,
            id: activeYouTubeMedia.id,
            startVideoId: activeYouTubeMedia.startVideoId,
          });
        } else if (currentChannel.kind === 'youtube' && currentChannel.defaultSearchQuery) {
          wantPlayRef.current = true;
          void fetchYouTubeChannelQueue(currentChannel, { autoPlay: true });
        } else if (currentChannel.kind === 'spotify' && spotifyTracks.length > 0) {
          void playSpotifyTrackAtRef.current(spotifyTrackIdx);
        }
      }
    };
    window.addEventListener('pointerdown', handleFirstTap, { passive: true });
    window.addEventListener('keydown', handleFirstTap, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleFirstTap);
      window.removeEventListener('keydown', handleFirstTap);
    };
  }, [
    activeYouTubeMedia,
    currentChannel,
    ensureAndPlayYouTube,
    fetchYouTubeChannelQueue,
    isPlaying,
    spotifyTrackIdx,
    spotifyTracks.length,
    startAudio,
    state.autoPlayOnOpen,
  ]);

  // Sync with shift timer transitions
  useEffect(() => {
    const wasRunning = prevShiftRunningRef.current;
    prevShiftRunningRef.current = shiftRunning;

    if (!state.syncWithShift) return;
    if (!wasRunning && shiftRunning) {
      void startCurrentChannel();
    } else if (wasRunning && !shiftRunning) {
      stopAllPlayback(false);
    }
  }, [shiftRunning, startCurrentChannel, state.syncWithShift, stopAllPlayback]);

  // Update volume live without ever re-mounting or switching active playback
  useEffect(() => {
    if (currentChannel.kind === 'audio') {
      if (!isIOS && audioRef.current) {
        audioRef.current.volume = Math.max(0, Math.min(1, state.volume / 100));
        audioRef.current.muted = state.volume === 0;
      }
    } else if (currentChannel.kind === 'rain') {
      rainRef.current?.setVolume(state.volume);
    } else if (showYouTubeFrame && !isIOS && ytReadyRef.current && ytPlayerRef.current) {
      try {
        if (state.volume === 0) {
          ytPlayerRef.current.mute?.();
          ytPlayerRef.current.setVolume(0);
        } else {
          ytPlayerRef.current.unMute?.();
          ytPlayerRef.current.setVolume(state.volume);
        }
      } catch {
        // Ignore
      }
    }
  }, [currentChannel.kind, isIOS, showYouTubeFrame, state.volume]);

  const handleToggleMute = useCallback(() => {
    setState((prev) => {
      if (prev.volume > 0) {
        lastNonZeroVolumeRef.current = prev.volume;
        return { ...prev, volume: 0 };
      }
      return { ...prev, volume: Math.max(10, lastNonZeroVolumeRef.current || 60) };
    });
  }, []);

  const setViewMode = useCallback((nextMode: ChillViewMode) => {
    setState((prev) => ({
      ...prev,
      viewMode: nextMode,
      isCollapsed: nextMode !== 'expanded',
    }));
  }, []);

  // Allow pressing Escape to collapse expanded player back to pill when no modal dialog is open
  useEffect(() => {
    if (viewMode !== 'expanded') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('[role="dialog"]')) return;
      setViewMode('pill');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setViewMode, viewMode]);

  const handleSelectChannel = (channelId: string, explicitDir?: 1 | -1) => {
    const nextIdx = CHILL_CHANNELS.findIndex((c) => c.id === channelId);
    const next = nextIdx >= 0 ? CHILL_CHANNELS[nextIdx] : null;
    if (!next) return;
    const prevIdx = CHILL_CHANNELS.findIndex((c) => c.id === state.channelId);
    const wasPlaying = isPlaying;
    if (next.id !== state.channelId || explicitDir) {
      triggerTrackSlide(
        computeTrackSlideDirection({
          prevIndex: prevIdx >= 0 ? prevIdx : 0,
          nextIndex: nextIdx,
          explicitDir,
        })
      );
    }
    setMediaError(null);
    setAutoplayBlocked(false);
    setManuallyStopped(false);

    // Cancel any in-flight async Spotify resolution and clear stale Spotify fallbacks when leaving Spotify
    playTrackRequestIdRef.current += 1;
    spotifyApplyReqIdRef.current += 1;
    if (next.kind !== 'spotify') {
      fallbackVideoIdsRef.current = [];
    }
    setIsResolvingSpotify(false);

    const nextSpotifyActive = resolveSpotifyActiveTrack(state.spotifyResolved);
    currentChannelKindRef.current = next.kind;
    if (next.kind !== 'audio') pauseAudio();
    if (next.kind !== 'rain') stopRain();
    if (next.kind !== 'youtube' && !(next.kind === 'spotify' && nextSpotifyActive.videoId)) {
      pauseYouTube();
    }
    setState((prev) => ({ ...prev, channelId }));

    if (!wasPlaying) {
      setIsPlaying(false);
      return;
    }

    // Continue playback seamlessly when switching channels while music is playing
    if (next.kind === 'audio' && next.audioUrl) {
      void startAudio(next.audioUrl);
      return;
    }
    if (next.kind === 'rain') {
      if (!rainRef.current) rainRef.current = new RainAudioEngine();
      void rainRef.current
        .start(volumeRef.current)
        .then(() => {
          if (currentChannelKindRef.current === 'rain') {
            setIsPlaying(true);
          }
        })
        .catch(() => {
          if (currentChannelKindRef.current === 'rain') {
            setIsPlaying(false);
            setAutoplayBlocked(true);
          }
        });
      return;
    }
    if (next.kind === 'youtube') {
      const nextCustomUrl = (state.customYouTubeUrls[next.id] ?? '').trim();
      const customParsed = nextCustomUrl ? parseYouTubeUrl(nextCustomUrl) : null;
      if (customParsed?.ok) {
        setLiveYtTitle(null);
        ensureAndPlayYouTube({
          type: customParsed.type,
          id: customParsed.id,
          startVideoId: customParsed.startVideoId,
        });
        return;
      }
      if (next.youtubeId?.trim()) {
        setLiveYtTitle(null);
        ensureAndPlayYouTube({
          type: next.youtubeType ?? 'video',
          id: next.youtubeId.trim(),
        });
        return;
      }
      const nextQueue = state.youtubeChannelQueues[next.id] ?? [];
      const nextTrackIdx = Math.max(
        0,
        Math.min(state.youtubeChannelIndices[next.id] ?? 0, Math.max(0, nextQueue.length - 1))
      );
      const nextTrack = nextQueue[nextTrackIdx];
      if (nextTrack) {
        setLiveYtTitle(nextTrack.title);
        ensureAndPlayYouTube({ type: 'video', id: nextTrack.videoId });
        return;
      }
      if (next.defaultSearchQuery) {
        pauseYouTube();
        wantPlayRef.current = true;
        void fetchYouTubeChannelQueue(next, { autoPlay: true });
        return;
      }
    }
    if (next.kind === 'spotify') {
      if (nextSpotifyActive.videoId) {
        ensureAndPlayYouTube({ type: 'video', id: nextSpotifyActive.videoId });
        return;
      }
      if ((state.spotifyResolved?.tracks?.length ?? 0) > 0) {
        void playSpotifyTrackAtRef.current(nextSpotifyActive.trackIndex);
        return;
      }
    }
    setIsPlaying(false);
  };

  const handleCycleChannel = (dir: -1 | 1) => {
    const idx = CHILL_CHANNELS.findIndex((c) => c.id === state.channelId);
    const nextIdx = (idx + dir + CHILL_CHANNELS.length) % CHILL_CHANNELS.length;
    handleSelectChannel(CHILL_CHANNELS[nextIdx].id, dir);
  };

  const selectSpotifyQueueItem = useCallback(
    (item: SpotifyResolvedInfo, explicitDir?: 1 | -1) => {
      if (explicitDir) triggerTrackSlide(explicitDir);
      playTrackRequestIdRef.current += 1;
      spotifyApplyReqIdRef.current += 1;
      failedSpotifyTrackIdxsRef.current.clear();
      setIsResolvingSpotify(false);
      setMediaError(null);
      setSpotifyDraft(item.shareUrl);
      currentChannelKindRef.current = 'spotify';
      userManuallyPausedRef.current = false;
      wantPlayRef.current = true;
      setManuallyStopped(false);

      setState((prev) => ({
        ...prev,
        channelId: 'spotify',
        customSpotifyUrl: item.shareUrl,
        spotifyResolved: item,
      }));
      pauseAudio();
      stopRain();

      const resolvedActive = resolveSpotifyActiveTrack(item);
      if (resolvedActive.videoId) {
        ensureAndPlayYouTube({ type: 'video', id: resolvedActive.videoId });
      } else if ((item.tracks?.length ?? 0) > 0) {
        void playSpotifyTrackAtRef.current(resolvedActive.trackIndex, explicitDir, item);
      } else {
        pauseYouTube();
      }
    },
    [ensureAndPlayYouTube, pauseAudio, pauseYouTube, stopRain, triggerTrackSlide]
  );

  const cycleSpotifyQueue = (dir: -1 | 1): boolean => {
    if (currentChannel.kind !== 'spotify' || state.spotifyQueue.length <= 1) {
      return false;
    }
    const currentUrl = state.customSpotifyUrl.trim();
    const curIdx = state.spotifyQueue.findIndex((item) => item.shareUrl === currentUrl);
    const baseIdx = curIdx >= 0 ? curIdx : 0;
    const nextIdx = (baseIdx + dir + state.spotifyQueue.length) % state.spotifyQueue.length;
    selectSpotifyQueueItem(state.spotifyQueue[nextIdx], dir);
    return true;
  };

  const playSpotifyTrackAt = useCallback(
    async (
      index: number,
      explicitDir?: 1 | -1,
      overrideResolved?: SpotifyResolvedInfo
    ) => {
      const current = overrideResolved ?? state.spotifyResolved;
      const tracks = current?.tracks ?? [];
      if (!current || tracks.length === 0) return;
      const safeIdx = ((index % tracks.length) + tracks.length) % tracks.length;
      const target = tracks[safeIdx];
      if (!target) return;

      triggerTrackSlide(
        computeTrackSlideDirection({
          prevIndex: spotifyTrackIdx,
          nextIndex: safeIdx,
          explicitDir,
        })
      );
      const reqId = ++playTrackRequestIdRef.current;
      spotifyApplyReqIdRef.current += 1;
      currentChannelKindRef.current = 'spotify';
      userManuallyPausedRef.current = false;
      wantPlayRef.current = true;
      setManuallyStopped(false);
      pauseAudio();
      stopRain();
      setMediaError(null);

      setState((prev) => {
        const base = overrideResolved ?? prev.spotifyResolved;
        if (!base) return { ...prev, channelId: 'spotify' };
        const updatedResolved: SpotifyResolvedInfo = {
          ...base,
          currentTrackIndex: safeIdx,
          youtubeVideoId: target.youtubeVideoId ?? base.youtubeVideoId,
        };
        return {
          ...prev,
          channelId: 'spotify',
          customSpotifyUrl: updatedResolved.shareUrl,
          spotifyResolved: updatedResolved,
          spotifyQueue: prev.spotifyQueue.map((q) =>
            q.shareUrl === updatedResolved.shareUrl ? updatedResolved : q
          ),
        };
      });

      if (target.youtubeVideoId) {
        setIsResolvingSpotify(false);
        ensureAndPlayYouTube({ type: 'video', id: target.youtubeVideoId });
        return;
      }

      setIsResolvingSpotify(true);
      try {
        const res = await fetch('/api/resolve-spotify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            trackQuery: [target.title, target.artist].filter(Boolean).join(' '),
          }),
        });
        if (
          reqId !== playTrackRequestIdRef.current ||
          currentChannelKindRef.current !== 'spotify'
        ) {
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as {
            youtubeVideoId?: string | null;
            youtubeVideoIds?: string[];
          };
          if (
            reqId !== playTrackRequestIdRef.current ||
            currentChannelKindRef.current !== 'spotify'
          ) {
            return;
          }
          if (Array.isArray(data.youtubeVideoIds)) {
            fallbackVideoIdsRef.current = data.youtubeVideoIds.slice(1);
          }
          if (data.youtubeVideoId) {
            const vid = data.youtubeVideoId;
            setState((prev) => {
              const base = prev.spotifyResolved;
              if (!base?.tracks) return prev;
              const nextTracks = base.tracks.map((t, i) =>
                i === safeIdx ? { ...t, youtubeVideoId: vid } : t
              );
              const updatedResolved: SpotifyResolvedInfo = {
                ...base,
                currentTrackIndex: safeIdx,
                youtubeVideoId: vid,
                tracks: nextTracks,
              };
              return {
                ...prev,
                spotifyResolved: updatedResolved,
                spotifyQueue: prev.spotifyQueue.map((q) =>
                  q.shareUrl === updatedResolved.shareUrl ? updatedResolved : q
                ),
              };
            });
            ensureAndPlayYouTube({ type: 'video', id: vid });
          } else {
            failedSpotifyTrackIdxsRef.current.add(safeIdx);
            const nextUntried = findNextUntriedIndex(
              tracks.length,
              safeIdx,
              failedSpotifyTrackIdxsRef.current
            );
            if (nextUntried !== null) {
              void playSpotifyTrackAtRef.current(nextUntried, 1, current);
              return;
            }
            setMediaError('Không tìm thấy bản phát phù hợp cho bài này trên YouTube.');
          }
        } else {
          setMediaError('Máy chủ tìm nhạc đang bận. Vui lòng thử lại sau ít giây.');
        }
      } catch {
        if (
          reqId === playTrackRequestIdRef.current &&
          currentChannelKindRef.current === 'spotify'
        ) {
          setMediaError('Không tải được bài tiếp theo. Bạn thử bấm chuyển bài lại nhé.');
        }
      } finally {
        if (reqId === playTrackRequestIdRef.current) {
          setIsResolvingSpotify(false);
        }
      }
    },
    [
      ensureAndPlayYouTube,
      pauseAudio,
      spotifyTrackIdx,
      state.spotifyResolved,
      stopRain,
      triggerTrackSlide,
    ]
  );

  playSpotifyTrackAtRef.current = playSpotifyTrackAt;

  const playYouTubeChannelTrackAt = useCallback(
    (
      channelId: string,
      index: number,
      explicitDir?: 1 | -1,
      overrideQueue?: YouTubeHistoryItem[]
    ) => {
      const queue =
        overrideQueue ??
        ((state.youtubeChannelQueues[channelId]?.length ?? 0) > 0
          ? state.youtubeChannelQueues[channelId]
          : state.youtubeHistory);
      if (!queue || queue.length === 0) return;
      const safeIdx = ((index % queue.length) + queue.length) % queue.length;
      const target = queue[safeIdx];
      if (!target) return;

      triggerTrackSlide(
        computeTrackSlideDirection({
          prevIndex: state.youtubeChannelIndices[channelId] ?? 0,
          nextIndex: safeIdx,
          explicitDir,
        })
      );
      userManuallyPausedRef.current = false;
      wantPlayRef.current = true;
      setManuallyStopped(false);
      setMediaError(null);
      setLiveYtTitle(target.title);
      currentChannelKindRef.current = 'youtube';
      pauseAudio();
      stopRain();

      setState((prev) => {
        const nextCustomUrls = { ...prev.customYouTubeUrls };
        delete nextCustomUrls[channelId];
        const nextQueues = overrideQueue
          ? { ...prev.youtubeChannelQueues, [channelId]: overrideQueue }
          : (prev.youtubeChannelQueues[channelId]?.length ?? 0) > 0
            ? prev.youtubeChannelQueues
            : { ...prev.youtubeChannelQueues, [channelId]: queue };
        return {
          ...prev,
          channelId,
          customYouTubeUrls: nextCustomUrls,
          youtubeChannelQueues: nextQueues,
          youtubeChannelIndices: {
            ...prev.youtubeChannelIndices,
            [channelId]: safeIdx,
          },
          youtubeHistory: [
            target,
            ...prev.youtubeHistory.filter((h) => h.videoId !== target.videoId),
          ].slice(0, 15),
        };
      });

      ensureAndPlayYouTube({ type: 'video', id: target.videoId });
    },
    [
      ensureAndPlayYouTube,
      pauseAudio,
      state.youtubeChannelIndices,
      state.youtubeChannelQueues,
      state.youtubeHistory,
      stopRain,
      triggerTrackSlide,
    ]
  );

  const stepYouTubeTrack = useCallback(
    (dir: -1 | 1): boolean => {
      if (currentChannel.kind !== 'youtube') return false;

      // 1. Native YouTube playlist (pasted /playlist?list=... or /watch?v=...&list=...)
      if (activeYouTubeMedia?.type === 'playlist') {
        userManuallyPausedRef.current = false;
        wantPlayRef.current = true;
        setManuallyStopped(false);
        setMediaError(null);
        triggerTrackSlide(dir);
        if (ytPlayerRef.current && ytReadyRef.current) {
          try {
            if (dir > 0) {
              ytPlayerRef.current.nextVideo?.();
            } else {
              ytPlayerRef.current.previousVideo?.();
            }
            if (volumeRef.current > 0) ytPlayerRef.current.unMute?.();
            ytPlayerRef.current.playVideo();
            setIsPlaying(true);
            return true;
          } catch {
            // Fall through to re-ensure playback
          }
        }
        ensureAndPlayYouTube(activeYouTubeMedia);
        return true;
      }

      // 2. Channel YouTube track queue (auto-fetched for Học đêm / Học sáng / Việt indie chill, search results, or history)
      const step = resolveYouTubeTrackStep(
        currentYouTubeQueue,
        activeYouTubeMedia?.id,
        dir
      );
      if (step) {
        playYouTubeChannelTrackAt(currentChannel.id, step.index, dir, currentYouTubeQueue);
        return true;
      }

      // 3. Queue hasn't been fetched yet for this channel — fetch and play immediately
      if (currentChannel.defaultSearchQuery) {
        userManuallyPausedRef.current = false;
        wantPlayRef.current = true;
        setManuallyStopped(false);
        void fetchYouTubeChannelQueue(currentChannel, {
          autoPlay: true,
          forceRefresh: true,
        });
        return true;
      }

      return false;
    },
    [
      activeYouTubeMedia,
      currentChannel,
      currentYouTubeQueue,
      ensureAndPlayYouTube,
      fetchYouTubeChannelQueue,
      playYouTubeChannelTrackAt,
      triggerTrackSlide,
    ]
  );

  // Auto-advance when current Spotify playlist track or YouTube channel track finishes
  useEffect(() => {
    onVideoEndedRef.current = () => {
      if (currentChannel.kind === 'spotify' && spotifyTracks.length > 1) {
        void playSpotifyTrackAt(spotifyTrackIdx + 1, 1);
        return;
      }
      if (
        currentChannel.kind === 'youtube' &&
        activeYouTubeMedia?.type === 'video' &&
        !activeYouTubeMedia.isCustom &&
        currentYouTubeQueue.length > 1
      ) {
        const nextStep = resolveYouTubeTrackStep(
          currentYouTubeQueue,
          activeYouTubeMedia.id,
          1
        );
        if (nextStep) {
          playYouTubeChannelTrackAt(
            currentChannel.id,
            nextStep.index,
            1,
            currentYouTubeQueue
          );
          return;
        }
      }
      // Single video: repeat it
      if (activeYouTubeMedia?.type === 'video' && ytPlayerRef.current && ytReadyRef.current) {
        try {
          ytPlayerRef.current.loadVideoById(activeYouTubeMedia.id);
          setIsPlaying(true);
        } catch {
          // Ignore
        }
      }
    };
  }, [
    activeYouTubeMedia,
    currentChannel.id,
    currentChannel.kind,
    currentYouTubeQueue,
    playSpotifyTrackAt,
    playYouTubeChannelTrackAt,
    spotifyTrackIdx,
    spotifyTracks.length,
  ]);

  // Handle YouTube embed errors (Error 101/150): auto-skip to next playable track
  useEffect(() => {
    onYouTubeErrorRef.current = () => {
      if (
        currentChannelKindRef.current !== 'youtube' &&
        currentChannelKindRef.current !== 'spotify'
      ) {
        return;
      }

      // 1. Spotify fallback video IDs — only consume on Spotify channel and persist winning candidate
      if (currentChannel.kind === 'spotify') {
        const nextCandidate = fallbackVideoIdsRef.current.shift();
        if (nextCandidate && ytPlayerRef.current && ytReadyRef.current) {
          try {
            ytPlayerIdRef.current = `video:${nextCandidate}`;
            setState((prev) => {
              const base = prev.spotifyResolved;
              if (!base) return prev;
              const nextTracks = base.tracks
                ? base.tracks.map((t, i) =>
                    i === spotifyTrackIdx ? { ...t, youtubeVideoId: nextCandidate } : t
                  )
                : undefined;
              const updated: SpotifyResolvedInfo = {
                ...base,
                youtubeVideoId: nextCandidate,
                tracks: nextTracks,
              };
              return {
                ...prev,
                spotifyResolved: updated,
                spotifyQueue: prev.spotifyQueue.map((q) =>
                  q.shareUrl === updated.shareUrl ? updated : q
                ),
              };
            });
            ytPlayerRef.current.loadVideoById(nextCandidate);
            if (volumeRef.current > 0) ytPlayerRef.current.unMute?.();
            ytPlayerRef.current.playVideo();
            return;
          } catch {
            // Fall through
          }
        }
      }

      // 2. Spotify playlist auto-skip when all candidate video IDs for this track are embed-blocked
      if (currentChannel.kind === 'spotify' && spotifyTracks.length > 1) {
        failedSpotifyTrackIdxsRef.current.add(spotifyTrackIdx);
        const nextUntried = findNextUntriedIndex(
          spotifyTracks.length,
          spotifyTrackIdx,
          failedSpotifyTrackIdxsRef.current
        );
        if (nextUntried !== null) {
          void playSpotifyTrackAtRef.current(nextUntried, 1);
          return;
        }
      }

      // 3. YouTube channel queue auto-skip on embed-blocked video
      if (
        currentChannel.kind === 'youtube' &&
        activeYouTubeMedia?.type === 'video' &&
        !activeYouTubeMedia.isCustom &&
        currentYouTubeQueue.length > 1
      ) {
        failedYtIdsRef.current.add(activeYouTubeMedia.id);
        const fallback = findNextPlayableTrack(
          currentYouTubeQueue,
          activeYouTubeMedia.id,
          failedYtIdsRef.current
        );
        if (fallback) {
          playYouTubeChannelTrackAt(
            currentChannel.id,
            fallback.index,
            1,
            currentYouTubeQueue
          );
          return;
        }
      }

      setIsPlaying(false);
      setMediaError(
        'Bản nhạc này bị chặn phát nhúng. Bạn thử bấm chuyển bài tiếp theo hoặc dán link khác nhé.'
      );
    };
  }, [
    activeYouTubeMedia,
    currentChannel.id,
    currentChannel.kind,
    currentYouTubeQueue,
    playYouTubeChannelTrackAt,
    spotifyTrackIdx,
    spotifyTracks.length,
  ]);

  const handlePrevTrack = () => {
    if (currentChannel.kind === 'spotify' && spotifyTracks.length > 1) {
      void playSpotifyTrackAt(spotifyTrackIdx - 1, -1);
      return;
    }
    if (cycleSpotifyQueue(-1)) return;
    if (currentChannel.kind === 'youtube' && stepYouTubeTrack(-1)) return;
    handleCycleChannel(-1);
  };

  const handleNextTrack = () => {
    if (currentChannel.kind === 'spotify' && spotifyTracks.length > 1) {
      void playSpotifyTrackAt(spotifyTrackIdx + 1, 1);
      return;
    }
    if (cycleSpotifyQueue(1)) return;
    if (currentChannel.kind === 'youtube' && stepYouTubeTrack(1)) return;
    handleCycleChannel(1);
  };

  const handleSearchYouTube = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = ytSearchQuery.trim();
    if (!q) return;
    setIsSearchingYt(true);
    setYtInputError(null);
    try {
      const res = await fetch('/api/resolve-spotify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ youtubeSearchQuery: q }),
      });
      if (res.ok) {
        const data = (await res.json()) as { results?: YouTubeHistoryItem[] };
        const results = Array.isArray(data.results) ? data.results : [];
        setYtSearchResults(results);
        if (results.length === 0) {
          setYtInputError('Không tìm thấy video phù hợp. Thử từ khóa khác hoặc dán link trực tiếp.');
        }
      } else {
        setYtSearchResults([]);
        setYtInputError('Không thể tìm kiếm YouTube lúc này. Bạn có thể dán link trực tiếp.');
      }
    } catch {
      setYtInputError('Không thể tìm kiếm YouTube lúc này. Bạn có thể dán link trực tiếp.');
    } finally {
      setIsSearchingYt(false);
    }
  };

  // Pasting/searching YouTube must land on a channel that actually shows the YouTube frame
  const youtubeChannelFor = (channelId: string): string =>
    CHILL_CHANNELS.find((c) => c.id === channelId)?.kind === 'youtube' ? channelId : 'hoc-dem';

  const handlePlayYouTubeItem = (
    item: YouTubeHistoryItem,
    sourceList?: YouTubeHistoryItem[]
  ) => {
    const targetChannelId = youtubeChannelFor(state.channelId);
    const baseQueue =
      sourceList && sourceList.length > 0
        ? sourceList
        : state.youtubeChannelQueues[targetChannelId] ?? [];
    const merged = upsertYouTubeQueueTrack(baseQueue, item, 12);

    triggerTrackSlide(1);
    setYtDraft('');
    setYtInputError(null);
    setMediaError(null);
    setLiveYtTitle(item.title);
    failedYtIdsRef.current.delete(item.videoId);
    userManuallyPausedRef.current = false;
    wantPlayRef.current = true;
    setState((prev) => {
      const nextCustomUrls = { ...prev.customYouTubeUrls };
      delete nextCustomUrls[targetChannelId];
      return {
        ...prev,
        channelId: targetChannelId,
        customYouTubeUrl: '',
        customYouTubeUrls: nextCustomUrls,
        youtubeChannelQueues: {
          ...prev.youtubeChannelQueues,
          [targetChannelId]: merged.queue,
        },
        youtubeChannelIndices: {
          ...prev.youtubeChannelIndices,
          [targetChannelId]: merged.index,
        },
        youtubeHistory: [
          item,
          ...prev.youtubeHistory.filter((h) => h.videoId !== item.videoId),
        ].slice(0, 15),
      };
    });
    currentChannelKindRef.current = 'youtube';
    fallbackVideoIdsRef.current = [];
    pauseAudio();
    stopRain();
    ensureAndPlayYouTube({ type: 'video', id: item.videoId });
  };

  const handleApplyYouTubeLink = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseYouTubeUrl(ytDraft);
    if (!parsed.ok) {
      setYtInputError(parsed.error);
      return;
    }
    const targetChannelId = youtubeChannelFor(state.channelId);
    setYtInputError(null);
    setMediaError(null);
    setLiveYtTitle(null);
    userManuallyPausedRef.current = false;
    wantPlayRef.current = true;
    setState((prev) => {
      const nextHistory =
        parsed.type === 'video'
          ? [
              { videoId: parsed.id, title: 'Video YouTube riêng' },
              ...prev.youtubeHistory.filter((h) => h.videoId !== parsed.id),
            ].slice(0, 15)
          : prev.youtubeHistory;
      return {
        ...prev,
        channelId: targetChannelId,
        customYouTubeUrl: parsed.normalizedUrl,
        customYouTubeUrls: {
          ...prev.customYouTubeUrls,
          [targetChannelId]: parsed.normalizedUrl,
        },
        youtubeHistory: nextHistory,
        isCollapsed: false,
        viewMode: 'expanded',
      };
    });
    currentChannelKindRef.current = 'youtube';
    fallbackVideoIdsRef.current = [];
    pauseAudio();
    stopRain();
    ensureAndPlayYouTube({
      type: parsed.type,
      id: parsed.id,
      startVideoId: parsed.startVideoId,
    });
  };

  const handleClearChannelCustomYouTube = () => {
    if (currentChannel.kind !== 'youtube') return;
    setYtDraft('');
    setYtInputError(null);
    setLiveYtTitle(null);
    const channelId = currentChannel.id;
    const savedQueue = state.youtubeChannelQueues[channelId] ?? [];
    setState((prev) => {
      const nextCustomUrls = { ...prev.customYouTubeUrls };
      delete nextCustomUrls[channelId];
      return {
        ...prev,
        customYouTubeUrl: '',
        customYouTubeUrls: nextCustomUrls,
      };
    });
    if (savedQueue.length > 0) {
      const idx = Math.max(
        0,
        Math.min(state.youtubeChannelIndices[channelId] ?? 0, savedQueue.length - 1)
      );
      setLiveYtTitle(savedQueue[idx].title);
      ensureAndPlayYouTube({ type: 'video', id: savedQueue[idx].videoId });
    } else if (currentChannel.defaultSearchQuery) {
      void fetchYouTubeChannelQueue(currentChannel, { autoPlay: true, forceRefresh: true });
    }
  };

  const handleResetCustomYouTube = () => {
    setYtDraft('');
    setYtInputError(null);
    setState((prev) => {
      const nextCustomUrls = { ...prev.customYouTubeUrls };
      if (currentChannel.kind === 'youtube') {
        delete nextCustomUrls[currentChannel.id];
      }
      return {
        ...prev,
        channelId: 'xuong-rong',
        customYouTubeUrl: '',
        customYouTubeUrls: nextCustomUrls,
      };
    });
    currentChannelKindRef.current = 'audio';
    stopRain();
    pauseYouTube();
    const defaultAudio = CHILL_CHANNELS[0].audioUrl;
    if (defaultAudio) {
      void startAudio(defaultAudio);
      return;
    }
    const defaultId = CHILL_CHANNELS[0].youtubeId;
    if (defaultId) {
      ensureAndPlayYouTube({ type: 'video', id: defaultId });
    }
  };

  const handleApplySpotifyLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseSpotifyUrl(spotifyDraft);
    if (!parsed.ok) {
      setSpotifyInputError(parsed.error);
      return;
    }
    const applyReqId = ++spotifyApplyReqIdRef.current;
    playTrackRequestIdRef.current += 1;
    failedSpotifyTrackIdxsRef.current.clear();
    setSpotifyInputError(null);
    setMediaError(null);
    setIsResolvingSpotify(true);
    currentChannelKindRef.current = 'spotify';
    userManuallyPausedRef.current = false;
    wantPlayRef.current = true;
    pauseAudio();
    stopRain();
    pauseYouTube();

    setState((prev) => ({
      ...prev,
      channelId: 'spotify',
      customSpotifyUrl: parsed.shareUrl,
      spotifyResolved:
        prev.spotifyResolved?.shareUrl === parsed.shareUrl ? prev.spotifyResolved : null,
      isCollapsed: false,
      viewMode: 'expanded',
    }));

    const upsertSpotifyQueue = (
      queue: SpotifyResolvedInfo[],
      entry: SpotifyResolvedInfo
    ): SpotifyResolvedInfo[] => {
      const filtered = queue.filter((q) => q.shareUrl !== entry.shareUrl);
      return [entry, ...filtered].slice(0, 20);
    };

    try {
      const res = await fetch('/api/resolve-spotify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shareUrl: parsed.shareUrl, type: parsed.type }),
      });
      if (
        applyReqId !== spotifyApplyReqIdRef.current ||
        currentChannelKindRef.current !== 'spotify'
      ) {
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as {
          title?: string;
          subtitle?: string;
          thumbnailUrl?: string;
          youtubeVideoId?: string | null;
          youtubeVideoIds?: string[];
          tracks?: SpotifyTrackItem[];
        };
        if (
          applyReqId !== spotifyApplyReqIdRef.current ||
          currentChannelKindRef.current !== 'spotify'
        ) {
          return;
        }
        if (Array.isArray(data.youtubeVideoIds)) {
          fallbackVideoIdsRef.current = data.youtubeVideoIds.slice(1);
        }
        const resolved: SpotifyResolvedInfo = {
          shareUrl: parsed.shareUrl,
          title: data.title || 'Spotify',
          subtitle: data.subtitle,
          thumbnailUrl: data.thumbnailUrl,
          youtubeVideoId: data.youtubeVideoId,
          tracks: Array.isArray(data.tracks) ? data.tracks : undefined,
          currentTrackIndex: 0,
        };
        setState((prev) => ({
          ...prev,
          spotifyResolved: resolved,
          spotifyQueue: upsertSpotifyQueue(prev.spotifyQueue, resolved),
        }));
        if (data.youtubeVideoId) {
          ensureAndPlayYouTube({ type: 'video', id: data.youtubeVideoId });
        } else if (resolved.tracks && resolved.tracks.length > 0) {
          void playSpotifyTrackAtRef.current(
            resolved.tracks.length > 1 ? 1 : 0,
            undefined,
            resolved
          );
        }
      } else {
        setMediaError('Không tải được danh sách phát Spotify này. Vui lòng kiểm tra lại link.');
        const fallbackEntry: SpotifyResolvedInfo = {
          shareUrl: parsed.shareUrl,
          title: parsed.type === 'playlist' ? 'Spotify Playlist' : 'Spotify Track',
          youtubeVideoId: null,
        };
        setState((prev) => ({
          ...prev,
          spotifyResolved: fallbackEntry,
        }));
      }
    } catch {
      if (applyReqId !== spotifyApplyReqIdRef.current) return;
      const fallbackEntry: SpotifyResolvedInfo = {
        shareUrl: parsed.shareUrl,
        title: parsed.type === 'playlist' ? 'Spotify Playlist' : 'Spotify Track',
        youtubeVideoId: null,
      };
      setState((prev) => ({
        ...prev,
        spotifyResolved: fallbackEntry,
        spotifyQueue: upsertSpotifyQueue(prev.spotifyQueue, fallbackEntry),
      }));
    } finally {
      if (applyReqId === spotifyApplyReqIdRef.current) {
        setIsResolvingSpotify(false);
      }
    }
  };

  const handleRemoveSpotifyQueueItem = (shareUrl: string) => {
    const remaining = state.spotifyQueue.filter((item) => item.shareUrl !== shareUrl);
    const removingCurrent = state.customSpotifyUrl.trim() === shareUrl;
    if (removingCurrent && remaining.length === 0) {
      playTrackRequestIdRef.current += 1;
      spotifyApplyReqIdRef.current += 1;
      setIsResolvingSpotify(false);
      if (currentChannel.kind === 'spotify') {
        pauseYouTube();
        setIsPlaying(false);
      }
      setSpotifyDraft('');
      setState((prev) => ({
        ...prev,
        customSpotifyUrl: '',
        spotifyResolved: null,
        spotifyQueue: [],
      }));
      return;
    }
    if (removingCurrent && remaining.length > 0) {
      const nextItem = remaining[0];
      setSpotifyDraft(nextItem.shareUrl);
      setState((prev) => ({
        ...prev,
        customSpotifyUrl: nextItem.shareUrl,
        spotifyResolved: nextItem,
        spotifyQueue: remaining,
      }));
      if (currentChannel.kind === 'spotify') {
        const nextActive = resolveSpotifyActiveTrack(nextItem);
        if (nextActive.videoId && isPlaying) {
          ensureAndPlayYouTube({ type: 'video', id: nextActive.videoId });
        } else {
          pauseYouTube();
          setIsPlaying(false);
        }
      }
      return;
    }
    setState((prev) => ({
      ...prev,
      spotifyQueue: remaining,
    }));
  };

  const handleRemoveYouTubeHistoryItem = (videoId: string) => {
    setState((prev) => ({
      ...prev,
      youtubeHistory: prev.youtubeHistory.filter((item) => item.videoId !== videoId),
    }));
  };

  const handleShareSpotify = async () => {
    if (!activeSpotifyMedia) return;
    const shareText = `Nghe cùng mình danh sách nhạc ôn thi trên Trạm Ôn Y: ${activeSpotifyMedia.shareUrl}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: state.spotifyResolved?.title || 'Playlist ôn thi — Trạm Ôn Y',
          text: 'Cùng nghe danh sách nhạc tập trung ôn thi nhé!',
          url: activeSpotifyMedia.shareUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(activeSpotifyMedia.shareUrl);
      setShareNotice('Đã sao chép link!');
      window.setTimeout(() => setShareNotice(null), 2500);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      try {
        await navigator.clipboard.writeText(shareText);
        setShareNotice('Đã sao chép link!');
        window.setTimeout(() => setShareNotice(null), 2500);
      } catch {
        setShareNotice('Copy link từ ô trên để gửi nhé.');
      }
    }
  };

  const displayTitle =
    currentChannel.kind === 'spotify'
      ? activeSpotifyTrack?.title || state.spotifyResolved?.title || currentChannel.label
      : currentChannel.kind === 'youtube'
        ? activeYouTubeMedia?.type === 'playlist'
          ? liveYtTitle || currentChannel.label
          : activeYouTubeQueueTrack && activeYouTubeMedia?.id === activeYouTubeQueueTrack.videoId
            ? activeYouTubeQueueTrack.title
            : liveYtTitle ||
              (activeYouTubeMedia?.type === 'video'
                ? state.youtubeHistory.find((h) => h.videoId === activeYouTubeMedia.id)?.title
                : undefined) ||
              currentChannel.label
        : currentChannel.label;

  return (
    <aside
      ref={asideRef}
      aria-label="Góc chill phát nhạc ôn thi"
      className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-40 max-w-[calc(100vw-2rem)]"
    >
      <audio
        ref={audioRef}
        src={currentChannel.kind === 'audio' ? currentChannel.audioUrl : undefined}
        loop
        preload="metadata"
        onPlay={() => {
          if (currentChannelKindRef.current === 'audio') {
            setIsPlaying(true);
            setAutoplayBlocked(false);
          }
        }}
        onPause={() => {
          if (currentChannelKindRef.current === 'audio') {
            setIsPlaying(false);
          }
        }}
        onError={() => {
          if (currentChannelKindRef.current === 'audio') {
            setIsPlaying(false);
            setMediaError('Không tải được file nhạc nền MP3.');
          }
        }}
      />
      {/* Single persistent Dynamic Island shell — pure GPU layout morph, zero overshoot, locked 60fps */}
      <motion.div
        layout
        transition={{ layout: ISLAND_MORPH_TRANSITION }}
        style={{
          borderRadius: isPillMode ? 28 : 16,
          originX: 1,
          originY: 1,
          willChange: 'transform',
        }}
        className={
          isPillMode
            ? `relative flex flex-col border bg-[var(--color-surface)] px-2.5 py-1.5 shadow-lg transition-colors duration-200 ${
                isPlaying
                  ? 'animate-pill-glow border-[var(--color-rose-med)]/55'
                  : useSpotifyEmbed
                    ? 'border-[var(--color-rose-med)]/45 ring-2 ring-[var(--color-rose-med)]/20'
                    : 'border-[var(--color-border-warm)]'
              }`
            : isMiniMode
              ? isCompactVideoBox
                ? 'relative flex flex-col max-h-[calc(100dvh-2rem-env(safe-area-inset-bottom))] w-[304px] max-w-[calc(100vw-2rem)] border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-2 shadow-xl'
                : 'relative flex flex-col max-h-[calc(100dvh-2rem-env(safe-area-inset-bottom))] w-[304px] max-w-[calc(100vw-2rem)] border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-2.5 shadow-xl'
              : 'relative flex flex-col max-h-[calc(100dvh-2rem-env(safe-area-inset-bottom))] w-[calc(100vw-2rem)] overflow-hidden border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-3.5 shadow-2xl sm:w-[370px]'
        }
      >
        {/* 1. Mode-specific Header / Pill Controls (no popLayout exit overlap so shrink starts immediately) */}
        {isPillMode ? (
          <motion.div
            key="chill-header-pill"
            layout="position"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="flex items-center gap-1"
          >
            {!useSpotifyEmbed && (
              <motion.button
                type="button"
                whileHover={{ scale: 1.12 }}
                whileTap={{ scale: 0.84, x: -3 }}
                transition={SPRING_ISLAND_BOUNCE}
                onClick={handlePrevTrack}
                aria-label="Lùi bài hoặc kênh trước"
                title="Lùi bài"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
              >
                <SkipBack className="h-3 w-3" aria-hidden="true" />
              </motion.button>
            )}

            {useSpotifyEmbed ? (
              <motion.button
                type="button"
                whileHover={{ scale: 1.08 }}
                whileTap={{ scale: 0.86 }}
                transition={SPRING_ISLAND_BOUNCE}
                onClick={() => setViewMode('mini')}
                aria-label="Mở thanh mini Spotify 1 dòng"
                title="Mở thanh mini Spotify 1 dòng"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--color-sage-med)] text-white hover:opacity-90"
              >
                <Disc3 className="h-3.5 w-3.5" aria-hidden="true" />
              </motion.button>
            ) : (
              <motion.button
                type="button"
                whileHover={{ scale: 1.08 }}
                whileTap={{ scale: 0.86 }}
                transition={SPRING_ISLAND_BOUNCE}
                onClick={() => (isPlaying ? stopAllPlayback(true) : void startCurrentChannel())}
                aria-label={isBusyLoading ? 'Đang tải nhạc' : isPlaying ? 'Tạm dừng nhạc' : 'Phát nhạc Góc chill'}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-white transition-colors ${
                  currentChannel.kind === 'spotify'
                    ? 'bg-[var(--color-sage-med)] hover:opacity-90'
                    : 'bg-[var(--color-rose-med)] hover:bg-[var(--color-rose-med-hover)]'
                }`}
              >
                <AnimatePresence mode="wait" initial={false}>
                  {isBusyLoading ? (
                    <motion.span
                      key="pill-loading"
                      initial={{ scale: 0.6, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.6, opacity: 0 }}
                      transition={SPRING_ISLAND_BOUNCE}
                      className="inline-flex"
                    >
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    </motion.span>
                  ) : isPlaying ? (
                    <motion.span
                      key="pill-pause"
                      initial={{ scale: 0.55, opacity: 0, rotate: -25 }}
                      animate={{ scale: 1, opacity: 1, rotate: 0 }}
                      exit={{ scale: 0.55, opacity: 0, rotate: 25 }}
                      transition={SPRING_ISLAND_BOUNCE}
                      className="inline-flex"
                    >
                      <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                    </motion.span>
                  ) : (
                    <motion.span
                      key="pill-play"
                      initial={{ scale: 0.55, opacity: 0, rotate: 25 }}
                      animate={{ scale: 1, opacity: 1, rotate: 0 }}
                      exit={{ scale: 0.55, opacity: 0, rotate: -25 }}
                      transition={SPRING_ISLAND_BOUNCE}
                      className="inline-flex"
                    >
                      <Play className="h-3.5 w-3.5 translate-x-0.5" aria-hidden="true" />
                    </motion.span>
                  )}
                </AnimatePresence>
              </motion.button>
            )}

            {!useSpotifyEmbed && (
              <motion.button
                type="button"
                whileHover={{ scale: 1.12 }}
                whileTap={{ scale: 0.84, x: 3 }}
                transition={SPRING_ISLAND_BOUNCE}
                onClick={handleNextTrack}
                aria-label="Chuyển bài hoặc kênh tiếp theo"
                title="Chuyển bài tiếp theo"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
              >
                <SkipForward className="h-3 w-3" aria-hidden="true" />
              </motion.button>
            )}

            <button
              type="button"
              onClick={() => {
                setManuallyStopped(false);
                setViewMode(useSpotifyEmbed ? 'mini' : 'expanded');
              }}
              className="flex items-center gap-1.5 px-1 text-left"
            >
              {isPlaying ? (
                <motion.span
                  key={`pill-wave-${trackChangeTick}`}
                  initial={trackChangeTick > 0 ? { scale: 0.72, y: 2 } : false}
                  animate={{ scale: 1, y: 0 }}
                  transition={SPRING_ISLAND_BOUNCE}
                  className="inline-flex items-center gap-1.5"
                  aria-hidden="true"
                >
                  <Disc3 className="animate-vinyl-spin h-3.5 w-3.5 shrink-0 text-[var(--color-rose-med)]" />
                  <span className="inline-flex h-3.5 items-end gap-[2px]">
                    <span className="eq-bar eq-bar-1" />
                    <span className="eq-bar eq-bar-2" />
                    <span className="eq-bar eq-bar-3" />
                    <span className="eq-bar eq-bar-4" />
                  </span>
                </motion.span>
              ) : (
                <motion.span
                  key={`pill-idle-${trackChangeTick}`}
                  initial={trackChangeTick > 0 ? { scale: 0.75, rotate: trackDir * 18 } : false}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={SPRING_ISLAND_BOUNCE}
                  className="inline-flex shrink-0"
                  aria-hidden="true"
                >
                  <Music2 className="h-3.5 w-3.5 text-[var(--color-rose-med)]" />
                </motion.span>
              )}
              <span className="relative block max-w-[115px] overflow-hidden whitespace-nowrap text-xs font-semibold text-[var(--color-ink)]">
                <AnimatePresence mode="popLayout" custom={trackDir} initial={false}>
                  <motion.span
                    key={`pill-title-${displayTitle}-${trackChangeTick}`}
                    custom={trackDir}
                    variants={TRACK_TITLE_VARIANTS}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={TRACK_TITLE_TRANSITION}
                    className="block"
                  >
                    <span className={isPlaying && displayTitle.length > 15 ? 'animate-marquee' : 'block truncate'}>
                      {displayTitle}
                    </span>
                  </motion.span>
                </AnimatePresence>
              </span>
            </button>

            <motion.button
              type="button"
              whileHover={{ scale: 1.12 }}
              whileTap={{ scale: 0.86 }}
              transition={SPRING_ISLAND_BOUNCE}
              onClick={() => {
                setManuallyStopped(false);
                setViewMode('mini');
              }}
              aria-label="Chuyển sang thanh mini 1 dòng"
              title="Thanh mini 1 dòng"
              className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
            >
              <Minimize2 className="h-3 w-3" aria-hidden="true" />
            </motion.button>

            <motion.button
              type="button"
              whileHover={{ scale: 1.12, y: -1 }}
              whileTap={{ scale: 0.86 }}
              transition={SPRING_ISLAND_BOUNCE}
              onClick={() => {
                setManuallyStopped(false);
                setViewMode('expanded');
              }}
              aria-label="Mở rộng Góc chill"
              title="Mở rộng Góc chill"
              className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
            >
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            </motion.button>
          </motion.div>
        ) : isMiniMode ? (
          <motion.div
            key="chill-header-mini"
            layout="position"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="mb-1.5 flex items-center justify-between gap-1.5 px-0.5"
          >
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              {!useSpotifyEmbed && (
                <>
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.12 }}
                    whileTap={{ scale: 0.84, x: -3 }}
                    transition={SPRING_ISLAND_BOUNCE}
                    onClick={handlePrevTrack}
                    aria-label="Bài hoặc kênh trước"
                    className="rounded-md p-1 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
                  >
                    <SkipBack className="h-3 w-3" aria-hidden="true" />
                  </motion.button>
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.08 }}
                    whileTap={{ scale: 0.86 }}
                    transition={SPRING_ISLAND_BOUNCE}
                    onClick={() => (isPlaying ? stopAllPlayback(true) : void startCurrentChannel())}
                    aria-label={isBusyLoading ? 'Đang tải nhạc' : isPlaying ? 'Dừng nhạc' : 'Phát nhạc'}
                    className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white transition-colors ${
                      currentChannel.kind === 'spotify'
                        ? 'bg-[var(--color-sage-med)] hover:opacity-90'
                        : 'bg-[var(--color-rose-med)] hover:bg-[var(--color-rose-med-hover)]'
                    }`}
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      {isBusyLoading ? (
                        <motion.span
                          key="mini-loading"
                          initial={{ scale: 0.6, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0.6, opacity: 0 }}
                          transition={SPRING_ISLAND_BOUNCE}
                          className="inline-flex"
                        >
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        </motion.span>
                      ) : isPlaying ? (
                        <motion.span
                          key="mini-pause"
                          initial={{ scale: 0.55, opacity: 0, rotate: -25 }}
                          animate={{ scale: 1, opacity: 1, rotate: 0 }}
                          exit={{ scale: 0.55, opacity: 0, rotate: 25 }}
                          transition={SPRING_ISLAND_BOUNCE}
                          className="inline-flex"
                        >
                          <Pause className="h-3 w-3" aria-hidden="true" />
                        </motion.span>
                      ) : (
                        <motion.span
                          key="mini-play"
                          initial={{ scale: 0.55, opacity: 0, rotate: 25 }}
                          animate={{ scale: 1, opacity: 1, rotate: 0 }}
                          exit={{ scale: 0.55, opacity: 0, rotate: -25 }}
                          transition={SPRING_ISLAND_BOUNCE}
                          className="inline-flex"
                        >
                          <Play className="h-3 w-3 translate-x-0.5" aria-hidden="true" />
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </motion.button>
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.12 }}
                    whileTap={{ scale: 0.84, x: 3 }}
                    transition={SPRING_ISLAND_BOUNCE}
                    onClick={handleNextTrack}
                    aria-label="Bài hoặc kênh tiếp theo"
                    className="rounded-md p-1 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
                  >
                    <SkipForward className="h-3 w-3" aria-hidden="true" />
                  </motion.button>
                </>
              )}
              {useSpotifyEmbed ? (
                <Disc3 className="h-3.5 w-3.5 shrink-0 text-[var(--color-sage-med)]" aria-hidden="true" />
              ) : isPlaying ? (
                <motion.span
                  key={`mini-wave-${trackChangeTick}`}
                  initial={trackChangeTick > 0 ? { scale: 0.72, y: 2 } : false}
                  animate={{ scale: 1, y: 0 }}
                  transition={SPRING_ISLAND_BOUNCE}
                  className="inline-flex h-3 shrink-0 items-end gap-[2px]"
                  aria-hidden="true"
                >
                  <span className="eq-bar eq-bar-1" />
                  <span className="eq-bar eq-bar-2" />
                  <span className="eq-bar eq-bar-3" />
                </motion.span>
              ) : null}
              <div className="relative min-w-0 flex-1 overflow-hidden">
                <AnimatePresence mode="popLayout" custom={trackDir} initial={false}>
                  <motion.span
                    key={`mini-title-${displayTitle}-${trackChangeTick}`}
                    custom={trackDir}
                    variants={TRACK_TITLE_VARIANTS}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={TRACK_TITLE_TRANSITION}
                    className="block truncate text-[11px] font-semibold text-[var(--color-ink)]"
                  >
                    {displayTitle}
                  </motion.span>
                </AnimatePresence>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <motion.button
                type="button"
                whileHover={{ scale: 1.12 }}
                whileTap={{ scale: 0.86 }}
                transition={SPRING_ISLAND_BOUNCE}
                onClick={() => setViewMode('pill')}
                aria-label="Thu thành viên thuốc nhỏ"
                title="Thu thành viên thuốc nhỏ (nhạc vẫn phát nền)"
                className="rounded-md p-1 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
              >
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </motion.button>
              <motion.button
                type="button"
                whileHover={{ scale: 1.12 }}
                whileTap={{ scale: 0.86 }}
                transition={SPRING_ISLAND_BOUNCE}
                onClick={() => setViewMode('expanded')}
                aria-label="Mở rộng Góc chill"
                title="Mở rộng chọn kênh & gắn link"
                className="rounded-md p-1 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              </motion.button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="chill-header-expanded"
            layout="position"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--color-border-warm)] pb-2.5"
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <motion.div
                key={`exp-icon-${trackChangeTick}-${isPlaying ? 'on' : 'off'}`}
                initial={trackChangeTick > 0 ? { scale: 0.78, rotate: trackDir * 14 } : false}
                animate={{ scale: 1, rotate: 0 }}
                transition={SPRING_ISLAND_BOUNCE}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--color-rose-tint)] text-[var(--color-rose-med)]"
              >
                {isPlaying ? (
                  <span className="inline-flex h-4 items-end gap-[2px]" aria-hidden="true">
                    <span className="eq-bar eq-bar-1" />
                    <span className="eq-bar eq-bar-2" />
                    <span className="eq-bar eq-bar-3" />
                    <span className="eq-bar eq-bar-4" />
                  </span>
                ) : (
                  <Music2 className="h-4 w-4" aria-hidden="true" />
                )}
              </motion.div>
              <div className="min-w-0 flex-1 overflow-hidden">
                <AnimatePresence mode="popLayout" custom={trackDir} initial={false}>
                  <motion.div
                    key={`exp-title-${displayTitle}-${trackChangeTick}`}
                    custom={trackDir}
                    variants={TRACK_TITLE_VARIANTS}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={TRACK_TITLE_TRANSITION}
                  >
                    <p className="font-display text-sm font-semibold text-[var(--color-ink)] truncate">
                      Góc chill · {displayTitle}
                    </p>
                    <p className="text-[11px] text-[var(--color-ink-muted)] truncate">
                      {currentChannel.kind === 'spotify' && activeSpotifyMedia
                        ? spotifyTracks.length > 1
                          ? `Spotify · Bài ${spotifyTrackIdx + 1}/${spotifyTracks.length}`
                          : 'Spotify · Đang kết nối'
                        : currentChannel.kind === 'youtube'
                          ? loadingYtChannelId === currentChannel.id
                            ? `Đang tải danh sách ${currentChannel.label}...`
                            : activeYouTubeMedia?.type === 'playlist'
                              ? `${currentChannel.label} · Playlist YouTube`
                              : activeYouTubeMedia?.isCustom
                                ? `${currentChannel.label} · Link YouTube riêng`
                                : currentYouTubeQueue.length > 0
                                  ? `${currentChannel.label} · Bài ${currentYouTubeTrackIdx + 1}/${currentYouTubeQueue.length}`
                                  : currentChannel.subtitle
                          : currentChannel.subtitle}
                    </p>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <motion.button
                type="button"
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.9 }}
                transition={SPRING_ISLAND_BOUNCE}
                onClick={() => setViewMode('mini')}
                aria-label="Thu gọn thành thanh mini 1 dòng"
                title="Thu gọn thành thanh mini 1 dòng"
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface-soft)] px-2 py-1 text-[11px] font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
              >
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Mini</span>
              </motion.button>
              <motion.button
                type="button"
                whileHover={{ scale: 1.08, y: 1 }}
                whileTap={{ scale: 0.88 }}
                transition={SPRING_ISLAND_BOUNCE}
                onClick={() => setViewMode('pill')}
                aria-label="Thu gọn thành viên thuốc nhỏ"
                title="Thu gọn thành viên thuốc nhỏ (nhạc vẫn phát nền)"
                className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface-soft)] px-2 py-1 text-[11px] font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
              >
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Thu</span>
              </motion.button>
            </div>
          </motion.div>
        )}

        {/* 2. Single persistent YouTube Frame — stays IN-VIEWPORT (opacity 0.01 when hidden) so Chrome never throttles audio! */}
        {showYouTubeFrame && (
          <div
            className={
              isPillMode || hideYouTubeVideoBox
                ? 'pointer-events-none absolute bottom-0 right-0 -z-10 h-[200px] w-[200px] overflow-hidden opacity-[0.01]'
                : isMiniMode
                  ? 'w-full shrink-0 overflow-hidden rounded-xl bg-black'
                  : 'mt-2.5 w-full shrink-0 overflow-hidden rounded-xl border border-[var(--color-border-warm)] bg-black'
            }
          >
            <div
              ref={ytContainerRef}
              className={
                isPillMode || hideYouTubeVideoBox
                  ? 'h-[200px] w-[200px] min-h-[200px] min-w-[200px] [&_iframe]:block [&_iframe]:h-full [&_iframe]:w-full'
                  : 'h-[200px] w-full min-h-[200px] min-w-[200px] [&_iframe]:block [&_iframe]:h-full [&_iframe]:w-full'
              }
            />
          </div>
        )}

        {currentChannel.kind === 'youtube' &&
          !isPillMode &&
          loadingYtChannelId === currentChannel.id &&
          !activeYouTubeMedia && (
            <div className="mt-2.5 flex items-center justify-center gap-2 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface-soft)] px-3 py-4 text-xs text-[var(--color-ink-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--color-rose-med)]" aria-hidden="true" />
              <span>Đang tải danh sách {currentChannel.label}...</span>
            </div>
          )}

        {/* 3. Single persistent Spotify Embed iframe — NEVER unmounted or reloaded on minimize! */}
        {useSpotifyEmbed && activeSpotifyMedia && (
          <div
            className={
              isPillMode
                ? 'pointer-events-none absolute -left-[9999px] bottom-0 h-[80px] w-[300px] opacity-0'
                : isMiniMode
                  ? 'mt-1 shrink-0'
                  : 'mt-3 shrink-0'
            }
          >
            <iframe
              key={activeSpotifyMedia.embedUrl}
              title="Trình phát Spotify"
              src={activeSpotifyMedia.embedUrl}
              width="100%"
              height={isMiniMode || isPillMode ? 80 : 152}
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              className="rounded-xl border border-[var(--color-border-warm)]"
            />
          </div>
        )}

        {/* 4. Expanded-only Body — unmounts immediately on close so outer shell shrinks smoothly from frame 1 */}
        {viewMode === 'expanded' && (
          <motion.div
            key="chill-expanded-body"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, delay: 0.04, ease: [0.22, 1, 0.36, 1] }}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5"
          >

              {/* Channel pills */}
              <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Chọn kênh nhạc">
                {CHILL_CHANNELS.map((ch) => {
                  const active = ch.id === state.channelId;
                  return (
                    <motion.button
                      key={ch.id}
                      type="button"
                      whileTap={{ scale: 0.94 }}
                      transition={SPRING_SNAPPY}
                      onClick={() => handleSelectChannel(ch.id)}
                      className={`relative inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'text-white'
                          : 'bg-[var(--color-surface-soft)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="chill-active-channel-bg"
                          transition={SPRING_ISLAND}
                          className="absolute inset-0 rounded-full bg-[var(--color-rose-med)] shadow-xs"
                          aria-hidden="true"
                        />
                      )}
                      <span className="relative z-10 inline-flex items-center gap-1">
                        {ch.kind === 'audio' && <Music2 className="h-3 w-3" aria-hidden="true" />}
                        {ch.kind === 'rain' && <CloudRain className="h-3 w-3" aria-hidden="true" />}
                        {ch.kind === 'spotify' && <Disc3 className="h-3 w-3" aria-hidden="true" />}
                        {ch.kind === 'youtube' && <Youtube className="h-3 w-3" aria-hidden="true" />}
                        <span>{ch.label}</span>
                      </span>
                    </motion.button>
                  );
                })}
              </div>

              {/* Controls: Play/Pause, Prev/Next, Mute + Volume % */}
              {!useSpotifyEmbed && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--color-surface-soft)] px-2.5 py-2">
                  <div className="flex items-center gap-1">
                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.12 }}
                      whileTap={{ scale: 0.84, x: -3 }}
                      transition={SPRING_ISLAND_BOUNCE}
                      onClick={handlePrevTrack}
                      aria-label="Lùi bài trước"
                      title="Lùi bài trước"
                      className="rounded-lg p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-ink)]"
                    >
                      <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
                    </motion.button>
                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.04 }}
                      whileTap={{ scale: 0.92 }}
                      transition={SPRING_ISLAND_BOUNCE}
                      onClick={() =>
                        isPlaying ? stopAllPlayback(true) : void startCurrentChannel()
                      }
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap ${
                        currentChannel.kind === 'spotify'
                          ? 'bg-[var(--color-sage-med)] hover:opacity-90'
                          : 'bg-[var(--color-rose-med)] hover:bg-[var(--color-rose-med-hover)]'
                      }`}
                    >
                      {isBusyLoading ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>Đang tải</span>
                        </>
                      ) : isPlaying ? (
                        <>
                          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Dừng</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{autoplayBlocked ? 'Chạm để phát' : 'Phát'}</span>
                        </>
                      )}
                    </motion.button>
                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.12 }}
                      whileTap={{ scale: 0.84, x: 3 }}
                      transition={SPRING_ISLAND_BOUNCE}
                      onClick={handleNextTrack}
                      aria-label="Chuyển bài tiếp theo"
                      title="Chuyển bài tiếp theo"
                      className="rounded-lg p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-ink)]"
                    >
                      <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                    </motion.button>
                    {currentChannel.kind === 'spotify' && spotifyTracks.length > 1 ? (
                      <span className="ml-0.5 rounded-md bg-[var(--color-sage-tint)] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--color-sage-med)]">
                        {spotifyTrackIdx + 1}/{spotifyTracks.length}
                      </span>
                    ) : currentChannel.kind === 'youtube' &&
                      activeYouTubeMedia?.type === 'video' &&
                      currentYouTubeQueue.length > 1 ? (
                      <span className="ml-0.5 rounded-md bg-[var(--color-surface)] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--color-ink-muted)]">
                        {currentYouTubeTrackIdx + 1}/{currentYouTubeQueue.length}
                      </span>
                    ) : null}
                  </div>

                  {!((showYouTubeFrame || currentChannel.kind === 'audio') && isIOS) && (
                    <div className="flex items-center gap-1 text-xs text-[var(--color-ink-muted)]">
                      <button
                        type="button"
                        onClick={handleToggleMute}
                        aria-label={state.volume === 0 ? 'Bật tiếng Góc chill' : 'Tắt tiếng Góc chill'}
                        aria-pressed={state.volume === 0}
                        title={state.volume === 0 ? 'Bật lại âm lượng' : 'Tắt tiếng nhanh'}
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--color-ink-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-ink)]"
                      >
                        {state.volume === 0 ? (
                          <VolumeX className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
                        ) : state.volume < 50 ? (
                          <Volume1 className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={state.volume}
                        onChange={(e) =>
                          setState((prev) => ({
                            ...prev,
                            volume: Number(e.target.value),
                          }))
                        }
                        aria-label="Âm lượng Góc chill"
                        className={`w-16 sm:w-20 ${
                          currentChannel.kind === 'spotify'
                            ? 'accent-[var(--color-sage-med)]'
                            : 'accent-[var(--color-rose-med)]'
                        }`}
                      />
                      <span className="w-7 text-right text-[10px] font-semibold tabular-nums text-[var(--color-ink-muted)]">
                        {state.volume}%
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Auto-synced Source Panel — matches the selected channel above with zero split-tab confusion */}
              {currentChannel.kind === 'youtube' ? (
                <div className="mt-3 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface-soft)]/60 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--color-rose-med)]">
                      <Youtube className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>YouTube · {currentChannel.label}</span>
                    </span>
                    {channelCustomYouTubeUrl && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleClearChannelCustomYouTube}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:underline"
                        >
                          <RefreshCw className="h-3 w-3" aria-hidden="true" />
                          <span>List kênh</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleResetCustomYouTube}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-rose-med)] hover:underline"
                        >
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                          <span>Xương Rồng</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="mt-2.5 space-y-2.5">
                    {currentChannel.kind === 'youtube' &&
                      !channelCustomYouTubeUrl &&
                      (currentYouTubeQueue.length > 0 || loadingYtChannelId === currentChannel.id) && (
                        <div className="space-y-1.5 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-2">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--color-ink-muted)]">
                              Danh sách {currentChannel.label} ({currentYouTubeQueue.length} bài)
                            </p>
                            {currentChannel.defaultSearchQuery && (
                              <button
                                type="button"
                                disabled={loadingYtChannelId === currentChannel.id}
                                onClick={() =>
                                  void fetchYouTubeChannelQueue(currentChannel, {
                                    autoPlay: isPlaying,
                                    forceRefresh: true,
                                  })
                                }
                                className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--color-rose-med)] hover:underline disabled:opacity-50"
                              >
                                <RefreshCw
                                  className={`h-2.5 w-2.5 ${
                                    loadingYtChannelId === currentChannel.id ? 'animate-spin' : ''
                                  }`}
                                  aria-hidden="true"
                                />
                                <span>Làm mới</span>
                              </button>
                            )}
                          </div>
                          {currentYouTubeQueue.length > 0 && (
                            <div className="max-h-32 space-y-0.5 overflow-y-auto">
                              {currentYouTubeQueue.map((track, tIdx) => {
                                const isCurrent =
                                  activeYouTubeMedia?.type === 'video' &&
                                  activeYouTubeMedia.id === track.videoId;
                                return (
                                  <button
                                    key={`${track.videoId}-${tIdx}`}
                                    type="button"
                                    onClick={() =>
                                      playYouTubeChannelTrackAt(
                                        currentChannel.id,
                                        tIdx,
                                        undefined,
                                        currentYouTubeQueue
                                      )
                                    }
                                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[11px] transition-colors ${
                                      isCurrent
                                        ? 'bg-[var(--color-rose-tint)] font-semibold text-[var(--color-rose-med)]'
                                        : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]'
                                    }`}
                                  >
                                    <span className="truncate">
                                      {tIdx + 1}. {track.title}
                                      {track.channel ? ` · ${track.channel}` : ''}
                                    </span>
                                    {isCurrent && (
                                      <span className="shrink-0 text-[10px]">
                                        {isPlaying ? 'Đang phát' : 'Đã chọn'}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                    <form onSubmit={(e) => void handleSearchYouTube(e)} className="space-y-1">
                      <div className="flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-1 focus-within:border-[var(--color-rose-med)]">
                        <Search className="ml-1.5 h-3.5 w-3.5 shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
                        <input
                          type="text"
                          value={ytSearchQuery}
                          onChange={(e) => setYtSearchQuery(e.target.value)}
                          placeholder="Tìm bài hát YouTube (VD: lofi học bài)..."
                          aria-label="Tìm bài hát YouTube"
                          className="min-w-0 flex-1 bg-transparent py-1 text-xs text-[var(--color-ink)] focus:outline-none"
                        />
                        {ytSearchQuery && (
                          <button
                            type="button"
                            onClick={() => {
                              setYtSearchQuery('');
                              setYtSearchResults([]);
                            }}
                            aria-label="Xóa từ khóa tìm kiếm YouTube"
                            className="p-1 text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="submit"
                          disabled={isSearchingYt || !ytSearchQuery.trim()}
                          className="inline-flex items-center gap-1 rounded-md bg-[var(--color-rose-med)] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[var(--color-rose-med-hover)] disabled:opacity-50 whitespace-nowrap"
                        >
                          {isSearchingYt ? (
                            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                          ) : (
                            <span>Tìm</span>
                          )}
                        </button>
                      </div>
                    </form>

                    {ytSearchResults.length > 0 && (
                      <div className="space-y-1 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-2">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--color-ink-muted)]">
                          Kết quả YouTube ({ytSearchResults.length})
                        </p>
                        <div className="max-h-32 space-y-0.5 overflow-y-auto">
                          {ytSearchResults.map((item) => (
                            <button
                              key={item.videoId}
                              type="button"
                              onClick={() => handlePlayYouTubeItem(item, ytSearchResults)}
                              className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[11px] text-[var(--color-ink)] transition-colors hover:bg-[var(--color-rose-tint)] hover:text-[var(--color-rose-med)]"
                            >
                              <span className="truncate">
                                {item.title}
                                {item.channel ? ` · ${item.channel}` : ''}
                              </span>
                              <Play className="h-3 w-3 shrink-0" aria-hidden="true" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <form onSubmit={handleApplyYouTubeLink} className="space-y-1.5">
                      <div className="flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-1 focus-within:border-[var(--color-rose-med)]">
                        <Link2 className="ml-1.5 h-3.5 w-3.5 shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
                        <input
                          type="text"
                          value={ytDraft}
                          onChange={(e) => setYtDraft(e.target.value)}
                          placeholder="Hoặc dán link YouTube (video / playlist)..."
                          aria-label="Link YouTube"
                          className="min-w-0 flex-1 bg-transparent py-1 text-xs text-[var(--color-ink)] focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="rounded-md bg-[var(--color-surface-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-ink)] hover:bg-[var(--color-rose-med)] hover:text-white whitespace-nowrap"
                        >
                          Phát
                        </button>
                      </div>
                      {ytInputError ? (
                        <p className="text-[11px] text-[var(--color-rose-med)]">{ytInputError}</p>
                      ) : (
                        <p className="flex items-center gap-1 text-[10px] text-[var(--color-ink-muted)]">
                          <Sparkles className="h-3 w-3 text-[var(--color-rose-med)]" aria-hidden="true" />
                          <span>Tìm thẳng tên bài hoặc dán link playlist, phát trọn bài.</span>
                        </p>
                      )}
                    </form>

                    {state.youtubeHistory.length > 0 && (() => {
                      const normYt = normalizeSearch(ytSearchQuery);
                      const filteredYtHistory = normYt
                        ? state.youtubeHistory.filter((h) =>
                            normalizeSearch(`${h.title} ${h.channel ?? ''}`).includes(normYt)
                          )
                        : state.youtubeHistory;
                      if (filteredYtHistory.length === 0) return null;
                      return (
                        <div className="space-y-1 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-2">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--color-ink-muted)]">
                            Đã nghe gần đây ({filteredYtHistory.length})
                          </p>
                          <div className="max-h-24 space-y-0.5 overflow-y-auto">
                            {filteredYtHistory.map((item) => (
                              <div
                                key={item.videoId}
                                className="flex items-center gap-1 rounded-lg hover:bg-[var(--color-surface-soft)]"
                              >
                                <button
                                  type="button"
                                  onClick={() => handlePlayYouTubeItem(item)}
                                  className="flex min-w-0 flex-1 items-center justify-between gap-2 px-2 py-1 text-left text-[11px] text-[var(--color-ink-muted)] transition-colors hover:text-[var(--color-ink)]"
                                >
                                  <span className="truncate">{item.title}</span>
                                  <Play className="h-3 w-3 shrink-0" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveYouTubeHistoryItem(item.videoId)}
                                  aria-label={`Gỡ ${item.title} khỏi lịch sử`}
                                  title="Gỡ khỏi lịch sử"
                                  className="mr-1 rounded p-1 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-rose-med)]"
                                >
                                  <X className="h-2.5 w-2.5" aria-hidden="true" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              ) : currentChannel.kind === 'spotify' ? (
                <div className="mt-3 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface-soft)]/60 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--color-sage-med)]">
                      <Disc3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Spotify · Thuần âm thanh</span>
                    </span>
                  </div>
                  <div className="mt-2.5 space-y-2.5">
                    <form onSubmit={(e) => void handleApplySpotifyLink(e)} className="space-y-1.5">
                      <div className="flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-1 focus-within:border-[var(--color-sage-med)]">
                        <Disc3 className="ml-1.5 h-3.5 w-3.5 shrink-0 text-[var(--color-sage-med)]" aria-hidden="true" />
                        <input
                          type="text"
                          value={spotifyDraft}
                          onChange={(e) => setSpotifyDraft(e.target.value)}
                          placeholder="https://open.spotify.com/track/... hoặc playlist/..."
                          aria-label="Link Spotify"
                          className="min-w-0 flex-1 bg-transparent py-1 text-xs text-[var(--color-ink)] focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={isResolvingSpotify}
                          className="inline-flex items-center gap-1 rounded-md bg-[var(--color-sage-med)] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                        >
                          {isResolvingSpotify && (
                            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                          )}
                          <span>{isResolvingSpotify ? 'Đang tải...' : 'Kết nối'}</span>
                        </button>
                      </div>
                      {spotifyInputError && (
                        <p className="text-[11px] text-[var(--color-rose-med)]">
                          {spotifyInputError}
                        </p>
                      )}
                    </form>

                    {activeSpotifyMedia ? (
                      <>
                        {state.spotifyResolved &&
                        (state.spotifyResolved.youtubeVideoId || spotifyTracks.length > 0) ? (
                          <div className="flex items-center gap-2.5 overflow-hidden rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-2.5">
                            {state.spotifyResolved.thumbnailUrl && (
                              <motion.img
                                key={`sp-thumb-${trackChangeTick}`}
                                initial={trackChangeTick > 0 ? { scale: 0.88, opacity: 0.7 } : false}
                                animate={{ scale: 1, opacity: 1 }}
                                transition={SPRING_ISLAND_BOUNCE}
                                src={state.spotifyResolved.thumbnailUrl}
                                alt={state.spotifyResolved.title}
                                className="h-11 w-11 shrink-0 rounded-lg object-cover"
                              />
                            )}
                            <div className="relative min-w-0 flex-1 overflow-hidden">
                              <AnimatePresence mode="popLayout" custom={trackDir} initial={false}>
                                <motion.div
                                  key={`sp-card-${activeSpotifyTrack?.title || state.spotifyResolved.title}-${trackChangeTick}`}
                                  custom={trackDir}
                                  variants={TRACK_TITLE_VARIANTS}
                                  initial="enter"
                                  animate="center"
                                  exit="exit"
                                  transition={TRACK_TITLE_TRANSITION}
                                >
                                  <p className="truncate text-xs font-semibold text-[var(--color-ink)]">
                                    {activeSpotifyTrack?.title || state.spotifyResolved.title}
                                  </p>
                                  <p className="truncate text-[10px] font-medium text-[var(--color-sage-med)]">
                                    {spotifyTracks.length > 1
                                      ? `${state.spotifyResolved.title} · Bài ${spotifyTrackIdx + 1}/${spotifyTracks.length}`
                                      : activeSpotifyTrack?.artist || 'Đã kết nối · Thuần âm thanh'}
                                  </p>
                                </motion.div>
                              </AnimatePresence>
                            </div>
                          </div>
                        ) : (
                          <p className="text-[11px] text-[var(--color-sage-med)]">
                            Đã kết nối Spotify — thu gọn thành thanh mini 1 dòng hoặc viên thuốc vẫn nghe nhạc bình thường.
                          </p>
                        )}

                        {spotifyTracks.length > 1 && (() => {
                          const normSp = normalizeSearch(spotifySearchQuery);
                          const indexedTracks = spotifyTracks
                            .map((track, tIdx) => ({ track, tIdx }))
                            .filter(({ track }) =>
                              !normSp
                                ? true
                                : normalizeSearch(`${track.title} ${track.artist}`).includes(normSp)
                            );
                          return (
                            <div className="space-y-1.5 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-2">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--color-ink-muted)]">
                                  Danh sách phát ({indexedTracks.length}/{spotifyTracks.length} bài)
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-2 py-1 focus-within:border-[var(--color-sage-med)]">
                                <Search className="h-3 w-3 shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
                                <input
                                  type="text"
                                  value={spotifySearchQuery}
                                  onChange={(e) => setSpotifySearchQuery(e.target.value)}
                                  placeholder="Tìm bài trong playlist (gõ không dấu cũng được)..."
                                  aria-label="Tìm bài trong danh sách phát Spotify"
                                  className="min-w-0 flex-1 bg-transparent text-[11px] text-[var(--color-ink)] focus:outline-none"
                                />
                                {spotifySearchQuery && (
                                  <button
                                    type="button"
                                    onClick={() => setSpotifySearchQuery('')}
                                    aria-label="Xóa từ khóa tìm kiếm Spotify"
                                    className="text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                                  >
                                    <X className="h-3 w-3" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                              <div className="max-h-36 space-y-0.5 overflow-y-auto">
                                {indexedTracks.length === 0 ? (
                                  <p className="px-2 py-2 text-center text-[11px] text-[var(--color-ink-muted)]">
                                    Không tìm thấy bài nào khớp “{spotifySearchQuery}”.
                                  </p>
                                ) : (
                                  indexedTracks.map(({ track, tIdx }) => {
                                    const isCurrent = tIdx === spotifyTrackIdx;
                                    return (
                                      <button
                                        key={`${track.title}-${tIdx}`}
                                        type="button"
                                        onClick={() => void playSpotifyTrackAt(tIdx)}
                                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[11px] transition-colors ${
                                          isCurrent
                                            ? 'bg-[var(--color-sage-tint)] font-semibold text-[var(--color-sage-med)]'
                                            : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]'
                                        }`}
                                      >
                                        <span className="truncate">
                                          {tIdx + 1}. {track.title}
                                          {track.artist ? ` · ${track.artist}` : ''}
                                        </span>
                                        {isCurrent && <span className="shrink-0 text-[10px]">Đang phát</span>}
                                      </button>
                                    );
                                  })
                                )}
                              </div>
                            </div>
                          );
                        })()}

                        {state.spotifyQueue.length > 0 && (
                          <div className="space-y-1 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-2">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--color-ink-muted)]">
                              Danh sách Spotify đã lưu ({state.spotifyQueue.length})
                            </p>
                            <div className="max-h-24 space-y-1 overflow-y-auto">
                              {state.spotifyQueue.map((item) => {
                                const isCurrent = item.shareUrl === state.customSpotifyUrl;
                                return (
                                  <div
                                    key={item.shareUrl}
                                    className={`flex items-center gap-1 rounded-lg transition-colors ${
                                      isCurrent
                                        ? 'bg-[var(--color-sage-tint)]'
                                        : 'hover:bg-[var(--color-surface-soft)]'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => selectSpotifyQueueItem(item)}
                                      className={`flex min-w-0 flex-1 items-center justify-between gap-2 px-2 py-1 text-left text-[11px] ${
                                        isCurrent
                                          ? 'font-semibold text-[var(--color-sage-med)]'
                                          : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                                      }`}
                                    >
                                      <span className="truncate">{item.title}</span>
                                      {isCurrent && <span className="shrink-0 text-[10px]">Đang chọn</span>}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveSpotifyQueueItem(item.shareUrl)}
                                      aria-label={`Gỡ ${item.title} khỏi danh sách đã lưu`}
                                      title="Gỡ khỏi danh sách đã lưu"
                                      className="mr-1 rounded p-1 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-rose-med)]"
                                    >
                                      <X className="h-2.5 w-2.5" aria-hidden="true" />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setViewMode('mini')}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-ink)] hover:bg-[var(--color-canvas)]"
                            >
                              <Minimize2 className="h-3 w-3 text-[var(--color-sage-med)]" aria-hidden="true" />
                              <span>Thu mini 1 dòng</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setViewMode('pill')}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-ink)] hover:bg-[var(--color-canvas)]"
                            >
                              <ChevronDown className="h-3 w-3 text-[var(--color-rose-med)]" aria-hidden="true" />
                              <span>Thu viên thuốc</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleShareSpotify()}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-ink)] hover:bg-[var(--color-canvas)]"
                            >
                              <Share2 className="h-3 w-3 text-[var(--color-rose-med)]" aria-hidden="true" />
                              <span>Chia sẻ</span>
                            </button>
                            <a
                              href={activeSpotifyMedia.shareUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-[var(--color-sage-tint)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-sage-med)] hover:opacity-90"
                            >
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              <span>Mở Spotify</span>
                            </a>
                          </div>
                          {shareNotice && (
                            <span className="text-[11px] font-medium text-[var(--color-sage-med)]">
                              {shareNotice}
                            </span>
                          )}
                        </div>
                      </>
                    ) : (
                      <p className="text-[11px] leading-relaxed text-[var(--color-ink-muted)]">
                        Dán link bài hát hoặc playlist Spotify để nghe trọn bài ngay tại đây và chia sẻ cho bạn học cùng.
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface-soft)]/60 px-3 py-2.5">
                  <span className="text-[11px] text-[var(--color-ink-muted)]">
                    Đổi nguồn nhạc riêng:
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSelectChannel('hoc-dem')}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-rose-med)] hover:bg-[var(--color-rose-tint)]"
                    >
                      <Youtube className="h-3 w-3" aria-hidden="true" />
                      <span>YouTube</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectChannel('spotify')}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-sage-med)] hover:bg-[var(--color-sage-tint)]"
                    >
                      <Disc3 className="h-3 w-3" aria-hidden="true" />
                      <span>Spotify</span>
                    </button>
                  </div>
                </div>
              )}

              {mediaError && (
                <div className="mt-2.5 rounded-xl bg-[var(--color-amber-tint)] p-2.5 text-[11px] leading-relaxed text-[var(--color-amber-med)]">
                  <p>{mediaError}</p>
                  {currentChannel.kind !== 'rain' && (
                    <button
                      type="button"
                      onClick={() => handleSelectChannel('mua')}
                      className="mt-1 font-semibold underline"
                    >
                      Chuyển sang kênh Mưa (nghe Offline)
                    </button>
                  )}
                </div>
              )}

              <div className="mt-3 space-y-1.5 border-t border-[var(--color-border-warm)] pt-2.5 text-xs text-[var(--color-ink-muted)]">
                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span>Tự phát khi chạm vào trang</span>
                  <input
                    type="checkbox"
                    checked={state.autoPlayOnOpen}
                    onChange={(e) =>
                      setState((prev) => ({ ...prev, autoPlayOnOpen: e.target.checked }))
                    }
                    className="accent-[var(--color-rose-med)]"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span>Đồng bộ với đồng hồ ca trực</span>
                  <input
                    type="checkbox"
                    checked={state.syncWithShift}
                    onChange={(e) =>
                      setState((prev) => ({ ...prev, syncWithShift: e.target.checked }))
                    }
                    className="accent-[var(--color-rose-med)]"
                  />
                </label>
              </div>
          </motion.div>
        )}
      </motion.div>
    </aside>
  );
};
