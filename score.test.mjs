import assert from 'node:assert/strict';
import { importSongsterr, scoreLayout } from './score.js';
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
assert.deepEqual(scoreLayout(score).blocks[1].measures[0], ['3-3-', '0---']);
const plan = scoreEvents(score, 0, 1);
const notes = plan.events.filter(e => e.kind === 'note');
assert.deepEqual(notes.map(({ pos, end, midi }) => ({ pos, end, midi })), [
  { pos: 0, end: 4, midi: 67 }, { pos: 0, end: 1, midi: 59 },
  { pos: 4, end: 5, midi: 61 }, { pos: 4, end: 4 + 2 / 3, midi: 64 }
]);
assert.equal(secondsBetween(plan.tempos, 4, 7), 2.5);
assert.equal(secondsBetween(plan.tempos, 4, 7, 2), 1.25);
assert.equal(scoreEvents(score, 1, 1).events.find(e => e.kind === 'beat').bar, 1);
assert.throws(() => importSongsterr(meta, { ...track, isDrums: true }, revision), /Drum/);
assert.throws(() => importSongsterr(meta, track, { ...revision, partId: 9 }), /different/);
assert.throws(() => importSongsterr(meta, track, { ...revision, measures: [{ voices: [{ beats: [{ notes: [] }] }] }] }), /duration/);
const fallback = importSongsterr(meta, track, { ...revision, automations: undefined, measures: [
  { voices: [{ beats: [{ type: 8, dots: 1, notes: [] }] }] }
] });
assert.equal(fallback.measures[0].voices[0][0].duration, 0.75);
assert.match(fallback.warnings.join(' '), /90 BPM/);

const started = [], stopped = [];
const ctx = {
  currentTime: 0,
  destination: {},
  createOscillator() {
    return { frequency: {}, connect() { return this; }, start(t) { started.push(t); }, stop(t) { stopped.push(t); } };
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
console.log('score ok');
