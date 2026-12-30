// Vocal project worker: PinyinASR (INT8) + hybrid RMVPE/SwiftF0 pitch + GAME INT8 DQ note extraction.
import * as ort from "../vendor/ort/ort.mjs";
import initWasm, {
  hybrid_merge_wasm,
  rmvpe_decode_wasm,
  rmvpe_mel_frames,
  rmvpe_mel_pcm,
  rmvpe_pad_mel,
  swift_prepare_audio_wasm,
  swift_timestamps_wasm,
} from "../vendor/wasm/wasm.js";
import { refineTokenBoundaries, refineSyllableBoundaries } from "./refine.js";
import { sliceGameAudio } from "./game.js";
import { filterGameNotes } from "./game_notes.js";
import { retuneSkippedGameNotes } from "./game_retune.js";
import { alignTokensToGameNotes } from "./project.js";
import { RANGE_CONCURRENCY, RANGE_MIN_SIZE, probeRangeOrFullResponse, downloadRangeBytes } from "./range_download.js";
import { shiftToWav } from "./pitch_shift.js";
import { ASSET_MODE } from "./asset_config.js";

const SAMPLE_RATE = 16000;
const MAX_DURATION_SECONDS = 60;
const FRAME_SECONDS = 0.02;
const SPECIAL_TOKENS = new Set(["<blank>", "<pad>", "<unk>", "pad"]);

const PINYIN_SIZE = 97937293;
const PINYIN_SHA256 = "7854d0a3272fcaa1e7ee8a3cfb02bfe9e0cbcedec205ca75dffe7b76c011d432";
const PINYIN_OFFICIAL_URL = "https://huggingface.co/NewComer00/PinyinASR-quant/resolve/main/models/model_int8_dq.onnx";
const HF_CANONICAL_PREFIX = "https://huggingface.co/";
const HF_MIRROR_ORIGIN = "https://hf-mirror.com";
const GEO_LOOKUP_URL = "https://api.country.is/";
const GEO_LOOKUP_TIMEOUT_MS = 4000;
const HF_MIRROR_MODES = new Set(["auto", "on", "off"]);
let hfMirrorMode = "auto";
let geoCountryPromise = null;
let geoModeLogged = false;
const RMVPE_OFFICIAL_URL = "https://huggingface.co/NewComer00/rmvpe-quant/resolve/main/models/rmvpe-w4-w8-gru8.onnx";
const RMVPE_SIZE = 9011966;
const RMVPE_SHA256 = "2b1c01998b27ee08fe310aa2d684fad36e8d08fc23690ae6930cf78e6acb94e6";
const SWIFT_F0_CANDIDATES = [
  { url: "https://cdn.jsdelivr.net/gh/lars76/swift-f0@v0.1.2/swift_f0/model.onnx", host: "cdn.jsdelivr.net", label: "jsDelivr", isMirror: false },
  { url: "https://gh-proxy.com/https://raw.githubusercontent.com/lars76/swift-f0/v0.1.2/swift_f0/model.onnx", host: "gh-proxy.com", label: "gh-proxy", isMirror: false },
  { url: "https://raw.githubusercontent.com/lars76/swift-f0/v0.1.2/swift_f0/model.onnx", host: "raw.githubusercontent.com", label: "GitHub Raw", isMirror: false },
];
const SWIFT_SIZE = 399114;
const SWIFT_SHA256 = "fa91bb45512b90339cf4b00a599ba8fe3a253c46419fcfe6b46df77a8a8336a5";
const RUST_WASM_URL = "https://huggingface.co/NewComer00/expressive-web/resolve/main/wasm_bg.wasm";
const RUST_WASM_SIZE = 854130;
const RUST_WASM_SHA256 = "d504eca243217a8f2ad716b4cbc4e3f45b1af4f0fca6462322a7a70d61a11cf6";
const ORT_WASM_SIZE = 14848852;
const ORT_WASM_SHA256 = "4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d";
const ORT_WASM_CDN_CANDIDATES = [
  { url: "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.wasm", host: "cdn.jsdelivr.net", label: "jsDelivr", isMirror: false, connectTimeoutMs: 8000, stallMs: 15000 },
  { url: "https://registry.npmmirror.com/onnxruntime-web/1.31.1/files/dist/ort-wasm-simd-threaded.wasm", host: "registry.npmmirror.com", label: "npmmirror 中国镜像", isMirror: false, connectTimeoutMs: 8000, stallMs: 15000 },
  { url: "https://fastly.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.wasm", host: "fastly.jsdelivr.net", label: "jsDelivr Fastly", isMirror: false, connectTimeoutMs: 8000, stallMs: 15000 },
  { url: "https://gcore.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.wasm", host: "gcore.jsdelivr.net", label: "jsDelivr Gcore", isMirror: false, connectTimeoutMs: 8000, stallMs: 15000 },
  { url: "https://unpkg.com/onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.wasm", host: "unpkg.com", label: "unpkg", isMirror: false, connectTimeoutMs: 8000, stallMs: 15000 },
];
const PINYIN_PRO_SIZE = 325698;
const PINYIN_PRO_SHA256 = "a488173470768ace074c3c4fffbb880e83523b3aa9598a8147c930e7f2d5c7dc";
const PINYIN_PRO_CDN_CANDIDATES = [
  { url: "https://cdn.jsdelivr.net/npm/pinyin-pro@3.29.5/dist/index.js", host: "cdn.jsdelivr.net", label: "jsDelivr", isMirror: false, connectTimeoutMs: 8000, stallMs: 15000 },
  { url: "https://registry.npmmirror.com/pinyin-pro/3.29.5/files/dist/index.js", host: "registry.npmmirror.com", label: "npmmirror 中国镜像", isMirror: false, connectTimeoutMs: 8000, stallMs: 15000 },
  { url: "https://fastly.jsdelivr.net/npm/pinyin-pro@3.29.5/dist/index.js", host: "fastly.jsdelivr.net", label: "jsDelivr Fastly", isMirror: false, connectTimeoutMs: 8000, stallMs: 15000 },
  { url: "https://gcore.jsdelivr.net/npm/pinyin-pro@3.29.5/dist/index.js", host: "gcore.jsdelivr.net", label: "jsDelivr Gcore", isMirror: false, connectTimeoutMs: 8000, stallMs: 15000 },
  { url: "https://unpkg.com/pinyin-pro@3.29.5/dist/index.js", host: "unpkg.com", label: "unpkg", isMirror: false, connectTimeoutMs: 8000, stallMs: 15000 },
];
const GAME_CONFIG_PATH = "../models/game/config.json";
const GAME_CONFIG_SIZE = 198;
const GAME_CONFIG_SHA256 = "60dfe7e7b57db29475604eeea9b2abf5f8cd2a49326f1f4bc0e1c14ed151a55e";
const VOCAB_PATH = "../models/pinyin/pinyin_vocab.json";
const VOCAB_SIZE = 6130;
const VOCAB_SHA256 = "c48a2622c148d2cf1cc10c13cf7200901635d2090bfa1ddaffeaa6a2d4e8df65";
const GAME_MODELS = [
  { key: "encoder", url: "https://huggingface.co/NewComer00/GAME-quant/resolve/main/models/int8_dq/encoder.onnx", size: 3201493, sha: "80a1cf5b452037e24a849794041abea7765365d28ca2d0994b2321c3c5034d43", label: "GAME encoder", localPath: "../models/game/encoder.onnx" },
  { key: "segmenter", url: "https://huggingface.co/NewComer00/GAME-quant/resolve/main/models/int8_dq/segmenter.onnx", size: 6117776, sha: "70df472b9069c89737956fee760261582366476ccea95900311332c0d7e08b21", label: "GAME segmenter", localPath: "../models/game/segmenter.onnx" },
  { key: "estimator", url: "https://huggingface.co/NewComer00/GAME-quant/resolve/main/models/int8_dq/estimator.onnx", size: 5533359, sha: "e8d4c78156db753f454024228947afcf478608d26317362de42daef9a8f44634", label: "GAME estimator", localPath: "../models/game/estimator.onnx" },
];
const MODEL_CACHE_NAME = "vocal-model-assets-v1";
const MODEL_CACHE_PREFIX = "https://local.cache/vocal-models/v1/";
const MODEL_IDB_NAME = "vocal-model-assets-idb-v1";
const MODEL_IDB_STORE = "models";

