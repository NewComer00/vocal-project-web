// Pure/testable GAME retune orchestration with attempt/time budgets.
import { alignTokensToGameNotes } from "./project.js";

function validSortedTokens(tokens) {
  return (tokens || [])
    .filter((t) => t && Number.isFinite(Number(t.start)) && Number.isFinite(Number(t.end)) && Number(t.end) > Number(t.start))
    .slice()
    .sort((a, b) => Number(a.start) - Number(b.start));
}

function validSortedGameNotes(notes) {
  return (notes || [])
    .filter((n) => n && Number.isFinite(Number(n.onset)) && Number.isFinite(Number(n.offset))
      && Number(n.offset) > Number(n.onset) && Number.isFinite(Number(n.pitch)))
    .slice()
    .sort((a, b) => Number(a.onset) - Number(b.onset) || Number(a.offset) - Number(b.offset));
}

function tokenIdentity(token) {
  return String(token.index ?? `${token.start}-${token.end}-${token.text || ""}`);
}

function findSkippedTokens(tokens, notes) {
  const sortedTokens = validSortedTokens(tokens);
  const sortedNotes = validSortedGameNotes(notes);
  if (!sortedTokens.length) return [];
  if (!sortedNotes.length) return sortedTokens;
  const assignments = alignTokensToGameNotes(sortedTokens, sortedNotes);
  const skipped = [];
  for (let j = 0; j < sortedTokens.length; j++) {
    if (!assignments[j] || assignments[j].length === 0) skipped.push(sortedTokens[j]);
  }
  return skipped;
}

function mergeGameNotes(existing, added) {
  const addedSorted = added
    .filter((n) => n && n.offset - n.onset > 0.01)
    .slice()
    .sort((a, b) => a.onset - b.onset);
  const result = [];
  for (const e of existing) {
    let segments = [{ onset: e.onset, offset: e.offset, pitch: e.pitch }];
    for (const a of addedSorted) {
      const next = [];
      for (const seg of segments) {
        if (seg.offset <= a.onset || seg.onset >= a.offset) {
          next.push(seg);
          continue;
        }
        // Recover the skipped syllable by splitting/trimming overlapping existing notes.
        if (a.onset - seg.onset > 0.02) {
          next.push({ onset: seg.onset, offset: a.onset, pitch: seg.pitch });
        }
        if (seg.offset - a.offset > 0.02) {
          next.push({ onset: a.offset, offset: seg.offset, pitch: seg.pitch });
        }
      }
      segments = next;
    }
    result.push(...segments);
  }
  for (const a of addedSorted) result.push({ onset: a.onset, offset: a.offset, pitch: a.pitch });
  result.sort((a, b) => a.onset - b.onset || a.offset - b.offset || a.pitch - b.pitch);
  const out = [];
  let last = 0;
  for (const n of result) {
    const onset = Math.max(n.onset, last);
    const offset = Math.max(n.offset, onset);
    if (offset <= onset) continue;
    out.push({ onset, offset, pitch: n.pitch });
    last = offset;
  }
  return out;
}

const GAME_RETUNE_CANDIDATES = [
  { boundaryThreshold: 0.2, estimatorThreshold: 0.2, radius: 2, steps: 8, useKnownBoundaries: true },
  { boundaryThreshold: 0.1, estimatorThreshold: 0.1, radius: 2, steps: 8, useKnownBoundaries: true },
  { boundaryThreshold: 0.05, estimatorThreshold: 0.05, radius: 2, steps: 8, useKnownBoundaries: true },
  { boundaryThreshold: 0.1, estimatorThreshold: 0.2, radius: 2, steps: 8 },
  { boundaryThreshold: 0.05, estimatorThreshold: 0.2, radius: 2, steps: 8 },
  { boundaryThreshold: 0.02, estimatorThreshold: 0.2, radius: 2, steps: 8 },
  { boundaryThreshold: 0.02, estimatorThreshold: 0.1, radius: 2, steps: 8 },
  { boundaryThreshold: 0.01, estimatorThreshold: 0.05, radius: 2, steps: 8 },
  { boundaryThreshold: 0.02, estimatorThreshold: 0.2, radius: 1, steps: 8 },
  { boundaryThreshold: 0.01, estimatorThreshold: 0.2, radius: 2, steps: 12 },
  { boundaryThreshold: 0.005, estimatorThreshold: 0.02, radius: 2, steps: 8 },
];

