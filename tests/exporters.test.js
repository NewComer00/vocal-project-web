import test from "node:test";
import assert from "node:assert/strict";
import {
  irToUfData,
  irToOpenUtauUstx,
  normalizeXStudioNotes,
  irToXStudioSvip3,
  irToSynthVSvp,
  irToVocaloidVsqx,
  irToVocaloidVpr,
  irToVocaloidVprSequence,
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

test("irToVocaloidVsqx writes VSQX4 XML with notes, lyrics, tempo, and PBS/PIT pitch controls", () => {
  const xml = irToVocaloidVsqx(makeIr());
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8" standalone="no"\?>/);
  assert.match(xml, /<vsq4 xmlns="http:\/\/www\.yamaha\.co\.jp\/vocaloid\/schema\/vsq4\/"/);
  assert.match(xml, /<resolution>480<\/resolution>/);
  assert.match(xml, /<preMeasure>1<\/preMeasure>/);
  assert.match(xml, /<t>0<\/t>\s*<v>12000<\/v>/);
  assert.match(xml, /<t>1920<\/t>\s*<playTime>1440<\/playTime>/);
  assert.match(xml, /<name><!\[CDATA\[Lead\]\]><\/name>/);
  assert.match(xml, /<vVoice>\s*<bs>4<\/bs>\s*<pc>0<\/pc>\s*<id><!\[CDATA\[BEY8C2TZLDXHZECF\]\]><\/id>\s*<name><!\[CDATA\[XinhuaV4CHN\]\]><\/name>/);
  assert.match(xml, /<singer>\s*<t>0<\/t>\s*<bs>4<\/bs>\s*<pc>0<\/pc>\s*<\/singer>/);
  assert.match(xml, /<y><!\[CDATA\[ni\]\]><\/y>/);
  assert.match(xml, /<y><!\[CDATA\[hao\]\]><\/y>/);
  assert.match(xml, /<y><!\[CDATA\[-\]\]><\/y>/);
  assert.match(xml, /<p lock="1"><!\[CDATA\[n i\]\]><\/p>/);
  assert.match(xml, /<p lock="1"><!\[CDATA\[x AU\]\]><\/p>/);
  assert.match(xml, /<p><!\[CDATA\[-\]\]><\/p>/);
  assert.match(xml, /<t>480<\/t>\s*<dur>480<\/dur>\s*<n>64<\/n>/);
  assert.doesNotMatch(xml, /<v id="T">/);
  assert.match(xml, /<pStyle>[\s\S]*?<v id="bendDep">0<\/v>[\s\S]*?<v id="bendLen">0<\/v>[\s\S]*?<v id="fallPort">0<\/v>[\s\S]*?<v id="risePort">0<\/v>[\s\S]*?<\/pStyle>/);
  assert.match(xml, /<nStyle>[\s\S]*?<v id="bendDep">0<\/v>[\s\S]*?<v id="bendLen">0<\/v>[\s\S]*?<v id="fallPort">0<\/v>[\s\S]*?<v id="risePort">0<\/v>[\s\S]*?<v id="vibLen">0<\/v>[\s\S]*?<v id="vibType">0<\/v>/);
  assert.match(xml, /<v id="S">3<\/v>/);
  assert.match(xml, /<v id="P">-7645<\/v>/);
  assert.match(xml, /<v id="P">-2730<\/v>/);
  assert.match(xml, /<v id="P">0<\/v>/);
  assert.match(xml, /<t>1680<\/t>\s*<v id="S">2<\/v>/);
  assert.match(xml, /<plane>0<\/plane>/);
  assert.ok(xml.trimEnd().endsWith("</vsq4>"));
});

test("irToVocaloidVsqx compensates Vocaloid automatic portamento at note boundaries", () => {
  const ir = makeIr([
    { key: 60, tickOn: 0, tickOff: 480, lyric: "a", phoneme: "a" },
    { key: 64, tickOn: 480, tickOff: 960, lyric: "b", phoneme: "b" },
  ]);
  ir.project.tracks[0].pitch = {
    ticks: [0, 120, 240, 360, 480, 600, 720, 840, 960],
    values: [60, 60, 60, 60, 64, 64, 64, 64, 64],
    isAbsolute: true,
  };
  const xml = irToVocaloidVsqx(ir);
  const controls = [...xml.matchAll(/<cc>\s*<t>(\d+)<\/t>\s*<v id="([SP])">(-?\d+)<\/v>\s*<\/cc>/g)]
    .map((m) => ({ tick: Number(m[1]), id: m[2], value: Number(m[3]) }));
  const boundaryPit = controls.find((c) => c.tick === 480 && c.id === "P");
  assert.ok(boundaryPit, "boundary PIT control exists");
  assert.ok(boundaryPit.value > 0, `PIT should compensate delayed portamento, got ${boundaryPit.value}`);
});

test("irToVocaloidVsqx fills audio-range PIT with zeros where pitch value is missing", () => {
  const ir = makeIr([
    { key: 60, tickOn: 0, tickOff: 25, lyric: "a", phoneme: "a" },
  ]);
  ir.project.tracks[0].pitch = {
    ticks: [0, 5, 10, 20],
    values: [60, 62, 66, 60],
    valid: [true, true, false, true],
    isAbsolute: true,
  };
  const xml = irToVocaloidVsqx(ir);
  const pitByTick = new Map([...xml.matchAll(/<cc>\s*<t>(\d+)<\/t>\s*<v id="P">(-?\d+)<\/v>\s*<\/cc>/g)]
    .map((m) => [Number(m[1]), Number(m[2])]));
  assert.deepEqual([...pitByTick.keys()], [0, 5, 10, 15, 20, 25]);
  assert.equal(pitByTick.get(0), 0);
  assert.equal(pitByTick.get(5), 8191);
  assert.equal(pitByTick.get(10), 0);
  assert.equal(pitByTick.get(15), 0);
  assert.equal(pitByTick.get(20), 0);
  assert.equal(pitByTick.get(25), 0);
});

test("irToVocaloidVsqx handles continuation and empty projects without invalid duration", () => {
  const empty = irToVocaloidVsqx({ project: { name: "Empty", tracks: [{ name: "T", notes: [] }], tempos: [{ tickPosition: 0, bpm: 120 }] } });
  assert.match(empty, /<seqName><!\[CDATA\[Empty\]\]><\/seqName>/);
  assert.doesNotMatch(empty, /<note>/);
  const tiny = irToVocaloidVsqx(makeIr([
    { key: 60, tickOn: 0, tickOff: 1, lyric: "a", phoneme: "a" },
  ]));
  assert.match(tiny, /<t>0<\/t>\s*<dur>1<\/dur>/);
});

function readStoredZipEntry(bytes, suffix) {
  const decoder = new TextDecoder();
  let pos = 0;
  while (pos + 30 <= bytes.length
    && bytes[pos] === 0x50 && bytes[pos + 1] === 0x4b
    && bytes[pos + 2] === 0x03 && bytes[pos + 3] === 0x04) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + pos);
    const size = view.getUint32(18, true);
    const nameLen = view.getUint16(26, true);
    const extraLen = view.getUint16(28, true);
    const name = decoder.decode(bytes.subarray(pos + 30, pos + 30 + nameLen));
    const dataStart = pos + 30 + nameLen + extraLen;
    if (name.endsWith(suffix)) {
      return decoder.decode(bytes.subarray(dataStart, dataStart + size));
    }
    pos = dataStart + size;
  }
  return null;
}