let pinyinSession = null;
let rmvpeSession = null;
let swiftSession = null;
let gameConfig = null;
let gameLanguageId = 0;
let gameEncoder = null;
let gameSegmenter = null;
let gameEstimator = null;
let id2token = {};
let blankId = 0;
let initPromise = null;
let wasmReady = false;
let activeAnalysis = null;

function post(type, payload = {}, transfer = []) {
  self.postMessage({ type, ...payload }, transfer);
}
function progress(stage, message, loaded = 0, total = 0) {
  post("progress", { stage, message, loaded, total });
}
function log(message) {
  post("log", { message });
}
function errMsg(e) {
  return e instanceof Error ? e.message : String(e);
}
function yieldToEventLoop() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
function formatSizeMB(bytes) {
  const mb = (Number(bytes) || 0) / 1e6;
  return `${mb < 1 ? mb.toFixed(2) : mb.toFixed(1)} MB`;
}

function hfMirrorModeLabel(mode = hfMirrorMode) {
  if (mode === "on") return "开启（优先 hf-mirror.com）";
  if (mode === "off") return "关闭（优先 Hugging Face）";
  return "自动（按 IP，查询失败用镜像）";
}
function setHfMirrorMode(mode) {
  if (HF_MIRROR_MODES.has(mode)) {
    if (hfMirrorMode !== mode) geoModeLogged = false;
    hfMirrorMode = mode;
  }
}
function huggingFaceFetchCandidates(canonicalUrl) {
  const official = { url: canonicalUrl, host: "huggingface.co", label: "Hugging Face", isMirror: false };
  if (!canonicalUrl.startsWith(HF_CANONICAL_PREFIX)) return [official];
  const mirror = {
    url: `${HF_MIRROR_ORIGIN}/${canonicalUrl.slice(HF_CANONICAL_PREFIX.length)}`,
    host: "hf-mirror.com",
    label: "hf-mirror.com",
    isMirror: true,
  };
  return hfMirrorMode === "on" ? [mirror, official] : [official, mirror];
}
async function fetchGeoCountry() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEO_LOOKUP_TIMEOUT_MS);
  try {
    const response = await fetch(GEO_LOOKUP_URL, {
      mode: "cors",
      credentials: "omit",
      redirect: "follow",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = await response.json();
    const country = typeof data?.country === "string" ? data.country.trim().toUpperCase() : "";
    return /^[A-Z]{2}$/.test(country) ? country : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
function detectGeoCountry() {
  if (!geoCountryPromise) {
    geoCountryPromise = fetchGeoCountry().then(
      (country) => {
        if (!country) geoCountryPromise = null;
        return country;
      },
      () => {
        geoCountryPromise = null;
        return null;
      },
    );
  }
  return geoCountryPromise;
}
async function rankCandidatesByLocation(candidates) {
  if (candidates.length < 2) return candidates;
  const mirror = candidates.find((candidate) => candidate.isMirror);
  const official = candidates.find((candidate) => !candidate.isMirror);
  if (!mirror || !official) return candidates;
  const country = await detectGeoCountry();
  // China mainland or failed geo lookup (null) prefers the mirror; only a
  // confirmed non-CN country prefers Hugging Face.
  return country && country !== "CN" ? [official, mirror] : [mirror, official];
}
async function resolveHuggingFaceCandidates(canonicalUrl, stage, label) {
  let candidates = huggingFaceFetchCandidates(canonicalUrl);
  if (candidates.length < 2) return candidates;
  if (hfMirrorMode === "auto") {
    progress(stage, `按 IP 选择 ${label} 下载源`);
    if (!geoModeLogged) log("HF 镜像自动模式：查询 IP 选择下载源");
    candidates = await rankCandidatesByLocation(candidates);
    if (!geoModeLogged) {
      log(`HF 镜像自动模式：${candidates[0].isMirror ? "优先 hf-mirror.com（中国大陆或查询失败）" : "优先 Hugging Face（非中国大陆）"}`);
      geoModeLogged = true;
    }
  }
  return candidates;
}
function assertPcm(pcm) {
  if (!(pcm instanceof Float32Array) || pcm.length === 0) throw new Error("音频为空");
  const duration = pcm.length / SAMPLE_RATE;
  if (duration > MAX_DURATION_SECONDS + 0.05) {
    throw new Error(`音频时长 ${duration.toFixed(1)} 秒，超过 ${MAX_DURATION_SECONDS} 秒上限，请分段录音`);
  }
  return duration;
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function remoteFetchInit() {
  return {
    redirect: "follow",
    referrerPolicy: "no-referrer",
    credentials: "omit",
  };
}

async function readResponseBytesWithProgress(res, expectedSize, onProgress, { stallMs = 0, controller = null } = {}) {
  const headerSize = Number(res.headers.get("content-length")) || 0;
  const encoding = (res.headers.get("content-encoding") || "").toLowerCase();
  const encoded = encoding && encoding !== "identity";
  const total = expectedSize || (!encoded ? headerSize : 0) || 0;
  let stallTimer = 0;
  const armStall = () => {
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = stallMs > 0 && controller ? setTimeout(() => controller.abort(), stallMs) : 0;
  };
  try {
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      const chunks = [];
      let loaded = 0;
      let last = 0;
      armStall();
      for (;;) {
        const { done, value } = await reader.read();
        armStall();
        if (done) break;
        chunks.push(value);
        loaded += value.byteLength;
        const now = performance.now();
        if (now - last > 120 || (total > 0 && loaded >= total)) {
          last = now;
          onProgress(loaded, total);
        }
      }
      const out = new Uint8Array(loaded);
      let off = 0;
      for (const c of chunks) { out.set(c, off); off += c.byteLength; }
      onProgress(loaded, total || loaded);
      return out;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    onProgress(bytes.byteLength, total || bytes.byteLength);
    return bytes;
  } finally {
    if (stallTimer) clearTimeout(stallTimer);
  }
}

async function fetchBytesWithProgress(url, expectedSize, label, onProgress, { connectTimeoutMs = 0, stallMs = 0 } = {}) {
  const controller = new AbortController();
  let connectTimer = 0;
  const armConnect = () => {
    if (connectTimer) clearTimeout(connectTimer);
    connectTimer = connectTimeoutMs > 0 ? setTimeout(() => controller.abort(), connectTimeoutMs) : 0;
  };
  try {
    armConnect();
    const res = await fetch(url, { ...remoteFetchInit(), signal: controller.signal });
    if (connectTimer) clearTimeout(connectTimer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await readResponseBytesWithProgress(res, expectedSize, onProgress, { stallMs, controller });
  } catch (e) {
    if (controller.signal.aborted) throw new Error("下载超时");
    throw e;
  } finally {
    if (connectTimer) clearTimeout(connectTimer);
  }
}

async function verify(bytes, expectedSize, expectedSha, label) {
  if (expectedSize && bytes.byteLength !== expectedSize) {
    throw new Error(`${label}大小不匹配：${bytes.byteLength} B，期望 ${expectedSize} B`);
  }
  const digest = await sha256Hex(bytes);
  if (digest !== expectedSha) throw new Error(`${label} SHA-256 校验失败：${digest}`);
  return digest;
}

function cacheKeyForAsset(id) {
  return `${MODEL_CACHE_PREFIX}${id}`;
}
function assetIdFromPath(path) {
  return String(path).replace(/^\.\.\//, "").replace(/\?.*$/, "");
}
function localStaticCandidates(path) {
  return [{ url: new URL(path, import.meta.url).href, host: "本地站点", label: "本地站点", isMirror: false, isLocal: true }];
}
async function openCache(name = MODEL_CACHE_NAME) {
  try { if (typeof caches !== "undefined") return await caches.open(name); } catch { /* ignore */ }
  return null;
}
function openDb(name = MODEL_IDB_NAME) {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("IndexedDB unavailable")); return; }
    let req;
    try { req = indexedDB.open(name, 1); } catch (e) { reject(e); return; }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MODEL_IDB_STORE)) db.createObjectStore(MODEL_IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
  });
}
function idbGet(key, dbName = MODEL_IDB_NAME) {
  return openDb(dbName).then((db) => new Promise((resolve, reject) => {
    let tx;
    try { tx = db.transaction(MODEL_IDB_STORE, "readonly"); } catch (e) { db.close(); reject(e); return; }
    const req = tx.objectStore(MODEL_IDB_STORE).get(key);
    req.onsuccess = () => { const r = req.result; db.close(); resolve(r?.bytes ? new Uint8Array(r.bytes) : null); };
    req.onerror = () => { db.close(); reject(req.error); };
  }));
}
function idbPut(bytes, key, dbName = MODEL_IDB_NAME) {
  return openDb(dbName).then((db) => new Promise((resolve, reject) => {
    let tx;
    try { tx = db.transaction(MODEL_IDB_STORE, "readwrite"); } catch (e) { db.close(); reject(e); return; }
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error); };
    try { tx.objectStore(MODEL_IDB_STORE).put({ sha256: key, size: bytes.byteLength, bytes }, key); }
    catch (e) { db.close(); reject(e); }
  }));
}

