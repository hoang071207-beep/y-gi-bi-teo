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
  RotateCcw,
  Search,
  Share2,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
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

interface YouTubeHistoryItem {
  videoId: string;
  title: string;
  channel?: string;
}

interface PersistedChillState {
  channelId: string;
  volume: number;
  isCollapsed: boolean;
  viewMode: ChillViewMode;
  syncWithShift: boolean;
  autoPlayOnOpen: boolean;
  customYouTubeUrl: string;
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
  customSpotifyUrl: '',
  spotifyResolved: null,
  spotifyQueue: [],
  youtubeHistory: [],
};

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
      customYouTubeUrl:
        typeof parsed.customYouTubeUrl === 'string' ? parsed.customYouTubeUrl : '',
      customSpotifyUrl:
        typeof parsed.customSpotifyUrl === 'string' ? parsed.customSpotifyUrl : '',
      spotifyResolved: parsed.spotifyResolved ?? null,
      spotifyQueue: Array.isArray(parsed.spotifyQueue)
        ? parsed.spotifyQueue.filter((item) => item && typeof item.shareUrl === 'string').slice(0, 20)
        : [],
      youtubeHistory: Array.isArray(parsed.youtubeHistory)
        ? parsed.youtubeHistory
            .filter((item) => item && typeof item.videoId === 'string')
            .slice(0, 15)
        : [],
    };
  } catch {
    return DEFAULT_CHILL_STATE;
  }
}

interface YTPlayerInstance {
  playVideo(): void;
  pauseVideo(): void;
  unMute?: () => void;
  previousVideo?: () => void;
  nextVideo?: () => void;
  setVolume(vol: number): void;
  loadVideoById(id: string): void;
  loadPlaylist(opts: { list: string; listType: 'playlist' }): void;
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
  const [linkTab, setLinkTab] = useState<'youtube' | 'spotify'>(() =>
    state.channelId === 'spotify' ? 'spotify' : 'youtube'
  );

  const [ytDraft, setYtDraft] = useState(state.customYouTubeUrl);
  const [spotifyDraft, setSpotifyDraft] = useState(state.customSpotifyUrl);
  const [ytInputError, setYtInputError] = useState<string | null>(null);
  const [spotifyInputError, setSpotifyInputError] = useState<string | null>(null);
  const [spotifySearchQuery, setSpotifySearchQuery] = useState('');
  const [ytSearchQuery, setYtSearchQuery] = useState('');
  const [ytSearchResults, setYtSearchResults] = useState<YouTubeHistoryItem[]>([]);
  const [isSearchingYt, setIsSearchingYt] = useState(false);
  const [trackDir, setTrackDir] = useState<1 | -1>(1);
  const [trackChangeTick, setTrackChangeTick] = useState(0);

  const triggerTrackSlide = useCallback((dir: 1 | -1) => {
    setTrackDir(dir);
    setTrackChangeTick((t) => t + 1);
  }, []);

  const isIOS = useMemo(() => isIOSDevice(), []);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rainRef = useRef<RainAudioEngine | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const ytPlayerIdRef = useRef<string | null>(null);
  const pendingPlayRef = useRef<{ type: 'video' | 'playlist'; id: string } | null>(null);
  const fallbackVideoIdsRef = useRef<string[]>([]);
  const onVideoEndedRef = useRef<() => void>(() => {});
  const playTrackRequestIdRef = useRef(0);
  const prevShiftRunningRef = useRef(shiftRunning);
  const userInteractedRef = useRef(false);
  const userManuallyPausedRef = useRef(false);

  const currentChannel: ChillChannelConfig = useMemo(
    () => CHILL_CHANNELS.find((c) => c.id === state.channelId) ?? CHILL_CHANNELS[0],
    [state.channelId]
  );

  const activeSpotifyMedia = useMemo(() => {
    const raw = state.customSpotifyUrl.trim() || currentChannel.spotifyUrl?.trim() || '';
    if (!raw) return null;
    const parsed = parseSpotifyUrl(raw);
    return parsed.ok ? parsed : null;
  }, [currentChannel.spotifyUrl, state.customSpotifyUrl]);

  const spotifyTracks = state.spotifyResolved?.tracks ?? [];
  const spotifyTrackIdx = Math.max(
    0,
    Math.min(state.spotifyResolved?.currentTrackIndex ?? 0, Math.max(0, spotifyTracks.length - 1))
  );
  const activeSpotifyTrack = spotifyTracks[spotifyTrackIdx] ?? null;

