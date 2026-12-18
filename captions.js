import { parseYouTubeId } from './sync.js';

const INSTANCES = ['https://inv.nadeko.net', 'https://vid.puffyan.us'];

function timestamp(value) {
  const m = /^(?:(\d{2,}):)?(\d{2}):(\d{2})\.(\d{3})$/.exec(value);
  if (!m || +m[2] > 59 || +m[3] > 59) return null;
  return (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000;
}

function textOfCue(text) {
  return text.replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|nbsp|quot|apos|#\d+|#x[\da-f]+);/gi, entity => {
    const named = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': ' ', '&quot;': '"', '&apos;': "'" };
    const key = entity.toLowerCase();
    if (named[key]) return named[key];
    const n = key.startsWith('&#x') ? parseInt(key.slice(3), 16) : parseInt(key.slice(2), 10);
    return Number.isInteger(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : ' ';
  }).replace(/\s+/g, ' ').trim();
}

export function parseCaptions(vtt) {
  if (typeof vtt !== 'string' || !/^WEBVTT(?:[ \t][^\n]*)?(?:\n|$)/.test(vtt.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'))) {
    throw new Error('malformed');
  }
  const blocks = vtt.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/).slice(1);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    if (/^(NOTE(?:\s|$)|STYLE(?:\s|$)|REGION(?:\s|$))/.test(lines[0])) continue;
    const i = lines[0].includes('-->') ? 0 : 1;
    const timing = /^(\S+)\s+-->\s+(\S+)(?:\s+.*)?$/.exec(lines[i] || '');
    if (!timing) continue;
    const start = timestamp(timing[1]), end = timestamp(timing[2]);
    const text = textOfCue(lines.slice(i + 1).join(' '));
    if (start !== null && end !== null && end > start && text) cues.push({ start, end, text });
  }
  if (!cues.length) throw new Error('malformed');
  return cues.sort((a, b) => a.start - b.start);
}

function words(text) {
  return text.normalize('NFKC').toLocaleLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) || [];
}

export function findCaptionMatches(cues, phrase) {
  const wanted = words(phrase);
  if (!wanted.length) return [];
  const tokens = [];
  for (const cue of cues) {
    const next = words(cue.text);
    let overlap = 0;
    if (tokens.length && cue.start < tokens[tokens.length - 1].end) {
      for (let n = Math.min(next.length, tokens.length); n > 0; n--) {
        if (next.slice(0, n).every((word, i) => word === tokens[tokens.length - n + i].word)) { overlap = n; break; }
      }
    }
    for (const word of next.slice(overlap)) tokens.push({ word, start: cue.start, end: cue.end, text: cue.text });
  }
  const matches = [];
  for (let i = 0; i <= tokens.length - wanted.length; i++) {
    if (wanted.every((word, j) => word === tokens[i + j].word)) {
      matches.push({ start: tokens[i].start, end: tokens[i + wanted.length - 1].end });
    }
  }
  return matches;
}

async function request(url, fetchImpl, timeoutMs, signal, asJson) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new Error('timeout')); }, timeoutMs);
    });
    return await Promise.race([timeout, (async () => {
      const response = await fetchImpl(url, { signal: controller.signal, redirect: 'error' });
      if (!response?.ok) throw new Error('unavailable');
      return asJson ? response.json() : response.text();
    })()]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export async function getCaptionTracks(videoId, { fetchImpl = fetch, timeoutMs = 5000, signal } = {}) {
  if (parseYouTubeId(videoId) !== videoId) throw new Error('video');
  let empty = false, timedOut = false;
  for (const origin of INSTANCES) {
    try {
      const data = await request(`${origin}/api/v1/captions/${videoId}`, fetchImpl, timeoutMs, signal, true);
      if (!Array.isArray(data?.captions)) continue;
      const tracks = data.captions.filter(t => t && typeof t.label === 'string' && t.label.trim())
        .map(t => ({ label: t.label, languageCode: typeof t.languageCode === 'string' ? t.languageCode : '' }));
      if (tracks.length) return { origin, tracks };
      empty = true;
    } catch (err) {
      if (signal?.aborted) throw new Error('aborted');
      if (err.message === 'timeout') timedOut = true;
    }
  }
  throw new Error(empty ? 'absent' : timedOut ? 'timeout' : 'unavailable');
}

export async function getCaptionCues(videoId, origin, track, { fetchImpl = fetch, timeoutMs = 5000, signal } = {}) {
  if (parseYouTubeId(videoId) !== videoId || !INSTANCES.includes(origin) || typeof track?.label !== 'string') throw new Error('unavailable');
  const query = new URLSearchParams({ label: track.label });
  const data = await request(`${origin}/api/v1/captions/${videoId}?${query}`, fetchImpl, timeoutMs, signal, false);
  return parseCaptions(data);
}
