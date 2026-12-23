import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CloudRain,
  Disc3,
  Link2,
  Music2,
  Pause,
  Play,
  Share2,
  SkipBack,
  SkipForward,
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

interface PersistedChillState {
  channelId: string;
  volume: number;
  isCollapsed: boolean;
  syncWithShift: boolean;
  customYouTubeUrl: string;
  customSpotifyUrl: string;
}

const DEFAULT_CHILL_STATE: PersistedChillState = {
  channelId: CHILL_CHANNELS[0].id, // Xương Rồng — Dangrangto
  volume: 60,
  isCollapsed: true,
  syncWithShift: true,
  customYouTubeUrl: '',
  customSpotifyUrl: '',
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
      customYouTubeUrl:
        typeof parsed.customYouTubeUrl === 'string' ? parsed.customYouTubeUrl : '',
      customSpotifyUrl:
        typeof parsed.customSpotifyUrl === 'string' ? parsed.customSpotifyUrl : '',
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
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [shareNotice, setShareNotice] = useState<string | null>(null);

  const [ytDraft, setYtDraft] = useState(state.customYouTubeUrl);
  const [spotifyDraft, setSpotifyDraft] = useState(state.customSpotifyUrl);
  const [ytInputError, setYtInputError] = useState<string | null>(null);
  const [spotifyInputError, setSpotifyInputError] = useState<string | null>(null);

  const isIOS = useMemo(() => isIOSDevice(), []);
  const rainRef = useRef<RainAudioEngine | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const prevShiftRunningRef = useRef(shiftRunning);

  const currentChannel: ChillChannelConfig = useMemo(
    () => CHILL_CHANNELS.find((c) => c.id === state.channelId) ?? CHILL_CHANNELS[0],
    [state.channelId]
  );

  const activeYouTubeMedia = useMemo(() => {
    if (currentChannel.kind !== 'youtube') return null;
    if (currentChannel.id === 'xuong-rong' && state.customYouTubeUrl.trim()) {
      const parsed = parseYouTubeUrl(state.customYouTubeUrl);
      if (parsed.ok) return { type: parsed.type, id: parsed.id };
    }
    if (currentChannel.youtubeId?.trim()) {
      return {
        type: currentChannel.youtubeType ?? 'video',
        id: currentChannel.youtubeId.trim(),
      };
    }
    if (state.customYouTubeUrl.trim()) {
      const parsed = parseYouTubeUrl(state.customYouTubeUrl);
      if (parsed.ok) return { type: parsed.type, id: parsed.id };
    }
    return null;
  }, [currentChannel, state.customYouTubeUrl]);

  const activeSpotifyMedia = useMemo(() => {
    const raw = state.customSpotifyUrl.trim() || currentChannel.spotifyUrl?.trim() || '';
    if (!raw) return null;
    const parsed = parseSpotifyUrl(raw);
    return parsed.ok ? parsed : null;
  }, [currentChannel.spotifyUrl, state.customSpotifyUrl]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CHILL_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore Safari private mode quota error
    }
  }, [state]);

  useEffect(() => {
    return () => {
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

  const pauseYouTube = useCallback(() => {
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        ytPlayerRef.current.pauseVideo();
      } catch {
        // Ignore
      }
    }
  }, []);

  const ensureAndPlayYouTube = useCallback(
    async (media: { type: 'video' | 'playlist'; id: string }) => {
      setMediaError(null);
      setAutoplayBlocked(false);

      if (state.isCollapsed) {
        setState((prev) => ({ ...prev, isCollapsed: false }));
      }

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
        setIsPlaying(false);
        setMediaError('Khung phát YouTube chưa sẵn sàng, hãy thử chạm lại.');
        return;
      }

      if (ytPlayerRef.current && ytReadyRef.current) {
        try {
          if (media.type === 'playlist') {
            ytPlayerRef.current.loadPlaylist({ list: media.id, listType: 'playlist' });
          } else {
            ytPlayerRef.current.loadVideoById(media.id);
          }
          if (!isIOS) ytPlayerRef.current.setVolume(state.volume);
          ytPlayerRef.current.playVideo();
          setIsPlaying(true);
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

      const playerVars: Record<string, string | number> = {
        playsinline: 1,
        rel: 0,
        modestbranding: 1,
      };
      if (media.type === 'playlist') {
        playerVars.listType = 'playlist';
        playerVars.list = media.id;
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
            try {
              ytPlayerRef.current?.playVideo();
              setIsPlaying(true);
            } catch {
              setAutoplayBlocked(true);
              setIsPlaying(false);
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
    [isIOS, state.isCollapsed, state.volume]
  );

  const startCurrentChannel = useCallback(async () => {
    setMediaError(null);
    setAutoplayBlocked(false);

    if (currentChannel.kind === 'rain') {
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

    if (currentChannel.kind === 'spotify') {
      stopRain();
      pauseYouTube();
      setIsPlaying(false);
      return;
    }

    stopRain();
    if (!activeYouTubeMedia) {
      setIsPlaying(false);
      setMediaError(
        `Kênh "${currentChannel.label}" chưa có ID YouTube. Hãy dán link YouTube bên dưới hoặc chuyển sang kênh Mưa / Spotify.`
      );
      return;
    }
    await ensureAndPlayYouTube(activeYouTubeMedia);
  }, [
    activeYouTubeMedia,
    currentChannel.kind,
    currentChannel.label,
    ensureAndPlayYouTube,
    pauseYouTube,
    state.volume,
    stopRain,
  ]);

  const stopAllPlayback = useCallback(() => {
    stopRain();
    pauseYouTube();
    setIsPlaying(false);
    setAutoplayBlocked(false);
  }, [pauseYouTube, stopRain]);

  // Sync with shift timer transitions only (never auto-play on initial page load)
  useEffect(() => {
    const wasRunning = prevShiftRunningRef.current;
    prevShiftRunningRef.current = shiftRunning;

    if (!state.syncWithShift) return;
    if (!wasRunning && shiftRunning) {
      if (currentChannel.kind === 'youtube' && state.isCollapsed) {
        // Respect YouTube policy: do not play while collapsed; prompt or expand
        setAutoplayBlocked(true);
        return;
      }
      void startCurrentChannel();
    } else if (wasRunning && !shiftRunning) {
      stopAllPlayback();
    }
  }, [
    currentChannel.kind,
    shiftRunning,
    startCurrentChannel,
    state.isCollapsed,
    state.syncWithShift,
    stopAllPlayback,
  ]);

  // Update volume live
  useEffect(() => {
    if (currentChannel.kind === 'rain') {
      rainRef.current?.setVolume(state.volume);
    } else if (currentChannel.kind === 'youtube' && !isIOS && ytReadyRef.current) {
      try {
        ytPlayerRef.current?.setVolume(state.volume);
      } catch {
        // Ignore
      }
    }
  }, [currentChannel.kind, isIOS, state.volume]);

  const handleToggleCollapse = () => {
    const nextCollapsed = !state.isCollapsed;
    // Policy: collapsing pauses YouTube video (Rain continues in background)
    if (nextCollapsed && currentChannel.kind === 'youtube' && isPlaying) {
      pauseYouTube();
      setIsPlaying(false);
    }
    setState((prev) => ({ ...prev, isCollapsed: nextCollapsed }));
  };

  const handleSelectChannel = (channelId: string) => {
    const next = CHILL_CHANNELS.find((c) => c.id === channelId);
    if (!next) return;
    setMediaError(null);
    setAutoplayBlocked(false);
    if (next.kind !== 'rain') stopRain();
    if (next.kind !== 'youtube') pauseYouTube();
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
    setState((prev) => ({
      ...prev,
      customYouTubeUrl: parsed.normalizedUrl,
      isCollapsed: false,
    }));
    void ensureAndPlayYouTube({ type: parsed.type, id: parsed.id });
  };

  const handleApplySpotifyLink = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseSpotifyUrl(spotifyDraft);
    if (!parsed.ok) {
      setSpotifyInputError(parsed.error);
      return;
    }
    setSpotifyInputError(null);
    setState((prev) => ({
      ...prev,
      channelId: 'spotify',
      customSpotifyUrl: parsed.shareUrl,
      isCollapsed: false,
    }));
  };

  const handleShareSpotify = async () => {
    if (!activeSpotifyMedia) return;
    const shareText = `Nghe cùng mình danh sách nhạc ôn thi trên Trạm Ôn Y: ${activeSpotifyMedia.shareUrl}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: 'Playlist ôn thi — Trạm Ôn Y',
          text: 'Cùng nghe danh sách nhạc tập trung ôn thi nhé!',
          url: activeSpotifyMedia.shareUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(activeSpotifyMedia.shareUrl);
      setShareNotice('Đã sao chép link danh sách phát!');
      window.setTimeout(() => setShareNotice(null), 2500);
    } catch {
      try {
        await navigator.clipboard.writeText(shareText);
        setShareNotice('Đã sao chép link danh sách phát!');
        window.setTimeout(() => setShareNotice(null), 2500);
      } catch {
        setShareNotice('Hãy copy link từ ô nhập bên trên để chia sẻ.');
      }
    }
  };

  return (
    <aside
      aria-label="Góc chill phát nhạc ôn thi"
      className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-40 max-w-[calc(100vw-2rem)]"
    >
      {state.isCollapsed ? (
        <div className="flex items-center gap-1.5 rounded-full border border-[var(--color-border-warm)] bg-[var(--color-surface)]/95 px-3 py-2 shadow-lg backdrop-blur-sm">
          <button
            type="button"
            onClick={() => (isPlaying ? stopAllPlayback() : void startCurrentChannel())}
            aria-label={isPlaying ? 'Tạm dừng nhạc' : 'Phát nhạc Góc chill'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--color-rose-med)] text-white hover:bg-[var(--color-rose-med-hover)]"
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5 translate-x-0.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleCollapse}
            className="flex items-center gap-1.5 px-1.5 text-left"
          >
            <Music2 className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
            <span className="max-w-[125px] truncate text-xs font-semibold text-[var(--color-ink)]">
              Góc chill · {currentChannel.label}
            </span>
            <ChevronUp className="h-3.5 w-3.5 text-[var(--color-ink-muted)]" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="max-h-[82vh] w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-4 shadow-xl sm:w-[360px]">
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--color-border-warm)] pb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Music2 className="h-4 w-4 shrink-0 text-[var(--color-rose-med)]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-display text-sm font-semibold text-[var(--color-ink)] truncate">
                  Góc chill · {currentChannel.label}
                </p>
                <p className="text-[11px] text-[var(--color-ink-muted)] truncate">
                  {currentChannel.subtitle}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleToggleCollapse}
              aria-label="Thu gọn Góc chill"
              title="Thu gọn (sẽ tạm dừng YouTube)"
              className="rounded-lg p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
            >
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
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
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--color-rose-med)] text-white'
                      : 'bg-[var(--color-surface-soft)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  {ch.kind === 'rain' && <CloudRain className="h-3 w-3" aria-hidden="true" />}
                  {ch.kind === 'spotify' && <Disc3 className="h-3 w-3" aria-hidden="true" />}
                  {ch.kind === 'youtube' && <Youtube className="h-3 w-3" aria-hidden="true" />}
                  <span>{ch.label}</span>
                </button>
              );
            })}
          </div>

          {/* Controls: Play/Pause, Prev/Next, Volume */}
          {currentChannel.kind !== 'spotify' && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--color-surface-soft)] px-3 py-2">
              <div className="flex items-center gap-1.5">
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
                    isPlaying ? stopAllPlayback() : void startCurrentChannel()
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

              {!(currentChannel.kind === 'youtube' && isIOS) && (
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

          {/* YouTube player frame (min 200x200px visible when on YouTube channel) */}
          {currentChannel.kind === 'youtube' && (
            <div className="mt-3 space-y-2.5">
              <div className="flex justify-center overflow-hidden rounded-xl border border-[var(--color-border-warm)] bg-black/90 p-1">
                <div
                  ref={ytContainerRef}
                  className="h-[200px] w-[200px] min-h-[200px] min-w-[200px]"
                />
              </div>

              <form onSubmit={handleApplyYouTubeLink} className="space-y-1.5">
                <label className="block text-[11px] font-medium text-[var(--color-ink-muted)]">
                  Dán link YouTube riêng (video hoặc playlist):
                  <div className="mt-1 flex gap-1.5">
                    <input
                      type="text"
                      value={ytDraft}
                      onChange={(e) => setYtDraft(e.target.value)}
                      placeholder="https://youtu.be/... hoặc playlist?list=..."
                      className="min-w-0 flex-1 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-2.5 py-1.5 text-xs text-[var(--color-ink)]"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-border-warm)] whitespace-nowrap"
                    >
                      <Link2 className="h-3 w-3" aria-hidden="true" />
                      <span>Mở</span>
                    </button>
                  </div>
                </label>
                {ytInputError && (
                  <p className="text-[11px] text-[var(--color-rose-med)]">{ytInputError}</p>
                )}
              </form>
            </div>
          )}

          {/* Spotify Connect & Share Playlist */}
          {currentChannel.kind === 'spotify' && (
            <div className="mt-3 space-y-2.5">
              <form onSubmit={handleApplySpotifyLink} className="space-y-1.5">
                <label className="block text-[11px] font-medium text-[var(--color-ink-muted)]">
                  Kết nối danh sách phát Spotify (playlist / bài hát):
                  <div className="mt-1 flex gap-1.5">
                    <input
                      type="text"
                      value={spotifyDraft}
                      onChange={(e) => setSpotifyDraft(e.target.value)}
                      placeholder="https://open.spotify.com/playlist/..."
                      className="min-w-0 flex-1 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-2.5 py-1.5 text-xs text-[var(--color-ink)]"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-[var(--color-rose-med)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)] whitespace-nowrap"
                    >
                      Kết nối
                    </button>
                  </div>
                </label>
                {spotifyInputError && (
                  <p className="text-[11px] text-[var(--color-rose-med)]">
                    {spotifyInputError}
                  </p>
                )}
              </form>

              {activeSpotifyMedia ? (
                <>
                  <iframe
                    title="Trình phát Spotify"
                    src={activeSpotifyMedia.embedUrl}
                    width="100%"
                    height="152"
                    allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                    loading="lazy"
                    className="rounded-xl border border-[var(--color-border-warm)]"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void handleShareSpotify()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)]"
                    >
                      <Share2 className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
                      <span>Chia sẻ danh sách phát</span>
                    </button>
                    {shareNotice && (
                      <span className="text-[11px] font-medium text-[var(--color-sage-med)]">
                        {shareNotice}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <p className="rounded-xl bg-[var(--color-surface-soft)] p-3 text-xs text-[var(--color-ink-muted)]">
                  Dán link playlist Spotify của bạn vào ô trên để nghe và chia sẻ cho bạn học cùng nhé.
                </p>
              )}
            </div>
          )}

          {/* Media / Network error fallback */}
          {mediaError && (
            <div className="mt-2.5 rounded-xl bg-[var(--color-amber-tint)] p-2.5 text-[11px] leading-relaxed text-[var(--color-amber-med)]">
              <p>{mediaError}</p>
              {currentChannel.kind !== 'rain' && (
                <button
                  type="button"
                  onClick={() => handleSelectChannel('mua')}
                  className="mt-1.5 font-semibold underline"
                >
                  Chuyển sang kênh Mưa (nghe Offline)
                </button>
              )}
            </div>
          )}

          {/* Sync toggle */}
          <label className="mt-3 flex cursor-pointer items-center justify-between gap-2 border-t border-[var(--color-border-warm)] pt-2.5 text-xs text-[var(--color-ink-muted)]">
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
      )}
    </aside>
  );
};
