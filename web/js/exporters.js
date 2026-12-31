// Project exporters: OpenUtau (.ustx YAML), X Studio 3 (.svip3 protobuf),
// Synthesizer V Studio 2 (.svp JSON), VOCALOID (.vsqx XML), and UataFormatix
// Data (.ufdata JSON) intermediate format.
import { pinyinToVocaloidPhonemes } from "./vocaloid_phonemes.js";

const USTX_EXPRESSIONS = "expressions:\n  dyn:\n    name: dynamics (curve)\n    abbr: dyn\n    type: Curve\n    min: -240\n    max: 120\n    default_value: 0\n    is_flag: false\n    flag: ''\n  pitd:\n    name: pitch deviation (curve)\n    abbr: pitd\n    type: Curve\n    min: -1200\n    max: 1200\n    default_value: 0\n    is_flag: false\n    flag: ''\n  clr:\n    name: voice color\n    abbr: clr\n    type: Options\n    min: 0\n    max: -1\n    default_value: 0\n    is_flag: false\n    options: []\n  eng:\n    name: resampler engine\n    abbr: eng\n    type: Options\n    min: 0\n    max: 1\n    default_value: 0\n    is_flag: false\n    options:\n    - ''\n    - worldline\n  vel:\n    name: velocity\n    abbr: vel\n    type: Numerical\n    min: 0\n    max: 200\n    default_value: 100\n    is_flag: false\n    flag: ''\n  vol:\n    name: volume\n    abbr: vol\n    type: Numerical\n    min: 0\n    max: 200\n    default_value: 100\n    is_flag: false\n    flag: ''\n  atk:\n    name: attack\n    abbr: atk\n    type: Numerical\n    min: 0\n    max: 200\n    default_value: 100\n    is_flag: false\n    flag: ''\n  dec:\n    name: decay\n    abbr: dec\n    type: Numerical\n    min: 0\n    max: 100\n    default_value: 0\n    is_flag: false\n    flag: ''\n  gen:\n    name: gender\n    abbr: gen\n    type: Numerical\n    min: -100\n    max: 100\n    default_value: 0\n    is_flag: true\n    flag: g\n  genc:\n    name: gender (curve)\n    abbr: genc\n    type: Curve\n    min: -100\n    max: 100\n    default_value: 0\n    is_flag: false\n    flag: ''\n  bre:\n    name: breath\n    abbr: bre\n    type: Numerical\n    min: 0\n    max: 100\n    default_value: 0\n    is_flag: true\n    flag: B\n  brec:\n    name: breathiness (curve)\n    abbr: brec\n    type: Curve\n    min: -100\n    max: 100\n    default_value: 0\n    is_flag: false\n    flag: ''\n  lpf:\n    name: lowpass\n    abbr: lpf\n    type: Numerical\n    min: 0\n    max: 100\n    default_value: 0\n    is_flag: true\n    flag: H\n  mod:\n    name: modulation\n    abbr: mod\n    type: Numerical\n    min: 0\n    max: 100\n    default_value: 0\n    is_flag: false\n    flag: ''\n  alt:\n    name: alternate\n    abbr: alt\n    type: Numerical\n    min: 0\n    max: 16\n    default_value: 0\n    is_flag: false\n    flag: ''\n  shft:\n    name: tone shift\n    abbr: shft\n    type: Numerical\n    min: -36\n    max: 36\n    default_value: 0\n    is_flag: false\n    flag: ''\n  shfc:\n    name: tone shift (curve)\n    abbr: shfc\n    type: Curve\n    min: -1200\n    max: 1200\n    default_value: 0\n    is_flag: false\n    flag: ''\n  tenc:\n    name: tension (curve)\n    abbr: tenc\n    type: Curve\n    min: -100\n    max: 100\n    default_value: 0\n    is_flag: false\n    flag: ''\n  voic:\n    name: voicing (curve)\n    abbr: voic\n    type: Curve\n    min: 0\n    max: 100\n    default_value: 100\n    is_flag: false\n    flag: ''\n";

function yamlQuote(value) {
  return JSON.stringify(String(value));
}

function getBpm(ir) {
  const bpm = ir?.project?.tempos?.[0]?.bpm;
  return Number.isFinite(bpm) ? bpm : 120;
}

function findActiveNote(notes, tick) {
  let lo = 0, hi = notes.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const n = notes[mid];
    if (tick < n.tickOn) hi = mid - 1;
    else if (tick >= n.tickOff) lo = mid + 1;
    else return n;
  }
  return null;
}

function pitchAtTick(pitch, tick) {
  if (!pitch || !pitch.ticks || pitch.ticks.length === 0) return null;
  const ticks = pitch.ticks, vals = pitch.values;
  let lo = 0, hi = ticks.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ticks[mid] < tick) lo = mid + 1;
    else hi = mid;
  }
  if (lo < ticks.length && ticks[lo] === tick) return vals[lo];
  if (lo === 0) return vals[0];
  if (lo >= ticks.length) return vals[vals.length - 1];
  const a = ticks[lo - 1], b = ticks[lo];
  const va = vals[lo - 1], vb = vals[lo];
  const alpha = (tick - a) / Math.max(1e-9, b - a);
  return va + (vb - va) * alpha;
}

export function irToUfData(ir) {
  return JSON.stringify(ir, null, 2) + "\n";
}

// OpenUtau default note pitch points (Standard portamento preset:
// PortamentoStart = -40 ms, PortamentoLength = 80 ms, shape io). Using the
// default 80 ms connection instead of the 2 ms "Snap" preset keeps the
// automatic legato smooth on OpenUtau's 5-tick render grid, whose phase is
// shifted by the voicebank's preutter (leading) and is not known at export
// time. The pitd curve below subtracts the base produced by these points.
const OPENUTAU_PITCH_DATA = [
  { x: -40, y: 0, shape: "io" },
  { x: 40, y: 0, shape: "io" },
];

