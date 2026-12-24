import test from "node:test";
import assert from "node:assert/strict";
import { extractHanzi, alignTranscript, chooseReading } from "../web/js/align.js";

test("extractHanzi keeps only Han characters", () => {
  assert.deepEqual(extractHanzi("你好，abc 123！"), ["你", "好"]);
  assert.deepEqual(extractHanzi(""), []);
});

test("alignTranscript matches exact pinyin and records mismatches", () => {
  const dict = { 你: "ni", 好: "hao", 吗: "ma", 绿: "lv,lu" };
  const exact = alignTranscript(["你", "好"], ["ni", "hao"], dict);
  assert.equal(exact.totalChars, 2);
  assert.equal(exact.totalTokens, 2);
  assert.equal(exact.matched, 2);
  assert.equal(exact.exact, 2);
  assert.equal(exact.mismatches, 0);
  assert.deepEqual(exact.unmatchedChars, []);
  assert.equal(exact.unmatchedTokens, 0);
  assert.equal(exact.byToken[0].char, "你");
  assert.equal(exact.byToken[1].isMatch, true);

  const mismatch = alignTranscript(["你"], ["ma"], dict);
  assert.equal(mismatch.matched, 1);
  assert.equal(mismatch.mismatches, 1);
  assert.equal(mismatch.byToken[0].isMatch, false);
  assert.deepEqual(mismatch.byToken[0].readings, ["ni"]);
});

test("alignTranscript reports unmatched chars and extra tokens", () => {
  const dict = { 你: "ni", 好: "hao", 吗: "ma" };
  const missingChar = alignTranscript(["你", "好", "吗"], ["ni", "hao"], dict);
  assert.equal(missingChar.matched, 2);
  assert.deepEqual(missingChar.unmatchedChars, ["吗"]);
  assert.equal(missingChar.unmatchedTokens, 0);

  const extraToken = alignTranscript(["你"], ["ni", "ma"], dict);
  assert.equal(extraToken.matched, 1);
  assert.equal(extraToken.unmatchedTokens, 1);
  assert.equal(extraToken.byToken[1], null);
});

test("chooseReading normalizes u/v, picks minimum edit distance, and breaks ties by primary reading", () => {
  assert.equal(chooseReading(["lv", "lu"], "lu"), "lv");
  assert.equal(chooseReading(["lv", "lu"], "lv"), "lv");
  assert.equal(chooseReading(["si", "shi"], "shi"), "shi");
  assert.equal(chooseReading(["ni", "lin"], "ln"), "lin");
  assert.equal(chooseReading([], "lu"), "lu");
  assert.equal(chooseReading(null, "lu"), "lu");
});

test("alignTranscript reading overrides resolve context polyphones like 夕 → xi", () => {
  const dict = { 夕: "xi,yi", 阳: "yang", 长: "zhang,chang", 亭: "ting" };
  const sunset = alignTranscript(["夕", "阳"], ["yi", "yang"], dict, ["xi", null]);
  assert.equal(sunset.byToken[0].isMatch, false);
  assert.deepEqual(sunset.byToken[0].readings, ["xi"]);
  assert.equal(chooseReading(sunset.byToken[0].readings, "yi"), "xi");
  const pavilion = alignTranscript(["长", "亭"], ["chang", "ting"], dict, ["chang", null]);
  assert.equal(chooseReading(pavilion.byToken[0].readings, "chang"), "chang");
});
