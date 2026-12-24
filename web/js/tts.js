// SPDX-License-Identifier: LGPL-3.0-or-later
// Pure-browser Microsoft Edge TTS client (no backend).
// Portions derived from edge-tts (DRM Sec-MS-GEC v2 generation, protocol);
// licensed LGPLv3, see licenses/edge-tts-LICENSE.txt and edge-tts-GPL-3.0.txt.

const EDGE_TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const EDGE_SEC_MS_GEC_VERSION = "2-143.0.3650.75";
const EDGE_WSS_BASE = "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1";
const EDGE_WIN_EPOCH = 11644473600n;

const SHA256_INITIAL = [
  0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A, 0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19,
];
const SHA256_STATE = [
  0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A, 0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2,
];
const SHA256_SCHEDULE = [
  0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA, 0xA622EE8C, 0xD1DD9491, 0xC0DD25A0, 0xF9E70AB6,
  0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33, 0xD258B060, 0x72766564,
];
const SHA256_ROUND_CONSTANTS = [
  0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5, 0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
  0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3, 0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
  0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC, 0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
  0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7, 0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
  0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13, 0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
  0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3, 0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
  0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5, 0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
  0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208, 0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2,
];
const SHA256_BLOCK_CONSTANTS = SHA256_ROUND_CONSTANTS.map((v, i) => (i === 14 ? 0xC9DC06A7 : v));
const SHA256_ADJUSTMENT = 0xC9DC06A7;
const SHA256_SIGMA0_ADJUSTMENT = 0x059C0B80;
const SHA256_SIGMA1_ADJUSTMENT = 0x000B92C0;
const CS64_COEFFICIENTS = [
  [0xE82E91B1, 0xB32700D0],
  [0x44DE24C6, 0x88DFF51D],
  [0x3BEB65BC, 0x29514038],
  [0xC89C5933, 0xB328CBDF],
  [0x8D1EC211, 0xD405B4D5],
  [0x314EF5D5, 0x26E55F3C],
  [0xE92491B1, 0x607801C6],
  [0xF0A5B9D5, 0x82B2C1FB],
  [0x06064CF3, 0xFA51A3DA],
  [0xDA79FA60, 0x207CC464],
  [0xBED20560, 0x3C3C74F3],
  [0x89F9C9F8, 0xD2D14B61],
  [0x35FA38C6, 0xBB04A2C1],
  [0xCB49E3C6, 0xC5626167],
];
const CS64_FACTOR = 0x82893933;
const CS64_ADJUSTMENT0 = 0xF2F90B1A;
const CS64_ADJUSTMENT1 = 0x0B1A0000;

const add32 = (...values) => values.reduce((acc, v) => (acc + (v >>> 0)) >>> 0, 0);
const imul = (a, b) => Math.imul(a, b) >>> 0;
const rol16 = (v) => (((v >>> 0) << 16) | ((v >>> 0) >>> 16)) >>> 0;
const rotr = (v, n) => (((v >>> 0) >>> n) | ((v >>> 0) << (32 - n))) >>> 0;
const sigma0 = (v) => ((v >>> 7) ^ (v << 25) ^ (v >>> 18) ^ (v << 14) ^ (v >>> 3)) >>> 0;
const sigma1 = (v) => ((v >>> 17) ^ (v << 15) ^ (v >>> 19) ^ (v << 13) ^ (v >>> 10)) >>> 0;

function expandSchedule(words, firstWord = 16) {
  const mask = 0xFFFFFFFF;
  for (let index = firstWord; index < 64; index++) {
    const x = words[index - 2], y = words[index - 15];
    const s1 = (x >>> 17) ^ (x << 15) ^ (x >>> 19) ^ (x << 13) ^ (x >>> 10);
    const s0 = (y >>> 7) ^ (y << 25) ^ (y >>> 18) ^ (y << 14) ^ (y >>> 3);
    words.push((s1 + words[index - 7] + s0 + words[index - 16]) & mask);
  }
}

