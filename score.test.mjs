import assert from 'node:assert/strict';
import { importSongsterr, scoreCards } from './score.js';
import { scoreEvents, secondsBetween, ScorePlayer } from './score-player.js';

const meta = { songId: 1, revisionId: 2, artist: 'Example', title: 'Practice' };
const track = { partId: 0, name: 'Guitar' };
const revision = {
  songId: 1, revisionId: 2, partId: 0, tuning: [64, 59],
  automations: { tempo: [{ measure: 0, position: 0, bpm: 120, type: 4 }, { measure: 1, position: 1, bpm: 60, type: 4 }] },
  measures: [
    { signature: [4, 4], voices: [{ beats: [
      { duration: [1, 4], notes: [{ string: 0, fret: 3 }, { string: 1, fret: 0 }] },
      { duration: [3, 4], notes: [{ string: 0, fret: 3, tie: true }] }
    ] }] },
    { signature: [3, 4], repeat: 2, voices: [
      { beats: [{ duration: [1, 4], notes: [{ string: 1, fret: 2 }] }, { duration: [1, 2], rest: true }] },
      { beats: [{ duration: [1, 6], notes: [{ string: 0, fret: 0 }] }, { duration: [7, 12], rest: true }] }
    ] }
  ]
};
const score = importSongsterr(meta, track, revision);
assert.deepEqual(score.measures.map(m => m.length), [4, 3]);
assert.equal(score.measures[1].voices[1][0].duration, 2 / 3);
assert.match(score.warnings.join(' '), /Repeats/);
assert.deepEqual(scoreCards(score)[0].columns.map(c => c.rhythms[0].value), ['1/4', '3/4']);
assert.deepEqual(scoreCards(score)[0].columns[0].notes.map(n => n.map(x => x.fret)), [[3], [0]]);
const overlapping = importSongsterr(meta, track, {
  tuning: [64], measures: [{ voices: [
    { beats: [{ duration: [1, 4], notes: [{ string: 0, fret: 3 }] }] },
    { beats: [{ duration: [1, 4], notes: [{ string: 0, fret: 5 }] }] }
  ] }]
});
assert.deepEqual(scoreCards(overlapping)[0].columns[0].notes[0].map(n => n.fret), [3, 5]);
assert.equal(scoreCards(overlapping)[0].columns[0].rhythms.length, 2);
const plan = scoreEvents(score, 0, 1);
assert.deepEqual(plan.events.filter(e => e.kind === 'position').map(({ bar, column, pos }) => [bar, column, pos]), [
  [0, 0, 0], [0, 1, 1], [1, 0, 4], [1, 1, 4 + 2 / 3], [1, 2, 5]
]);
assert.deepEqual(scoreEvents(score, 1, 1).events.filter(e => e.kind === 'position').map(e => e.column), [0, 1, 2]);
const emptyBar = { ...score, measures: [{ ...score.measures[0], voices: [] }], tempos: [] };
assert.deepEqual(scoreEvents(emptyBar, 0, 0).events.filter(e => e.kind === 'position')
  .map(({ bar, column, pos }) => [bar, column, pos]), [[0, null, 0]]);
const notes = plan.events.filter(e => e.kind === 'note');
assert.deepEqual(notes.map(({ pos, end, midi }) => ({ pos, end, midi })), [
  { pos: 0, end: 4, midi: 67 }, { pos: 0, end: 1, midi: 59 },
  { pos: 4, end: 5, midi: 61 }, { pos: 4, end: 4 + 2 / 3, midi: 64 }
]);
assert.equal(secondsBetween(plan.tempos, 4, 7), 2.5);
assert.equal(secondsBetween(plan.tempos, 4, 7, 2), 1.25);
assert.equal(secondsBetween(plan.tempos, 4, 7, 0.01), 250);
assert.equal(secondsBetween(plan.tempos, 4, 7, 0.5), 5);
assert.equal(secondsBetween(plan.tempos, 4, 7, 1), 2.5);
assert.equal(scoreEvents(score, 1, 1).events.find(e => e.kind === 'beat').bar, 1);
assert.throws(() => importSongsterr(meta, { ...track, isDrums: true }, revision), /Drum/);
assert.throws(() => importSongsterr(meta, track, { ...revision, partId: 9 }), /different/);
assert.throws(() => importSongsterr(meta, track, { ...revision, measures: [{ voices: [{ beats: [{ notes: [] }] }] }] }), /duration/);
const fallback = importSongsterr(meta, track, { ...revision, automations: undefined, measures: [
  { voices: [{ beats: [{ type: 8, dots: 1, notes: [] }] }] }
] });
assert.equal(fallback.measures[0].voices[0][0].duration, 0.75);
assert.match(fallback.warnings.join(' '), /90 BPM/);

