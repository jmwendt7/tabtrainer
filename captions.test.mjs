import assert from 'node:assert/strict';
import { parseCaptions, findCaptionMatches, getCaptionTracks, getCaptionCues } from './captions.js';

const vtt = `WEBVTT

NOTE ignored
metadata

cue 1
00:00:01.250 --> 00:00:03.000 align:start
<v Singer>Hello, <00:00:01.500><b>from</b>
the &amp; other</v>

00:00:02.800 --> 00:00:05.000
the &amp; other side!

00:00:07.000 --> 00:00:08.000
Hello from the

00:00:08.000 --> 00:00:09.000
other side
`;
const cues = parseCaptions(vtt);
assert.deepEqual(cues[0], { start: 1.25, end: 3, text: 'Hello, from the & other' });
assert.deepEqual(findCaptionMatches(cues, 'HELLO from the other side'), [
  { start: 1.25, end: 5 }, { start: 7, end: 9 }
]);
assert.deepEqual(findCaptionMatches(cues, '!!!'), []);
assert.deepEqual(findCaptionMatches(cues, 'not here'), []);
assert.deepEqual(findCaptionMatches(parseCaptions(`WEBVTT

01:02:03.123 --> 01:02:04.456
こんにちは 世界
`), 'こんにちは、世界'), [{ start: 3723.123, end: 3724.456 }]);
assert.throws(() => parseCaptions('not WebVTT'), /malformed/);
assert.throws(() => parseCaptions('WEBVTT\n\n00:99:00.000 --> 00:99:01.000\nbad'), /malformed/);

const id = 'dQw4w9WgXcQ';
const calls = [];
const mock = async (url, opts) => {
  calls.push({ url, opts });
  if (calls.length === 1) throw new Error('network');
  if (!url.includes('?')) return { ok: true, json: async () => ({ captions: [
    { label: 'English (auto-generated)', languageCode: 'en', url: 'https://evil.example/steal' },
    { label: 'Español', languageCode: 'es' }
  ] }) };
  return { ok: true, text: async () => vtt };
};
const tracks = await getCaptionTracks(id, { fetchImpl: mock });
assert.equal(tracks.origin, 'https://vid.puffyan.us');
assert.equal(tracks.tracks.length, 2);
assert.equal((await getCaptionCues(id, tracks.origin, tracks.tracks[0], { fetchImpl: mock })).length, 4);
assert.ok(calls[2].url.startsWith(`https://vid.puffyan.us/api/v1/captions/${id}?label=`));
assert.ok(!calls.some(call => call.url.includes('evil.example')));
assert.ok(calls.every(call => call.opts.redirect === 'error'));
await assert.rejects(getCaptionCues(id, 'https://evil.example', tracks.tracks[0], { fetchImpl: mock }), /unavailable/);
await assert.rejects(getCaptionTracks('bad', { fetchImpl: mock }), /video/);
await assert.rejects(getCaptionTracks(id, { fetchImpl: async () => ({ ok: false }) }), /unavailable/);
await assert.rejects(getCaptionTracks(id, { fetchImpl: async () => ({ ok: true, json: async () => ({ captions: [] }) }) }), /absent/);
await assert.rejects(getCaptionTracks(id, { timeoutMs: 5, fetchImpl: () => new Promise(() => {}) }), /timeout/);
await assert.rejects(getCaptionCues(id, tracks.origin, tracks.tracks[0], { fetchImpl: async () => ({ ok: true, text: async () => '<html>error</html>' }) }), /malformed/);
console.log('captions ok');
