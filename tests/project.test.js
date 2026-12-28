import test from "node:test";
import assert from "node:assert/strict";
import {
  RESOLUTION,
  VOICED_CONFIDENCE_THRESHOLD,
  hzToMidi,
  midiToName,
  createPitchSampler,
  samplePitchSplice,
  alignTokensToGameNotes,
  buildVocalProject,
} from "../web/js/project.js";

test("hzToMidi and midiToName convert pitches", () => {
  assert.equal(RESOLUTION, 480);
  assert.ok(VOICED_CONFIDENCE_THRESHOLD > 0);
  assert.ok(Math.abs(hzToMidi(440) - 69) < 1e-9);
  assert.ok(Math.abs(hzToMidi(880) - 81) < 1e-9);
  assert.equal(midiToName(60), "C4");
  assert.equal(midiToName(69), "A4");
  assert.equal(midiToName(61), "C#4");
});

test("createPitchSampler filters confidence, cleans outliers, and samples with maxGap", () => {
  const sampler = createPitchSampler({
    time: [0, 0.05, 0.1, 0.15, 0.2],
    frequency: [440, 440, 880, 440, 440],
    confidence: [1, 1, 1, 1, 1],
  });
  assert.equal(sampler.frameCount, 5);
  assert.equal(sampler.voicedCount, 5);
  assert.ok(Math.abs(sampler.frames[0].midi - 69) < 0.01);
  assert.ok(Math.abs(sampler.frames[2].midi - 69) < 0.01);
  assert.ok(Math.abs(sampler.sampleAt(0.05) - 69) < 0.01);
  assert.equal(sampler.sampleAt(0.5), null);

  const filtered = createPitchSampler({
    time: [0, 0.1],
    frequency: [440, 440],
    confidence: [0.01, 1],
  });
  assert.equal(filtered.voicedCount, 1);
  assert.equal(filtered.sampleAt(0.5), null);
  assert.ok(Math.abs(filtered.sampleAt(0.1) - 69) < 0.01);
});

test("samplePitchSplice evaluates endpoints, midpoint, and clamps outside range", () => {
  const splice = { t0: 0, t1: 1, y0: 60, y1: 64, m0: 0, m1: 0 };
  assert.equal(samplePitchSplice(splice, 0), 60);
  assert.equal(samplePitchSplice(splice, 1), 64);
  assert.ok(Math.abs(samplePitchSplice(splice, 0.5) - 62) < 1e-9);
  assert.equal(samplePitchSplice(splice, -1), 60);
  assert.equal(samplePitchSplice(splice, 2), 64);
});

test("alignTokensToGameNotes performs monotonic alignment, continuations, and skips", () => {
  const oneToOne = alignTokensToGameNotes(
    [{ start: 0, end: 0.5 }, { start: 0.5, end: 1 }],
    [{ onset: 0, offset: 0.5, pitch: 60 }, { onset: 0.5, offset: 1, pitch: 62 }],
  );
  assert.deepEqual(oneToOne, [[0], [1]]);

  const continuation = alignTokensToGameNotes(
    [{ start: 0, end: 1 }],
    [{ onset: 0, offset: 0.5, pitch: 60 }, { onset: 0.5, offset: 1, pitch: 62 }],
  );
  assert.deepEqual(continuation, [[0, 1]]);

  const skipped = alignTokensToGameNotes(
    [{ start: 0, end: 0.5 }, { start: 0.5, end: 1 }],
    [{ onset: 0.5, offset: 1, pitch: 60 }],
  );
  assert.deepEqual(skipped, [[], [0]]);
});

test("alignTokensToGameNotes keeps a split note with the token where it starts", () => {
  // The middle note crosses the token boundary. Comparing only the outer
  // group endpoints used to attach it to token 2 and shift every lyric after
  // this point by one note.
  const assignments = alignTokensToGameNotes(
    [{ start: 0, end: 1 }, { start: 1, end: 2 }],
    [
      { onset: 0, offset: 0.5, pitch: 60 },
      { onset: 0.5, offset: 1.5, pitch: 62 },
      { onset: 1.5, offset: 2, pitch: 64 },
    ],
  );
  assert.deepEqual(assignments, [[0, 1], [2]]);
});

