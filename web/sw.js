// Offline app-shell cache for vocal-project-web (PWA).
// Model/WASM binaries are cached separately by the worker in Cache Storage;
// this service worker keeps the static app shell, vendor JS and demo audio
// available offline, and injects COOP/COEP so 4-thread WASM works on GitHub Pages.

const SHELL_VERSION = "vocal-shell-v23";
const SHELL_CACHE = SHELL_VERSION;
const SHELL_FILES = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./js/app.js",
  "./js/asset_config.js",
  "./js/worker.js",
  "./js/align.js",
  "./js/game.js",
  "./js/game_notes.js",
  "./js/game_retune.js",
  "./js/range_download.js",
  "./js/pitch_shift.js",
  "./js/vocaloid_phonemes.js",
  "./js/project.js",
  "./js/refine.js",
  "./js/exporters.js",
  "./js/tts.js",
  "./js/pinyin_dict.js",
  "./vendor/ort/ort.mjs",
  "./vendor/ort/ort-wasm-simd-threaded.mjs",
  "./vendor/wasm/wasm.js",
  "./models/pinyin/pinyin_vocab.json",
  "./models/game/config.json",
  "./demo/abstract_1.mp3",
  "./demo/abstract_2.mp3",
  "./demo/abstract_3.mp3",
  "./demo/abstract_4.mp3",
  "./demo/abstract_5.mp3",
  "./demo/vocal_mingtian.mp3",
  "./demo/vocal_molihua.mp3",
  "./demo/vocal_songbie.mp3",
  "./demo/jingyesi_female.mp3",
  "./demo/chunxiao_female.mp3",
  "./demo/xiangsi_male.mp3",
  "./demo/dengguanquelou_male.mp3",
];
// Small optional files that may not exist in older/remote deployments.
const OPTIONAL_SHELL_FILES = [
  "./vendor/pinyin-pro/index.js",
];
const SW_URL = new URL("./sw.js", self.location.href).href;
const SHELL_INDEX_URL = new URL("./index.html", self.location.href).href;
const SHELL_ROOT_URL = new URL("./", self.location.href).href;

function absoluteShellUrl(path) {
  return new URL(path, self.location.href).href;
}

function withIsolationHeaders(response) {
  if (!response) return response;
  const headers = new Headers(response.headers);
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Embedder-Policy", "require-corp");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(SHELL_FILES.map(absoluteShellUrl));
    await Promise.all(OPTIONAL_SHELL_FILES.map(async (path) => {
      try {
        await cache.add(absoluteShellUrl(path));
      } catch { /* optional: absent in non-bundled deployments */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => (
      key.startsWith("vocal-shell-") && key !== SHELL_CACHE ? caches.delete(key) : Promise.resolve(false)
    )));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.href === SW_URL) return;
  if (url.pathname.endsWith(".onnx") || url.pathname.endsWith(".wasm")) return;
  if (request.headers.has("range")) return;
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const cached = await cache.match(request, { ignoreVary: true });
    if (cached) return withIsolationHeaders(cached);
    if (request.mode === "navigate") {
      const shell = await cache.match(SHELL_INDEX_URL, { ignoreVary: true })
        ?? await cache.match(SHELL_ROOT_URL, { ignoreVary: true });
      if (shell) return withIsolationHeaders(shell);
    }
    try {
      const response = await fetch(request);
      if (response && response.ok) {
        await cache.put(request, response.clone()).catch(() => {});
      }
      return withIsolationHeaders(response);
    } catch (error) {
      if (request.mode === "navigate") {
        const shell = await cache.match(SHELL_INDEX_URL, { ignoreVary: true })
          ?? await cache.match(SHELL_ROOT_URL, { ignoreVary: true });
        if (shell) return withIsolationHeaders(shell);
      }
      throw error;
    }
  })());
});
