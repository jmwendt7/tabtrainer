import { Metronome } from './metronome.js';
import { parseTab, layoutRows } from './parser.js';
import { importSongsterr, scoreCards } from './score.js';
import { ScorePlayer } from './score-player.js';
import * as store from './store.js';

const $ = id => document.getElementById(id);
const met = new Metronome();
const player = new ScorePlayer(met);
let currentText = '';
let currentScore = null;
let scoreView = localStorage.getItem('tt.scoreView') || 'text';
if (!['grid', 'beats', 'text'].includes(scoreView)) scoreView = 'text';
let scoreSpeed = Math.max(1, Math.min(100, Math.round(Number(localStorage.getItem('tt.speedPercent')) || 100)));
let currentId = null;
// Per-tab practice state, persisted with the tab: selected bars, named sections, loop flag.
let st = { sel: null, sections: [], loop: false, activeSection: null };
let picking = false;

// ---- Metronome UI ----
function renderBeats() {
  $('beats').innerHTML = Array.from({ length: met.beats }, (_, i) => `<i class="${i ? '' : 'first'}"></i>`).join('');
}
function setBpm(v) {
  met.bpm = Math.max(30, Math.min(300, Math.round(v)));
  $('bpm').textContent = met.bpm;
  $('tempo').value = met.bpm;
}
function scoreBaseTempo(score = currentScore) {
  return score?.tempos.find(t => t.measure === 0 && t.position === 0)?.bpm || 90;
}
function setScoreSpeed(value) {
  scoreSpeed = Math.max(1, Math.min(100, Math.round(value)));
  localStorage.setItem('tt.speedPercent', scoreSpeed);
  player.speedRatio = scoreSpeed / 100;
  met.bpm = scoreBaseTempo() * player.speedRatio;
  $('bpm').textContent = Number.isInteger(met.bpm) ? String(met.bpm) : met.bpm.toFixed(1);
  $('tempo').value = scoreSpeed;
  $('speed-percent').textContent = `${scoreSpeed}%`;
}
function setTempoMode(isScore) {
  $('speed-percent').hidden = !isScore;
  $('score-speed-label').hidden = !isScore;
  $('tempo').min = isScore ? '1' : '30';
  $('tempo').max = isScore ? '100' : '240';
  $('tempo').step = '1';
  $('tempo').setAttribute('aria-label', isScore ? 'Playback speed percentage' : 'Tempo');
}
$('tempo').oninput = e => currentScore ? setScoreSpeed(+e.target.value) : setBpm(+e.target.value);
let ph = null; // bar the playhead is on
let phColumn = null;
let visibleMeasure = null;
function paintPh() {
  document.querySelectorAll('#tab .m.ph').forEach(el => el.classList.remove('ph'));
  document.querySelectorAll('#tab .playing-column').forEach(el => el.classList.remove('playing-column'));
  if (ph === null) { visibleMeasure = null; return; }
  const els = document.querySelectorAll(`#tab .m[data-i="${ph}"]`);
  els.forEach(el => el.classList.add('ph'));
  let cursor = null;
  if (currentScore && phColumn !== null) {
    const active = document.querySelectorAll(`#tab .m[data-i="${ph}"] [data-column="${phColumn}"]`);
    active.forEach(el => el.classList.add('playing-column'));
    cursor = active[0];
  }
  const measure = cursor?.closest('.m') || els[0];
  if (measure && measure !== visibleMeasure) {
    visibleMeasure = measure;
    measure.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
  }
  const scroller = cursor?.closest('.score-scroll, .tabrow');
  if (scroller) {
    const bounds = scroller.getBoundingClientRect(), pos = cursor.getBoundingClientRect();
    if (pos.left < bounds.left + 35) scroller.scrollLeft += pos.left - bounds.left - 35;
    else if (pos.right > bounds.right - 10) scroller.scrollLeft += pos.right - bounds.right + 10;
  }
}
function stopPlay() {
  met.stop();
  player.stop();
  ph = null;
  phColumn = null;
  paintPh();
  $('play').classList.remove('on');
  $('play').textContent = '▶';
  renderBeats();
}
$('play').addEventListener('click', () => {
  if (met.running || player.running) return stopPlay();
  ph = null;
  phColumn = null;
  if (currentScore) {
    const first = st.sel?.a ?? 0;
    const last = st.sel?.b ?? currentScore.measures.length - 1;
    met.beats = currentScore.measures[first].signature[0];
    renderBeats();
    player.start(currentScore, first, last, !!st.sel && st.loop);
  } else met.start();
  $('play').classList.add('on');
  $('play').textContent = '■';
});
$('bpm-down').onclick = () => currentScore ? setScoreSpeed(scoreSpeed - 1) : setBpm(met.bpm - 1);
$('bpm-up').onclick = () => currentScore ? setScoreSpeed(scoreSpeed + 1) : setBpm(met.bpm + 1);
$('sig').onchange = e => { met.beats = +e.target.value; renderBeats(); };
$('countin').onchange = e => { met.countIn = e.target.checked; };
$('click').onchange = e => { player.click = e.target.checked; };
met.onBeat = ({ beat, countIn }) => {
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
  paintPh();
};
player.onBeat = ({ bar, beat, countIn }) => {
  if (!countIn) {
    const beats = currentScore.measures[bar].signature[0];
    if (met.beats !== beats) { met.beats = beats; renderBeats(); }
  }
  [...$('beats').children].forEach((el, i) => el.classList.toggle('on', i === beat));
};
player.onPosition = ({ bar, column }) => {
  ph = bar;
  phColumn = column;
  paintPh();
};
player.onEnd = stopPlay;
renderBeats();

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