test("buildVocalProject builds IR with timing, transpose, pitch curve, and continuation", () => {
  const pitch = {
    time: [0, 0.25, 0.5, 0.75, 1],
    frequency: [261.6256, 261.6256, 261.6256, 293.6648, 293.6648],
    confidence: [1, 1, 1, 1, 1],
  };
  const built = buildVocalProject({
    tokens: [
      { index: 0, text: "ni", start: 0, end: 0.5, confidence: 0.9 },
      { index: 1, text: "hao", start: 0.5, end: 1, confidence: 0.8 },
    ],
    pitch,
    gameNotes: [
      { onset: 0, offset: 0.5, pitch: 60 },
      { onset: 0.5, offset: 1, pitch: 62 },
    ],
    bpm: 120,
    gridTicks: 120,
    projectName: "test",
    trackName: "track",
    transpose: 2,
  });

  assert.equal(built.notes.length, 2);
  assert.equal(built.notes[0].tickOn, 0);
  assert.equal(built.notes[0].tickOff, 480);
  assert.equal(built.notes[1].tickOn, 480);
  assert.equal(built.notes[1].tickOff, 960);
  assert.equal(built.notes[0].key, 62);
  assert.equal(built.notes[1].key, 64);
  assert.equal(built.notes[0].lyric, "ni");
  assert.equal(built.notes[1].lyric, "hao");
  assert.equal(built.stats.leadNotes, 2);
  assert.equal(built.stats.notes, 2);
  assert.equal(built.stats.skippedSyllables, 0);
  assert.deepEqual(built.stats.skippedPinyin, []);
  assert.equal(built.ir.project.name, "test");
  assert.equal(built.ir.project.tracks[0].name, "track");
  assert.equal(built.ir.project.tracks[0].notes.length, 2);
  assert.equal(built.ir.project.tracks[0].notes[1].lyric, "hao");
  assert.equal(built.ir.project.tracks[0].pitch.isAbsolute, true);
  assert.ok(built.ir.project.tracks[0].pitch.ticks.length > 0);
  assert.ok(built.ir.project.tracks[0].pitch.values.every(Number.isFinite));
  assert.equal(built.ir.project.tracks[0].pitch.valid.length, built.ir.project.tracks[0].pitch.ticks.length);
  assert.ok(built.ir.project.tracks[0].pitch.valid.some(Boolean));
  assert.equal(built.ir.project.tempos[0].bpm, 120);
  assert.equal(built.ir.project.timeSignatures[0].numerator, 4);

  const withContinuation = buildVocalProject({
    tokens: [{ index: 0, text: "a", start: 0, end: 1 }],
    pitch,
    gameNotes: [
      { onset: 0, offset: 0.5, pitch: 60 },
      { onset: 0.5, offset: 1, pitch: 62 },
    ],
    bpm: 120,
  });
  assert.equal(withContinuation.notes.length, 2);
  assert.equal(withContinuation.notes[0].continuation, false);
  assert.equal(withContinuation.notes[0].lyric, "a");
  assert.equal(withContinuation.notes[1].continuation, true);
  assert.equal(withContinuation.notes[1].lyric, "-");
  assert.equal(withContinuation.notes[1].phoneme, "");
  assert.equal(withContinuation.ir.project.tracks[0].notes[1].lyric, "-");
  assert.equal(withContinuation.stats.leadNotes, 1);
  assert.equal(withContinuation.stats.notes, 2);

  const skipped = buildVocalProject({
    tokens: [
      { index: 0, text: "a", start: 0, end: 0.5 },
      { index: 1, text: "b", start: 0.5, end: 1 },
    ],
    pitch,
    gameNotes: [{ onset: 0, offset: 0.5, pitch: 60 }],
    bpm: 120,
  });
  assert.deepEqual(skipped.stats.skippedPinyin, ["b"]);
  assert.equal(skipped.stats.skippedSyllables, 1);
});

test("buildVocalProject marks retuned GAME notes without leaking the flag into IR", () => {
  const pitch = {
    time: [0, 0.25, 0.5, 0.75, 1],
    frequency: [261.6256, 261.6256, 293.6648, 293.6648, 293.6648],
    confidence: [1, 1, 1, 1, 1],
  };
  const built = buildVocalProject({
    tokens: [
      { index: 0, text: "a", start: 0, end: 0.5 },
      { index: 1, text: "b", start: 0.5, end: 1 },
    ],
    pitch,
    gameNotes: [
      { onset: 0, offset: 0.5, pitch: 60 },
      { onset: 0.5, offset: 1, pitch: 62 },
    ],
    retunedNotes: [{ onset: 0.5, offset: 1, pitch: 62 }],
    bpm: 120,
  });
  assert.equal(built.notes.length, 2);
  assert.equal(built.notes[0].retuned, undefined);
  assert.equal(built.notes[1].retuned, true);
  assert.equal(built.ir.project.tracks[0].notes[0].retuned, undefined);
  assert.equal(built.ir.project.tracks[0].notes[1].retuned, undefined);
});