const techniques = importSongsterr(meta, track, {
  tuning: [64],
  automations: { tempo: [{ measure: 0, position: 0, bpm: 120 }] },
  measures: [
    { signature: [4, 4], voices: [{ beats: [
      { duration: [1, 4], notes: [{ string: 0, fret: 5, hp: true }] },
      { duration: [1, 4], notes: [{ string: 0, fret: 7, slide: 'legato' }] },
      { duration: [1, 4], notes: [{ string: 0, fret: 9, bend: { points: [
        { position: 0, tone: 0 }, { position: 30, tone: 100 }, { position: 60, tone: 0 }
      ] } }] },
      { duration: [1, 4], notes: [{ string: 0, fret: 8, slide: 'shift' }] }
    ] }] },
    { voices: [{ beats: [
      { duration: [1, 4], notes: [{ string: 0, fret: 3 }] },
      { duration: [3, 4], rest: true }
    ] }] }
  ]
});
const techniqueBars = scoreCards(techniques);
assert.deepEqual(techniqueBars[0].columns.map(c => c.notes[0][0].technique), ['h', '/', 'b1', '\\']);
assert.deepEqual(techniqueBars[1].columns[1].rhythms[0], { value: '3/4', rest: true });
const techniqueNotes = scoreEvents(techniques, 0, 1).events.filter(e => e.kind === 'note');
assert.equal(techniqueNotes.length, 3);
assert.deepEqual(techniqueNotes[0].segments.map(s => s.midi), [69, 71, 73]);
assert.equal(techniqueNotes[0].end, 3);
assert.deepEqual(scoreEvents(techniques, 0, 0).events.filter(e => e.kind === 'position').map(e => e.pos), [0, 1, 2, 3]);
assert.equal(techniqueNotes[1].segments[0].slideTarget, 67);
assert.equal(scoreEvents(techniques, 1, 1).events.filter(e => e.kind === 'note').length, 1);
const invalidBend = importSongsterr(meta, track, {
  tuning: [64], measures: [{ voices: [{ beats: [
    { duration: [1, 4], notes: [{ string: 0, fret: 0, bend: { points: [{ position: 90, tone: 100 }] } }] }
  ] }] }]
});
assert.match(invalidBend.warnings.join(' '), /invalid or missing points/);

const started = [], stopped = [];
const pitches = [];
const ctx = {
  currentTime: 0,
  destination: {},
  createOscillator() {
    return { frequency: { setValueAtTime(f, t) { pitches.push({ f, t, ramp: false }); }, exponentialRampToValueAtTime(f, t) { pitches.push({ f, t, ramp: true }); } }, connect() { return this; }, start(t) { started.push(t); }, stop(t) { stopped.push(t); } };
  },
  createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() { return this; } }; }
};
globalThis.requestAnimationFrame = () => {};
const met = { ctx, bpm: 120, countIn: false, unlock() {} };
const player = new ScorePlayer(met);
player.start(score, 0, 1, false);
assert.equal(started.length, 3);
ctx.currentTime = 0.6;
player.schedule();
assert.ok(started.length > 3);
player.stop();
assert.equal(player.running, false);
assert.ok(stopped.some(t => t === undefined));
started.length = 0;
pitches.length = 0;
ctx.currentTime = 0;
player.click = false;
player.start(techniques, 0, 1, false);
assert.equal(started.length, 1);
assert.ok(pitches.some(p => !p.ramp && Math.abs(p.f - 493.8833) < 0.01 && Math.abs(p.t - 0.58) < 1e-8));
assert.ok(pitches.some(p => p.ramp && Math.abs(p.f - 554.3653) < 0.01 && Math.abs(p.t - 1.08) < 1e-8));
assert.ok(pitches.some(p => p.ramp && Math.abs(p.f - 622.2540) < 0.01 && Math.abs(p.t - 1.33) < 1e-8));
ctx.currentTime = 1.5;
player.schedule();
assert.ok(started.some(t => Math.abs(t - 1.58) < 1e-8));
player.stop();

