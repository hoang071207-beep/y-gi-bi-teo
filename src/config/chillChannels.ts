export type ChillChannelKind = 'audio' | 'youtube' | 'rain' | 'spotify';

export interface ChillChannelConfig {
  id: string;
  label: string;
  subtitle: string;
  kind: ChillChannelKind;
  /** Đường dẫn file nhạc MP3 nội bộ (trong public/audio/). */
  audioUrl?: string;
  /** Điền ID video hoặc playlist YouTube vào đây (để trống nếu dùng danh sách tự tải hoặc link tự dán). */
  youtubeId?: string;
  youtubeType?: 'video' | 'playlist';
  /** Từ khóa tự động tải danh sách nhạc YouTube khi youtubeId để trống. */
  defaultSearchQuery?: string;
  /** Điền link Spotify playlist/track mặc định nếu muốn (tùy chọn). */
  spotifyUrl?: string;
}

/**
 * Cấu hình các kênh mặc định cho "Góc chill".
 * Bạn tự điền `youtubeId` (ví dụ "dQw4w9WgXcQ" hoặc ID playlist "PL...") vào các kênh YouTube bên dưới.
 */
export const CHILL_CHANNELS: ChillChannelConfig[] = [
  {
    id: 'xuong-rong',
    label: 'Xương Rồng',
    subtitle: 'Dangrangto · Nhạc nền MP3',
    kind: 'audio',
    audioUrl: '/audio/xuong-rong.mp3',
  },
  {
    id: 'hoc-dem',
    label: 'Học đêm',
    subtitle: 'Lofi không lời',
    kind: 'youtube',
    youtubeId: '',
    youtubeType: 'video',
    defaultSearchQuery: 'lofi hip hop study beats no lyrics chill',
  },
  {
    id: 'hoc-sang',
    label: 'Học sáng',
    subtitle: 'Chillhop nhẹ nhàng',
    kind: 'youtube',
    youtubeId: '',
    youtubeType: 'video',
    defaultSearchQuery: 'chillhop morning study music relaxing beats',
  },
  {
    id: 'viet-indie',
    label: 'Việt indie chill',
    subtitle: 'Playlist thư giãn',
    kind: 'youtube',
    youtubeId: '',
    youtubeType: 'playlist',
    defaultSearchQuery: 'nhạc việt indie chill nhẹ nhàng học bài',
  },
  {
    id: 'mua',
    label: 'Mưa',
    subtitle: 'Tiếng mưa dịu (Offline)',
    kind: 'rain',
  },
  {
    id: 'spotify',
    label: 'Spotify',
    subtitle: 'Nghe & chia sẻ playlist',
    kind: 'spotify',
    spotifyUrl: '',
  },
];
