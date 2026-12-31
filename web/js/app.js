// Vocal Project Web: recording/upload -> PinyinASR + hybrid pitch + GAME notes
// -> vocal project (OpenUtau .ustx / X Studio 3 .svip3 / SynthV 2 .svp / VOCALOID .vsqx/.vpr / UtaFormatix .ufdata).
import { extractHanzi, alignTranscript, chooseReading, applyContextualReadingOverrides } from "./align.js";
import { synthesizeEdgeTts } from "./tts.js";
import { buildVocalProject, midiToName, hzToMidi, samplePitchSplice, VOICED_CONFIDENCE_THRESHOLD } from "./project.js";
import { irToOpenUtauUstx, irToSynthVSvp, irToUfData, irToXStudioSvip3, irToVocaloidVsqx, irToVocaloidVpr } from "./exporters.js";
import { ASSET_MODE } from "./asset_config.js";

const SAMPLE_RATE = 16000;
const MAX_DURATION_SECONDS = 60;
const DEMOS = {
  jingyesi: {
    file: "./demo/jingyesi_female.mp3",
    name: "静夜思_女声",
    label: "静夜思·女声",
    text: "床前明月光，疑是地上霜。举头望明月，低头思故乡。",
  },
  chunxiao: {
    file: "./demo/chunxiao_female.mp3",
    name: "春晓_女声",
    label: "春晓·女声",
    text: "春眠不觉晓，处处闻啼鸟。夜来风雨声，花落知多少。",
  },
  xiangsi: {
    file: "./demo/xiangsi_male.mp3",
    name: "相思_男声",
    label: "相思·男声",
    text: "红豆生南国，春来发几枝。愿君多采撷，此物最相思。",
  },
  dengguanquelou: {
    file: "./demo/dengguanquelou_male.mp3",
    name: "登鹳雀楼_男声",
    label: "登鹳雀楼·男声",
    text: "白日依山尽，黄河入海流。欲穷千里目，更上一层楼。",
  },
  abstract1: {
    file: "./demo/abstract_1.mp3",
    name: "我tm莱纳",
    label: "我tm莱纳",
    text: "团长，我他妈来啦！你人呢？",
  },
  abstract2: {
    file: "./demo/abstract_2.mp3",
    name: "好果汁",
    label: "好果汁",
    text: "指定没有你好果汁吃嗷，你记住了嗷",
  },
  abstract3: {
    file: "./demo/abstract_3.mp3",
    name: "你就是歌姬吧",
    label: "你就是歌姬吧",
    text: "啊团长你就是歌姬吧！",
  },
  abstract4: {
    file: "./demo/abstract_4.mp3",
    name: "哦齁齁齁",
    label: "哦齁齁齁",
    text: "哦哦哦吼吼",
  },
  abstract5: {
    file: "./demo/abstract_5.mp3",
    name: "飞起来",
    label: "飞起来",
    text: "装比我让你飞起来，相信不？",
  },
  mingtian: {
    file: "./demo/vocal_mingtian.mp3",
    name: "明天会更好",
    label: "明天会更好",
    text: "轻轻敲醒沉睡的心灵，慢慢张开你的眼睛，看那忙碌的世界是否依然孤独地转个不停。",
  },
  molihua: {
    file: "./demo/vocal_molihua.mp3",
    name: "茉莉花",
    label: "茉莉花",
    text: "好一朵美丽的茉莉花，好一朵美丽的茉莉花，芬芳美丽满枝桠，又香又白人人夸。",
  },
  songbie: {
    file: "./demo/vocal_songbie.mp3",
    name: "送别",
    label: "送别",
    text: "长亭外，古道边，芳草碧连天。晚风拂柳笛声残，夕阳山外山。",
  },
};


const INFO_NODE_ORDER = ["input", "asr", "pitch", "game", "build", "export"];
const INFO_NODES = {
  input: {
    num: "01",
    title: "输入与解码",
    subtitle: "本地音频入口",
    description: "三种输入源最终都变成浏览器中的单声道 PCM，音频本身不会上传。",
    bullets: [
      "录音（MediaRecorder）、上传音频（wav / mp3 / m4a / flac / ogg / webm）或在线 TTS 合成。",
      "TTS 只在点击试听或合成时把文本发送给 Microsoft Edge TTS；其余数据不离开浏览器。",
      "使用 Web Audio API 解码，并重采样为 16 kHz（识别与音高）与 44.1 kHz（GAME），最长 60 秒。",
      "可选参考文本仅用于纠正拼音读音，最终歌词不会写入汉字。",
    ],
    files: "app.js · tts.js · worker.js",
  },
  asr: {
    num: "02",
    title: "拼音识别与参考文本",
    subtitle: "PinyinASR INT8 · CTC / RMS / MFCC",
    description: "在浏览器内把音频识别成无调拼音音节，并融合声学转折与音符核估计时间范围。",
    bullets: [
      "PinyinASR INT8 ONNX 通过 ONNX Runtime Web 推理，输出无调拼音与约 20 ms 的 CTC 发射峰；发射峰只是定位锚点，不直接当作音节起止。",
      "refine.js 先用 10 ms RMS 能量包络划界；GAME 音符分组完成后，仅对浅能量回退中点融合 MFCC 转折与音符核起点。明显 RMS 谷和静音间隔保持不动。",
      "align.js + pinyin-pro / pinyin_dict.js 用参考文本修正读音；上下文特例会区分结构助词“孤独地转”的 de 与处所词“地上”的 di。读音修正不冒充时间强制对齐。",
      "97.9 MB 量化权重首次运行时按右上角 HF 镜像三态开关（自动 / 开启 / 关闭）从 Hugging Face 或 hf-mirror.com 下载，SHA-256 校验后缓存在浏览器。",
    ],
    files: "worker.js · refine.js · align.js · pinyin_dict.js",
  },
  pitch: {
    num: "03",
    title: "RMVPE + SwiftF0 混合音高",
    subtitle: "Rust/WASM 核心",
    description: "两路 F0 估计在 WASM 中融合并清理，得到连续的绝对音高曲线。",
    bullets: [
      "RMVPE 量化 W4/W8（9 MB）与 SwiftF0（390 KB）分别推理。",
      "hybrid_merge_wasm 按置信度与 RMS 有声区域融合两条 F0 曲线。",
      "createPitchSampler 用 Hampel 中值滤波去除八度/次谐波尖刺，保留滑音、阶跃与颤音。",
      "目标绝对音高在 480 PPQN 的 5 tick 网格上采样，供 Canvas 与导出使用。",
    ],
    files: "worker.js · wasm/ · models/ · project.js",
  },
  game: {
    num: "04",
    title: "GAME 音符提取",
    subtitle: "GAME INT8 DQ · 中文模式",
    description: "用 GAME v1.0.3 small ONNX 经 INT8 per-channel DQ 量化后的模型，在 44.1 kHz 音频上提取音符起止、音高与存在概率。",
    bullets: [
      "game.js（GAME Slicer 移植）先按静音切段，再逐段送入 encoder。",
      "encoder / segmenter / estimator 使用 INT8 DQ 量化权重（保留 I/O projections 为 FP32，共 14.85 MB），首次运行时下载并缓存。",
      "segmenter 进行 8 步 D3PM 采样（显式中文模式 language_id=4），estimator 输出音符与连续音高。",
      "保留 GAME 音符时序与浮点音高，转换为 BPM 对应的 480 tick/拍时间轴。",
      "若某拼音音节没有对应音符，会在自适应局部窗口调整 known_boundaries / 阈值重新推理并合并。",
    ],
    files: "worker.js · game.js · models/game/config.json",
  },
  build: {
    num: "05",
    title: "拼音对齐与工程构建",
    subtitle: "DP 对齐 · 连音 · IR",
    description: "把拼音音节对齐到 GAME 音符，构建统一 IR，并在本地实时重算参数。",
    bullets: [
      "单调动态规划按起点、音符中心与区间误差分组：一个音节可占多个连续音符，后续标为同音节连音（+ / -）。",
      "音符起点是软锚点，不会强行取代辅音/音节边界；低证据时保留 RMS 初始边界。",
      "project.js 组装 480 PPQN 音符、绝对音高曲线、工程名、BPM 与 ±12 半音升降调。",
      "修改参考文本、BPM、网格、工程名或升降调时直接本地重算 IR，无需重新处理音频。",
      "导出时长、音高曲线与 Canvas 预览共享同一份工程数据。",
    ],
    files: "project.js · app.js",
  },
  export: {
    num: "06",
    title: "多格式工程导出",
    subtitle: "浏览器本地下载",
    description: "将统一 IR 编码为 OpenUtau、X Studio 3、Synthesizer V 2、VOCALOID 与 UtaFormatix Data。",
    bullets: [
      "OpenUtau .ustx：YAML + 拼音歌词 + pitd 音高曲线，补偿 OpenUtau 连音/snap_first 基础音高。",
      "X Studio 3 .svip3：protobuf，含拼音歌词与 edited_pitch_line，并自动保证音符 ≥60 ms。",
      "Synthesizer V 2 .svp：JSON，含拼音歌词、Mandarin 语言设置与连续 pitchControls 音高曲线。",
      "VOCALOID .vsqx：VSQX4 XML，含拼音歌词、PBS/PIT 音高控制曲线。",
      "VOCALOID 5/6 .vpr：写入每个音符的 directPitches 锁定音高曲线，保持原始音符 key。",
      "UtaFormatix Data .ufdata：JSON 中间格式；所有文件均由浏览器本地生成并下载。",
    ],
    files: "exporters.js · app.js",
  },
};

function selectInfoNode(id) {
  const node = INFO_NODES[id];
  if (!node || !els.infoNodeDetail) return;
  document.querySelectorAll(".diagram-node").forEach((el) => {
    const on = el.dataset.node === id;
    el.classList.toggle("active", on);
    el.setAttribute("aria-pressed", on ? "true" : "false");
  });
  const detail = els.infoNodeDetail;
  detail.replaceChildren();
  const head = document.createElement("div");
  head.className = "node-detail-head";
  const num = document.createElement("span");
  num.className = "node-detail-num";
  num.textContent = node.num;
  const title = document.createElement("span");
  title.className = "node-detail-title";
  title.textContent = node.title;
  const sub = document.createElement("span");
  sub.className = "node-detail-sub";
  sub.textContent = node.subtitle;
  head.append(num, title, sub);
  const desc = document.createElement("p");
  desc.textContent = node.description;
  const list = document.createElement("ul");
  for (const item of node.bullets) {
    const li = document.createElement("li");
    li.textContent = item;
    list.append(li);
  }
  const files = document.createElement("p");
  files.className = "node-detail-files";
  files.append("主要文件：");
  const code = document.createElement("code");
  code.textContent = node.files;
  files.append(code);
  detail.append(head, desc, list, files);
}

let infoModalLastFocus = null;
let clearCacheLastFocus = null;
let vocaloidExportLastFocus = null;
let activeInfoTab = "flow";
function setInfoTab(tabId, { focusTab = false } = {}) {
  if (!els.infoModal) return;
  const tabs = [...els.infoModal.querySelectorAll("[role=\"tab\"][data-info-tab]")];
  const panels = [...els.infoModal.querySelectorAll("[data-info-panel]")];
  if (!tabs.some((tab) => tab.dataset.infoTab === tabId)) return;
  activeInfoTab = tabId;
  for (const tab of tabs) {
    const active = tab.dataset.infoTab === tabId;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", active ? "true" : "false");
    tab.tabIndex = active ? 0 : -1;
    if (active && focusTab) tab.focus({ preventScroll: true });
  }
  for (const panel of panels) {
    const active = panel.dataset.infoPanel === tabId;
    panel.hidden = !active;
    panel.classList.toggle("active", active);
  }
  if (els.infoModalBody) els.infoModalBody.scrollTop = 0;
}
function focusInfoSection(sectionId) {
  const section = document.getElementById(sectionId);
  if (!section) return;
  section.scrollIntoView({ block: "start", behavior: "auto" });
  section.classList.remove("flash");
  void section.offsetWidth;
  section.classList.add("flash");
  window.setTimeout(() => section.classList.remove("flash"), 1600);
  section.focus({ preventScroll: true });
}
function openInfoModal({ tab = "flow", sectionId = null } = {}) {
  if (!els.infoModal) return;
  if (els.infoModal.hidden) {
    infoModalLastFocus = document.activeElement;
    els.infoModal.hidden = false;
    document.body.classList.add("modal-open");
    selectInfoNode("input");
    if (els.infoClose) els.infoClose.focus({ preventScroll: true });
  }
  setInfoTab(tab);
  if (sectionId) {
    requestAnimationFrame(() => focusInfoSection(sectionId));
  }
}
function closeInfoModal() {
  if (!els.infoModal || els.infoModal.hidden) return;
  els.infoModal.hidden = true;
  document.body.classList.remove("modal-open");
  if (infoModalLastFocus && typeof infoModalLastFocus.focus === "function") {
    infoModalLastFocus.focus();
  }
}

const $ = (id) => document.getElementById(id);
const MODEL_CACHE_NAMES = ["vocal-model-assets-v1", "vocal-pinyin-model-v1"];
const MODEL_IDB_NAMES = ["vocal-model-assets-idb-v1", "vocal-pinyin-model-idb-v1"];
const MODEL_IDB_STORE = "models";
const els = {
  statusBadge: $("status-badge"),
  statusDot: $("status-dot"),
  statusTitle: $("status-title"),
  statusProgressWrap: $("status-progress-wrap"),
  statusProgressBar: $("status-progress-bar"),
  floatingProgress: $("floating-progress"),
  floatingProgressText: $("floating-progress-text"),
  floatingProgressPercent: $("floating-progress-percent"),
  floatingProgressBar: $("floating-progress-bar"),
  statusDetail: $("status-detail"),
  statusError: $("status-error"),
  stats: $("stats"),
  statTokens: $("stat-tokens"),
  statNotes: $("stat-notes"),
  statDuration: $("stat-duration"),
  statPitch: $("stat-pitch"),
  statTime: $("stat-time"),
  statGrid: $("stat-grid"),
  recordBtn: $("record-btn"),
  recordLabel: $("record-label"),
  clearBtn: $("clear-btn"),
  cancelAnalysis: $("cancel-analysis"),
  transposeDown: $("transpose-down"),
  transposeUp: $("transpose-up"),
  transposeStatus: $("transpose-status"),
  ttsEngine: $("tts-engine"),
  ttsText: $("tts-text"),
  ttsBtn: $("tts-btn"),
  ttsPreviewBtn: $("tts-preview-btn"),
  ttsRate: $("tts-rate"),
  ttsPitch: $("tts-pitch"),
  ttsVolume: $("tts-volume"),
  ttsRateValue: $("tts-rate-value"),
  ttsPitchValue: $("tts-pitch-value"),
  ttsVolumeValue: $("tts-volume-value"),
  ttsAudio: $("tts-audio"),
  ttsStatus: $("tts-status"),
  demoButtons: Array.from(document.querySelectorAll("[data-demo]")),
  sourceTabs: Array.from(document.querySelectorAll(".source-tab")),
  sourcePanels: {
    record: $("panel-record"),
    upload: $("panel-upload"),
    tts: $("panel-tts"),
  },
  dropZone: $("drop-zone"),
  fileInput: $("file-input"),
  pickFileBtn: $("pick-file-btn"),
  fileName: $("file-name"),
  gtInput: $("gt-text-input"),
  bpmInput: $("bpm-input"),
  gridSelect: $("grid-select"),
  projectName: $("project-name"),
  previewEmpty: $("preview-empty"),
  previewBody: $("preview-body"),
  audioMeta: $("audio-meta"),
  audio: $("audio-player"),
  subtitleOverlay: $("subtitle-overlay"),
  pitchCanvas: $("pitch-canvas"),
  canvasWrap: document.querySelector(".canvas-wrap"),
  canvasStage: $("canvas-stage"),
  canvasPlayhead: $("canvas-playhead"),
  canvasEmpty: $("canvas-empty"),
  canvasZoomXOut: $("canvas-zoom-x-out"),
  canvasZoomXIn: $("canvas-zoom-x-in"),
  canvasZoomYOut: $("canvas-zoom-y-out"),
  canvasZoomYIn: $("canvas-zoom-y-in"),
  canvasResetView: $("canvas-reset-view"),
  canvasFullscreen: $("canvas-fullscreen"),
  formatBadge: $("format-badge"),
  resultEmpty: $("result-empty"),
  resultBody: $("result-body"),
  textMatchSummary: $("text-match-summary"),
  downloadUstx: $("download-ustx"),
  downloadSvip3: $("download-svip3"),
  downloadSvp: $("download-svp"),
  downloadVsqx: $("download-vsqx"),
  downloadUfdata: $("download-ufdata"),
  resultSummary: $("result-summary"),
  resultPitchSummary: $("result-pitch-summary"),
  notesTbody: $("notes-tbody"),
  notesTableWrap: $("notes-table-wrap"),
  logEmpty: $("log-empty"),
  logList: $("log-list"),
  helpBtn: $("help-btn"),
  infoModal: $("info-modal"),
  infoClose: $("info-close"),
  infoNodeDetail: $("info-node-detail"),
  infoModalBody: $("info-modal-body"),
  hfMirrorModeEl: $("hf-mirror-mode"),
  clearModelCache: $("clear-model-cache"),
  clearCacheModal: $("clear-cache-modal"),
  vocaloidExportModal: $("vocaloid-export-modal"),
  vocaloidExportCancel: $("vocaloid-export-cancel"),
  downloadVocaloid: $("download-vocaloid"),
  downloadVpr: $("download-vpr"),
  clearCacheSize: $("clear-cache-size"),
  clearCacheCancel: $("clear-cache-cancel"),
  clearCacheConfirm: $("clear-cache-confirm"),
  modelCacheSize: $("model-cache-size"),
  appVersion: $("app-version"),
  appBuildInfo: $("app-build-info"),
  installApp: $("install-app"),
  installHelp: $("install-help"),
  pwaStatus: $("pwa-status"),
};

