import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../web");

test("PWA manifest, icons, install button and service worker shell are consistent", () => {
  const html = fs.readFileSync(path.join(webDir, "index.html"), "utf8");
  assert.match(html, /rel="manifest" href="\.\/manifest\.webmanifest"/);
  assert.match(html, /id="install-app"/);
  assert.match(html, /id="install-help"[^>]*>这是什么？<\/button>/);
  assert.match(html, /id="clear-model-cache"/);
  assert.match(html, /id="download-vocaloid"/);
  assert.match(html, /id="vocaloid-export-modal"[^>]*hidden/);
  assert.match(html, /id="download-vpr"/);
  assert.match(html, /id="download-vsqx"/);
  assert.match(html, /id="download-vpr" class="btn primary" type="button">VPR 工程<\/button>/);
  assert.match(html, /id="download-vsqx" class="btn primary" type="button">VSQX 工程<\/button>/);
  assert.match(html, /适用于 VOCALOID 5 及以上，音高线更忠实/);
  assert.match(html, /适用于 VOCALOID 4 及以上，兼容性更好/);
  assert.match(html, /id="clear-cache-modal"[^>]*hidden role="dialog"/);
  assert.match(html, /id="clear-cache-cancel"/);
  assert.match(html, /id="clear-cache-confirm"/);
  assert.match(html, /aria-label="抽象梗"/);
  assert.match(html, /data-demo="abstract1"/);
  assert.match(html, /aria-label="人声曲"/);
  assert.match(html, /data-demo="mingtian"/);
  assert.match(html, /data-demo="molihua"/);
  assert.match(html, /data-demo="songbie"/);
  assert.equal((html.match(/class="badge-row"/g) || []).length, 2);
  assert.match(html, /<span class="badge">OpenUtau<\/span>/);
  assert.match(html, /<span class="badge">X Studio<\/span>/);
  assert.match(html, /<span class="badge">SynthV 2<\/span>/);
  assert.match(html, /<span class="badge">VOCALOID<\/span>/);
  assert.doesNotMatch(html, /OpenUtau · X Studio · SynthV 2 · VOCALOID<\/span>/);
  assert.equal((html.match(/class="edge-case-art"/g) || []).length, 8);
  assert.match(html, /id="edge-install-help"/);
  assert.match(html, /id="android-firefox-help"/);
  assert.match(html, /示例一：Windows 系统 Edge 浏览器/);
  assert.match(html, /示例二：Android 系统 Firefox 浏览器/);
  assert.match(html, /三个点 → 更多 → 添加应用到主屏幕 → 长按然后拖动图标/);
  assert.match(html, /edge-case-step">04<\/span>长按然后拖动图标/);
  assert.match(html, /不是点击“添加”.*按住应用图标不松手/);
  assert.match(html, /firefox-result-card/);
  assert.match(html, /role="tablist"/);
  assert.equal((html.match(/data-info-tab="/g) || []).length, 3);
  assert.equal((html.match(/data-info-panel="/g) || []).length, 3);
  assert.match(html, /data-info-tab="flow"/);
  assert.match(html, /data-info-tab="install"/);
  assert.match(html, /data-info-tab="licenses"/);
  assert.match(html, /<span class="info-tab-num">02<\/span>安装为本地应用/);
  const installPanel = html.slice(html.indexOf('id="info-panel-install"'), html.indexOf('id="info-panel-licenses"'));
  assert.match(installPanel, /id="edge-install-help"/);
  assert.match(installPanel, /id="android-firefox-help"/);
  const appJs = fs.readFileSync(path.join(webDir, "js/app.js"), "utf8");
  assert.match(appJs, /openInfoModal\(\{ tab: "install", sectionId: "edge-install-help" \}\)/);
  assert.match(appJs, /els\.clearModelCache\.addEventListener\("click", openClearCacheConfirm\)/);
  assert.match(appJs, /function openClearCacheConfirm\(/);
  assert.match(appJs, /import \{.*irToVocaloidVpr.*\} from "\.\/exporters\.js"/);
  assert.match(appJs, /function openVocaloidExportModal\(/);
  assert.match(appJs, /els\.downloadVpr\.addEventListener\("click"/);
  assert.match(appJs, /MFCC 转折与音符核起点/);
  assert.match(appJs, /孤独地转.*de.*地上.*di/);
  assert.match(appJs, /单调动态规划按起点、音符中心与区间误差分组/);
  assert.match(html, /PinyinASR · CTC \+ RMS\/MFCC/);
  assert.match(appJs, /role=\\"tab\\"\]\[data-info-tab\]/);

  const manifest = JSON.parse(fs.readFileSync(path.join(webDir, "manifest.webmanifest"), "utf8"));
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.scope, "./");
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);
  for (const icon of manifest.icons) {
    const iconPath = path.join(webDir, icon.src);
    assert.ok(fs.existsSync(iconPath), `missing icon ${icon.src}`);
    const bytes = fs.readFileSync(iconPath);
    assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    const [w, h] = icon.sizes.split("x").map(Number);
    assert.equal(bytes.readUInt32BE(16), w);
    assert.equal(bytes.readUInt32BE(20), h);
  }

  const sw = fs.readFileSync(path.join(webDir, "sw.js"), "utf8");
  assert.match(sw, /Cross-Origin-Opener-Policy/);
  assert.match(sw, /Cross-Origin-Embedder-Policy/);
  const match = sw.match(/const SHELL_FILES = \[([\s\S]*?)\];/);
  assert.ok(match, "SHELL_FILES array not found");
  const files = [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(files.length >= 28);
  for (const rel of files) {
    assert.ok(rel.startsWith("./"), `shell path must be relative: ${rel}`);
    const filePath = rel === "./" ? path.join(webDir, "index.html") : path.join(webDir, rel);
    assert.ok(fs.existsSync(filePath), `missing precached shell file: ${rel}`);
  }
  for (const required of ["./js/app.js", "./js/worker.js", "./js/pinyin_dict.js", "./vendor/ort/ort.mjs", "./vendor/wasm/wasm.js", "./demo/jingyesi_female.mp3"]) {
    assert.ok(files.includes(required), `SHELL_FILES missing ${required}`);
  }
});
