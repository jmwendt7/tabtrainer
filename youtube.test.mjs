import assert from 'node:assert';
import { searchYouTubeVideos } from './youtube.js';

// Blank query
assert.deepEqual(await searchYouTubeVideos('   '), { results: [], searchUrl: '' });

// Piped normalization (caps at 5, skips invalid IDs)
{
  const items = [
    { url: '/watch?v=dQw4w9WgXcQ', title: 'Official Video', uploaderName: 'ArtistVEVO', duration: 213 },
    { url: '/playlist?list=PL123', title: 'Playlist to skip', uploaderName: 'Someone', duration: 100 },
    { id: 'abc_123-XYZ', title: 'Live Version', uploaderName: 'Artist', duration: 250 },
    { url: '/watch?v=dQw4w9WgXcQ', title: 'Duplicate ID', uploaderName: 'Dup', duration: 10 },
    { url: '/watch?v=11111111111', title: 'V3', uploaderName: 'C3', duration: 30 },
    { url: '/watch?v=22222222222', title: 'V4', uploaderName: 'C4', duration: 40 },
    { url: '/watch?v=33333333333', title: 'V5', uploaderName: 'C5', duration: 50 },
    { url: '/watch?v=44444444444', title: 'V6 should be trimmed', uploaderName: 'C6', duration: 60 }
  ];
  const calls = [];
  const out = await searchYouTubeVideos('Rick Astley', {
    fetchImpl: async url => {
      calls.push(url);
      return { ok: true, json: async () => ({ items }) };
    }
  });
  assert.equal(calls.length, 1);
  assert.ok(calls[0].startsWith('https://pipedapi.kavin.rocks/search?'));
  assert.equal(out.searchUrl, 'https://www.youtube.com/results?search_query=Rick%20Astley');
  assert.equal(out.results.length, 5);
  assert.deepEqual(out.results[0], {
    id: 'dQw4w9WgXcQ',
    title: 'Official Video',
    channel: 'ArtistVEVO',
    durationSec: 213
  });
  assert.deepEqual(out.results[1], {
    id: 'abc_123-XYZ',
    title: 'Live Version',
    channel: 'Artist',
    durationSec: 250
  });
}

// Invidious fallback normalization when Piped fails
{
  const calls = [];
  const out = await searchYouTubeVideos('Come As You Are', {
    fetchImpl: async url => {
      calls.push(url);
      if (url.includes('pipedapi')) throw new Error('CORS blocked');
      return {
        ok: true,
        json: async () => [
          { videoId: 'vabnZ9-ex7o', title: 'Nirvana - Come As You Are', author: 'NirvanaVEVO', lengthSeconds: 224 }
        ]
      };
    }
  });
  assert.equal(calls.length, 2);
  assert.ok(calls[1].startsWith('https://inv.nadeko.net/api/v1/search?'));
  assert.deepEqual(out.results, [
    { id: 'vabnZ9-ex7o', title: 'Nirvana - Come As You Are', channel: 'NirvanaVEVO', durationSec: 224 }
  ]);
}

// Graceful empty fallback when all endpoints fail
{
  const calls = [];
  const out = await searchYouTubeVideos('Wish You Were Here', {
    fetchImpl: async url => {
      calls.push(url);
      return { ok: false, status: 503 };
    }
  });
  assert.equal(calls.length, 3);
  assert.deepEqual(out, {
    results: [],
    searchUrl: 'https://www.youtube.com/results?search_query=Wish%20You%20Were%20Here'
  });
}

console.log('youtube ok');