for (const [tone, steps] of [[50, 1], [100, 2]]) {
  const bendScore = importSongsterr(meta, track, {
    tuning: [69],
    automations: { tempo: [{ measure: 0, position: 0, bpm: 120 }] },
    measures: [
      { signature: [4, 4], voices: [{ beats: [
        { duration: [1, 2], notes: [{ string: 0, fret: 0 }] },
        { duration: [1, 2], notes: [{ string: 0, fret: 0, tie: true, bend: { points: [
          { position: 0, tone: 0 }, { position: 30, tone }, { position: 60, tone: 0 }
        ] } }] }
      ] }] },
      { voices: [{ beats: [
        { duration: [1, 4], notes: [{ string: 0, fret: 0, tie: true }] },
        { duration: [3, 4], rest: true }
      ] }] }
    ]
  });
  assert.equal(scoreCards(bendScore)[0].columns[1].notes[0][0].technique, `~b${tone / 100}`);
  const event = scoreEvents(bendScore, 0, 1).events.find(e => e.kind === 'note');
  assert.equal(event.end, 5);
  assert.deepEqual(event.segments.map(s => [s.pos, s.end]), [[0, 2], [2, 4], [4, 5]]);
  started.length = 0;
  pitches.length = 0;
  ctx.currentTime = 0;
  player.start(bendScore, 0, 1, false);
  assert.equal(started.length, 1);
  assert.ok(pitches.some(p => p.ramp && Math.abs(p.f - 440 * 2 ** (steps / 12)) < 1e-8 && Math.abs(p.t - 1.58) < 1e-8));
  assert.ok(pitches.some(p => p.ramp && Math.abs(p.f - 440) < 1e-8 && Math.abs(p.t - 2.08) < 1e-8));
  assert.ok(!pitches.some(p => !p.ramp && Math.abs(p.t - 2.08) < 1e-8));
  player.stop();
}

started.length = 0;
ctx.currentTime = 0;
met.countIn = false;
player.speedRatio = 0.5;
player.start(score, 1, 1, true);
ctx.currentTime = 5.01;
player.schedule();
assert.ok(started.filter(t => Math.abs(t - 5.08) < 1e-8).length >= 2);
player.stop();

started.length = 0;
pitches.length = 0;
ctx.currentTime = 0;
met.countIn = true;
player.start(score, 1, 1, true);
ctx.currentTime = 3.1;
player.schedule();
assert.ok(pitches.some(p => Math.abs(p.f - 440 * 2 ** ((61 - 69) / 12)) < 1e-8 && Math.abs(p.t - 3.08) < 1e-8));
ctx.currentTime = 8.01;
player.schedule();
assert.ok(pitches.some(p => Math.abs(p.f - 440 * 2 ** ((61 - 69) / 12)) < 1e-8 && Math.abs(p.t - 8.08) < 1e-8));
player.stop();

// Position callbacks follow audio time through count-in, tempo changes, and loop boundaries.
ctx.currentTime = 0;
met.countIn = true;
player.speedRatio = 0.5;
const positions = [];
player.onPosition = event => positions.push([event.bar, event.column, event.time]);
player.start(score, 1, 1, true);
ctx.currentTime = 3.07;
player.schedule();
player.frame(player.generation);
assert.deepEqual(positions, []);
ctx.currentTime = 3.08;
player.frame(player.generation);
assert.deepEqual(positions, [[1, 0, 3.08]]);
ctx.currentTime = 3.75;
player.schedule();
player.frame(player.generation);
assert.equal(positions[1][1], 1);
assert.ok(Math.abs(positions[1][2] - (3.08 + 2 / 3)) < 1e-8);
ctx.currentTime = 4.08;
player.schedule();
player.frame(player.generation);
assert.equal(positions[2][1], 2);
ctx.currentTime = 8.08;
player.schedule();
player.frame(player.generation);
assert.deepEqual(positions.map(p => p[1]), [0, 1, 2, 0]);
assert.ok(Math.abs(positions[3][2] - 8.08) < 1e-8);
player.stop();
console.log('score ok');
