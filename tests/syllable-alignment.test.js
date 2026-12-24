import test from "node:test";
import assert from "node:assert/strict";
import {
  computeMfccVelocity,
  refineSyllableBoundaries,
  refineTokenBoundaries,
} from "../web/js/refine.js";

function harmonicTransitionAudio({ duration = 2.1, transition = 1.12, valley = null } = {}) {
  const sampleRate = 16000;
  const pcm = new Float32Array(Math.round(sampleRate * duration));
  for (let i = 0; i < pcm.length; i++) {
    const t = i / sampleRate;
    if (t < 0.25 || t >= 1.8) continue;
    const amplitude = valley && t >= valley[0] && t < valley[1] ? 0.02 : 0.12;
    pcm[i] = amplitude * Math.sin(2 * Math.PI * 220 * t);
    if (t >= transition) pcm[i] += 0.045 * Math.sin(2 * Math.PI * 1500 * t);
  }
  return { pcm, sampleRate, duration };
}

test("MFCC velocity highlights a timbral transition during continuous voicing", () => {
  const { pcm } = harmonicTransitionAudio();
  const velocity = computeMfccVelocity(pcm);
  let peak = Math.round(1.06 / 0.01);
  for (let i = peak + 1; i <= Math.round(1.18 / 0.01); i++) {
    if (velocity[i] > velocity[peak]) peak = i;
  }
  const background = Array.from(velocity.slice(50, 100)).sort((a, b) => a - b)[25];
  assert.ok(Math.abs(peak * 0.01 - 1.12) <= 0.04, `transition novelty peak at ${(peak * 0.01).toFixed(2)} s`);
  assert.ok(velocity[peak] > background * 5, "timbral transition is distinguishable from the sustained vowel");
});

test("note-anchored MFCC refinement corrects a shallow CTC midpoint without moving the note onset", () => {
  const { pcm, duration } = harmonicTransitionAudio();
  const raw = [
    { text: "ma", peakStart: 0.55, peakEnd: 0.57, confidence: 0.99 },
    { text: "li", peakStart: 1.35, peakEnd: 1.37, confidence: 0.99 },
  ];
  const notes = [
    { onset: 0.30, offset: 1.25, pitch: 57 },
    { onset: 1.25, offset: 1.80, pitch: 60 },
  ];
  const baseline = refineTokenBoundaries(pcm, raw, duration);
  const result = refineSyllableBoundaries(pcm, raw, duration, notes);
  const boundary = result.tokens[0].end;

  assert.equal(result.adjustments.length, 1);
  assert.ok(boundary > baseline.ends[0] + 0.10);
  assert.ok(boundary >= 1.05 && boundary <= 1.18);
  assert.equal(result.tokens[1].start, boundary);
  assert.ok(boundary < notes[1].onset - 0.02, "boundary includes onset before the voiced note nucleus");
});

test("a strong RMS valley takes precedence over a later timbral transition", () => {
  const { pcm, duration } = harmonicTransitionAudio({ valley: [0.92, 1.00] });
  const raw = [
    { text: "ma", peakStart: 0.55, peakEnd: 0.57, confidence: 0.99 },
    { text: "li", peakStart: 1.35, peakEnd: 1.37, confidence: 0.99 },
  ];
  const notes = [
    { onset: 0.30, offset: 1.25, pitch: 57 },
    { onset: 1.25, offset: 1.80, pitch: 60 },
  ];
  const baseline = refineTokenBoundaries(pcm, raw, duration);
  const result = refineSyllableBoundaries(pcm, raw, duration, notes);

  assert.ok(Math.abs(baseline.ends[0] - 0.96) < 0.05);
  assert.equal(result.tokens[0].end, baseline.ends[0]);
  assert.deepEqual(result.adjustments, []);
});

test("MFCC refinement leaves a real inter-syllable silence gap intact", () => {
  const sampleRate = 16000;
  const duration = 2.2;
  const pcm = new Float32Array(sampleRate * duration);
  for (let i = 0; i < pcm.length; i++) {
    const t = i / sampleRate;
    if ((t > 0.2 && t < 0.55) || (t > 1.3 && t < 1.8)) {
      pcm[i] = 0.15 * Math.sin(2 * Math.PI * 220 * t);
    }
  }
  const raw = [
    { text: "a", peakStart: 0.35, peakEnd: 0.37 },
    { text: "i", peakStart: 1.45, peakEnd: 1.47 },
  ];
  const notes = [
    { onset: 0.24, offset: 0.55, pitch: 57 },
    { onset: 1.32, offset: 1.80, pitch: 60 },
  ];
  const baseline = refineTokenBoundaries(pcm, raw, duration);
  const result = refineSyllableBoundaries(pcm, raw, duration, notes);

  assert.deepEqual(result.adjustments, []);
  assert.equal(result.tokens[0].end, baseline.ends[0]);
  assert.equal(result.tokens[1].start, baseline.starts[1]);
  assert.ok(result.tokens[1].start - result.tokens[0].end > 0.5);
});