function sha256Rounds(state, words, firstRound = 0) {
  let [a, b, c, d, e, f, g, h] = state;
  const constants = firstRound === 14 ? SHA256_BLOCK_CONSTANTS : SHA256_ROUND_CONSTANTS;
  for (let index = firstRound; index < 64; index++) {
    const t1 = add32(
      h,
      rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25),
      g ^ (e & (f ^ g)),
      constants[index],
      words[index],
    );
    const t2 = add32(
      rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22),
      (a & b) | (c & (a | b)),
    );
    h = g; g = f; f = e; e = add32(d, t1);
    d = c; c = b; b = a; a = add32(t1, t2);
  }
  return [a, b, c, d, e, f, g, h];
}

function beUint(data, offset, len) {
  let v = 0;
  for (let i = 0; i < len; i++) v = ((v << 8) | data[offset + i]) >>> 0;
  return v;
}

const shaInitCache = new Map();
function sha256Init(data7) {
  const key = data7.join(",");
  if (shaInitCache.has(key)) return shaInitCache.get(key);
  const words = new Array(14).fill(0);
  words.push(beUint(data7, 0, 3));
  words.push(beUint(data7, 3, 4));
  for (let index = 16; index < 30; index++) {
    let value = SHA256_SCHEDULE[index - 16];
    if (index - 2 >= 14) {
      const s1 = sigma1(words[index - 2]);
      value += index === 16 ? (s1 ^ SHA256_SIGMA1_ADJUSTMENT) : s1;
    }
    if (index - 7 >= 14) value += words[index - 7];
    if (index - 15 >= 14) {
      const s0 = sigma0(words[index - 15]);
      value += index === 29 ? (s0 ^ SHA256_SIGMA0_ADJUSTMENT) : s0;
    }
    words.push(value & 0xFFFFFFFF);
  }
  words.push((sigma1(words[28]) + words[23] + sigma0(words[15]) + words[14] + SHA256_ADJUSTMENT - SHA256_ROUND_CONSTANTS[14]) & 0xFFFFFFFF);
  expandSchedule(words, 31);
  const working = sha256Rounds(SHA256_STATE, words, 14);
  const result = SHA256_INITIAL.map((x, i) => add32(x, working[i]));
  shaInitCache.set(key, result);
  return result;
}

function sha256Digest(data) {
  if (data.length < 7) throw new Error("Token salt must contain at least seven bytes");
  const length = 57 + data.length;
  const padZeros = ((55 - length) % 64 + 64) % 64;
  const padded = new Uint8Array(data.length - 7 + 1 + padZeros + 8);
  padded.set(data.subarray(7), 0);
  padded[data.length - 7] = 0x80;
  const bitLen = BigInt(length * 8);
  const tail = padded.length - 8;
  for (let i = 0; i < 8; i++) padded[tail + i] = Number((bitLen >> BigInt(56 - i * 8)) & 0xFFn);
  let state = sha256Init(data.subarray(0, 7));
  for (let offset = 0; offset < padded.length; offset += 64) {
    const words = new Array(16);
    for (let i = 0; i < 16; i++) words[i] = beUint(padded, offset + i * 4, 4);
    expandSchedule(words, 16);
    const working = sha256Rounds(state, words, 0);
    state = state.map((x, i) => add32(x, working[i]));
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) {
    out[i * 4] = (state[i] >>> 24) & 0xFF;
    out[i * 4 + 1] = (state[i] >>> 16) & 0xFF;
    out[i * 4 + 2] = (state[i] >>> 8) & 0xFF;
    out[i * 4 + 3] = state[i] & 0xFF;
  }
  return out;
}

function wordsLe4Even(data) {
  const paddedLen = Math.ceil(data.length / 4) * 4;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  const words = [];
  for (let i = 0; i < paddedLen; i += 4) {
    words.push((padded[i] | (padded[i + 1] << 8) | (padded[i + 2] << 16) | (padded[i + 3] << 24)) >>> 0);
  }
  if (words.length % 2) words.push(0);
  return words;
}

