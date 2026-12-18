import { Metronome } from './metronome.js';
import { parseTab, layoutRows, validateTab, extractSongQuery } from './parser.js';
import * as store from './store.js';
import { parseYouTubeId, effectiveBpm, barTimeSeconds, timeToBarPosition, buildYouTubeSearchQuery, youtubeSearchUrl } from './sync.js';
import { YouTubePlayer, YT_STATE, searchYouTubeVideos } from './youtube.js';
import { getCaptionTracks, getCaptionCues, findCaptionMatches } from './captions.js';

const $ = id => document.getElementById(id);
const met = new Metronome();
let currentText = '';
let currentId = null;
let currentName = '';
let currentParsed = null;
// Per-tab practice state, persisted with the tab: selected bars, named sections, loop flag.
let st = { sel: null, sections: [], loop: false, activeSection: null };
let picking = false;
let baseBpm = 90;
let speed = 1;
const defaultYt = () => ({ source: 'met', official: { id: '', offset: 0 }, backing: { id: '', offset: 0 } });
let ytCfg = defaultYt();
let validation = null;
let warnCursor = 0;

// ---- Metronome & Sync UI ----
function renderBeats() {
  $('beats').innerHTML = Array.from({ length: met.beats }, (_, i) => `<i class="${i ? '' : 'first'}"></i>`).join('');
}
function setBpm(v, save = false) {
  baseBpm = Math.max(30, Math.min(300, Math.round(v)));
  met.bpm = effectiveBpm(baseBpm, speed);
  $('bpm').textContent = baseBpm;
  $('tempo').value = Math.min(240, Math.max(30, baseBpm));
  if (save) persist();
}
function setSpeed(v, save = false) {
  speed = Number(v) || 1;
  $('speed').value = String(speed);
  met.bpm = effectiveBpm(baseBpm, speed);
  ytPlayer.setPlaybackRate(speed);
  if (save) persist();
}
function setSig(beats, save = false) {
  met.beats = Number(beats) || 4;
  if ($('sig').querySelector(`option[value="${met.beats}"]`)) $('sig').value = String(met.beats);
  renderBeats();
  if (save) persist();
}
$('tempo').oninput = e => setBpm(+e.target.value, true);
$('speed').onchange = e => setSpeed(e.target.value, true);

let ph = null;
let phProgress = 0;
let lastScrolledPh = null;
let metBarStart = null;
let syncRaf = null;
let ytPlaying = false;
let lyricPreview = false;

