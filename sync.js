const ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function parseYouTubeId(input) {
  if (typeof input !== 'string') return null;
  const raw = input.trim();
  if (!raw) return null;
  if (ID_RE.test(raw)) return raw;
  let url;
  try {
    url = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '');
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0] || '';
    return ID_RE.test(id) ? id : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const v = url.searchParams.get('v');
    if (v && ID_RE.test(v)) return v;
    const parts = url.pathname.split('/').filter(Boolean);
    if ((parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') && ID_RE.test(parts[1] || '')) {
      return parts[1];
    }
  }
  return null;
}

export function effectiveBpm(bpm, speed) {
  return Math.max(15, Math.round(bpm * speed));
}

export function barTimeSeconds({ bpm, beats, barIndex, offset = 0 }) {
  return offset + barIndex * (60 / bpm) * beats;
}

export function timeToBarPosition({ timeSec, bpm, beats, offset = 0 }) {
  if (!(bpm > 0 && beats > 0)) return { barIndex: 0, progress: 0, beforeStart: true };
  if (timeSec < offset) return { barIndex: 0, progress: 0, beforeStart: true };
  const barDur = (60 / bpm) * beats;
  const exact = (timeSec - offset) / barDur;
  const barIndex = Math.floor(exact);
  const progress = Math.min(0.999999, Math.max(0, exact - barIndex));
  return { barIndex, progress, beforeStart: false };
}

export function buildYouTubeSearchQuery(songQuery, kind) {
  const q = typeof songQuery === 'string' ? songQuery.trim() : '';
  if (!q) return '';
  if (kind === 'official') return `${q} official music video`;
  if (kind === 'backing') return `${q} guitar backing track`;
  return q;
}

export function youtubeSearchUrl(query) {
  const q = typeof query === 'string' ? query.trim() : '';
  return q ? `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}` : '';
}
