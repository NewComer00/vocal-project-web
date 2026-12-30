import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const worker = read("web/js/worker.js");
const app = read("web/js/app.js");
const sw = read("web/sw.js");
const assetConfig = read("web/js/asset_config.js");
const buildScript = read("tools/build-static.mjs");
const workflow = read(".github/workflows/release-static.yml");
const deployWorkflow = read(".github/workflows/deploy-pages.yml");
const indexHtml = read("web/index.html");
const manifest = JSON.parse(read("tools/static-assets.json"));

test("source tree defaults to remote asset mode", () => {
  assert.match(assetConfig, /export const ASSET_MODE = "remote";/);
  assert.match(worker, /import \{ ASSET_MODE \} from "\.\/asset_config\.js";/);
  assert.match(app, /import \{ ASSET_MODE \} from "\.\/asset_config\.js";/);
  assert.match(app, /if \(ASSET_MODE === "local"\) \{[\s\S]*?\.corner-hf-mirror/);
  assert.match(worker, /if \(ASSET_MODE !== "local"\) log\(`HF 镜像模式/);
});

test("worker switches candidate policy by build-time mode without local 404 probing in remote mode", () => {
  assert.match(worker, /if \(ASSET_MODE === "local"\) \{[\s\S]*?if \(!localCandidate\) throw new Error\(`静态模式缺少本地资源路径：\$\{id\}`\);[\s\S]*?yield localCandidate;[\s\S]*?return;/);
  assert.match(worker, /if \(!getCandidates\) \{\n\s*if \(localCandidate\) yield localCandidate;\n\s*return;\n\s*\}/);
  assert.match(worker, /const remote = typeof getCandidates === "function" \? await getCandidates\(\) : \(getCandidates \|\| \[\]\);\n\s*for \(const candidate of remote \|\| \[\]\) yield candidate;/);
  assert.doesNotMatch(worker, /if \(localCandidate\) yield localCandidate;\n\s*const remote/);
  assert.doesNotMatch(worker, /未找到本地文件，回退远程源/);
});

test("static asset manifest covers all remote runtime assets and matches worker constants", () => {
  assert.equal(manifest.version, 1);
  assert.equal(manifest.assets.length, 9);
  const seen = new Set();
  for (const asset of manifest.assets) {
    assert.ok(asset.localPath && !asset.localPath.startsWith("/") && !asset.localPath.includes(".."), asset.localPath);
    assert.ok(!seen.has(asset.localPath), `duplicate localPath ${asset.localPath}`);
    seen.add(asset.localPath);
    assert.ok(Number.isInteger(asset.size) && asset.size > 0, `${asset.localPath} size`);
    assert.match(asset.sha256, /^[0-9a-f]{64}$/, `${asset.localPath} sha256`);
    assert.ok(Array.isArray(asset.urls) && asset.urls.length > 0, `${asset.localPath} urls`);
    for (const url of asset.urls) assert.match(url, /^https:\/\//);
    assert.ok(worker.includes(`"../${asset.localPath}"`), `worker missing localPath "../${asset.localPath}"`);
    assert.ok(worker.includes(String(asset.size)), `worker missing size ${asset.size} for ${asset.localPath}`);
    assert.ok(worker.includes(asset.sha256), `worker missing sha256 for ${asset.localPath}`);
  }
  const byId = Object.fromEntries(manifest.assets.map((a) => [a.id, a]));
  assert.ok(byId["vendor/ort/ort-wasm-simd-threaded.wasm"].urls.includes("https://registry.npmmirror.com/onnxruntime-web/1.31.1/files/dist/ort-wasm-simd-threaded.wasm"));
  assert.ok(byId["vendor/pinyin-pro/index.js"].urls.includes("https://registry.npmmirror.com/pinyin-pro/3.29.5/files/dist/index.js"));
  assert.ok(byId["swift-f0/model.onnx"].urls.includes("https://gh-proxy.com/https://raw.githubusercontent.com/lars76/swift-f0/v0.1.2/swift_f0/model.onnx"));
  assert.ok(worker.includes("https://registry.npmmirror.com/onnxruntime-web/1.31.1/files/dist/ort-wasm-simd-threaded.wasm"));
  assert.ok(worker.includes("https://gh-proxy.com/https://raw.githubusercontent.com/lars76/swift-f0/v0.1.2/swift_f0/model.onnx"));
});

test("build script stages static assets, verifies hashes, and switches mode to local", () => {
  assert.match(buildScript, /tools\/static-assets\.json/);
  assert.match(buildScript, /fs\.cpSync\(path\.join\(root, "web"\), outDir, \{ recursive: true \}\)/);
  assert.match(buildScript, /crypto\.createHash\("sha256"\)/);
  assert.match(buildScript, /verifyAsset/);
  assert.match(buildScript, /--cache/);
  assert.match(buildScript, /export const ASSET_MODE = \\"local\\";/);
  assert.match(buildScript, /final verification failed/);
  assert.match(buildScript, /import \{ stampDirectory \} from "\.\/stamp-version\.mjs";/);
  assert.match(buildScript, /stampDirectory\(outDir\)/);
});

test("release workflow builds static zip and uploads artifact and tag release asset", () => {
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /tags:\s*\n\s*-\s*"v\*"/);
  assert.match(workflow, /node --test/);
  assert.match(workflow, /node tools\/build-static\.mjs --out dist/);
  assert.match(workflow, /ZIP="vocal-project-web-static\.zip"/);
  assert.match(workflow, /VERSION=\$\(sed -n 's\/\^version=\/\/p' dist\/VERSION\)/);
  assert.doesNotMatch(workflow, /cat > dist\/VERSION/);
  assert.match(workflow, /zip -r/);
  assert.match(workflow, /sha256sum "\$\{ZIP\}" > SHA256SUMS/);
  assert.match(workflow, /actions\/upload-artifact@v4/);
  assert.match(workflow, /if: github\.ref_type == 'tag'/);
  assert.match(workflow, /gh release upload "\$GITHUB_REF_NAME" vocal-project-web-static\.zip SHA256SUMS --clobber/);
  assert.doesNotMatch(workflow, /vocal-project-web-static-\$\{VERSION\}\.zip/);
  assert.match(deployWorkflow, /node tools\/stamp-version\.mjs web/);
});

test("page reads injected version/build meta and exposes clickable footer and help panel info", () => {
  assert.match(indexHtml, /<meta name="app-version" content="__APP_VERSION__" \/>/);
  assert.match(indexHtml, /<meta name="app-build-time" content="__BUILD_TIME__" \/>/);
  assert.match(indexHtml, /<meta name="app-build-url" content="__BUILD_URL__" \/>/);
  assert.match(indexHtml, /<a id="app-version" class="footer-cache-size app-version-link"[^>]*hidden><\/a>/);
  assert.match(indexHtml, /<p id="app-build-info" class="info-build-info" hidden><\/p>/);
  assert.match(app, /function metaContent\(name\)/);
  assert.match(app, /const appVersionText = metaContent\("app-version"\);/);
  assert.match(app, /const appBuildUrl = metaContent\("app-build-url"\);/);
  assert.match(app, /const appBuildTime = metaContent\("app-build-time"\);/);
  assert.match(app, /els\.appVersion\.textContent = `版本 \$\{appVersionText\}`/);
  assert.match(app, /els\.appVersion\.href = appBuildUrl/);
  assert.match(app, /els\.appBuildInfo\.textContent = `构建时间：\$\{formatBuildTime\(appBuildTime\)\}`/);
  assert.doesNotMatch(app, /fetch\([^)]*VERSION/);
});

test("service worker caches asset_config and pinyin-pro, but skips large/range model requests", () => {
  assert.match(sw, /"\.\/js\/asset_config\.js"/);
  assert.match(sw, /const OPTIONAL_SHELL_FILES = \[\s*"\.\/vendor\/pinyin-pro\/index\.js",\s*\];/);
  assert.match(sw, /url\.pathname\.endsWith\("\.onnx"\) \|\| url\.pathname\.endsWith\("\.wasm"\)\) return;/);
  assert.match(sw, /if \(request\.headers\.has\("range"\)\) return;/);
});