async function loadCachedAsset({
  id,
  label,
  size,
  sha,
  stage = "model",
  getCandidates,
  localPath = null,
  progressMessage = null,
  rangeDownload = false,
}) {
  const cacheKey = cacheKeyForAsset(id);
  const cache = await openCache();
  // 1) Cache Storage
  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        progress(stage, `读取缓存：${label}`);
        const bytes = new Uint8Array(await hit.arrayBuffer());
        try {
          await verify(bytes, size, sha, label);
          log(`${label} 缓存命中（SHA-256 校验通过）`);
          return bytes;
        } catch (e) {
          try { await cache.delete(cacheKey); } catch { /* ignore */ }
          log(`${label} 缓存校验失败，重新下载：${errMsg(e)}`);
        }
      }
    } catch (e) {
      log(`Cache Storage 读取失败：${errMsg(e)}`);
    }
  }
  // 2) IndexedDB fallback
  let idbBytes = null;
  try {
    idbBytes = await idbGet(sha, MODEL_IDB_NAME);
  } catch { /* IndexedDB unavailable */ }
  if (idbBytes) {
    progress(stage, `读取缓存：${label}`);
    try {
      await verify(idbBytes, size, sha, label);
      log(`${label} 缓存命中（IndexedDB，SHA-256 校验通过）`);
      return idbBytes;
    } catch (e) {
      log(`${label} IndexedDB 缓存校验失败：${errMsg(e)}`);
    }
  }
  // 3) Resolve download candidates by build-time mode:
  // - local: only the bundled same-origin path, never remote fallback;
  // - remote: only remote candidates (no local 404 probing); assets without
  //   remote candidates (vocab/config) are always local.
  const localCandidate = localPath ? localStaticCandidates(localPath)[0] : null;
  async function* candidateStream() {
    if (ASSET_MODE === "local") {
      if (!localCandidate) throw new Error(`静态模式缺少本地资源路径：${id}`);
      yield localCandidate;
      return;
    }
    if (!getCandidates) {
      if (localCandidate) yield localCandidate;
      return;
    }
    const remote = typeof getCandidates === "function" ? await getCandidates() : (getCandidates || []);
    for (const candidate of remote || []) yield candidate;
  }
  const errors = [];
  let i = 0;
  for await (const candidate of candidateStream()) {
    const host = candidate.host || candidate.label || id;
    if (i > 0) log(`首选源失败，回退到 ${candidate.label || host}`);
    try {
      const verb = candidate.isLocal ? "加载" : "下载";
      const formatDownload = progressMessage
        || ((loaded, total) => `${verb} ${label}：${formatSizeMB(loaded)} / ${formatSizeMB(total || size)}`);
      const reportDownload = (loaded, total) =>
        progress(stage, formatDownload(loaded, total || size, candidate), loaded, total || size);
      progress(stage, formatDownload(0, size, candidate), 0, size);
      const useRange = !candidate.isLocal && rangeDownload && Number.isFinite(size) && size >= RANGE_MIN_SIZE;
      const fetchOptions = {
        connectTimeoutMs: Number(candidate.connectTimeoutMs) || 0,
        stallMs: Number(candidate.stallMs) || 0,
      };
      const downloadCandidate = async () => {
        if (!useRange) {
          return fetchBytesWithProgress(candidate.url, size, label, reportDownload, fetchOptions);
        }
        const baseInit = remoteFetchInit();
        const probe = await probeRangeOrFullResponse(candidate.url, size, { init: baseInit });
        if (probe.kind === "error") throw new Error(probe.message);
        if (probe.kind === "full") {
          log(`${label}：${host} 忽略 Range，使用单流下载`);
          return readResponseBytesWithProgress(probe.response, size, reportDownload);
        }
        if (probe.kind === "supported") {
          log(`${RANGE_CONCURRENCY} 路并发 Range 下载 ${label}（${host}）`);
          try {
            return await downloadRangeBytes({
              url: candidate.url,
              size,
              concurrency: RANGE_CONCURRENCY,
              init: baseInit,
              onProgress: reportDownload,
            });
          } catch (e) {
            log(`${label}：并发 Range 失败（${host}），回退单流：${errMsg(e)}`);
          }
        } else {
          log(`${label}：${host} 不支持 Range（${probe.message}），回退单流`);
        }
        return fetchBytesWithProgress(candidate.url, size, label, reportDownload, fetchOptions);
      };
      const bytes = await timed(`下载 ${label}`, downloadCandidate);
      progress(stage, `校验 ${label}`, size, size);
      await timed(`校验 ${label}`, () => verify(bytes, size, sha, label));
      log(`${label} ${candidate.isLocal ? "本地加载" : "下载"}并校验成功（${host}${i > 0 ? "，回退源" : ""}）`);
      progress(stage, `缓存 ${label}`);
      let stored = false;
      if (cache) {
        try {
          await cache.put(cacheKey, new Response(bytes, {
            headers: {
              "Content-Type": "application/octet-stream",
              "X-Model-Size": String(bytes.byteLength),
            },
          }));
          stored = true;
          log(`${label} 已缓存到 Cache Storage`);
        } catch { /* fallback to IDB */ }
      }
      if (!stored) {
        try {
          await idbPut(bytes, sha, MODEL_IDB_NAME);
          log(`${label} 已缓存到 IndexedDB`);
        } catch { /* ignore */ }
      }
      return bytes;
    } catch (e) {
      const message = errMsg(e);
      errors.push(`${host}: ${message}`);
      log(`${candidate.isLocal ? "本地加载" : "下载"}失败（${host}）：${message}`);
    }
    i++;
  }
  throw new Error(`${label}加载失败：${errors.join("；")}`);
}

