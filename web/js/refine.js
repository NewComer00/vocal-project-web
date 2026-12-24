// Audio-envelope timestamp refinement for PinyinASR CTC spikes.
// CTC emits a 1-frame spike (20 ms) per syllable. This module uses the 16 kHz
// PCM signal to turn each spike into a plausible acoustic [start, end]:
//   - low-energy runs between spikes become real silence gaps;
//   - continuous syllable transitions snap to an RMS valley (with a fallback
//     near the next spike for shallow legato notes in onset-mode audio);
//   - first/last syllables use the energy-rise onset / energy-decay offset.
// All analysis frames are 10 ms (160 samples at 16 kHz), RMS window 25 ms.

import { alignTokensToGameNotes } from "./project.js";

export const ENERGY_HOP = 160;
export const ENERGY_DT = ENERGY_HOP / 16000;
export const ENERGY_WIN = 400;

export function percentileSorted(sorted, q) {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function computeEnergyEnvelope(pcm, sampleRate = 16000) {
  const hop = Math.round((ENERGY_HOP * sampleRate) / 16000);
  const win = Math.round((ENERGY_WIN * sampleRate) / 16000);
  const n = pcm.length;
  const nf = Math.max(1, Math.ceil(n / hop));
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const v = pcm[i];
    prefix[i + 1] = prefix[i] + v * v;
  }
  const rms = new Float32Array(nf);
  const half = win >> 1;
  for (let i = 0; i < nf; i++) {
    const c = i * hop;
    let a = Math.max(0, c - half);
    let b = Math.min(n, c + half);
    if (b <= a) b = Math.min(n, a + 1);
    rms[i] = Math.sqrt(Math.max(0, prefix[b] - prefix[a]) / Math.max(1, b - a));
  }
  // Gaussian smooth, sigma = 30 ms, reflect edges.
  const sigma = 3.0;
  const radius = Math.ceil(3 * sigma);
  const kernel = new Float32Array(radius * 2 + 1);
  let ksum = 0;
  for (let k = -radius; k <= radius; k++) {
    const w = Math.exp(-(k * k) / (2 * sigma * sigma));
    kernel[k + radius] = w;
    ksum += w;
  }
  for (let k = 0; k < kernel.length; k++) kernel[k] /= ksum;
  const env = new Float32Array(nf);
  for (let i = 0; i < nf; i++) {
    let acc = 0;
    for (let k = -radius; k <= radius; k++) {
      let idx = i + k;
      if (idx < 0) idx = -idx;
      if (idx >= nf) idx = nf === 1 ? 0 : 2 * nf - 2 - idx;
      if (idx < 0) idx = 0;
      if (idx >= nf) idx = nf - 1;
      acc += rms[idx] * kernel[k + radius];
    }
    env[i] = acc;
  }
  return env;
}

