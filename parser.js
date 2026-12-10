// Parses ASCII tab text into ordered blocks so nothing in the paste is dropped:
//   { type: 'text', lines } for headers/chords/lyrics
//   { type: 'tab', names, measures: [[line per string]...] } for string groups
// Returns null when no tab block is found.
// Bar-less line like "e-----0---3---": a string name followed by mostly tab characters.
const BARLESS = /^\s*(?:\[[^\]]*\])?\s*[A-Ga-g][#b]?\s*-[-0-9hpbrsx/\\~^()<>.*\s]*$/;

function isBarless(line) {
  return BARLESS.test(line) && (line.match(/-/g) || []).length >= 8;
}

// A tab line: short string-name prefix (may include markup like [tab]), a bar, then mostly dashes/fret numbers.
function isTabLine(line) {
  const i = line.search(/[|:]/);
  if (i < 0 || i > 12) return isBarless(line);
  const body = line.slice(i);
  const dashes = (body.match(/-/g) || []).length;
  return dashes >= 3 && (body.match(/[-0-9|]/g) || []).length >= body.trim().length * 0.5;
}

function splitLine(line) {
  const i = line.search(/[|:]/);
  if (i < 0 || i > 12) {
    const m = line.replace(/\[[^\]]*\]/g, '').match(/^\s*([A-Ga-g][#b]?)\s*(.*)$/);
    return { name: m[1], measures: [m[2].trimEnd()] };
  }
  const name = (line.slice(0, i).replace(/\[[^\]]*\]/g, '').trim().match(/[A-Ga-g][#b]?/) || [''])[0];
  const body = line.slice(i).replace(/^[|:]+/, '').replace(/[|\s]+$/, '');
  return { name, measures: body.split(/\|+/) };
}

// Numbered strings ("1---0---", 1 = high e, 6 = low E): rewrite to "e|---0---|".
// Blank lines inside a string group are allowed; trailing notes become text lines.
const NUMBERED = /^\s*([1-6])\s*(-[-0-9hpbrsx/\\~^()<>.*]*)(?:\s{2,}(\S.*))?\s*$/;
const STRING_NAMES = ['e', 'B', 'G', 'D', 'A', 'E'];

function normalizeNumbered(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = NUMBERED.exec(lines[i]);
    if (!m) { out.push(lines[i]); continue; }
    const group = [];
    const notes = [];
    let prev = 0;
    let j = i;
    while (j < lines.length) {
      let k = j;
      while (k < lines.length && !lines[k].trim()) k++;
      const mm = k < lines.length && NUMBERED.exec(lines[k]);
      if (!mm || +mm[1] <= prev || (k > j && prev === 0)) break;
      prev = +mm[1];
      group.push(`${STRING_NAMES[prev - 1]}|${mm[2].trimEnd()}|`);
      if (mm[3]) notes.push(mm[3].trim());
      j = k + 1;
      if (prev === 6) break;
    }
    out.push(...group, ...notes);
    i = j - 1;
  }
  return out;
}

export function parseTab(text) {
  const lines = normalizeNumbered(String(text || '').replace(/\r/g, '').split('\n'));
  const blocks = [];
  let group = [];
  let plain = [];
  const flushText = () => {
    while (plain.length && !plain[plain.length - 1].trim()) plain.pop();
    while (plain.length && !plain[0].trim()) plain.shift();
    if (plain.length) blocks.push({ type: 'text', lines: plain });
    plain = [];
  };
  const flushTab = () => {
    if (group.length >= 2 && group.length <= 12) {
      flushText();
      const parsed = group.map(splitLine);
      const count = Math.max(...parsed.map(p => p.measures.length));
      const measures = [];
      for (let i = 0; i < count; i++) measures.push(parsed.map(p => p.measures[i] || ''));
      blocks.push({ type: 'tab', names: parsed.map(p => p.name), measures });
    } else {
      plain.push(...group);
    }
    group = [];
  };
  for (const line of lines) {
    if (isTabLine(line)) group.push(line);
    else { flushTab(); plain.push(line); }
  }
  flushTab();
  flushText();
  return blocks.some(b => b.type === 'tab') ? { blocks } : null;
}

// Split a measure wider than limit at a column where every string is a dash/space.
function chunkMeasure(lines, limit) {
  const width = Math.max(...lines.map(l => l.length));
  if (width <= limit) return [lines];
  const chunks = [];
  let start = 0;
  while (width - start > limit) {
    let cut = start + limit;
    while (cut > start + 1 && !lines.every(l => (l[cut] || '-') === '-' || l[cut] === ' ')) cut--;
    if (cut <= start + 1) cut = start + limit;
    chunks.push(lines.map(l => l.slice(start, cut)));
    start = cut;
  }
  chunks.push(lines.map(l => l.slice(start)));
  return chunks;
}

// Flatten measures across systems and wrap into rows fitting maxChars.
export function layoutRows(parsed, maxChars) {
  const rows = [];
  let measureIndex = 0;
  for (const sys of parsed.blocks) {
    if (sys.type === 'text') { rows.push({ text: sys.lines.join('\n') }); continue; }
    let row = null;
    for (const whole of sys.measures) {
      const index = measureIndex++; // logical measure; chunks of an over-wide one share it
      for (const m of chunkMeasure(whole, maxChars - 3)) {
        const w = Math.max(...m.map(s => s.length)) + 1;
        if (!row || row.width + w > maxChars) {
          row = { names: sys.names, measures: [], width: 2 };
          rows.push(row);
        }
        row.measures.push({ index, lines: m, width: w });
        row.width += w;
      }
    }
  }
  return rows;
}

const METER_RE = /(?<![/\d])(2|3|4|5|6|7|9|12)\/(2|4|8|16)(?![/\d])/;

export function extractMeter(blocks) {
  if (!Array.isArray(blocks)) return null;
  for (const b of blocks) {
    if (b.type !== 'text' || !Array.isArray(b.lines)) continue;
    for (const line of b.lines) {
      const m = METER_RE.exec(line);
      if (m) {
        const beats = Number(m[1]);
        const unit = Number(m[2]);
        return { beats, unit, label: `${beats}/${unit}` };
      }
    }
  }
  return null;
}

export function validateTab(parsed, options = {}) {
  const blocks = parsed?.blocks;
  if (!Array.isArray(blocks)) {
    return { meter: null, expectedWidth: 0, totalMeasures: 0, issues: [], status: 'ok' };
  }
  const meter = options.meter || extractMeter(blocks);
  const widths = [];
  for (const b of blocks) {
    if (b.type !== 'tab') continue;
    for (const m of b.measures) {
      widths.push(Math.max(0, ...m.map(s => s.length)));
    }
  }
  const nonEmpty = widths.filter(w => w > 0).sort((a, b) => a - b);
  const mid = Math.floor(nonEmpty.length / 2);
  const expectedWidth = nonEmpty.length
    ? (nonEmpty.length % 2 ? nonEmpty[mid] : Math.round((nonEmpty[mid - 1] + nonEmpty[mid]) / 2))
    : 0;
  const issues = [];
  if (expectedWidth > 0) {
    widths.forEach((width, index) => {
      if (width < expectedWidth * 0.65) {
        issues.push({ index, width, expectedWidth, kind: 'short', message: `Bar ${index + 1} is short (${width} vs ~${expectedWidth} chars)` });
      } else if (width > expectedWidth * 1.45) {
        issues.push({ index, width, expectedWidth, kind: 'long', message: `Bar ${index + 1} is long (${width} vs ~${expectedWidth} chars, possible missing barline)` });
      }
    });
  }
  if (meter && expectedWidth > 0 && expectedWidth < meter.beats) {
    issues.push({ index: 0, width: expectedWidth, expectedWidth, kind: 'meter-mismatch', message: `Bar width (${expectedWidth}) is narrower than ${meter.label}` });
  }
  return { meter, expectedWidth, totalMeasures: widths.length, issues, status: issues.length ? 'warn' : 'ok' };
}

const META_TITLE_RE = /^(?:title|song|track)\s*:\s*(.+)$/i;
const META_ARTIST_RE = /^(?:artist|band|by|performed\s+by)\s*:\s*(.+)$/i;
const SECTION_RE = /^\[[^\]]+\]$|^(?:intro|verse|chorus|bridge|outro|solo|pre-chorus|interlude|riff|tab|tablature)(?:\s*\d+)?[:\-\s]*$/i;
const SKIP_LINE_RE = /^(?:tuning|capo|tempo|time(?:\s+signature)?|meter|key|bpm|difficulty|instrument|transcribed\s+by|tabbed\s+by|chords(?:\s+used)?)\b\s*[:=-]?|^https?:\/\/|^www\.|^(?:standard|drop\s+[a-g][#b]?|half\s+step\s+down|full\s+step\s+down)(?:\s+tuning)?$|^[A-Ga-g][#b]?(?:\s+[A-Ga-g][#b]?){5}$|^\d+\s*bpm$|^(?:2|3|4|5|6|7|9|12)\/(?:2|4|8|16)\b|^[-=*_~#|/\s]+$/i;
const CHORD_TOKEN_RE = /^[A-G][#b]?(?:m|maj|min|dim|aug|sus|add)?\d*(?:\/[A-G][#b]?)?$/;

function isChordOnlyLine(line) {
  const tokens = line.trim().split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.every(t => CHORD_TOKEN_RE.test(t));
}

function cleanHeaderLine(line) {
  return line.replace(/\s+/g, ' ').trim();
}

export function extractSongQuery(parsed, fallbackName = '') {
  const blocks = Array.isArray(parsed?.blocks) ? parsed.blocks : [];
  const firstTabIdx = blocks.findIndex(b => b.type === 'tab');
  const headerBlocks = (firstTabIdx >= 0 ? blocks.slice(0, firstTabIdx) : blocks).filter(b => b.type === 'text');
  const allTextBlocks = blocks.filter(b => b.type === 'text');

  let title = '';
  let artist = '';
  for (const b of allTextBlocks) {
    for (const raw of b.lines || []) {
      const line = cleanHeaderLine(raw);
      if (!line) continue;
      const mt = META_TITLE_RE.exec(line);
      if (mt && !title) { title = mt[1].trim(); continue; }
      const ma = META_ARTIST_RE.exec(line);
      if (ma && !artist) { artist = ma[1].trim(); }
    }
  }
  if (artist && title) return `${artist} - ${title}`;
  if (title) return title;

  const cleanLines = [];
  for (const b of headerBlocks) {
    for (const raw of b.lines || []) {
      const line = cleanHeaderLine(raw);
      if (!line || SECTION_RE.test(line) || SKIP_LINE_RE.test(line) || isChordOnlyLine(line)) continue;
      cleanLines.push(line);
    }
  }

  if (cleanLines.length) {
    const first = cleanLines[0];
    const dash = /^(.+?)\s+[-–—]\s+(.+)$/.exec(first);
    if (dash) return `${dash[1].trim()} - ${dash[2].trim()}`;
    const by = /^(.+?)\s+by\s+(.+)$/i.exec(first);
    if (by) return `${by[2].trim()} - ${by[1].trim()}`;
    if (cleanLines.length >= 2 && !/^(.+?)\s+[-–—]\s+(.+)$/.test(cleanLines[1])) {
      return `${first} - ${cleanLines[1]}`;
    }
    return first;
  }

  if (artist) return artist;
  const fb = typeof fallbackName === 'string' ? fallbackName.trim() : '';
  return fb && fb.toLowerCase() !== 'untitled' ? fb : '';
}
