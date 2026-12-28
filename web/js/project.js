// Build a vocal project (UtaFormatix Data-compatible IR) from PinyinASR
// tokens, GAME extracted notes, and the hybrid pitch curve.

export const RESOLUTION = 480;
export const VOICED_CONFIDENCE_THRESHOLD = 0.03;

export function hzToMidi(hz) {
  return 69 + 12 * Math.log2(hz / 440);
}

export function midiToName(midi) {
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const m = Math.round(midi);
  const octave = Math.floor(m / 12) - 1;
  return `${names[((m % 12) + 12) % 12]}${octave}`;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function createPitchSampler(pitch, threshold = VOICED_CONFIDENCE_THRESHOLD) {
  const n = pitch?.time?.length || 0;
  const times = new Array(n);
  const voiced = new Array(n).fill(false);
  const midis = new Array(n).fill(NaN);
  const confs = new Array(n).fill(1);
  for (let i = 0; i < n; i++) {
    const t = Number(pitch.time[i]);
    const freq = pitch.frequency ? pitch.frequency[i] : 0;
    let conf = pitch.confidence ? pitch.confidence[i] : 1;
    if (!Number.isFinite(conf)) conf = 1;
    times[i] = t;
    confs[i] = conf;
    if (Number.isFinite(t) && Number.isFinite(freq) && freq > 0 && conf >= threshold) {
      voiced[i] = true;
      midis[i] = hzToMidi(freq);
    }
  }

  // Hampel-style outlier cleanup on voiced pitch frames. A short dip/glitch
  // (e.g. a subharmonic frame during a consonant) is non-monotonic relative to
  // its ~90 ms neighborhood and is replaced by the local median. Monotonic
  // transitions, steps and normal vibrato keep their median and are preserved.
  const cleaned = midis.slice();
  const outlierWindowSec = 0.045;
  const fallbackWindowSec = 0.15;
  const outlierThreshold = 2.0;
  const collectNeighborhood = (center, windowSec) => {
    const t = times[center];
    const values = [];
    for (let j = center; j >= 0 && t - times[j] <= windowSec; j--) {
      if (voiced[j] && Number.isFinite(midis[j])) values.push(midis[j]);
    }
    for (let j = center + 1; j < n && times[j] - t <= windowSec; j++) {
      if (voiced[j] && Number.isFinite(midis[j])) values.push(midis[j]);
    }
    return values;
  };
  for (let i = 0; i < n; i++) {
    if (!voiced[i] || !Number.isFinite(midis[i])) continue;
    let neighborhood = collectNeighborhood(i, outlierWindowSec);
    if (neighborhood.length < 3) {
      neighborhood = collectNeighborhood(i, fallbackWindowSec);
    }
    if (neighborhood.length < 3) continue;
    neighborhood.sort((a, b) => a - b);
    const mid = neighborhood.length >> 1;
    const med = neighborhood.length % 2
      ? neighborhood[mid]
      : (neighborhood[mid - 1] + neighborhood[mid]) / 2;
    if (Math.abs(midis[i] - med) > outlierThreshold) {
      const octShift = Math.round((med - midis[i]) / 12) * 12;
      cleaned[i] = octShift !== 0 && Math.abs(midis[i] + octShift - med) < 1.0
        ? midis[i] + octShift
        : med;
    }
  }

  const frames = [];
  const allFrames = [];
  for (let i = 0; i < n; i++) {
    if (voiced[i] && Number.isFinite(cleaned[i])) {
      frames.push({ t: times[i], midi: cleaned[i], conf: confs[i] });
      allFrames.push({ t: times[i], midi: cleaned[i] });
    } else {
      allFrames.push({ t: times[i], midi: NaN });
    }
  }

  function sampleAt(t, maxGap = 0.12) {
    if (frames.length === 0) return null;
    let lo = 0, hi = frames.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (frames[mid].t < t) lo = mid + 1;
      else hi = mid;
    }
    const right = frames[lo];
    const left = frames[lo - 1];
    if (left && right) {
      const gap = right.t - left.t;
      if (gap <= maxGap) {
        if (t <= left.t) return left.midi;
        if (t >= right.t) return right.midi;
        const alpha = (t - left.t) / Math.max(1e-9, gap);
        return left.midi + (right.midi - left.midi) * alpha;
      }
      if (Math.abs(t - left.t) < 1e-6) return left.midi;
      if (Math.abs(t - right.t) < 1e-6) return right.midi;
      return null;
    }
    const only = left || right;
    if (only && Math.abs(t - only.t) <= maxGap) return only.midi;
    return null;
  }
  return { frames, allFrames, sampleAt, frameCount: n, voicedCount: frames.length };
}