function computeRetuneLocalWindow(sortedTokens, tokenIdx, token, duration) {
  const ts = Number(token.start);
  const te = Number(token.end);
  const tokenDur = Math.max(0.02, te - ts);
  // Adaptive padding: at least 1.5x syllable duration (0.25-0.5 s), and
  // expand toward adjacent syllable midpoints (capped at 0.6 s) so local
  // GAME inference has context without clipping neighboring syllables.
  const basePad = Math.min(0.5, Math.max(0.25, tokenDur * 1.5));
  const prev = tokenIdx > 0 ? sortedTokens[tokenIdx - 1] : null;
  const next = tokenIdx >= 0 && tokenIdx + 1 < sortedTokens.length ? sortedTokens[tokenIdx + 1] : null;
  let leftPad = basePad;
  let rightPad = basePad;
  if (prev) {
    const prevMid = (Number(prev.start) + Number(prev.end)) / 2;
    leftPad = Math.min(0.6, Math.max(basePad, ts - prevMid));
  }
  if (next) {
    const nextMid = (Number(next.start) + Number(next.end)) / 2;
    rightPad = Math.min(0.6, Math.max(basePad, nextMid - te));
  }
  const maxWindow = 1.6;
  const total = tokenDur + leftPad + rightPad;
  if (total > maxWindow) {
    const excess = total - maxWindow;
    const reducibleLeft = Math.max(0, leftPad - 0.2);
    const reducibleRight = Math.max(0, rightPad - 0.2);
    const reducible = reducibleLeft + reducibleRight;
    if (reducible > 0) {
      const cut = Math.min(excess, reducible);
      const scale = cut / reducible;
      leftPad -= reducibleLeft * scale;
      rightPad -= reducibleRight * scale;
    }
  }
  return {
    start: Math.max(0, ts - leftPad),
    end: Math.min(duration, te + rightPad),
    leftPad,
    rightPad,
  };
}

export const GAME_RETUNE_MAX_ATTEMPTS = 24;
export const GAME_RETUNE_MAX_ELAPSED_MS = 30000;

