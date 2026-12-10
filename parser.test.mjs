import assert from 'node:assert';
import { parseTab, layoutRows, extractMeter, validateTab, extractSongQuery } from './parser.js';

const standard = `Intro
e|--0--3--|--5--0--|--3--|
B|--1--0--|--1--3--|--0--|
G|--0--0--|--2--0--|--0--|
D|--2--2--|--2--0--|--0--|
A|--3--2--|--0--2--|--2--|
E|-------0|--------|-----|
`;
const nobars = `e|---0---3---5---0---3---|
B|---1---0---1---3---0---|
G|---0---0---2---0---0---|
D|---2---2---2---0---0---|
A|---3---2---0---2---2---|
E|-----------------------|
`;
const twoSystems = `E|-0-1-|-2-3-|
B|-0-1-|-2-3-|
G|-0-1-|-2-3-|
D|-0-1-|-2-3-|

E|-5-|-7-|
B|-5-|-7-|
G|-5-|-7-|
D|-5-|-7-|
`;
const p1 = parseTab(standard);
assert.equal(p1.blocks[1].measures.length, 3);
assert.equal(p1.blocks[1].names.join(''), 'eBGDAE');
assert.equal(parseTab(nobars).blocks[0].measures.length, 1);
assert.equal(parseTab(twoSystems).blocks.filter(b => b.type === 'tab').length, 2);
assert.equal(parseTab('just some lyrics'), null);
const rows = layoutRows(p1, 20).filter(r => !r.text);
assert.ok(rows.length >= 2 && rows.every(r => r.width <= 20));
const mixed = `[Verse]
Em       G
e|--0--3--|--5--| x2
B|--0--0--|--5--|
G|--0--0--|--4--|
D|--2--0--|--5--|
A|--2--2--|--7--|
E|--0--3--|--5--|
la la la
`;
const odd = `[tab]e||--0--3--||--5--|
B||--0--0--||--5--|
G||--0--0--||--4--|
D||--2--0--||--5--|
[/tab]`;
assert.equal(parseTab(odd).blocks.find(b => b.type === 'tab').measures.length, 2);
const barless = `e-----0---3---5---0---3---5---0---3---5---0---
B-----1---0---1---3---0---1---3---0---1---3---
G-----0---0---2---0---0---2---0---0---2---0---
D-----2---2---2---0---2---2---0---2---2---0---
A-----3---2---0---2---2---0---2---2---0---2---
E-------------------------------------------
Chorus`;
const bl = parseTab(barless);
assert.equal(bl.blocks[0].type, 'tab');
const brows = layoutRows(bl, 30).filter(r => !r.text);
assert.ok(brows.length >= 2 && brows.every(r => r.width <= 30));
assert.equal(parseTab('The end -- not a tab\nE is for everything'), null);
const numbered = `Intro-

1---------------------3-------------------3
2---------------------3-------------------3
3---------------------0-------0-----------0

4-------------0--2----0----2-----2--------0          Do it twice
5------0h2------------2-------------------2
6---3-----------------x-------------------3



1---------------------3---------------------------------3
2---------------------3---------------------------------3
3---------------------0---------------------------------2

4-------------0--2----0------2-----0--------------------2   Do it Twice
5------0h2------------2------------------2-------0------0
6---3-----------------x---------------------------------0`;
const pn = parseTab(numbered);
const ptabs = pn.blocks.filter(b => b.type === 'tab');
assert.equal(ptabs.length, 2);
assert.equal(ptabs[0].names.join(''), 'eBGDAE');
assert.ok(pn.blocks.some(b => b.type === 'text' && b.lines.join('').includes('Do it twice')));
const idx = layoutRows(bl, 30).filter(r => !r.text).flatMap(r => r.measures.map(m => m.index));
assert.ok(new Set(idx).size === 1 && idx[0] === 0);
const idx2 = layoutRows(parseTab(twoSystems), 40).flatMap(r => (r.measures || []).map(m => m.index));
assert.deepEqual(idx2, [0, 1, 2, 3]);
const pm = parseTab(mixed);
assert.deepEqual(pm.blocks.map(b => b.type), ['text', 'tab', 'text']);
assert.equal(pm.blocks[1].measures.length, 3);