async function loadLocalAsset(path, size, sha, label) {
  return loadCachedAsset({
    id: assetIdFromPath(path),
    label,
    size,
    sha,
    stage: "model",
    localPath: path,
  });
}

function loadHuggingFaceModel({ id, label, url, size, sha, stage = "model", progressMessage = null, localPath = null }) {
  return loadCachedAsset({
    id,
    label,
    size,
    sha,
    stage,
    progressMessage,
    localPath,
    rangeDownload: true,
    getCandidates: () => resolveHuggingFaceCandidates(url, stage, label),
  });
}

async function fetchPinyinModel() {
  return loadHuggingFaceModel({
    id: "pinyin-asr/model_int8_dq.onnx",
    label: "PinyinASR",
    url: PINYIN_OFFICIAL_URL,
    size: PINYIN_SIZE,
    sha: PINYIN_SHA256,
    stage: "pinyin-model",
    localPath: "../models/pinyin/model_int8_dq.onnx",
    progressMessage: (loaded, total, candidate) =>
      `从 ${candidate.host} 加载 PinyinASR：${(loaded / 1e6).toFixed(1)} / ${((total || PINYIN_SIZE) / 1e6).toFixed(1)} MB`,
  });
}

// 1-node Identity model: forces ORT to fetch and compile its WASM runtime up front.
const WARMUP_MODEL = "CAg6NwoQCgF4EgF5IghJZGVudGl0eRIBZ1oPCgF4EgoKCAgBEgQKAggBYg8KAXkSCgoICAESBAoCCAFCBAoAEBE=";

