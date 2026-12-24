import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import {
  extractHanzi,
  alignTranscript,
  chooseReading,
  applyContextualReadingOverrides,
} from "../web/js/align.js";
import { PINYIN_DICT } from "../web/js/pinyin_dict.js";
import { refineSyllableBoundariesFromFeatures } from "../web/js/refine.js";
import { buildVocalProject } from "../web/js/project.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const goldenPath = path.join(root, "tests/fixtures/demo-alignment-golden.json.gz");
const golden = JSON.parse(zlib.gunzipSync(fs.readFileSync(goldenPath)).toString("utf8"));
const expectedKeys = ["jingyesi", "chunxiao", "xiangsi", "dengguanquelou", "mingtian", "molihua", "songbie"];
// Pinyin truth is curated from the built-in lyrics; in 明天会更好, 地 is the
// neutral structural particle “de” in “孤独地转”, not lexical “di”. The fixture
// stores SHA-bound CTC/GAME snapshots and audio-derived MFCC/RMS feature curves.
const normPinyin = (value) => String(value || "").toLowerCase().replace(/[üv]/g, "u");

function correctedTokens(demo, refinedTokens) {
  const chars = extractHanzi(demo.text);
  const result = alignTranscript(
    chars,
    demo.rawTokens.map((token) => String(token.text || "").toLowerCase()),
    PINYIN_DICT,
    demo.expectedPinyin,
  );
  const mappedCount = result.byToken.filter(Boolean).length;
  assert.equal(mappedCount, demo.expectedPinyin.length, `${demo.key}: reference chars must map to all ASR tokens`);
  assert.deepEqual(result.unmatchedChars, [], `${demo.key}: no lyric character should be unmatched`);
  assert.equal(result.unmatchedTokens, 0, `${demo.key}: no CTC token should be unmatched`);
  return refinedTokens.map((token, index) => {
    const match = result.byToken[index];
    const source = String(token.text || "").toLowerCase();
    return { ...token, text: match ? chooseReading(match.readings, source) || source : source };
  });
}

test("alignment golden corpus covers the four poem and three vocal demos", () => {
  assert.equal(golden.version, 1);
  assert.deepEqual(golden.demos.map((demo) => demo.key), expectedKeys);
  const worker = fs.readFileSync(path.join(root, "web/js/worker.js"), "utf8");
  for (const [model, sha] of Object.entries(golden.models)) {
    assert.ok(worker.includes(sha), `${model}: fixture model hash matches the app configuration`);
  }
  for (const demo of golden.demos) {
    const audioPath = path.join(root, "web/demo", demo.audio);
    assert.ok(fs.existsSync(audioPath), `${demo.key}: demo audio exists`);
    const sha = crypto.createHash("sha256").update(fs.readFileSync(audioPath)).digest("hex");
    assert.equal(sha, demo.sha256, `${demo.key}: fixture is tied to this exact bundled audio`);
  }
});