// C# Math.Round default (MidpointRounding.ToEven), used by OpenUtau
// TimeAxis.MsPosToTickPos when converting pitch point millisecond offsets.
function roundHalfToEven(value) {
  const floor = Math.floor(value);
  const diff = value - floor;
  if (diff < 0.5) return floor;
  if (diff > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

function openUtauMsToTick(noteTick, offsetMs, bpm, resolution = 480) {
  const msPerTick = 60000 / (bpm * resolution);
  const ticksPerMs = 1 / msPerTick;
  const noteMs = noteTick * msPerTick;
  return roundHalfToEven((noteMs + offsetMs) * ticksPerMs);
}

// Port of OpenUtau.Core.Util.MusicMath.InterpolateShape (the exporter only
// emits two pitch points with shape "io", so the spline path is not needed).
function openUtauInterpolateShape(x0, x1, y0, y1, x, shape) {
  const eps = 0.001;
  const span = x1 - x0;
  if (shape === "l") {
    if (span < eps) return y1;
    return y0 + (y1 - y0) * (x - x0) / span;
  }
  if (span < eps) return y1;
  const t = (x - x0) / span;
  if (shape === "i") {
    return y0 + (y1 - y0) * (1 - Math.cos(t * Math.PI / 2));
  }
  if (shape === "o") {
    return y0 + (y1 - y0) * Math.sin(t * Math.PI / 2);
  }
  // "io" / "sp"
  return y0 + (y1 - y0) * (1 - Math.cos(t * Math.PI)) / 2;
}

// OpenUtau note geometry written to the USTX. Length corrections (tick
// rounding, minimum duration and continuation attachment) must be finalized
// here, before any legato/snap_first transition is simulated: OpenUtau's
// PartNoteLayout derives adjacency/extension from these final durations.
const OPENUTAU_MIN_NOTE_DURATION = 15;

function finalizeOpenUtauNotes(irNotes) {
  const notes = (irNotes || [])
    .slice()
    .sort((a, b) => a.tickOn - b.tickOn)
    .map((n) => {
      const tickOn = Math.max(0, Math.round(n.tickOn));
      const rawOff = Math.max(tickOn + 1, Math.round(n.tickOff));
      const duration = Math.max(OPENUTAU_MIN_NOTE_DURATION, rawOff - tickOn);
      return { ...n, tickOn, tickOff: tickOn + duration, key: Math.round(n.key) };
    });
  for (let i = 1; i < notes.length; i++) {
    const note = notes[i];
    const prev = notes[i - 1];
    if (note.lyric !== "-" && !note.continuation) continue;
    if (note.tickOn !== prev.tickOff) {
      note.tickOn = prev.tickOff;
      if (note.tickOff - note.tickOn < OPENUTAU_MIN_NOTE_DURATION) {
        note.tickOff = note.tickOn + OPENUTAU_MIN_NOTE_DURATION;
      }
    }
  }
  return notes;
}

// Simulates the base pitch rendered by OpenUtau (RenderPhrase + PartNoteLayout)
// for the exporter's notes before the pitd curve is added:
// - OpenUtau snaps the first pitch point of a note to the previous note's tone
//   when `snap_first` is true and the notes are contiguous
//   (prev.position + prev.duration === note.position):
//     snappedY = (prev.tone - note.tone) * 10  [Y is in 0.1 semitone]
//   otherwise snappedY = 0.
// - Pitch points are converted from ms offsets to ticks, extended to cover the
//   note, then sampled on a 5-tick grid with shape interpolation; the flat note
//   pitch is replaced by the pitch-point curve relative to the active note.
// The exporter's pitd must subtract this base pitch so the final OpenUtau
// pitch equals the absolute target curve.
function openUtauBasePitchArray(notes, bpm, resolution = 480) {
  const pitchStart = 0;
  const interval = 5;
  const list = notes.map((n) => ({
    position: Math.round(n.tickOn),
    duration: Math.max(1, Math.round(n.tickOff - n.tickOn)),
    tone: Math.round(n.key),
  }));
  if (!list.length) return [];
  const lastEnd = list[list.length - 1].position + list[list.length - 1].duration;
  const length = Math.floor((lastEnd - pitchStart) / interval) + 1;
  const pitches = new Array(length).fill(0);

  let index = 0;
  for (const note of list) {
    const end = note.position + note.duration;
    while (pitchStart + index * interval < end && index < length) {
      pitches[index] = note.tone * 100;
      index++;
    }
  }
  index = Math.max(1, index);
  while (index < length) {
    pitches[index] = pitches[index - 1];
    index++;
  }

  for (let ni = 0; ni < list.length; ni++) {
    const note = list[ni];
    const noteEnd = note.position + note.duration;
    const prev = ni > 0 ? list[ni - 1] : null;
    const prevEnd = prev ? prev.position + prev.duration : -1;
    const adjacentPrev = prev !== null && prevEnd === note.position;

    // PartNoteLayout: snapped first pitch point Y (in 0.1 semitone).
    let snappedY = null;
    if (OPENUTAU_PITCH_DATA.length > 0) {
      snappedY = adjacentPrev ? (prev.tone - note.tone) * 10 : 0;
    }

    const pitchPoints = OPENUTAU_PITCH_DATA.map((p, pi) => ({
      x: openUtauMsToTick(note.position, p.x, bpm, resolution),
      y: (pi === 0 && snappedY !== null ? snappedY : p.y) * 10 + note.tone * 100,
      shape: p.shape,
      autoCompleted: false,
    }));
    if (pitchPoints.length === 0) {
      pitchPoints.push(
        { x: note.position, y: note.tone * 100, shape: "io", autoCompleted: true },
        { x: noteEnd, y: note.tone * 100, shape: "io", autoCompleted: true },
      );
    }
    if (ni === 0 && pitchPoints[0].x > pitchStart) {
      pitchPoints.unshift({ x: pitchStart, y: pitchPoints[0].y, shape: "io", autoCompleted: true });
    } else if (pitchPoints[0].x > note.position) {
      pitchPoints.unshift({ x: note.position, y: pitchPoints[0].y, shape: "io", autoCompleted: true });
    }
    if (pitchPoints[pitchPoints.length - 1].x < noteEnd) {
      pitchPoints.push({
        x: noteEnd,
        y: pitchPoints[pitchPoints.length - 1].y,
        shape: "io",
        autoCompleted: true,
      });
    }

    index = Math.max(0, Math.trunc((pitchPoints[0].x - pitchStart) / interval));
    for (let pi = 0; pi < pitchPoints.length - 1; pi++) {
      const p0 = pitchPoints[pi];
      const p1 = pitchPoints[pi + 1];
      let x = pitchStart + index * interval;
      while (x < p1.x && index < length) {
        const pitch = openUtauInterpolateShape(p0.x, p1.x, p0.y, p1.y, x, p0.shape);
        const basePitch = prev !== null && x < prevEnd ? prev.tone * 100 : note.tone * 100;
        pitches[index] += pitch - basePitch;
        index++;
        x += interval;
      }
    }
  }
  return pitches;
}

function sampleOpenUtauBasePitch(pitches, tick) {
  if (!pitches.length) return 0;
  const pos = tick / 5;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return pitches[Math.max(0, Math.min(pitches.length - 1, lo))] ?? 0;
  const a = pitches[Math.max(0, Math.min(pitches.length - 1, lo))] ?? 0;
  const b = pitches[Math.max(0, Math.min(pitches.length - 1, hi))] ?? 0;
  return a + (b - a) * (pos - lo);
}

export function irToOpenUtauUstx(ir) {
  const project = ir.project;
  const track = project.tracks[0];
  // Correct all note lengths first (including continuation attachment), then
  // use that exact finalized geometry both for the written USTX notes and for
  // the OpenUtau continuation/legato transition simulation below.
  const notes = finalizeOpenUtauNotes(track.notes || []);
  const bpm = getBpm(ir);
  const lines = [];
  lines.push(`name: ${yamlQuote(project.name || "vocal")}`);
  lines.push('comment: ""');
  lines.push('output_dir: Vocal');
  lines.push('cache_dir: UCache');
  lines.push('ustx_version: "0.6"');
  lines.push('resolution: 480');
  lines.push(`bpm: ${bpm}`);
  lines.push('beat_per_bar: 4');
  lines.push('beat_unit: 4');
  lines.push('time_signatures:');
  lines.push('  - bar_position: 0');
  lines.push('    beat_per_bar: 4');
  lines.push('    beat_unit: 4');
  lines.push('tempos:');
  lines.push('  - position: 0');
  lines.push(`    bpm: ${bpm}`);
  lines.push(USTX_EXPRESSIONS.trimEnd());
  lines.push('tracks:');
  lines.push('  - phonemizer: OpenUtau.Core.DefaultPhonemizer');
  lines.push(`    track_name: ${yamlQuote(track.name || "vocal")}`);
  lines.push('    singer: ""');
  lines.push('    mute: false');
  lines.push('    solo: false');
  lines.push('    volume: 0');
  lines.push('    pan: 0');
  lines.push('voice_parts:');
  lines.push(`  - name: ${yamlQuote(track.name || "vocal")}`);
  lines.push('    comment: ""');
  lines.push('    track_no: 0');
  lines.push('    position: 0');
  lines.push(`    duration: ${Math.max(480, notes.length ? notes[notes.length - 1].tickOff : 0)}`);
  if (notes.length === 0) {
    lines.push('    notes: []');
  } else {
    lines.push('    notes:');
    for (const n of notes) {
      let lyric;
      if (n.lyric === "-") lyric = "+";
      else if (n.phoneme && n.phoneme !== n.lyric) lyric = `${n.lyric} [${n.phoneme}]`;
      else lyric = n.lyric;
      lines.push(`      - position: ${n.tickOn}`);
      lines.push(`        duration: ${n.tickOff - n.tickOn}`);
      lines.push(`        tone: ${n.key}`);
      lines.push(`        lyric: ${yamlQuote(lyric)}`);
      lines.push('        pitch:');
      lines.push('          data:');
      lines.push('            - {x: -40, y: 0, shape: io}');
      lines.push('            - {x: 40, y: 0, shape: io}');
      lines.push('          snap_first: true');
      lines.push('        vibrato: {length: 0, period: 175, depth: 25, in: 10, out: 10, shift: 0, drift: 0, vol_link: 0}');
      lines.push('        phoneme_expressions: []');
      lines.push('        phoneme_overrides: []');
    }
  }
  // pitch curve (pitd): absolute target pitch minus OpenUtau's rendered base
  // pitch. For contiguous notes OpenUtau automatically snaps the next note's
  // first pitch point to the previous tone (snap_first legato), so subtracting
  // only the active note's tone would double-count that transition.
  const pitch = track.pitch;
  const xs = [];
  const ys = [];
  if (pitch && pitch.ticks && pitch.ticks.length && notes.length) {
    const basePitches = openUtauBasePitchArray(notes, bpm, 480);
    for (let i = 0; i < pitch.ticks.length; i++) {
      const tick = pitch.ticks[i];
      const active = findActiveNote(notes, tick);
      if (!active) continue;
      let absMidi = pitch.values[i];
      if (pitch.isAbsolute === false) absMidi = active.key + absMidi;
      const targetCents = absMidi * 100;
      const baseCents = sampleOpenUtauBasePitch(basePitches, tick);
      const dev = Math.max(-1200, Math.min(1200, Math.round(targetCents - baseCents)));
      xs.push(tick);
      ys.push(dev);
    }
  }
  if (xs.length) {
    lines.push('    curves:');
    lines.push('      - abbr: pitd');
    lines.push('        xs:');
    for (const x of xs) lines.push(`          - ${x}`);
    lines.push('        ys:');
    for (const y of ys) lines.push(`          - ${y}`);
  } else {
    lines.push('    curves: []');
  }
  lines.push('wave_parts: []');
  return lines.join('\n') + '\n';
}

// --- Minimal protobuf writer for xstudio.proto (Svip3Project) ---
class ProtoWriter {
  constructor() {
    this.chunks = [];
    this.length = 0;
  }
  bytes(arr) {
    if (!arr || arr.length === 0) return;
    this.chunks.push(arr);
    this.length += arr.length;
  }
  varint(value) {
    let v = Math.max(0, Math.floor(value));
    const out = [];
    while (v >= 0x80) {
      out.push((v % 128) | 0x80);
      v = Math.floor(v / 128);
    }
    out.push(v);
    this.bytes(new Uint8Array(out));
  }
  tag(field, wire) {
    this.varint((field << 3) | wire);
  }
  int32(field, value) {
    const v = Math.round(value);
    if (v === 0) return;
    this.tag(field, 0);
    this.varint(v >= 0 ? v : 0x100000000 + v);
  }
  sint32(field, value) {
    const v = Math.round(value);
    if (v === 0) return;
    this.tag(field, 0);
    this.varint(((v << 1) ^ (v >> 31)) >>> 0);
  }
  float(field, value) {
    if (!Number.isFinite(value) || value === 0) return;
    const buf = new ArrayBuffer(4);
    new DataView(buf).setFloat32(0, value, true);
    this.tag(field, 5);
    this.bytes(new Uint8Array(buf));
  }
  bool(field, value) {
    if (!value) return;
    this.tag(field, 0);
    this.varint(1);
  }
  string(field, value) {
    if (!value) return;
    const b = new TextEncoder().encode(String(value));
    this.tag(field, 2);
    this.varint(b.length);
    this.bytes(b);
  }
  message(field, bytes) {
    this.tag(field, 2);
    this.varint(bytes.length);
    this.bytes(bytes);
  }
  toBytes() {
    const out = new Uint8Array(this.length);
    let off = 0;
    for (const c of this.chunks) {
      out.set(c, off);
      off += c.length;
    }
    return out;
  }
}

function encodeLineNode(pos, value) {
  const w = new ProtoWriter();
  w.sint32(1, pos);
  w.float(2, value);
  return w.toBytes();
}

function encodeSvip3Note(n) {
  const w = new ProtoWriter();
  w.int32(1, n.tickOn);
  w.int32(2, n.tickOff - n.tickOn);
  w.int32(3, n.key);
  w.string(4, n.lyric === "-" ? "-" : n.lyric);
  w.string(5, n.lyric === "-" ? "" : (n.phoneme || ""));
  // consonant_len (6), has_consonant (7), user_consonant_len (8), sp_len (9), sil_len (10)
  if (n.lengthValidateTag) w.int32(11, n.lengthValidateTag);
  return w.toBytes();
}

// X Studio 3 limits (LibreSVIP libresvip/plugins/svip3/constants.py):
// MIN_NOTE_DURATION = 0.06 s, MAX_NOTE_DURATION = 6.0 s.
// Svip3NoteLengthValidateTag: NONE=0, TOO_LONG=1, TOO_SHORT=2.
const XSTUDIO_MIN_NOTE_SECONDS = 0.06;
const XSTUDIO_MAX_NOTE_SECONDS = 6.0;

// Ensure every X Studio note is at least 60 ms long without overlapping.
// Rules (in order):
// 1. A short note first expands into adjacent silence gaps (right gap first,
//    then left gap; the last note may extend past the previous song end).
// 2. If still short inside a contiguous note run, borrow ticks from the nearest
//    preceding note with slack first, then from the following notes; interior
//    notes keep their durations and boundaries shift locally. If the whole run
//    is too short, expand the run edge into adjacent gaps and retry.
// The input array is not mutated; returns cloned normalized notes.
export function normalizeXStudioNotes(irNotes, bpm, minSeconds = XSTUDIO_MIN_NOTE_SECONDS, maxSeconds = XSTUDIO_MAX_NOTE_SECONDS) {
  const safeBpm = Number.isFinite(bpm) && bpm > 0 ? bpm : 120;
  const minTicks = Math.max(1, Math.ceil(minSeconds * safeBpm * 8 - 1e-9));
  const maxTicks = maxSeconds > 0 ? Math.floor(maxSeconds * safeBpm * 8 + 1e-9) : Infinity;
  const notes = (irNotes || [])
    .map((n) => ({
      ...n,
      tickOn: Math.round(n.tickOn),
      tickOff: Math.round(n.tickOff),
      key: Math.round(n.key),
    }))
    .sort((a, b) => a.tickOn - b.tickOn);
  const n = notes.length;
  if (!n) return notes;

  // 1. Expand short notes into free gaps around them.
  for (let i = 0; i < n; i++) {
    const note = notes[i];
    let need = minTicks - (note.tickOff - note.tickOn);
    if (need <= 0) continue;
    if (i === n - 1) {
      note.tickOff += need;
      need = 0;
    } else {
      const rightGap = Math.max(0, notes[i + 1].tickOn - note.tickOff);
      const take = Math.min(need, rightGap);
      if (take > 0) {
        note.tickOff += take;
        need -= take;
      }
    }
    if (need > 0) {
      const leftLimit = i > 0 ? notes[i - 1].tickOff : 0;
      const leftGap = Math.max(0, note.tickOn - leftLimit);
      const take = Math.min(need, leftGap);
      if (take > 0) {
        note.tickOn -= take;
        need -= take;
      }
    }
  }

  // 2. Fix remaining short notes inside contiguous runs by borrowing length.
  for (let iter = 0; iter < n + 5; iter++) {
    const blocks = [];
    let start = 0;
    for (let i = 1; i <= n; i++) {
      if (i === n || notes[i].tickOn !== notes[i - 1].tickOff) {
        blocks.push([start, i - 1]);
        start = i;
      }
    }
    let changed = false;
    for (const [a, b] of blocks) {
      const count = b - a + 1;
      const required = count * minTicks;
      let total = 0;
      let deficits = 0;
      for (let k = a; k <= b; k++) {
        const dur = notes[k].tickOff - notes[k].tickOn;
        total += dur;
        if (dur < minTicks) deficits += minTicks - dur;
      }
      if (deficits === 0) continue;
      if (total < required) {
        let add = required - total;
        if (b === n - 1) {
          notes[b].tickOff += add;
          total += add;
          add = 0;
          changed = true;
        } else {
          const rightGap = Math.max(0, notes[b + 1].tickOn - notes[b].tickOff);
          if (rightGap > 0) {
            const take = Math.min(add, rightGap);
            notes[b].tickOff += take;
            total += take;
            add -= take;
            changed = true;
          }
        }
        if (add > 0) {
          const leftLimit = a > 0 ? notes[a - 1].tickOff : 0;
          const leftGap = Math.max(0, notes[a].tickOn - leftLimit);
          if (leftGap > 0) {
            const take = Math.min(add, leftGap);
            notes[a].tickOn -= take;
            total += take;
            add -= take;
            changed = true;
          }
        }
        if (add > 0) {
          // The run now touches a neighbor (or has no outer gap yet); the next
          // iteration merges runs and retries with their combined slack.
          continue;
        }
      }
      const durations = [];
      for (let k = a; k <= b; k++) durations.push(notes[k].tickOff - notes[k].tickOn);
      for (let i = 0; i < count; i++) {
        if (durations[i] >= minTicks) continue;
        let need = minTicks - durations[i];
        for (let j = i - 1; j >= 0 && need > 0; j--) {
          const slack = durations[j] - minTicks;
          if (slack > 0) {
            const take = Math.min(need, slack);
            durations[j] -= take;
            durations[i] += take;
            need -= take;
          }
        }
        for (let j = i + 1; j < count && need > 0; j++) {
          const slack = durations[j] - minTicks;
          if (slack > 0) {
            const take = Math.min(need, slack);
            durations[j] -= take;
            durations[i] += take;
            need -= take;
          }
        }
        if (need > 0) {
          // Safety fallback; should not trigger because total >= required.
          durations[i] += need;
        }
      }
      let pos = notes[a].tickOn;
      for (let k = a; k <= b; k++) {
        const dur = durations[k - a];
        notes[k].tickOn = pos;
        notes[k].tickOff = pos + dur;
        pos += dur;
      }
      changed = true;
    }
    if (!changed) break;
  }

  // Safety pass (in case of malformed/overlapping input): enforce minimum and
  // annotate LibreSVIP's length_validate_tag.
  for (let i = 0; i < n; i++) {
    const note = notes[i];
    if (note.tickOff - note.tickOn < minTicks) {
      note.tickOff = note.tickOn + minTicks;
    }
    const durTicks = note.tickOff - note.tickOn;
    note.lengthValidateTag = durTicks > maxTicks ? 1 : durTicks < minTicks ? 2 : 0;
  }
  return notes;
}

function encodeSvip3Pitch(track, notes) {
  const nodes = [];
  if (!track.pitch || !track.pitch.ticks || !track.pitch.ticks.length || !notes.length) return nodes;
  const sorted = notes.slice().sort((a, b) => a.tickOn - b.tickOn);
  let i = 0;
  while (i < sorted.length) {
    const start = sorted[i].tickOn;
    let end = sorted[i].tickOff;
    let j = i + 1;
    while (j < sorted.length && sorted[j].tickOn <= end) {
      end = Math.max(end, sorted[j].tickOff);
      j++;
    }
    if (end > start) {
      const pushSample = (tick) => {
        const active = findActiveNote(sorted, Math.min(tick, end - 1)) || sorted[i];
        let value = pitchAtTick(track.pitch, tick);
        if (value == null) value = active.key;
        if (track.pitch.isAbsolute === false) value = active.key + value;
        nodes.push(encodeLineNode(tick, value + 0.5));
      };
      nodes.push(encodeLineNode(start, -1.0));
      let tick = start;
      for (; tick <= end; tick += 5) pushSample(tick);
      if ((end - start) % 5 !== 0) pushSample(end);
      nodes.push(encodeLineNode(end, -1.0));
    }
    i = j;
  }
  return nodes;
}

function encodeSvip3Project(ir) {
  const project = ir.project;
  const track = project.tracks[0];
  const bpm = getBpm(ir);
  const notes = normalizeXStudioNotes(track.notes, bpm);
  const lastEnd = notes.length ? notes[notes.length - 1].tickOff : 0;
  const firstBarLength = 1920;
  const duration = lastEnd + firstBarLength;

  const pattern = new ProtoWriter();
  pattern.string(1, track.name || "vocal");
  pattern.int32(2, 2); // PatternType.Singing_Pattern
  pattern.int32(4, duration);
  pattern.int32(6, duration);
  for (const n of notes) pattern.message(8, encodeSvip3Note(n));
  for (const node of encodeSvip3Pitch(track, notes)) pattern.message(9, node);
  const patternBytes = pattern.toBytes();

  const singingTrack = new ProtoWriter();
  singingTrack.string(4, track.name || "vocal");
  singingTrack.string(6, "#24936E");
  singingTrack.int32(7, 2); // TrackType.Singing_Track
  singingTrack.message(8, patternBytes);
  singingTrack.string(9, "7d0c0cfc-00b3-4dca-b7b0-d20b634b531a");
  const trackBytes = singingTrack.toBytes();

  const any = new ProtoWriter();
  any.string(1, "type.googleapis.com/xstudio.proto.SingingTrack");
  any.tag(2, 2);
  any.varint(trackBytes.length);
  any.bytes(trackBytes);

  const tempo = new ProtoWriter();
  tempo.int32(2, Math.round(bpm * 100));
  const beatSize = new ProtoWriter();
  beatSize.int32(1, 4);
  beatSize.int32(2, 4);
  const beat = new ProtoWriter();
  beat.message(2, beatSize.toBytes());

  const out = new ProtoWriter();
  out.int32(3, duration);
  out.message(4, tempo.toBytes());
  out.message(5, beat.toBytes());
  out.message(6, any.toBytes());
  return out.toBytes();
}

export function irToXStudioSvip3(ir) {
  return encodeSvip3Project(ir);
}

// Synthesizer V Studio 2 (.svp) JSON export.
// Format reference: LibreSVIP libresvip/plugins/svp (SVProjectVersionCompatibility
// ABOVE_2_0_0 = 182, TICK_RATE = 1,470,000 ticks per 480-PPQN tick) and native
// SV2 2.3.0 projects (note onset/duration in blick units, pitchControls curve
// objects whose point pairs are [blick offset, semitone delta from `pitch`]).
// Notes keep GAME's 480-PPQN tick geometry and pinyin lyrics (continuation "-").
// The target absolute pitch curve is written as `pitchControls` curves over
// contiguous note blocks, so rests are not painted with a synthetic pitch.
const SV2_TICK_RATE = 1470000;
const SV2_PARAM_KEYS = [
  "pitchDelta", "vibratoEnv", "loudness", "tension", "breathiness",
  "voicing", "gender", "toneShift", "mouthOpening",
];

function sv2Uuid() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const hex = () => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, "0");
  return `${hex()}-${hex().slice(0, 4)}-4${hex().slice(1, 4)}-a${hex().slice(1, 4)}-${hex()}${hex().slice(0, 4)}`;
}

