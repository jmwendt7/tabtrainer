const pitchNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function duration(beat) {
  const d = beat.duration;
  if (Array.isArray(d) && Number.isFinite(d[0]) && Number.isFinite(d[1]) && d[0] > 0 && d[1] > 0) {
    return 4 * d[0] / d[1];
  }
  if (Number.isFinite(beat.type) && beat.type > 0) {
    const dots = Number.isInteger(beat.dots) && beat.dots >= 0 && beat.dots <= 4 ? beat.dots : 0;
    const t = beat.tuplet;
    const factor = Number.isInteger(t) && t >= 2 ? (t === 2 ? 1.5 : 2 ** Math.floor(Math.log2(t - 1)) / t) : 1;
    return 4 / beat.type * (2 - 2 ** -dots) * factor;
  }
  throw new Error('A beat has no usable duration.');
}

export function importSongsterr(meta, track, revision) {
  if (!meta || !track || !revision || !Array.isArray(revision.measures) || !revision.measures.length) {
    throw new Error('Songsterr did not provide a usable track.');
  }
  if ((revision.songId != null && revision.songId !== meta.songId) ||
      (revision.revisionId != null && revision.revisionId !== meta.revisionId) ||
      (revision.partId != null && revision.partId !== track.partId)) {
    throw new Error('Songsterr returned a different song or track.');
  }
  if (track.isDrums || track.instrumentId === 1024 || revision.instrumentId === 1024) {
    throw new Error('Drum tracks are not supported yet. Choose a pitched track.');
  }
  const tuning = revision.tuning || track.tuning;
  if (!Array.isArray(tuning) || !tuning.length || tuning.length > 12 ||
      !tuning.every(n => Number.isInteger(n) && n >= 0 && n <= 127)) {
    throw new Error('This track has no usable string tuning.');
  }
  const warnings = new Set(['Playback is synthesized; musical effects and dynamics are not reproduced.']);
  let signature = [4, 4];
  const measures = revision.measures.map((measure, index) => {
    if (measure.signature !== undefined) {
      if (!Array.isArray(measure.signature) || measure.signature.length !== 2 ||
          !measure.signature.every(n => Number.isInteger(n) && n > 0 && n <= 128)) {
        throw new Error(`Bar ${index + 1} has an invalid time signature.`);
      }
      signature = measure.signature.slice();
    }
    if (measure.repeat || measure.repeatCount || measure.repeatStart || measure.alternateEnding) warnings.add('Repeats and alternate endings play in written order.');
    if (measure.tripletFeel) warnings.add('Swing is not applied.');
    const length = 4 * signature[0] / signature[1];
    const voices = (measure.voices || []).map((voice, voiceIndex) => {
      let start = 0;
      const beats = [];
      for (const beat of voice.beats || []) {
        if (beat.graceNote) {
          warnings.add('Grace notes are omitted.');
          continue;
        }
        const len = duration(beat);
        const notes = [];
        if (!measure.rest && !voice.rest && !beat.rest) {
          for (const note of beat.notes || []) {
            if (note.rest) continue;
            if (note.dead) { warnings.add('Dead notes are omitted.'); continue; }
            if (!Number.isInteger(note.string) || note.string < 0 || note.string >= tuning.length ||
                !Number.isInteger(note.fret) || note.fret < 0 || tuning[note.string] + note.fret > 127) {
              throw new Error(`Bar ${index + 1}, voice ${voiceIndex + 1} has an invalid note.`);
            }
            if (note.hp || note.slide || note.bend || note.harmonic || note.vibrato || note.palmMute || note.letRing) {
              warnings.add('Articulations and effects are not reproduced.');
            }
            notes.push({ string: note.string, fret: note.fret, midi: tuning[note.string] + note.fret, tie: !!note.tie });
          }
        }
        beats.push({ start, duration: len, notes });
        start += len;
      }
      if (start > length + 1e-7) throw new Error(`Bar ${index + 1} is longer than its time signature.`);
      return beats;
    });
    return { signature: signature.slice(), length, voices };
  });
  const tempos = (revision.automations?.tempo || []).map(point => {
    const position = 4 * (point.position || 0) / (point.type || 4);
    if (!Number.isInteger(point.measure) || !measures[point.measure] ||
        !Number.isFinite(position) || position < 0 || position > measures[point.measure].length ||
        !Number.isFinite(point.bpm) || point.bpm <= 0) throw new Error('Invalid tempo automation.');
    return { measure: point.measure, position, bpm: point.bpm };
  }).sort((a, b) => a.measure - b.measure || a.position - b.position);
  if (!tempos.length || tempos[0].measure !== 0 || tempos[0].position !== 0) warnings.add('The opening tempo was not provided; 90 BPM is assumed.');
  return {
    title: [meta.artist, meta.title, track.name || track.title].filter(s => typeof s === 'string' && s.trim()).join(' - ') || 'Songsterr track',
    tuning: tuning.slice(), measures, tempos, warnings: [...warnings]
  };
}

export function scoreLayout(score) {
  const names = score.tuning.map(n => pitchNames[n % 12]);
  return { blocks: [{ type: 'text', lines: [score.title] }, {
    type: 'tab', names,
    measures: score.measures.map(measure => {
      const positions = [...new Set(measure.voices.flatMap(v => v.filter(b => b.notes.length).map(b => b.start)))].sort((a, b) => a - b);
      const lines = names.map(() => '');
      for (const pos of positions) {
        const notes = measure.voices.flatMap(v => v.filter(b => b.start === pos).flatMap(b => b.notes));
        const width = Math.max(2, ...notes.map(n => String(n.fret).length + 1));
        for (let i = 0; i < lines.length; i++) {
          const note = notes.find(n => n.string === i);
          lines[i] += (note ? String(note.fret) : '').padEnd(width, '-');
        }
      }
      return lines.map(line => line || '--');
    })
  }] };
}
