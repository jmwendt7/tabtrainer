import { makeFixture } from './fixture-data.js';
import { importSongsterr } from './score.js';
import { Metronome } from './metronome.js';
import { ScorePlayer } from './score-player.js';

const $ = id => document.getElementById(id);
const met = new Metronome();
const player = new ScorePlayer(met);
player.click = false;
let recorder = null;
let jsonUrl = null;
let audioUrl = null;

function status(message) { $('status').textContent = message; }
function addBeat() {
  const row = document.createElement('div');
  row.className = 'beat';
  row.innerHTML = `<div class="beat-fields">
    <label>Duration <select class="duration"><option value="1/4">Quarter</option><option value="1/8">Eighth</option><option value="1/12">Eighth triplet</option><option value="1/16">Sixteenth</option><option value="1/2">Half</option></select></label>
    <label>String <select class="string"><option value="0">1 (high E)</option><option value="1">2 (B)</option><option value="2">3 (G)</option><option value="3">4 (D)</option><option value="4">5 (A)</option><option value="5">6 (low E)</option></select></label>
    <label>Fret <input class="fret" type="number" min="0" max="24" value="0"></label>
    <label>Technique <select class="technique"><option value="none">Note</option><option value="rest">Rest</option><option value="legato">Hammer/pull to next</option><option value="slide">Slide to next</option><option value="bend">Bend up a semitone</option><option value="tie">Tie from previous</option></select></label>
    <button class="remove" type="button">Remove</button>
  </div>`;
  row.querySelector('.remove').onclick = () => row.remove();
  $('beats').append(row);
}
for (let i = 0; i < 4; i++) addBeat();
$('add').onclick = addBeat;

function fixture() {
  const number = input => input.value.trim() ? Number(input.value) : NaN;
  return makeFixture({
    bpm: number($('bpm')),
    expected: $('expected').value,
    actual: $('actual').value,
    beats: [...document.querySelectorAll('.beat')].map(row => ({
      duration: row.querySelector('.duration').value,
      string: Number(row.querySelector('.string').value),
      fret: number(row.querySelector('.fret')),
      technique: row.querySelector('.technique').value
    }))
  });
}
function clearDownloads() {
  $('result').value = '';
  $('copy-fixture').disabled = true;
  $('download-fixture').hidden = true;
  $('download-audio').hidden = true;
  if (jsonUrl) URL.revokeObjectURL(jsonUrl);
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  jsonUrl = audioUrl = null;
}
$('editor').addEventListener('input', clearDownloads);
$('editor').addEventListener('change', clearDownloads);
$('editor').addEventListener('click', e => {
  if (e.target.closest('#add, .remove')) clearDownloads();
});
function setDownload(link, blob, previousUrl, name) {
  if (previousUrl) URL.revokeObjectURL(previousUrl);
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = name;
  link.hidden = false;
  return url;
}
function generate() {
  const data = fixture();
  const text = JSON.stringify(data, null, 2);
  $('result').value = text;
  $('copy-fixture').disabled = false;
  jsonUrl = setDownload($('download-fixture'), new Blob([text], { type: 'application/json' }), jsonUrl, 'tabtrainer-fixture.json');
  return data;
}
$('build').onclick = () => {
  try { generate(); status('JSON generated. Copy or download it, then attach it to your message.'); }
  catch (error) { status(error.message); }
};
$('copy-fixture').onclick = async () => {
  try { await navigator.clipboard.writeText($('result').value); status('JSON copied. Paste it into your message.'); }
  catch { $('result').select(); status('Select and copy the JSON above, or use Download JSON.'); }
};

function finish() {
  player.stop();
  player.recordDestination = null;
  $('stop-fixture').disabled = true;
  if (recorder && recorder.state !== 'inactive') {
    recorder.stop();
  } else if (!recorder) {
    $('editor').disabled = false;
    $('play-fixture').disabled = false;
    $('record').disabled = false;
    status('Playback stopped.');
  }
}
player.onEnd = finish;
$('stop-fixture').onclick = finish;
function play(record) {
  try {
    const data = generate();
    const score = importSongsterr(data.meta, data.track, data.revision);
    met.bpm = data.revision.automations.tempo[0].bpm;
    met.unlock();
    player.recordDestination = null;
    if (record) {
      if (!window.MediaRecorder || !met.ctx.createMediaStreamDestination) throw new Error('Audio recording is not supported in this browser. You can still play the example and make a screen recording.');
      const destination = met.ctx.createMediaStreamDestination();
      const chunks = [];
      let failed = false;
      const current = new MediaRecorder(destination.stream);
      recorder = current;
      current.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      current.onerror = () => { failed = true; finish(); status('Audio recording failed. Try a screen recording instead.'); };
      current.onstop = () => {
        destination.stream.getTracks().forEach(track => track.stop());
        if (recorder === current) recorder = null;
        $('editor').disabled = false;
        $('play-fixture').disabled = false;
        $('record').disabled = false;
        if (failed) return;
        if (!chunks.length) return status('No audio was recorded. Try a screen recording instead.');
        const type = current.mimeType || chunks[0].type;
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        audioUrl = setDownload($('download-audio'), new Blob(chunks, { type }), audioUrl, `tabtrainer-audio.${ext}`);
        status('App audio ready. Download it and attach it with the JSON.');
      };
      $('download-audio').hidden = true;
      player.recordDestination = destination;
      current.start();
    }
    player.start(score, 0, 0, false);
    $('editor').disabled = true;
    $('stop-fixture').disabled = false;
    $('play-fixture').disabled = true;
    $('record').disabled = true;
    status(record ? 'Recording app audio…' : 'Playing example…');
  } catch (error) {
    finish();
    status(error.message);
  }
}
$('play-fixture').onclick = () => play(false);
$('record').onclick = () => play(true);
