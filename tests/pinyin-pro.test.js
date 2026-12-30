import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../web");

test("pinyin-pro is fetched dynamically from CDN with integrity and cached", () => {
  const worker = fs.readFileSync(path.join(webDir, "js/worker.js"), "utf8");
  const app = fs.readFileSync(path.join(webDir, "js/app.js"), "utf8");
  assert.match(worker, /const PINYIN_PRO_SIZE = 325698;/);
  assert.match(worker, /const PINYIN_PRO_SHA256 = "a488173470768ace074c3c4fffbb880e83523b3aa9598a8147c930e7f2d5c7dc";/);
  const cdnUrls = [
    "https://cdn.jsdelivr.net/npm/pinyin-pro@3.29.5/dist/index.js",
    "https://registry.npmmirror.com/pinyin-pro/3.29.5/files/dist/index.js",
    "https://fastly.jsdelivr.net/npm/pinyin-pro@3.29.5/dist/index.js",
    "https://gcore.jsdelivr.net/npm/pinyin-pro@3.29.5/dist/index.js",
    "https://unpkg.com/pinyin-pro@3.29.5/dist/index.js",
  ];
  for (const url of cdnUrls) assert.ok(worker.includes(url), `worker missing ${url}`);
  assert.match(worker, /type === "load-pinyin-pro"/);
  assert.match(worker, /id: "vendor\/pinyin-pro\/index\.js"/);
  assert.match(worker, /label: "pinyin-pro"/);
  assert.match(worker, /getCandidates: PINYIN_PRO_CDN_CANDIDATES/);
  assert.match(app, /type: "load-pinyin-pro"/);
  assert.match(app, /new Blob\(\[bytes/);
  assert.match(app, /applyContextualReadingOverrides/);
  assert.match(app, /readings: applyContextualReadingOverrides\(text, readings\)/);
  assert.ok(!fs.existsSync(path.join(webDir, "vendor/pinyin-pro/index.js")), "pinyin-pro must not be vendored");
  const license = fs.readFileSync(path.join(webDir, "licenses/pinyin-pro-LICENSE.txt"), "utf8");
  assert.match(license, /MIT License/);
  assert.match(license, /Copyright \(c\) 2022-present zh-lx/);
});