function paintPh() {
  document.querySelectorAll('#tab .m.ph').forEach(el => el.classList.remove('ph'));
  document.querySelectorAll('#tab .m .playhead').forEach(el => el.remove());
  if (ph === null) { lastScrolledPh = null; return; }
  const els = document.querySelectorAll(`#tab .m[data-i="${ph}"]`);
  const left = `${(Math.min(0.999, Math.max(0, phProgress)) * 100).toFixed(2)}%`;
  els.forEach(el => {
    el.classList.add('ph');
    const bar = document.createElement('span');
    bar.className = 'playhead';
    bar.style.left = left;
    el.appendChild(bar);
  });
  if (els[0] && ph !== lastScrolledPh) {
    lastScrolledPh = ph;
    els[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

function updatePlayheadPos(progress) {
  phProgress = progress;
  const left = `${(Math.min(0.999, Math.max(0, progress)) * 100).toFixed(2)}%`;
  document.querySelectorAll('#tab .m.ph .playhead').forEach(el => { el.style.left = left; });
}

function startSyncLoop() {
  if (syncRaf) return;
  const tick = () => {
    syncRaf = null;
    if (ytCfg.source === 'met') {
      if (!met.running) return;
      if (ph !== null && metBarStart !== null && met.ctx) {
        const barDur = (60 / met.bpm) * met.beats;
        updatePlayheadPos((met.ctx.currentTime - metBarStart) / barDur);
      }
      syncRaf = requestAnimationFrame(tick);
      return;
    }
    if (!ytPlaying) return;
    if (lyricPreview) {
      syncRaf = requestAnimationFrame(tick);
      return;
    }
    const track = ytCfg[ytCfg.source];
    const pos = timeToBarPosition({
      timeSec: ytPlayer.getCurrentTime(),
      bpm: baseBpm,
      beats: met.beats,
      offset: track?.offset || 0
    });
    if (st.sel) {
      if (pos.barIndex > st.sel.b) {
        if (st.loop) {
          ytPlayer.seekTo(barTimeSeconds({ bpm: baseBpm, beats: met.beats, barIndex: st.sel.a, offset: track?.offset || 0 }));
        } else {
          stopPlay();
          return;
        }
      }
    } else if (validation && validation.totalMeasures > 0 && pos.barIndex >= validation.totalMeasures) {
      stopPlay();
      return;
    }
    const nextPh = pos.beforeStart ? null : pos.barIndex;
    const beatIdx = pos.beforeStart ? -1 : Math.floor(pos.progress * met.beats);
    [...$('beats').children].forEach((el, i) => el.classList.toggle('on', i === beatIdx));
    if (nextPh !== ph) {
      ph = nextPh;
      phProgress = pos.progress;
      paintPh();
    } else if (ph !== null) {
      updatePlayheadPos(pos.progress);
    }
    syncRaf = requestAnimationFrame(tick);
  };
  syncRaf = requestAnimationFrame(tick);
}

function stopSyncLoop() {
  if (syncRaf) { cancelAnimationFrame(syncRaf); syncRaf = null; }
}

const ytPlayer = new YouTubePlayer({
  onStateChange: state => {
    if (state === YT_STATE.PLAYING) {
      ytPlaying = true;
      $('play').classList.add('on');
      $('play').textContent = '■';
      if (ytCfg.source !== 'met') startSyncLoop();
    } else if (state === YT_STATE.PAUSED || state === YT_STATE.ENDED) {
      ytPlaying = false;
      $('play').classList.remove('on');
      $('play').textContent = '▶';
      stopSyncLoop();
      if (state === YT_STATE.ENDED) { ph = null; paintPh(); renderBeats(); }
    }
  },
  onError: () => showBanner('YouTube playback unavailable.', false)
});

function stopPlay() {
  lyricPreview = false;
  met.stop();
  ytPlayer.pause();
  ytPlaying = false;
  stopSyncLoop();
  ph = null;
  phProgress = 0;
  metBarStart = null;
  paintPh();
  $('play').classList.remove('on');
  $('play').textContent = '▶';
  renderBeats();
}

$('play').addEventListener('click', () => {
  if (ytCfg.source === 'met') {
    if (met.running) return stopPlay();
    ph = null;
    phProgress = 0;
    metBarStart = null;
    met.start();
    $('play').classList.add('on');
    $('play').textContent = '■';
    startSyncLoop();
    return;
  }
  const track = ytCfg[ytCfg.source];
  if (!track?.id) {
    openYtDialog({ autoFind: true });
    return;
  }
  if (ytPlaying) return stopPlay();
  lyricPreview = false;
  if (st.sel) {
    const pos = timeToBarPosition({ timeSec: ytPlayer.getCurrentTime(), bpm: baseBpm, beats: met.beats, offset: track.offset || 0 });
    if (pos.beforeStart || pos.barIndex < st.sel.a || pos.barIndex > st.sel.b) {
      ytPlayer.seekTo(barTimeSeconds({ bpm: baseBpm, beats: met.beats, barIndex: st.sel.a, offset: track.offset || 0 }));
    }
  } else if (validation?.totalMeasures > 0) {
    const pos = timeToBarPosition({ timeSec: ytPlayer.getCurrentTime(), bpm: baseBpm, beats: met.beats, offset: track.offset || 0 });
    if (pos.barIndex >= validation.totalMeasures) ytPlayer.seekTo(track.offset || 0);
  }
  ytPlayer.setPlaybackRate(speed);
  ytPlayer.play();
});
$('bpm-down').onclick = () => setBpm(baseBpm - 1, true);
$('bpm-up').onclick = () => setBpm(baseBpm + 1, true);
$('sig').onchange = e => setSig(e.target.value, true);
$('countin').onchange = e => { met.countIn = e.target.checked; };
met.onBeat = ({ time, beat, countIn }) => {
  [...$('beats').children].forEach((el, i) => el.classList.toggle('on', i === beat));
  if (countIn || beat !== 0) return;
  let lo, hi;
  if (st.sel) { lo = st.sel.a; hi = st.sel.b; }
  else {
    const idx = [...document.querySelectorAll('#tab .m')].map(el => +el.dataset.i);
    if (!idx.length) return;
    lo = 0; hi = Math.max(...idx);
  }
  if (ph === null || ph < lo || ph > hi) ph = lo;
  else if (ph === hi) {
    if (!st.loop && st.sel) return stopPlay();
    ph = lo;
  } else ph++;
  metBarStart = time;
  phProgress = 0;
  paintPh();
};
renderBeats();

function syncSourceUi() {
  $('source').value = ytCfg.source;
  const track = ytCfg.source !== 'met' ? ytCfg[ytCfg.source] : null;
  if (track?.id) {
    $('yt-wrap').hidden = false;
    $('yt-label').textContent = ytCfg.source === 'official' ? 'Official' : 'Backing';
    ytPlayer.load(track.id, $('yt-player'));
    ytPlayer.setPlaybackRate(speed);
  } else {
    $('yt-wrap').hidden = true;
  }
}

$('source').onchange = e => {
  clearLyrics();
  stopPlay();
  ytCfg.source = e.target.value;
  if (ytCfg.source !== 'met' && !ytCfg[ytCfg.source]?.id) {
    openYtDialog({ autoFind: true });
  }
  syncSourceUi();
  persist();
};

$('yt-toggle').onclick = () => {
  const collapsed = $('yt-wrap').classList.toggle('collapsed');
  $('yt-toggle').textContent = collapsed ? 'Show video' : 'Hide video';
};

let ytQueryTabKey = '';
let ytSearchSeq = 0;

function updateYtSearchLinks() {
  const q = $('yt-query').value.trim();
  const offUrl = youtubeSearchUrl(buildYouTubeSearchQuery(q, 'official'));
  const backUrl = youtubeSearchUrl(buildYouTubeSearchQuery(q, 'backing'));
  $('yt-official-link').href = offUrl || 'https://www.youtube.com/';
  $('yt-official-link').hidden = !offUrl;
  $('yt-backing-link').href = backUrl || 'https://www.youtube.com/';
  $('yt-backing-link').hidden = !backUrl;
}

function formatDuration(sec) {
  if (!sec) return '';
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function renderYtResults(container, results, inputEl) {
  if (!results.length) {
    container.innerHTML = '<p class="yt-res-empty">No results found. Use Search YT ↗ above.</p>';
    return;
  }
  container.innerHTML = results.map(r => {
    const dur = formatDuration(r.durationSec);
    const meta = [r.channel, dur].filter(Boolean).join(' · ');
    return `<button type="button" class="yt-res-btn" data-id="${esc(r.id)}"><span class="yt-res-title">${esc(r.title)}</span>${meta ? `<span class="yt-res-meta">${esc(meta)}</span>` : ''}</button>`;
  }).join('');
  container.querySelectorAll('.yt-res-btn').forEach(btn => {
    btn.onclick = () => { inputEl.value = btn.dataset.id; };
  });
}

async function findVideos() {
  const q = $('yt-query').value.trim();
  updateYtSearchLinks();
  if (!q) return;
  const seq = ++ytSearchSeq;
  $('yt-find').disabled = true;
  $('yt-find').textContent = 'Searching…';
  $('yt-official-results').innerHTML = '<p class="yt-res-empty">Searching…</p>';
  $('yt-backing-results').innerHTML = '<p class="yt-res-empty">Searching…</p>';
  try {
    const [offRes, backRes] = await Promise.all([
      searchYouTubeVideos(buildYouTubeSearchQuery(q, 'official')),
      searchYouTubeVideos(buildYouTubeSearchQuery(q, 'backing'))
    ]);
    if (seq !== ytSearchSeq) return;
    renderYtResults($('yt-official-results'), offRes.results, $('yt-official-url'));
    renderYtResults($('yt-backing-results'), backRes.results, $('yt-backing-url'));
    if (!$('yt-official-url').value.trim() && offRes.results.length) {
      $('yt-official-url').value = offRes.results[0].id;
    }
    if (!$('yt-backing-url').value.trim() && backRes.results.length) {
      $('yt-backing-url').value = backRes.results[0].id;
    }
  } finally {
    if (seq === ytSearchSeq) {
      $('yt-find').disabled = false;
      $('yt-find').textContent = 'Find videos';
    }
  }
}

function openYtDialog({ autoFind = false } = {}) {
  $('yt-official-url').value = ytCfg.official.id || '';
  $('yt-official-off').value = ytCfg.official.offset || 0;
  $('yt-backing-url').value = ytCfg.backing.id || '';
  $('yt-backing-off').value = ytCfg.backing.offset || 0;
  const tabKey = `${currentId || ''}:${currentText}`;
  if (!$('yt-query').value.trim() || tabKey !== ytQueryTabKey) {
    ytQueryTabKey = tabKey;
    $('yt-query').value = extractSongQuery(currentParsed, currentName);
    $('yt-official-results').innerHTML = '';
    $('yt-backing-results').innerHTML = '';
  }
  updateYtSearchLinks();
  $('yt-dlg').showModal();
  if (autoFind && $('yt-query').value.trim() && !ytCfg.official.id && !ytCfg.backing.id) {
    findVideos();
  }
}

$('yt-btn').onclick = () => openYtDialog();
$('yt-query').oninput = updateYtSearchLinks;
$('yt-query').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); findVideos(); }
});
$('yt-find').onclick = findVideos;
$('yt-set-offset').onclick = () => {
  const t = Number((ytPlayer.getCurrentTime() || 0).toFixed(2));
  if (ytCfg.source === 'backing') $('yt-backing-off').value = t;
  else $('yt-official-off').value = t;
};
$('yt-dlg').addEventListener('close', () => {
  if ($('yt-dlg').returnValue !== 'ok') return;
  clearLyrics();
  const offRaw = $('yt-official-url').value.trim();
  const backRaw = $('yt-backing-url').value.trim();
  const offId = offRaw ? parseYouTubeId(offRaw) : '';
  const backId = backRaw ? parseYouTubeId(backRaw) : '';
  if ((offRaw && !offId) || (backRaw && !backId)) {
    showBanner('Invalid YouTube URL or video ID.', false);
  }
  ytCfg.official = { id: offId || '', offset: Math.max(0, Number($('yt-official-off').value) || 0) };
  ytCfg.backing = { id: backId || '', offset: Math.max(0, Number($('yt-backing-off').value) || 0) };
  if (ytCfg.source === 'met') {
    if (ytCfg.official.id) ytCfg.source = 'official';
    else if (ytCfg.backing.id) ytCfg.source = 'backing';
  }
  syncSourceUi();
  persist();
});