async function timed(step, fn) {
  const t0 = performance.now();
  try {
    const result = await fn();
    log(`[耗时] ${step}：${((performance.now() - t0) / 1000).toFixed(2)} s`);
    return result;
  } catch (e) {
    log(`[失败] ${step}（${((performance.now() - t0) / 1000).toFixed(2)} s）：${e?.name || "Error"} - ${errMsg(e)}`);
    throw e;
  }
}

async function loadOnnxSession(bytes, label, progressMessage = `创建会话：${label}`) {
  progress("model", progressMessage);
  return timed(`创建会话 ${label}`, () => ort.InferenceSession.create(bytes, {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
  }));
}

async function init() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const t0 = performance.now();
    const ortBase = new URL("../vendor/ort/", import.meta.url).href;
    ort.env.wasm.wasmPaths = {
      mjs: ortBase + "ort-wasm-simd-threaded.mjs",
      wasm: new URL("../vendor/ort/ort-wasm-simd-threaded.wasm", import.meta.url).href,
    };
    const supportsThreads = self.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined";
    const cores = typeof navigator !== "undefined" && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 1;
    ort.env.wasm.numThreads = supportsThreads ? Math.max(1, Math.min(4, cores)) : 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.simd = true;
    log(`ONNX Runtime：WASM · ${ort.env.wasm.numThreads} 线程${supportsThreads ? "" : "（无跨源隔离）"}`);

    // Rust DSP WASM (RMVPE mel/decode, SwiftF0 prepare/timestamps, hybrid merge)
    const rustWasmBytes = await loadHuggingFaceModel({
      id: "vendor/wasm/wasm_bg.wasm",
      label: "Rust/WASM",
      url: RUST_WASM_URL,
      size: RUST_WASM_SIZE,
      sha: RUST_WASM_SHA256,
      localPath: "../vendor/wasm/wasm_bg.wasm",
    });
    progress("model", "初始化 Rust/WASM");
    await timed("初始化 Rust/WASM", () => initWasm({ module_or_path: rustWasmBytes }));
    wasmReady = true;

    const ortWasmBytes = await loadCachedAsset({
      id: "vendor/ort/ort-wasm-simd-threaded.wasm",
      label: "ONNX Runtime WASM",
      size: ORT_WASM_SIZE,
      sha: ORT_WASM_SHA256,
      localPath: "../vendor/ort/ort-wasm-simd-threaded.wasm",
      getCandidates: ORT_WASM_CDN_CANDIDATES,
    });
    ort.env.wasm.wasmBinary = ortWasmBytes;
    const warmupBytes = Uint8Array.from(atob(WARMUP_MODEL), (c) => c.charCodeAt(0));
    const warmup = await loadOnnxSession(warmupBytes, "推理引擎", "初始化推理引擎（ONNX Runtime）");
    await warmup.release();

    // Load small bundled pitch models first (fast feedback)
    const rmvpeBytes = await loadHuggingFaceModel({
      id: "rmvpe/rmvpe-w4-w8-gru8.onnx",
      label: "RMVPE",
      url: RMVPE_OFFICIAL_URL,
      size: RMVPE_SIZE,
      sha: RMVPE_SHA256,
      localPath: "../models/rmvpe/rmvpe-w4-w8-gru8.onnx",
    });
    rmvpeSession = await loadOnnxSession(rmvpeBytes, "RMVPE");
    const swiftBytes = await loadCachedAsset({
      id: "swift-f0/model.onnx",
      label: "SwiftF0",
      size: SWIFT_SIZE,
      sha: SWIFT_SHA256,
      localPath: "../models/swift-f0/model.onnx",
      getCandidates: SWIFT_F0_CANDIDATES,
    });
    swiftSession = await loadOnnxSession(swiftBytes, "SwiftF0");

    // Pinyin vocabulary + model
    const vocabBytes = await loadLocalAsset(VOCAB_PATH, VOCAB_SIZE, VOCAB_SHA256, "拼音词表");
    const vocab = JSON.parse(new TextDecoder().decode(vocabBytes));
    id2token = {};
    for (const [tok, id] of Object.entries(vocab)) id2token[Number(id)] = String(tok);
    blankId = Number(vocab["<blank>"] ?? 0);
    log(`拼音词表：${Object.keys(id2token).length} 个 token`);

    if (ASSET_MODE !== "local") log(`HF 镜像模式：${hfMirrorModeLabel()}`);
    const pinyinBytes = await fetchPinyinModel();
    pinyinSession = await loadOnnxSession(pinyinBytes, "PinyinASR");

    const configBytes = await loadLocalAsset(GAME_CONFIG_PATH, GAME_CONFIG_SIZE, GAME_CONFIG_SHA256, "GAME 配置");
    gameConfig = JSON.parse(new TextDecoder().decode(configBytes));
    const zhId = Number(gameConfig.languages && gameConfig.languages.zh);
    if (!Number.isInteger(zhId) || zhId <= 0) {
      throw new Error("GAME 配置缺少中文语言 ID（zh）");
    }
    gameLanguageId = zhId;
    log(`GAME 模式：中文（language_id=${gameLanguageId}）`);
    const gameSessions = {};
    for (const model of GAME_MODELS) {
      const bytes = await loadHuggingFaceModel({
        id: `game/${model.key}.onnx`,
        label: model.label,
        url: model.url,
        size: model.size,
        sha: model.sha,
        localPath: model.localPath,
      });
      gameSessions[model.key] = await loadOnnxSession(bytes, model.label);
    }
    gameEncoder = gameSessions.encoder;
    gameSegmenter = gameSessions.segmenter;
    gameEstimator = gameSessions.estimator;
    log(`GAME 模型：${GAME_MODELS.map((m) => m.key).join(" / ")}`);

    const loadMs = performance.now() - t0;
    post("ready", { loadMs });
  })();
  try {
    await initPromise;
  } catch (e) {
    initPromise = null;
    throw e;
  }
}