// Cubic Hermite spline (PCHIP-style monotone tangents) used to bridge a
// continuation note that has no voiced pitch between it and the previous note.
function createPitchSplice(frames, leftIndex, rightIndex) {
  const left = frames[leftIndex];
  const right = frames[rightIndex];
  if (!left || !right) return null;
  const span = right.t - left.t;
  if (!(span > 1e-6)) return null;
  const delta = (right.midi - left.midi) / span;
  const prevLeft = frames[leftIndex - 1];
  const nextRight = frames[rightIndex + 1];
  let m0 = prevLeft
    ? (left.midi - prevLeft.midi) / Math.max(1e-6, left.t - prevLeft.t)
    : delta;
  let m1 = nextRight
    ? (nextRight.midi - right.midi) / Math.max(1e-6, nextRight.t - right.t)
    : delta;
  if (Math.abs(delta) < 1e-9) {
    m0 = 0;
    m1 = 0;
  } else {
    if (m0 * delta <= 0) m0 = 0;
    if (m1 * delta <= 0) m1 = 0;
    const a = m0 / delta;
    const b = m1 / delta;
    const r2 = a * a + b * b;
    if (r2 > 9) {
      const scale = 3 / Math.sqrt(r2);
      m0 *= scale;
      m1 *= scale;
    }
  }
  return { t0: left.t, t1: right.t, y0: left.midi, y1: right.midi, m0, m1 };
}

export function samplePitchSplice(splice, t) {
  const span = splice.t1 - splice.t0;
  if (!(span > 1e-9)) return splice.y0;
  const u = clamp((t - splice.t0) / span, 0, 1);
  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  return h00 * splice.y0 + h10 * span * splice.m0 + h01 * splice.y1 + h11 * span * splice.m1;
}

