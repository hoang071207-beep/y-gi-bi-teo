import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Share2,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
  Youtube,
} from 'lucide-react';
import { CHILL_CHANNELS, type ChillChannelConfig } from '../config/chillChannels';
import {
  isIOSDevice,
  parseSpotifyUrl,
  parseYouTubeUrl,
} from '../utils/mediaLinks';
import { RainAudioEngine } from '../utils/rainAudio';

const CHILL_STORAGE_KEY = 'tramony_chill_player_v1';

interface SpotifyResolvedInfo {
  shareUrl: string;
  title: string;
  subtitle?: string;
  thumbnailUrl?: string;
  youtubeVideoId?: string | null;
}

interface PersistedChillState {
  channelId: string;
  volume: number;
  isCollapsed: boolean;
  syncWithShift: boolean;
  autoPlayOnOpen: boolean;
  customYouTubeUrl: string;
  customSpotifyUrl: string;
  spotifyResolved?: SpotifyResolvedInfo | null;
}

const DEFAULT_CHILL_STATE: PersistedChillState = {
  channelId: CHILL_CHANNELS[0].id, // Xương Rồng — Dangrangto
  volume: 60,
  isCollapsed: true,
  syncWithShift: true,
  autoPlayOnOpen: true,
  customYouTubeUrl: '',
  customSpotifyUrl: '',
  spotifyResolved: null,
};

function loadChillState(): PersistedChillState {
  try {
    const raw = window.localStorage.getItem(CHILL_STORAGE_KEY);
    if (!raw) return DEFAULT_CHILL_STATE;
    const parsed = JSON.parse(raw) as Partial<PersistedChillState>;
    const validChannel = CHILL_CHANNELS.some((c) => c.id === parsed.channelId)
      ? (parsed.channelId as string)
      : DEFAULT_CHILL_STATE.channelId;
    return {
      channelId: validChannel,
      volume:
        typeof parsed.volume === 'number'
          ? Math.max(0, Math.min(100, parsed.volume))
          : DEFAULT_CHILL_STATE.volume,
      isCollapsed:
        typeof parsed.isCollapsed === 'boolean'
          ? parsed.isCollapsed
          : DEFAULT_CHILL_STATE.isCollapsed,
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
    };
  } catch {
    return DEFAULT_CHILL_STATE;
  }
}

interface YTPlayerInstance {
  playVideo(): void;
  pauseVideo(): void;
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

  const isIOS = useMemo(() => isIOSDevice(), []);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rainRef = useRef<RainAudioEngine | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const ytPlayerIdRef = useRef<string | null>(null);
  const pendingPlayRef = useRef<{ type: 'video' | 'playlist'; id: string } | null>(null);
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