function scoreHeader(score) {
  return `<header class="score-header"><h1>${esc(score.title)}</h1>
    <p>Tap two bars to select a section</p>
    <div class="view-picker" role="group" aria-label="Score view">
      ${[['grid', 'String grid'], ['beats', 'Beat cards'], ['text', 'Text tab']].map(([value, label]) =>
        `<button type="button" data-view="${value}" aria-pressed="${scoreView === value}">${label}</button>`).join('')}
    </div>
    <details class="score-help"><summary>Notation guide</summary>
      <p>Rhythm is a fraction of a whole note; R means rest. h/p = hammer-on/pull-off, / or \\ = slide, b = bend in whole steps (0.5 is a half step), ~ = tie.</p>
    </details></header>`;
}

function rhythmLabel(rhythm) {
  return rhythm ? `${rhythm.rest ? 'R ' : ''}${esc(rhythm.value)}` : '';
}

function noteMarkup(notes) {
  return notes.map(note => `<span class="score-note"><span class="score-fret">${note.fret}</span>${note.technique ? `<span class="score-tech">${esc(note.technique)}</span>` : ''}</span>`).join('<span class="note-separator">/</span>');
}

function renderScore(score) {
  const cards = scoreCards(score);
  const body = cards.map(card => {
    const rhythmRows = Array.from({ length: card.voices }, (_, voice) =>
      `<div class="score-lane rhythm-lane"><span class="lane-name">${card.voices > 1 ? `R${voice + 1}` : 'R'}</span>${card.columns.map((col, column) =>
        `<span class="score-cell rhythm-cell" data-column="${column}">${rhythmLabel(col.rhythms[voice])}</span>`).join('')}</div>`).join('');
    const strings = card.strings.map((name, string) =>
      `<div class="score-lane string-lane"><span class="lane-name">${esc(name)}</span>${card.columns.map((col, column) =>
        `<span class="score-cell string-cell" data-column="${column}">${noteMarkup(col.notes[string])}</span>`).join('')}</div>`).join('');
    const beats = card.columns.map((col, column) => {
      const rhythms = col.rhythms.map((r, i) => r ? `${card.voices > 1 ? `V${i + 1} ` : ''}${rhythmLabel(r)}` : '').filter(Boolean);
      const notes = col.notes.map((notes, i) => notes.length
        ? `<div class="beat-note"><span class="beat-string">${esc(card.strings[i])}</span>${noteMarkup(notes)}</div>` : '').join('');
      return `<div class="beat-card" data-column="${column}"><span class="beat-rhythm">${rhythms.join(' · ') || '—'}</span><div class="beat-notes">${notes || '<span class="beat-rest">Rest</span>'}</div></div>`;
    }).join('');
    const content = !card.columns.length
      ? '<div class="empty-bar">Full-bar rest</div>'
      : scoreView === 'grid'
      ? `<div class="score-scroll"><div class="score-grid" style="--cols:${Math.max(1, card.columns.length)}">${rhythmRows}${strings}</div></div>`
      : `<div class="score-scroll"><div class="beat-list">${beats}</div></div>`;
    return `<section class="score-measure m" data-i="${card.index}" tabindex="0" role="button" aria-label="Select bar ${card.index + 1}">
      <div class="measure-heading"><span>Bar ${card.index + 1}</span><span class="measure-hint"></span></div>${content}</section>`;
  }).join('');
  return scoreHeader(score) + `<div class="score-measures">${body}</div>`;
}