// Monotonic sequence alignment: every GAME note is assigned to one token in
// chronological order; one token may own several consecutive notes (the first
// gets the pinyin lyric, later ones are continuation notes), and an unvoiced
// token without a corresponding note may be skipped. The cost compares the
// boundary mismatch between token intervals and assigned GAME note spans, with
// a per-token deviation penalty to prefer one note per syllable unless timing
// or note count supports continuations/skips.
//
// A note's onset is also a strong ownership anchor. Without that term, a note
// crossing an ASR boundary can be charged to the following token merely because
// doing so makes the *outer end* of that token's note group closer. That shifts
// all subsequent lyrics even though the note onset is visibly inside the prior
// syllable (a common pattern in sung demos such as 茉莉花).
export function alignTokensToGameNotes(tokens, notes) {
  const M = tokens.length;
  const N = notes.length;
  const assignments = Array.from({ length: M }, () => []);
  if (!M || !N) return assignments;
  const INF = 1e30;
  // A note split (e.g. GAME splitting a falling glide) or a soft unvoiced
  // syllable skipped by GAME changes the boundary mismatch by ~0.1-0.4 s, so
  // the deviation penalty must stay below that scale; otherwise equal note
  // and token counts force a rigid 1:1 shift of the following lyrics.
  const SKIP_COST = 0.4;
  const EXTRA_COST = 0.4;
  const ONSET_OUTSIDE_COST = 2.0;
  const CENTER_OUTSIDE_COST = 0.35;
  const BOUNDARY_EPSILON = 0.02;
  const distanceToToken = (time, start, end) => {
    // Treat token intervals as [start, end): a note beginning exactly at the
    // next token's start belongs to that next token. The tiny epsilon makes an
    // exact end boundary deterministic without disturbing normal timestamps.
    if (time < start) return start - time;
    if (time >= end) return time - end + BOUNDARY_EPSILON;
    return 0;
  };
  const dp = Array.from({ length: M + 1 }, () => new Float64Array(N + 1).fill(INF));
  const backA = Array.from({ length: M + 1 }, () => new Int32Array(N + 1));
  const backK = Array.from({ length: M + 1 }, () => new Int32Array(N + 1));
  dp[0][0] = 0;
  for (let j = 1; j <= M; j++) {
    const token = tokens[j - 1];
    const ts = Number(token.start);
    const te = Number(token.end);
    // Build prefix costs once per token so the O(M·N²) dynamic program does
    // not become O(M·N³) when a sung syllable is split into many GAME notes.
    const onsetOutsidePrefix = new Float64Array(N + 1);
    const centerOutsidePrefix = new Float64Array(N + 1);
    for (let noteIndex = 0; noteIndex < N; noteIndex++) {
      const note = notes[noteIndex];
      onsetOutsidePrefix[noteIndex + 1] = onsetOutsidePrefix[noteIndex]
        + distanceToToken(note.onset, ts, te);
      centerOutsidePrefix[noteIndex + 1] = centerOutsidePrefix[noteIndex]
        + distanceToToken((note.onset + note.offset) / 2, ts, te);
    }
    // Empty token group (skipped syllable).
    for (let i = 0; i <= N; i++) {
      const c = dp[j - 1][i] + SKIP_COST;
      if (c < dp[j][i]) {
        dp[j][i] = c;
        backA[j][i] = i;
        backK[j][i] = 0;
      }
    }
    // Assign a consecutive group of notes a..i-1 to this token.
    for (let i = 1; i <= N; i++) {
      const n1 = notes[i - 1];
      for (let a = 0; a < i; a++) {
        const k = i - a;
        const n0 = notes[a];
        const onsetOutside = onsetOutsidePrefix[i] - onsetOutsidePrefix[a];
        const centerOutside = centerOutsidePrefix[i] - centerOutsidePrefix[a];
        const boundaryCost = Math.abs(ts - n0.onset) + Math.abs(te - n1.offset);
        const cost = (k - 1) * EXTRA_COST
          + boundaryCost
          + ONSET_OUTSIDE_COST * onsetOutside
          + CENTER_OUTSIDE_COST * centerOutside;
        const c = dp[j - 1][a] + cost;
        if (c < dp[j][i]) {
          dp[j][i] = c;
          backA[j][i] = a;
          backK[j][i] = k;
        }
      }
    }
  }
  let j = M;
  let i = N;
  while (j > 0) {
    const a = backA[j][i];
    const k = backK[j][i];
    if (k > 0) {
      const list = [];
      for (let idx = a; idx < a + k; idx++) list.push(idx);
      assignments[j - 1] = list;
    }
    i = a;
    j--;
  }
  return assignments;
}