export function refineTokenBoundaries(pcm, raw, duration, opts = {}) {
  const ntok = raw.length;
  if (ntok === 0) return { starts: [], ends: [], onsetMode: false, activeThresh: 0, medianRatio: 1 };
  const dt = ENERGY_DT;
  const env = computeEnergyEnvelope(pcm, 16000);
  const nf = env.length;
  const sorted = Array.from(env).sort((a, b) => a - b);
  const peak = percentileSorted(sorted, 0.99);
  const noise = percentileSorted(sorted, 0.10);
  const activeFrac = opts.activeFrac ?? 0.035;
  const activeThresh = Math.max(noise + activeFrac * (peak - noise), 0.025 * peak, 1e-5);
  const onsetFrac = opts.onsetFrac ?? 0.075;
  const gapMin = opts.gapMin ?? 0.05;
  const fracMargin = opts.fracMargin ?? 0.40;
  const shallow = opts.shallow ?? 0.78;
  const fa = (t) => Math.max(0, Math.min(nf - 1, Math.round(t / dt)));
  const spikes = raw.map((t) => t.peakStart);

  // Detect whether spikes sit near rising onsets (singing) or energy peaks.
  const ratios = [];
  for (const t of spikes) {
    const i = fa(t);
    const a = Math.max(0, fa(t - 0.08));
    const b = Math.min(nf - 1, fa(t + 0.18));
    let lp = 0;
    for (let k = a; k <= b; k++) if (env[k] > lp) lp = env[k];
    if (lp > 1e-5) ratios.push(env[i] / lp);
  }
  ratios.sort((a, b) => a - b);
  const medianRatio = ratios.length ? ratios[ratios.length >> 1] : 1;
  const onsetMode = medianRatio < 0.72;

  const starts = new Array(ntok).fill(null);
  const ends = new Array(ntok).fill(null);

  // First token: energy-rise onset before the spike.
  {
    const t0 = spikes[0];
    const a = Math.max(0, fa(t0 - 0.45));
    const b = Math.min(nf - 1, fa(t0 + 0.18));
    let lp = 0;
    for (let k = a; k <= b; k++) if (env[k] > lp) lp = env[k];
    const thr = Math.max(activeThresh, onsetFrac * lp);
    let j = fa(t0);
    while (j > 0 && env[j] >= thr && t0 - j * dt < 0.6) j--;
    starts[0] = env[j] < thr ? (j + 1) * dt : 0;
  }

  const gaps = new Array(Math.max(0, ntok - 1)).fill(null);
  for (let k = 0; k < ntok - 1; k++) {
    const tL = spikes[k];
    const tR = spikes[k + 1];
    const gap = tR - tL;
    const sa = Math.max(0, fa(tL + 0.02));
    const sb = Math.min(nf - 1, fa(tR - 0.005));
    let best = null;
    let i = sa;
    while (i <= sb) {
      if (env[i] < activeThresh) {
        let j = i;
        while (j <= sb && env[j] < activeThresh) j++;
        const length = (j - i) * dt;
        if (length >= gapMin && (!best || length > best[0])) best = [length, i, j];
        i = j;
      } else {
        i++;
      }
    }
    if (best) {
      const gi = best[1];
      const gj = best[2];
      let p = Math.max(fa(tL), gi - 1);
      while (p > fa(tL) && env[p] < activeThresh * 0.5) p--;
      let q = Math.min(fa(tR), gj);
      while (q < fa(tR) && env[q] < activeThresh * 0.5) q++;
      const endL = Math.max(tL + 0.02, Math.min(tR, p * dt));
      const startR = Math.min(tR, Math.max(tL, q * dt));
      gaps[k] = [endL, startR, true, 0];
    } else {
      const a = fa(tL + fracMargin * gap);
      const b = Math.max(a, fa(tR));
      let idx = a;
      let mn = env[a];
      for (let f = a + 1; f <= b; f++) {
        if (env[f] < mn) { mn = env[f]; idx = f; }
      }
      const localPeak = (t) => {
        const aa = Math.max(0, fa(t - 0.10));
        const bb = Math.min(nf - 1, fa(t + 0.16));
        let lp = 0;
        for (let f = aa; f <= bb; f++) if (env[f] > lp) lp = env[f];
        return lp;
      };
      const ref = Math.min(localPeak(tL), localPeak(tR));
      const depth = mn / Math.max(1e-6, ref);
      // A real boundary valley must be a local minimum after smoothing. When
      // the search window starts inside a rising envelope, the minimum can be
      // pinned to the window edge (e.g. a legato syllable pair with no dip);
      // that is not a valley and must use the onset/midpoint fallback instead
      // of cutting the previous syllable short.
      const localValley = idx > 0 && idx < nf - 1
        && env[idx] <= env[idx - 1] && env[idx] <= env[idx + 1]
        && (env[idx] < env[idx - 1] || env[idx] < env[idx + 1]);
      let bt;
      if (depth > shallow || !localValley) {
        bt = onsetMode ? tR : (tL + tR) / 2;
      } else {
        bt = idx * dt;
      }
      gaps[k] = [bt, bt, false, depth];
    }
  }

  for (let k = 0; k < ntok; k++) {
    if (k === 0) {
      starts[k] = starts[0];
    } else {
      const [, en] = gaps[k - 1];
      starts[k] = en;
    }
    if (k === ntok - 1) {
      const tL = spikes[ntok - 1];
      const a = Math.max(0, fa(tL - 0.25));
      const b = Math.min(nf - 1, fa(tL + 0.5));
      let lp = 0;
      for (let f = a; f <= b; f++) if (env[f] > lp) lp = env[f];
      const thr = Math.max(activeThresh, onsetFrac * lp);
      let j = fa(tL);
      while (j < nf - 1 && env[j] >= thr && j * dt - tL < 4.0) j++;
      ends[k] = Math.min(duration, j < nf - 1 ? j * dt : duration);
    } else {
      const [st] = gaps[k];
      ends[k] = st;
    }
  }

  for (let k = 0; k < ntok; k++) {
    let st = Math.max(0, Math.min(duration, starts[k]));
    let en = Math.max(0, Math.min(duration, ends[k]));
    if (en <= st + 0.02) en = Math.min(duration, st + 0.04);
    if (st > spikes[k] + 0.06) st = Math.max(0, Math.min(duration, spikes[k] + 0.06));
    if (en < spikes[k] - 0.02) en = Math.min(duration, spikes[k] + 0.02);
    if (k > 0 && st < starts[k - 1]) st = starts[k - 1];
    if (en < st + 0.02) en = Math.min(duration, st + 0.04);
    starts[k] = st;
    ends[k] = en;
  }
  return { starts, ends, onsetMode, activeThresh, medianRatio };
}

