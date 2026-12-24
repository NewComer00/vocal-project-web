// Align optional Chinese transcript characters to PinyinASR pinyin tokens.
// Dictionary entries come from mozillazg/pinyin-data (toneless readings,
// restricted to the PinyinASR vocabulary), loaded lazily by app.js.

export function extractHanzi(text) {
  const out = [];
  for (const ch of String(text || "")) {
    if (/\p{Script=Han}/u.test(ch)) out.push(ch);
  }
  return out;
}

const STRUCTURAL_DE_MODIFIERS = new Set([
  "孤独", "轻轻", "慢慢", "静静", "悄悄", "默默", "偷偷", "匆匆", "渐渐", "稳稳",
  "认真", "努力", "开心", "快乐", "高兴", "自由", "安静", "大声", "轻松", "缓缓",
]);

// pinyin-pro can choose lexical dì for a grammatical adverbial 地 (e.g.
// “孤独地转”). These common modifier+地 constructions take neutral de; keep
// 地 in noun phrases such as “地上” on the library's lexical reading.
export function applyContextualReadingOverrides(text, readings) {
  const chars = [...String(text || "")];
  const result = Array.from(readings || [], (reading) => String(reading || "").toLowerCase().replace(/ü/g, "v"));
  if (result.length !== extractHanzi(text).length) return result;
  let hanIndex = 0;
  for (let i = 0; i < chars.length; i++) {
    if (!/\p{Script=Han}/u.test(chars[i])) continue;
    if (chars[i] === "地" && /\p{Script=Han}/u.test(chars[i + 1] || "")) {
      const modifier = chars.slice(Math.max(0, i - 2), i).join("");
      if (STRUCTURAL_DE_MODIFIERS.has(modifier)) result[hanIndex] = "de";
    }
    hanIndex++;
  }
  return result;
}

// Sequence alignment with edit distance:
//   exact reading match = 0, paired but different pinyin = 9,
//   unmatched char or token = 10.
// Pairing a mismatched char/token (9) is cheaper than skipping both (20), so
// ASR mistakes stay attached to the right character while the DP still prefers
// exact polyphonic reading matches and handles missing/extra characters.
export function alignTranscript(chars, tokens, dict, readingOverrides = null) {
  const M = chars.length;
  const N = tokens.length;
  const readings = chars.map((ch, idx) => {
    const override = readingOverrides && readingOverrides[idx];
    if (override) return [String(override)];
    const raw = dict && dict[ch];
    if (!raw) return [];
    return raw.split(",").filter(Boolean);
  });
  const readingSets = readings.map((r) => new Set(r));
  const SUB = 9;
  const SKIP = 10;
  const W = N + 1;
  const dp = new Int32Array((M + 1) * W);
  const moves = new Uint8Array((M + 1) * W);
  for (let i = 0; i <= M; i++) dp[i * W] = i * SKIP;
  for (let j = 0; j <= N; j++) dp[j] = j * SKIP;
  for (let i = 1; i <= M; i++) {
    const set = readingSets[i - 1];
    for (let j = 1; j <= N; j++) {
      const diag = dp[(i - 1) * W + (j - 1)] + (set.has(tokens[j - 1]) ? 0 : SUB);
      const del = dp[(i - 1) * W + j] + SKIP;
      const ins = dp[i * W + (j - 1)] + SKIP;
      let best = diag;
      let mv = 0;
      if (del < best) { best = del; mv = 1; }
      if (ins < best) { best = ins; mv = 2; }
      dp[i * W + j] = best;
      moves[i * W + j] = mv;
    }
  }
  const byToken = new Array(N).fill(null);
  const unmatchedChars = [];
  let matched = 0;
  let exact = 0;
  let mismatches = 0;
  let unmatchedTokens = 0;
  let i = M;
  let j = N;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const mv = moves[i * W + j];
      if (mv === 0) {
        const ch = chars[i - 1];
        const pinyin = tokens[j - 1];
        const isMatch = readingSets[i - 1].has(pinyin);
        byToken[j - 1] = {
          char: ch,
          charIndex: i - 1,
          readings: readings[i - 1],
          expected: readings[i - 1][0] || null,
          isMatch,
        };
        matched++;
        if (isMatch) exact++;
        else mismatches++;
        i--;
        j--;
        continue;
      }
      if (mv === 1) {
        unmatchedChars.push(chars[i - 1]);
        i--;
        continue;
      }
      unmatchedTokens++;
      j--;
      continue;
    }
    if (i > 0) {
      unmatchedChars.push(chars[i - 1]);
      i--;
    } else {
      unmatchedTokens++;
      j--;
    }
  }
  unmatchedChars.reverse();
  return {
    byToken,
    totalChars: M,
    totalTokens: N,
    matched,
    exact,
    mismatches,
    unmatchedChars,
    unmatchedTokens,
  };
}


// Pick the ground-truth reading for a matched character using edit distance.
// For distance comparison u and v are treated as equivalent so ASR u/v
// confusions (lu/lv, nu/nv) are corrected; ties prefer the first (primary)
// dictionary reading, and j/q/x/y + ü already uses standard u spelling.
export function chooseReading(readings, recognized) {
  if (!readings || !readings.length) return recognized || "";
  const rec = String(recognized || "").toLowerCase();
  const norm = (s) => s.replace(/v/g, "u");
  const lev = (a, b) => {
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    let prev = new Array(n + 1);
    let cur = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      cur[0] = i;
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(
          prev[j] + 1,
          cur[j - 1] + 1,
          prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
        );
      }
      [prev, cur] = [cur, prev];
    }
    return prev[n];
  };
  let best = readings[0];
  let bestDist = Infinity;
  for (const r of readings) {
    const d = lev(norm(r), norm(rec));
    if (d < bestDist) {
      bestDist = d;
      best = r;
    }
  }
  return best;
}