function decodePinyin(pcm) {
  if (!pinyinSession) throw new Error("PinyinASR 模型尚未加载完成");
  const n = pcm.length;
  const inputValues = new Float32Array(n);
  for (let i = 0; i < n; i++) inputValues[i] = Number.isFinite(pcm[i]) ? pcm[i] : 0;
  const feeds = {
    input_values: new ort.Tensor("float32", inputValues, [1, n]),
    attention_mask: new ort.Tensor("int64", new BigInt64Array(n).fill(1n), [1, n]),
  };
  const t0 = performance.now();
  return pinyinSession.run(feeds).then((outputs) => {
    const inferMs = performance.now() - t0;
    const logits = outputs[pinyinSession.outputNames[0]];
    if (!logits) throw new Error("PinyinASR 模型输出缺少 logits");
    const [, T, C] = logits.dims;
    const data = logits.data;
    const ids = new Int32Array(T);
    const frameConf = new Float32Array(T);
    for (let f = 0; f < T; f++) {
      const off = f * C;
      let max = -Infinity, arg = 0;
      for (let c = 0; c < C; c++) {
        const v = data[off + c];
        if (v > max) { max = v; arg = c; }
      }
      ids[f] = arg;
      let sum = 0;
      for (let c = 0; c < C; c++) sum += Math.exp(data[off + c] - max);
      frameConf[f] = sum > 0 ? 1 / sum : 0;
    }
    const raw = [];
    let prev = -1, runStart = 0;
    const pushRun = (id, startFrame, endFrame) => {
      const token = id2token[id];
      if (token === undefined) return;
      if (SPECIAL_TOKENS.has(token.toLowerCase())) return;
      if (endFrame <= startFrame) return;
      let conf = 0;
      for (let f = startFrame; f < endFrame; f++) conf += frameConf[f];
      conf /= Math.max(1, endFrame - startFrame);
      raw.push({
        text: token,
        startFrame,
        endFrame,
        peakStart: startFrame * FRAME_SECONDS,
        peakEnd: Math.min(n / SAMPLE_RATE, endFrame * FRAME_SECONDS),
        confidence: conf,
      });
    };
    for (let f = 0; f < T; f++) {
      const id = ids[f];
      if (id !== prev) {
        if (prev !== -1 && prev !== blankId) pushRun(prev, runStart, f);
        if (id !== blankId) runStart = f;
        prev = id;
      }
    }
    if (prev !== -1 && prev !== blankId) pushRun(prev, runStart, T);
    const duration = n / SAMPLE_RATE;
    const refined = refineTokenBoundaries(inputValues, raw, duration);
    const tokens = raw.map((t, i) => ({
      index: i,
      text: t.text,
      start: refined.starts[i],
      end: refined.ends[i],
      peakStart: t.peakStart,
      peakEnd: t.peakEnd,
      confidence: t.confidence,
    }));
    return { tokens, numFrames: T, inferMs, duration };
  });
}

async function extractHybridPitch(pcm) {
  if (!wasmReady || !rmvpeSession || !swiftSession) throw new Error("音高模型尚未加载完成");
  const t0 = performance.now();
  const duration = pcm.length / SAMPLE_RATE;

  // RMVPE (quantized W4/W8)
  progress("pitch", "RMVPE");
  const rStart = performance.now();
  const nFrames = rmvpe_mel_frames(pcm.length);
  const mel = rmvpe_mel_pcm(pcm);
  const padded = rmvpe_pad_mel(mel, nFrames);
  const paddedFrames = Math.floor(padded.length / 128);
  const rInputName = rmvpeSession.inputNames[0];
  const rOutputName = rmvpeSession.outputNames[0];
  const rInput = new ort.Tensor("float32", padded, [1, 128, paddedFrames]);
  const rOut = await rmvpeSession.run({ [rInputName]: rInput });
  const rTensor = rOut[rOutputName];
  const activation = rTensor.data.slice(0, nFrames * 360);
  const dec = rmvpe_decode_wasm(activation, nFrames);
  const rTime = dec.slice(0, nFrames);
  const rFreq = dec.slice(nFrames, 2 * nFrames);
  const rConf = dec.slice(2 * nFrames, 3 * nFrames);
  const rEnd = performance.now();

  // SwiftF0 (small neural model)
  progress("pitch", "SwiftF0");
  const sStart = performance.now();
  const prepared = swift_prepare_audio_wasm(pcm, SAMPLE_RATE);
  const sInputName = swiftSession.inputNames[0];
  const sInput = new ort.Tensor("float32", prepared, [1, prepared.length]);
  const sOut = await swiftSession.run({ [sInputName]: sInput });
  const outNames = swiftSession.outputNames;
  const pitchName = outNames.find((n) => n.includes("pitch")) ?? outNames[0];
  const confName = outNames.find((n) => n.includes("conf")) ?? outNames[1];
  const pitchRaw = sOut[pitchName].data;
  const confRaw = sOut[confName].data;
  const sFreq = new Float64Array(pitchRaw.length);
  const sConf = new Float64Array(confRaw.length);
  for (let i = 0; i < pitchRaw.length; i++) sFreq[i] = pitchRaw[i];
  for (let i = 0; i < confRaw.length; i++) sConf[i] = confRaw[i];
  const sTime = swift_timestamps_wasm(pitchRaw.length);
  const sEnd = performance.now();

  progress("pitch", "融合音高曲线");
  const merged = hybrid_merge_wasm(rTime, rFreq, rConf, sTime, sFreq, sConf, pcm, SAMPLE_RATE);
  const n = rTime.length;
  const time = merged.slice(0, n);
  const frequency = merged.slice(n, 2 * n);
  const confidence = merged.slice(2 * n, 3 * n);
  const replaceMask = merged.slice(3 * n, 4 * n);
  const pitchMs = performance.now() - t0;
  log(`音高提取：${n} 帧（RMVPE ${((rEnd - rStart) / 1000).toFixed(2)} s / SwiftF0 ${((sEnd - sStart) / 1000).toFixed(2)} s）`);
  return { time, frequency, confidence, replaceMask, duration, pitchMs };
}