const MFCC_FFT_SIZE = 512;
const MFCC_WINDOW_SIZE = 400;
const MFCC_MEL_BANDS = 26;
const MFCC_COEFFICIENTS = 13;
const melFilterCache = new Map();
function hzToMel(hz) { return 2595 * Math.log10(1 + hz / 700); }
function melToHz(mel) { return 700 * (10 ** (mel / 2595) - 1); }
function getMelFilters(sampleRate) {
  if (melFilterCache.has(sampleRate)) return melFilterCache.get(sampleRate);
  const maxMel = hzToMel(sampleRate / 2);
  const points = Array.from({ length: MFCC_MEL_BANDS + 2 }, (_, i) =>
    melToHz((maxMel * i) / (MFCC_MEL_BANDS + 1)));
  const filters = [];
  for (let band = 0; band < MFCC_MEL_BANDS; band++) {
    const left = points[band];
    const center = points[band + 1];
    const right = points[band + 2];
    const bins = [];
    for (let k = 0; k <= MFCC_FFT_SIZE / 2; k++) {
      const hz = (k * sampleRate) / MFCC_FFT_SIZE;
      const weight = hz <= center
        ? (hz - left) / Math.max(1e-9, center - left)
        : (right - hz) / Math.max(1e-9, right - center);
      if (weight > 0) bins.push([k, weight]);
    }
    filters.push(bins);
  }
  melFilterCache.set(sampleRate, filters);
  return filters;
}
function fftPower(real, imag) {
  const n = real.length;
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) { j ^= bit; bit >>= 1; }
    j ^= bit;
    if (i < j) {
      [real[i], real[j]] = [real[j], real[i]];
      [imag[i], imag[j]] = [imag[j], imag[i]];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const angle = (-2 * Math.PI) / size;
    const half = size >> 1;
    const stepR = Math.cos(angle);
    const stepI = Math.sin(angle);
    for (let base = 0; base < n; base += size) {
      let wr = 1;
      let wi = 0;
      for (let k = 0; k < half; k++) {
        const even = base + k;
        const odd = even + half;
        const tr = wr * real[odd] - wi * imag[odd];
        const ti = wr * imag[odd] + wi * real[odd];
        real[odd] = real[even] - tr;
        imag[odd] = imag[even] - ti;
        real[even] += tr;
        imag[even] += ti;
        const nextWr = wr * stepR - wi * stepI;
        wi = wr * stepI + wi * stepR;
        wr = nextWr;
      }
    }
  }
  const power = new Float64Array(n / 2 + 1);
  for (let k = 0; k < power.length; k++) power[k] = real[k] * real[k] + imag[k] * imag[k];
  return power;
}
function median(values) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Expressive-style MFCC velocity: short-time log-mel cepstra followed by a
// normalized first derivative. Sharp phonetic transitions stand out even when
// RMS energy remains high during legato singing.
export function computeMfccVelocity(pcm, sampleRate = 16000) {
  const hop = Math.round((ENERGY_HOP * sampleRate) / 16000);
  const frames = Math.max(1, Math.ceil(pcm.length / hop));
  const filters = getMelFilters(sampleRate);
  const real = new Float64Array(MFCC_FFT_SIZE);
  const imag = new Float64Array(MFCC_FFT_SIZE);
  const mfcc = Array.from({ length: MFCC_COEFFICIENTS }, () => new Float64Array(frames));
  const dct = Array.from({ length: MFCC_COEFFICIENTS }, (_, c) =>
    Float64Array.from({ length: MFCC_MEL_BANDS }, (_, b) =>
      Math.cos((Math.PI * c * (b + 0.5)) / MFCC_MEL_BANDS)));
  const half = MFCC_WINDOW_SIZE >> 1;
  for (let frame = 0; frame < frames; frame++) {
    real.fill(0);
    imag.fill(0);
    const center = frame * hop;
    for (let i = 0; i < MFCC_WINDOW_SIZE; i++) {
      const sampleIndex = center + i - half;
      const sample = sampleIndex >= 0 && sampleIndex < pcm.length ? pcm[sampleIndex] : 0;
      const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (MFCC_WINDOW_SIZE - 1));
      real[i] = sample * window;
    }
    const power = fftPower(real, imag);
    const logMel = new Float64Array(MFCC_MEL_BANDS);
    for (let band = 0; band < MFCC_MEL_BANDS; band++) {
      let sum = 0;
      for (const [bin, weight] of filters[band]) sum += power[bin] * weight;
      logMel[band] = Math.log(Math.max(sum, 1e-12));
    }
    for (let c = 0; c < MFCC_COEFFICIENTS; c++) {
      let value = 0;
      for (let b = 0; b < MFCC_MEL_BANDS; b++) value += logMel[b] * dct[c][b];
      mfcc[c][frame] = value;
    }
  }
  const delta = Array.from({ length: MFCC_COEFFICIENTS }, () => new Float64Array(frames));
  for (let c = 0; c < MFCC_COEFFICIENTS; c++) {
    const values = mfcc[c];
    let mean = 0;
    for (let i = 0; i < frames; i++) mean += values[i];
    mean /= frames;
    let variance = 0;
    for (let i = 0; i < frames; i++) variance += (values[i] - mean) ** 2;
    const scale = Math.max(1e-3, Math.sqrt(variance / Math.max(1, frames)));
    for (let i = 0; i < frames; i++) {
      const left = values[Math.max(0, i - 1)];
      const right = values[Math.min(frames - 1, i + 1)];
      delta[c][i] = (right - left) / (2 * scale);
    }
  }
  const velocity = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < MFCC_COEFFICIENTS; c++) sum += delta[c][i] ** 2;
    velocity[i] = Math.sqrt(sum / MFCC_COEFFICIENTS);
  }
  const smoothed = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    smoothed[i] = (velocity[Math.max(0, i - 1)] + 2 * velocity[i] + velocity[Math.min(frames - 1, i + 1)]) / 4;
  }
  return smoothed;
}

