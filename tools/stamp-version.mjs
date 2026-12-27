#!/usr/bin/env node
// Single source of truth for build version metadata.
// Resolves version/tag/commit from GitHub Actions env or local git, then writes:
//   <dir>/VERSION        (version, tag, commit, built_at)
//   <dir>/index.html     (meta[name="app-version"] content)
//   <dir>/sw.js          (SHELL_VERSION cache name)
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO_URL = "https://github.com/NewComer00/vocal-project-web";

function gitValue(repoDir, args) {
  try {
    return execFileSync("git", ["-C", repoDir, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

export function resolveVersionInfo({ env = process.env, repoDir = repoRoot } = {}) {
  let refType = String(env.GITHUB_REF_TYPE || "").trim();
  let refName = String(env.GITHUB_REF_NAME || "").trim();
  let commit = String(env.GITHUB_SHA || "").trim();
  if (!commit) commit = gitValue(repoDir, ["rev-parse", "HEAD"]);
  if (!refType || !refName) {
    const branch = gitValue(repoDir, ["symbolic-ref", "-q", "--short", "HEAD"]);
    const exactTag = gitValue(repoDir, ["describe", "--tags", "--exact-match"]);
    if (exactTag) {
      refType = "tag";
      refName = exactTag;
    } else if (branch) {
      refType = "branch";
      refName = branch;
    }
  }
  const shortCommit = commit ? commit.slice(0, 7) : "";
  const isTag = refType === "tag" && Boolean(refName);
  const tag = isTag ? refName : "";
  const version = tag ? tag.replace(/^v/, "") : (shortCommit ? `snapshot-${shortCommit}` : "dev");
  let display;
  if (tag) display = shortCommit ? `${tag} (${shortCommit})` : tag;
  else if (refName && shortCommit) display = `${refName}@${shortCommit}`;
  else display = version;
  let url = "";
  if (tag) url = `${REPO_URL}/releases/tag/${encodeURIComponent(tag)}`;
  else if (commit) url = `${REPO_URL}/commit/${commit}`;
  return { version, tag, commit, shortCommit, display, builtAt: new Date().toISOString(), url };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function stampDirectory(dir, { info = resolveVersionInfo() } = {}) {
  const target = path.resolve(dir);
  if (!fs.existsSync(target)) throw new Error(`stamp target missing: ${target}`);

  fs.writeFileSync(path.join(target, "VERSION"), [
    `version=${info.version}`,
    `tag=${info.tag}`,
    `commit=${info.commit}`,
    `built_at=${info.builtAt}`,
    "",
  ].join("\n"));

  const indexPath = path.join(target, "index.html");
  if (!fs.existsSync(indexPath)) throw new Error(`missing index.html in ${target}`);
  const html = fs.readFileSync(indexPath, "utf8");
  const metaValues = {
    "app-version": info.display,
    "app-build-time": info.builtAt,
    "app-build-url": info.url,
  };
  let stampedHtml = html;
  for (const [name, value] of Object.entries(metaValues)) {
    const metaRe = new RegExp(`(<meta name="${name}" content=")[^"]*(" \\/>)`);
    if (!metaRe.test(stampedHtml)) throw new Error(`index.html missing ${name} meta`);
    stampedHtml = stampedHtml.replace(metaRe, `$1${escapeHtml(value)}$2`);
  }
  fs.writeFileSync(indexPath, stampedHtml);

  const swPath = path.join(target, "sw.js");
  if (!fs.existsSync(swPath)) throw new Error(`missing sw.js in ${target}`);
  const sw = fs.readFileSync(swPath, "utf8");
  const swRe = /const SHELL_VERSION = "[^"]*";/;
  if (!swRe.test(sw)) throw new Error("sw.js missing SHELL_VERSION");
  const safeVersion = String(info.version).replace(/[^A-Za-z0-9._-]/g, "-");
  fs.writeFileSync(swPath, sw.replace(swRe, `const SHELL_VERSION = "vocal-shell-${safeVersion}";`));

  return info;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const target = path.resolve(process.argv[2] || "dist");
  const info = stampDirectory(target);
  console.log(`Stamped ${target}: ${info.display} (SHELL_VERSION=vocal-shell-${info.version})`);
}