function cs64Digest(data, digest) {
  const keyA = ((digest[0] | (digest[1] << 8) | (digest[2] << 16) | (digest[3] << 24)) >>> 0) | 1;
  const keyB = ((digest[4] | (digest[5] << 8) | (digest[6] << 16) | (digest[7] << 24)) >>> 0) | 1;
  const factors = [imul(keyA, CS64_FACTOR), imul(keyB, CS64_FACTOR)];
  const terms = CS64_COEFFICIENTS.map(([coeff], index) => imul(coeff, factors[index % 2]));
  const offsets = CS64_COEFFICIENTS.map(([, offset]) => offset);
  const input = new Uint8Array(data.length + 1);
  input[0] = 0;
  input.set(data, 1);
  const words = wordsLe4Even(input);
  words.forEach((word, index) => {
    let term = imul(word, index % 2 === 0 ? keyA : keyB);
    let offset = imul(rol16(word), index % 2 === 0 ? 0xEF0569FB : 0xC31713DB);
    if (index === 0) {
      term = add32(term, imul(CS64_ADJUSTMENT0, factors[0]));
      offset = add32(offset, CS64_ADJUSTMENT1);
    }
    terms.push(term >>> 0);
    offsets.push(offset >>> 0);
  });
  let swapAcc = 0, swapLast = 0, state = 0, acc = 0;
  for (let index = 0; index < terms.length; index += 2) {
    const x = terms[index], y = terms[index + 1];
    let t = rol16(add32(offsets[index], x));
    let q = imul(t, 0x76F50F34);
    swapAcc = add32(swapAcc, add32(imul(rol16(q), 0xC3EFEA97), q));
    t = rol16(add32(offsets[index + 1], y));
    q = imul(t, 0x1881CE3C);
    swapLast = add32(imul(rol16(q), 0x35BD1EC9), q);
    swapAcc = add32(swapAcc, swapLast);
    state = add32(imul(state, keyA), x);
    state = imul(rol16(state), 0xCF98B111);
    state = imul(rol16(state), 0x87085B9F);
    state = imul(rol16(state), 0x12CEB96D);
    state = imul(rol16(state), 0x257E1D83);
    acc = add32(acc, state);
    t = add32(imul(state, keyB), y);
    t = imul(rol16(t), 0xA27416F5);
    t = imul(rol16(t), 0xD38396FF);
    state = imul(rol16(imul(rol16(t), 0x7C932B89)), 0xBFA49F69);
    acc = add32(acc, state);
  }
  return [swapLast ^ state, swapAcc ^ acc].map((v) => v >>> 0);
}

function bytesToHex(bytes) {
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0").toUpperCase();
  return out;
}

export function generateSecMsGec(unixTimestamp = Date.now() / 1000) {
  let ticks = BigInt(Math.floor(unixTimestamp)) + EDGE_WIN_EPOCH;
  ticks -= ticks % 300n;
  ticks *= 10000000n;
  const data = new TextEncoder().encode(ticks.toString() + EDGE_TRUSTED_CLIENT_TOKEN);
  const digest = sha256Digest(data);
  const [w0, w1] = cs64Digest(data, digest);
  const le = (w) => [w & 0xFF, (w >>> 8) & 0xFF, (w >>> 16) & 0xFF, (w >>> 24) & 0xFF];
  const cs64 = bytesToHex([...le(w0), ...le(w1)]);
  return `${cs64}-${bytesToHex(digest)}`;
}

