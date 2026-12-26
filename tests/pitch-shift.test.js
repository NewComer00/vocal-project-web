import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pitchShift, encodeWav16, shiftToWav } from "../web/js/pitch_shift.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SAMPLE_RATE = 44100;

function makeSine(freq, seconds, sampleRate = SAMPLE_RATE) {
  const n = Math.round(seconds * sampleRate);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.sin((2 * Math.PI * freq * i) / sampleRate);
  return out;
}

function estimateFrequency(samples, sampleRate = SAMPLE_RATE) {
  let first = -1;
  let last = -1;
  let crossings = 0;
  const start = Math.floor(samples.length * 0.2);
  const end = Math.floor(samples.length * 0.8);
  for (let i = start + 1; i < end; i++) {
    if (samples[i - 1] < 0 && samples[i] >= 0) {
      if (first < 0) first = i;
      last = i;
      crossings++;
    }
  }
  return crossings > 1 ? ((crossings - 1) * sampleRate) / (last - first) : 0;
}

test("pitchShift preserves length and shifts pitch for positive and negative semitones", () => {
  const input = makeSine(440, 0.4);
  for (const [semitones, expectedFreq] of [[7, 659.26], [12, 880], [-5, 329.63], [-12, 220]]) {
    const output = pitchShift(input, SAMPLE_RATE, semitones);
    assert.equal(output.length, input.length, `${semitones}: length preserved`);
    assert.ok(output.every(Number.isFinite), `${semitones}: finite samples`);
    const freq = estimateFrequency(output);
    assert.ok(Math.abs(freq - expectedFreq) / expectedFreq < 0.02,
      `${semitones}: expected ${expectedFreq} Hz, got ${freq.toFixed(1)} Hz`);
  }
});

test("pitchShift handles zero transpose, silence, and very short input", () => {
  const input = makeSine(440, 0.1);
  const same = pitchShift(input, SAMPLE_RATE, 0);
  assert.notEqual(same, input, "zero transpose returns a copy");
  assert.deepEqual(same, input);

  const silence = new Float32Array(22050);
  const shiftedSilence = pitchShift(silence, SAMPLE_RATE, 12);
  assert.equal(shiftedSilence.length, silence.length);
  assert.ok(shiftedSilence.every((v) => Math.abs(v) < 1e-6));

  assert.deepEqual([...pitchShift(new Float32Array([0.25]), SAMPLE_RATE, 12)], [0.25]);
  assert.throws(() => pitchShift(input, 0, 12), /invalid sample rate/);
  assert.throws(() => pitchShift(input, SAMPLE_RATE, NaN), /invalid transpose/);
});

test("encodeWav16 writes a valid mono 16-bit PCM WAV and clamps samples", () => {
  const samples = new Float32Array([0, 0.5, -0.5, 2, -2]);
  const wav = encodeWav16(samples, 44100);
  assert.ok(wav instanceof ArrayBuffer);
  assert.equal(wav.byteLength, 44 + samples.length * 2);
  const bytes = new Uint8Array(wav);
  const text = (offset, len) => String.fromCharCode(...bytes.subarray(offset, offset + len));
  assert.equal(text(0, 4), "RIFF");
  assert.equal(text(8, 4), "WAVE");
  assert.equal(text(12, 4), "fmt ");
  assert.equal(text(36, 4), "data");
  const view = new DataView(wav);
  assert.equal(view.getUint16(20, true), 1, "PCM format");
  assert.equal(view.getUint16(22, true), 1, "mono");
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getUint32(40, true), samples.length * 2);
  assert.equal(view.getInt16(44, true), 0);
  assert.equal(view.getInt16(46, true), Math.round(0.5 * 0x7fff));
  assert.equal(view.getInt16(48, true), Math.round(-0.5 * 0x8000));
  assert.equal(view.getInt16(50, true), 0x7fff);
  assert.equal(view.getInt16(52, true), -0x8000);

  const shiftedWav = shiftToWav(makeSine(440, 0.05), SAMPLE_RATE, 12);
  assert.ok(shiftedWav instanceof ArrayBuffer);
  assert.equal(shiftedWav.byteLength, 44 + Math.round(0.05 * SAMPLE_RATE) * 2);
});

test("worker and app wire playback pitch shifting through the worker with caching", () => {
  const worker = fs.readFileSync(path.join(root, "web/js/worker.js"), "utf8");
  const app = fs.readFileSync(path.join(root, "web/js/app.js"), "utf8");
  const sw = fs.readFileSync(path.join(root, "web/sw.js"), "utf8");

  assert.match(worker, /import \{ shiftToWav \} from "\.\/pitch_shift\.js";/);
  assert.match(worker, /type === "pitch-shift"/);
  assert.match(worker, /post\("pitch-shift", \{ id, transpose, wav \}, \[wav\]\)/);

  assert.match(app, /pitchShiftCache: new Map\(\)/);
  assert.match(app, /function requestPitchShift\(/);
  assert.match(app, /type: "pitch-shift"/);
  assert.match(app, /function handlePlaybackTranspose\(/);
  assert.match(app, /state\.audioPlaybackTranspose === desired/);
  assert.match(app, /state\.pitchShiftCache\.get\(desired\)/);
  assert.match(app, /function revokePitchShiftCache\(/);
  assert.match(app, /revokePitchShiftCache\(\);/);
  assert.match(app, /playbackResumePending: false/);
  assert.match(app, /const wasPlaying = Boolean\(state\.audioUrl && \(!els\.audio\.paused \|\| state\.playbackResumePending\)\)/);
  const changeTransposeBody = app.slice(
    app.indexOf("function changeTranspose("),
    app.indexOf("function updateControls("),
  );
  assert.match(changeTransposeBody, /if \(wasPlaying\)/);
  assert.match(changeTransposeBody, /handlePlaybackTranspose\(\)/);
  assert.doesNotMatch(changeTransposeBody, /stopPlayback\(\)/);

  assert.match(sw, /"\.\/js\/pitch_shift\.js"/);
});