function sv2NoteUuid() {
  return sv2Uuid().replace(/-/g, "").slice(0, 16);
}

function sv2Round6(value) {
  const v = Math.round(Number(value) * 1e6) / 1e6;
  return Object.is(v, -0) ? 0 : v;
}

function sv2NoteIdTakes() {
  return {
    activeTakeId: 0,
    takes: [{ id: 0, seedDuration: 0, seedPitch: 0, seedTimbre: 0, liked: false }],
  };
}

function buildSv2PitchControls(notes, pitch) {
  if (!pitch || !Array.isArray(pitch.ticks) || !Array.isArray(pitch.values)
    || pitch.ticks.length === 0) return [];
  const sorted = notes.slice().sort((a, b) => a.tickOn - b.tickOn);
  const blocks = [];
  for (const n of sorted) {
    const start = Math.max(0, Math.round(n.tickOn));
    const end = Math.max(start + 1, Math.round(n.tickOff));
    const continuation = n.lyric === "-" || n.continuation;
    const last = blocks[blocks.length - 1];
    if (last && (start <= last.end || continuation)) {
      last.end = Math.max(last.end, end);
    } else {
      blocks.push({ start, end });
    }
  }
  const controls = [];
  for (const block of blocks) {
    const ticks = [];
    const values = [];
    const addPoint = (tick, value) => {
      if (!Number.isFinite(tick) || !Number.isFinite(value)) return;
      if (ticks.length && Math.abs(ticks[ticks.length - 1] - tick) < 1e-9) {
        values[values.length - 1] = value;
        return;
      }
      if (ticks.length && tick < ticks[ticks.length - 1]) return;
      ticks.push(tick);
      values.push(value);
    };
    const startVal = pitchAtTick(pitch, block.start);
    if (startVal == null) continue;
    addPoint(block.start, startVal);
    for (let i = 0; i < pitch.ticks.length; i++) {
      const t = Number(pitch.ticks[i]);
      if (!Number.isFinite(t) || t <= block.start || t >= block.end) continue;
      addPoint(t, Number(pitch.values[i]));
    }
    const endVal = pitchAtTick(pitch, block.end);
    if (endVal == null) continue;
    addPoint(block.end, endVal);
    if (ticks.length < 2) continue;
    const base = sv2Round6(values[0]);
    const points = [];
    for (let i = 0; i < ticks.length; i++) {
      const offset = Math.round((ticks[i] - block.start) * SV2_TICK_RATE);
      points.push(offset, sv2Round6(values[i] - base));
    }
    controls.push({
      points,
      pos: Math.round(block.start * SV2_TICK_RATE),
      pitch: base,
      id: String(controls.length + 1),
      type: "curve",
    });
  }
  return controls;
}