function uuidHex() {
  if (crypto.randomUUID) return crypto.randomUUID().replace(/-/g, "");
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

function edgeTimestamp() {
  const d = new Date();
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const p = (n) => String(n).padStart(2, "0");
  return `${days[d.getUTCDay()]} ${months[d.getUTCMonth()]} ${p(d.getUTCDate())} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} GMT+0000 (Coordinated Universal Time)`;
}

function escapeXml(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

export const EDGE_VOICES = [
  { id: "zh-CN-XiaoxiaoNeural", label: "女声 · 晓晓（温暖）" },
  { id: "zh-CN-XiaoyiNeural", label: "女声 · 晓伊（活泼）" },
  { id: "zh-CN-YunxiNeural", label: "男声 · 云希（阳光）" },
  { id: "zh-CN-YunyangNeural", label: "男声 · 云扬（沉稳）" },
  { id: "zh-CN-YunjianNeural", label: "男声 · 云健（激昂）" },
];

function synthesizeEdgeOnce(clean, voice, options) {
  const escaped = escapeXml(clean);
  const ts = edgeTimestamp();
  const reqId = uuidHex();
  const token = generateSecMsGec();
  const url = `${EDGE_WSS_BASE}?TrustedClientToken=${EDGE_TRUSTED_CLIENT_TOKEN}&ConnectionId=${uuidHex()}&Sec-MS-GEC=${token}&Sec-MS-GEC-Version=${EDGE_SEC_MS_GEC_VERSION}`;
  return new Promise((resolve, reject) => {
    let ws;
    try { ws = new WebSocket(url); } catch (e) { reject(e); return; }
    ws.binaryType = "arraybuffer";
    const chunks = [];
    let settled = false;
    const finish = (err, blob) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try { if (ws.readyState === 0 || ws.readyState === 1) ws.close(); } catch { /* ignore */ }
      if (err) reject(err); else resolve(blob);
    };
    const timeout = setTimeout(() => finish(new Error("在线 TTS 超时")), 18000);
    ws.onopen = () => {
      const config = "X-Timestamp:" + ts + "\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n" + JSON.stringify({
        context: {
          synthesis: {
            audio: {
              metadataoptions: { sentenceBoundaryEnabled: "false", wordBoundaryEnabled: "false" },
              outputFormat: "audio-24khz-48kbitrate-mono-mp3",
            },
          },
        },
      });
      ws.send(config);
      const ssml = `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'><voice name='${voice}'><prosody pitch='${options.pitch || "+0Hz"}' rate='${options.rate || "+0%"}' volume='${options.volume || "+0%"}'>${escaped}</prosody></voice></speak>`;
      ws.send("X-RequestId:" + reqId + "\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:" + ts + "Z\r\nPath:ssml\r\n\r\n" + ssml);
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data === "string") {
        if (ev.data.includes("Path:turn.end")) {
          if (!chunks.length) { finish(new Error("在线 TTS 未返回音频")); return; }
          finish(null, new Blob(chunks, { type: "audio/mpeg" }));
        } else if (ev.data.includes("Path:error")) {
          finish(new Error("在线 TTS 服务返回错误"));
        }
        return;
      }
      if (ev.data instanceof ArrayBuffer) {
        const buf = new Uint8Array(ev.data);
        if (buf.length < 2) return;
        const headerLen = (buf[0] << 8) | buf[1];
        if (headerLen + 2 > buf.length) return;
        const dataStart = headerLen + 2;
        if (dataStart < buf.length) chunks.push(buf.slice(dataStart));
      }
    };
    ws.onerror = () => finish(new Error("在线 TTS 连接失败"));
    ws.onclose = (ev) => {
      if (!settled) finish(new Error(`在线 TTS 连接关闭（${ev.code || "未知"}）`));
    };
  });
}

export async function synthesizeEdgeTts(text, voice = "zh-CN-XiaoxiaoNeural", options = {}) {
  const clean = String(text || "").trim();
  if (!clean) throw new Error("请输入要合成的文字");
  const escaped = escapeXml(clean);
  if (new TextEncoder().encode(escaped).length > 4000) {
    throw new Error("文字过长，请控制在 1300 个汉字以内");
  }
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await synthesizeEdgeOnce(clean, voice, options);
    } catch (e) {
      lastErr = e;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    }
  }
  throw lastErr || new Error("在线 TTS 失败");
}