export async function retuneSkippedGameNotes({
  notes,
  tokens,
  pcm44,
  sr,
  duration,
  infer,
  progress = () => {},
  log = () => {},
  maxAttempts = GAME_RETUNE_MAX_ATTEMPTS,
  maxElapsedMs = GAME_RETUNE_MAX_ELAPSED_MS,
  now = () => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now()),
  yieldNow = () => new Promise((resolve) => setTimeout(resolve, 0)),
  isCancelled = () => false,
} = {}) {
  if (typeof infer !== "function") throw new TypeError("retuneSkippedGameNotes requires an infer function");
  const sortedTokens = validSortedTokens(tokens);
  const attemptLimit = Number.isFinite(Number(maxAttempts)) ? Math.max(0, Math.floor(Number(maxAttempts))) : GAME_RETUNE_MAX_ATTEMPTS;
  const elapsedLimit = Number.isFinite(Number(maxElapsedMs)) ? Math.max(0, Number(maxElapsedMs)) : GAME_RETUNE_MAX_ELAPSED_MS;
  const startedAt = now();
  let attempts = 0;
  let budgetExhausted = false;
  let cancelled = false;
  if (!sortedTokens.length) return { notes, retuned: [], attempts, budgetExhausted: false, cancelled, skippedTokens: [] };
  let currentNotes = validSortedGameNotes(notes);
  const retuned = [];
  const attempted = new Set();
  const budgetLeft = () => attempts < attemptLimit && (now() - startedAt) < elapsedLimit;
  for (let guard = 0; guard < Math.max(4, sortedTokens.length * 2); guard++) {
    const skipped = findSkippedTokens(sortedTokens, currentNotes);
    const token = skipped.find((t) => !attempted.has(tokenIdentity(t)));
    if (!token) break;
    attempted.add(tokenIdentity(token));
    const pinyin = String(token.text || "").toLowerCase();
    const ts = Number(token.start);
    const te = Number(token.end);
    const tokenIdx = sortedTokens.findIndex((t) => tokenIdentity(t) === tokenIdentity(token));
    const localWindow = computeRetuneLocalWindow(sortedTokens, tokenIdx, token, duration);
    const sampleStart = Math.max(0, Math.floor(localWindow.start * sr));
    const sampleEnd = Math.min(pcm44.length, Math.ceil(localWindow.end * sr));
    if (sampleEnd - sampleStart < Math.floor(0.08 * sr)) continue;
    const wave = new Float32Array(sampleEnd - sampleStart);
    for (let i = 0; i < wave.length; i++) {
      const v = pcm44[sampleStart + i];
      wave[i] = Number.isFinite(v) ? v : 0;
    }
    const actualStart = sampleStart / sr;
    const beforeAssign = alignTokensToGameNotes(sortedTokens, currentNotes);
    const knownOffsets = [ts - actualStart, te - actualStart];
    let succeeded = false;
    for (const params of GAME_RETUNE_CANDIDATES) {
      await yieldNow();
      if (isCancelled()) {
        cancelled = true;
        break;
      }
      if (!budgetLeft()) {
        budgetExhausted = true;
        break;
      }
      attempts++;
      progress(`局部调参：${pinyin}（${params.useKnownBoundaries ? "known boundaries · " : ""}boundary ${params.boundaryThreshold} / presence ${params.estimatorThreshold}）`);
      const local = await infer(wave, sr, {
        ...params,
        knownBoundaryTimes: params.useKnownBoundaries ? knownOffsets : [],
      });
      const localNotes = local.notes.map((n) => ({
        onset: actualStart + n.onset,
        offset: actualStart + n.offset,
        pitch: n.pitch,
      }));
      const relevant = localNotes.filter((n) => {
        const overlap = Math.min(n.offset, te) - Math.max(n.onset, ts);
        const center = (n.onset + n.offset) / 2;
        const noteDur = n.offset - n.onset;
        const tokenDur = te - ts;
        const centerInside = center >= ts && center <= te;
        const substantialOverlap = overlap >= Math.max(0.02, 0.45 * Math.min(noteDur, tokenDur));
        return centerInside || substantialOverlap;
      });
      if (!relevant.length) continue;
      const merged = mergeGameNotes(currentNotes, relevant);
      const mergedSorted = validSortedGameNotes(merged);
      const assignments = alignTokensToGameNotes(sortedTokens, mergedSorted);
      const tokenAssigned = tokenIdx >= 0 && assignments[tokenIdx] && assignments[tokenIdx].length > 0;
      const regressed = sortedTokens.some((_, idx) =>
        beforeAssign[idx] && beforeAssign[idx].length > 0
        && (!assignments[idx] || assignments[idx].length === 0));
      if (tokenAssigned && !regressed) {
        currentNotes = mergedSorted;
        const added = mergedSorted.filter((n) => relevant.some((r) =>
          Math.abs(n.onset - r.onset) < 0.03 && Math.abs(n.offset - r.offset) < 0.03 && Math.abs(n.pitch - r.pitch) < 0.5));
        retuned.push({ pinyin, start: ts, end: te, params, added: added.length ? added : relevant });
        const noteText = (added.length ? added : relevant)
          .map((n) => `${n.onset.toFixed(2)}–${n.offset.toFixed(2)} s（MIDI ${n.pitch.toFixed(1)}）`)
          .join("、");
        log(`GAME 局部自动调参成功：${pinyin} ${ts.toFixed(2)}–${te.toFixed(2)} s → ${noteText}（boundary ${params.boundaryThreshold} / presence ${params.estimatorThreshold}${params.useKnownBoundaries ? " / known boundaries" : ""}）`);
        succeeded = true;
        break;
      }
    }
    if (cancelled || budgetExhausted) break;
    if (!succeeded) {
      log(`GAME 局部自动调参未找到 ${pinyin} 音符（已尝试 ${GAME_RETUNE_CANDIDATES.length} 组参数）`);
    }
  }
  const skippedTokens = findSkippedTokens(sortedTokens, currentNotes).map((t) => String(t.text || "").toLowerCase());
  if (budgetExhausted) {
    const skippedText = skippedTokens.length ? `（${skippedTokens.join("、")}）` : "";
    log(`GAME 局部自动调参预算耗尽（${attempts} 次 / ${((now() - startedAt) / 1000).toFixed(1)} s），保留 ${currentNotes.length} 个音符；仍跳过 ${skippedTokens.length} 个音节${skippedText}`);
  }
  return { notes: currentNotes, retuned, attempts, budgetExhausted, cancelled, skippedTokens };
}