let lyricsSeq = 0;
let lyricsAbort = null;
let lyricsTracks = null;
let lyricsSeed = '';

function clearLyrics() {
  lyricsSeq++;
  lyricsAbort?.abort();
  lyricsAbort = null;
  lyricsTracks = null;
  $('lyrics-track-field').hidden = true;
  $('lyrics-results').replaceChildren();
  $('lyrics-status').textContent = '';
  $('lyrics-find').disabled = false;
}

function lyricError(err) {
  const messages = {
    absent: 'No captions are available for this video. You can still set the section and offset manually.',
    timeout: 'The caption service timed out. Try again later or use the manual controls.',
    malformed: 'The caption service returned unreadable captions. Use the manual controls.',
    unavailable: 'Caption services are unavailable. This does not mean the video has no captions. Use the manual controls.'
  };
  $('lyrics-status').textContent = messages[err.message] || messages.unavailable;
}

async function findLyrics(loadTracks) {
  const phrase = $('lyrics-query').value.trim();
  const source = ytCfg.source;
  const videoId = ytCfg[source]?.id;
  if (!videoId || source === 'met') {
    $('lyrics-status').textContent = 'Select and save a YouTube source first.';
    return;
  }
  if (!phrase || !/[\p{L}\p{N}]/u.test(phrase)) {
    $('lyrics-status').textContent = 'Enter a lyric phrase.';
    return;
  }
  lyricsAbort?.abort();
  const controller = new AbortController();
  lyricsAbort = controller;
  const seq = ++lyricsSeq;
  const valid = () => seq === lyricsSeq && $('lyrics-dlg').open && ytCfg.source === source && ytCfg[source]?.id === videoId && $('lyrics-query').value.trim() === phrase;
  $('lyrics-results').replaceChildren();
  $('lyrics-status').textContent = 'Searching captions…';
  $('lyrics-find').disabled = true;
  try {
    if (loadTracks || !lyricsTracks) {
      const tracks = await getCaptionTracks(videoId, { signal: controller.signal });
      if (!valid()) return;
      lyricsTracks = tracks;
      const select = $('lyrics-track');
      select.replaceChildren();
      lyricsTracks.tracks.forEach((track, i) => select.add(new Option(track.label, String(i))));
      const english = lyricsTracks.tracks.findIndex(t => /^en(?:-|$)/i.test(t.languageCode));
      select.value = String(english < 0 ? 0 : english);
      $('lyrics-track-field').hidden = false;
    }
    const cues = await getCaptionCues(videoId, lyricsTracks.origin, lyricsTracks.tracks[+$('lyrics-track').value], { signal: controller.signal });
    if (!valid()) return;
    const matches = findCaptionMatches(cues, phrase);
    $('lyrics-status').textContent = matches.length
      ? `${matches.length} caption match${matches.length === 1 ? '' : 'es'}. Timestamps are approximate.`
      : 'No matching phrase in these captions. Try another language or phrase, or use the manual controls.';
    matches.forEach(match => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'yt-res-btn';
      button.textContent = `Preview ${formatDuration(Math.floor(match.start)) || '0:00'}`;
      button.onclick = () => {
        if (!valid()) return;
        $('lyrics-dlg').close();
        met.stop();
        lyricPreview = true;
        ph = null;
        paintPh();
        renderBeats();
        ytPlayer.seekTo(match.start);
        ytPlayer.play();
        showBanner('Caption preview playing. Stop, then press Play to return to section playback.', false);
      };
      $('lyrics-results').appendChild(button);
    });
  } catch (err) {
    if (valid()) lyricError(err);
  } finally {
    if (valid()) $('lyrics-find').disabled = false;
  }
}

