import test from "node:test";
import assert from "node:assert/strict";
import { filterGameNotes } from "../web/js/game_notes.js";

test("keeps a final note whose offset is slightly past duration and clamps it", () => {
  const raw = [{ onset: 0.25, offset: 1.00001, pitch: 61 }];
  const notes = filterGameNotes(raw, 1);
  assert.deepEqual(notes, [{ onset: 0.25, offset: 1, pitch: 61 }]);
});

test("clamps offsets to duration and drops only empty notes", () => {
  const raw = [
    { onset: 0.2, offset: 0.5, pitch: 60 },
    { onset: 0.4, offset: 0.5, pitch: 62 },
    { onset: 1.2, offset: 1.3, pitch: 64 },
    { onset: 0.9, offset: 1.05, pitch: 65 },
  ];
  const notes = filterGameNotes(raw, 1);
  assert.deepEqual(notes, [
    { onset: 0.2, offset: 0.5, pitch: 60 },
    { onset: 0.9, offset: 1, pitch: 65 },
  ]);
});

test("sorts notes and prevents overlaps without mutating input", () => {
  const raw = [
    { onset: 0.6, offset: 0.9, pitch: 64 },
    { onset: 0, offset: 0.4, pitch: 60 },
    { onset: 0.3, offset: 0.7, pitch: 62 },
  ];
  const snapshot = structuredClone(raw);
  const notes = filterGameNotes(raw, 1);
  assert.deepEqual(raw, snapshot);
  assert.deepEqual(notes, [
    { onset: 0, offset: 0.4, pitch: 60 },
    { onset: 0.4, offset: 0.7, pitch: 62 },
    { onset: 0.7, offset: 0.9, pitch: 64 },
  ]);
});

test("drops an empty note at onset >= duration", () => {
  assert.deepEqual(filterGameNotes([{ onset: 1, offset: 1.2, pitch: 67 }], 1), []);
});