export function irToSynthVSvp(ir) {
  const project = ir?.project || {};
  const track = project.tracks?.[0] || {};
  const bpm = getBpm(ir);
  const projectName = String(project.name || track.name || "untitled");
  const notes = (track.notes || [])
    .filter((n) => n && Number.isFinite(n.tickOn) && Number.isFinite(n.tickOff)
      && Number.isFinite(n.key))
    .slice()
    .sort((a, b) => a.tickOn - b.tickOn)
    .map((n) => {
      const tickOn = Math.max(0, Math.round(n.tickOn));
      const tickOff = Math.max(tickOn + 1, Math.round(n.tickOff));
      return {
        ...n,
        tickOn,
        tickOff,
        key: Math.max(0, Math.min(127, Math.round(n.key))),
        lyric: String(n.lyric ?? ""),
      };
    });

  const groupUuid = sv2Uuid();
  const refUuid = sv2Uuid();
  const sv2Notes = notes.map((n) => ({
    uuid: sv2NoteUuid(),
    musicalType: "singing",
    onset: n.tickOn * SV2_TICK_RATE,
    duration: (n.tickOff - n.tickOn) * SV2_TICK_RATE,
    lyrics: n.lyric || "-",
    phonemes: "",
    accent: "",
    pitch: n.key,
    detune: 0,
    attributes: {
      dF0VbrMod: 0.0,
      evenSyllableDuration: true,
      muted: false,
    },
    takes: sv2NoteIdTakes(),
  }));

  const parameters = {};
  for (const key of SV2_PARAM_KEYS) parameters[key] = { mode: "cubic", points: [] };

  const timestamps = (Array.isArray(project.tempos) && project.tempos.length
    ? project.tempos
    : [{ tickPosition: 0, bpm }])
    .filter((t) => t && Number.isFinite(Number(t.bpm)))
    .slice()
    .sort((a, b) => (Number(a.tickPosition) || 0) - (Number(b.tickPosition) || 0))
    .map((t) => ({
      position: Math.max(0, Math.round(Number(t.tickPosition) || 0)) * SV2_TICK_RATE,
      bpm: Number(t.bpm),
    }));
  if (!timestamps.length) timestamps.push({ position: 0, bpm: Number(bpm) || 120 });

  const sourceMeters = (Array.isArray(project.timeSignatures) && project.timeSignatures.length
    ? project.timeSignatures
    : [{ measurePosition: 0, numerator: 4, denominator: 4 }])
    .filter((ts) => ts && Number.isFinite(Number(ts.numerator)) && Number.isFinite(Number(ts.denominator)))
    .slice()
    .sort((a, b) => (Number(a.measurePosition) || 0) - (Number(b.measurePosition) || 0));
  const meters = [];
  let barIndex = 0;
  let prevPos = 0;
  let prevBarTicks = 1920;
  for (let i = 0; i < sourceMeters.length; i++) {
    const ts = sourceMeters[i];
    const numerator = Math.max(1, Math.round(Number(ts.numerator)));
    const denominator = Math.max(1, Math.round(Number(ts.denominator)));
    const pos = Math.max(0, Number(ts.measurePosition) || 0);
    if (i > 0) {
      barIndex += Math.max(1, Math.round((pos - prevPos) / prevBarTicks));
    }
    meters.push({ index: barIndex, numerator, denominator });
    prevPos = pos;
    prevBarTicks = (480 * 4 * numerator) / denominator;
  }
  if (!meters.length) meters.push({ index: 0, numerator: 4, denominator: 4 });

  const safeFilename = projectName.replace(/[\\/:*?"<>|]+/g, "_").trim() || "untitled";
  const mixer = {
    gainDecibel: 0.0,
    pan: 0.0,
    mute: false,
    solo: false,
    display: true,
    fxPresetName: "",
    fxParams: {
      room: {
        enabled: false, positionX: 0.0, positionY: 0.0,
        size: 15.0, reflectionGain: 0.0,
      },
      postRoomEq: {
        enabled: false,
        filters: [
          { freq: 117.69999694824219, gain: 0.0, q: 0.709999978542328 },
          { freq: 692.7999877929688, gain: 0.0, q: 0.709999978542328 },
          { freq: 4077.699951171875, gain: 0.0, q: 0.709999978542328 },
        ],
        lowShelf: { freq: 25.0, gain: 0.0 },
      },
      compressor: { enabled: false, attack: 0.0, ratio: 4.0, threshold: -10.0 },
      reverb: {
        enabled: false, type: "clean", preDelay: 0.050000000745058,
        decay: 1.0, dryWetRatio: 0.5,
      },
    },
  };
  const svp = {
    version: 182,
    uuid: sv2Uuid(),
    time: {
      meter: meters,
      tempo: timestamps,
      startTimeSeconds: 0.0,
    },
    library: [],
    tracks: [
      {
        name: String(track.name || "vocal"),
        dispColor: "ff7db235",
        dispOrder: 0,
        renderEnabled: true,
        mixer,
        mainGroup: {
          name: "main",
          uuid: groupUuid,
          parameters,
          vocalModes: {},
          pitchControls: buildSv2PitchControls(notes, track.pitch),
          notes: sv2Notes,
          musicalScale: { type: "Major", root: "C" },
        },
        mainRef: {
          uuid: refUuid,
          groupID: groupUuid,
          blickAbsoluteBegin: 0,
          blickAbsoluteEnd: -1,
          blickOffset: 0,
          pitchOffset: 0,
          mute: false,
          isInstrumental: false,
          database: {
            name: "",
            language: "mandarin",
            phoneset: "xsampa",
            languageOverride: "mandarin",
            phonesetOverride: "xsampa",
            backendType: "",
          },
          dictionary: "",
          voice: {
            vocalModeInherited: true,
            vocalModePreset: "",
            vocalModeParams: {},
            choirSeatingSeparation: 0.699999988079071,
          },
          voicePresetName: "",
          takes: sv2NoteIdTakes(),
          timestampLMR: 0,
          timestampLRSR: 0,
        },
        groups: [],
      },
    ],
    renderConfig: {
      destination: "./",
      filename: safeFilename,
      numChannels: 1,
      aspirationFormat: "noAspiration",
      bitDepth: 16,
      sampleRate: 44100,
      exportMixDown: true,
      exportPitch: false,
      bypassPan: false,
      bypassGain: false,
      bypassEffects: false,
    },
    projectMixer: { linkRoomSettings: true },
    loopBegin: 0,
    loopEnd: 0,
    loopEnabled: false,
  };
  return JSON.stringify(svp) + "\n";
}

// --- VOCALOID VSQX4 XML ---

function vsqxCdata(value) {
  return `<![CDATA[${String(value ?? "").replace(/\]\]>/g, "]]]]><![CDATA[>")}]]>`;
}

const VSQX_PART_STYLE = [
  ["accent", 50], ["bendDep", 0], ["bendLen", 0], ["decay", 50],
  ["fallPort", 0], ["opening", 127], ["risePort", 0],
];
const VSQX_NOTE_STYLE = [
  ["accent", 50], ["bendDep", 0], ["bendLen", 0], ["decay", 50],
  ["fallPort", 0], ["opening", 127], ["risePort", 0], ["vibLen", 0], ["vibType", 0],
];

function vsqxStyleXml(indent, entries) {
  return entries.map(([id, value]) => `${indent}<v id="${id}">${value}</v>`).join("\n");
}

const VSQX_PORTAMENTO_MAX_PERCENT = 0.15;
const VSQX_BREAK_TICKS = 480;

function vsqxVocaloidInterpolation(r) {
  return r <= 0.5 ? Math.sin(r * Math.PI) / 2 : r;
}

function buildVsqxSecondsAtTick(project, bpm) {
  const raw = (Array.isArray(project.tempos) && project.tempos.length ? project.tempos : [{ tickPosition: 0, bpm }])
    .filter((t) => t && Number.isFinite(Number(t.bpm)) && Number(t.bpm) > 0)
    .map((t) => ({ tick: Math.max(0, Number(t.tickPosition) || 0), bpm: Number(t.bpm) }))
    .sort((a, b) => a.tick - b.tick);
  if (!raw.length) raw.push({ tick: 0, bpm: 120 });
  if (raw[0].tick > 0) raw.unshift({ tick: 0, bpm: raw[0].bpm });
  const points = [];
  let prevTick = 0;
  let prevSec = 0;
  let activeBpm = raw[0].bpm;
  for (const tempo of raw) {
    if (tempo.tick > prevTick) {
      prevSec += ((tempo.tick - prevTick) * 60) / (activeBpm * 480);
      prevTick = tempo.tick;
    }
    activeBpm = tempo.bpm;
    points.push({ tick: prevTick, sec: prevSec, bpm: activeBpm });
  }
  return (tick) => {
    const t = Number(tick) || 0;
    let lo = 0;
    let hi = points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (points[mid].tick <= t) lo = mid;
      else hi = mid - 1;
    }
    const seg = points[lo];
    return seg.sec + ((t - seg.tick) * 60) / (seg.bpm * 480);
  };
}

// Simulates VOCALOID's automatic portamento base pitch between adjacent notes
// (same model as LibreSVIP/UtaFormatix' relative pitch conversion). PIT is
// then written relative to this base instead of the fixed note key.
function buildVsqxBasePitchSimulator(notes, secondsAtTick) {
  if (!notes.length) return null;
  const first = notes[0];
  let current = first;
  let currentHead = secondsAtTick(current.tickOn);
  let currentDur = secondsAtTick(current.tickOff) - currentHead;
  const maxPortamentoTicks = (note) => {
    const length = note.tickOff - note.tickOn;
    let ticks = VSQX_PORTAMENTO_MAX_PERCENT * length;
    if (ticks >= 60) ticks = 60;
    else if (length <= 120) ticks = length / 2;
    const startTick = Math.trunc(note.tickOff - ticks * 1.4);
    const endTick = Math.trunc(note.tickOff - ticks * 0.4);
    const time = secondsAtTick(endTick) - secondsAtTick(startTick);
    return { ticks, time };
  };
  let maxPorta = maxPortamentoTicks(current);
  let currentPortamento = Math.min(currentDur * VSQX_PORTAMENTO_MAX_PERCENT, maxPorta.time);
  const intervals = [];
  const addConst = (start, end, key) => {
    if (!(end > start)) return;
    intervals.push({ start, end, key0: key, key1: key, glide: false });
  };
  const addGlide = (start, end, key0, key1) => {
    if (!(end > start)) return;
    intervals.push({ start, end, key0, key1, glide: key0 !== key1 });
  };
  addConst(0, currentHead, current.key);
  let prevEnd = currentHead;
  for (let ni = 1; ni < notes.length; ni++) {
    const next = notes[ni];
    if (current.tickOff > next.tickOn) continue;
    if (next.tickOn - current.tickOff >= VSQX_BREAK_TICKS) maxPorta = { ...maxPorta, time: 0 };
    const nextHead = secondsAtTick(next.tickOn);
    const nextDur = secondsAtTick(next.tickOff) - nextHead;
    if (next.tickOn > current.tickOff) {
      const currentTail = secondsAtTick(current.tickOff);
      if (prevEnd < currentTail) addConst(prevEnd, currentTail, current.key);
      current = next;
      currentHead = nextHead;
      currentDur = nextDur;
      maxPorta = maxPortamentoTicks(current);
      currentPortamento = Math.min(currentDur * VSQX_PORTAMENTO_MAX_PERCENT, maxPorta.time);
      prevEnd = currentHead;
      continue;
    }
    const nextPortamento = Math.min(nextDur * VSQX_PORTAMENTO_MAX_PERCENT, maxPorta.time);
    const middlePos = (next.lyric === "-" ? current.tickOff : (next.tickOn + current.tickOff) / 2)
      - maxPorta.ticks * 0.4;
    const middleTick = Math.trunc(middlePos);
    const interval = secondsAtTick(middleTick) - secondsAtTick(Math.trunc(middlePos - maxPorta.ticks));
    const middle = secondsAtTick(middleTick);
    let start;
    let end;
    if (interval <= maxPorta.time) {
      start = middle - currentPortamento;
      end = middle + nextPortamento;
    } else {
      start = middle - maxPorta.time;
      end = middle + maxPorta.time;
    }
    const segStart = Math.max(start, prevEnd);
    addConst(prevEnd, segStart, current.key);
    if (current.key === next.key) addConst(segStart, end, current.key);
    else addGlide(segStart, end, current.key, next.key);
    current = next;
    currentHead = nextHead;
    currentDur = nextDur;
    currentPortamento = nextPortamento;
    prevEnd = end;
    maxPorta = maxPortamentoTicks(current);
  }
  addConst(prevEnd, Infinity, current.key);
  intervals.sort((a, b) => a.start - b.start);
  return (tick) => {
    const sec = secondsAtTick(tick);
    let lo = 0;
    let hi = intervals.length - 1;
    let idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (intervals[mid].start <= sec) {
        idx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (idx < 0) return intervals[0]?.key0 ?? notes[0].key;
    const seg = intervals[idx];
    if (!seg.glide || sec >= seg.end) return seg.glide && sec >= seg.end ? seg.key1 : seg.key0;
    const r = (sec - seg.start) / Math.max(1e-9, seg.end - seg.start);
    return seg.key0 + (seg.key1 - seg.key0) * vsqxVocaloidInterpolation(r);
  };
}

const VSQX_PITCH_SAMPLE_TICKS = 5;

function buildVsqxPitchControlList(notes, pitch, secondsAtTick) {
  if (!notes.length) return [];
  const baseAtTick = buildVsqxBasePitchSimulator(notes, secondsAtTick);
  const sampleMap = new Map();
  let minTick = Infinity;
  let maxTick = -Infinity;
  const validFlags = pitch && Array.isArray(pitch.valid) ? pitch.valid : null;
  if (pitch && Array.isArray(pitch.ticks) && Array.isArray(pitch.values)) {
    for (let i = 0; i < pitch.ticks.length; i++) {
      const tick = Number(pitch.ticks[i]);
      const value = Number(pitch.values[i]);
      if (!Number.isFinite(tick)) continue;
      const rounded = Math.round(tick);
      minTick = Math.min(minTick, rounded);
      maxTick = Math.max(maxTick, rounded);
      if (!Number.isFinite(value)) continue;
      if (validFlags && validFlags[i] === false) continue;
      sampleMap.set(rounded, value);
    }
  }
  for (const note of notes) {
    minTick = Math.min(minTick, note.tickOn);
    maxTick = Math.max(maxTick, note.tickOff);
  }
  if (!Number.isFinite(minTick) || !Number.isFinite(maxTick)) return [];
  const isAbsolute = !pitch || pitch.isAbsolute !== false;
  const rangeStart = Math.max(0, Math.floor(minTick / VSQX_PITCH_SAMPLE_TICKS) * VSQX_PITCH_SAMPLE_TICKS);
  const rangeEnd = Math.ceil(maxTick / VSQX_PITCH_SAMPLE_TICKS) * VSQX_PITCH_SAMPLE_TICKS;
  const points = [];
  for (let tick = rangeStart; tick <= rangeEnd; tick += VSQX_PITCH_SAMPLE_TICKS) {
    const rawValue = sampleMap.get(tick);
    let dev = 0;
    if (rawValue !== undefined) {
      let absMidi = Number.isFinite(rawValue) ? rawValue : null;
      if (!isAbsolute) {
        const active = findActiveNote(notes, tick);
        absMidi = active ? active.key + rawValue : null;
      }
      if (absMidi != null && Number.isFinite(absMidi)) {
        const base = baseAtTick ? baseAtTick(tick) : findActiveNote(notes, tick)?.key;
        if (Number.isFinite(base)) dev = absMidi - base;
      }
    }
    points.push({ tick, dev });
  }
  // Split into sections separated by long gaps, matching Vocaloid's PBS
  // sectioning so each section gets a suitable sensitivity range.
  const sections = [];
  for (const point of points) {
    const last = sections[sections.length - 1];
    if (!last || point.tick - last[last.length - 1].tick >= VSQX_BREAK_TICKS) {
      sections.push([point]);
    } else {
      last.push(point);
    }
  }
  const controls = [];
  for (const section of sections) {
    let maxAbs = 0;
    for (const point of section) maxAbs = Math.max(maxAbs, Math.abs(point.dev));
    const pbs = Math.max(2, Math.min(24, Math.ceil(maxAbs)));
    if (pbs > 2) {
      controls.push({ tick: section[0].tick, id: "S", value: pbs, order: 0 });
      controls.push({ tick: section[section.length - 1].tick + VSQX_BREAK_TICKS / 2, id: "S", value: 2, order: 0 });
    }
    for (const point of section) {
      const pit = Math.max(-8191, Math.min(8191, Math.round((point.dev * 8191) / pbs)));
      controls.push({ tick: point.tick, id: "P", value: pit, order: 1 });
    }
  }
  controls.sort((a, b) => a.tick - b.tick || a.order - b.order);
  return controls;
}

function buildVsqxPitchControls(notes, pitch, secondsAtTick) {
  const controls = buildVsqxPitchControlList(notes, pitch, secondsAtTick);
  const lines = [];
  for (const control of controls) {
    lines.push("            <cc>");
    lines.push(`                <t>${control.tick}</t>`);
    lines.push(`                <v id="${control.id}">${control.value}</v>`);
    lines.push("            </cc>");
  }
  return lines.join("\n");
}

export function irToVocaloidVsqx(ir) {
  const project = ir?.project || {};
  const track = project.tracks?.[0] || {};
  const bpm = getBpm(ir);
  const resolution = 480;
  const rawTimeSignatures = Array.isArray(project.timeSignatures) && project.timeSignatures.length
    ? project.timeSignatures
    : [{ measurePosition: 0, numerator: 4, denominator: 4 }];
  const timeSignatures = rawTimeSignatures
    .filter((ts) => ts && Number.isFinite(Number(ts.numerator)) && Number.isFinite(Number(ts.denominator)))
    .map((ts) => ({
      measurePosition: Math.max(0, Math.round(Number(ts.measurePosition) || 0)),
      numerator: Math.max(1, Math.round(Number(ts.numerator))),
      denominator: Math.max(1, Math.round(Number(ts.denominator))),
    }))
    .sort((a, b) => a.measurePosition - b.measurePosition);
  if (!timeSignatures.length) timeSignatures.push({ measurePosition: 0, numerator: 4, denominator: 4 });
  const measurePrefix = Math.max(1, Math.round(Number(project.measurePrefix) || 0));
  const ticksInMeasure = Math.max(1, Math.round((resolution * 4 * timeSignatures[0].numerator) / timeSignatures[0].denominator));
  const tickPrefix = ticksInMeasure * measurePrefix;

  const notes = (track.notes || [])
    .filter((n) => n && Number.isFinite(n.tickOn) && Number.isFinite(n.tickOff)
      && Number.isFinite(n.key) && n.tickOff > n.tickOn)
    .map((n) => {
      const tickOn = Math.max(0, Math.round(n.tickOn));
      const tickOff = Math.max(tickOn + 1, Math.round(n.tickOff));
      return {
        tickOn,
        tickOff,
        key: Math.max(0, Math.min(127, Math.round(n.key))),
        lyric: String(n.lyric ?? ""),
      };
    })
    .sort((a, b) => a.tickOn - b.tickOn || a.tickOff - b.tickOff);
  const playTime = notes.reduce((max, n) => Math.max(max, n.tickOff), 0);

  const secondsAtTick = buildVsqxSecondsAtTick(project, bpm);

  const rawTempos = Array.isArray(project.tempos) && project.tempos.length
    ? project.tempos
    : [{ tickPosition: 0, bpm }];
  const tempos = rawTempos
    .filter((t) => t && Number.isFinite(Number(t.bpm)) && Number(t.bpm) > 0)
    .map((t, index) => ({
      tickPosition: index === 0 ? 0 : Math.max(0, Math.round(Number(t.tickPosition) || 0)) + tickPrefix,
      bpm: Number(t.bpm),
    }))
    .sort((a, b) => a.tickPosition - b.tickPosition);
  if (!tempos.length) tempos.push({ tickPosition: 0, bpm: 120 });

  const timeSigXml = timeSignatures.map((ts, index) => {
    const measure = index === 0 ? 0 : ts.measurePosition + measurePrefix;
    return [
      "        <timeSig>",
      `            <m>${measure}</m>`,
      `            <nu>${ts.numerator}</nu>`,
      `            <de>${ts.denominator}</de>`,
      "        </timeSig>",
    ].join("\n");
  }).join("\n");
  const tempoXml = tempos.map((tempo) => [
    "        <tempo>",
    `            <t>${tempo.tickPosition}</t>`,
    `            <v>${Math.max(1, Math.round(tempo.bpm * 100))}</v>`,
    "        </tempo>",
  ].join("\n")).join("\n");

  const noteXml = notes.map((note) => {
    const isContinuation = note.lyric === "-";
    const phonemes = isContinuation ? null : pinyinToVocaloidPhonemes(note.lyric);
    const phonemeLine = isContinuation
      ? "                <p><![CDATA[-]]></p>"
      : phonemes
        ? `                <p lock="1">${vsqxCdata(phonemes)}</p>`
        : "                <p><![CDATA[a]]></p>";
    return [
      "            <note>",
      `                <t>${note.tickOn}</t>`,
      `                <dur>${note.tickOff - note.tickOn}</dur>`,
      `                <n>${note.key}</n>`,
      "                <v>64</v>",
      `                <y>${vsqxCdata(note.lyric)}</y>`,
      phonemeLine,
      "                <nStyle>",
      vsqxStyleXml("                    ", VSQX_NOTE_STYLE),
      "                </nStyle>",
      "            </note>",
    ].join("\n");
  }).join("\n");

  const pitchControlsXml = buildVsqxPitchControls(notes, track.pitch, secondsAtTick);
  const partXml = notes.length ? [
    "        <vsPart>",
    `            <t>${tickPrefix}</t>`,
    `            <playTime>${playTime}</playTime>`,
    `            <name>${vsqxCdata(track.name || "vocal")}</name>`,
    `            <comment>${vsqxCdata("")}</comment>`,
    "            <sPlug>",
    "                <id><![CDATA[ACA9C502-A04B-42b5-B2EB-5CEA36D16FCE]]></id>",
    "                <name><![CDATA[VOCALOID2 Compatible Style]]></name>",
    "                <version><![CDATA[3.0.0.1]]></version>",
    "            </sPlug>",
    "            <pStyle>",
    vsqxStyleXml("                ", VSQX_PART_STYLE),
    "            </pStyle>",
    "            <singer>",
    "                <t>0</t>",
    "                <bs>4</bs>",
    "                <pc>0</pc>",
    "            </singer>",
    pitchControlsXml,
    noteXml,
    "            <plane>0</plane>",
    "        </vsPart>",
  ].filter(Boolean).join("\n") : "";

  const projectName = String(project.name || track.name || "untitled");
  const trackName = String(track.name || "vocal");
  const lines = [
    '<?xml version="1.0" encoding="UTF-8" standalone="no"?>',
    '<vsq4 xmlns="http://www.yamaha.co.jp/vocaloid/schema/vsq4/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
    '      xsi:schemaLocation="http://www.yamaha.co.jp/vocaloid/schema/vsq4/ vsq4.xsd">',
    "    <vender><![CDATA[Yamaha corporation]]></vender>",
    "    <version><![CDATA[4.0.0.3]]></version>",
    "    <vVoiceTable>",
    "        <vVoice>",
    "            <bs>4</bs>",
    "            <pc>0</pc>",
    "            <id><![CDATA[BEY8C2TZLDXHZECF]]></id>",
    "            <name><![CDATA[XinhuaV4CHN]]></name>",
    "            <vPrm>",
    "                <bre>0</bre>",
    "                <bri>0</bri>",
    "                <cle>0</cle>",
    "                <gen>0</gen>",
    "                <ope>0</ope>",
    "            </vPrm>",
    "        </vVoice>",
    "    </vVoiceTable>",
    "    <mixer>",
    "        <masterUnit>",
    "            <oDev>0</oDev>",
    "            <rLvl>0</rLvl>",
    "            <vol>0</vol>",
    "        </masterUnit>",
    "        <vsUnit>",
    "            <tNo>0</tNo>",
    "            <iGin>0</iGin>",
    "            <sLvl>-898</sLvl>",
    "            <sEnable>0</sEnable>",
    "            <m>0</m>",
    "            <s>0</s>",
    "            <pan>64</pan>",
    "            <vol>0</vol>",
    "        </vsUnit>",
    "        <monoUnit>",
    "            <iGin>0</iGin>",
    "            <sLvl>-898</sLvl>",
    "            <sEnable>0</sEnable>",
    "            <m>0</m>",
    "            <s>0</s>",
    "            <pan>64</pan>",
    "            <vol>0</vol>",
    "        </monoUnit>",
    "        <stUnit>",
    "            <iGin>0</iGin>",
    "            <m>0</m>",
    "            <s>0</s>",
    "            <vol>-129</vol>",
    "        </stUnit>",
    "    </mixer>",
    "    <masterTrack>",
    `        <seqName>${vsqxCdata(projectName)}</seqName>`,
    `        <comment>${vsqxCdata("")}</comment>`,
    `        <resolution>${resolution}</resolution>`,
    `        <preMeasure>${measurePrefix}</preMeasure>`,
    timeSigXml,
    tempoXml,
    "    </masterTrack>",
    "    <vsTrack>",
    "        <tNo>0</tNo>",
    `        <name>${vsqxCdata(trackName)}</name>`,
    `        <comment>${vsqxCdata("")}</comment>`,
    partXml,
    "    </vsTrack>",
    "    <monoTrack>",
    "    </monoTrack>",
    "    <stTrack>",
    "    </stTrack>",
    "    <aux>",
    "        <id><![CDATA[AUX_VST_HOST_CHUNK_INFO]]></id>",
    "        <content><![CDATA[VlNDSwAAAAADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=]]></content>",
    "    </aux>",
    "</vsq4>",
  ].filter(Boolean);
  return lines.join("\n") + "\n";
}

// --- VOCALOID 5/6 VPR (locked directPitches) ---

const VPR_VERSION = { major: 5, minor: 0, revision: 0 };
const VPR_MIDI_EFFECTS = [
  {
    id: "SingingSkill", isBypassed: true, isFolded: false,
    parameters: [
      { name: "Amount", value: 5 },
      { name: "Name", value: "75F04D2B-D8E4-44b8-939B-41CD101E08FD" },
      { name: "Skill", value: 5 },
    ],
  },
  {
    id: "VoiceColor", isBypassed: true, isFolded: false,
    parameters: [
      { name: "Air", value: 0 }, { name: "Breathiness", value: 0 },
      { name: "Character", value: 0 }, { name: "Exciter", value: 0 },
      { name: "Growl", value: 0 }, { name: "Mouth", value: 0 },
    ],
  },
  {
    id: "RobotVoice", isBypassed: true, isFolded: false,
    parameters: [{ name: "Mode", value: 1 }],
  },
  {
    id: "DefaultLyric", isBypassed: true, isFolded: false,
    parameters: [
      { name: "CHS", value: "a" }, { name: "ENG", value: "Ooh" },
      { name: "ESP", value: "a" }, { name: "JPN", value: "あ" },
      { name: "KOR", value: "아" },
    ],
  },
  {
    id: "Breath", isBypassed: true, isFolded: false,
    parameters: [
      { name: "Exhalation", value: 5 }, { name: "Mode", value: 1 },
      { name: "Type", value: 0 },
    ],
  },
];

// Build per-note directPitches windows from the project pitch curve with the
// same storage layout VOCALOID uses for locked/rendered pitch curves: each
// note carries all curve segments intersecting [noteStart - 2 beats,
// noteEnd + 2 beats], separated by ZeroPitch markers at segment/window edges.
function buildVprDirectPitches(notes, pitch) {
  if (!notes.length || !pitch || !Array.isArray(pitch.ticks) || !Array.isArray(pitch.values)) return new Map();
  const isAbsolute = pitch.isAbsolute !== false;
  const gridMap = new Map();
  const gridTicks = [];
  for (let i = 0; i < pitch.ticks.length; i++) {
    const tick = Number(pitch.ticks[i]);
    const value = Number(pitch.values[i]);
    if (!Number.isFinite(tick) || !Number.isFinite(value)) continue;
    const rounded = Math.round(tick);
    let absMidi = value;
    if (!isAbsolute) {
      const active = findActiveNote(notes, rounded);
      if (!active) continue;
      absMidi = active.key + value;
    }
    if (!gridMap.has(rounded)) gridTicks.push(rounded);
    gridMap.set(rounded, absMidi);
  }
  if (!gridMap.size) return new Map();
  gridTicks.sort((a, b) => a - b);
  const sampleTargetAt = (tick) => {
    let lo = 0;
    let hi = gridTicks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (gridTicks[mid] < tick) lo = mid + 1;
      else hi = mid;
    }
    if (lo < gridTicks.length && gridTicks[lo] === tick) return gridMap.get(tick);
    if (lo <= 0) return gridMap.get(gridTicks[0]);
    if (lo >= gridTicks.length) return gridMap.get(gridTicks[gridTicks.length - 1]);
    const a = gridTicks[lo - 1];
    const b = gridTicks[lo];
    const va = gridMap.get(a);
    const vb = gridMap.get(b);
    return va + (vb - va) * ((tick - a) / Math.max(1, b - a));
  };
  // VOCALOID expands directPitches as piecewise-constant samples (a point
  // holds until the next point), and the "ZeroPitch" string is a missing-pitch
  // marker rather than a reset to the note key. Keep explicit numeric points
  // across every near-zero plateau and use a small non-zero anchor so numeric
  // zero / sub-cent values cannot be treated as unset and inherit the previous
  // non-zero value.
  const encodeCents = (cents) => {
    const v = Math.abs(cents) < 0.5 ? (cents < 0 ? -2 : 2) : cents;
    return Number(v.toFixed(4));
  };

  // Split notes into contiguous phrase groups; rests break direct-pitch segments.
  const groups = [];
  for (const note of notes) {
    const last = groups[groups.length - 1];
    if (last && note.tickOn <= last.end) {
      last.end = Math.max(last.end, note.tickOff);
      last.notes.push(note);
    } else {
      groups.push({ start: note.tickOn, end: note.tickOff, notes: [note] });
    }
  }
  const groupPoints = groups.map((group) => {
    const ticks = new Set([group.start, group.end]);
    const firstGrid = Math.ceil(group.start / VSQX_PITCH_SAMPLE_TICKS) * VSQX_PITCH_SAMPLE_TICKS;
    for (let tick = firstGrid; tick <= group.end; tick += VSQX_PITCH_SAMPLE_TICKS) ticks.add(tick);
    const points = [...ticks].sort((a, b) => a - b).map((tick) => ({
      tick,
      absMidi: sampleTargetAt(tick),
    }));
    return { ...group, points };
  });
  const globalStart = groupPoints[0].start;
  const globalEnd = groupPoints[groupPoints.length - 1].end;

  const result = new Map();
  for (const note of notes) {
    const winStart = Math.max(globalStart, note.tickOn - 960);
    const winEnd = Math.min(globalEnd, note.tickOff + 960);
    const direct = [];
    for (const group of groupPoints) {
      if (group.end <= winStart || group.start >= winEnd) continue;
      const clipStart = Math.max(group.start, winStart);
      const clipEnd = Math.min(group.end, winEnd);
      if (clipEnd <= clipStart) continue;
      const seen = new Set();
      const pushPoint = (tick) => {
        if (tick < clipStart || tick >= clipEnd || seen.has(tick)) return;
        seen.add(tick);
        direct.push({
          pos: tick - note.tickOn,
          value: encodeCents((sampleTargetAt(tick) - note.key) * 100),
        });
      };
      pushPoint(clipStart);
      for (const point of group.points) pushPoint(point.tick);
      direct.push({
        pos: clipEnd - note.tickOn,
        value: "ZeroPitch",
      });
    }
    if (direct.length) result.set(note, direct);
  }
  return result;
}
function vprCrc32(bytes) {
  let table = vprCrc32.table;
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    vprCrc32.table = table;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function buildVprZip(entries) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.data || new Uint8Array(0);
    const crc = vprCrc32(data);
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 33, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    localParts.push(local, data);
    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 33, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);
    offset += local.length + data.length;
  }
  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);
  const out = new Uint8Array(offset + centralSize + end.length);
  let pos = 0;
  for (const part of localParts) { out.set(part, pos); pos += part.length; }
  for (const part of centralParts) { out.set(part, pos); pos += part.length; }
  out.set(end, pos);
  return out;
}

