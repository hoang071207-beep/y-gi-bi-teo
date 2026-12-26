import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findNextPlayableTrack,
  findNextUntriedIndex,
  resolveSpotifyActiveTrack,
  resolveYouTubeTrackStep,
  upsertYouTubeQueueTrack,
  type YouTubeTrackItem,
} from './chillQueue';

const SAMPLE_QUEUE: YouTubeTrackItem[] = [
  { videoId: 'vidA1111111', title: 'Lofi Night 1', channel: 'Ch1' },
  { videoId: 'vidB2222222', title: 'Lofi Night 2', channel: 'Ch2' },
  { videoId: 'vidC3333333', title: 'Lofi Night 3', channel: 'Ch3' },
];

test('resolveYouTubeTrackStep advances and rewinds with wrap-around', () => {
  const next = resolveYouTubeTrackStep(SAMPLE_QUEUE, 'vidA1111111', 1);
  assert.deepEqual(next, { item: SAMPLE_QUEUE[1], index: 1 });

  const prevWrap = resolveYouTubeTrackStep(SAMPLE_QUEUE, 'vidA1111111', -1);
  assert.deepEqual(prevWrap, { item: SAMPLE_QUEUE[2], index: 2 });

  const nextWrap = resolveYouTubeTrackStep(SAMPLE_QUEUE, 'vidC3333333', 1);
  assert.deepEqual(nextWrap, { item: SAMPLE_QUEUE[0], index: 0 });
});

test('resolveYouTubeTrackStep handles single-item, empty, and unknown current ID', () => {
  assert.equal(resolveYouTubeTrackStep([], 'vidA1111111', 1), null);
  assert.equal(resolveYouTubeTrackStep([SAMPLE_QUEUE[0]], 'vidA1111111', 1), null);

  const jumpFromOther = resolveYouTubeTrackStep([SAMPLE_QUEUE[0]], 'otherVideo1', 1);
  assert.deepEqual(jumpFromOther, { item: SAMPLE_QUEUE[0], index: 0 });

  const fromUnknownForward = resolveYouTubeTrackStep(SAMPLE_QUEUE, 'unknownVid1', 1);
  assert.deepEqual(fromUnknownForward, { item: SAMPLE_QUEUE[0], index: 0 });

  const fromUnknownBack = resolveYouTubeTrackStep(SAMPLE_QUEUE, 'unknownVid1', -1);
  assert.deepEqual(fromUnknownBack, { item: SAMPLE_QUEUE[2], index: 2 });
});

test('upsertYouTubeQueueTrack updates existing items in place and prepends new items', () => {
  const updated = upsertYouTubeQueueTrack(SAMPLE_QUEUE, {
    videoId: 'vidB2222222',
    title: 'Lofi Night 2 (HD)',
    channel: 'Ch2',
  });
  assert.equal(updated.index, 1);
  assert.equal(updated.queue.length, 3);
  assert.equal(updated.queue[1].title, 'Lofi Night 2 (HD)');

  const prepended = upsertYouTubeQueueTrack(
    SAMPLE_QUEUE,
    { videoId: 'vidD4444444', title: 'New Chill Track' },
    3
  );
  assert.equal(prepended.index, 0);
  assert.equal(prepended.queue.length, 3);
  assert.equal(prepended.queue[0].videoId, 'vidD4444444');
});

test('findNextPlayableTrack skips embed-blocked video IDs cleanly', () => {
  const failed = new Set<string>(['vidA1111111', 'vidB2222222']);
  const next = findNextPlayableTrack(SAMPLE_QUEUE, 'vidA1111111', failed);
  assert.deepEqual(next, { item: SAMPLE_QUEUE[2], index: 2 });

  failed.add('vidC3333333');
  assert.equal(findNextPlayableTrack(SAMPLE_QUEUE, 'vidA1111111', failed), null);
});

test('resolveSpotifyActiveTrack does not leak track 0 videoId when another track is unresolved', () => {
  const resolved = {
    youtubeVideoId: 'track0Video',
    currentTrackIndex: 2,
    tracks: [
      { title: 'Track 1', artist: 'A', youtubeVideoId: 'track0Video' },
      { title: 'Track 2', artist: 'B', youtubeVideoId: 'track1Video' },
      { title: 'Track 3', artist: 'C' },
    ],
  };
  const active = resolveSpotifyActiveTrack(resolved);
  assert.equal(active.trackIndex, 2);
  assert.equal(active.track?.title, 'Track 3');
  assert.equal(active.videoId, null);

  const resolvedTrack2 = resolveSpotifyActiveTrack({
    ...resolved,
    currentTrackIndex: 1,
  });
  assert.equal(resolvedTrack2.videoId, 'track1Video');

  const singleNoTracks = resolveSpotifyActiveTrack({
    youtubeVideoId: 'soloVideo11',
  });
  assert.equal(singleNoTracks.videoId, 'soloVideo11');
});

test('findNextUntriedIndex wraps around and stops when all indices failed', () => {
  const failed = new Set<number>([0, 1]);
  assert.equal(findNextUntriedIndex(4, 0, failed), 2);
  failed.add(2);
  assert.equal(findNextUntriedIndex(4, 2, failed), 3);
  failed.add(3);
  assert.equal(findNextUntriedIndex(4, 3, failed), null);
  assert.equal(findNextUntriedIndex(1, 0, new Set()), null);
});
