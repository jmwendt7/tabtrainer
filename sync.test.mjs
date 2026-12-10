import assert from 'node:assert';
import {
  parseYouTubeId,
  effectiveBpm,
  barTimeSeconds,
  timeToBarPosition,
  buildYouTubeSearchQuery,
  youtubeSearchUrl
} from './sync.js';

// parseYouTubeId
assert.equal(parseYouTubeId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
assert.equal(parseYouTubeId('  dQw4w9WgXcQ  '), 'dQw4w9WgXcQ');
assert.equal(parseYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s'), 'dQw4w9WgXcQ');
assert.equal(parseYouTubeId('https://m.youtube.com/watch?v=abc_123-XYZ'), 'abc_123-XYZ');
assert.equal(parseYouTubeId('https://youtu.be/dQw4w9WgXcQ?si=test'), 'dQw4w9WgXcQ');
assert.equal(parseYouTubeId('https://www.youtube.com/embed/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
assert.equal(parseYouTubeId('https://youtube.com/shorts/dQw4w9WgXcQ?feature=share'), 'dQw4w9WgXcQ');
assert.equal(parseYouTubeId('https://vimeo.com/123456789'), null);
assert.equal(parseYouTubeId('too-short'), null);
assert.equal(parseYouTubeId(''), null);
assert.equal(parseYouTubeId(null), null);

// effectiveBpm
assert.equal(effectiveBpm(120, 1), 120);
assert.equal(effectiveBpm(120, 0.75), 90);
assert.equal(effectiveBpm(100, 0.65), 65);
assert.equal(effectiveBpm(20, 0.5), 15);

// barTimeSeconds
assert.equal(barTimeSeconds({ bpm: 120, beats: 4, barIndex: 0 }), 0);
assert.equal(barTimeSeconds({ bpm: 120, beats: 4, barIndex: 2 }), 4);
assert.equal(barTimeSeconds({ bpm: 120, beats: 4, barIndex: 1, offset: 5.5 }), 7.5);
assert.equal(barTimeSeconds({ bpm: 60, beats: 3, barIndex: 2, offset: 1 }), 7);

// timeToBarPosition
assert.deepEqual(timeToBarPosition({ timeSec: 2, bpm: 120, beats: 4, offset: 5 }), { barIndex: 0, progress: 0, beforeStart: true });
assert.deepEqual(timeToBarPosition({ timeSec: 5, bpm: 120, beats: 4, offset: 5 }), { barIndex: 0, progress: 0, beforeStart: false });
const mid = timeToBarPosition({ timeSec: 6, bpm: 120, beats: 4, offset: 5 });
assert.equal(mid.barIndex, 0);
assert.equal(mid.beforeStart, false);
assert.ok(Math.abs(mid.progress - 0.5) < 1e-6);

const bar2 = timeToBarPosition({ timeSec: 9.5, bpm: 120, beats: 4, offset: 5 });
assert.equal(bar2.barIndex, 2);
assert.equal(bar2.beforeStart, false);
assert.ok(bar2.progress >= 0 && bar2.progress < 1);
assert.ok(Math.abs(bar2.progress - 0.25) < 1e-6);

// buildYouTubeSearchQuery
assert.equal(buildYouTubeSearchQuery('Nirvana - Come As You Are', 'official'), 'Nirvana - Come As You Are official music video');
assert.equal(buildYouTubeSearchQuery('  Nirvana - Come As You Are  ', 'backing'), 'Nirvana - Come As You Are guitar backing track');
assert.equal(buildYouTubeSearchQuery('   ', 'official'), '');
assert.equal(buildYouTubeSearchQuery('', 'backing'), '');
assert.equal(buildYouTubeSearchQuery(null, 'official'), '');

// youtubeSearchUrl
assert.equal(
  youtubeSearchUrl('Nirvana - Come As You Are official music video'),
  'https://www.youtube.com/results?search_query=Nirvana%20-%20Come%20As%20You%20Are%20official%20music%20video'
);
assert.equal(youtubeSearchUrl('  '), '');

console.log('sync ok');