  const activeYouTubeMedia = useMemo(() => {
    if (currentChannel.kind === 'spotify') {
      if (state.spotifyResolved?.youtubeVideoId) {
        return {
          type: 'video' as const,
          id: state.spotifyResolved.youtubeVideoId,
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
  }, [currentChannel, state.customYouTubeUrl, state.spotifyResolved]);

  const showYouTubeFrame =
    currentChannel.kind === 'youtube' ||
    (currentChannel.kind === 'spotify' && Boolean(state.spotifyResolved?.youtubeVideoId));

  // When collapsed:
  // - If user hasn't stopped YouTube (playing or waiting for first tap), keep a compact 200x200 video box
  //   so YouTube stays mounted/visible and music keeps playing in background!
  // - Only collapse to the tiny pill when stopped/paused or on non-YouTube channels.
  const isCompactVideoBox =
    state.isCollapsed && showYouTubeFrame && !manuallyStopped;
  const isPillMode = state.isCollapsed && !isCompactVideoBox;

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

      if (ytPlayerRef.current && ytReadyRef.current) {
        try {
          if (ytPlayerIdRef.current !== `${media.type}:${media.id}`) {
            if (media.type === 'playlist') {
              ytPlayerRef.current.loadPlaylist({ list: media.id, listType: 'playlist' });
            } else {
              ytPlayerRef.current.loadVideoById(media.id);
            }
            ytPlayerIdRef.current = `${media.type}:${media.id}`;
          }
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

      const playerVars: Record<string, string | number> = {
        autoplay: autoStart ? 1 : 0,
        playsinline: 1,
        rel: 0,
        modestbranding: 1,
        loop: 1,
      };
      if (media.type === 'playlist') {
        playerVars.listType = 'playlist';
        playerVars.list = media.id;
      } else {
        playerVars.playlist = media.id;
      }

      ytPlayerRef.current = new w.YT.Player(ytContainerRef.current, {
        width: 200,
        height: 200,
        videoId: media.type === 'video' ? media.id : undefined,
        playerVars,
        events: {
          onReady: () => {
            ytReadyRef.current = true;
            if (!isIOS) {
              try {
                ytPlayerRef.current?.setVolume(state.volume);
              } catch {
                // Ignore
              }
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
            } else if (e.data === ps.PAUSED || e.data === ps.ENDED) {
              setIsPlaying(false);
            }
          },
          onError: () => {
            setIsPlaying(false);
            setMediaError(
              'Video/Playlist YouTube này không phát được (có thể bị gỡ hoặc chặn nhúng). Bạn hãy dán link khác hoặc chuyển sang kênh Mưa.'
            );
          },
        },
      });
    },
    [isIOS, state.volume]
  );

  // Pre-mount YouTube player immediately whenever the 200x200 frame is visible in DOM
  useEffect(() => {
    if (isPillMode || !showYouTubeFrame || !activeYouTubeMedia || !ytContainerRef.current) {
      return;
    }
    const mediaKey = `${activeYouTubeMedia.type}:${activeYouTubeMedia.id}`;
    if (!ytPlayerRef.current || ytPlayerIdRef.current !== mediaKey) {
      const shouldStart = Boolean(pendingPlayRef.current);
      void mountAndPlayYouTube(
        { type: activeYouTubeMedia.type, id: activeYouTubeMedia.id },
        shouldStart
      );
    }
  }, [activeYouTubeMedia, isPillMode, mountAndPlayYouTube, showYouTubeFrame]);

  const ensureAndPlayYouTube = useCallback(
    (media: { type: 'video' | 'playlist'; id: string }) => {
      setManuallyStopped(false);
      if (isPillMode || !ytContainerRef.current) {
        pendingPlayRef.current = media;
        return;
      }
      if (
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
    [isIOS, isPillMode, mountAndPlayYouTube, state.volume]
  );

  // Flush pending playback once ytContainerRef is mounted
  useEffect(() => {
    if (isPillMode || !showYouTubeFrame || !ytContainerRef.current) return;
    const pending = pendingPlayRef.current;
    if (pending) {
      pendingPlayRef.current = null;
      void mountAndPlayYouTube(pending, true);
    }
  }, [isPillMode, mountAndPlayYouTube, showYouTubeFrame]);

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
        setState((prev) => ({ ...prev, isCollapsed: false }));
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

  const handleToggleCollapse = () => {
    // Toggling collapse keeps YouTube playing in the compact 200x200 box!
    setState((prev) => ({ ...prev, isCollapsed: !prev.isCollapsed }));
  };

  const handleSelectChannel = (channelId: string) => {
    const next = CHILL_CHANNELS.find((c) => c.id === channelId);
    if (!next) return;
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
    setIsPlaying(false);
    setState((prev) => ({ ...prev, channelId }));
  };

  const handleCycleChannel = (dir: -1 | 1) => {
    const idx = CHILL_CHANNELS.findIndex((c) => c.id === state.channelId);
    const nextIdx = (idx + dir + CHILL_CHANNELS.length) % CHILL_CHANNELS.length;
    handleSelectChannel(CHILL_CHANNELS[nextIdx].id);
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
      channelId: prev.channelId === 'spotify' || prev.channelId === 'mua' ? 'xuong-rong' : prev.channelId,
      customYouTubeUrl: parsed.normalizedUrl,
      isCollapsed: false,
    }));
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

    setState((prev) => ({
      ...prev,
      channelId: 'spotify',
      customSpotifyUrl: parsed.shareUrl,
      isCollapsed: false,
    }));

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
        };
        const resolved: SpotifyResolvedInfo = {
          shareUrl: parsed.shareUrl,
          title: data.title || 'Spotify',
          subtitle: data.subtitle,
          thumbnailUrl: data.thumbnailUrl,
          youtubeVideoId: data.youtubeVideoId,
        };
        setState((prev) => ({
          ...prev,
          spotifyResolved: resolved,
        }));
        if (data.youtubeVideoId) {
          ensureAndPlayYouTube({ type: 'video', id: data.youtubeVideoId });
        }
      }
    } catch {
      // Fallback gracefully to Spotify Embed below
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
    currentChannel.kind === 'spotify' && state.spotifyResolved?.title
      ? state.spotifyResolved.title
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
        preload="auto"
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
      {isPillMode ? (
        <div
          className={`flex items-center gap-1.5 rounded-full border bg-[var(--color-surface)]/95 px-3 py-2 shadow-lg backdrop-blur-sm transition-all duration-300 ${
            isPlaying
              ? 'border-[var(--color-rose-med)]/45 ring-2 ring-[var(--color-rose-med)]/20'
              : 'border-[var(--color-border-warm)]'
          }`}
        >
          <button
            type="button"
            onClick={() => (isPlaying ? stopAllPlayback(true) : void startCurrentChannel())}
            aria-label={isPlaying ? 'Tạm dừng nhạc' : 'Phát nhạc Góc chill'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--color-rose-med)] text-white transition-transform active:scale-95 hover:bg-[var(--color-rose-med-hover)]"
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5 translate-x-0.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setManuallyStopped(false);
              setState((prev) => ({ ...prev, isCollapsed: false }));
            }}
            className="flex items-center gap-1.5 px-1.5 text-left"
          >
            {isPlaying ? (
              <span className="inline-flex h-3.5 items-end gap-[2px]" aria-hidden="true">
                <span className="eq-bar eq-bar-1" />
                <span className="eq-bar eq-bar-2" />
                <span className="eq-bar eq-bar-3" />
                <span className="eq-bar eq-bar-4" />
              </span>
            ) : (
              <Music2 className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
            )}
            <span className="max-w-[140px] truncate text-xs font-semibold text-[var(--color-ink)]">
              {displayTitle}
            </span>
            <ChevronUp className="h-3.5 w-3.5 text-[var(--color-ink-muted)]" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div
          className={
            isCompactVideoBox
              ? 'w-[216px] rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)]/95 p-2 shadow-xl backdrop-blur-sm'
              : 'max-h-[84vh] w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-4 shadow-2xl sm:w-[370px]'
          }
        >
          {/* Compact 200x200 Top Bar OR Full Header */}
          {isCompactVideoBox ? (
            <div className="mb-1.5 flex items-center justify-between gap-1.5 px-0.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => (isPlaying ? stopAllPlayback(true) : void startCurrentChannel())}
                  aria-label={isPlaying ? 'Dừng nhạc' : 'Phát nhạc'}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--color-rose-med)] text-white hover:bg-[var(--color-rose-med-hover)]"
                >
                  {isPlaying ? (
                    <Pause className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <Play className="h-3 w-3 translate-x-0.5" aria-hidden="true" />
                  )}
                </button>
                <span className="truncate text-[11px] font-semibold text-[var(--color-ink)]">
                  {displayTitle}
                </span>
              </div>
              <button
                type="button"
                onClick={handleToggleCollapse}
                aria-label="Mở rộng Góc chill"
                title="Mở rộng chọn kênh & gắn link"
                className="rounded-md p-1 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 border-b border-[var(--color-border-warm)] pb-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--color-rose-tint)] text-[var(--color-rose-med)]">
                    <Music2 className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-semibold text-[var(--color-ink)] truncate">
                      Góc chill · {displayTitle}
                    </p>
                    <p className="text-[11px] text-[var(--color-ink-muted)] truncate">
                      {currentChannel.kind === 'spotify' && state.spotifyResolved?.youtubeVideoId
                        ? 'Spotify · Đang phát'
                        : activeYouTubeMedia?.isCustom && currentChannel.kind === 'youtube'
                          ? 'Đang phát từ link YouTube riêng'
                          : currentChannel.subtitle}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleToggleCollapse}
                  aria-label="Thu gọn Góc chill thành ô nhỏ"
                  title="Thu gọn (nhạc vẫn chạy nền)"
                  className="inline-flex items-center gap-1 rounded-lg p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
                >
                  {showYouTubeFrame ? (
                    <Minimize2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              {/* Channel pills */}
              <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Chọn kênh nhạc">
                {CHILL_CHANNELS.map((ch) => {
                  const active = ch.id === state.channelId;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => handleSelectChannel(ch.id)}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[var(--color-rose-med)] text-white shadow-xs'
                          : 'bg-[var(--color-surface-soft)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                      }`}
                    >
                      {ch.kind === 'audio' && <Music2 className="h-3 w-3" aria-hidden="true" />}
                      {ch.kind === 'rain' && <CloudRain className="h-3 w-3" aria-hidden="true" />}
                      {ch.kind === 'spotify' && <Disc3 className="h-3 w-3" aria-hidden="true" />}
                      {ch.kind === 'youtube' && <Youtube className="h-3 w-3" aria-hidden="true" />}
                      <span>{ch.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Controls: Play/Pause, Prev/Next, Volume */}
              {(currentChannel.kind !== 'spotify' || Boolean(state.spotifyResolved?.youtubeVideoId)) && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--color-surface-soft)] px-3 py-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleCycleChannel(-1)}
                      aria-label="Kênh trước"
                      className="rounded-lg p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-ink)]"
                    >
                      <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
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
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCycleChannel(1)}
                      aria-label="Kênh tiếp theo"
                      className="rounded-lg p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-ink)]"
                    >
                      <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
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
            </>
          )}

          {/* YouTube Video Frame — single stable mount (>=200x200px) shared between Compact & Expanded */}
          {showYouTubeFrame && (
            <div
              className={
                isCompactVideoBox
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

          {/* Expanded-only: Link Card, Errors & Toggles */}
          {!isCompactVideoBox && (
            <>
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
                  <form onSubmit={handleApplyYouTubeLink} className="mt-2.5 space-y-1.5">
                    <div className="flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-1 focus-within:border-[var(--color-rose-med)]">
                      <Link2 className="ml-1.5 h-3.5 w-3.5 shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
                      <input
                        type="text"
                        value={ytDraft}
                        onChange={(e) => setYtDraft(e.target.value)}
                        placeholder="Dán link YouTube (video hoặc playlist)..."
                        aria-label="Link YouTube"
                        className="min-w-0 flex-1 bg-transparent py-1 text-xs text-[var(--color-ink)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded-md bg-[var(--color-rose-med)] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[var(--color-rose-med-hover)] whitespace-nowrap"
                      >
                        Phát
                      </button>
                    </div>
                    {ytInputError ? (
                      <p className="text-[11px] text-[var(--color-rose-med)]">{ytInputError}</p>
                    ) : (
                      <p className="flex items-center gap-1 text-[10px] text-[var(--color-ink-muted)]">
                        <Sparkles className="h-3 w-3 text-[var(--color-rose-med)]" aria-hidden="true" />
                        <span>Phát trọn bài &amp; tự lặp lại, không giới hạn 30 giây.</span>
                      </p>
                    )}
                  </form>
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
                          <div className="flex items-center gap-2.5 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-2.5">
                            {state.spotifyResolved.thumbnailUrl && (
                              <img
                                src={state.spotifyResolved.thumbnailUrl}
                                alt={state.spotifyResolved.title}
                                className="h-11 w-11 shrink-0 rounded-lg object-cover"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-[var(--color-ink)]">
                                {state.spotifyResolved.title}
                              </p>
                              <p className="truncate text-[10px] font-medium text-[var(--color-sage-med)]">
                                Đã kết nối · Sẵn sàng phát
                              </p>
                            </div>
                          </div>
                        ) : (
                          <iframe
                            title="Trình phát Spotify"
                            src={activeSpotifyMedia.embedUrl}
                            width="100%"
                            height="152"
                            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                            loading="lazy"
                            className="rounded-xl border border-[var(--color-border-warm)]"
                          />
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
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
            </>
          )}
        </div>
      )}
    </aside>
  );
};