  const activeYouTubeMedia = useMemo(() => {
    if (currentChannel.kind === 'spotify') {
      const videoId = activeSpotifyTrack?.youtubeVideoId || state.spotifyResolved?.youtubeVideoId;
      if (videoId) {
        return {
          type: 'video' as const,
          id: videoId,
          isCustom: true,
        };
      }
      return null;
    }
    if (currentChannel.kind !== 'youtube') return null;
    if (state.customYouTubeUrl.trim()) {
      const parsed = parseYouTubeUrl(state.customYouTubeUrl);
      if (parsed.ok) return { type: parsed.type, id: parsed.id, isCustom: true };
    }
    if (currentChannel.youtubeId?.trim()) {
      return {
        type: currentChannel.youtubeType ?? 'video',
        id: currentChannel.youtubeId.trim(),
        isCustom: false,
      };
    }
    return null;
  }, [activeSpotifyTrack?.youtubeVideoId, currentChannel, state.customYouTubeUrl, state.spotifyResolved]);

  const useSpotifyEmbed =
    currentChannel.kind === 'spotify' &&
    Boolean(activeSpotifyMedia) &&
    !activeYouTubeMedia &&
    spotifyTracks.length === 0;

  const showYouTubeFrame =
    currentChannel.kind === 'youtube' ||
    (currentChannel.kind === 'spotify' && Boolean(activeYouTubeMedia));

  // Spotify plays audio-only without showing any MV video box!
  const hideYouTubeVideoBox = currentChannel.kind === 'spotify';

  const viewMode: ChillViewMode = state.viewMode;
  const isPillMode = viewMode === 'pill';
  const isMiniMode = viewMode === 'mini';
  const isCompactVideoBox = isMiniMode && showYouTubeFrame && !hideYouTubeVideoBox && !manuallyStopped;

  // Clean up YouTube IFrame player instance on unmount
  useEffect(() => {
    return () => {
      try {
        ytPlayerRef.current?.destroy();
      } catch {
        // Ignore cleanup error
      }
      ytPlayerRef.current = null;
    };
  }, []);

