function offsets(score) {
  const result = [0];
  for (const bar of score.measures) result.push(result[result.length - 1] + bar.length);
  return result;
}

export function scoreEvents(score, first, last) {
  const starts = offsets(score);
  const begin = starts[first], end = starts[last + 1];
  const tempos = [{ pos: 0, bpm: 90 }, ...score.tempos.map(t => ({ pos: starts[t.measure] + t.position, bpm: t.bpm }))];
  tempos.sort((a, b) => a.pos - b.pos);
  const events = [];
  const active = new Map();
  for (let bar = first; bar <= last; bar++) {
    const measure = score.measures[bar];
    for (let beat = 0; beat < measure.signature[0]; beat++) {
      events.push({ pos: starts[bar] + beat * 4 / measure.signature[1], kind: 'beat', bar, beat });
    }
    measure.voices.forEach((voice, vi) => {
      for (const beat of voice) for (const note of beat.notes) {
        const pos = starts[bar] + beat.start;
        const key = `${vi}:${note.string}`;
        const previous = active.get(key);
        if (note.tie && previous && previous.midi === note.midi && Math.abs(previous.end - pos) < 1e-7) {
          previous.end = Math.min(end, pos + beat.duration);
        } else {
          const event = { pos, end: Math.min(end, pos + beat.duration), kind: 'note', midi: note.midi };
          events.push(event);
          active.set(key, event);
        }
      }
    });
  }
  events.push({ pos: end, kind: 'end' });
  events.sort((a, b) => a.pos - b.pos || Number(b.kind === 'beat') - Number(a.kind === 'beat'));
  return { events, tempos, begin, end };
}

export function secondsBetween(tempos, from, to, scale = 1) {
  let bpm = 90, pos = from, seconds = 0;
  for (const tempo of tempos) {
    if (tempo.pos <= from) { bpm = tempo.bpm; continue; }
    if (tempo.pos >= to) break;
    seconds += (tempo.pos - pos) * 60 / (bpm * scale);
    pos = tempo.pos;
    bpm = tempo.bpm;
  }
  return seconds + (to - pos) * 60 / (bpm * scale);
}

export class ScorePlayer {
  constructor(metronome) {
    this.met = metronome;
    this.running = false;
    this.onBeat = null;
    this.onEnd = null;
    this.nodes = new Set();
    this.queue = [];
  }

  start(score, first, last, loop) {
    this.met.unlock();
    this.plan = scoreEvents(score, first, last);
    this.loop = loop;
    this.baseBpm = score.tempos.find(t => t.measure === 0 && t.position === 0)?.bpm || 90;
    this.index = 0;
    this.running = true;
    this.generation = (this.generation || 0) + 1;
    this.done = false;
    this.next = this.met.ctx.currentTime + 0.08;
    this.count = this.met.countIn ? score.measures[first].signature[0] : 0;
    this.countTotal = this.count;
    this.countLength = 4 / score.measures[first].signature[1];
    this.timer = setInterval(() => this.schedule(), 25);
    this.schedule();
    this.frame(this.generation);
  }

  stop() {
    this.running = false;
    clearInterval(this.timer);
    for (const node of this.nodes) {
      try { node.stop(); } catch (error) { if (error.name !== 'InvalidStateError') throw error; }
    }
    this.nodes.clear();
    this.queue = [];
  }

  tone(time, duration, frequency, volume) {
    const ctx = this.met.ctx;
    const oscillator = ctx.createOscillator(), gain = ctx.createGain();
    oscillator.type = 'triangle';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + Math.max(0.03, duration));
    oscillator.connect(gain).connect(ctx.destination);
    this.nodes.add(oscillator);
    oscillator.onended = () => this.nodes.delete(oscillator);
    oscillator.start(time);
    oscillator.stop(time + Math.max(0.03, duration) + 0.01);
  }

  schedule() {
    const ctx = this.met.ctx;
    while (!this.done && this.next < ctx.currentTime + 0.15) {
      const scale = this.met.bpm / this.baseBpm;
      if (this.count) {
        const beat = this.countTotal - this.count--;
        this.tone(this.next, 0.05, beat === 0 ? 1500 : 1000, 0.4);
        this.queue.push({ time: this.next, kind: 'beat', beat, countIn: true });
        this.next += secondsBetween(this.plan.tempos, this.plan.begin, this.plan.begin + this.countLength, scale);
        continue;
      }
      const event = this.plan.events[this.index];
      if (event.kind === 'note') {
        const seconds = secondsBetween(this.plan.tempos, event.pos, event.end, scale);
        this.tone(this.next, Math.max(0.03, seconds), 440 * 2 ** ((event.midi - 69) / 12), 0.09);
      } else if (event.kind === 'beat') {
        this.tone(this.next, 0.05, event.beat === 0 ? 1500 : 1000, 0.4);
        this.queue.push({ ...event, time: this.next });
      } else if (!this.loop) {
        this.queue.push({ kind: 'end', time: this.next });
        this.done = true;
        continue;
      }
      if (event.kind === 'end') {
        this.index = 0;
      } else {
        const next = this.plan.events[++this.index];
        this.next += secondsBetween(this.plan.tempos, event.pos, next.pos, scale);
      }
    }
  }

  frame(generation) {
    if (!this.running || generation !== this.generation) return;
    while (this.queue.length && this.queue[0].time <= this.met.ctx.currentTime) {
      const event = this.queue.shift();
      if (event.kind === 'end') { this.stop(); if (this.onEnd) this.onEnd(); return; }
      if (this.onBeat) this.onBeat(event);
    }
    requestAnimationFrame(() => this.frame(generation));
  }
}