// Meter extraction
assert.deepEqual(extractMeter([{ type: 'text', lines: ['Intro', 'Time: 3/4'] }]), { beats: 3, unit: 4, label: '3/4' });
assert.deepEqual(extractMeter([{ type: 'text', lines: ['12/8 Shuffle'] }]), { beats: 12, unit: 8, label: '12/8' });
assert.equal(extractMeter([{ type: 'text', lines: ['2026/12/10', 'No meter here'] }]), null);
assert.equal(extractMeter([]), null);

// Tab validation: consistent bars
const consistent = `Time: 4/4
e|--0--1--2--3--|--0--1--2--3--|--0--1--2--3--|--0--1--2--3--|
B|--0--1--2--3--|--0--1--2--3--|--0--1--2--3--|--0--1--2--3--|
G|--0--1--2--3--|--0--1--2--3--|--0--1--2--3--|--0--1--2--3--|
D|--0--1--2--3--|--0--1--2--3--|--0--1--2--3--|--0--1--2--3--|`;
const vOk = validateTab(parseTab(consistent));
assert.equal(vOk.status, 'ok');
assert.equal(vOk.totalMeasures, 4);
assert.equal(vOk.expectedWidth, 14);
assert.deepEqual(vOk.meter, { beats: 4, unit: 4, label: '4/4' });
assert.deepEqual(vOk.issues, []);

// Tab validation: short and long bars
const uneven = `6/8
e|--0--1--2--3--|--0--1--2--3--|--0--|--0--1--2--3--0--1--2--3--4--|
B|--0--1--2--3--|--0--1--2--3--|--0--|--0--1--2--3--0--1--2--3--4--|
G|--0--1--2--3--|--0--1--2--3--|--0--|--0--1--2--3--0--1--2--3--4--|
D|--0--1--2--3--|--0--1--2--3--|--0--|--0--1--2--3--0--1--2--3--4--|`;
const vWarn = validateTab(parseTab(uneven));
assert.equal(vWarn.status, 'warn');
assert.deepEqual(vWarn.meter, { beats: 6, unit: 8, label: '6/8' });
assert.equal(vWarn.issues.length, 2);
assert.equal(vWarn.issues[0].kind, 'short');
assert.equal(vWarn.issues[0].index, 2);
assert.equal(vWarn.issues[1].kind, 'long');
assert.equal(vWarn.issues[1].index, 3);

// Tab validation: meter mismatch
const narrow = `5/4
e|-0-|-1-|-2-|
B|-0-|-1-|-2-|`;
const vMismatch = validateTab(parseTab(narrow));
assert.equal(vMismatch.status, 'warn');
assert.ok(vMismatch.issues.some(i => i.kind === 'meter-mismatch'));

// extractSongQuery: Title/Artist metadata labels
const metaTab = parseTab(`Artist: Pink Floyd
Title: Wish You Were Here
Tuning: Standard
e|--0--|
B|--1--|`);
assert.equal(extractSongQuery(metaTab), 'Pink Floyd - Wish You Were Here');

// extractSongQuery: Artist - Song header ignoring [Intro], Tuning, Time, chords, URLs
const headerTab = parseTab(`https://example.com/tab
[Intro]
Tuning: Drop D
Time: 4/4
Capo 2
Em G D
Nirvana - Come As You Are
e|--0--|
B|--0--|`);
assert.equal(extractSongQuery(headerTab), 'Nirvana - Come As You Are');

// extractSongQuery: Song by Artist header
const byTab = parseTab(`Blackbird by The Beatles
e|--0--|
B|--1--|`);
assert.equal(extractSongQuery(byTab), 'The Beatles - Blackbird');

// extractSongQuery: fallback name (ignoring Untitled)
const plainTab = parseTab(`[Intro]
Tuning: EADGBE
e|--0--|
B|--1--|`);
assert.equal(extractSongQuery(plainTab, 'My Saved Song'), 'My Saved Song');
assert.equal(extractSongQuery(plainTab, 'Untitled'), '');
assert.equal(extractSongQuery(null, 'Fallback Song'), 'Fallback Song');
assert.equal(extractSongQuery(null, ''), '');

console.log('parser ok');
