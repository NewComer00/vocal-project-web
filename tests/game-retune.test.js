import test from "node:test";
import assert from "node:assert/strict";
import {
  retuneSkippedGameNotes,
  GAME_RETUNE_MAX_ATTEMPTS,
} from "../web/js/game_retune.js";

function baseInput(fakeInfer, overrides = {}) {
  return {
    notes: [{ onset: 0, offset: 0.4, pitch: 60 }],
    tokens: [
      { index: 0, text: "a", start: 0, end: 0.4 },
      { index: 1, text: "b", start: 0.5, end: 0.9 },
    ],
    pcm44: new Float32Array(3000),
    sr: 1000,
    duration: 3,
    infer: fakeInfer,
    ...overrides,
  };
}

test("retune budget stops attempts, keeps notes found so far, and logs skipped tokens", async () => {
  let calls = 0;
  const logs = [];
  const result = await retuneSkippedGameNotes(baseInput(
    async () => { calls++; return { notes: [], regions: 0 }; },
    { maxAttempts: 2, log: (msg) => logs.push(msg) },
  ));
  assert.equal(calls, 2);
  assert.equal(result.attempts, 2);
  assert.equal(result.budgetExhausted, true);
  assert.deepEqual(result.retuned, []);
  assert.deepEqual(result.notes, [{ onset: 0, offset: 0.4, pitch: 60 }]);
  assert.deepEqual(result.skippedTokens, ["b"]);
  assert.ok(logs.some((l) => l.includes("GAME 局部自动调参预算耗尽") && l.includes("b")));
  assert.ok(GAME_RETUNE_MAX_ATTEMPTS >= 2);
});

test("retune budget still allows a successful attempt within the limit", async () => {
  const logs = [];
  const result = await retuneSkippedGameNotes(baseInput(
    async () => ({ notes: [{ onset: 0.5, offset: 0.9, pitch: 62 }], regions: 1 }),
    { maxAttempts: 1, log: (msg) => logs.push(msg) },
  ));
  assert.equal(result.attempts, 1);
  assert.equal(result.budgetExhausted, false);
  assert.equal(result.retuned.length, 1);
  assert.deepEqual(result.skippedTokens, []);
  assert.equal(result.notes.length, 2);
  assert.ok(result.notes.some((n) => n.pitch === 62));
  assert.ok(logs.some((l) => l.includes("GAME 局部自动调参成功")));
});

test("retune elapsed-time budget stops before the next attempt", async () => {
  let calls = 0;
  let clock = 0;
  const logs = [];
  const result = await retuneSkippedGameNotes(baseInput(
    async () => { calls++; return { notes: [], regions: 0 }; },
    { maxAttempts: 99, maxElapsedMs: 50, now: () => (clock += 100), log: (msg) => logs.push(msg) },
  ));
  assert.equal(calls, 0);
  assert.equal(result.attempts, 0);
  assert.equal(result.budgetExhausted, true);
  assert.deepEqual(result.skippedTokens, ["b"]);
  assert.ok(logs.some((l) => l.includes("预算耗尽")));
});

test("retune cancellation before first attempt keeps initial notes and skips inference", async () => {
  let calls = 0;
  const result = await retuneSkippedGameNotes(baseInput(
    async () => { calls++; return { notes: [], regions: 0 }; },
    { isCancelled: () => true, yieldNow: async () => {} },
  ));
  assert.equal(calls, 0);
  assert.equal(result.attempts, 0);
  assert.equal(result.cancelled, true);
  assert.equal(result.budgetExhausted, false);
  assert.deepEqual(result.notes, [{ onset: 0, offset: 0.4, pitch: 60 }]);
  assert.deepEqual(result.skippedTokens, ["b"]);
  assert.deepEqual(result.retuned, []);
});

test("retune cancellation between attempts keeps partial notes and stops before next inference", async () => {
  let calls = 0;
  let yields = 0;
  let cancelled = false;
  const logs = [];
  const result = await retuneSkippedGameNotes(baseInput(
    async () => {
      calls++;
      return { notes: [{ onset: 0.5, offset: 0.9, pitch: 62 }], regions: 1 };
    },
    {
      tokens: [
        { index: 0, text: "a", start: 0, end: 0.4 },
        { index: 1, text: "b", start: 0.5, end: 0.9 },
        { index: 2, text: "c", start: 1.0, end: 1.4 },
      ],
      isCancelled: () => cancelled,
      yieldNow: async () => {
        yields++;
        if (yields === 2) cancelled = true;
      },
      log: (msg) => logs.push(msg),
    },
  ));
  assert.equal(yields, 2);
  assert.equal(calls, 1);
  assert.equal(result.attempts, 1);
  assert.equal(result.cancelled, true);
  assert.equal(result.budgetExhausted, false);
  assert.equal(result.retuned.length, 1);
  assert.equal(result.retuned[0].pinyin, "b");
  assert.equal(result.notes.length, 2);
  assert.ok(result.notes.some((n) => n.pitch === 60));
  assert.ok(result.notes.some((n) => n.pitch === 62));
  assert.deepEqual(result.skippedTokens, ["c"]);
});