const state = {
  ready: false,
  busy: false,
  analyzing: false,
  cancelRequested: false,
  recording: false,
  recordStart: 0,
  recordSeconds: 0,
  recordTimer: null,
  mediaRecorder: null,
  mediaStream: null,
  chunks: [],
  lastRecordSec: 0,
  audioUrl: null,
  audioPlaybackTranspose: 0,
  audioEpoch: 0,
  pitchShiftCache: new Map(),
  pitchShiftInFlight: new Map(),
  pitchShiftToken: 0,
  playbackResumePending: false,
  audioName: "",
  audioSize: 0,
  projectNameTouched: false,
  pcm: null,
  pcm44: null,
  gameNotes: null,
  retunedNotes: [],
  duration: 0,
  decodeMs: 0,
  transpose: 0,
  textMatch: null,
  gtAuto: false,
  ttsPreview: null,
  ttsPreviewBusy: false,
  tokens: [],
  pitch: null,
  timings: null,
  project: null,
  reqCounter: 0,
  currentReq: 0,
  rebuildSeq: 0,
  settingsTimer: null,
  playbackRaf: 0,
  canvasLayout: null,
  canvasView: { x0: 0, x1: 1, y0: 0, y1: 1 },
  canvasDrag: null,
  canvasPointers: new Map(),
  canvasPinch: null,
  lastCanvasPointerType: "mouse",
  canvasFullscreen: false,
  canvasWrapHome: null,
  floatingProgressVisible: false,
  floatingProgressCompleted: false,
  floatingProgressHideTimer: 0,
  floatingProgressRemoveTimer: 0,
  floatingProgressSyncRaf: 0,
  logs: 0,
  modelCacheBytes: 0,
  clearingModelCache: false,
  cacheSizeSeq: 0,
};

let pinyinDictPromise = null;
function loadPinyinDict() {
  if (!pinyinDictPromise) pinyinDictPromise = import("./pinyin_dict.js").then((m) => m.PINYIN_DICT);
  return pinyinDictPromise;
}
const pitchShiftWaiters = new Map();
let pitchShiftRequestSeq = 0;
function requestPitchShift(transpose, pcm) {
  return new Promise((resolve, reject) => {
    if (!pcm || !pcm.length) {
      reject(new Error("缺少音频数据，无法生成升降调试听"));
      return;
    }
    const id = ++pitchShiftRequestSeq;
    pitchShiftWaiters.set(id, { resolve, reject });
    try {
      const copy = pcm.slice();
      worker.postMessage(
        { type: "pitch-shift", id, transpose, sampleRate: 44100, pcm: copy },
        [copy.buffer],
      );
    } catch (e) {
      pitchShiftWaiters.delete(id);
      reject(e);
    }
  });
}

let pinyinProPromise = null;
let pinyinProLoaded = null;
const pinyinProWaiters = new Map();
let pinyinProRequestSeq = 0;
function loadPinyinPro() {
  if (pinyinProLoaded || globalThis.pinyinPro) return Promise.resolve(pinyinProLoaded || globalThis.pinyinPro);
  if (!pinyinProPromise) {
    pinyinProPromise = new Promise((resolve, reject) => {
      const id = ++pinyinProRequestSeq;
      pinyinProWaiters.set(id, { resolve, reject });
      worker.postMessage({ type: "load-pinyin-pro", id });
    }).then((bytes) => new Promise((resolve, reject) => {
      const blob = new Blob([bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)], { type: "text/javascript" });
      const url = URL.createObjectURL(blob);
      const script = document.createElement("script");
      script.src = url;
      script.async = true;
      script.onload = () => {
        URL.revokeObjectURL(url);
        script.remove();
        if (globalThis.pinyinPro) resolve(globalThis.pinyinPro);
        else reject(new Error("pinyin-pro 未导出"));
      };
      script.onerror = () => {
        URL.revokeObjectURL(url);
        script.remove();
        reject(new Error("pinyin-pro 脚本执行失败"));
      };
      document.head.appendChild(script);
    })).then((api) => {
      pinyinProLoaded = api;
      return api;
    }).catch((e) => {
      pinyinProPromise = null;
      throw e;
    });
  }
  return pinyinProPromise;
}
function contextualReadings(text, pinyinPro) {
  const textChars = [...String(text || "")];
  let result = null;
  try {
    result = pinyinPro.pinyin(text, { toneType: "none", type: "array", v: true });
  } catch {
    result = null;
  }
  const aligned = Array.isArray(result) && result.length === textChars.length;
  const chars = [];
  const readings = [];
  for (let i = 0; i < textChars.length; i++) {
    const ch = textChars[i];
    if (!/\p{Script=Han}/u.test(ch)) continue;
    let reading = aligned ? String(result[i] || "").toLowerCase().replace(/ü/g, "v") : "";
    if (!reading) {
      try {
        reading = String(pinyinPro.pinyin(ch, { toneType: "none", type: "array", v: true })[0] || "").toLowerCase().replace(/ü/g, "v");
      } catch {
        reading = "";
      }
    }
    chars.push(ch);
    readings.push(reading);
  }
  return { chars, readings: applyContextualReadingOverrides(text, readings) };
}
function clearAutoText() {
  if (state.gtAuto) {
    els.gtInput.value = "";
    state.gtAuto = false;
  }
}


function nowStamp() {
  const d = new Date();
  return d.toLocaleTimeString("zh-CN", { hour12: false });
}
function log(message) {
  const line = `[${nowStamp()}] ${message}`;
  els.logEmpty.hidden = true;
  els.logList.hidden = false;
  const p = document.createElement("p");
  p.textContent = line;
  els.logList.appendChild(p);
  state.logs++;
  while (els.logList.childElementCount > 200) els.logList.removeChild(els.logList.firstElementChild);
  els.logList.scrollTop = els.logList.scrollHeight;
}

