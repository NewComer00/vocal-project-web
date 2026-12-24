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
  assert.match(html, /id="clear-model-cache"/);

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
