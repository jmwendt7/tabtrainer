import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const html = await readFile(new URL('./install.html', import.meta.url), 'utf8');
const source = html.slice(html.indexOf('function sendSongsterr(APP)'), html.indexOf('const songsterrCode'));
const meta = { songId: 1, revisionId: 2, image: 'image', tracks: [{ partId: 0, name: 'Guitar' }] };
const revision = { songId: 1, measures: [] };
let listener, sent, fetched;
const target = { postMessage: (data, origin) => { sent = { data, origin }; } };
const window = {
  open: () => target,
  addEventListener: (name, fn) => { listener = fn; },
  removeEventListener() {}
};
const sandbox = {
  window, URL, AbortSignal,
  location: { origin: 'https://www.songsterr.com' },
  document: { getElementById: () => ({ textContent: JSON.stringify({ meta: { current: meta } }) }) },
  prompt: () => '1',
  alert: message => { throw new Error(message); },
  fetch: async url => { fetched = url; return { ok: true, json: async () => revision }; },
  setTimeout() {}
};
runInNewContext(`${source}\nsendSongsterr('https://example.com/trainer/');`, sandbox);
listener({ origin: 'https://example.com', source: target, data: { type: 'tabtrainer-ready' } });
await new Promise(resolve => setImmediate(resolve));
assert.equal(fetched, 'https://dqsljvtekg760.cloudfront.net/1/2/image/0.json');
assert.equal(sent.origin, 'https://example.com');
assert.equal(sent.data.type, 'tabtrainer-songsterr');
assert.equal(sent.data.track.name, 'Guitar');
assert.equal(sent.data.revision, revision);
console.log('bookmarklet ok');