test("irToVocaloidVpr writes VOCALOID 5/6 VPR with locked directPitches", () => {
  const bytes = irToVocaloidVpr(makeIr());
  assert.ok(bytes instanceof Uint8Array);
  assert.deepEqual([...bytes.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  const text = readStoredZipEntry(bytes, "sequence.json");
  assert.ok(text, "VPR zip missing sequence.json");
  assert.match(text, /"directPitches":\[\{"pos":0,"value":2\.0\}/);
  const seq = JSON.parse(text);
  assert.deepEqual(seq.version, { major: 5, minor: 0, revision: 0 });
  assert.equal(seq.title, "Test <Song>");
  assert.equal(seq.voices[0].compID, "BEY8C2TZLDXHZECF");
  assert.equal(seq.voices[0].name, "XinhuaV4CHN");
  assert.equal(seq.tracks[0].type, 0);
  const part = seq.tracks[0].parts[0];
  assert.equal(part.pos, 0);
  assert.equal(part.duration, 1440);
  assert.equal(part.voice.langID, 4);
  assert.equal(part.notes.length, 3);
  assert.deepEqual(part.notes.map((n) => n.number), [60, 64, 64]);
  assert.equal(part.notes[0].lyric, "ni");
  assert.equal(part.notes[0].phoneme, "n i");
  assert.equal(part.notes[1].phoneme, "x AU");
  assert.equal(part.notes[2].lyric, "-");
  assert.equal(part.notes[2].phoneme, "-");
  const note0 = part.notes[0].directPitches;
  assert.deepEqual(note0[0], { pos: 0, value: 2 });
  assert.deepEqual(note0.find((p) => p.pos === 600), { pos: 600, value: 300 });
  assert.deepEqual(note0[note0.length - 1], { pos: 1440, value: "ZeroPitch" });
  const note1 = part.notes[1].directPitches;
  assert.equal(note1[0].pos, -480);
  assert.equal(note1[0].value, -400);
  assert.deepEqual(note1[note1.length - 1], { pos: 960, value: "ZeroPitch" });
  const pitchBend = part.controllers.find((c) => c.name === "pitchBend");
  assert.ok(pitchBend && pitchBend.events.every((e) => e.value === 0));
  const sens = part.controllers.find((c) => c.name === "pitchBendSens");
  assert.ok(sens && sens.events.every((e) => e.value === 2));
});

test("irToVocaloidVprSequence exposes the same VPR sequence JSON", () => {
  const seq = JSON.parse(irToVocaloidVprSequence(makeIr()));
  assert.equal(seq.tracks[0].parts[0].notes.length, 3);
  assert.ok(seq.tracks[0].parts[0].notes[0].directPitches.length > 0);
});