function stringifyVprSequence(sequence) {
  const text = JSON.stringify(sequence);
  // VOCALOID's VPR reader expects directPitch cents as floating-point JSON
  // numbers. Integer JSON tokens such as 2 can be discarded/misread, so force
  // an explicit .0 suffix for integer-valued directPitch points.
  return text.replace(/"directPitches":\[([^\]]*)\]/g, (_, body) => (
    `"directPitches":[${body.replace(/"value":(-?\d+)(?=[,}])/g, (__, n) => `"value":${n}.0`)}]`
  ));
}

export function irToVocaloidVpr(ir) {
  const project = ir?.project || {};
  const track = project.tracks?.[0] || {};
  const bpm = getBpm(ir);
  const resolution = 480;
  const rawTimeSignatures = Array.isArray(project.timeSignatures) && project.timeSignatures.length
    ? project.timeSignatures
    : [{ measurePosition: 0, numerator: 4, denominator: 4 }];
  const timeSignatures = rawTimeSignatures
    .filter((ts) => ts && Number.isFinite(Number(ts.numerator)) && Number.isFinite(Number(ts.denominator)))
    .map((ts) => ({
      measurePosition: Math.max(0, Math.round(Number(ts.measurePosition) || 0)),
      numerator: Math.max(1, Math.round(Number(ts.numerator))),
      denominator: Math.max(1, Math.round(Number(ts.denominator))),
    }))
    .sort((a, b) => a.measurePosition - b.measurePosition);
  if (!timeSignatures.length) timeSignatures.push({ measurePosition: 0, numerator: 4, denominator: 4 });
  const measurePrefix = Math.max(1, Math.round(Number(project.measurePrefix) || 0));
  const ticksInMeasure = Math.max(1, Math.round((resolution * 4 * timeSignatures[0].numerator) / timeSignatures[0].denominator));
  const tickPrefix = ticksInMeasure * measurePrefix;

  const notes = (track.notes || [])
    .filter((n) => n && Number.isFinite(n.tickOn) && Number.isFinite(n.tickOff)
      && Number.isFinite(n.key) && n.tickOff > n.tickOn)
    .map((n) => {
      const tickOn = Math.max(0, Math.round(n.tickOn));
      const tickOff = Math.max(tickOn + 1, Math.round(n.tickOff));
      return {
        tickOn,
        tickOff,
        key: Math.max(0, Math.min(127, Math.round(n.key))),
        lyric: String(n.lyric ?? ""),
      };
    })
    .sort((a, b) => a.tickOn - b.tickOn || a.tickOff - b.tickOff);
  const playTime = notes.reduce((max, n) => Math.max(max, n.tickOff), 0);
  const directPitchesByNote = buildVprDirectPitches(notes, track.pitch);

  const rawTempos = Array.isArray(project.tempos) && project.tempos.length
    ? project.tempos
    : [{ tickPosition: 0, bpm }];
  const tempos = rawTempos
    .filter((t) => t && Number.isFinite(Number(t.bpm)) && Number(t.bpm) > 0)
    .map((t, index) => ({
      pos: index === 0 ? 0 : Math.max(0, Math.round(Number(t.tickPosition) || 0)) + tickPrefix,
      value: Math.max(1, Math.round(Number(t.bpm) * 100)),
    }))
    .sort((a, b) => a.pos - b.pos);
  if (!tempos.length) tempos.push({ pos: 0, value: 12000 });

  const noteModels = notes.map((note) => {
    const isContinuation = note.lyric === "-";
    const phonemes = isContinuation ? "-" : (pinyinToVocaloidPhonemes(note.lyric) || "a");
    const duration = note.tickOff - note.tickOn;
    const model = {
      duration,
      exp: { opening: 127 },
      isProtected: false,
      langID: 4,
      lyric: note.lyric || "a",
      number: note.key,
      phoneme: phonemes,
      pos: note.tickOn,
      singingSkill: { duration: 158, weight: { pre: 64, post: 64 } },
      velocity: 64,
      vibrato: { type: 0, duration: 0 },
    };
    const direct = directPitchesByNote.get(note);
    if (direct && direct.length) model.directPitches = direct;
    return model;
  });
  const projectName = String(project.name || track.name || "untitled");
  const trackName = String(track.name || "vocal");
  const voiceId = "BEY8C2TZLDXHZECF";
  const voiceName = "XinhuaV4CHN";
  const sequence = {
    masterTrack: {
      loop: { begin: 0, end: playTime, isEnabled: true },
      samplingRate: 44100,
      tempo: {
        events: tempos,
        global: { isEnabled: false, value: 12000 },
        height: 0,
        isFolded: false,
      },
      timeSig: {
        events: timeSignatures.map((ts, index) => ({
          bar: index === 0 ? 0 : ts.measurePosition + measurePrefix,
          denom: ts.denominator,
          numer: ts.numerator,
        })),
        isFolded: false,
      },
      volume: {
        isFolded: false,
        height: 0,
        events: [{ pos: 0, value: 0 }],
      },
    },
    title: projectName,
    vender: "Yamaha Corporation",
    version: { ...VPR_VERSION },
    voices: [{ compID: voiceId, name: voiceName }],
    tracks: [{
      busNo: 0,
      color: 0,
      height: 0,
      isFolded: false,
      isMuted: false,
      isSoloMode: false,
      name: trackName,
      panpot: { isFolded: true, height: 40, events: [{ pos: 0, value: 0 }] },
      type: 0,
      volume: { isFolded: true, height: 40, events: [{ pos: 0, value: 0 }] },
      parts: notes.length ? [{
        duration: playTime,
        midiEffects: JSON.parse(JSON.stringify(VPR_MIDI_EFFECTS)),
        notes: noteModels,
        pos: 0,
        styleName: "No Effect",
        voice: { compID: voiceId, langID: 4 },
        controllers: [
          { name: "pitchBendSens", events: [{ pos: 0, value: 2 }] },
          { name: "pitchBend", events: [{ pos: 0, value: 0 }] },
        ],
      }] : [],
    }],
  };
  const encoder = new TextEncoder();
  return buildVprZip([{
    name: "Project\\sequence.json",
    data: encoder.encode(stringifyVprSequence(sequence)),
  }]);
}

export function irToVocaloidVprSequence(ir) {
  const bytes = irToVocaloidVpr(ir);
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
    if (name.endsWith("sequence.json")) {
      return decoder.decode(bytes.subarray(dataStart, dataStart + size));
    }
    pos = dataStart + size;
  }
  return "";
}
