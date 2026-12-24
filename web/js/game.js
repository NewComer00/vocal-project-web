// GAME (Generative Adaptive MIDI Extractor) frontend helpers.
// Slicer ported from openvpi/GAME inference/slicer2.py (MIT License).

export function getRmsFrames(samples, frameLength, hopLength) {
  const n = samples.length;
  const frames = Math.floor(n / hopLength) + 1;
  const half = Math.floor(frameLength / 2);
  const rms = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const start = i * hopLength - half;
    let sum = 0;
    const a = Math.max(0, -start);
    const b = Math.min(frameLength, n - start);
    for (let j = a; j < b; j++) {
      const v = samples[start + j];
      sum += v * v;
    }
    rms[i] = Math.sqrt(sum / frameLength);
  }
  return rms;
}

function argminRange(rms, start, end) {
  start = Math.max(0, start);
  end = Math.min(rms.length - 1, end);
  let idx = start;
  let min = rms[start];
  for (let i = start + 1; i <= end; i++) {
    if (rms[i] < min) { min = rms[i]; idx = i; }
  }
  return idx;
}

function takeSlice(samples, sr, hop, begin, end) {
  const start = begin * hop;
  const stop = Math.min(samples.length, end * hop);
  return {
    offset: (begin * hop) / sr,
    samples: samples.slice(start, stop),
  };
}

// Exact parameters used by GAME infer.py:
// threshold=-40 dB, min_length=1000 ms, min_interval=200 ms, max_sil_kept=100 ms, hop=20 ms.
export function sliceGameAudio(samples, sr = 44100, opts = {}) {
  const thresholdDb = opts.thresholdDb ?? -40;
  const minLengthMs = opts.minLengthMs ?? 1000;
  const minIntervalMs = opts.minIntervalMs ?? 200;
  const maxSilKeptMs = opts.maxSilKeptMs ?? 100;
  const hop = Math.round((sr * 20) / 1000);
  const winSize = Math.min(
    Math.round((sr * minIntervalMs) / 1000),
    4 * hop,
  );
  const minLength = Math.round(((sr * minLengthMs) / 1000) / hop);
  const minInterval = Math.round(((sr * minIntervalMs) / 1000) / hop);
  const maxSilKept = Math.round(((sr * maxSilKeptMs) / 1000) / hop);
  const threshold = 10 ** (thresholdDb / 20);
  if (Math.floor((samples.length + hop - 1) / hop) <= minLength) {
    return [{ offset: 0, samples }];
  }
  const rms = getRmsFrames(samples, winSize, hop);
  const silTags = [];
  let silenceStart = -1;
  let clipStart = 0;
  for (let i = 0; i < rms.length; i++) {
    if (rms[i] < threshold) {
      if (silenceStart < 0) silenceStart = i;
      continue;
    }
    if (silenceStart < 0) continue;
    const isLeadingSilence = silenceStart === 0 && i > maxSilKept;
    const needSliceMiddle = i - silenceStart >= minInterval && i - clipStart >= minLength;
    if (!isLeadingSilence && !needSliceMiddle) {
      silenceStart = -1;
      continue;
    }
    if (i - silenceStart <= maxSilKept) {
      const pos = argminRange(rms, silenceStart, i);
      if (silenceStart === 0) silTags.push([0, pos]);
      else silTags.push([pos, pos]);
      clipStart = pos;
    } else if (i - silenceStart <= maxSilKept * 2) {
      const pos = argminRange(rms, i - maxSilKept, silenceStart + maxSilKept);
      const posL = argminRange(rms, silenceStart, silenceStart + maxSilKept);
      const posR = argminRange(rms, i - maxSilKept, i);
      if (silenceStart === 0) {
        silTags.push([0, posR]);
        clipStart = posR;
      } else {
        silTags.push([Math.min(posL, pos), Math.max(posR, pos)]);
        clipStart = Math.max(posR, pos);
      }
    } else {
      const posL = argminRange(rms, silenceStart, silenceStart + maxSilKept);
      const posR = argminRange(rms, i - maxSilKept, i);
      if (silenceStart === 0) silTags.push([0, posR]);
      else silTags.push([posL, posR]);
      clipStart = posR;
    }
    silenceStart = -1;
  }
  const totalFrames = rms.length;
  if (silenceStart >= 0 && totalFrames - silenceStart >= minInterval) {
    const silenceEnd = Math.min(totalFrames, silenceStart + maxSilKept);
    const pos = argminRange(rms, silenceStart, silenceEnd);
    silTags.push([pos, totalFrames + 1]);
  }
  if (!silTags.length) return [{ offset: 0, samples }];
  const chunks = [];
  if (silTags[0][0] > 0) chunks.push(takeSlice(samples, sr, hop, 0, silTags[0][0]));
  for (let i = 0; i < silTags.length - 1; i++) {
    chunks.push(takeSlice(samples, sr, hop, silTags[i][1], silTags[i + 1][0]));
  }
  if (silTags[silTags.length - 1][1] < totalFrames) {
    chunks.push(takeSlice(samples, sr, hop, silTags[silTags.length - 1][1], totalFrames));
  }
  return chunks;
}
