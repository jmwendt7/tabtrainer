import { importSongsterr } from './score.js';

export function makeFixture({ bpm, beats, expected, actual }) {
  if (!Number.isInteger(bpm) || bpm < 30 || bpm > 240) throw new Error('Tempo must be between 30 and 240 BPM.');
  if (!Array.isArray(beats) || !beats.length || beats.length > 32) throw new Error('Add between 1 and 32 beats.');
  let total = 0;
  const sourceBeats = beats.map((beat, i) => {
    if (!['1/4', '1/8', '1/12', '1/16', '1/2'].includes(beat.duration)) throw new Error(`Beat ${i + 1} has an invalid duration.`);
    const duration = beat.duration.split('/').map(Number);
    total += duration[0] / duration[1];
    if (beat.technique === 'rest') return { duration, rest: true };
    if (!Number.isInteger(beat.string) || beat.string < 0 || beat.string > 5 ||
        !Number.isInteger(beat.fret) || beat.fret < 0 || beat.fret > 24) {
      throw new Error(`Beat ${i + 1} needs a string from 1 to 6 and a fret from 0 to 24.`);
    }
    const note = { string: beat.string, fret: beat.fret };
    if (beat.technique === 'legato') note.hp = true;
    else if (beat.technique === 'slide') note.slide = 'legato';
    else if (beat.technique === 'bend') note.bend = { points: [{ position: 0, tone: 0 }, { position: 60, tone: 100 }] };
    else if (beat.technique === 'tie') note.tie = true;
    else if (beat.technique !== 'none') throw new Error(`Beat ${i + 1} has an invalid technique.`);
    return { duration, notes: [note] };
  });
  if (Math.abs(total - 1) > 1e-8) throw new Error('Beat durations must add up to one 4/4 bar (a whole note).');
  for (let i = 0; i < beats.length; i++) {
    const beat = beats[i], next = beats[i + 1], previous = beats[i - 1];
    if (['legato', 'slide'].includes(beat.technique) &&
        (!next || next.technique === 'rest' || next.string !== beat.string)) {
      throw new Error(`Beat ${i + 1} needs a following note on the same string for its technique.`);
    }
    if (beat.technique === 'tie' && (!previous || previous.technique === 'rest' ||
        previous.string !== beat.string || previous.fret !== beat.fret)) {
      throw new Error(`Beat ${i + 1} must tie to the same fret and string as the previous beat.`);
    }
  }
  const fixture = {
    version: 1,
    description: { expected: expected.trim(), actual: actual.trim() },
    meta: { title: 'Synthetic verification fixture', artist: 'Tab Trainer' },
    track: { partId: 0, name: 'Synthetic guitar' },
    revision: {
      tuning: [64, 59, 55, 50, 45, 40],
      automations: { tempo: [{ measure: 0, position: 0, type: 4, bpm }] },
      measures: [{ signature: [4, 4], voices: [{ beats: sourceBeats }] }]
    }
  };
  importSongsterr(fixture.meta, fixture.track, fixture.revision);
  return fixture;
}