export function buildVocalProject({
  tokens,
  pitch,
  gameNotes = [],
  bpm = 120,
  gridTicks = 120,
  projectName = "vocal",
  trackName = "vocal",
  transpose = 0,
  threshold = VOICED_CONFIDENCE_THRESHOLD,
  retunedNotes = [],
}) {
  const safeBpm = clamp(Number(bpm) || 120, 30, 300);
  const safeTranspose = clamp(Math.round(Number(transpose) || 0), -24, 24);
  const safeGrid = Math.max(15, Math.round(Number(gridTicks) || 120));
  const ticksPerSec = (safeBpm * RESOLUTION) / 60;
  const sampler = createPitchSampler(pitch, threshold);
  const sortedTokens = (tokens || [])
    .filter((t) => t && Number.isFinite(t.start) && Number.isFinite(t.end) && t.end > t.start)
    .slice()
    .sort((a, b) => a.start - b.start);
  const notes = (gameNotes || [])
    .filter((n) => n && Number.isFinite(n.onset) && Number.isFinite(n.offset)
      && n.offset > n.onset && Number.isFinite(n.pitch))
    .slice()
    .sort((a, b) => a.onset - b.onset || a.offset - b.offset);

  const retunedMeta = (Array.isArray(retunedNotes) ? retunedNotes : [])
    .map((r) => ({
      onset: Number(r && r.onset),
      offset: Number(r && r.offset),
      pitch: Number(r && r.pitch),
    }))
    .filter((r) => Number.isFinite(r.onset) && Number.isFinite(r.offset) && Number.isFinite(r.pitch));
  const isRetunedGameNote = (gn) => retunedMeta.some((r) =>
    Math.abs(gn.onset - r.onset) < 0.005
    && Math.abs(gn.offset - r.offset) < 0.005
    && Math.abs(gn.pitch - r.pitch) < 0.25);
  const assignments = alignTokensToGameNotes(sortedTokens, notes);
  const rawNotes = [];
  const skippedPinyin = [];
  let skippedTokens = 0;
  for (let j = 0; j < sortedTokens.length; j++) {
    const token = sortedTokens[j];
    const assigned = assignments[j];
    const pinyin = String(token.text || "").toLowerCase();
    if (!assigned || assigned.length === 0) {
      skippedTokens++;
      skippedPinyin.push(pinyin);
      continue;
    }
    for (let k = 0; k < assigned.length; k++) {
      const gn = notes[assigned[k]];
      const continuation = k > 0;
      const notePitch = gn.pitch + safeTranspose;
      rawNotes.push({
        continuation,
        key: clamp(Math.round(notePitch), 0, 127),
        pitch: notePitch,
        rawStart: Number(gn.onset),
        rawEnd: Number(gn.offset),
        lyric: continuation ? "-" : pinyin,
        phoneme: continuation ? "" : pinyin,
        pinyin,
        confidence: token.confidence ?? null,
        sourceTokenIndex: token.index ?? j,
      });
      if (isRetunedGameNote(gn)) rawNotes[rawNotes.length - 1].retuned = true;
    }
  }

  // If a continuation note is somehow detached from the previous note, pull
  // its head back to the previous note end and bridge any unvoiced gap with a
  // spline-interpolated pitch (normally GAME notes are already contiguous).
  const pitchSplices = [];
  for (let i = 0; i < rawNotes.length; i++) {
    const n = rawNotes[i];
    if (!n.continuation) continue;
    const prev = rawNotes[i - 1];
    if (!prev) {
      n.continuation = false;
      n.lyric = n.pinyin;
      n.phoneme = n.pinyin;
      continue;
    }
    if (n.rawStart > prev.rawEnd + 1e-6) {
      const origStart = n.rawStart;
      n.rawStart = prev.rawEnd;
      const frames = sampler.frames;
      const hasPitchInside = frames.some((f) => f.t > prev.rawEnd + 1e-6 && f.t < origStart - 1e-6);
      if (!hasPitchInside) {
        let li = -1;
        for (let k = frames.length - 1; k >= 0; k--) {
          if (frames[k].t <= prev.rawEnd + 1e-4) { li = k; break; }
        }
        let ri = -1;
        for (let k = 0; k < frames.length; k++) {
          if (frames[k].t >= origStart - 1e-4) { ri = k; break; }
        }
        if (li >= 0 && ri > li) {
          const splice = createPitchSplice(frames, li, ri);
          if (splice) pitchSplices.push({ ...splice, gapStart: prev.rawEnd, gapEnd: origStart });
        }
      }
    } else if (n.rawStart < prev.rawEnd - 1e-6 && n.rawEnd > prev.rawEnd + 1e-4) {
      n.rawStart = prev.rawEnd;
    }
  }

  // Convert GAME note boundaries to ticks; keep every GAME note's own timing
  // (no pitch-line trimming/extension and no grid displacement), preventing
  // overlaps and dropping zero-length quantized notes.
  const quantizedNotes = [];
  let prevOff = 0;
  for (const n of rawNotes) {
    let tickOn = Math.round(n.rawStart * ticksPerSec);
    let tickOff = Math.round(n.rawEnd * ticksPerSec);
    if (tickOn < prevOff) tickOn = prevOff;
    if (tickOff <= tickOn) continue;
    n.tickOn = tickOn;
    n.tickOff = tickOff;
    quantizedNotes.push(n);
    prevOff = tickOff;
  }
  rawNotes.length = 0;
  rawNotes.push(...quantizedNotes);
  for (const n of rawNotes) {
    n.duration = n.tickOff - n.tickOn;
    n.start = n.tickOn / ticksPerSec;
    n.end = n.tickOff / ticksPerSec;
  }

  // Build absolute pitch curve at 5-tick resolution from the hybrid pitch
  // curve, preserving continuous pitch detail inside GAME's note boundaries.
  const curveStep = 5;
  const lastTick = rawNotes.length ? rawNotes[rawNotes.length - 1].tickOff : 0;
  const endTick = Math.ceil(lastTick / curveStep) * curveStep;
  const pitchTicks = [];
  const pitchValues = [];
  const pitchValid = [];
  let noteCursor = 0;
  for (let tick = 0; tick <= endTick; tick += curveStep) {
    while (noteCursor < rawNotes.length && rawNotes[noteCursor].tickOff <= tick) noteCursor++;
    let active = null;
    for (let i = Math.max(0, noteCursor - 1); i < rawNotes.length; i++) {
      const n = rawNotes[i];
      if (tick >= n.tickOn && tick < n.tickOff) { active = n; break; }
      if (n.tickOn > tick) break;
    }
    let baseKey = active ? active.key : (rawNotes.length ? rawNotes[Math.min(noteCursor, rawNotes.length - 1)].key : 60);
    let value = baseKey;
    let hasValue = false;
    if (active) {
      const t = tick / ticksPerSec;
      const splice = pitchSplices.find((sp) => t >= sp.t0 - 1e-9 && t <= sp.t1 + 1e-9);
      const sampled = splice ? samplePitchSplice(splice, t) : sampler.sampleAt(t, 0.12);
      if (sampled != null) {
        value = clamp(sampled + safeTranspose, 0, 127);
        hasValue = true;
      }
    }
    pitchTicks.push(tick);
    pitchValues.push(Number(value.toFixed(4)));
    pitchValid.push(hasValue);
  }
  const irNotes = rawNotes.map((n) => ({
    key: n.key,
    tickOn: n.tickOn,
    tickOff: n.tickOff,
    lyric: n.lyric,
    phoneme: n.phoneme,
  }));
  const ir = {
    formatVersion: 1,
    project: {
      name: projectName,
      tracks: [
        {
          name: trackName,
          notes: irNotes,
          pitch: { ticks: pitchTicks, values: pitchValues, valid: pitchValid, isAbsolute: true },
        },
      ],
      timeSignatures: [{ measurePosition: 0, numerator: 4, denominator: 4 }],
      tempos: [{ tickPosition: 0, bpm: safeBpm }],
      measurePrefix: 0,
    },
  };
  const notesView = rawNotes.map((n, i) => ({
    ...n,
    index: i + 1,
    noteName: midiToName(n.key),
  }));
  const leadNotes = rawNotes.filter((n) => !n.continuation).length;
  return {
    ir,
    notes: notesView,
    pitchCurve: { ticks: pitchTicks, values: pitchValues },
    pitchSplices,
    stats: {
      bpm: safeBpm,
      gridTicks: safeGrid,
      ticksPerSec,
      leadNotes,
      notes: rawNotes.length,
      syllables: leadNotes,
      skippedSyllables: Math.max(0, sortedTokens.length - leadNotes, skippedTokens),
      skippedPinyin,
      endTick: lastTick,
      duration: sampleDuration(pitch, tokens, notes),
      voicedFrames: sampler.voicedCount,
      pitchFrames: sampler.frameCount,
      pitchMin: sampler.frames.length ? Math.min(...sampler.frames.map((f) => f.midi)) + safeTranspose : null,
      pitchMax: sampler.frames.length ? Math.max(...sampler.frames.map((f) => f.midi)) + safeTranspose : null,
      transpose: safeTranspose,
    },
  };
}

function sampleDuration(pitch, tokens, notes) {
  let maxT = 0;
  if (pitch?.time?.length) maxT = Math.max(maxT, pitch.time[pitch.time.length - 1]);
  for (const t of tokens || []) if (t && Number.isFinite(t.end)) maxT = Math.max(maxT, t.end);
  for (const n of notes || []) if (n && Number.isFinite(n.offset)) maxT = Math.max(maxT, n.offset);
  return maxT;
}