$('lyrics-btn').onclick = () => {
  clearLyrics();
  const search = $('yt-query').value.trim();
  if (!$('lyrics-query').value.trim() || $('lyrics-query').value === lyricsSeed) {
    $('lyrics-query').value = search;
    lyricsSeed = search;
  }
  $('lyrics-dlg').showModal();
  if (ytCfg.source === 'met' || !ytCfg[ytCfg.source]?.id) $('lyrics-status').textContent = 'Select and save a YouTube source first.';
};
$('lyrics-close').onclick = () => $('lyrics-dlg').close();
$('lyrics-dlg').addEventListener('close', clearLyrics);
$('lyrics-query').oninput = clearLyrics;
$('lyrics-query').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); findLyrics(true); }
});
$('lyrics-find').onclick = () => findLyrics(true);
$('lyrics-track').onchange = () => findLyrics(false);

// ---- Tab rendering ----
function esc(s) { return s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }

function charsPerRow() {
  const probe = document.createElement('span');
  probe.className = 'tabrow';
  probe.style.cssText = 'position:absolute;visibility:hidden;margin:0';
  probe.textContent = 'M'.repeat(100);
  document.body.appendChild(probe);
  const cw = probe.getBoundingClientRect().width / 100;
  probe.remove();
  return Math.max(10, Math.floor(($('tab').clientWidth - 12) / cw));
}

