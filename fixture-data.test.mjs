import assert from 'node:assert/strict';
import { makeFixture } from './fixture-data.js';
import { importSongsterr } from './score.js';
import { scoreEvents } from './score-player.js';

const make = beats => makeFixture({ bpm: 120, beats, expected: '  smooth slide ', actual: ' clicks ' });
const beats = [
  { duration: '1/4', string: 0, fret: 5, technique: 'slide' },
  { duration: '1/4', string: 0, fret: 7, technique: 'bend' },
  { duration: '1/4', string: 0, fret: 7, technique: 'tie' },
  { duration: '1/4', technique: 'rest' }
];
const fixture = make(beats);
assert.deepEqual(fixture.description, { expected: 'smooth slide', actual: 'clicks' });
assert.deepEqual(fixture.revision.measures[0].voices[0].beats[0].notes[0], { string: 0, fret: 5, slide: 'legato' });
assert.deepEqual(fixture.revision.measures[0].voices[0].beats[1].notes[0].bend.points, [
  { position: 0, tone: 0 }, { position: 60, tone: 50 }
]);
assert.equal(fixture.revision.measures[0].voices[0].beats[3].rest, true);
const score = importSongsterr(fixture.meta, fixture.track, fixture.revision);
const events = scoreEvents(score, 0, 0).events.filter(e => e.kind === 'note');
assert.equal(events.length, 1);
assert.deepEqual(events[0].segments.map(s => s.midi), [69, 71, 71]);
assert.equal(events[0].end, 3);
assert.throws(() => make(beats.slice(0, 3)), /add up/);
assert.throws(() => make([{ ...beats[0], string: 1 }, ...beats.slice(1)]), /same string/);
assert.throws(() => make([beats[0], beats[1], { ...beats[2], fret: 8 }, beats[3]]), /tie/);
assert.throws(() => make([{ ...beats[0], fret: NaN }, ...beats.slice(1)]), /fret/);
assert.throws(() => makeFixture({ bpm: NaN, beats, expected: '', actual: '' }), /Tempo/);
const triplets = make(Array.from({ length: 12 }, () => ({ duration: '1/12', string: 0, fret: 0, technique: 'none' })));
assert.equal(triplets.revision.measures[0].voices[0].beats.length, 12);
console.log('fixture data ok');
