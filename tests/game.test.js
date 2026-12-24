import test from "node:test";
import assert from "node:assert/strict";
import { getRmsFrames, sliceGameAudio } from "../web/js/game.js";

function sine(seconds, sr = 44100, hz = 440, amp = 0.5) {
  const out = new Float32Array(Math.round(seconds * sr));
  for (let i = 0; i < out.length; i++) out[i] = amp * Math.sin(2 * Math.PI * hz * i / sr);
  return out;
}

test("getRmsFrames computes windowed RMS with expected frame count", () => {
  const samples = new Float32Array(8).fill(0.5);
  const rms = getRmsFrames(samples, 4, 2);
  assert.equal(rms.length, 5);
  assert.ok(Math.abs(rms[1] - 0.5) < 1e-6);
  assert.ok(Math.abs(rms[2] - 0.5) < 1e-6);
  assert.ok(rms.every((v) => Number.isFinite(v) && v >= 0));
});

test("sliceGameAudio returns one chunk for short audio", () => {
  const samples = new Float32Array(4410).fill(0.1);
  const chunks = sliceGameAudio(samples, 44100, { minLengthMs: 1000 });
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].offset, 0);
  assert.equal(chunks[0].samples, samples);
});

test("sliceGameAudio keeps continuous loud audio in one chunk", () => {
  const samples = sine(2);
  const chunks = sliceGameAudio(samples, 44100);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].offset, 0);
  assert.equal(chunks[0].samples.length, samples.length);
});

test("sliceGameAudio splits on a long quiet gap and preserves offsets", () => {
  const sr = 44100;
  const samples = new Float32Array(Math.round(3 * sr));
  samples.set(sine(1, sr), 0);
  // middle second stays silent
  samples.set(sine(1, sr), Math.round(2 * sr));
  const chunks = sliceGameAudio(samples, sr);
  assert.ok(chunks.length >= 2, `expected split chunks, got ${chunks.length}`);
  assert.equal(chunks[0].offset, 0);
  assert.ok(chunks[1].offset > 0);
  for (let i = 0; i < chunks.length; i++) {
    assert.ok(chunks[i].samples.length > 0);
    if (i > 0) assert.ok(chunks[i].offset >= chunks[i - 1].offset);
  }
  const last = chunks[chunks.length - 1];
  assert.ok(last.offset + last.samples.length / sr <= 3 + 1 / sr);
});