for (const demo of golden.demos) {
  test(`${demo.label}: model token sequence aligns to curated pinyin truth`, () => {
    const chars = extractHanzi(demo.text);
    assert.equal(chars.length, demo.expectedPinyin.length, `${demo.key}: Hanzi/pinyin truth length`);
    assert.equal(demo.rawTokens.length, chars.length, `${demo.key}: captured PinyinASR token count`);
    assert.equal(demo.baselineTokens.length, chars.length);
    assert.ok(demo.expectedPinyin.every((p) => /^[a-zv]+$/.test(p)), `${demo.key}: truth uses toneless pinyin`);
    const contextual = applyContextualReadingOverrides(demo.text, demo.pinyinProReadings);
    assert.deepEqual(contextual, demo.expectedPinyin,
      `${demo.key}: contextual reading should match curated pronunciation truth`);
    const mismatches = (actual) => actual.map((from, index) =>
      normPinyin(from) === normPinyin(demo.expectedPinyin[index])
        ? null
        : { index, from, to: demo.expectedPinyin[index] },
    ).filter(Boolean);
    assert.deepEqual(mismatches(demo.rawTokens.map((token) => token.text)), demo.expected.asrMismatches,
      `${demo.key}: captured ASR confusions remain accounted for`);
    assert.deepEqual(mismatches(demo.pinyinProReadings), demo.expected.contextMismatches,
      `${demo.key}: contextual polyphone corrections remain accounted for`);

    const aligned = alignTranscript(
      chars,
      demo.rawTokens.map((token) => String(token.text || "").toLowerCase()),
      PINYIN_DICT,
      demo.expectedPinyin,
    );
    const actual = demo.rawTokens.map((token, index) => {
      const match = aligned.byToken[index];
      const source = String(token.text || "").toLowerCase();
      return match ? chooseReading(match.readings, source) || source : source;
    });
    assert.deepEqual(actual.map(normPinyin), demo.expectedPinyin.map(normPinyin));
  });

  test(`${demo.label}: RMS/MFCC boundary golden and punctuation gaps remain stable`, () => {
    const refined = refineSyllableBoundariesFromFeatures({
      tokens: demo.baselineTokens,
      duration: demo.duration,
      gameNotes: demo.gameNotes,
      baseline: demo.baseline,
      mfccVelocity: demo.mfccVelocity,
      energyEnvelope: demo.energyEnvelope,
    });
    assert.equal(refined.tokens.length, demo.expectedPinyin.length);
    for (let i = 0; i < refined.tokens.length; i++) {
      const token = refined.tokens[i];
      const expected = demo.boundaryGolden[i];
      assert.ok(Math.abs(token.start - expected.start) <= 0.015, `${demo.key} token ${i} start ${token.start}`);
      assert.ok(Math.abs(token.end - expected.end) <= 0.015, `${demo.key} token ${i} end ${token.end}`);
      assert.ok(token.start >= 0 && token.end <= demo.duration + 0.02, `${demo.key} token ${i} is inside audio`);
      assert.ok(token.end >= token.start, `${demo.key} token ${i} has a nonnegative interval`);
      assert.ok(token.peakStart >= token.start - 0.02 && token.peakStart <= token.end + 0.02,
        `${demo.key} CTC peak stays inside token ${i}`);
    }
    for (const index of demo.phraseBreaksAfter) {
      const gap = refined.tokens[index + 1].start - refined.tokens[index].end;
      assert.ok(gap >= demo.minimumPhraseGapSeconds,
        `${demo.key} punctuation after syllable ${index} keeps its acoustic gap (${gap.toFixed(3)}s)`);
    }
    assert.deepEqual(
      refined.adjustments.map((item) => ({ index: item.index, cueSource: item.cueSource })),
      demo.adjustments.map((item) => ({ index: item.index, cueSource: item.cueSource })),
      `${demo.key}: only curated ambiguous boundaries should move`,
    );
  });

  test(`${demo.label}: GAME notes receive the curated pinyin in sequence`, () => {
    const refined = refineSyllableBoundariesFromFeatures({
      tokens: demo.baselineTokens,
      duration: demo.duration,
      gameNotes: demo.gameNotes,
      baseline: demo.baseline,
      mfccVelocity: demo.mfccVelocity,
      energyEnvelope: demo.energyEnvelope,
    });
    const tokens = correctedTokens(demo, refined.tokens);
    const built = buildVocalProject({
      tokens,
      pitch: { time: [], frequency: [], confidence: [] },
      gameNotes: demo.gameNotes,
      bpm: 120,
      gridTicks: 120,
      projectName: demo.key,
    });
    assert.equal(built.stats.notes, demo.expected.notes);
    assert.equal(built.stats.leadNotes, demo.expected.leadNotes);
    assert.deepEqual(built.stats.skippedPinyin, demo.expected.skippedPinyin);
    for (const note of built.notes) {
      const tokenIndex = Number(note.sourceTokenIndex);
      assert.equal(normPinyin(note.pinyin), normPinyin(demo.expectedPinyin[tokenIndex]),
        `${demo.key} note ${note.index} must carry token ${tokenIndex}'s pinyin`);
    }
  });
}