function renderValidation(v) {
  validation = v;
  warnCursor = 0;
  const badge = $('val-badge');
  if (!v || !v.totalMeasures) { badge.hidden = true; return; }
  badge.hidden = false;
  const prefix = v.meter ? `${v.meter.label} · ` : '';
  if (v.status === 'ok') {
    badge.classList.remove('warn');
    badge.textContent = `${prefix}${v.totalMeasures} bars · ✓`;
  } else {
    badge.classList.add('warn');
    badge.textContent = `${prefix}${v.issues.length} bar warning${v.issues.length > 1 ? 's' : ''}`;
  }
}

$('val-badge').onclick = () => {
  if (!validation?.issues.length) return;
  const issue = validation.issues[warnCursor % validation.issues.length];
  warnCursor++;
  const el = document.querySelector(`#tab .m[data-i="${issue.index}"]`);
  el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
};

function render(text, { isNew = false } = {}) {
  currentText = text;
  const el = $('tab');
  const parsed = parseTab(text);
  currentParsed = parsed;
  if (!parsed) {
    renderValidation(null);
    el.classList.remove('has-sel');
    el.innerHTML = `<p class="warn">Couldn't recognise a tab. Showing raw text.</p><pre class="raw">${esc(text)}</pre>`;
    return;
  }
  const v = validateTab(parsed);
  if (isNew && v.meter) setSig(v.meter.beats);
  renderValidation(v);
  const issueMap = new Map();
  for (const iss of v.issues) {
    const prev = issueMap.get(iss.index);
    issueMap.set(iss.index, prev ? `${prev}; ${iss.message}` : iss.message);
  }
  const rows = layoutRows(parsed, charsPerRow());
  el.innerHTML = rows.map(row => {
    if (row.text !== undefined) return `<pre class="tabrow text">${esc(row.text)}</pre>`;
    const names = row.names.map(n => esc(n.padEnd(1)) + '|').join('\n');
    const ms = row.measures.map(m => {
      const msg = issueMap.get(m.index);
      const cls = msg ? 'm bar-warn' : 'm';
      const title = msg ? ` title="${esc(msg)}"` : '';
      return `<span class="${cls}" data-i="${m.index}"${title}>${row.names.map((_, s) => esc((m.lines[s] || '').padEnd(m.width - 1, '-')) + '|').join('\n')}</span>`;
    }).join('');
    return `<div class="tabrow"><span class="nm">${names}</span>${ms}</div>`;
  }).join('');
  paintSel();
  paintPh();
}

