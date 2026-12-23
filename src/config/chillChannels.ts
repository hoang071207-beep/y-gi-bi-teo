export type ChillChannelKind = 'youtube' | 'rain' | 'spotify';

export interface ChillChannelConfig {
  id: string;
  label: string;
  subtitle: string;
  kind: ChillChannelKind;
  /** Điền ID video hoặc playlist YouTube vào đây (để trống nếu dùng link tự dán). */
  youtubeId?: string;
  youtubeType?: 'video' | 'playlist';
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
    subtitle: 'Dangrangto · Nhạc nền mặc định',
    kind: 'youtube',
    youtubeId: '4jjOH2FR6-E',
    youtubeType: 'video',
  },
  {
    id: 'hoc-dem',
    label: 'Học đêm',
    subtitle: 'Lofi không lời',
    kind: 'youtube',
    youtubeId: '',
    youtubeType: 'video',
  },
  {
    id: 'hoc-sang',
    label: 'Học sáng',
    subtitle: 'Chillhop nhẹ nhàng',
    kind: 'youtube',
    youtubeId: '',
    youtubeType: 'video',
  },
  {
    id: 'viet-indie',
    label: 'Việt indie chill',
    subtitle: 'Playlist thư giãn',
    kind: 'youtube',
    youtubeId: '',
    youtubeType: 'playlist',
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