async function runGameInference(wave, sr, params = {}, progressFn = null) {
  if (!gameEncoder || !gameSegmenter || !gameEstimator || !gameConfig) {
    throw new Error("GAME 模型尚未加载完成");
  }
  if (!gameLanguageId) throw new Error("GAME 中文语言模式尚未初始化");
  const dt = Number(gameConfig.timestep) || 0.01;
  const n = wave.length;
  if (!n) return { notes: [], regions: 0 };
  const duration = n / sr;
  const steps = Math.max(1, Math.round(Number(params.steps) || 8));
  const boundaryThreshold = Number.isFinite(params.boundaryThreshold) ? params.boundaryThreshold : 0.2;
  const estimatorThreshold = Number.isFinite(params.estimatorThreshold) ? params.estimatorThreshold : 0.2;
  const radius = Number.isFinite(params.radius) ? Math.max(1, Math.round(params.radius)) : 2;
  const language = new ort.Tensor("int64", new BigInt64Array([BigInt(gameLanguageId)]), [1]);
  const boundaryThresholdTensor = new ort.Tensor("float32", new Float32Array([boundaryThreshold]), []);
  const estimatorThresholdTensor = new ort.Tensor("float32", new Float32Array([estimatorThreshold]), []);
  const boundaryRadius = new ort.Tensor("int64", new BigInt64Array([BigInt(radius)]), []);
  const encoderOut = await gameEncoder.run({
    waveform: new ort.Tensor("float32", wave, [1, n]),
    duration: new ort.Tensor("float32", new Float32Array([duration]), [1]),
  });
  const xSeg = encoderOut.x_seg;
  const xEst = encoderOut.x_est;
  const maskT = encoderOut.maskT;
  const T = xSeg.dims[1];
  const maskRaw = maskT.data;
  const maskU8 = new Uint8Array(T);
  for (let i = 0; i < T; i++) maskU8[i] = maskRaw[i] ? 1 : 0;
  const known = new Uint8Array(T);
  if (Array.isArray(params.knownBoundaryTimes)) {
    for (const bt of params.knownBoundaryTimes) {
      const f = Math.round(Number(bt) / dt);
      if (f > 0 && f < T && maskU8[f]) known[f] = 1;
    }
  }
  let prev = known.slice();
  const maskTTensor = new ort.Tensor("bool", maskU8, [1, T]);
  let boundaries = new Uint8Array(T);
  for (let step = 0; step < steps; step++) {
    if (progressFn) progressFn(step + 1, steps);
    const t = step / steps;
    const out = await gameSegmenter.run({
      x_seg: xSeg,
      language,
      known_boundaries: new ort.Tensor("bool", known, [1, T]),
      prev_boundaries: new ort.Tensor("bool", prev, [1, T]),
      t: new ort.Tensor("float32", new Float32Array([t]), [1]),
      maskT: maskTTensor,
      threshold: boundaryThresholdTensor,
      radius: boundaryRadius,
    });
    const bRaw = out.boundaries.data;
    const next = new Uint8Array(T);
    for (let i = 0; i < T; i++) next[i] = bRaw[i] ? 1 : 0;
    boundaries = next;
    prev = next;
  }
  const regions = new Int32Array(T);
  let cur = 1;
  for (let i = 0; i < T; i++) {
    if (boundaries[i]) cur++;
    regions[i] = maskU8[i] ? cur : 0;
  }
  const maxN = cur;
  const durs = new Float32Array(maxN);
  for (let i = 0; i < T; i++) {
    const r = regions[i];
    if (r > 0) durs[r - 1] += dt;
  }
  const nMask = new Uint8Array(maxN);
  nMask.fill(1);
  const estimatorOut = await gameEstimator.run({
    x_est: xEst,
    boundaries: new ort.Tensor("bool", boundaries, [1, T]),
    maskT: maskTTensor,
    maskN: new ort.Tensor("bool", nMask, [1, maxN]),
    threshold: estimatorThresholdTensor,
  });
  const presence = estimatorOut.presence.data;
  const scores = estimatorOut.scores.data;
  const notes = [];
  let cum = 0;
  for (let i = 0; i < maxN; i++) {
    const onset = Math.min(duration, cum);
    cum += durs[i];
    const offset = Math.min(duration, cum);
    if (presence[i] && offset > onset) {
      notes.push({ onset, offset, pitch: Number(scores[i]) });
    }
  }
  return { notes, regions: maxN };
}

async function extractGameNotes(pcm44, duration) {
  if (!gameEncoder || !gameSegmenter || !gameEstimator || !gameConfig) {
    throw new Error("GAME 模型尚未加载完成");
  }
  const sr = Number(gameConfig.samplerate) || 44100;
  if (!pcm44.length) throw new Error("缺少 44.1 kHz 音频数据，无法运行 GAME");
  const t0 = performance.now();
  const chunks = sliceGameAudio(pcm44, sr);
  const steps = 8;
  const totalSteps = Math.max(1, chunks.length * steps);
  let progressStep = 0;
  let totalRegions = 0;
  const rawNotes = [];
  for (let ci = 0; ci < chunks.length; ci++) {
    const chunk = chunks[ci];
    const n = chunk.samples.length;
    if (!n) continue;
    const wave = new Float32Array(n);
    for (let i = 0; i < n; i++) wave[i] = Number.isFinite(chunk.samples[i]) ? chunk.samples[i] : 0;
    progress("game", `分段 ${ci + 1}/${chunks.length}`, progressStep, totalSteps);
    const local = await runGameInference(
      wave,
      sr,
      { boundaryThreshold: 0.2, estimatorThreshold: 0.2, radius: 2, steps: 8 },
      (step, total) => {
        progress("game", `分段 ${ci + 1}/${chunks.length} · D3PM ${step}/${total}`, progressStep, totalSteps);
        progressStep++;
      },
    );
    totalRegions += local.regions;
    for (const note of local.notes) {
      rawNotes.push({
        onset: chunk.offset + note.onset,
        offset: chunk.offset + note.offset,
        pitch: note.pitch,
      });
    }
  }
  const notes = filterGameNotes(rawNotes, duration);
  const gameMs = performance.now() - t0;
  log(`GAME 音符：${notes.length} 个（${chunks.length} 段，${totalRegions} 区域，${(gameMs / 1000).toFixed(2)} s）`);
  return { notes, regions: totalRegions, gameMs, sr, chunks: chunks.length };
}

