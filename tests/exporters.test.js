import test from "node:test";
import assert from "node:assert/strict";
import {
  irToUfData,
  irToOpenUtauUstx,
  normalizeXStudioNotes,
  irToXStudioSvip3,
  irToSynthVSvp,
} from "../web/js/exporters.js";

function makeIr(notes = null) {
  return {
    formatVersion: 1,
    project: {
      name: "Test <Song>",
      tracks: [
        {
          name: "Lead",
          notes: notes || [
            { key: 60, tickOn: 0, tickOff: 480, lyric: "ni", phoneme: "ni" },
            { key: 64, tickOn: 480, tickOff: 960, lyric: "hao", phoneme: "hao" },
            { key: 64, tickOn: 960, tickOff: 1440, lyric: "-", phoneme: "" },
          ],
          pitch: {
            ticks: [0, 120, 240, 360, 480, 600, 720, 840, 960, 1080, 1200, 1320, 1440],
            values: [60, 60, 60, 60, 60, 63, 64, 64, 64, 64, 64, 64, 64],
            isAbsolute: true,
          },
        },
      ],
      timeSignatures: [{ measurePosition: 0, numerator: 4, denominator: 4 }],
      tempos: [{ tickPosition: 0, bpm: 120 }],
      measurePrefix: 0,
    },
  };
}

test("irToUfData returns pretty JSON with trailing newline", () => {
  const ir = makeIr();
  const text = irToUfData(ir);
  assert.ok(text.endsWith("\n"));
  assert.deepEqual(JSON.parse(text), ir);
});

test("irToOpenUtauUstx writes notes, continuation lyrics, minimum duration, and pitd curve", () => {
  const text = irToOpenUtauUstx(makeIr());
  assert.match(text, /ustx_version: "0\.6"/);
  assert.match(text, /resolution: 480/);
  assert.match(text, /bpm: 120/);
  assert.match(text, /lyric: "ni"/);
  assert.match(text, /lyric: "hao"/);
  assert.match(text, /lyric: "\+"/);
  assert.match(text, /snap_first: true/);
  assert.match(text, /curves:/);
  assert.match(text, /abbr: pitd/);

  const short = irToOpenUtauUstx(makeIr([
    { key: 60, tickOn: 0, tickOff: 1, lyric: "a", phoneme: "a" },
  ]));
  assert.match(short, /duration: 15/);
});

test("normalizeXStudioNotes enforces minimum/maximum duration without mutating input", () => {
  const input = [{ key: 60, tickOn: 0, tickOff: 10, lyric: "a", phoneme: "a" }];
  const snapshot = structuredClone(input);
  const normalized = normalizeXStudioNotes(input, 120);
  assert.deepEqual(input, snapshot);
  assert.equal(normalized.length, 1);
  assert.ok(normalized[0].tickOff - normalized[0].tickOn >= 58);
  assert.equal(normalized[0].lengthValidateTag, 0);

  const long = normalizeXStudioNotes([{ key: 60, tickOn: 0, tickOff: 6000, lyric: "a", phoneme: "a" }], 120);
  assert.equal(long[0].lengthValidateTag, 1);
});

test("irToXStudioSvip3 returns non-empty protobuf bytes", () => {
  const bytes = irToXStudioSvip3(makeIr());
  assert.ok(bytes instanceof Uint8Array);
  assert.ok(bytes.length > 20);
});

test("irToSynthVSvp writes version 182 project, pinyin notes, pitchControls, and Mandarin database", () => {
  const svp = JSON.parse(irToSynthVSvp(makeIr()));
  assert.equal(svp.version, 182);
  assert.equal(svp.tracks.length, 1);
  const track = svp.tracks[0];
  assert.equal(track.mainGroup.notes.length, 3);
  assert.deepEqual(track.mainGroup.notes.map((n) => n.lyrics), ["ni", "hao", "-"]);
  assert.deepEqual(track.mainGroup.notes.map((n) => n.pitch), [60, 64, 64]);
  assert.equal(track.mainGroup.notes[0].musicalType, "singing");
  assert.equal(track.mainGroup.pitchControls.length, 1);
  assert.equal(track.mainGroup.pitchControls[0].type, "curve");
  assert.equal(track.mainGroup.pitchControls[0].pitch, 60);
  assert.equal(track.mainGroup.pitchControls[0].points.length % 2, 0);
  assert.ok(track.mainGroup.pitchControls[0].points.length >= 4);
  assert.equal(track.mainRef.groupID, track.mainGroup.uuid);
  assert.equal(track.mainRef.database.language, "mandarin");
  assert.equal(track.mainRef.database.languageOverride, "mandarin");
  assert.equal(svp.renderConfig.filename, "Test _Song_");
  assert.equal(svp.renderConfig.sampleRate, 44100);
  assert.equal(svp.renderConfig.bitDepth, 16);
});
