// Pure-JS mono pitch shifter for playback previews (WSOLA time-stretch + resample).
// Keeps duration unchanged; semitones are clamped by callers (UI currently ±12).

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function wsolaStretch(input, factor, sampleRate) {
  const n = input.length;
  const frameLen = Math.max(256, Math.round(sampleRate * 0.04));
  const hop = Math.max(1, frameLen >> 1);
  const overlap = frameLen - hop;
  const search = Math.max(8, Math.round(sampleRate * 0.006));
  const corrLen = Math.max(32, Math.min(overlap, 128));
  const outLen = Math.max(1, Math.round(n * factor));
  const out = new Float32Array(outLen + frameLen);
  const norm = new Float32Array(outLen + frameLen);
  const win = new Float32Array(frameLen);
  for (let i = 0; i < frameLen; i++) {
    win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (frameLen - 1));
  }
  const maxStart = Math.max(0, n - frameLen);
  const analysisHop = hop / factor;
  let prevStart = 0;
  let outPos = 0;
  for (let k = 0; outPos < outLen; k++) {
    let start;
    if (k === 0) {
      start = 0;
    } else {
      const target = Math.round(k * analysisHop);
      const refPos = prevStart + hop;
      const refAvail = Math.min(corrLen, n - refPos);
      if (refPos < 0 || refAvail <= 0) {
        start = clamp(target, 0, maxStart);
      } else {
        const lo = Math.max(0, target - search);
        const hi = Math.min(maxStart, target + search);
        let bestScore = -Infinity;
        let best = clamp(target, 0, maxStart);
        const scoreAt = (cand) => {
          const avail = Math.min(corrLen, n - cand);
          if (avail <= 0) return -Infinity;
          let dot = 0;
          let eCand = 0;
          let eRef = 0;
          for (let j = 0; j < avail; j++) {
            const a = input[refPos + j];
            const b = input[cand + j];
            dot += a * b;
            eCand += b * b;
            eRef += a * a;
          }
          return dot / (Math.sqrt(eCand * eRef) + 1e-9);
        };
        for (let cand = lo; cand <= hi; cand += 2) {
          const score = scoreAt(cand);
          if (score > bestScore) {
            bestScore = score;
            best = cand;
          }
        }
        const refineLo = Math.max(lo, best - 1);
        const refineHi = Math.min(hi, best + 1);
        for (let cand = refineLo; cand <= refineHi; cand++) {
          if (cand === best) continue;
          const score = scoreAt(cand);
          if (score > bestScore) {
            bestScore = score;
            best = cand;
          }
        }
        start = best;
      }
    }
    for (let i = 0; i < frameLen; i++) {
      const idx = start + i;
      const v = idx < n ? input[idx] : 0;
      const w = win[i];
      out[outPos + i] += v * w;
      norm[outPos + i] += w;
    }
    prevStart = start;
    outPos += hop;
  }
  const result = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const wsum = norm[i];
    result[i] = wsum > 1e-6 ? out[i] / wsum : 0;
  }
  return result;
}

function resampleToLength(input, outLen, ratio) {
  const out = new Float32Array(outLen);
  const maxIdx = input.length - 1;
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const t = pos - i0;
    const y0 = input[Math.min(maxIdx, Math.max(0, i0 - 1))];
    const y1 = input[Math.min(maxIdx, Math.max(0, i0))];
    const y2 = input[Math.min(maxIdx, Math.max(0, i0 + 1))];
    const y3 = input[Math.min(maxIdx, Math.max(0, i0 + 2))];
    const a = -0.5 * y0 + 1.5 * y1 - 1.5 * y2 + 0.5 * y3;
    const b = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
    const c = -0.5 * y0 + 0.5 * y2;
    out[i] = ((a * t + b) * t + c) * t + y1;
  }
  return out;
}

export function pitchShift(samples, sampleRate, semitones) {
  const input = samples instanceof Float32Array ? samples : new Float32Array(samples || []);
  const n = input.length;
  const semis = Number(semitones);
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) throw new Error("invalid sample rate");
  if (!Number.isFinite(semis)) throw new Error("invalid transpose");
  if (semis === 0 || n < 2) return input.slice();
  const ratio = Math.pow(2, semis / 12);
  if (!Number.isFinite(ratio) || ratio <= 0) throw new Error("invalid transpose ratio");
  const stretched = wsolaStretch(input, ratio, sampleRate);
  return resampleToLength(stretched, n, ratio);
}

export function encodeWav16(samples, sampleRate) {
  const n = samples.length;
  const buffer = new ArrayBuffer(44 + n * 2);
  const view = new DataView(buffer);
  const writeAscii = (offset, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + n * 2, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, n * 2, true);
  let offset = 44;
  for (let i = 0; i < n; i++) {
    const v = clamp(samples[i], -1, 1);
    view.setInt16(offset, v < 0 ? Math.round(v * 0x8000) : Math.round(v * 0x7fff), true);
    offset += 2;
  }
  return buffer;
}

export function shiftToWav(samples, sampleRate, semitones) {
  return encodeWav16(pitchShift(samples, sampleRate, semitones), sampleRate);
}