let resizeTimer;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => currentText && render(currentText), 150);
});

// ---- Text size (buttons + pinch) ----
const FS_MIN = 8, FS_MAX = 28;
const clampFs = v => Math.round(Math.max(FS_MIN, Math.min(FS_MAX, v)) * 2) / 2;
let fs = clampFs(+localStorage.getItem('tt.fs') || 13);
function applyFs() { document.documentElement.style.setProperty('--fs', fs + 'px'); }
function setFs(v) {
  fs = clampFs(v);
  localStorage.setItem('tt.fs', fs);
  applyFs();
  if (currentText) render(currentText);
}
$('fs-down').onclick = () => setFs(fs - 1);
$('fs-up').onclick = () => setFs(fs + 1);
applyFs();

let pinch = null;
const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
$('tab').addEventListener('touchstart', e => {
  if (e.touches.length === 2) pinch = { d0: dist(e.touches), fs0: fs };
}, { passive: true });
$('tab').addEventListener('touchmove', e => {
  if (!pinch || e.touches.length !== 2) return;
  e.preventDefault();
  fs = clampFs(pinch.fs0 * dist(e.touches) / pinch.d0);
  applyFs();
}, { passive: false });
$('tab').addEventListener('touchend', e => {
  if (pinch && e.touches.length < 2) { pinch = null; setFs(fs); }
});