function textScore(score) {
  const cards = scoreCards(score);
  const voices = Math.max(1, ...cards.map(card => card.voices));
  const names = [...Array.from({ length: voices }, (_, i) => `R${i + 1}`), ...(cards[0]?.strings || [])];
  const positions = [];
  const measures = cards.map(card => {
    const lines = names.map(() => '');
    const anchors = [];
    for (const [index, column] of card.columns.entries()) {
      anchors.push({ column: index, offset: lines[0].length });
      const labels = [
        ...Array.from({ length: voices }, (_, i) => column.rhythms[i] ? `${column.rhythms[i].rest ? 'r' : ''}${column.rhythms[i].value}` : ''),
        ...column.notes.map(notes => notes.map(note => `${note.fret}${note.technique}`).join('/'))
      ];
      const width = Math.max(2, ...labels.map(s => s.length + 1));
      labels.forEach((label, i) => { lines[i] += label.padEnd(width, '-'); });
    }
    positions.push(anchors);
    return lines.map(line => line || '--');
  });
  return { blocks: [{ type: 'tab', names, measures, positions }] };
}

function render(text) {
  currentText = text;
  const el = $('tab');
  if (currentScore && scoreView !== 'text') {
    el.innerHTML = renderScore(currentScore);
    el.querySelectorAll('.score-measure').forEach(measure => {
      const scroller = measure.querySelector('.score-scroll');
      if (scroller && scroller.scrollWidth > scroller.clientWidth + 1) {
        measure.querySelector('.measure-hint').textContent = 'Swipe to see notes →';
      }
    });
    paintSel();
    paintPh();
    return;
  }
  const parsed = currentScore ? textScore(currentScore) : parseTab(text);
  if (!parsed) {
    el.innerHTML = `<p class="warn">Couldn't recognise a tab. Showing raw text.</p><pre class="raw">${esc(text)}</pre>`;
    return;
  }
  const rows = layoutRows(parsed, charsPerRow());
  el.innerHTML = (currentScore ? scoreHeader(currentScore) : '') + rows.map(row => {
    if (row.text !== undefined) return `<pre class="tabrow text">${esc(row.text)}</pre>`;
    const nameWidth = Math.max(...row.names.map(n => n.length));
    const names = row.names.map(n => esc(n.padEnd(nameWidth)) + '|').join('\n');
    const ms = row.measures.map(m =>
      `<span class="m" data-i="${m.index}">${row.names.map((_, s) => esc((m.lines[s] || '').padEnd(m.width - 1, '-')) + '|').join('\n')}${(m.positions || []).map(p => `<span class="text-playhead" data-column="${p.column}" style="left:${p.offset}ch"></span>`).join('')}</span>`).join('');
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
  if (currentId && store.get(currentId)) store.update(currentId, { sel: st.sel, sections: st.sections, loop: st.loop });
};
function paintSel() {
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
  const view = e.target.closest('[data-view]');
  if (view) {
    scoreView = view.dataset.view;
    localStorage.setItem('tt.scoreView', scoreView);
    render(currentText);
    return;
  }
  const m = e.target.closest('.m');
  if (!m) return;
  if (player.running) stopPlay();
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
$('tab').addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.score-measure')) {
    e.preventDefault();
    e.target.click();
  }
});
$('sec-clear').onclick = () => { if (player.running) stopPlay(); st.sel = null; picking = false; st.activeSection = null; persist(); paintSel(); };
$('loop').onclick = () => { if (player.running) stopPlay(); st.loop = !st.loop; persist(); paintSel(); };
$('sec-save').onclick = () => {
  const name = prompt('Name this section', `Bars ${st.sel.a + 1}–${st.sel.b + 1}`);
  if (name === null) return;
  st.sections.push({ name: name.trim() || 'Section', a: st.sel.a, b: st.sel.b });
  st.activeSection = st.sections.length - 1;
  persist();
  paintSel();
};
$('sec-pick').onchange = e => {
  if (player.running) stopPlay();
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
  stopPlay();
  currentId = null;
  currentScore = null;
  player.speedRatio = 1;
  setTempoMode(false);
  $('score-click').hidden = true;
  $('sig').disabled = false;
  met.beats = +$('sig').value;
  setBpm(met.bpm);
  renderBeats();
  resetState(null);
  render(text);
}
function loadScore(score) {
  stopPlay();
  currentId = null;
  currentScore = score;
  $('score-click').hidden = false;
  setTempoMode(true);
  $('sig').disabled = true;
  met.beats = score.measures[0].signature[0];
  setScoreSpeed(scoreSpeed);
  renderBeats();
  resetState(null);
  render(score.title);
}
function openTab(tab) {
  stopPlay();
  currentId = tab.id;
  localStorage.setItem('tt.last', tab.id);
  currentScore = tab.score || null;
  setTempoMode(!!currentScore);
  $('score-click').hidden = !currentScore;
  $('sig').disabled = !!currentScore;
  met.beats = currentScore ? currentScore.measures[0].signature[0] : +$('sig').value;
  if (currentScore) setScoreSpeed(scoreSpeed);
  else { player.speedRatio = 1; setBpm(met.bpm); }
  renderBeats();
  resetState(tab);
  render(tab.text);
  $('banner').hidden = true;
}
function saveCurrent() {
  if (!currentText) return showBanner('Nothing to save yet.', false);
  if (currentId && store.get(currentId)) return showBanner('Already saved.', false);
  const name = prompt('Name this tab', currentScore?.title || 'Untitled');
  if (name === null) return;
  let tab;
  try { tab = store.add(name, currentText, currentScore); }
  catch (error) { return showBanner(`Could not save tab: ${error.message}`, false); }
  currentId = tab.id;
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
    if (n !== null) { store.rename(tab.id, n); renderLibrary(); }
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
if (location.hash === '#songsterr-import' && window.opener) {
  const songsterrOrigins = ['https://www.songsterr.com', 'https://songsterr.com'];
  let received = false;
  const announce = () => songsterrOrigins.forEach(origin => window.opener.postMessage({ type: 'tabtrainer-ready' }, origin));
  const timer = setInterval(announce, 500);
  addEventListener('message', e => {
    if (received || e.source !== window.opener || !songsterrOrigins.includes(e.origin) ||
        !['tabtrainer-songsterr', 'tabtrainer-songsterr-error'].includes(e.data?.type)) return;
    received = true;
    clearInterval(timer);
    history.replaceState(null, '', location.pathname + location.search);
    if (e.data.type === 'tabtrainer-songsterr-error') {
      showBanner(`Import failed: ${e.data.message}`, false);
      return;
    }
    try {
      const score = importSongsterr(e.data.meta, e.data.track, e.data.revision);
      loadScore(score);
      showBanner(['Songsterr track loaded. Save it?', ...score.warnings].join(' '), true);
    } catch (error) {
      showBanner(`Import failed: ${error.message}`, false);
    }
  });
  announce();
}
if (!currentText) {
  const last = store.get(localStorage.getItem('tt.last'));
  if (last) openTab(last);
}