// Refine only suspicious continuous-singing boundaries. The existing RMS
// boundary remains the fallback and handles true pauses; MFCC velocity is used
// only when a reliable GAME nucleus begins substantially later, and a salient
// phonetic transition occurs before that nucleus. The median lead from already
// concordant boundaries prevents forcing consonants onto note onsets.
export function refineSyllableBoundaries(pcm, tokens, duration, gameNotes = [], opts = {}) {
  const baseline = refineTokenBoundaries(pcm, tokens, duration, opts);
  const initialTokens = tokens.map((token, index) => ({
    ...token,
    start: baseline.starts[index],
    end: baseline.ends[index],
  }));
  if (tokens.length < 2 || !gameNotes.length) {
    return { tokens: initialTokens, adjustments: [], baseline };
  }
  return refineSyllableBoundariesFromFeatures({
    tokens: initialTokens,
    duration,
    gameNotes,
    baseline,
    mfccVelocity: computeMfccVelocity(pcm),
    energyEnvelope: computeEnergyEnvelope(pcm, 16000),
    opts,
  });
}

// Feature-injection entry point keeps demo regressions deterministic and lets
// tests reuse acoustic features captured from the bundled audio assets.
export function refineSyllableBoundariesFromFeatures({
  tokens = [], duration = 0, gameNotes = [], baseline = null,
  mfccVelocity = [], energyEnvelope = [], opts = {},
} = {}) {
  const base = baseline || {
    starts: tokens.map((token) => token.start),
    ends: tokens.map((token) => token.end),
  };
  const refined = tokens.map((token, index) => ({
    ...token,
    start: base.starts[index],
    end: base.ends[index],
  }));
  const adjustments = [];
  if (tokens.length < 2 || !gameNotes.length || !mfccVelocity.length || !energyEnvelope.length) {
    return { tokens: refined, adjustments, baseline: base };
  }

  const novelty = mfccVelocity instanceof Float32Array ? mfccVelocity : Float32Array.from(mfccVelocity);
  const energy = energyEnvelope instanceof Float32Array ? energyEnvelope : Float32Array.from(energyEnvelope);
  const notes = gameNotes.slice().sort((a, b) => a.onset - b.onset || a.offset - b.offset);
  const assignments = alignTokensToGameNotes(refined, notes);
  const noteStarts = assignments.map((indices) => indices.length ? Number(notes[indices[0]].onset) : null);
  const leadSamples = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    const boundary = base.ends[i];
    const nextStart = base.starts[i + 1];
    const noteStart = noteStarts[i + 1];
    const peakGap = Number(tokens[i + 1].peakStart) - Number(tokens[i].peakStart);
    const lead = noteStart === null ? NaN : noteStart - boundary;
    if (nextStart - boundary <= 0.03 && Number.isFinite(lead)
      && Math.abs(lead) <= 0.12 && peakGap > 0.05 && peakGap < 0.9) {
      leadSamples.push(lead);
    }
  }
  const estimatedLead = Math.max(0, Math.min(0.12, median(leadSamples) || 0.04));
  const dt = ENERGY_DT;
  const peakIndex = (time) => Math.max(0, Math.min(novelty.length - 1, Math.round(time / dt)));
  const minAnchorDifference = opts.minAnchorDifference ?? 0.08;
  const maxAnchorDifference = opts.maxAnchorDifference ?? 0.35;
  const minNoveltyZ = opts.minNoveltyZ ?? 0.35;
  const maxCorrection = opts.maxCorrection ?? 0.30;

  for (let i = 0; i < tokens.length - 1; i++) {
    const boundary = base.ends[i];
    const nextStart = base.starts[i + 1];
    const noteStart = noteStarts[i + 1];
    const peakL = Number(tokens[i].peakStart);
    const peakR = Number(tokens[i + 1].peakStart);
    const peakGap = peakR - peakL;
    if (nextStart - boundary > 0.03 || noteStart === null || !Number.isFinite(peakGap)) continue;
    const anchorDifference = noteStart - boundary;
    const ctcMidpoint = (peakL + peakR) / 2;
    // Do not perturb boundaries already supported by a real RMS valley. The
    // risky cases are the midpoint fallbacks used for shallow/legato spans.
    if (anchorDifference < minAnchorDifference || anchorDifference > maxAnchorDifference
      || Math.abs(boundary - ctcMidpoint) > 0.025 || peakGap < 0.12 || peakGap > 0.9) continue;
    const valleyLo = peakIndex(Math.max(0, boundary - 0.05));
    const valleyHi = peakIndex(Math.min(duration, boundary + 0.05));
    let valley = valleyLo;
    for (let frame = valleyLo + 1; frame <= valleyHi; frame++) {
      if (energy[frame] < energy[valley]) valley = frame;
    }
    const localEnergy = Array.from(energy.subarray(
      peakIndex(Math.max(0, boundary - 0.15)),
      peakIndex(Math.min(duration, boundary + 0.15)) + 1,
    ));
    const hasStrongRmsValley = Math.abs(valley * dt - boundary) <= 0.025
      && energy[valley] <= median(localEnergy) * 0.88;
    if (hasStrongRmsValley) continue;

    const target = noteStart - estimatedLead;
    const loTime = Math.max(boundary - 0.04, peakL + 0.2 * peakGap);
    const hiTime = Math.min(noteStart - 0.02, Math.max(boundary, target) + 0.03, peakR - 0.01);
    const lo = peakIndex(loTime);
    const hi = peakIndex(hiTime);
    if (hi - lo < 2) continue;

    const contextLo = peakIndex(Math.max(0, loTime - 0.10));
    const contextHi = peakIndex(Math.min(duration, hiTime + 0.10));
    const context = Array.from(novelty.subarray(contextLo, contextHi + 1));
    const center = median(context);
    const mad = Math.max(0.2, 1.4826 * median(context.map((value) => Math.abs(value - center))));
    const peaks = [];
    for (let frame = lo + 1; frame < hi; frame++) {
      if (novelty[frame] >= novelty[frame - 1] && novelty[frame] >= novelty[frame + 1]) {
        const z = (novelty[frame] - center) / mad;
        if (z >= minNoveltyZ) peaks.push({ frame, time: frame * dt, strength: z, source: "mfcc" });
      }
    }
    // A clear MFCC transition can locate a consonant before the next note's
    // voiced nucleus. If MFCC is weak, accept only an RMS valley immediately
    // preceding that nucleus; otherwise retain the original CTC/RMS boundary.
    let candidate = peaks[0] || null;
    if (!candidate) {
      let valley = lo;
      for (let frame = lo + 1; frame <= hi; frame++) {
        if (energy[frame] < energy[valley]) valley = frame;
      }
      const level = median(Array.from(energy.subarray(contextLo, contextHi + 1)));
      const valleyTime = valley * dt;
      if (valleyTime >= boundary + 0.03 && valleyTime <= noteStart - 0.02
        && energy[valley] <= level * 0.97) {
        candidate = {
          frame: valley,
          time: valleyTime,
          strength: (level - energy[valley]) / Math.max(1e-6, level),
          source: "rms",
        };
      }
    }
    if (!candidate) continue;
    // First salient timbral transition is more likely to mark the next
    // consonant than a later pitch/note attack with a stronger spectral change.
    const correction = Math.max(-0.04, Math.min(maxCorrection, candidate.time - boundary));
    if (correction < minAnchorDifference * 0.35) continue;
    const adjusted = Math.max(boundary - 0.04, Math.min(noteStart - 0.02, boundary + correction * 0.85));
    if (adjusted <= boundary + 0.02) continue;
    refined[i].end = adjusted;
    refined[i + 1].start = adjusted;
    adjustments.push({
      index: i,
      from: boundary,
      to: adjusted,
      noteAnchor: noteStart,
      cueTime: candidate.time,
      cueStrength: candidate.strength,
      cueSource: candidate.source,
    });
  }
  return { tokens: refined, adjustments, baseline: base, estimatedLead };
}