// ---- Sections and loop ----
const persist = () => {
  if (currentId && store.get(currentId)) {
    store.update(currentId, {
      sel: st.sel,
      sections: st.sections,
      loop: st.loop,
      bpm: baseBpm,
      sig: met.beats,
      speed,
      yt: ytCfg
    });
  }
};
function paintSel() {
  $('tab').classList.toggle('has-sel', !!st.sel);
  document.querySelectorAll('#tab .m').forEach(el => {
    const i = +el.dataset.i;
    el.classList.toggle('sel', !!st.sel && i >= st.sel.a && i <= st.sel.b);
    el.classList.toggle('pending', picking && !!st.sel && i === st.sel.a);
  });
  const has = !!st.sel;
  $('sec-bar').hidden = !has && !st.sections.length;
  $('sec-info').textContent = has
    ? (picking ? `Bar ${st.sel.a + 1} – tap last bar` : st.sel.a === st.sel.b ? `Bar ${st.sel.a + 1}` : `Bars ${st.sel.a + 1}–${st.sel.b + 1}`)
    : 'Tap a bar to start a section';
  $('sec-save').hidden = !has || picking;
  $('sec-clear').hidden = !has;
  $('sec-del').hidden = st.activeSection === null;
  $('loop').hidden = !has;
  $('loop').classList.toggle('on', st.loop);
  $('loop').setAttribute('aria-pressed', st.loop);
  $('sec-pick').hidden = !st.sections.length;
  $('sec-pick').innerHTML = '<option value="">Sections</option>' +
    st.sections.map((s, k) => `<option value="${k}"${st.activeSection === k ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
}
function resetState(saved) {
  st = { sel: saved?.sel || null, sections: saved?.sections || [], loop: !!saved?.loop, activeSection: null };
  picking = false;
}
$('tab').addEventListener('click', e => {
  const m = e.target.closest('.m');
  if (!m) return;
  const i = +m.dataset.i;
  if (picking) {
    st.sel = { a: Math.min(st.sel.a, i), b: Math.max(st.sel.a, i) };
    picking = false;
  } else {
    st.sel = { a: i, b: i };
    picking = true;
  }
  st.activeSection = null;
  persist();
  paintSel();
});
$('sec-clear').onclick = () => { st.sel = null; picking = false; st.activeSection = null; persist(); paintSel(); };
$('loop').onclick = () => { st.loop = !st.loop; persist(); paintSel(); };
$('sec-save').onclick = () => {
  const name = prompt('Name this section', `Bars ${st.sel.a + 1}–${st.sel.b + 1}`);
  if (name === null) return;
  st.sections.push({ name: name.trim() || 'Section', a: st.sel.a, b: st.sel.b });
  st.activeSection = st.sections.length - 1;
  persist();
  paintSel();
};
$('sec-pick').onchange = e => {
  const s = st.sections[+e.target.value];
  if (!s) { st.activeSection = null; return paintSel(); }
  st.sel = { a: s.a, b: s.b };
  st.activeSection = +e.target.value;
  picking = false;
  persist();
  paintSel();
};
$('sec-del').onclick = () => {
  const s = st.sections[st.activeSection];
  if (s && confirm(`Delete section "${s.name}"?`)) {
    st.sections.splice(st.activeSection, 1);
    st.activeSection = null;
    persist();
    paintSel();
  }
};
new ResizeObserver(() => document.documentElement.style.setProperty('--barh', $('bar').offsetHeight + 'px')).observe($('bar'));

// ---- Library ----
function loadNew(text) {
  clearLyrics();
  stopPlay();
  currentId = null;
  currentName = '';
  resetState(null);
  ytCfg = defaultYt();
  setSpeed(1);
  syncSourceUi();
  render(text, { isNew: true });
}
function openTab(tab) {
  clearLyrics();
  stopPlay();
  currentId = tab.id;
  currentName = tab.name || '';
  localStorage.setItem('tt.last', tab.id);
  resetState(tab);
  ytCfg = {
    source: tab.yt?.source || 'met',
    official: { id: tab.yt?.official?.id || '', offset: tab.yt?.official?.offset || 0 },
    backing: { id: tab.yt?.backing?.id || '', offset: tab.yt?.backing?.offset || 0 }
  };
  setSpeed(tab.speed || 1);
  setBpm(tab.bpm || 90);
  setSig(tab.sig || 4);
  syncSourceUi();
  render(tab.text);
  $('banner').hidden = true;
}
function saveCurrent() {
  if (!currentText) return showBanner('Nothing to save yet.', false);
  if (currentId && store.get(currentId)) return showBanner('Already saved.', false);
  const name = prompt('Name this tab', 'Untitled');
  if (name === null) return;
  const tab = store.add(name, currentText);
  currentId = tab.id;
  currentName = tab.name || '';
  persist();
  localStorage.setItem('tt.last', tab.id);
  showBanner('Saved.', false);
}
function renderLibrary() {
  const tabs = store.list();
  $('lib-list').innerHTML = tabs.length
    ? tabs.map(t => `<li data-id="${t.id}"><button class="open">${esc(t.name)}</button><button class="ren" aria-label="Rename">✎</button><button class="del" aria-label="Delete">🗑</button></li>`).join('')
    : '<li class="empty">No saved tabs yet.</li>';
}
$('library').onclick = () => { renderLibrary(); $('lib-dlg').showModal(); };
$('save').onclick = saveCurrent;
$('lib-close').onclick = () => $('lib-dlg').close();
$('lib-list').addEventListener('click', e => {
  const li = e.target.closest('li[data-id]');
  if (!li) return;
  const tab = store.get(li.dataset.id);
  if (!tab) return;
  if (e.target.closest('.open')) { openTab(tab); $('lib-dlg').close(); }
  else if (e.target.closest('.ren')) {
    const n = prompt('Rename tab', tab.name);
    if (n !== null) {
      store.rename(tab.id, n);
      if (currentId === tab.id) currentName = n.trim() || 'Untitled';
      renderLibrary();
    }
  } else if (e.target.closest('.del') && confirm(`Delete "${tab.name}"?`)) {
    store.remove(tab.id);
    if (currentId === tab.id) { currentId = null; localStorage.removeItem('tt.last'); }
    renderLibrary();
  }
});

// ---- Find tabs ----
$('find').addEventListener('submit', e => {
  e.preventDefault();
  const q = $('find-q').value.trim();
  if (!q) return;
  const url = 'https://www.google.com/search?q=' + encodeURIComponent(`site:guitaretab.com ${q}`);
  window.open(url, '_blank', 'noopener');
});

// ---- Paste ----
$('paste').addEventListener('click', async () => {
  met.unlock();
  try {
    const t = await navigator.clipboard.readText();
    if (t && t.trim()) return loadNew(t);
  } catch { /* fall back to dialog */ }
  $('paste-text').value = '';
  $('paste-dlg').showModal();
});
$('paste-dlg').addEventListener('close', () => {
  if ($('paste-dlg').returnValue === 'ok' && $('paste-text').value.trim()) loadNew($('paste-text').value);
});

// ---- Bookmarklet import (#t=<encoded text>) ----
function showBanner(msg, canSave) {
  $('banner-msg').textContent = msg;
  $('banner-save').hidden = !canSave;
  $('banner').hidden = false;
}
$('banner-x').onclick = () => { $('banner').hidden = true; };
$('banner-save').onclick = saveCurrent;

function importFromHash() {
  if (!location.hash.startsWith('#t=')) return;
  let text = '';
  try { text = decodeURIComponent(location.hash.slice(3)); } catch { /* malformed */ }
  history.replaceState(null, '', location.pathname + location.search);
  if (!text.trim()) {
    $('tab').innerHTML = '<p class="warn">No tab found on that page. Select the tab text and tap the bookmarklet again.</p>';
    return showBanner('Nothing found on the page.', false);
  }
  loadNew(text);
  showBanner('Tab loaded. Save it?', true);
}
importFromHash();
if (!currentText) {
  const last = store.get(localStorage.getItem('tt.last'));
  if (last) openTab(last);
}