/* ---------- model cache management ---------- */
function formatCacheSize(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return "0 MB";
  if (n < 1e6) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1e6).toFixed(1)} MB`;
}
async function cacheStorageBytes() {
  if (typeof caches === "undefined") return 0;
  let total = 0;
  for (const name of MODEL_CACHE_NAMES) {
    try {
      if (!(await caches.has(name))) continue;
      const cache = await caches.open(name);
      const requests = await cache.keys();
      for (const request of requests) {
        const response = await cache.match(request);
        if (!response) continue;
        const headerSize = Number(response.headers.get("X-Model-Size"));
        if (Number.isFinite(headerSize) && headerSize > 0) {
          total += headerSize;
          continue;
        }
        try {
          total += (await response.clone().blob()).size;
        } catch { /* ignore unreadable entry */ }
      }
    } catch { /* ignore storage read errors */ }
  }
  return total;
}
async function indexedDbNames() {
  if (typeof indexedDB === "undefined") return [];
  if (typeof indexedDB.databases !== "function") return [];
  try {
    return (await indexedDB.databases()).map((db) => db.name).filter(Boolean);
  } catch {
    return [];
  }
}
async function indexedDbCacheBytes(name, existingNames) {
  if (!existingNames.includes(name)) return 0;
  return new Promise((resolve) => {
    let req;
    try { req = indexedDB.open(name); } catch { resolve(0); return; }
    req.onupgradeneeded = () => {
      try { req.transaction.abort(); } catch { /* ignore */ }
    };
    req.onerror = () => resolve(0);
    req.onblocked = () => resolve(0);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MODEL_IDB_STORE)) {
        db.close();
        resolve(0);
        return;
      }
      let total = 0;
      try {
        const tx = db.transaction(MODEL_IDB_STORE, "readonly");
        const cursorReq = tx.objectStore(MODEL_IDB_STORE).openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) return;
          const value = cursor.value;
          const size = Number(value?.size);
          if (Number.isFinite(size) && size > 0) total += size;
          else if (value?.bytes?.byteLength) total += value.bytes.byteLength;
          cursor.continue();
        };
        tx.oncomplete = () => { db.close(); resolve(total); };
        tx.onerror = () => { db.close(); resolve(total); };
        tx.onabort = () => { db.close(); resolve(total); };
      } catch {
        db.close();
        resolve(0);
      }
    };
  });
}
async function estimateModelCacheBytes() {
  let total = await cacheStorageBytes();
  const dbNames = await indexedDbNames();
  for (const name of MODEL_IDB_NAMES) {
    total += await indexedDbCacheBytes(name, dbNames);
  }
  return total;
}
async function refreshModelCacheSize() {
  if (!els.modelCacheSize) return;
  const seq = ++state.cacheSizeSeq;
  if (!state.clearingModelCache) els.modelCacheSize.textContent = "缓存大小：计算中…";
  const total = await estimateModelCacheBytes();
  if (seq !== state.cacheSizeSeq) return;
  state.modelCacheBytes = total;
  els.modelCacheSize.textContent = `缓存大小：${formatCacheSize(total)}`;
}
async function deleteModelCaches() {
  if (typeof caches !== "undefined") {
    for (const name of MODEL_CACHE_NAMES) {
      try {
        if (await caches.has(name)) await caches.delete(name);
      } catch { /* ignore per-cache errors */ }
    }
  }
  if (typeof indexedDB !== "undefined") {
    for (const name of MODEL_IDB_NAMES) {
      await new Promise((resolve) => {
        let req;
        try { req = indexedDB.deleteDatabase(name); } catch { resolve(); return; }
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      });
    }
  }
}
async function openClearCacheConfirm() {
  if (!els.clearCacheModal || !els.clearCacheModal.hidden) return;
  clearCacheLastFocus = document.activeElement;
  if (els.clearCacheSize) els.clearCacheSize.textContent = formatCacheSize(state.modelCacheBytes);
  els.clearCacheModal.hidden = false;
  document.body.classList.add("modal-open");
  if (els.clearCacheCancel) els.clearCacheCancel.focus({ preventScroll: true });
}
function closeClearCacheConfirm({ restoreFocus = true } = {}) {
  if (!els.clearCacheModal || els.clearCacheModal.hidden) return;
  els.clearCacheModal.hidden = true;
  document.body.classList.remove("modal-open");
  if (restoreFocus) {
    const target = clearCacheLastFocus && typeof clearCacheLastFocus.focus === "function"
      ? clearCacheLastFocus
      : els.clearModelCache;
    if (target) target.focus({ preventScroll: true });
  }
}
function openVocaloidExportModal() {
  if (!els.vocaloidExportModal || !els.vocaloidExportModal.hidden) return;
  if (!state.project || !state.project.notes || !state.project.notes.length) return;
  vocaloidExportLastFocus = document.activeElement;
  els.vocaloidExportModal.hidden = false;
  document.body.classList.add("modal-open");
  const target = els.downloadVpr && !els.downloadVpr.disabled
    ? els.downloadVpr
    : (els.downloadVsqx && !els.downloadVsqx.disabled ? els.downloadVsqx : els.vocaloidExportCancel);
  if (target) target.focus({ preventScroll: true });
}
function closeVocaloidExportModal({ restoreFocus = true } = {}) {
  if (!els.vocaloidExportModal || els.vocaloidExportModal.hidden) return;
  els.vocaloidExportModal.hidden = true;
  document.body.classList.remove("modal-open");
  if (restoreFocus) {
    const target = vocaloidExportLastFocus && typeof vocaloidExportLastFocus.focus === "function"
      ? vocaloidExportLastFocus
      : els.downloadVocaloid;
    if (target) target.focus({ preventScroll: true });
  }
}
async function clearModelCache() {
  if (!els.clearModelCache || state.clearingModelCache) return;
  state.clearingModelCache = true;
  const bytesBefore = state.modelCacheBytes;
  updateControls();
  try {
    await deleteModelCaches();
    await refreshModelCacheSize();
    log(bytesBefore > 0
      ? `已清除模型缓存（释放 ${formatCacheSize(bytesBefore)}）`
      : "已清除模型缓存");
    if (state.ready && !state.busy) {
      setStatus("ready", "就绪", "已清除模型缓存；刷新页面后需重新下载模型。");
    }
  } catch (e) {
    log(`清除模型缓存失败：${e instanceof Error ? e.message : String(e)}`);
  } finally {
    state.clearingModelCache = false;
    updateControls();
  }
}
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
function formatClock(sec) {
  const total = Math.max(0, Math.round(Number(sec) * 100) / 100);
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  return `${String(m).padStart(2, "0")}:${s.toFixed(2).padStart(5, "0")}`;
}
function formatKB(bytes) {
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
function downloadBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function safeBaseName() {
  const raw = (els.projectName.value || "vocal").trim();
  const safe = raw.replace(/[^\w\u4e00-\u9fff.-]+/g, "_").replace(/^_+|_+$/g, "");
  return safe || "vocal";
}

/* ---------- project name auto fill ---------- */
function projectTimestamp(ms = Date.now()) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function sanitizeProjectName(raw) {
  return String(raw || "")
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "")
    .slice(0, 60);
}

function projectNameFromFile(fileName) {
  const base = String(fileName || "").replace(/^.*[\\/]/, "");
  const stem = base.replace(/\.[^.]+$/, "").trim();
  const uuidLike = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(stem);
  const generic = /^(audio|sound|voice|recording|record|new[ _-]?recording|untitled|file|\d+)$/i.test(stem);
  const clean = sanitizeProjectName(stem);
  if (!clean || uuidLike || generic) return `音频_${projectTimestamp()}`;
  return clean;
}

function projectNameFromTts(text) {
  const raw = String(text || "").trim();
  const clause = raw.split(/[，。！？、,.!?;；:：\r\n]+/).map((s) => s.trim()).find(Boolean) || raw;
  const clean = sanitizeProjectName(clause);
  return clean ? clean.slice(0, 24) : `TTS_${projectTimestamp()}`;
}

function setProjectNameAuto(name) {
  const clean = sanitizeProjectName(name);
  els.projectName.value = clean || "vocal";
  state.projectNameTouched = false;
}

/* ---------- status UI ---------- */
function setStatus(kind, title, detail = "", extra = {}) {
  const wasFloating = state.floatingProgressVisible && !state.floatingProgressCompleted;
  const map = {
    loading: ["加载中", "busy"],
    ready: ["就绪", "ready"],
    recording: ["录音中", "recording"],
    busy: ["处理中", "busy"],
    done: ["完成", "ready"],
    error: ["错误", "error"],
  };
  const [badgeText, dotCls] = map[kind] || map.busy;
  els.statusBadge.textContent = badgeText;
  els.statusBadge.className = "status-badge " + (
    kind === "error" ? "error"
      : kind === "ready" || kind === "done" ? "ready"
        : "busy"
  );
  els.statusDot.className = "dot " + dotCls;
  els.statusTitle.textContent = title;
  els.statusDetail.className = "muted small";
  if (detail) {
    els.statusDetail.hidden = false;
    els.statusDetail.textContent = detail;
  } else {
    els.statusDetail.hidden = true;
    els.statusDetail.textContent = "";
  }
  if (extra.error) {
    els.statusError.hidden = false;
    els.statusError.textContent = extra.error;
  } else {
    els.statusError.hidden = true;
    els.statusError.textContent = "";
  }
  if (extra.progress !== undefined) {
    els.statusProgressWrap.hidden = false;
    els.statusProgressBar.style.width = `${clamp(extra.progress, 0, 100)}%`;
    els.statusProgressBar.style.opacity = "1";
  } else if (extra.indeterminate) {
    els.statusProgressWrap.hidden = false;
    els.statusProgressBar.style.width = "100%";
    els.statusProgressBar.style.opacity = "0.45";
  } else {
    els.statusProgressWrap.hidden = true;
    els.statusProgressBar.style.opacity = "1";
  }
  updateFloatingProgress();
  if (wasFloating && kind !== "busy" && kind !== "loading") {
    const doneTitle = kind === "error"
      ? (title || "处理失败")
      : (title && title !== "就绪" ? title : "处理完成");
    completeFloatingProgress(doneTitle, kind === "error");
  }
}

/* ---------- floating progress when status card is off-screen ---------- */
function isStatusProgressActive() {
  const wrap = els.statusProgressWrap;
  if (!wrap || wrap.hidden) return false;
  const style = getComputedStyle(wrap);
  if (style.display === "none" || style.visibility === "hidden") return false;
  const rect = wrap.getBoundingClientRect();
  return rect.width > 1 && rect.height > 1;
}

function isStatusProgressInViewport() {
  const rect = els.statusProgressWrap.getBoundingClientRect();
  const vh = window.innerHeight || document.documentElement.clientHeight || 0;
  const vw = window.innerWidth || document.documentElement.clientWidth || 0;
  return rect.bottom > 4 && rect.top < vh - 4 && rect.right > 0 && rect.left < vw;
}

function syncFloatingProgressContent() {
  if (!state.floatingProgressVisible || state.floatingProgressCompleted) return;
  const title = (els.statusTitle?.textContent || "正在处理…").trim() || "正在处理…";
  els.floatingProgressText.textContent = title;
  const src = els.statusProgressBar;
  const width = (src && src.style.width) || "0%";
  const opacityRaw = (src && src.style.opacity) || "1";
  const opacity = parseFloat(opacityRaw);
  const indeterminate = Number.isFinite(opacity) && opacity < 0.9;
  els.floatingProgressBar.style.width = width;
  els.floatingProgressBar.style.opacity = indeterminate ? String(Math.max(0.55, opacity)) : "1";
  els.floatingProgressBar.style.animationPlayState = "running";
  if (indeterminate) {
    els.floatingProgressPercent.textContent = "";
  } else {
    const pct = Math.max(0, Math.min(100, Math.round(parseFloat(width) || 0)));
    els.floatingProgressPercent.textContent = `${pct}%`;
  }
}

function showFloatingProgress() {
  const el = els.floatingProgress;
  if (!el) return;
  clearTimeout(state.floatingProgressHideTimer);
  clearTimeout(state.floatingProgressRemoveTimer);
  state.floatingProgressHideTimer = 0;
  state.floatingProgressRemoveTimer = 0;
  state.floatingProgressCompleted = false;
  el.hidden = false;
  el.classList.remove("leaving", "completed", "error");
  void el.offsetWidth;
  el.classList.add("visible");
  state.floatingProgressVisible = true;
  syncFloatingProgressContent();
}

function hideFloatingProgress() {
  const el = els.floatingProgress;
  if (!el || !state.floatingProgressVisible || state.floatingProgressCompleted) return;
  clearTimeout(state.floatingProgressHideTimer);
  clearTimeout(state.floatingProgressRemoveTimer);
  state.floatingProgressRemoveTimer = 0;
  el.classList.remove("visible");
  el.classList.add("leaving");
  state.floatingProgressHideTimer = setTimeout(() => {
    state.floatingProgressHideTimer = 0;
    el.hidden = true;
    el.classList.remove("leaving", "visible");
    state.floatingProgressVisible = false;
  }, 420);
}

function updateFloatingProgress() {
  const el = els.floatingProgress;
  if (!el || state.floatingProgressCompleted) return;
  const active = isStatusProgressActive();
  const inView = active ? isStatusProgressInViewport() : false;
  if (active && !inView) showFloatingProgress();
  else hideFloatingProgress();
}

function scheduleFloatingProgressSync() {
  if (state.floatingProgressSyncRaf) return;
  state.floatingProgressSyncRaf = requestAnimationFrame(() => {
    state.floatingProgressSyncRaf = 0;
    updateFloatingProgress();
  });
}

function completeFloatingProgress(title, isError = false) {
  const el = els.floatingProgress;
  if (!el || !state.floatingProgressVisible) return;
  clearTimeout(state.floatingProgressHideTimer);
  clearTimeout(state.floatingProgressRemoveTimer);
  state.floatingProgressHideTimer = 0;
  state.floatingProgressRemoveTimer = 0;
  state.floatingProgressCompleted = true;
  el.hidden = false;
  el.classList.remove("leaving", "completed", "error", "visible");
  void el.offsetWidth;
  el.classList.add("visible", "completed");
  if (isError) el.classList.add("error");
  els.floatingProgressText.textContent = `${isError ? "✕" : "✓"} ${title || (isError ? "处理失败" : "处理完成")}`;
  els.floatingProgressPercent.textContent = "";
  els.floatingProgressBar.style.width = "100%";
  els.floatingProgressBar.style.opacity = "1";
  els.floatingProgressBar.style.animationPlayState = "paused";
  state.floatingProgressHideTimer = setTimeout(() => {
    state.floatingProgressHideTimer = 0;
    el.classList.remove("visible");
    el.classList.add("leaving");
    state.floatingProgressRemoveTimer = setTimeout(() => {
      state.floatingProgressRemoveTimer = 0;
      el.hidden = true;
      el.classList.remove("visible", "leaving", "completed", "error");
      state.floatingProgressVisible = false;
      state.floatingProgressCompleted = false;
      els.floatingProgressBar.style.width = "0%";
      els.floatingProgressBar.style.opacity = "1";
      els.floatingProgressPercent.textContent = "";
    }, 450);
  }, 1400);
}

/* ---------- HF mirror mode (auto / on / off) ---------- */
const HF_MIRROR_MODE_STORAGE_KEY = "vocal-hf-mirror-mode-v1";
const HF_MIRROR_MODE_VALUES = new Set(["auto", "on", "off"]);
let hfMirrorMode = "auto";
function hfMirrorModeLabel(mode = hfMirrorMode) {
  if (mode === "on") return "开启（优先 hf-mirror.com）";
  if (mode === "off") return "关闭（优先 Hugging Face）";
  return "自动（按 IP，查询失败用镜像）";
}
function readHfMirrorMode() {
  try {
    const stored = localStorage.getItem(HF_MIRROR_MODE_STORAGE_KEY);
    if (HF_MIRROR_MODE_VALUES.has(stored)) return stored;
  } catch { /* storage unavailable: default Auto */ }
  return "auto";
}
function syncHfMirrorUi() {
  if (els.hfMirrorModeEl) els.hfMirrorModeEl.dataset.mode = hfMirrorMode;
  document.querySelectorAll('input[name="hf-mirror-mode"]').forEach((input) => {
    input.checked = input.value === hfMirrorMode;
  });
}
function setHfMirrorMode(mode, { persist = true, announce = false } = {}) {
  if (!HF_MIRROR_MODE_VALUES.has(mode)) return;
  hfMirrorMode = mode;
  if (persist) {
    try { localStorage.setItem(HF_MIRROR_MODE_STORAGE_KEY, hfMirrorMode); } catch { /* in-memory only */ }
  }
  syncHfMirrorUi();
  if (announce) log(`HF 镜像模式：${hfMirrorModeLabel(mode)}（仅影响未缓存的 HF 模型）`);
}
hfMirrorMode = readHfMirrorMode();
syncHfMirrorUi();
if (ASSET_MODE === "local") {
  const mirrorControl = document.querySelector(".corner-hf-mirror");
  if (mirrorControl) mirrorControl.hidden = true;
}

/* ---------- worker ---------- */
function showBrowserUnsupported(message) {
  if (typeof window.__vocalBootFail === "function") {
    window.__vocalBootFail(message);
  } else {
    window.__vocalBootFailed = true;
    setStatus("error", "浏览器版本过低", "", { error: message });
  }
}
function createDummyWorker() {
  return { postMessage() {}, addEventListener() {}, terminate() {} };
}
let worker;
if (window.__vocalBootFailed) {
  worker = createDummyWorker();
} else {
  try {
    worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  } catch (e) {
    showBrowserUnsupported("当前浏览器不支持 Module Worker，无法启动分析 Worker。请升级浏览器或换用最新版 Chrome / Edge / Firefox / Safari。");
    worker = createDummyWorker();
  }
}

worker.addEventListener("message", (ev) => {
  if (window.__vocalBootFailed) return;
  const msg = ev.data || {};
  if (msg.type === "workerStarted") {
    log("Worker 已启动");
  } else if (msg.type === "log") {
    log(msg.message || "");
  } else if (msg.type === "progress") {
    const { stage, loaded, total, message } = msg;
    const hasTotal = Number.isFinite(total) && total > 0;
    const pct = hasTotal ? clamp((loaded / total) * 100, 0, 100) : 0;
    const progressExtra = hasTotal ? { progress: pct } : { indeterminate: true };
    if (!state.ready) {
      setStatus("loading", "正在加载模型…", message || "准备模型组件…", progressExtra);
    } else if (state.busy && !state.cancelRequested) {
      if (stage === "pinyin-model") {
        setStatus("busy", "正在加载模型…", message, progressExtra);
      } else if (stage === "model") {
        setStatus("busy", "正在分析…", message, progressExtra);
      } else if (stage === "pitch") {
        setStatus("busy", "正在提取音高…", message, { indeterminate: true });
      } else if (stage === "game") {
        setStatus("busy", "正在提取音符…", message, progressExtra);
      } else if (stage === "analyze") {
        setStatus("busy", "正在识别拼音…", message, { indeterminate: true });
      }
    }
  } else if (msg.type === "ready") {
    state.ready = true;
    log(`模型全部就绪（耗时 ${((msg.loadMs || 0) / 1000).toFixed(2)} s）`);
    setStatus("ready", "就绪", "录音、上传音频或选择示例后将自动分析。");
    updateControls();
    void refreshModelCacheSize();
  } else if (msg.type === "loadError") {
    state.ready = false;
    const message = msg.message || "模型加载失败";
    setStatus("error", "模型加载失败", "", { error: message });
    log(`模型加载失败：${message}`);
    updateControls();
  } else if (msg.type === "pinyin-pro") {
    const waiter = pinyinProWaiters.get(msg.id);
    if (waiter) {
      pinyinProWaiters.delete(msg.id);
      if (msg.error) waiter.reject(new Error(msg.error));
      else waiter.resolve(msg.bytes instanceof Uint8Array ? msg.bytes : new Uint8Array(msg.bytes || []));
    }
  } else if (msg.type === "pitch-shift") {
    const waiter = pitchShiftWaiters.get(msg.id);
    if (waiter) {
      pitchShiftWaiters.delete(msg.id);
      if (msg.error) waiter.reject(new Error(msg.error));
      else waiter.resolve(msg.wav instanceof ArrayBuffer ? new Uint8Array(msg.wav) : new Uint8Array(msg.wav || []));
    }
  } else if (msg.type === "result") {
    if (msg.id !== undefined && msg.id !== state.currentReq) return;
    finishAnalysis(msg);
  } else if (msg.type === "cancelled") {
    if (msg.id !== undefined && msg.id !== state.currentReq) return;
    state.busy = false;
    state.analyzing = false;
    state.cancelRequested = false;
    setStatus("ready", "分析已取消", "已返回空闲状态，模型保持加载。");
    log("分析已取消，已返回空闲状态");
    els.resultEmpty.hidden = false;
    els.resultEmpty.textContent = "分析已取消，请重新选择音频或测试示例。";
    els.resultBody.hidden = true;
    updateControls();
  } else if (msg.type === "error") {
    if (msg.id !== undefined && msg.id !== state.currentReq) return;
    state.busy = false;
    state.analyzing = false;
    state.cancelRequested = false;
    setStatus("error", "分析失败", "", { error: msg.message || "未知错误" });
    log(`分析失败：${msg.message || "未知错误"}`);
    updateControls();
  }
});
worker.addEventListener("error", (ev) => {
  if (window.__vocalBootFailed) return;
  const message = ev.message || "Worker 发生错误";
  for (const [, waiter] of pinyinProWaiters) waiter.reject(new Error(message));
  pinyinProWaiters.clear();
  for (const [, waiter] of pitchShiftWaiters) waiter.reject(new Error(message));
  pitchShiftWaiters.clear();
  log(`Worker 错误：${message}`);
  if (!state.ready) {
    setStatus("error", "模型加载失败", "", { error: message });
  } else {
    state.busy = false;
    state.analyzing = false;
    state.cancelRequested = false;
    setStatus("error", "分析失败", "", { error: message });
  }
  updateControls();
});
if (!window.__vocalBootFailed) worker.postMessage({ type: "init", hfMirrorMode });

/* ---------- controls ---------- */
function updateRecordButton() {
  const icon = els.recordBtn.querySelector(".btn-icon");
  if (state.recording) {
    els.recordBtn.classList.add("recording");
    if (icon) icon.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" stroke="none"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
    els.recordLabel.textContent = `停止录音 (${Math.floor(state.recordSeconds)}s)`;
  } else {
    els.recordBtn.classList.remove("recording");
    if (icon) icon.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>';
    els.recordLabel.textContent = "开始录音";
  }
}
function setSourceTab(name) {
  if (!els.sourcePanels || !els.sourcePanels[name]) return;
  for (const tab of els.sourceTabs) {
    const active = tab.dataset.source === name;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", active ? "true" : "false");
  }
  for (const [key, panel] of Object.entries(els.sourcePanels)) {
    if (panel) panel.hidden = key !== name;
  }
  if (name === "upload") updateControls();
}

function formatTranspose(n) {
  if (!n) return "原调";
  return n > 0 ? `升 ${n} 半音` : `降 ${-n} 半音`;
}
function updateTransposeUI() {
  els.transposeStatus.textContent = formatTranspose(state.transpose);
  els.transposeStatus.classList.toggle("shifted", state.transpose !== 0);
  els.transposeDown.disabled = state.busy || state.recording || state.transpose <= -12;
  els.transposeUp.disabled = state.busy || state.recording || state.transpose >= 12;
}
function changeTranspose(delta) {
  if (state.busy || state.recording) return;
  const next = clamp(state.transpose + delta, -12, 12);
  if (next === state.transpose) return;
  const wasPlaying = Boolean(state.audioUrl && (!els.audio.paused || state.playbackResumePending));
  state.transpose = next;
  state.pitchShiftToken++;
  updateTransposeUI();
  if (state.tokens.length && state.pitch) {
    scheduleRebuild("transpose", 0);
  }
  log(`升降调：${formatTranspose(state.transpose)}`);
  if (wasPlaying) {
    if (state.audioPlaybackTranspose === state.transpose) {
      state.playbackResumePending = false;
      els.audio.play().catch(() => { updateSubtitle(); });
    } else {
      handlePlaybackTranspose();
    }
  }
}

function updateControls() {
  const canRecord = state.ready && !state.busy;
  els.recordBtn.disabled = state.recording ? false : !canRecord;
  els.clearBtn.disabled = state.busy || state.recording;
  const transposeLocked = state.busy || state.recording;
  els.transposeDown.disabled = transposeLocked || state.transpose <= -12;
  els.transposeUp.disabled = transposeLocked || state.transpose >= 12;
  els.ttsEngine.disabled = transposeLocked;
  els.ttsText.disabled = transposeLocked;
  els.ttsRate.disabled = transposeLocked;
  els.ttsPitch.disabled = transposeLocked;
  els.ttsVolume.disabled = transposeLocked;
  const ttsTextReady = Boolean(els.ttsText.value.trim());
  els.ttsPreviewBtn.disabled = transposeLocked || state.ttsPreviewBusy || !ttsTextReady;
  els.ttsBtn.disabled = !state.ready || transposeLocked || state.ttsPreviewBusy || !ttsTextReady;
  for (const tab of els.sourceTabs) tab.disabled = transposeLocked;
  els.dropZone.classList.toggle("disabled", state.busy || state.recording || !state.ready);
  els.fileInput.disabled = state.busy || state.recording || !state.ready;
  for (const btn of els.demoButtons) {
    btn.disabled = state.busy || state.recording || !state.ready;
  }
  if (els.cancelAnalysis) {
    els.cancelAnalysis.hidden = !state.analyzing;
    els.cancelAnalysis.disabled = !state.analyzing || state.cancelRequested;
    els.cancelAnalysis.textContent = state.cancelRequested ? "正在取消…" : "取消分析";
  }
  const hasProject = !!(state.project && state.project.notes && state.project.notes.length > 0);
  els.downloadUstx.disabled = !hasProject;
  els.downloadSvip3.disabled = !hasProject;
  els.downloadSvp.disabled = !hasProject;
  els.downloadVocaloid.disabled = !hasProject;
  els.downloadVpr.disabled = !hasProject;
  els.downloadVsqx.disabled = !hasProject;
  els.downloadUfdata.disabled = !hasProject;
  if (els.clearModelCache) {
    els.clearModelCache.disabled = !state.ready || state.busy || state.recording || state.clearingModelCache;
    els.clearModelCache.textContent = state.clearingModelCache ? "正在清除…" : "清除模型缓存";
  }
  updateRecordButton();
}
function clearRecordTimer() {
  if (state.recordTimer) {
    clearInterval(state.recordTimer);
    state.recordTimer = null;
  }
}

/* ---------- recording ---------- */
async function startRecording() {
  if (!state.ready || state.busy || state.recording) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]
      .find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported?.(m));
    const rec = preferred ? new MediaRecorder(stream, { mimeType: preferred, audioBitsPerSecond: 128000 }) : new MediaRecorder(stream);
    state.mediaStream = stream;
    state.mediaRecorder = rec;
    state.chunks = [];
    state.lastRecordSec = 0;
    rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) state.chunks.push(e.data); };
    rec.onerror = (e) => log(`录音错误：${e?.error?.message || e?.error?.name || "未知错误"}`);
    rec.onstop = async () => {
      clearRecordTimer();
      if (state.mediaStream) for (const track of state.mediaStream.getTracks()) track.stop();
      state.mediaStream = null;
      state.mediaRecorder = null;
      const mime = rec.mimeType || preferred || "audio/webm";
      const blob = new Blob(state.chunks, { type: mime });
      state.chunks = [];
      const elapsed = state.lastRecordSec || 0;
      log(`录音完成：${elapsed.toFixed(1)} s（${formatKB(blob.size)}）`);
      if (blob.size === 0) {
        state.busy = false;
        setStatus("error", "录音失败", "", { error: "没有录到音频数据，请检查麦克风权限。" });
        updateControls();
        return;
      }
      try {
        await processAudio(blob, `recording_${Date.now()}.webm`, true, `录音_${projectTimestamp()}`);
      } catch (e) {
        state.busy = false;
        setStatus("error", "音频处理失败", "", { error: e instanceof Error ? e.message : String(e) });
        updateControls();
      }
    };
    setSourceTab("record");
    clearAutoText();
    rec.start(250);
    state.recording = true;
    state.recordStart = performance.now();
    state.recordSeconds = 0;
    log("开始录音");
    setStatus("recording", "正在录音…", "再次点击停止录音，将自动分析。");
    updateControls();
    state.recordTimer = setInterval(() => {
      if (!state.recording) return;
      state.recordSeconds = (performance.now() - state.recordStart) / 1000;
      updateRecordButton();
      if (state.recordSeconds >= MAX_DURATION_SECONDS) {
        log(`达到 ${MAX_DURATION_SECONDS} 秒上限，自动停止`);
        stopRecording(true);
      }
    }, 200);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    log(`无法访问麦克风：${message}`);
    setStatus("error", "无法访问麦克风", "", { error: message });
  }
}
function stopRecording(autoStop = false) {
  if (!state.recording) return;
  const rec = state.mediaRecorder;
  const elapsed = (performance.now() - state.recordStart) / 1000;
  state.lastRecordSec = elapsed;
  state.recordSeconds = Math.floor(elapsed);
  state.recording = false;
  state.busy = true;
  clearRecordTimer();
  updateControls();
  setStatus("busy", "正在处理录音…", autoStop ? `已达到 ${MAX_DURATION_SECONDS} 秒上限` : "准备解码…", { indeterminate: true });
  if (rec && rec.state !== "inactive") {
    try { rec.stop(); } catch {
      state.busy = false;
      updateControls();
    }
  } else {
    state.busy = false;
    updateControls();
  }
}

/* ---------- audio decode / input ---------- */
async function decodeAudioToMono(arrayBuffer) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ac = new AudioCtx();
  let decoded;
  try {
    decoded = await ac.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    try { await ac.close(); } catch { /* ignore */ }
  }
  if (!decoded || decoded.length === 0) throw new Error("音频为空或无法解码");
  const duration = decoded.duration;
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("音频时长无效");
  const renderMono = async (sampleRate) => {
    const targetLen = Math.max(1, Math.round(duration * sampleRate));
    const off = new OfflineAudioContext(1, targetLen, sampleRate);
    const source = off.createBufferSource();
    source.buffer = decoded;
    source.connect(off.destination);
    source.start(0);
    const rendered = await off.startRendering();
    const out = new Float32Array(rendered.length);
    out.set(rendered.getChannelData(0));
    return { pcm: out, duration: rendered.duration };
  };
  const [at16k, at44k] = await Promise.all([renderMono(SAMPLE_RATE), renderMono(44100)]);
  return { pcm: at16k.pcm, pcm44: at44k.pcm, duration: at16k.duration };
}

function resetProjectUI() {
  resetCanvasViewState();
  resetCanvasPointers();
  if (state.canvasFullscreen) setCanvasFullscreen(false, false);
  setCanvasToolsEnabled(false);
  state.cancelRequested = false;
  state.tokens = [];
  state.pitch = null;
  state.gameNotes = null;
  state.retunedNotes = [];
  state.timings = null;
  state.project = null;
  state.textMatch = null;
  state.rebuildSeq++;
  els.formatBadge.hidden = true;
  els.resultEmpty.hidden = false;
  els.resultEmpty.textContent = "正在分析…";
  els.resultBody.hidden = true;
  els.notesTbody.textContent = "";
  els.textMatchSummary.hidden = true;
  els.textMatchSummary.textContent = "";
  els.canvasEmpty.hidden = true;
  els.canvasPlayhead.hidden = true;
  els.subtitleOverlay.textContent = "等待播放…";
  els.subtitleOverlay.classList.add("empty");
  els.stats.hidden = true;
  updateControls();
}

async function processAudio(blob, name, busyAlready = false, autoProjectName = null) {
  if (!busyAlready) {
    if (state.busy || state.recording) return;
    state.busy = true;
    updateControls();
  }
  state.audioName = name || "audio.webm";
  state.audioSize = blob.size;
  els.fileName.hidden = false;
  els.fileName.textContent = `${state.audioName} · ${formatKB(blob.size)}`;
  resetProjectUI();
  setProjectNameAuto(autoProjectName != null ? autoProjectName : projectNameFromFile(name));
  setStatus("busy", "正在解码音频…", `文件：${state.audioName}（${formatKB(blob.size)}）`, { indeterminate: true });
  try {
    const ab = await blob.arrayBuffer();
    const t0 = performance.now();
    const { pcm, pcm44, duration } = await decodeAudioToMono(ab);
    state.decodeMs = performance.now() - t0;
    if (duration > MAX_DURATION_SECONDS + 0.05) {
      throw new Error(`音频时长 ${duration.toFixed(1)} 秒，超过 ${MAX_DURATION_SECONDS} 秒上限，请分段或剪辑后重试`);
    }
    state.pcm = pcm;
    state.pcm44 = pcm44;
    state.duration = duration;
    const oldAudioUrl = state.audioUrl;
    state.audioUrl = URL.createObjectURL(blob);
    state.audioEpoch++;
    state.pitchShiftToken++;
    els.audio.src = state.audioUrl;
    els.audio.load();
    if (oldAudioUrl) URL.revokeObjectURL(oldAudioUrl);
    revokePitchShiftCache();
    els.previewEmpty.hidden = true;
    els.previewBody.hidden = false;
    els.audioMeta.textContent = `${state.audioName} · ${formatClock(duration)} · ${formatKB(blob.size)} · 16 kHz mono`;
    els.subtitleOverlay.textContent = "等待播放…";
    els.subtitleOverlay.classList.add("empty");
    log(`音频解码：${duration.toFixed(2)} s（${pcm.length} 采样点，${(state.decodeMs / 1000).toFixed(3)} s）`);
    await runAnalysis();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    log(`音频处理失败：${message}`);
    state.busy = false;
    state.analyzing = false;
    state.cancelRequested = false;
    setStatus("error", "音频处理失败", "", { error: message });
    els.resultEmpty.hidden = false;
    els.resultEmpty.textContent = "音频解码失败，请换一个音频文件或重新录音。";
    if (state.audioName.startsWith("tts_")) setTtsStatus("TTS 音频解码失败", true);
    updateControls();
  }
}

async function runAnalysis() {
  if (!state.pcm || !state.ready) return;
  if (state.analyzing) return;
  state.busy = true;
  state.analyzing = true;
  state.cancelRequested = false;
  const reqId = ++state.reqCounter;
  state.currentReq = reqId;
  updateControls();
  setStatus("busy", "正在分析…", "准备推理…", { indeterminate: true });
  log("开始分析");
  worker.postMessage({ type: "analyze", id: reqId, pcm: state.pcm, pcm44: state.pcm44, hfMirrorMode });
}

function requestCancelAnalysis() {
  if (!state.analyzing || state.cancelRequested) return;
  state.cancelRequested = true;
  updateControls();
  setStatus("busy", "正在取消分析…", "等待当前步骤结束。", { indeterminate: true });
  log("已请求取消分析");
  worker.postMessage({ type: "cancel", id: state.currentReq });
}

async function handleFile(file) {
  if (!state.ready || state.busy || state.recording) return;
  setSourceTab("upload");
  clearAutoText();
  log(`文件：${file.name}（${formatKB(file.size)}）`);
  els.fileName.hidden = false;
  els.fileName.textContent = `${file.name} · ${formatKB(file.size)}`;
  state.busy = true;
  updateControls();
  try {
    await processAudio(file, file.name, true, projectNameFromFile(file.name));
  } catch (e) {
    state.busy = false;
    updateControls();
    setStatus("error", "音频处理失败", "", { error: e instanceof Error ? e.message : String(e) });
  }
}

async function loadDemo(key) {
  const demo = DEMOS[key];
  if (!demo || !state.ready || state.busy || state.recording) return;
  setSourceTab("upload");
  state.busy = true;
  updateControls();
  log(`载入 demo：${demo.label}`);
  try {
    const url = new URL(demo.file, document.baseURI);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    els.gtInput.value = demo.text || "";
    state.gtAuto = Boolean(demo.text);
    const extMatch = /\.([a-z0-9]+)(?:[?#].*)?$/i.exec(demo.file);
    const ext = extMatch ? extMatch[1].toLowerCase() : "mp3";
    await processAudio(blob, `${demo.name}.${ext}`, true, demo.name);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    state.busy = false;
    state.analyzing = false;
    log(`示例加载失败：${message}`);
    setStatus("error", "示例加载失败", "", { error: message });
    els.resultEmpty.hidden = false;
    els.resultEmpty.textContent = "示例加载失败，请刷新页面重试。";
    updateControls();
  }
}

function setTtsStatus(message, isError = false) {
  els.ttsStatus.textContent = message;
  els.ttsStatus.classList.toggle("tts-error", Boolean(isError));
}

function signedPercent(v) {
  const n = Math.round(Number(v) || 0);
  return n === 0 ? "+0%" : (n > 0 ? `+${n}%` : `${n}%`);
}
function signedHz(v) {
  const n = Math.round(Number(v) || 0);
  return n === 0 ? "+0Hz" : (n > 0 ? `+${n}Hz` : `${n}Hz`);
}
function readTtsOptions() {
  const rate = signedPercent(els.ttsRate.value);
  const pitch = signedHz(els.ttsPitch.value);
  const volume = signedPercent(els.ttsVolume.value);
  return { rate, pitch, volume };
}
function updateTtsParamLabels() {
  const opt = readTtsOptions();
  els.ttsRateValue.textContent = opt.rate;
  els.ttsPitchValue.textContent = opt.pitch;
  els.ttsVolumeValue.textContent = opt.volume;
}
function ttsCacheKey() {
  const opt = readTtsOptions();
  return JSON.stringify({
    voice: els.ttsEngine.value || "zh-CN-XiaoxiaoNeural",
    text: (els.ttsText.value || "").trim(),
    ...opt,
  });
}
function clearTtsPreview() {
  if (state.ttsPreview?.url) {
    try { URL.revokeObjectURL(state.ttsPreview.url); } catch { /* ignore */ }
  }
  state.ttsPreview = null;
  try { els.ttsAudio.pause(); } catch { /* ignore */ }
  els.ttsAudio.hidden = true;
  els.ttsAudio.removeAttribute("src");
  try { els.ttsAudio.load(); } catch { /* ignore */ }
}
function showTtsPreview(blob) {
  const url = URL.createObjectURL(blob);
  state.ttsPreview = { key: ttsCacheKey(), blob, url };
  els.ttsAudio.src = url;
  els.ttsAudio.hidden = false;
  els.ttsAudio.load();
  updateControls();
  els.ttsAudio.play().catch(() => { /* user can press play manually */ });
}

async function runTtsPreview() {
  if (state.busy || state.recording || state.ttsPreviewBusy) return;
  const text = (els.ttsText.value || "").trim();
  if (!text) {
    setTtsStatus("请输入合成文字", true);
    els.ttsText.focus();
    return;
  }
  const voice = els.ttsEngine.value || "zh-CN-XiaoxiaoNeural";
  const options = readTtsOptions();
  state.ttsPreviewBusy = true;
  updateControls();
  setTtsStatus("正在合成试听…", false);
  log(`TTS 试听：${els.ttsEngine.selectedOptions[0]?.textContent || voice}（${text.length} 字）`);
  try {
    const blob = await synthesizeEdgeTts(text, voice, options);
    if (!blob.size) throw new Error("未返回音频");
    clearTtsPreview();
    showTtsPreview(blob);
    setTtsStatus(`试听已生成（${formatKB(blob.size)}）`, false);
    log(`TTS 试听完成：${formatKB(blob.size)}`);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    setTtsStatus(`试听失败：${message}`, true);
    log(`TTS 试听失败：${message}`);
  } finally {
    state.ttsPreviewBusy = false;
    updateControls();
  }
}

async function runTts() {
  if (!state.ready || state.busy || state.recording || state.ttsPreviewBusy) return;
  const text = (els.ttsText.value || "").trim();
  const voice = els.ttsEngine.value || "zh-CN-XiaoxiaoNeural";
  const options = readTtsOptions();
  if (!text) {
    setTtsStatus("请输入合成文字", true);
    els.ttsText.focus();
    return;
  }
  setSourceTab("tts");
  try { els.ttsAudio.pause(); } catch { /* ignore */ }
  state.busy = true;
  updateControls();
  const engineLabel = els.ttsEngine.selectedOptions[0]?.textContent || voice;
  setTtsStatus("正在合成语音…", false);
  setStatus("busy", "正在合成语音…", `${engineLabel} · ${text.length} 字`, { indeterminate: true });
  log(`TTS 合成：${engineLabel}（${text.length} 字）`);
  try {
    let blob;
    const key = ttsCacheKey();
    if (state.ttsPreview && state.ttsPreview.key === key) {
      blob = state.ttsPreview.blob;
      log("复用试听音频");
    } else {
      blob = await synthesizeEdgeTts(text, voice, options);
    }
    if (!blob.size) throw new Error("未返回音频");
    const name = `tts_${voice}.mp3`;
    els.gtInput.value = text;
    state.gtAuto = true;
    setTtsStatus(`已合成（${text.length} 字），正在分析…`, false);
    log(`TTS 合成完成：${formatKB(blob.size)}，已填入参考文本`);
    await processAudio(blob, name, true, projectNameFromTts(text));
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    log(`TTS 合成失败：${message}`);
    setTtsStatus(`合成失败：${message}`, true);
    state.busy = false;
    state.analyzing = false;
    setStatus("error", "TTS 合成失败", "", { error: message });
    els.resultEmpty.hidden = false;
    els.resultEmpty.textContent = "TTS 合成失败，请检查网络或更换音色后重试。";
    updateControls();
  }
}

/* ---------- project rebuild ---------- */
async function rebuildProject(reason = "settings") {
  if (!state.pitch || !state.tokens || !state.gameNotes) return;
  const seq = ++state.rebuildSeq;
  const rawText = (els.gtInput.value || "").trim();
  const chars = rawText ? extractHanzi(rawText) : [];
  let tokens = state.tokens;
  let textMatch = null;
  if (rawText && chars.length === 0) {
    textMatch = { empty: true };
  } else if (chars.length > 0 && state.tokens.length > 0) {
    try {
      const dict = await loadPinyinDict();
      if (seq !== state.rebuildSeq) return;
      let contextReadings = null;
      try {
        const pinyinPro = await loadPinyinPro();
        if (seq !== state.rebuildSeq) return;
        const ctx = contextualReadings(rawText, pinyinPro);
        if (ctx.chars.length === chars.length) {
          const norm = (r) => String(r || "").toLowerCase().replace(/[üv]/g, "u");
          contextReadings = ctx.readings.map((reading, idx) => {
            if (!reading) return null;
            const allowed = String(dict[chars[idx]] || "").split(",").filter(Boolean);
            if (!allowed.length) return reading;
            return allowed.some((r) => norm(r) === norm(reading)) ? reading : null;
          });
        }
      } catch (e) {
        contextReadings = null;
      }
      const alignment = alignTranscript(
        chars,
        state.tokens.map((t) => String(t.text || "").toLowerCase()),
        dict,
        contextReadings,
      );
      const corrections = [];
      tokens = state.tokens.map((t, idx) => {
        const m = alignment.byToken[idx];
        if (!m) return t;
        const from = String(t.text || "").toLowerCase();
        const to = chooseReading(m.readings, from);
        if (!to) return t;
        const changed = to !== from;
        if (changed) corrections.push({ char: m.char, from, to });
        return { ...t, text: to, gtChar: m.char, gtFrom: from, gtCorrected: changed };
      });
      textMatch = { alignment, corrections, chars };
    } catch (e) {
      log(`文本匹配失败：${e instanceof Error ? e.message : String(e)}`);
      if (seq !== state.rebuildSeq) return;
      tokens = state.tokens;
      textMatch = null;
    }
  }
  if (seq !== state.rebuildSeq) return;
  const bpm = clamp(Number(els.bpmInput.value) || 120, 40, 240);
  const gridTicks = Number(els.gridSelect.value) || 120;
  const projectName = (els.projectName.value || "vocal").trim() || "vocal";
  const built = buildVocalProject({
    tokens,
    pitch: state.pitch,
    gameNotes: state.gameNotes,
    retunedNotes: state.retunedNotes,
    bpm,
    gridTicks,
    projectName,
    trackName: projectName,
    transpose: state.transpose,
  });
  if (seq !== state.rebuildSeq) return;
  state.textMatch = textMatch;
  state.project = built;
  const nTokens = state.tokens.length;
  if (nTokens === 0) {
    els.resultEmpty.hidden = false;
    els.resultEmpty.textContent = "没有识别到拼音音节；请检查音频或重试。";
    els.resultBody.hidden = true;
    els.formatBadge.hidden = true;
    els.textMatchSummary.hidden = true;
    updateControls();
    return;
  }
  renderResult(built);
  renderTextMatchSummary(textMatch, built);
  drawPitchCanvas();
  updateSubtitle();
  updateControls();
  if (reason === "analysis") {
    const skipped = built.stats.skippedSyllables || 0;
    const skippedNames = Array.isArray(built.stats.skippedPinyin) ? built.stats.skippedPinyin.filter(Boolean) : [];
    log(`工程已生成：${built.stats.notes} 个音符（${built.stats.leadNotes} 主 + ${built.stats.notes - built.stats.leadNotes} 连音）· BPM ${bpm} · 网格 ${gridTicks}${skipped ? ` · 跳过 ${skipped} 个无音符音节${skippedNames.length ? `（${skippedNames.join("、")}）` : ""}` : ""}`);
    if (textMatch && !textMatch.empty) {
      const c = textMatch.corrections.length;
      log(c ? `文本匹配：已按文本修正 ${c} 个音节` : "文本匹配：识别读音均与参考文本相符");
    }
  }
}

function renderTextMatchSummary(match, built) {
  const el = els.textMatchSummary;
  const notesStats = built && built.stats ? built.stats : null;
  const skippedCount = notesStats ? Number(notesStats.skippedSyllables) || 0 : 0;
  const skippedNames = notesStats && Array.isArray(notesStats.skippedPinyin)
    ? notesStats.skippedPinyin.filter(Boolean)
    : [];
  const skippedText = skippedCount > 0
    ? `GAME 未提取到 ${skippedCount} 个音节对应音符（${skippedNames.length ? `${skippedNames.join("、")}，` : ""}已跳过）`
    : "";
  if (!match) {
    if (skippedCount > 0) {
      el.hidden = false;
      el.className = "text-match-summary warn";
      el.textContent = skippedText;
    } else {
      el.hidden = true;
      el.textContent = "";
    }
    return;
  }
  if (match.empty) {
    el.hidden = false;
    el.className = "text-match-summary warn";
    el.textContent = `参考文本中没有可匹配的汉字，未应用修正。${skippedCount > 0 ? `；${skippedText}` : ""}`;
    return;
  }
  const a = match.alignment;
  const parts = [`文本匹配：${a.matched}/${a.totalChars} 字`];
  if (match.corrections.length) {
    const examples = match.corrections
      .slice(0, 4)
      .map((c) => `${c.char} ${c.to}←${c.from}`)
      .join("、");
    parts.push(`已修正 ${match.corrections.length} 处（${examples}${match.corrections.length > 4 ? " 等" : ""}）`);
  } else {
    parts.push("识别读音均与参考文本相符");
  }
  if (a.unmatchedChars.length) parts.push(`${a.unmatchedChars.length} 字未匹配`);
  if (a.unmatchedTokens) parts.push(`${a.unmatchedTokens} 个识别音节未匹配（已保留）`);
  if (skippedCount > 0) parts.push(skippedText);
  el.hidden = false;
  el.className = `text-match-summary${a.unmatchedChars.length || a.unmatchedTokens || skippedCount > 0 ? " warn" : ""}`;
  el.textContent = parts.join("；");
}

function renderResult(built) {
  const notes = built.notes;
  const stats = built.stats;
  els.formatBadge.hidden = false;
  els.formatBadge.textContent = "已生成";
  els.resultEmpty.hidden = true;
  els.resultBody.hidden = false;
  const contCount = notes.length - stats.leadNotes;
  const skippedCount = Number(stats.skippedSyllables) || 0;
  const skippedNames = Array.isArray(stats.skippedPinyin) ? stats.skippedPinyin.filter(Boolean) : [];
  const skippedSuffix = skippedCount > 0
    ? ` · 跳过 ${skippedCount} 个无音符音节${skippedNames.length ? `（${skippedNames.join("、")}）` : ""}`
    : "";
  const retunedCount = notes.filter((n) => n.retuned).length;
  const retunedSuffix = retunedCount > 0 ? ` · 自动调参 ${retunedCount} 个音符` : "";
  els.resultSummary.textContent = `共 ${notes.length} 个音符（${stats.leadNotes} 主音符 + ${contCount} 连音）· ${stats.syllables} 个拼音音节 · 480 tick/拍${skippedSuffix}${retunedSuffix}`;
  const minNote = stats.pitchMin != null ? midiToName(stats.pitchMin) : "–";
  const maxNote = stats.pitchMax != null ? midiToName(stats.pitchMax) : "–";
  els.resultPitchSummary.textContent = `RMVPE + SwiftF0 音高：${stats.voicedFrames}/${stats.pitchFrames} 帧有声（${minNote}–${maxNote}）`;
  els.notesTbody.textContent = "";
  notes.forEach((n) => {
    const tr = document.createElement("tr");
    if (n.continuation) tr.className = "continuation";
    if (n.retuned) {
      tr.classList.add("retuned");
      tr.dataset.retuned = "true";
    }
    const add = (text, cls = "") => {
      const td = document.createElement("td");
      if (cls) td.className = cls;
      td.textContent = text;
      tr.appendChild(td);
      return td;
    };
    add(String(n.index), "num");
    add(`${n.tickOn} – ${n.tickOff}`, "num");
    add(`${n.start.toFixed(2)} – ${n.end.toFixed(2)}`, "num");
    add(`${n.noteName} · ${n.key}`, "pitch");
    const lyricTd = add(n.continuation ? "+" : n.pinyin, "lyric");
    if (n.continuation) lyricTd.classList.add("continuation");
    if (n.retuned) {
      const flag = document.createElement("span");
      flag.className = "note-flag retuned-flag";
      flag.title = "GAME 局部自动调参找回的音符";
      flag.textContent = "调参";
      lyricTd.appendChild(flag);
    }
    add(n.confidence != null ? `${Math.round(n.confidence * 100)}%` : "–", "conf");
    els.notesTbody.appendChild(tr);
  });
  els.statNotes.textContent = String(stats.notes);
  els.statGrid.textContent = `${stats.bpm} / ${gridLabel(stats.gridTicks)}`;
}

function gridLabel(ticks) {
  const map = { 480: "1/4", 240: "1/8", 120: "1/16", 60: "1/32", 160: "1/8T", 80: "1/16T" };
  return map[ticks] || `${ticks}t`;
}

function finishAnalysis(msg) {
  const cancelled = Boolean(msg.cancelled);
  state.busy = false;
  state.analyzing = false;
  state.cancelRequested = false;
  state.tokens = Array.isArray(msg.tokens) ? msg.tokens : [];
  state.pitch = msg.pitch;
  state.gameNotes = Array.isArray(msg.gameNotes) ? msg.gameNotes : [];
  state.retunedNotes = Array.isArray(msg.retunedNotes) ? msg.retunedNotes : [];
  state.timings = msg.timings || null;
  if (Number.isFinite(msg.duration)) state.duration = msg.duration;
  const t = state.timings || {};
  els.statTokens.textContent = String(state.tokens.length);
  els.statDuration.textContent = `${state.duration.toFixed(2)} s`;
  els.statPitch.textContent = `${t.pitchFrames ?? "–"}`;
  els.statTime.textContent = t.totalMs != null ? `${(t.totalMs / 1000).toFixed(2)} s` : "–";
  els.stats.hidden = false;
  if (state.tokens.length === 0) {
    if (cancelled) {
      setStatus("ready", "分析已取消", "未产生识别结果，模型保持加载。");
      log("分析已取消：未产生识别结果");
      els.resultEmpty.hidden = false;
      els.resultEmpty.textContent = "分析已取消，请重新开始分析。";
    } else {
      setStatus("done", "分析完成，未识别到拼音", "请检查录音音量或更换音频。");
      log("分析完成：未识别到拼音音节");
      els.resultEmpty.hidden = false;
      els.resultEmpty.textContent = "未识别到拼音音节，请检查音频后重试。";
    }
    els.resultBody.hidden = true;
    updateControls();
    return;
  }
  const timingText = `拼音 ${((t.pinyinMs || 0) / 1000).toFixed(2)} s · 音高 ${((t.pitchMs || 0) / 1000).toFixed(2)} s · GAME ${((t.gameMs || 0) / 1000).toFixed(2)} s`;
  if (cancelled) {
    setStatus("ready", "分析已取消（保留部分结果）", `保留 ${state.tokens.length} 个音节、${state.gameNotes.length} 个音符；模型保持加载。`);
    log(`分析已取消：保留部分结果（${state.tokens.length} 个音节 / ${state.gameNotes.length} 个音符，${timingText}）`);
    if (state.audioName.startsWith("tts_")) setTtsStatus("已合成，分析已取消", false);
  } else {
    setStatus("done", "分析完成", `识别到 ${state.tokens.length} 个音节，提取 ${state.gameNotes.length} 个音符（${timingText}）。`);
    log(`分析完成：${state.tokens.length} 个音节 / ${state.gameNotes.length} 个音符（${timingText}）`);
    if (state.audioName.startsWith("tts_")) setTtsStatus("已合成并完成分析", false);
  }
  rebuildProject("analysis");
}

/* ---------- pitch / notes canvas ---------- */
function cssColor(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name);
  return (v && v.trim()) || fallback;
}

const CANVAS_X_MIN_SPAN = 1 / 256;
const CANVAS_Y_MIN_SPAN = 1 / 64;
const CANVAS_ZOOM_STEP = 1.25;

function normalizeCanvasView() {
  const v = state.canvasView || {};
  let x0 = clamp(Number.isFinite(v.x0) ? v.x0 : 0, 0, 1);
  let x1 = clamp(Number.isFinite(v.x1) ? v.x1 : 1, 0, 1);
  let y0 = clamp(Number.isFinite(v.y0) ? v.y0 : 0, 0, 1);
  let y1 = clamp(Number.isFinite(v.y1) ? v.y1 : 1, 0, 1);
  if (x1 - x0 < CANVAS_X_MIN_SPAN) {
    x1 = Math.min(1, x0 + CANVAS_X_MIN_SPAN);
    x0 = x1 - CANVAS_X_MIN_SPAN;
  }
  if (y1 - y0 < CANVAS_Y_MIN_SPAN) {
    y1 = Math.min(1, y0 + CANVAS_Y_MIN_SPAN);
    y0 = y1 - CANVAS_Y_MIN_SPAN;
  }
  if (!(x1 > x0)) { x0 = 0; x1 = 1; }
  if (!(y1 > y0)) { y0 = 0; y1 = 1; }
  state.canvasView = { x0, x1, y0, y1 };
  return state.canvasView;
}

function resetCanvasViewState() {
  state.canvasView = { x0: 0, x1: 1, y0: 0, y1: 1 };
}

function setCanvasToolsEnabled(enabled) {
  for (const el of [
    els.canvasZoomXOut,
    els.canvasZoomXIn,
    els.canvasZoomYOut,
    els.canvasZoomYIn,
    els.canvasResetView,
    els.canvasFullscreen,
  ]) {
    if (el) el.disabled = !enabled;
  }
}

function resetCanvasView() {
  resetCanvasViewState();
  if (state.project) drawPitchCanvas();
}

function zoomCanvasAxes(factorX, factorY, ax = 0.5, ay = 0.5) {
  if (!state.project) return;
  const fx = Number.isFinite(factorX) && factorX > 0 ? factorX : 1;
  const fy = Number.isFinite(factorY) && factorY > 0 ? factorY : 1;
  const v = normalizeCanvasView();
  const axc = clamp(ax, 0, 1);
  const ayc = clamp(ay, 0, 1);
  const spanX = v.x1 - v.x0;
  const spanY = v.y1 - v.y0;
  const anchorX = v.x0 + axc * spanX;
  const anchorY = v.y1 - ayc * spanY;
  const newSpanX = clamp(spanX / fx, CANVAS_X_MIN_SPAN, 1);
  const newSpanY = clamp(spanY / fy, CANVAS_Y_MIN_SPAN, 1);
  const nx0 = clamp(anchorX - axc * newSpanX, 0, 1 - newSpanX);
  const ny1 = clamp(anchorY + ayc * newSpanY, newSpanY, 1);
  state.canvasView = {
    x0: nx0,
    x1: nx0 + newSpanX,
    y0: ny1 - newSpanY,
    y1: ny1,
  };
  drawPitchCanvas();
}

function zoomCanvasAxis(axis, factor, ax = 0.5, ay = 0.5) {
  if (axis === "x") zoomCanvasAxes(factor, 1, ax, ay);
  else if (axis === "y") zoomCanvasAxes(1, factor, ax, ay);
}

function zoomCanvasAt(factor, ax = 0.5, ay = 0.5) {
  zoomCanvasAxes(factor, factor, ax, ay);
}

function panCanvasView(dxPix, dyPix) {
  const layout = state.canvasLayout;
  if (!layout) return;
  const v = normalizeCanvasView();
  const spanX = v.x1 - v.x0;
  const spanY = v.y1 - v.y0;
  if (spanX >= 1 - 1e-6 && spanY >= 1 - 1e-6) return;
  const shiftX = -(dxPix / Math.max(1, layout.plotW)) * spanX;
  const shiftY = (dyPix / Math.max(1, layout.plotH)) * spanY;
  const nx0 = clamp(v.x0 + shiftX, 0, 1 - spanX);
  const ny0 = clamp(v.y0 + shiftY, 0, 1 - spanY);
  state.canvasView = { x0: nx0, x1: nx0 + spanX, y0: ny0, y1: ny0 + spanY };
  drawPitchCanvas();
}

function setCanvasFullscreen(on, redraw = true) {
  const wrap = els.canvasWrap;
  if (!wrap) return;
  const next = Boolean(on);
  if (state.canvasFullscreen === next && wrap.classList.contains("is-fullscreen") === next) return;
  state.canvasFullscreen = next;
  if (next) {
    if (!state.canvasWrapHome) {
      state.canvasWrapHome = { parent: wrap.parentNode, nextSibling: wrap.nextSibling };
    }
    if (wrap.parentNode !== document.body) document.body.appendChild(wrap);
    wrap.classList.add("is-fullscreen");
  } else {
    wrap.classList.remove("is-fullscreen");
    const home = state.canvasWrapHome;
    if (home && home.parent) {
      if (home.nextSibling && home.nextSibling.parentNode === home.parent) {
        home.parent.insertBefore(wrap, home.nextSibling);
      } else {
        home.parent.appendChild(wrap);
      }
    }
    state.canvasWrapHome = null;
  }
  document.body.classList.toggle("canvas-fullscreen-open", next);
  if (els.canvasFullscreen) {
    els.canvasFullscreen.textContent = next ? "✕ 退出全屏" : "⛶ 全屏";
    els.canvasFullscreen.title = next ? "退出页面内全屏" : "页面内全屏";
    els.canvasFullscreen.setAttribute("aria-label", next ? "退出页面内全屏" : "页面内全屏");
  }
  resetCanvasPointers();
  if (redraw && state.project) requestAnimationFrame(() => drawPitchCanvas());
}

function drawPitchCanvas() {
  if (!state.project || !state.pitch || !state.project.notes.length) {
    els.canvasEmpty.hidden = false;
    setCanvasToolsEnabled(false);
    return;
  }
  setCanvasToolsEnabled(true);
  const canvas = els.pitchCanvas;
  const wrap = els.canvasWrap || canvas.parentElement;
  const stage = els.canvasStage || canvas.parentElement;
  const fullscreen = wrap.classList.contains("is-fullscreen");
  const cssW = Math.max(280, Math.floor(stage.clientWidth || wrap.clientWidth || window.innerWidth));
  const cssH = fullscreen
    ? Math.max(240, Math.floor(stage.clientHeight || window.innerHeight))
    : (cssW < 600 ? 235 : 290);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  canvas.style.height = `${cssH}px`;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  els.canvasEmpty.hidden = true;

  const notes = state.project.notes;
  const pitch = state.pitch;
  const dur = Math.max(0.5, state.duration, notes[notes.length - 1].end);
  const padL = fullscreen ? 58 : 46;
  const padR = 14;
  const padT = fullscreen ? 22 : 16;
  const padB = fullscreen ? 34 : 26;
  const plotW = cssW - padL - padR;
  const plotH = cssH - padT - padB;
  let baseYMin = Infinity, baseYMax = -Infinity;
  for (const n of notes) { baseYMin = Math.min(baseYMin, n.key); baseYMax = Math.max(baseYMax, n.key); }
  for (let i = 0; i < pitch.time.length; i++) {
    const f = pitch.frequency[i], c = pitch.confidence[i];
    if (Number.isFinite(f) && f > 0 && Number.isFinite(c) && c >= VOICED_CONFIDENCE_THRESHOLD) {
      const m = hzToMidi(f) + state.transpose;
      if (m >= 0 && m <= 127) { baseYMin = Math.min(baseYMin, m); baseYMax = Math.max(baseYMax, m); }
    }
  }
  if (!Number.isFinite(baseYMin) || !Number.isFinite(baseYMax)) { baseYMin = 58; baseYMax = 72; }
  baseYMin = Math.floor(baseYMin) - 1.2;
  baseYMax = Math.ceil(baseYMax) + 1.2;
  if (baseYMax - baseYMin < 6) {
    const extra = (6 - (baseYMax - baseYMin)) / 2;
    baseYMin -= extra;
    baseYMax += extra;
  }
  const view = normalizeCanvasView();
  const viewT0 = view.x0 * dur;
  const viewT1 = view.x1 * dur;
  const baseSpan = baseYMax - baseYMin;
  const viewYMin = baseYMin + view.y0 * baseSpan;
  const viewYMax = baseYMin + view.y1 * baseSpan;
  const viewY = (m) => viewYMin + ((m - baseYMin) / Math.max(1e-9, baseSpan)) * baseSpan;
  const xOf = (t) => padL + ((t - viewT0) / Math.max(1e-9, viewT1 - viewT0)) * plotW;
  const yOf = (m) => padT + (1 - ((m - viewYMin) / Math.max(1e-9, viewYMax - viewYMin))) * plotH;
  state.canvasLayout = {
    padL, padR, padT, padB, plotW, plotH, cssW, cssH, dur, viewT0, viewT1,
  };

  const border = cssColor("--border", "#e4e7ec");
  const muted = cssColor("--muted", "#667085");
  const accent = cssColor("--accent", "#4f46e5");
  const warning = cssColor("--warning", "#b45309");
  ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
  ctx.textBaseline = "middle";

  // Horizontal semitone grid + C note labels (adaptive to visible pitch range)
  const visibleY = viewYMax - viewYMin;
  ctx.lineWidth = 1;
  for (let m = Math.ceil(viewYMin); m <= Math.floor(viewYMax); m++) {
    const y = yOf(m);
    if (y < padT - 0.5 || y > padT + plotH + 0.5) continue;
    ctx.strokeStyle = border;
    ctx.globalAlpha = (m % 12 === 0) ? 0.9 : 0.35;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    if (m % 12 === 0 || visibleY <= 16) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = muted;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(midiToName(m), padL - 6, y);
    }
  }
  ctx.globalAlpha = 1;

  // Vertical time grid (adaptive to visible time range)
  const bpm = state.project.stats.bpm;
  const barSec = 4 * 60 / bpm;
  const visibleDur = Math.max(0.001, viewT1 - viewT0);
  const niceSteps = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 30, 60];
  const stepSec = niceSteps.find((step) => step >= visibleDur / 8) || 60;
  const startT = Math.floor(viewT0 / stepSec) * stepSec;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  for (let t = startT; t <= viewT1 + stepSec * 0.2; t += stepSec) {
    if (t < viewT0 - 1e-9 || t > viewT1 + 1e-9) continue;
    const x = xOf(t);
    if (x < padL - 0.5 || x > padL + plotW + 0.5) continue;
    const isBar = Math.abs((t / barSec) - Math.round(t / barSec)) < 0.02;
    ctx.strokeStyle = border;
    ctx.globalAlpha = isBar ? 0.7 : 0.3;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = muted;
    const label = stepSec < 0.1 ? `${t.toFixed(2)}s` : stepSec < 1 ? `${t.toFixed(1)}s` : `${t.toFixed(0)}s`;
    ctx.fillText(label, x, cssH - (fullscreen ? 12 : 8));
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(padL, padT, plotW, plotH);
  ctx.clip();

  // RMVPE + SwiftF0 pitch curve
  ctx.strokeStyle = cssColor("--pitch-curve", "#ff4d8d");
  ctx.lineWidth = 1.8;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  let drawing = false, lastT = -10;
  ctx.beginPath();
  for (let i = 0; i < pitch.time.length; i++) {
    const t = pitch.time[i];
    if (t > dur + 0.05) break;
    const f = pitch.frequency[i], c = pitch.confidence[i];
    const voiced = Number.isFinite(f) && f > 0 && Number.isFinite(c) && c >= VOICED_CONFIDENCE_THRESHOLD;
    if (!voiced) { drawing = false; continue; }
    const m = hzToMidi(f) + state.transpose;
    if (!Number.isFinite(m)) { drawing = false; continue; }
    const x = xOf(t), y = yOf(m);
    if (drawing && t - lastT < 0.06) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
    drawing = true;
    lastT = t;
  }
  ctx.stroke();

  // Spline-interpolated pitch bridging detached continuation gaps
  if (state.project.pitchSplices && state.project.pitchSplices.length) {
    ctx.strokeStyle = cssColor("--pitch-curve", "#ff4d8d");
    ctx.lineWidth = 1.8;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const splice of state.project.pitchSplices) {
      const span = splice.t1 - splice.t0;
      const steps = Math.max(2, Math.ceil(span / 0.005));
      ctx.beginPath();
      for (let k = 0; k <= steps; k++) {
        const t = splice.t0 + (span * k) / steps;
        const m = samplePitchSplice(splice, t) + state.transpose;
        const x = xOf(t), y = yOf(m);
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  // Quantized MIDI note rectangles
  for (const n of notes) {
    const x1 = xOf(n.start), x2 = xOf(n.end);
    if (x2 < padL - 4 || x1 > padL + plotW + 4) continue;
    const yTop = yOf(n.key + 0.42), yBottom = yOf(n.key - 0.42);
    if (yBottom < padT - 4 || yTop > padT + plotH + 4) continue;
    const w = Math.max(2, x2 - x1);
    const y1 = Math.min(yTop, yBottom);
    const y2 = Math.max(yTop, yBottom);
    const h = Math.max(3, y2 - y1);
    const color = n.continuation ? warning : accent;
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = color;
    ctx.fillRect(x1, y1, w, h);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x1 + 0.5, y1 + 0.5, Math.max(1, w - 1), Math.max(1, h - 1));
    if (w > 22) {
      ctx.fillStyle = color;
      ctx.font = "600 11px ui-sans-serif, system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const label = n.continuation ? "+" : n.pinyin;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x1 + 3, y1, w - 6, h);
      ctx.clip();
      ctx.fillText(label, x1 + 4, (y1 + y2) / 2 + 0.5);
      ctx.restore();
      ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
    }
  }
  ctx.restore();
  updatePlayhead();
}

function updatePlayhead() {
  const layout = state.canvasLayout;
  if (!layout || !state.audioUrl) { els.canvasPlayhead.hidden = true; return; }
  const t = els.audio.currentTime || 0;
  if (t < layout.viewT0 - 1e-6 || t > layout.viewT1 + 1e-6) {
    els.canvasPlayhead.hidden = true;
    return;
  }
  const x = layout.padL + ((t - layout.viewT0) / Math.max(1e-9, layout.viewT1 - layout.viewT0)) * layout.plotW;
  els.canvasPlayhead.style.left = `${clamp(x, layout.padL, layout.padL + layout.plotW)}px`;
  els.canvasPlayhead.hidden = false;
}

/* ---------- canvas interaction ---------- */
function canvasLocalPoint(ev) {
  const rect = els.pitchCanvas.getBoundingClientRect();
  return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
}

function canvasPointFromEvent(ev) {
  const layout = state.canvasLayout;
  if (!layout) return null;
  const local = canvasLocalPoint(ev);
  return {
    ax: clamp((local.x - layout.padL) / Math.max(1, layout.plotW), 0, 1),
    ay: clamp((local.y - layout.padT) / Math.max(1, layout.plotH), 0, 1),
  };
}

function canvasAxisAtPoint(x, y) {
  const layout = state.canvasLayout;
  if (!layout) return null;
  const plotBottom = layout.padT + layout.plotH;
  if (y >= plotBottom) return "x";
  if (x < layout.padL) return "y";
  return null;
}

function canvasAxisFromEvent(ev) {
  const local = canvasLocalPoint(ev);
  return canvasAxisAtPoint(local.x, local.y);
}

function setCanvasHoverAxis(axis) {
  const canvas = els.pitchCanvas;
  canvas.classList.toggle("axis-x", axis === "x");
  canvas.classList.toggle("axis-y", axis === "y");
}

function resetCanvasPointers() {
  const ids = [...state.canvasPointers.keys()];
  state.canvasPointers.clear();
  state.canvasDrag = null;
  state.canvasPinch = null;
  for (const pointerId of ids) {
    try {
      if (els.pitchCanvas.hasPointerCapture(pointerId)) els.pitchCanvas.releasePointerCapture(pointerId);
    } catch { /* ignore */ }
  }
  els.pitchCanvas.classList.remove("dragging", "axis-x", "axis-y");
}

function applyCanvasPinch(pinch) {
  const [idA, idB] = pinch.pointerIds;
  const a = state.canvasPointers.get(idA);
  const b = state.canvasPointers.get(idB);
  if (!a || !b) return;
  const curDx = b.x - a.x;
  const curDy = b.y - a.y;
  const midX = (a.x + b.x) / 2;
  const midY = (a.y + b.y) / 2;
  const absX0 = Math.abs(pinch.dx0);
  const absY0 = Math.abs(pinch.dy0);
  const threshold = 16;
  let useX = absX0 >= threshold;
  let useY = absY0 >= threshold;
  if (!useX && !useY) {
    if (absX0 >= absY0) useX = true;
    else useY = true;
  }
  const factorX = useX ? clamp(Math.abs(curDx) / Math.max(1, absX0), 0.05, 20) : 1;
  const factorY = useY ? clamp(Math.abs(curDy) / Math.max(1, absY0), 0.05, 20) : 1;
  const v = pinch.view0;
  const spanX0 = v.x1 - v.x0;
  const spanY0 = v.y1 - v.y0;
  const ax = clamp((pinch.midX - pinch.rectLeft - pinch.padL) / Math.max(1, pinch.plotW), 0, 1);
  const ay = clamp((pinch.midY - pinch.rectTop - pinch.padT) / Math.max(1, pinch.plotH), 0, 1);
  const anchorX = v.x0 + ax * spanX0;
  const anchorY = v.y1 - ay * spanY0;
  const newSpanX = clamp(spanX0 / factorX, CANVAS_X_MIN_SPAN, 1);
  const newSpanY = clamp(spanY0 / factorY, CANVAS_Y_MIN_SPAN, 1);
  let nx0 = clamp(anchorX - ax * newSpanX, 0, 1 - newSpanX);
  let ny1 = clamp(anchorY + ay * newSpanY, newSpanY, 1);
  let ny0 = ny1 - newSpanY;
  const shiftX = -((midX - pinch.midX) / Math.max(1, pinch.plotW)) * newSpanX;
  const shiftY = ((midY - pinch.midY) / Math.max(1, pinch.plotH)) * newSpanY;
  nx0 = clamp(nx0 + shiftX, 0, 1 - newSpanX);
  ny0 = clamp(ny0 + shiftY, 0, 1 - newSpanY);
  state.canvasView = {
    x0: nx0,
    x1: nx0 + newSpanX,
    y0: ny0,
    y1: ny0 + newSpanY,
  };
  drawPitchCanvas();
}

function endCanvasPointer(pointerId) {
  if (!state.canvasPointers.has(pointerId)) return;
  state.canvasPointers.delete(pointerId);
  try {
    if (els.pitchCanvas.hasPointerCapture(pointerId)) els.pitchCanvas.releasePointerCapture(pointerId);
  } catch { /* ignore */ }
  if (state.canvasPinch && state.canvasPinch.pointerIds.includes(pointerId)) {
    state.canvasPinch = null;
  }
  const remaining = [...state.canvasPointers.values()];
  if (state.canvasPinch) return;
  if (remaining.length === 1) {
    const p = remaining[0];
    state.canvasDrag = { pointerId: p.id, lastX: p.x, lastY: p.y };
    els.pitchCanvas.classList.add("dragging");
  } else {
    state.canvasDrag = null;
    els.pitchCanvas.classList.remove("dragging");
  }
}

els.pitchCanvas.addEventListener("wheel", (ev) => {
  if (!state.project) return;
  ev.preventDefault();
  const pt = canvasPointFromEvent(ev);
  if (!pt) return;
  const factor = clamp(Math.exp(-ev.deltaY * 0.0015), 0.5, 2);
  const hoveredAxis = canvasAxisFromEvent(ev);
  if (hoveredAxis) {
    zoomCanvasAxis(hoveredAxis, factor, pt.ax, pt.ay);
    return;
  }
  if (ev.shiftKey) {
    zoomCanvasAxis("x", factor, pt.ax, pt.ay);
    return;
  }
  if (ev.altKey) {
    zoomCanvasAxis("y", factor, pt.ax, pt.ay);
    return;
  }
  zoomCanvasAt(factor, pt.ax, pt.ay);
}, { passive: false });

els.pitchCanvas.addEventListener("pointerdown", (ev) => {
  if (!state.project) return;
  if (ev.pointerType === "mouse" && ev.button !== 0) return;
  if (state.canvasPointers.size >= 2) return;
  ev.preventDefault();
  state.lastCanvasPointerType = ev.pointerType || "mouse";
  els.pitchCanvas.classList.remove("axis-x", "axis-y");
  state.canvasPointers.set(ev.pointerId, { id: ev.pointerId, x: ev.clientX, y: ev.clientY });
  try { els.pitchCanvas.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
  if (state.canvasPointers.size === 1) {
    state.canvasPinch = null;
    state.canvasDrag = { pointerId: ev.pointerId, lastX: ev.clientX, lastY: ev.clientY };
    els.pitchCanvas.classList.add("dragging");
    return;
  }
  const layout = state.canvasLayout;
  if (!layout) return;
  const rect = els.pitchCanvas.getBoundingClientRect();
  const [a, b] = [...state.canvasPointers.values()];
  const v = normalizeCanvasView();
  state.canvasDrag = null;
  state.canvasPinch = {
    pointerIds: [a.id, b.id],
    dx0: b.x - a.x,
    dy0: b.y - a.y,
    midX: (a.x + b.x) / 2,
    midY: (a.y + b.y) / 2,
    rectLeft: rect.left,
    rectTop: rect.top,
    padL: layout.padL,
    padT: layout.padT,
    plotW: layout.plotW,
    plotH: layout.plotH,
    view0: { x0: v.x0, x1: v.x1, y0: v.y0, y1: v.y1 },
  };
  els.pitchCanvas.classList.add("dragging");
});

els.pitchCanvas.addEventListener("pointerenter", (ev) => {
  if (ev.pointerType === "mouse" && !state.canvasDrag && !state.canvasPinch) {
    setCanvasHoverAxis(canvasAxisFromEvent(ev));
  }
});

els.pitchCanvas.addEventListener("pointermove", (ev) => {
  if (ev.pointerType === "mouse" && !state.canvasDrag && !state.canvasPinch) {
    setCanvasHoverAxis(canvasAxisFromEvent(ev));
  }
  const stored = state.canvasPointers.get(ev.pointerId);
  if (!stored) return;
  stored.x = ev.clientX;
  stored.y = ev.clientY;
  if (state.canvasPinch) {
    if (state.canvasPinch.pointerIds.includes(ev.pointerId)) applyCanvasPinch(state.canvasPinch);
    return;
  }
  const drag = state.canvasDrag;
  if (!drag || drag.pointerId !== ev.pointerId) return;
  const dx = ev.clientX - drag.lastX;
  const dy = ev.clientY - drag.lastY;
  if (!dx && !dy) return;
  drag.lastX = ev.clientX;
  drag.lastY = ev.clientY;
  panCanvasView(dx, dy);
});

els.pitchCanvas.addEventListener("pointerleave", (ev) => {
  if (ev.pointerType === "mouse") setCanvasHoverAxis(null);
});

els.pitchCanvas.addEventListener("pointerup", (ev) => endCanvasPointer(ev.pointerId));
els.pitchCanvas.addEventListener("pointercancel", (ev) => endCanvasPointer(ev.pointerId));
els.pitchCanvas.addEventListener("lostpointercapture", (ev) => endCanvasPointer(ev.pointerId));

els.pitchCanvas.addEventListener("dblclick", () => {
  if (state.lastCanvasPointerType !== "mouse") return;
  if (state.project) resetCanvasView();
});

for (const gestureEvent of ["gesturestart", "gesturechange", "gestureend"]) {
  els.pitchCanvas.addEventListener(gestureEvent, (ev) => ev.preventDefault(), { passive: false });
}

if (els.canvasZoomXIn) els.canvasZoomXIn.addEventListener("click", () => zoomCanvasAxis("x", CANVAS_ZOOM_STEP, 0.5, 0.5));
if (els.canvasZoomXOut) els.canvasZoomXOut.addEventListener("click", () => zoomCanvasAxis("x", 1 / CANVAS_ZOOM_STEP, 0.5, 0.5));
if (els.canvasZoomYIn) els.canvasZoomYIn.addEventListener("click", () => zoomCanvasAxis("y", CANVAS_ZOOM_STEP, 0.5, 0.5));
if (els.canvasZoomYOut) els.canvasZoomYOut.addEventListener("click", () => zoomCanvasAxis("y", 1 / CANVAS_ZOOM_STEP, 0.5, 0.5));
if (els.canvasResetView) els.canvasResetView.addEventListener("click", resetCanvasView);
if (els.canvasFullscreen) els.canvasFullscreen.addEventListener("click", () => setCanvasFullscreen(!state.canvasFullscreen));
window.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && state.canvasFullscreen) setCanvasFullscreen(false);
});

/* ---------- audio preview / subtitle ---------- */
function findPreviewNote(t) {
  if (!state.project) return null;
  const notes = state.project.notes;
  for (const n of notes) {
    if (t >= n.rawStart && t < n.rawEnd) return n;
  }
  for (const n of notes) {
    if (t >= n.start && t < n.end) return n;
  }
  return null;
}
function updateSubtitle() {
  const n = findPreviewNote(els.audio.currentTime || 0);
  if (n) {
    els.subtitleOverlay.textContent = n.pinyin;
    els.subtitleOverlay.classList.remove("empty");
  } else if (!els.audio.paused && state.audioUrl) {
    els.subtitleOverlay.textContent = "…";
    els.subtitleOverlay.classList.add("empty");
  } else {
    els.subtitleOverlay.textContent = "等待播放…";
    els.subtitleOverlay.classList.add("empty");
  }
  updatePlayhead();
}
function stopPlaybackLoop() {
  if (state.playbackRaf) cancelAnimationFrame(state.playbackRaf);
  state.playbackRaf = 0;
}
function playbackLoop() {
  if (els.audio.paused || els.audio.ended) {
    state.playbackRaf = 0;
    updateSubtitle();
    return;
  }
  updateSubtitle();
  state.playbackRaf = requestAnimationFrame(playbackLoop);
}
function revokePitchShiftCache() {
  for (const entry of state.pitchShiftCache.values()) {
    if (entry && entry.url) {
      try { URL.revokeObjectURL(entry.url); } catch { /* ignore */ }
    }
  }
  state.pitchShiftCache.clear();
  state.pitchShiftInFlight.clear();
  state.audioPlaybackTranspose = 0;
  state.playbackResumePending = false;
}
function ensureShiftedAudio(transpose, epoch) {
  const cached = state.pitchShiftCache.get(transpose);
  if (cached) return Promise.resolve(cached);
  const pending = state.pitchShiftInFlight.get(transpose);
  if (pending) return pending;
  const promise = requestPitchShift(transpose, state.pcm44).then((wavBytes) => {
    if (epoch !== state.audioEpoch) throw new Error("音频已切换");
    const blob = new Blob([wavBytes], { type: "audio/wav" });
    const entry = { url: URL.createObjectURL(blob), transpose, epoch };
    state.pitchShiftCache.set(transpose, entry);
    return entry;
  }).finally(() => {
    if (state.pitchShiftInFlight.get(transpose) === promise) {
      state.pitchShiftInFlight.delete(transpose);
    }
  });
  state.pitchShiftInFlight.set(transpose, promise);
  return promise;
}
function swapPlaybackSource(url, transpose, startTime = 0, autoplay = false) {
  if (!url) return;
  const token = state.pitchShiftToken;
  const resumeAt = Math.max(0, Number(startTime) || 0);
  state.audioPlaybackTranspose = transpose;
  els.audio.src = url;
  els.audio.load();
  const apply = () => {
    if (token !== state.pitchShiftToken) return;
    if (resumeAt > 0) {
      try {
        const maxT = Math.max(0, (Number.isFinite(els.audio.duration) ? els.audio.duration : state.duration) - 0.02);
        els.audio.currentTime = Math.min(resumeAt, maxT);
      } catch { /* ignore */ }
    }
    if (!autoplay) return;
    const playPromise = els.audio.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        if (token !== state.pitchShiftToken) return;
        state.playbackResumePending = false;
        updateSubtitle();
      });
    }
  };
  if (els.audio.readyState >= 1) queueMicrotask(apply);
  else els.audio.addEventListener("loadedmetadata", apply, { once: true });
}
function handlePlaybackTranspose() {
  if (!state.audioUrl || !state.pcm44) return true;
  const desired = state.transpose;
  if (state.audioPlaybackTranspose === desired) return true;
  const startTime = els.audio.currentTime || 0;
  els.audio.pause();
  state.pitchShiftToken++;
  state.playbackResumePending = true;
  const token = state.pitchShiftToken;
  const epoch = state.audioEpoch;
  if (desired === 0) {
    swapPlaybackSource(state.audioUrl, 0, startTime, true);
    return false;
  }
  const cached = state.pitchShiftCache.get(desired);
  if (cached) {
    swapPlaybackSource(cached.url, desired, startTime, true);
    return false;
  }
  log(`正在生成升降调试听（${formatTranspose(desired)}）…`);
  els.subtitleOverlay.textContent = "正在生成升降调试听…";
  els.subtitleOverlay.classList.add("empty");
  const t0 = performance.now();
  ensureShiftedAudio(desired, epoch).then((entry) => {
    if (token !== state.pitchShiftToken || epoch !== state.audioEpoch) return;
    if (state.transpose !== desired) return;
    log(`升降调试听已生成（${formatTranspose(desired)}，${((performance.now() - t0) / 1000).toFixed(2)} s）`);
    swapPlaybackSource(entry.url, desired, startTime, true);
  }).catch((e) => {
    if (epoch !== state.audioEpoch) return;
    state.playbackResumePending = false;
    log(`升降调试听生成失败：${e instanceof Error ? e.message : String(e)}`);
    updateSubtitle();
  });
  return false;
}
els.audio.addEventListener("play", () => {
  if (!handlePlaybackTranspose()) return;
  state.playbackResumePending = false;
  if (!state.playbackRaf) state.playbackRaf = requestAnimationFrame(playbackLoop);
  updateSubtitle();
});
els.audio.addEventListener("timeupdate", updateSubtitle);
els.audio.addEventListener("seeked", updateSubtitle);
els.audio.addEventListener("pause", () => { stopPlaybackLoop(); updateSubtitle(); });
els.audio.addEventListener("ended", () => { stopPlaybackLoop(); updateSubtitle(); });

/* ---------- clear ---------- */
function stopPlayback() {
  stopPlaybackLoop();
  try { els.audio.pause(); } catch { /* ignore */ }
}
function clearAll() {
  if (state.busy || state.recording) return;
  resetCanvasViewState();
  resetCanvasPointers();
  if (state.canvasFullscreen) setCanvasFullscreen(false, false);
  setCanvasToolsEnabled(false);
  if (state.settingsTimer) {
    clearTimeout(state.settingsTimer);
    state.settingsTimer = null;
  }
  stopPlayback();
  els.audio.removeAttribute("src");
  els.audio.load();
  if (state.audioUrl) URL.revokeObjectURL(state.audioUrl);
  state.audioUrl = null;
  state.audioEpoch++;
  state.pitchShiftToken++;
  revokePitchShiftCache();
  state.pcm = null;
  state.pcm44 = null;
  state.duration = 0;
  state.audioName = "";
  state.audioSize = 0;
  state.cancelRequested = false;
  state.tokens = [];
  state.pitch = null;
  state.gameNotes = null;
  state.retunedNotes = [];
  state.timings = null;
  state.project = null;
  state.transpose = 0;
  state.textMatch = null;
  state.gtAuto = false;
  state.rebuildSeq++;
  els.bpmInput.value = "120";
  els.gridSelect.value = "120";
  els.projectName.value = "vocal";
  state.projectNameTouched = false;
  els.gtInput.value = "";
  clearTtsPreview();
  state.ttsPreviewBusy = false;
  els.ttsText.value = "";
  els.ttsEngine.value = "zh-CN-XiaoxiaoNeural";
  els.ttsRate.value = "0";
  els.ttsPitch.value = "0";
  els.ttsVolume.value = "0";
  updateTtsParamLabels();
  setTtsStatus("可先试听，再合成并分析。", false);
  setSourceTab("record");
  updateTransposeUI();
  els.fileName.hidden = true;
  els.fileName.textContent = "";
  els.fileInput.value = "";
  els.previewEmpty.hidden = false;
  els.previewBody.hidden = true;
  els.resultEmpty.hidden = false;
  els.resultEmpty.textContent = "还没有生成结果。录制、上传音频或点击内置 demo 后自动分析，并在这里预览音符与导出工程文件。";
  els.resultBody.hidden = true;
  els.notesTbody.textContent = "";
  els.textMatchSummary.hidden = true;
  els.textMatchSummary.textContent = "";
  els.formatBadge.hidden = true;
  els.canvasPlayhead.hidden = true;
  els.subtitleOverlay.textContent = "等待播放…";
  els.subtitleOverlay.classList.add("empty");
  els.stats.hidden = true;
  setStatus(state.ready ? "ready" : "loading", state.ready ? "就绪" : "正在加载模型…", state.ready ? "已复位。" : "");
  updateControls();
  log("已复位全部");
}

/* ---------- downloads ---------- */
els.downloadUstx.addEventListener("click", () => {
  if (!state.project) return;
  const text = irToOpenUtauUstx(state.project.ir);
  const name = `${safeBaseName()}.ustx`;
  downloadBlob(name, new Blob([text], { type: "text/plain;charset=utf-8" }));
  log(`已导出 OpenUtau：${name}`);
});
els.downloadSvip3.addEventListener("click", () => {
  if (!state.project) return;
  const bytes = irToXStudioSvip3(state.project.ir);
  const name = `${safeBaseName()}.svip3`;
  downloadBlob(name, new Blob([bytes], { type: "application/octet-stream" }));
  log(`已导出 X Studio 3：${name}`);
});
els.downloadSvp.addEventListener("click", () => {
  if (!state.project) return;
  const text = irToSynthVSvp(state.project.ir);
  const name = `${safeBaseName()}.svp`;
  downloadBlob(name, new Blob([text], { type: "application/json;charset=utf-8" }));
  log(`已导出 Synthesizer V Studio 2：${name}`);
});
els.downloadVocaloid.addEventListener("click", () => {
  openVocaloidExportModal();
});
els.downloadVpr.addEventListener("click", () => {
  if (!state.project) return;
  const bytes = irToVocaloidVpr(state.project.ir);
  const name = `${safeBaseName()}.vpr`;
  downloadBlob(name, new Blob([bytes], { type: "application/octet-stream" }));
  log(`已导出 VOCALOID 5：${name}`);
  closeVocaloidExportModal({ restoreFocus: false });
});
els.downloadVsqx.addEventListener("click", () => {
  if (!state.project) return;
  const text = irToVocaloidVsqx(state.project.ir);
  const name = `${safeBaseName()}.vsqx`;
  downloadBlob(name, new Blob([text], { type: "application/xml;charset=utf-8" }));
  log(`已导出 VOCALOID 4：${name}`);
  closeVocaloidExportModal({ restoreFocus: false });
});
els.downloadUfdata.addEventListener("click", () => {
  if (!state.project) return;
  const text = irToUfData(state.project.ir);
  const name = `${safeBaseName()}.ufdata`;
  downloadBlob(name, new Blob([text], { type: "application/json;charset=utf-8" }));
  log(`已导出 UtaFormatix Data：${name}`);
});

/* ---------- input events ---------- */
els.recordBtn.addEventListener("click", () => {
  if (state.recording) stopRecording(false);
  else startRecording();
});
els.clearBtn.addEventListener("click", clearAll);
els.cancelAnalysis.addEventListener("click", requestCancelAnalysis);
els.clearModelCache.addEventListener("click", openClearCacheConfirm);
for (const btn of els.demoButtons) {
  btn.addEventListener("click", () => { void loadDemo(btn.dataset.demo); });
}
for (const tab of els.sourceTabs) {
  tab.addEventListener("click", () => {
    if (!tab.disabled) setSourceTab(tab.dataset.source);
  });
  tab.addEventListener("keydown", (ev) => {
    if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
    ev.preventDefault();
    const idx = els.sourceTabs.indexOf(tab);
    const dir = ev.key === "ArrowRight" ? 1 : -1;
    const next = els.sourceTabs[(idx + dir + els.sourceTabs.length) % els.sourceTabs.length];
    if (!next.disabled) {
      setSourceTab(next.dataset.source);
      next.focus();
    }
  });
}
els.transposeDown.addEventListener("click", () => changeTranspose(-1));
els.transposeUp.addEventListener("click", () => changeTranspose(1));
els.ttsBtn.addEventListener("click", () => { void runTts(); });
els.ttsPreviewBtn.addEventListener("click", () => { void runTtsPreview(); });
function onTtsInputChanged() {
  clearTtsPreview();
  updateControls();
}
els.ttsText.addEventListener("input", () => { setTtsStatus("可先试听，再合成并分析。", false); onTtsInputChanged(); });
els.ttsEngine.addEventListener("change", () => { setTtsStatus("可先试听，再合成并分析。", false); onTtsInputChanged(); });
for (const input of [els.ttsRate, els.ttsPitch, els.ttsVolume]) {
  input.addEventListener("input", () => {
    updateTtsParamLabels();
    setTtsStatus("可先试听，再合成并分析。", false);
    onTtsInputChanged();
  });
}
els.pickFileBtn.addEventListener("click", (ev) => {
  ev.stopPropagation();
  if (state.busy || state.recording || !state.ready) return;
  els.fileInput.click();
});
els.dropZone.addEventListener("click", (ev) => {
  if (state.busy || state.recording || !state.ready) return;
  if (ev.target instanceof Element && ev.target.closest("button")) return;
  els.fileInput.click();
});
els.dropZone.addEventListener("keydown", (ev) => {
  if (ev.key === "Enter" || ev.key === " ") {
    ev.preventDefault();
    if (!state.busy && !state.recording && state.ready) els.fileInput.click();
  }
});
els.fileInput.addEventListener("change", () => {
  const file = els.fileInput.files && els.fileInput.files[0];
  els.fileInput.value = "";
  if (file) void handleFile(file);
});
els.dropZone.addEventListener("dragover", (ev) => {
  ev.preventDefault();
  if (!state.busy && !state.recording && state.ready) els.dropZone.classList.add("drag");
});
els.dropZone.addEventListener("dragleave", () => els.dropZone.classList.remove("drag"));
els.dropZone.addEventListener("drop", (ev) => {
  ev.preventDefault();
  els.dropZone.classList.remove("drag");
  if (state.busy || state.recording || !state.ready) return;
  const file = ev.dataTransfer?.files?.[0];
  if (file) void handleFile(file);
});

function scheduleRebuild(reason = "settings", delay = 180) {
  if (state.settingsTimer) clearTimeout(state.settingsTimer);
  state.settingsTimer = setTimeout(() => {
    state.settingsTimer = null;
    if (state.tokens.length && state.pitch && !state.busy) void rebuildProject(reason);
  }, delay);
}
document.querySelectorAll('input[name="hf-mirror-mode"]').forEach((input) => {
  input.addEventListener("change", () => {
    if (!input.checked) return;
    setHfMirrorMode(input.value, { announce: true });
    worker.postMessage({ type: "set-hf-mirror-mode", hfMirrorMode });
  });
});
els.bpmInput.addEventListener("change", () => {
  const v = clamp(Number(els.bpmInput.value) || 120, 40, 240);
  els.bpmInput.value = String(v);
  scheduleRebuild("settings", 0);
});
els.gridSelect.addEventListener("change", () => scheduleRebuild("settings", 0));
els.projectName.addEventListener("input", () => {
  state.projectNameTouched = true;
  scheduleRebuild("settings", 180);
});
els.gtInput.addEventListener("input", () => {
  state.gtAuto = false;
  scheduleRebuild("text", 200);
});

let resizeTimer = 0;
window.addEventListener("resize", () => {
  if (resizeTimer) clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    resizeTimer = 0;
    if (state.project) drawPitchCanvas();
  }, 120);
});
if (typeof ResizeObserver !== "undefined") {
  const ro = new ResizeObserver(() => {
    if (state.project) drawPitchCanvas();
  });
  ro.observe(els.pitchCanvas.parentElement);
}
if (typeof IntersectionObserver !== "undefined" && els.statusProgressWrap) {
  const progressObserver = new IntersectionObserver(() => scheduleFloatingProgressSync(), {
    threshold: [0, 0.01, 0.5, 1],
  });
  progressObserver.observe(els.statusProgressWrap);
}
window.addEventListener("scroll", scheduleFloatingProgressSync, { passive: true });
window.addEventListener("resize", scheduleFloatingProgressSync);

/* ---------- info modal ---------- */
const INFO_TAB_IDS = ["flow", "install", "licenses"];
if (els.helpBtn) els.helpBtn.addEventListener("click", () => openInfoModal());
if (els.installHelp) els.installHelp.addEventListener("click", () => openInfoModal({ tab: "install", sectionId: "edge-install-help" }));
if (els.infoClose) els.infoClose.addEventListener("click", closeInfoModal);
if (els.infoModal) {
  els.infoModal.addEventListener("click", (ev) => {
    if (ev.target instanceof Element && ev.target.closest("[data-info-close]")) closeInfoModal();
  });
  const infoTabs = [...els.infoModal.querySelectorAll("[role=\"tab\"][data-info-tab]")];
  for (const tabEl of infoTabs) {
    tabEl.addEventListener("click", () => setInfoTab(tabEl.dataset.infoTab));
    tabEl.addEventListener("keydown", (ev) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(ev.key)) return;
      ev.preventDefault();
      const idx = INFO_TAB_IDS.indexOf(tabEl.dataset.infoTab);
      let nextIdx = idx;
      if (ev.key === "Home") nextIdx = 0;
      else if (ev.key === "End") nextIdx = INFO_TAB_IDS.length - 1;
      else {
        const dir = ev.key === "ArrowRight" || ev.key === "ArrowDown" ? 1 : -1;
        nextIdx = (idx + dir + INFO_TAB_IDS.length) % INFO_TAB_IDS.length;
      }
      setInfoTab(INFO_TAB_IDS[nextIdx], { focusTab: true });
    });
  }
  for (const nodeEl of els.infoModal.querySelectorAll(".diagram-node")) {
    nodeEl.addEventListener("click", () => selectInfoNode(nodeEl.dataset.node));
    nodeEl.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        selectInfoNode(nodeEl.dataset.node);
      }
    });
  }
}
if (els.vocaloidExportModal) {
  els.vocaloidExportModal.addEventListener("click", (ev) => {
    if (ev.target instanceof Element && ev.target.closest("[data-vocaloid-cancel]")) closeVocaloidExportModal();
  });
  if (els.vocaloidExportCancel) els.vocaloidExportCancel.addEventListener("click", () => closeVocaloidExportModal());
  window.addEventListener("keydown", (ev) => {
    if (els.vocaloidExportModal.hidden) return;
    if (ev.key === "Escape") {
      ev.preventDefault();
      closeVocaloidExportModal();
      return;
    }
    if (ev.key === "Tab") {
      const focusable = [els.downloadVpr, els.downloadVsqx, els.vocaloidExportCancel]
        .filter((el) => el && !el.disabled);
      if (focusable.length > 0) {
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (ev.shiftKey && (document.activeElement === first || document.activeElement === els.vocaloidExportModal)) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    }
  });
}
if (els.clearCacheModal) {
  els.clearCacheModal.addEventListener("click", (ev) => {
    if (ev.target instanceof Element && ev.target.closest("[data-clear-cancel]")) closeClearCacheConfirm();
  });
  if (els.clearCacheCancel) els.clearCacheCancel.addEventListener("click", () => closeClearCacheConfirm());
  if (els.clearCacheConfirm) {
    els.clearCacheConfirm.addEventListener("click", () => {
      closeClearCacheConfirm();
      void clearModelCache();
    });
  }
  window.addEventListener("keydown", (ev) => {
    if (!els.clearCacheModal.hidden) {
      if (ev.key === "Escape") {
        ev.preventDefault();
        closeClearCacheConfirm();
        return;
      }
      if (ev.key === "Tab") {
        const focusable = [els.clearCacheCancel, els.clearCacheConfirm].filter((el) => el && !el.disabled);
        if (focusable.length > 0) {
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (ev.shiftKey && (document.activeElement === first || document.activeElement === els.clearCacheModal)) {
            ev.preventDefault();
            last.focus();
          } else if (!ev.shiftKey && document.activeElement === last) {
            ev.preventDefault();
            first.focus();
          }
        }
      }
    }
  });
}
window.addEventListener("keydown", (ev) => {
  if (!els.infoModal || els.infoModal.hidden) return;
  if (ev.key === "Escape") {
    closeInfoModal();
    return;
  }
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(ev.key)) return;
  if (!(ev.target instanceof Element && ev.target.closest(".diagram-node"))) return;
  ev.preventDefault();
  const current = els.infoModal.querySelector(".diagram-node.active")?.dataset.node || "input";
  const idx = INFO_NODE_ORDER.indexOf(current);
  const dir = ev.key === "ArrowRight" || ev.key === "ArrowDown" ? 1 : -1;
  const next = INFO_NODE_ORDER[(idx + dir + INFO_NODE_ORDER.length) % INFO_NODE_ORDER.length];
  selectInfoNode(next);
  const nextEl = els.infoModal.querySelector(`.diagram-node[data-node="${next}"]`);
  if (nextEl) nextEl.focus();
});

/* ---------- installable local app / offline shell ---------- */
function isStandaloneApp() {
  return (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches)
    || navigator.standalone === true;
}
function setPwaStatus(text, visible = Boolean(text)) {
  if (!els.pwaStatus) return;
  els.pwaStatus.textContent = text || "";
  els.pwaStatus.hidden = !visible;
}
let deferredInstallPrompt = null;
function setupPwa() {
  if (els.installApp) {
    if (isStandaloneApp()) els.installApp.hidden = true;
    els.installApp.addEventListener("click", async () => {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice.catch(() => null);
        deferredInstallPrompt = null;
        if (choice && choice.outcome === "accepted") {
          setPwaStatus("正在安装为本地应用…");
          log("正在安装为本地应用");
        } else {
          setPwaStatus("已取消安装");
        }
        return;
      }
      if (isStandaloneApp()) return;
      setPwaStatus("请使用浏览器菜单“安装此站点为应用 / 添加到主屏幕”；首次在线加载并模型就绪后即可离线使用。");
      log("安装本地应用：请使用浏览器菜单“安装此站点为应用 / 添加到主屏幕”");
    });
  }
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (els.installApp) els.installApp.hidden = isStandaloneApp();
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    if (els.installApp) els.installApp.hidden = true;
    setPwaStatus("已安装为本地应用，可离线打开");
    log("已安装为本地应用，可离线打开");
  });
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      const swUrl = new URL("../sw.js", import.meta.url);
      const scope = new URL("../", import.meta.url).pathname;
      navigator.serviceWorker.register(swUrl, { scope })
        .then(() => navigator.serviceWorker.ready)
        .then(() => {
          if (!isStandaloneApp() && els.installApp) els.installApp.hidden = false;
          setPwaStatus("离线应用外壳已缓存，可断网使用或安装为本地应用");
          log("离线应用外壳已缓存（Service Worker 已就绪）");
        })
        .catch((e) => {
          log(`离线应用外壳注册失败：${e instanceof Error ? e.message : String(e)}`);
        });
    });
  }
}
setupPwa();

/* ---------- app version ---------- */
function metaContent(name) {
  return document.querySelector(`meta[name="${name}"]`)?.content?.trim() || "";
}
function formatBuildTime(raw) {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} UTC`;
}
const appVersionText = metaContent("app-version");
const appBuildUrl = metaContent("app-build-url");
const appBuildTime = metaContent("app-build-time");
if (els.appVersion && appVersionText && appVersionText !== "__APP_VERSION__") {
  els.appVersion.textContent = `版本 ${appVersionText}`;
  if (appBuildUrl && appBuildUrl !== "__BUILD_URL__") {
    els.appVersion.href = appBuildUrl;
    els.appVersion.title = appBuildUrl.includes("/releases/") ? "打开对应 Release" : "打开对应 commit";
  }
  els.appVersion.hidden = false;
}
if (els.appBuildInfo && appBuildTime && appBuildTime !== "__BUILD_TIME__") {
  els.appBuildInfo.textContent = `构建时间：${formatBuildTime(appBuildTime)}`;
  els.appBuildInfo.hidden = false;
}

/* ---------- initial state ---------- */
if (!window.__vocalBootFailed) {
  setStatus("loading", "正在加载模型…", "准备模型组件…", { indeterminate: true });
}
void refreshModelCacheSize();
updateTtsParamLabels();
updateTransposeUI();
updateControls();
log("开始初始化模型");
if (typeof window.__vocalBootMarkReady === "function") window.__vocalBootMarkReady();
