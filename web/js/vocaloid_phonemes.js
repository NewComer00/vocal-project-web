// Pinyin -> VOCALOID Chinese X-SAMPA phoneme mapping.
// Derived from the official VOCALOID5 Reference Manual,
// "VOCALOID5 Phonetic Symbol Table (Chinese)" (pp. 74-76).
// Only unpitched Mandarin pinyin syllables are mapped; uncovered syllables
// return null so the caller can leave the VSQX <p> unlocked for Vocaloid's
// own phonemizer.

export const VOCALOID_CHINESE_PHONEME_SYMBOLS = Object.freeze([
  "a", "o", "7", "i", "u", "y", "@`", "i\\", "i`",
  "aI", "ei", "AU", "@U", "ia", "ua", "iE_r", "yE_r", "uo",
  "iAU", "i@U", "uaI", "uei", "a_n", "AN", "@_n", "@N",
  "i_n", "iN", "iE_n", "iAN", "ua_n", "uAN", "u@_n", "u@N",
  "y_n", "UN", "y{_n", "iUN",
  "p", "p_h", "m", "f", "t", "t_h", "n", "l", "k", "k_h", "x",
  "ts\\", "ts\\_h", "s\\", "ts`", "ts`_h", "s`", "z`", "ts", "ts_h", "s",
]);

const INITIALS = new Map([
  ["zh", "ts`"],
  ["ch", "ts`_h"],
  ["sh", "s`"],
  ["b", "p"],
  ["p", "p_h"],
  ["m", "m"],
  ["f", "f"],
  ["d", "t"],
  ["t", "t_h"],
  ["n", "n"],
  ["l", "l"],
  ["g", "k"],
  ["k", "k_h"],
  ["h", "x"],
  ["j", "ts\\"],
  ["q", "ts\\_h"],
  ["x", "s\\"],
  ["r", "z`"],
  ["z", "ts"],
  ["c", "ts_h"],
  ["s", "s"],
]);

// Finals after removing the initial consonant (and after j/q/x/u -> ü and
// n/l/ue -> üe normalization).
const FINALS = new Map([
  ["a", "a"], ["o", "o"], ["e", "7"], ["i", "i"], ["u", "u"], ["v", "y"],
  ["ai", "aI"], ["ei", "ei"], ["ao", "AU"], ["ou", "@U"],
  ["an", "a_n"], ["en", "@_n"], ["ang", "AN"], ["eng", "@N"], ["ong", "UN"],
  ["ia", "ia"], ["ie", "iE_r"], ["iao", "iAU"], ["iu", "i@U"],
  ["ian", "iE_n"], ["in", "i_n"], ["iang", "iAN"], ["ing", "iN"], ["iong", "iUN"],
  ["ua", "ua"], ["uo", "uo"], ["uai", "uaI"], ["ui", "uei"],
  ["uan", "ua_n"], ["un", "u@_n"], ["uang", "uAN"], ["ueng", "u@N"],
  ["ve", "yE_r"], ["van", "y{_n"], ["vn", "y_n"],
]);

// Orthographic zero-initial syllables: y/w spellings from the manual samples.
const WHOLE_SYLLABLES = new Map([
  ["er", "@`"],
  ["yi", "i"], ["ya", "ia"], ["ye", "iE_r"], ["yao", "iAU"],
  ["you", "i@U"], ["yan", "iE_n"], ["yin", "i_n"], ["yang", "iAN"],
  ["ying", "iN"], ["yong", "iUN"], ["yu", "y"], ["yue", "yE_r"],
  ["yuan", "y{_n"], ["yun", "y_n"],
  ["wu", "u"], ["wa", "ua"], ["wo", "uo"], ["wai", "uaI"],
  ["wei", "uei"], ["wan", "ua_n"], ["wen", "u@_n"], ["wang", "uAN"],
  ["weng", "u@N"],
]);

const INITIAL_ORDER = ["zh", "ch", "sh", "b", "p", "m", "f", "d", "t",
  "n", "l", "g", "k", "h", "j", "q", "x", "r", "z", "c", "s"];

/**
 * Convert a toneless pinyin syllable (v/ü accepted) to VOCALOID Chinese
 * X-SAMPA phoneme tokens separated by single spaces.
 * Returns null when the syllable is outside the official mapping coverage.
 */
export function pinyinToVocaloidPhonemes(raw) {
  let word = String(raw || "").trim().toLowerCase()
    .replace(/[üǖǘǚǜ]/g, "v")
    .replace(/[1-5]/g, "");
  if (!word || !/^[a-z]+$/.test(word)) return null;
  const whole = WHOLE_SYLLABLES.get(word);
  if (whole) return whole;

  if (word[0] === "a" || word[0] === "o" || word[0] === "e") {
    return FINALS.get(word) || null;
  }

  let initial = "";
  for (const candidate of INITIAL_ORDER) {
    if (word.startsWith(candidate)) {
      initial = candidate;
      break;
    }
  }
  if (!initial) return null;
  const initialPhoneme = INITIALS.get(initial);
  let final = word.slice(initial.length);
  if (!final) return null;

  // j/q/x write ü as u: ju -> jü, jue -> jüe, juan -> jüan, jun -> jün.
  if ((initial === "j" || initial === "q" || initial === "x") && final.startsWith("u")) {
    final = `v${final.slice(1)}`;
  }
  // Manual comment lists nve/lve; accept common nue/lue typing as well.
  if ((initial === "n" || initial === "l") && final === "ue") final = "ve";

  // Apical vowel: z/c/s + i -> i\; zh/ch/sh/r + i -> i`.
  if (final === "i" && (initial === "z" || initial === "c" || initial === "s")) {
    return `${initialPhoneme} i\\`;
  }
  if (final === "i" && (initial === "zh" || initial === "ch" || initial === "sh" || initial === "r")) {
    return `${initialPhoneme} i\``;
  }

  const finalPhoneme = FINALS.get(final);
  if (!finalPhoneme) return null;
  return `${initialPhoneme} ${finalPhoneme}`;
}