  // Preload YouTube IFrame API eagerly when online
  useEffect(() => {
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void loadYouTubeIframeApi().catch(() => {});
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(CHILL_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore Safari private mode quota error
    }
  }, [state]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      rainRef.current?.dispose();
      try {
        ytPlayerRef.current?.destroy();
      } catch {
        // Ignore
      }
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
      setMediaError(null);
      setAutoplayBlocked(false);
      if (!isIOS) {
        el.volume = Math.max(0, Math.min(1, state.volume / 100));
      }
      if (el.getAttribute('src') !== url) {
        el.setAttribute('src', url);
        el.load();
      }
      try {
        await el.play();
        setIsPlaying(true);
        setAutoplayBlocked(false);
      } catch {
        setIsPlaying(false);
        setAutoplayBlocked(true);
      }
    },
    [isIOS, state.volume]
  );

  const pauseYouTube = useCallback(() => {
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        ytPlayerRef.current.pauseVideo();
      } catch {
        // Ignore
      }
    }
  }, []);

  const mountAndPlayYouTube = useCallback(
    async (media: { type: 'video' | 'playlist'; id: string }, autoStart = true) => {
      setMediaError(null);
      setAutoplayBlocked(false);

      try {
        await loadYouTubeIframeApi();
      } catch (err) {
        setIsPlaying(false);
        setMediaError(
          err instanceof Error
            ? err.message
            : 'Không thể kết nối YouTube. Bạn có thể chuyển sang kênh Mưa để nghe offline.'
        );
        return;
      }

      const w = window as YTWindow;
      if (!w.YT?.Player || !ytContainerRef.current) {
        if (autoStart) pendingPlayRef.current = media;
        return;
      }

      if (ytPlayerRef.current && ytReadyRef.current && ytContainerRef.current.querySelector('iframe')) {
        try {
          if (ytPlayerIdRef.current !== `${media.type}:${media.id}`) {
            if (media.type === 'playlist') {
              ytPlayerRef.current.loadPlaylist({ list: media.id, listType: 'playlist' });
            } else {
              ytPlayerRef.current.loadVideoById(media.id);
            }
            ytPlayerIdRef.current = `${media.type}:${media.id}`;
          }
          ytPlayerRef.current.unMute?.();
          if (!isIOS) ytPlayerRef.current.setVolume(state.volume);
          if (autoStart) {
            ytPlayerRef.current.playVideo();
            setIsPlaying(true);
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
      ytPlayerIdRef.current = `${media.type}:${media.id}`;

      // Create a fresh child mount slot so YT.Player never detaches ytContainerRef.current!
      ytContainerRef.current.innerHTML = '';
      const mountSlot = document.createElement('div');
      ytContainerRef.current.appendChild(mountSlot);

      // Single videos never use native loop (it would stop ENDED events and trap Spotify playlists
      // on track 1); repeat / auto-advance is handled in onVideoEndedRef using fresh render values.
      const playerVars: Record<string, string | number> = {
        autoplay: autoStart ? 1 : 0,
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
        width: 200,
        height: 200,
        videoId: media.type === 'video' ? media.id : undefined,
        playerVars,
        events: {
          onReady: () => {
            ytReadyRef.current = true;
            try {
              ytPlayerRef.current?.unMute?.();
              if (!isIOS) ytPlayerRef.current?.setVolume(state.volume);
            } catch {
              // Ignore
            }
            if (autoStart || pendingPlayRef.current) {
              pendingPlayRef.current = null;
              try {
                ytPlayerRef.current?.playVideo();
                setIsPlaying(true);
              } catch {
                setAutoplayBlocked(true);
                setIsPlaying(false);
              }
            }
          },
          onStateChange: (e) => {
            const ps = w.YT?.PlayerState;
            if (!ps) return;
            if (e.data === ps.PLAYING) {
              setIsPlaying(true);
              setAutoplayBlocked(false);
            } else if (e.data === ps.PAUSED) {
              setIsPlaying(false);
            } else if (e.data === ps.ENDED) {
              setIsPlaying(false);
              onVideoEndedRef.current();
            }
          },
          onError: () => {
            // Auto-try next candidate YouTube video if current one blocks embedding (Error 101/150)
            const nextCandidate = fallbackVideoIdsRef.current.shift();
            if (nextCandidate && ytPlayerRef.current && ytReadyRef.current) {
              try {
                ytPlayerIdRef.current = `video:${nextCandidate}`;
                ytPlayerRef.current.loadVideoById(nextCandidate);
                ytPlayerRef.current.unMute?.();
                ytPlayerRef.current.playVideo();
                return;
              } catch {
                // Fall through
              }
            }
            setIsPlaying(false);
            setMediaError(
              'Bản nhạc này bị chặn phát nhúng. Bạn thử bấm chuyển bài tiếp theo hoặc dán link khác nhé.'
            );
          },
        },
      });
    },
    [isIOS, state.volume]
  );

  // Pre-mount YouTube player whenever showYouTubeFrame is active (single persistent container!)
  useEffect(() => {
    if (!showYouTubeFrame || !activeYouTubeMedia || !ytContainerRef.current) {
      return;
    }
    const mediaKey = `${activeYouTubeMedia.type}:${activeYouTubeMedia.id}`;
    const hasIframe = Boolean(ytContainerRef.current.querySelector('iframe'));
    if (!ytPlayerRef.current || ytPlayerIdRef.current !== mediaKey || !hasIframe) {
      const shouldStart = Boolean(pendingPlayRef.current);
      void mountAndPlayYouTube(
        { type: activeYouTubeMedia.type, id: activeYouTubeMedia.id },
        shouldStart
      );
    }
  }, [activeYouTubeMedia, mountAndPlayYouTube, showYouTubeFrame]);

  const ensureAndPlayYouTube = useCallback(
    (media: { type: 'video' | 'playlist'; id: string }) => {
      setManuallyStopped(false);
      if (!ytContainerRef.current) {
        pendingPlayRef.current = media;
        return;
      }
      const hasIframe = Boolean(ytContainerRef.current.querySelector('iframe'));
      if (
        hasIframe &&
        ytPlayerRef.current &&
        ytReadyRef.current &&
        ytPlayerIdRef.current === `${media.type}:${media.id}`
      ) {
        try {
          if (!isIOS) ytPlayerRef.current.setVolume(state.volume);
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
    [isIOS, mountAndPlayYouTube, state.volume]
  );

  // Flush pending playback once ytContainerRef is mounted
  useEffect(() => {
    if (!showYouTubeFrame || !ytContainerRef.current) return;
    const pending = pendingPlayRef.current;
    if (pending) {
      pendingPlayRef.current = null;
      void mountAndPlayYouTube(pending, true);
    }
  }, [mountAndPlayYouTube, showYouTubeFrame]);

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
        await rainRef.current.start(state.volume);
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
        setAutoplayBlocked(true);
      }
      return;
    }

    pauseAudio();
    stopRain();
    if (!activeYouTubeMedia) {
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
    ensureAndPlayYouTube({ type: activeYouTubeMedia.type, id: activeYouTubeMedia.id });
  }, [
    activeYouTubeMedia,
    currentChannel.audioUrl,
    currentChannel.kind,
    currentChannel.label,
    ensureAndPlayYouTube,
    pauseAudio,
    pauseYouTube,
    startAudio,
    state.volume,
    stopRain,
  ]);

  const stopAllPlayback = useCallback(
    (manual = false) => {
      if (manual) {
        userManuallyPausedRef.current = true;
        setManuallyStopped(true);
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

  // Auto-start default track (Xương Rồng) synchronously on first user gesture anywhere on page
  useEffect(() => {
    if (!state.autoPlayOnOpen || userInteractedRef.current) return;
    const handleFirstTap = () => {
      if (userInteractedRef.current) return;
      userInteractedRef.current = true;
      window.removeEventListener('pointerdown', handleFirstTap);
      window.removeEventListener('keydown', handleFirstTap);

      if (!userManuallyPausedRef.current && !isPlaying) {
        if (currentChannel.kind === 'audio' && currentChannel.audioUrl) {
          void startAudio(currentChannel.audioUrl);
        } else if (activeYouTubeMedia) {
          ensureAndPlayYouTube({ type: activeYouTubeMedia.type, id: activeYouTubeMedia.id });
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
    currentChannel.audioUrl,
    currentChannel.kind,
    ensureAndPlayYouTube,
    isPlaying,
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

  // Update volume live
  useEffect(() => {
    if (currentChannel.kind === 'audio') {
      if (!isIOS && audioRef.current) {
        audioRef.current.volume = Math.max(0, Math.min(1, state.volume / 100));
      }
    } else if (currentChannel.kind === 'rain') {
      rainRef.current?.setVolume(state.volume);
    } else if (showYouTubeFrame && !isIOS && ytReadyRef.current) {
      try {
        ytPlayerRef.current?.setVolume(state.volume);
      } catch {
        // Ignore
      }
    }
  }, [currentChannel.kind, isIOS, showYouTubeFrame, state.volume]);

  const setViewMode = useCallback((nextMode: ChillViewMode) => {
    setState((prev) => ({
      ...prev,
      viewMode: nextMode,
      isCollapsed: nextMode !== 'expanded',
    }));
  }, []);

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
    if (next.kind === 'spotify') setLinkTab('spotify');
    else if (next.kind === 'youtube') setLinkTab('youtube');

    if (next.kind !== 'audio') pauseAudio();
    if (next.kind !== 'rain') stopRain();
    if (next.kind !== 'youtube' && !(next.kind === 'spotify' && state.spotifyResolved?.youtubeVideoId)) {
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
        .start(state.volume)
        .then(() => setIsPlaying(true))
        .catch(() => {
          setIsPlaying(false);
          setAutoplayBlocked(true);
        });
      return;
    }
    if (next.kind === 'youtube') {
      const customParsed = state.customYouTubeUrl.trim()
        ? parseYouTubeUrl(state.customYouTubeUrl)
        : null;
      if (customParsed?.ok) {
        ensureAndPlayYouTube({ type: customParsed.type, id: customParsed.id });
        return;
      }
      if (next.youtubeId?.trim()) {
        ensureAndPlayYouTube({
          type: next.youtubeType ?? 'video',
          id: next.youtubeId.trim(),
        });
        return;
      }
    }
    if (next.kind === 'spotify') {
      const videoId = activeSpotifyTrack?.youtubeVideoId || state.spotifyResolved?.youtubeVideoId;
      if (videoId) {
        ensureAndPlayYouTube({ type: 'video', id: videoId });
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
      setMediaError(null);
      setSpotifyDraft(item.shareUrl);
      setState((prev) => ({
        ...prev,
        channelId: 'spotify',
        customSpotifyUrl: item.shareUrl,
        spotifyResolved: item,
      }));
      pauseAudio();
      stopRain();
      if (item.youtubeVideoId) {
        ensureAndPlayYouTube({ type: 'video', id: item.youtubeVideoId });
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
    async (index: number, explicitDir?: 1 | -1) => {
      const current = state.spotifyResolved;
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
      pauseAudio();
      stopRain();
      setMediaError(null);
      setState((prev) => ({
        ...prev,
        spotifyResolved: prev.spotifyResolved
          ? { ...prev.spotifyResolved, currentTrackIndex: safeIdx }
          : prev.spotifyResolved,
      }));

      if (target.youtubeVideoId) {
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
        if (reqId !== playTrackRequestIdRef.current) return;
        if (res.ok) {
          const data = (await res.json()) as {
            youtubeVideoId?: string | null;
            youtubeVideoIds?: string[];
          };
          if (reqId !== playTrackRequestIdRef.current) return;
          if (Array.isArray(data.youtubeVideoIds)) {
            fallbackVideoIdsRef.current = data.youtubeVideoIds.slice(1);
          }
          if (data.youtubeVideoId) {
            const vid = data.youtubeVideoId;
            setState((prev) => {
              if (!prev.spotifyResolved?.tracks) return prev;
              const nextTracks = prev.spotifyResolved.tracks.map((t, i) =>
                i === safeIdx ? { ...t, youtubeVideoId: vid } : t
              );
              return {
                ...prev,
                spotifyResolved: {
                  ...prev.spotifyResolved,
                  currentTrackIndex: safeIdx,
                  youtubeVideoId: vid,
                  tracks: nextTracks,
                },
              };
            });
            ensureAndPlayYouTube({ type: 'video', id: vid });
          } else {
            setMediaError('Không tìm thấy bản phát phù hợp cho bài này trên YouTube.');
          }
        } else {
          setMediaError('Máy chủ tìm nhạc đang bận. Vui lòng thử lại sau ít giây.');
        }
      } catch {
        if (reqId === playTrackRequestIdRef.current) {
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

  // Auto-advance to next track when current Spotify playlist track finishes
  useEffect(() => {
    onVideoEndedRef.current = () => {
      if (currentChannel.kind === 'spotify' && spotifyTracks.length > 1) {
        void playSpotifyTrackAt(spotifyTrackIdx + 1, 1);
        return;
      }
      // Single video (YouTube channel or single Spotify track): repeat it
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
    currentChannel.kind,
    playSpotifyTrackAt,
    spotifyTrackIdx,
    spotifyTracks.length,
  ]);

  const handlePrevTrack = () => {
    if (currentChannel.kind === 'spotify' && spotifyTracks.length > 1) {
      void playSpotifyTrackAt(spotifyTrackIdx - 1, -1);
      return;
    }
    if (cycleSpotifyQueue(-1)) return;
    if (activeYouTubeMedia?.type === 'playlist' && ytPlayerRef.current && ytReadyRef.current) {
      try {
        triggerTrackSlide(-1);
        ytPlayerRef.current.previousVideo?.();
        return;
      } catch {
        // Fallback to cycling channel
      }
    }
    handleCycleChannel(-1);
  };

  const handleNextTrack = () => {
    if (currentChannel.kind === 'spotify' && spotifyTracks.length > 1) {
      void playSpotifyTrackAt(spotifyTrackIdx + 1, 1);
      return;
    }
    if (cycleSpotifyQueue(1)) return;
    if (activeYouTubeMedia?.type === 'playlist' && ytPlayerRef.current && ytReadyRef.current) {
      try {
        triggerTrackSlide(1);
        ytPlayerRef.current.nextVideo?.();
        return;
      } catch {
        // Fallback to cycling channel
      }
    }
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

  const handlePlayYouTubeItem = (item: YouTubeHistoryItem) => {
    const normalizedUrl = `https://www.youtube.com/watch?v=${item.videoId}`;
    triggerTrackSlide(1);
    setYtDraft(normalizedUrl);
    setYtInputError(null);
    setMediaError(null);
    userManuallyPausedRef.current = false;
    setState((prev) => ({
      ...prev,
      channelId: youtubeChannelFor(prev.channelId),
      customYouTubeUrl: normalizedUrl,
      youtubeHistory: [
        item,
        ...prev.youtubeHistory.filter((h) => h.videoId !== item.videoId),
      ].slice(0, 15),
    }));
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
    setYtInputError(null);
    setMediaError(null);
    userManuallyPausedRef.current = false;
    setState((prev) => ({
      ...prev,
      channelId: youtubeChannelFor(prev.channelId),
      customYouTubeUrl: parsed.normalizedUrl,
      isCollapsed: false,
      viewMode: 'expanded',
    }));
    pauseAudio();
    stopRain();
    ensureAndPlayYouTube({ type: parsed.type, id: parsed.id });
  };

  const handleResetCustomYouTube = () => {
    setYtDraft('');
    setYtInputError(null);
    setState((prev) => ({
      ...prev,
      channelId: 'xuong-rong',
      customYouTubeUrl: '',
    }));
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
    setSpotifyInputError(null);
    setMediaError(null);
    setIsResolvingSpotify(true);
    userManuallyPausedRef.current = false;
    pauseAudio();
    stopRain();
    pauseYouTube();

    setState((prev) => ({
      ...prev,
      channelId: 'spotify',
      customSpotifyUrl: parsed.shareUrl,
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
      if (res.ok) {
        const data = (await res.json()) as {
          title?: string;
          subtitle?: string;
          thumbnailUrl?: string;
          youtubeVideoId?: string | null;
          youtubeVideoIds?: string[];
          tracks?: SpotifyTrackItem[];
        };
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
      setIsResolvingSpotify(false);
    }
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
    } catch {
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
      : currentChannel.kind === 'youtube' && activeYouTubeMedia?.type === 'video'
        ? state.youtubeHistory.find((h) => h.videoId === activeYouTubeMedia.id)?.title ||
          currentChannel.label
        : currentChannel.label;

  return (
    <aside
      aria-label="Góc chill phát nhạc ôn thi"
      className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-40 max-w-[calc(100vw-2rem)]"
    >
      <audio
        ref={audioRef}
        src={currentChannel.kind === 'audio' ? currentChannel.audioUrl : undefined}
        loop
        preload="metadata"
        onPlay={() => {
          setIsPlaying(true);
          setAutoplayBlocked(false);
        }}
        onPause={() => {
          setIsPlaying(false);
        }}
        onError={() => {
          if (currentChannel.kind === 'audio') {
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
                ? 'relative flex flex-col w-[216px] border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-2 shadow-xl'
                : 'relative flex flex-col w-[304px] max-w-[calc(100vw-2rem)] border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-2.5 shadow-xl'
              : 'relative flex flex-col w-[calc(100vw-2rem)] border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-4 shadow-2xl sm:w-[370px]'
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
                aria-label={isPlaying ? 'Tạm dừng nhạc' : 'Phát nhạc Góc chill'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--color-rose-med)] text-white hover:bg-[var(--color-rose-med-hover)]"
              >
                <AnimatePresence mode="wait" initial={false}>
                  {isPlaying ? (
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
                    aria-label={isPlaying ? 'Dừng nhạc' : 'Phát nhạc'}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--color-rose-med)] text-white hover:bg-[var(--color-rose-med-hover)]"
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      {isPlaying ? (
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
            className="flex items-center justify-between gap-2 border-b border-[var(--color-border-warm)] pb-2.5"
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
                        ? 'Spotify · Đang kết nối'
                        : activeYouTubeMedia?.isCustom && currentChannel.kind === 'youtube'
                          ? 'Đang phát từ link YouTube riêng'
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
                whileHover={{ scale: 1.1, y: 1 }}
                whileTap={{ scale: 0.86 }}
                transition={SPRING_ISLAND_BOUNCE}
                onClick={() => setViewMode('pill')}
                aria-label="Thu gọn thành viên thuốc nhỏ"
                title="Thu thành viên thuốc nhỏ (nhạc vẫn phát nền)"
                className="inline-flex items-center gap-0.5 rounded-lg p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
              >
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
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
                  ? 'flex justify-center overflow-hidden rounded-xl bg-black/95'
                  : 'mt-3 flex justify-center overflow-hidden rounded-xl border border-[var(--color-border-warm)] bg-black/95 p-1'
            }
          >
            <div
              ref={ytContainerRef}
              className="h-[200px] w-[200px] min-h-[200px] min-w-[200px]"
            />
          </div>
        )}

        {/* 3. Single persistent Spotify Embed iframe — NEVER unmounted or reloaded on minimize! */}
        {useSpotifyEmbed && activeSpotifyMedia && (
          <div
            className={
              isPillMode
                ? 'pointer-events-none absolute -left-[9999px] bottom-0 h-[80px] w-[300px] opacity-0'
                : isMiniMode
                  ? 'mt-1'
                  : 'mt-3'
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
            className="max-h-[calc(84vh-4.5rem)] overflow-y-auto overscroll-contain pr-0.5"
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

              {/* Controls: Play/Pause, Prev/Next, Volume */}
              {!useSpotifyEmbed && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--color-surface-soft)] px-3 py-2">
                  <div className="flex items-center gap-1">
                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.12 }}
                      whileTap={{ scale: 0.84, x: -3 }}
                      transition={SPRING_ISLAND_BOUNCE}
                      onClick={handlePrevTrack}
                      aria-label="Bài hoặc kênh trước"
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
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-rose-med)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)] whitespace-nowrap"
                    >
                      {isPlaying ? (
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
                      aria-label="Bài hoặc kênh tiếp theo"
                      className="rounded-lg p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-ink)]"
                    >
                      <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                    </motion.button>
                  </div>

                  {!((showYouTubeFrame || currentChannel.kind === 'audio') && isIOS) && (
                    <label className="flex items-center gap-1.5 text-xs text-[var(--color-ink-muted)]">
                      <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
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
                        className="w-20 accent-[var(--color-rose-med)]"
                      />
                    </label>
                  )}
                </div>
              )}

          {/* Expanded Link Card, Errors & Toggles */}
              <div className="mt-3 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface-soft)]/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div
                    role="tablist"
                    aria-label="Nguồn gắn link nhạc"
                    className="inline-flex rounded-lg bg-[var(--color-surface)] p-0.5 border border-[var(--color-border-warm)]"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={linkTab === 'youtube'}
                      onClick={() => setLinkTab('youtube')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        linkTab === 'youtube'
                          ? 'bg-[var(--color-rose-tint)] text-[var(--color-rose-med)]'
                          : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                      }`}
                    >
                      <Youtube className="h-3 w-3" aria-hidden="true" />
                      <span>YouTube</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={linkTab === 'spotify'}
                      onClick={() => setLinkTab('spotify')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        linkTab === 'spotify'
                          ? 'bg-[var(--color-sage-tint)] text-[var(--color-sage-med)]'
                          : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                      }`}
                    >
                      <Disc3 className="h-3 w-3" aria-hidden="true" />
                      <span>Spotify</span>
                    </button>
                  </div>

                  {linkTab === 'youtube' && state.customYouTubeUrl && (
                    <button
                      type="button"
                      onClick={handleResetCustomYouTube}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-rose-med)] hover:underline"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      <span>Xương Rồng</span>
                    </button>
                  )}
                </div>

                {linkTab === 'youtube' ? (
                  <div className="mt-2.5 space-y-2.5">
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
                              onClick={() => handlePlayYouTubeItem(item)}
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
                              <button
                                key={item.videoId}
                                type="button"
                                onClick={() => handlePlayYouTubeItem(item)}
                                className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[11px] text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
                              >
                                <span className="truncate">{item.title}</span>
                                <Play className="h-3 w-3 shrink-0" aria-hidden="true" />
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                ) : (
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
                        {state.spotifyResolved?.youtubeVideoId ? (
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

                        {state.spotifyQueue.length > 1 && (
                          <div className="space-y-1 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-2">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--color-ink-muted)]">
                              Danh sách Spotify đã lưu ({state.spotifyQueue.length})
                            </p>
                            <div className="max-h-24 space-y-1 overflow-y-auto">
                              {state.spotifyQueue.map((item) => {
                                const isCurrent = item.shareUrl === state.customSpotifyUrl;
                                return (
                                  <button
                                    key={item.shareUrl}
                                    type="button"
                                    onClick={() => selectSpotifyQueueItem(item)}
                                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[11px] transition-colors ${
                                      isCurrent
                                        ? 'bg-[var(--color-sage-tint)] font-semibold text-[var(--color-sage-med)]'
                                        : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]'
                                    }`}
                                  >
                                    <span className="truncate">{item.title}</span>
                                    {isCurrent && <span className="shrink-0 text-[10px]">Đang chọn</span>}
                                  </button>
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
                )}
              </div>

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
