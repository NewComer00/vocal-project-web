import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveVersionInfo, stampDirectory } from "../tools/stamp-version.mjs";

function makeTarget() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-stamp-"));
  fs.writeFileSync(path.join(dir, "index.html"), [
    "<!doctype html>",
    '<meta name="app-version" content="__APP_VERSION__" />',
    '<meta name="app-build-time" content="__BUILD_TIME__" />',
    '<meta name="app-build-url" content="__BUILD_URL__" />',
    "<body></body>",
    "",
  ].join("\n"));
  fs.writeFileSync(path.join(dir, "sw.js"), [
    'const SHELL_VERSION = "vocal-shell-v22";',
    "self.addEventListener('install', () => {});",
    "",
  ].join("\n"));
  return dir;
}

function readVersionFile(dir) {
  const lines = fs.readFileSync(path.join(dir, "VERSION"), "utf8").trim().split("\n");
  return Object.fromEntries(lines.map((line) => {
    const index = line.indexOf("=");
    return [line.slice(0, index), line.slice(index + 1)];
  }));
}

test("stampDirectory derives tag version, VERSION file, page meta, and SW cache from one source", () => {
  const dir = makeTarget();
  try {
    const commit = "abcdef1234567890abcdef1234567890abcdef12";
    const info = resolveVersionInfo({
      env: { GITHUB_REF_TYPE: "tag", GITHUB_REF_NAME: "v1.2.3", GITHUB_SHA: commit },
      repoDir: dir,
    });
    assert.equal(info.version, "1.2.3");
    assert.equal(info.tag, "v1.2.3");
    assert.equal(info.commit, commit);
    assert.equal(info.display, "v1.2.3 (abcdef1)");
    assert.equal(info.url, "https://github.com/NewComer00/vocal-project-web/releases/tag/v1.2.3");

    const stamped = stampDirectory(dir, { info });
    assert.equal(stamped.display, info.display);
    const fields = readVersionFile(dir);
    assert.equal(fields.version, "1.2.3");
    assert.equal(fields.tag, "v1.2.3");
    assert.equal(fields.commit, commit);
    assert.match(fields.built_at, /^\d{4}-\d{2}-\d{2}T/);

    const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
    assert.match(html, /<meta name="app-version" content="v1\.2\.3 \(abcdef1\)" \/>/);
    assert.match(html, new RegExp(`<meta name="app-build-time" content="${info.builtAt}" \\/>`));
    assert.match(html, /<meta name="app-build-url" content="https:\/\/github\.com\/NewComer00\/vocal-project-web\/releases\/tag\/v1\.2\.3" \/>/);
    assert.doesNotMatch(html, /__APP_VERSION__|__BUILD_TIME__|__BUILD_URL__/);

    const sw = fs.readFileSync(path.join(dir, "sw.js"), "utf8");
    assert.match(sw, /const SHELL_VERSION = "vocal-shell-1\.2\.3";/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("stampDirectory handles branch snapshots and falls back to dev without git metadata", () => {
  const dir = makeTarget();
  try {
    const commit = "fedcba9876543210fedcba9876543210fedcba98";
    const branchInfo = resolveVersionInfo({
      env: { GITHUB_REF_TYPE: "branch", GITHUB_REF_NAME: "main", GITHUB_SHA: commit },
      repoDir: dir,
    });
    assert.equal(branchInfo.version, "snapshot-fedcba9");
    assert.equal(branchInfo.tag, "");
    assert.equal(branchInfo.display, "main@fedcba9");
    assert.equal(branchInfo.url, "https://github.com/NewComer00/vocal-project-web/commit/fedcba9876543210fedcba9876543210fedcba98");
    stampDirectory(dir, { info: branchInfo });
    let fields = readVersionFile(dir);
    assert.equal(fields.version, "snapshot-fedcba9");
    assert.equal(fields.tag, "");
    const branchHtml = fs.readFileSync(path.join(dir, "index.html"), "utf8");
    assert.match(branchHtml, /content="main@fedcba9"/);
    assert.match(branchHtml, /<meta name="app-build-url" content="https:\/\/github\.com\/NewComer00\/vocal-project-web\/commit\/fedcba9876543210fedcba9876543210fedcba98" \/>/);
    assert.match(fs.readFileSync(path.join(dir, "sw.js"), "utf8"), /"vocal-shell-snapshot-fedcba9"/);

    // Stamping is idempotent and can refresh an already stamped directory.
    const tagInfo = resolveVersionInfo({
      env: { GITHUB_REF_TYPE: "tag", GITHUB_REF_NAME: "v2.0.0", GITHUB_SHA: commit },
      repoDir: dir,
    });
    stampDirectory(dir, { info: tagInfo });
    fields = readVersionFile(dir);
    assert.equal(fields.version, "2.0.0");
    assert.match(fs.readFileSync(path.join(dir, "index.html"), "utf8"), /content="v2\.0\.0 \(fedcba9\)"/);
    assert.match(fs.readFileSync(path.join(dir, "sw.js"), "utf8"), /"vocal-shell-2\.0\.0"/);

    const devInfo = resolveVersionInfo({ env: {}, repoDir: dir });
    assert.equal(devInfo.version, "dev");
    assert.equal(devInfo.tag, "");
    assert.equal(devInfo.display, "dev");
    assert.equal(devInfo.url, "");
    stampDirectory(dir, { info: devInfo });
    assert.match(fs.readFileSync(path.join(dir, "index.html"), "utf8"), /content="dev"/);
    assert.match(fs.readFileSync(path.join(dir, "index.html"), "utf8"), /<meta name="app-build-url" content="" \/>/);
    assert.match(fs.readFileSync(path.join(dir, "sw.js"), "utf8"), /"vocal-shell-dev"/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("stampDirectory fails fast when required version placeholders are missing", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-stamp-bad-"));
  try {
    fs.writeFileSync(path.join(dir, "index.html"), "<html></html>");
    fs.writeFileSync(path.join(dir, "sw.js"), 'const SHELL_VERSION = "vocal-shell-v22";');
    const info = { version: "1.0.0", tag: "v1.0.0", commit: "abc", display: "v1.0.0" };
    assert.throws(() => stampDirectory(dir, { info }), /app-version meta/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