self.onmessage = async (ev) => {
  const msg = ev.data || {};
  const { id, type } = msg;
  if (HF_MIRROR_MODES.has(msg.hfMirrorMode)) setHfMirrorMode(msg.hfMirrorMode);
  try {
    if (type === "set-hf-mirror-mode") {
      return;
    }
    if (type === "load-pinyin-pro") {
      try {
        const bytes = await loadCachedAsset({
          id: "vendor/pinyin-pro/index.js",
          label: "pinyin-pro",
          size: PINYIN_PRO_SIZE,
          sha: PINYIN_PRO_SHA256,
          stage: "pinyin-pro",
          localPath: "../vendor/pinyin-pro/index.js",
          getCandidates: PINYIN_PRO_CDN_CANDIDATES,
        });
        post("pinyin-pro", { id, bytes });
      } catch (e) {
        post("pinyin-pro", { id, error: errMsg(e) });
      }
      return;
    }
    if (type === "pitch-shift") {
      try {
        const pcm = msg.pcm instanceof Float32Array ? msg.pcm : new Float32Array(msg.pcm || []);
        const transpose = Number(msg.transpose) || 0;
        const sampleRate = Number(msg.sampleRate) || 44100;
        const wav = shiftToWav(pcm, sampleRate, transpose);
        post("pitch-shift", { id, transpose, wav }, [wav]);
      } catch (e) {
        post("pitch-shift", { id, error: errMsg(e) });
      }
      return;
    }
    if (type === "cancel") {
      if (activeAnalysis && (id === undefined || Number(id) === Number(activeAnalysis.id))) {
        activeAnalysis.cancelled = true;
      }
      return;
    }
    if (type === "init") {
      await init();
      return;
    }
    if (type === "analyze") {
      const analysis = { id, cancelled: false };
      activeAnalysis = analysis;
      try {
        if (!pinyinSession) await init();
        const pcm = msg.pcm instanceof Float32Array ? msg.pcm : new Float32Array(msg.pcm);
        const pcm44 = msg.pcm44 instanceof Float32Array ? msg.pcm44 : new Float32Array(msg.pcm44 || []);
        const duration = assertPcm(pcm);
        const t0 = performance.now();
        await yieldToEventLoop();
        if (analysis.cancelled) {
          post("cancelled", { id });
          return;
        }
        progress("analyze", "PinyinASR INT8", 0, 0);
        const pinyin = await decodePinyin(pcm);
        const pinyinMs = performance.now() - t0;
        log(`拼音识别：${pinyin.tokens.length} 个音节（${(pinyinMs / 1000).toFixed(2)} s）`);
        await yieldToEventLoop();
        if (analysis.cancelled) {
          post("cancelled", { id });
          return;
        }
        const pitch = await extractHybridPitch(pcm);
        await yieldToEventLoop();
        if (analysis.cancelled) {
          post("cancelled", { id });
          return;
        }
        const game = await extractGameNotes(pcm44, duration);
        await yieldToEventLoop();
        if (analysis.cancelled) {
          post("cancelled", { id });
          return;
        }
        const retuneStart = performance.now();
        const retune = await retuneSkippedGameNotes({
          notes: game.notes,
          tokens: pinyin.tokens,
          pcm44,
          sr: game.sr,
          duration,
          infer: runGameInference,
          progress: (message) => progress("game", message, 0, 0),
          log,
          isCancelled: () => analysis.cancelled,
        });
        const gameMs = game.gameMs + (performance.now() - retuneStart);
        const retunedNotes = [];
        const seenRetuned = new Set();
        for (const item of retune.retuned) {
          for (const note of item.added || []) {
            const key = `${note.onset.toFixed(4)}:${note.offset.toFixed(4)}:${note.pitch.toFixed(3)}`;
            if (seenRetuned.has(key)) continue;
            seenRetuned.add(key);
            retunedNotes.push({ onset: note.onset, offset: note.offset, pitch: note.pitch });
          }
        }
        if (retune.retuned.length) {
          log(`GAME 局部自动调参完成：恢复 ${retune.retuned.length} 个音节（${retune.retuned.map((r) => r.pinyin).join("、")}），共 ${retune.notes.length} 个音符`);
        }
        const boundaryAlignment = refineSyllableBoundaries(pcm, pinyin.tokens, duration, retune.notes);
        if (boundaryAlignment.adjustments.length) {
          log(`拼音边界融合：${boundaryAlignment.adjustments.length} 处结合 MFCC/RMS 转折与 GAME 音符核校正`);
        }
        const totalMs = performance.now() - t0;
        post("result", {
          id,
          cancelled: Boolean(retune.cancelled),
          tokens: boundaryAlignment.tokens,
          gameNotes: retune.notes,
          retunedNotes,
          pitch: {
            time: pitch.time,
            frequency: pitch.frequency,
            confidence: pitch.confidence,
            replaceMask: pitch.replaceMask,
          },
          duration,
          timings: {
            pinyinMs,
            pitchMs: pitch.pitchMs,
            gameMs,
            totalMs,
            pinyinFrames: pinyin.numFrames,
            pitchFrames: pitch.time.length,
            gameNotes: retune.notes.length,
            gameRetunes: retune.retuned.length,
          },
        });
      } finally {
        if (activeAnalysis === analysis) activeAnalysis = null;
      }
    }
  } catch (e) {
    const message = errMsg(e);
    if (type === "init") post("loadError", { message });
    else post("error", { id, message });
  }
};

post("workerStarted");
