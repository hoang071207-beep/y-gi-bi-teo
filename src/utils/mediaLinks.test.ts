import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpotifyUrl, parseYouTubeUrl } from './mediaLinks';

test('parses valid YouTube video, short, and playlist URLs', () => {
  const watch = parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(watch.ok, true);
  if (watch.ok) {
    assert.equal(watch.type, 'video');
    assert.equal(watch.id, 'dQw4w9WgXcQ');
  }

  const short = parseYouTubeUrl('https://youtu.be/abcDEF12345?si=xyz');
  assert.equal(short.ok, true);
  if (short.ok) {
    assert.equal(short.type, 'video');
    assert.equal(short.id, 'abcDEF12345');
  }

  const playlist = parseYouTubeUrl('https://www.youtube.com/playlist?list=PL1234567890abcdef');
  assert.equal(playlist.ok, true);
  if (playlist.ok) {
    assert.equal(playlist.type, 'playlist');
    assert.equal(playlist.id, 'PL1234567890abcdef');
  }

  const watchInPlaylist = parseYouTubeUrl(
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890abcdef&index=2'
  );
  assert.equal(watchInPlaylist.ok, true);
  if (watchInPlaylist.ok) {
    assert.equal(watchInPlaylist.type, 'playlist');
    assert.equal(watchInPlaylist.id, 'PL1234567890abcdef');
    assert.equal(watchInPlaylist.startVideoId, 'dQw4w9WgXcQ');
  }

  const watchLaterVideo = parseYouTubeUrl(
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=WL'
  );
  assert.equal(watchLaterVideo.ok, true);
  if (watchLaterVideo.ok) {
    assert.equal(watchLaterVideo.type, 'video');
    assert.equal(watchLaterVideo.id, 'dQw4w9WgXcQ');
  }

  const invalid = parseYouTubeUrl('https://example.com/video');
  assert.equal(invalid.ok, false);
});

test('parses valid Spotify playlist, track, and URI links', () => {
  const pl = parseSpotifyUrl('https://open.spotify.com/playlist/37i9dQZF1DX8Uebhn9wzrS?si=123');
  assert.equal(pl.ok, true);
  if (pl.ok) {
    assert.equal(pl.type, 'playlist');
    assert.equal(pl.id, '37i9dQZF1DX8Uebhn9wzrS');
    assert.equal(pl.shareUrl, 'https://open.spotify.com/playlist/37i9dQZF1DX8Uebhn9wzrS');
  }

  const intl = parseSpotifyUrl('https://open.spotify.com/intl-vi/track/4uLU6hMCjMI75M1A2tKUQC');
  assert.equal(intl.ok, true);
  if (intl.ok) {
    assert.equal(intl.type, 'track');
  }

  const uri = parseSpotifyUrl('spotify:album:1DFixLWuPkv3KT3TnV35m3');
  assert.equal(uri.ok, true);

  const bad = parseSpotifyUrl('https://youtube.com/watch?v=123');
  assert.equal(bad.ok, false);
});

test('treats YouTube non-embeddable auto-mix lists (RD/LL/LM) with videoId as single video and parses Spotify embed/user URLs', () => {
  const rdMix = parseYouTubeUrl(
    'https://www.youtube.com/watch?v=jfKfPfyJRdk&list=RDjfKfPfyJRdk&start_radio=1'
  );
  assert.equal(rdMix.ok, true);
  if (rdMix.ok) {
    assert.equal(rdMix.type, 'video');
    assert.equal(rdMix.id, 'jfKfPfyJRdk');
  }

  const llList = parseYouTubeUrl('https://www.youtube.com/watch?v=jfKfPfyJRdk&list=LL');
  assert.equal(llList.ok, true);
  if (llList.ok) {
    assert.equal(llList.type, 'video');
    assert.equal(llList.id, 'jfKfPfyJRdk');
  }

  const lmList = parseYouTubeUrl('https://www.youtube.com/watch?v=jfKfPfyJRdk&list=LM');
  assert.equal(lmList.ok, true);
  if (lmList.ok) {
    assert.equal(lmList.type, 'video');
  }

  const embedSp = parseSpotifyUrl('https://open.spotify.com/embed/playlist/37i9dQZF1DX8Uebhn9wzrS');
  assert.equal(embedSp.ok, true);
  if (embedSp.ok) {
    assert.equal(embedSp.type, 'playlist');
    assert.equal(embedSp.id, '37i9dQZF1DX8Uebhn9wzrS');
  }

  const userSp = parseSpotifyUrl(
    'https://open.spotify.com/user/spotify/playlist/37i9dQZF1DX8Uebhn9wzrS'
  );
  assert.equal(userSp.ok, true);
  if (userSp.ok) {
    assert.equal(userSp.type, 'playlist');
    assert.equal(userSp.id, '37i9dQZF1DX8Uebhn9wzrS');
  }
});
