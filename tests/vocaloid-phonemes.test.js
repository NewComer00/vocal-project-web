import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  pinyinToVocaloidPhonemes,
  VOCALOID_CHINESE_PHONEME_SYMBOLS,
} from "../web/js/vocaloid_phonemes.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SYMBOLS = new Set(VOCALOID_CHINESE_PHONEME_SYMBOLS);

const OFFICIAL_SAMPLES = {
  // pp. 74-76 sample (pinyin) column
  ba: "p a", po: "p_h o", ke: "k_h 7", ji: "ts\\ i", yi: "i",
  fu: "f u", wu: "u", ju: "ts\\ y", qu: "ts\\_h y", xu: "s\\ y",
  nv: "n y", lv: "l y", yu: "y", er: "@`", zi: "ts i\\",
  ci: "ts_h i\\", si: "s i\\", zhi: "ts` i`", chi: "ts`_h i`",
  shi: "s` i`", ri: "z` i`", sai: "s aI", fei: "f ei", hao: "x AU",
  hou: "x @U", xia: "s\\ ia", ya: "ia", jie: "ts\\ iE_r", ye: "iE_r",
  kua: "k_h ua", wa: "ua", huo: "x uo", wo: "uo", jue: "ts\\ yE_r",
  que: "ts\\_h yE_r", xue: "s\\ yE_r", nve: "n yE_r", lve: "l yE_r",
  yue: "yE_r", xiao: "s\\ iAU", yao: "iAU", jiu: "ts\\ i@U", you: "i@U",
  kuai: "k_h uaI", wai: "uaI", gui: "k uei", wei: "uei",
  fan: "f a_n", fen: "f @_n", xin: "s\\ i_n", yin: "i_n",
  qian: "ts\\_h iE_n", yan: "iE_n", duan: "t ua_n", wan: "ua_n",
  dun: "t u@_n", wen: "u@_n", xun: "s\\ y_n", yun: "y_n",
  xuan: "s\\ y{_n", yuan: "y{_n", pang: "p_h AN", beng: "p @N",
  xing: "s\\ iN", ying: "iN", xiang: "s\\ iAN", yang: "iAN",
  chuang: "ts`_h uAN", wang: "uAN", weng: "u@N", dong: "t UN",
  xiong: "s\\ iUN", yong: "iUN", bo: "p o", de: "t 7", te: "t_h 7",
  ne: "n 7", le: "l 7", ge: "k 7", he: "x 7", qi: "ts\\_h i", xi: "s\\ i",
};

test("official VOCALOID5 Chinese phoneme inventory has 59 symbols", () => {
  assert.equal(VOCALOID_CHINESE_PHONEME_SYMBOLS.length, 59);
  assert.equal(SYMBOLS.size, 59);
});

test("pinyinToVocaloidPhonemes matches official manual samples", () => {
  for (const [pinyin, expected] of Object.entries(OFFICIAL_SAMPLES)) {
    assert.equal(pinyinToVocaloidPhonemes(pinyin), expected, pinyin);
    for (const token of expected.split(" ")) assert.ok(SYMBOLS.has(token), token);
  }
});

test("all PinyinASR syllables are mapped to official symbols except uncovered yo", () => {
  const vocab = JSON.parse(fs.readFileSync(path.join(root, "web/models/pinyin/pinyin_vocab.json"), "utf8"));
  const syllables = [...new Set(Object.keys(vocab).filter((t) => /^[a-z]+$/.test(t)))].sort();
  const unmapped = [];
  for (const syllable of syllables) {
    const mapped = pinyinToVocaloidPhonemes(syllable);
    if (!mapped) {
      unmapped.push(syllable);
      continue;
    }
    for (const token of mapped.split(" ")) {
      assert.ok(SYMBOLS.has(token), `${syllable} -> unknown symbol ${token}`);
    }
  }
  assert.deepEqual(unmapped, ["yo"]);
  assert.equal(pinyinToVocaloidPhonemes("yo"), null);
  assert.equal(pinyinToVocaloidPhonemes("Ooh"), null);
});
