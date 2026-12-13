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
  const warnings = new Set(['Playback is synthesized; slides, bends and legato are approximate. Other effects and dynamics are not reproduced.']);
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
    if (measure.tripletFeel && measure.tripletFeel !== 'off') warnings.add('Swing is not applied.');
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
            let bend;
            if (note.bend) {
              const points = note.bend.points;
              if (!Array.isArray(points) || !points.length || points.some((p, i) =>
                !Number.isFinite(p.position) || p.position < 0 || p.position > 60 ||
                !Number.isFinite(p.tone) || (i > 0 && p.position < points[i - 1].position))) {
                warnings.add('Some bends have invalid or missing points and are omitted.');
              } else bend = points.map(p => ({ position: p.position, tone: p.tone }));
            }
            const slides = ['shift', 'legato'];
            const slide = typeof note.slide === 'string' ? note.slide.toLowerCase() : undefined;
            if (slide && !slides.includes(slide)) warnings.add('Some slide types are not reproduced.');
            notes.push({
              string: note.string, fret: note.fret, midi: tuning[note.string] + note.fret,
              tie: !!note.tie, hp: !!note.hp, slide, bend
            });
          }
        }
        const rhythm = Array.isArray(beat.duration) && beat.duration[0] > 0 && beat.duration[1] > 0
          ? `${beat.duration[0]}/${beat.duration[1]}` : `${Number((len / 4).toFixed(4))}`;
        beats.push({ start, duration: len, rhythm, notes });
        start += len;
      }
      if (start > length + 1e-7) throw new Error(`Bar ${index + 1} is longer than its time signature.`);
      if (beats.length && !measure.rest && !voice.rest && start < length - 1e-7) {
        warnings.add('Some voices are shorter than their bars; playback pads the remaining time with silence.');
      }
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
  const voices = Math.max(1, ...score.measures.map(m => m.voices.length));
  const names = [...Array.from({ length: voices }, (_, i) => `R${i + 1}`), ...score.tuning.map(n => pitchNames[n % 12])];
  const targets = new Map(), previous = new Map();
  let barStart = 0;
  for (const measure of score.measures) {
    measure.voices.forEach((voice, vi) => {
      for (const beat of voice) for (const note of beat.notes) {
        const key = `${vi}:${note.string}`, prev = previous.get(key);
        const pos = barStart + beat.start;
        if (prev && Math.abs(prev.end - pos) < 1e-7) targets.set(prev.note, note);
        previous.set(key, { note, end: pos + beat.duration });
      }
    });
    barStart += measure.length;
  }
  const noteText = note => {
    if (!note) return '';
    const target = targets.get(note);
    const hp = note.hp ? target ? (target.fret > note.fret ? 'h' : target.fret < note.fret ? 'p' : 'l') : 'l' : '';
    const slide = note.slide ? target && ['shift', 'legato'].includes(note.slide)
      ? (target.fret > note.fret ? '/' : target.fret < note.fret ? '\\' : 's') : 's' : '';
    const bend = note.bend ? `b${Math.max(...note.bend.map(p => p.tone)) / 100}` : '';
    return `${note.fret}${note.tie ? '~' : ''}${hp}${slide}${bend}`;
  };
  return { blocks: [{ type: 'text', lines: [score.title, 'R = duration (whole notes), r = rest', 'h/p = hammer/pull, /\\ = slide, b = bend (whole steps), ~ = tie'] }, {
    type: 'tab', names,
    measures: score.measures.map(measure => {
      const positions = [...new Set(measure.voices.flatMap(v => v.map(b => b.start)))].sort((a, b) => a - b);
      const lines = names.map(() => '');
      for (const pos of positions) {
        const notes = measure.voices.flatMap(v => v.filter(b => b.start === pos).flatMap(b => b.notes));
        const labels = measure.voices.map(v => {
          const beat = v.find(b => b.start === pos);
          return beat ? `${beat.notes.length ? '' : 'r'}${beat.rhythm || Number((beat.duration / 4).toFixed(4))}` : '';
        });
        const width = Math.max(2, ...labels.map(s => s.length + 1), ...notes.map(n => noteText(n).length + 1));
        for (let i = 0; i < lines.length; i++) {
          const text = i < voices ? labels[i] || '' : noteText(notes.find(n => n.string === i - voices));
          lines[i] += text.padEnd(width, '-');
        }
      }
      return lines.map(line => line || '--');
    })
  }] };
}
