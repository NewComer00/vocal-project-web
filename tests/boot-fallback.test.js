import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../web");
const html = fs.readFileSync(path.join(webDir, "index.html"), "utf8");
const appJs = fs.readFileSync(path.join(webDir, "js/app.js"), "utf8");

function extractInlineBootScript() {
  const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(matches.length >= 1, "inline boot script not found");
  return matches[matches.length - 1][1];
}
const inlineScript = extractInlineBootScript();

function makeElement(textContent = "") {
  return { hidden: false, textContent, className: "", style: {} };
}

function runInlineScript({ supportsModule = true, workerFactory } = {}) {
  const elements = {
    "status-badge": makeElement("加载中"),
    "status-dot": makeElement(),
    "status-title": makeElement("正在加载模型…"),
    "status-detail": makeElement(),
    "status-error": makeElement(),
    "status-progress-wrap": makeElement(),
    "status-progress-bar": makeElement(),
  };
  elements["status-detail"].hidden = true;
  elements["status-error"].hidden = true;
  elements["status-progress-wrap"].hidden = true;

  const windowObj = {};
  const timeouts = [];
  const clearedTimeouts = [];
  const workers = [];
  let nextTimerId = 1;

  const sandbox = {
    window: windowObj,
    document: {
      getElementById(id) {
        return elements[id] || null;
      },
    },
    HTMLScriptElement: {
      prototype: supportsModule ? { noModule: null } : {},
    },
    Blob: function Blob() {},
    URL: {
      createObjectURL() {
        return "blob:test-probe";
      },
      revokeObjectURL() {},
    },
    Worker: function Worker() {
      if (workerFactory) return workerFactory(this, ...arguments);
      const worker = this;
      workers.push(worker);
      worker.terminate = () => {};
    },
    setTimeout(fn, ms) {
      const id = nextTimerId++;
      timeouts.push({ id, fn, ms });
      return id;
    },
    clearTimeout(id) {
      clearedTimeouts.push(id);
    },
  };

  vm.runInNewContext(inlineScript, sandbox, { filename: "inline-boot.js" });
  return { elements, window: windowObj, timeouts, clearedTimeouts, workers };
}

test("inline boot script checks ES module support and explains unsupported browsers", () => {
  const { elements, window, timeouts } = runInlineScript({ supportsModule: false });
  assert.equal(window.__vocalBootFailed, true);
  assert.equal(elements["status-title"].textContent, "浏览器版本过低");
  assert.equal(elements["status-badge"].textContent, "错误");
  assert.equal(elements["status-badge"].className, "status-badge error");
  assert.equal(elements["status-dot"].className, "dot error");
  assert.equal(elements["status-error"].hidden, false);
  assert.match(elements["status-error"].textContent, /不支持 ES Module/);
  assert.equal(elements["status-progress-wrap"].hidden, true);
  assert.equal(timeouts.length, 0, "watchdog should not start when module support is missing");
});

test("inline boot script prompts when module worker creation throws", () => {
  const { elements, window, timeouts, clearedTimeouts } = runInlineScript({
    supportsModule: true,
    workerFactory() {
      throw new TypeError("Worker module option unsupported");
    },
  });
  assert.equal(window.__vocalBootFailed, true);
  assert.equal(elements["status-title"].textContent, "浏览器版本过低");
  assert.match(elements["status-error"].textContent, /不支持 Module Worker/);
  assert.equal(elements["status-progress-wrap"].hidden, true);
  const bootTimer = timeouts.find((timer) => timer.ms === 15000);
  assert.ok(bootTimer, "watchdog timer should have been scheduled");
  assert.ok(clearedTimeouts.includes(bootTimer.id), "failure should clear watchdog timer");
});

test("inline boot script prompts when module worker probe fails", () => {
  const { elements, window, timeouts, clearedTimeouts, workers } = runInlineScript({
    supportsModule: true,
  });
  const probe = workers[0];
  assert.ok(probe, "module worker probe should be created");
  probe.onerror();
  assert.equal(window.__vocalBootFailed, true);
  assert.equal(elements["status-title"].textContent, "浏览器版本过低");
  assert.match(elements["status-error"].textContent, /不支持 Module Worker/);
  const bootTimer = timeouts.find((timer) => timer.ms === 15000);
  assert.ok(bootTimer, "watchdog timer should have been scheduled");
  assert.ok(clearedTimeouts.includes(bootTimer.id), "probe failure should clear watchdog timer");
});

test("watchdog shows a gentle slow-network hint after 15s and clears when app boots", () => {
  const { elements, window, timeouts, clearedTimeouts, workers } = runInlineScript({
    supportsModule: true,
  });
  workers[0].onmessage();
  assert.ok(!window.__vocalBootFailed, "successful probe must not mark boot as failed");

  const bootTimer = timeouts.find((timer) => timer.ms === 15000);
  const probeTimer = timeouts.find((timer) => timer.ms === 10000);
  assert.ok(bootTimer, "15s watchdog should be scheduled");
  assert.ok(probeTimer, "10s module worker probe timeout should be scheduled");
  assert.ok(clearedTimeouts.includes(probeTimer.id), "successful probe should clear its timeout");

  bootTimer.fn();
  assert.equal(window.__vocalBootTimedOut, true);
  assert.equal(elements["status-title"].textContent, "仍在加载应用…");
  assert.equal(elements["status-badge"].textContent, "加载中");
  assert.equal(elements["status-badge"].className, "status-badge busy");
  assert.equal(elements["status-dot"].className, "dot busy");
  assert.equal(elements["status-error"].hidden, true);
  assert.equal(elements["status-detail"].hidden, false);
  assert.match(elements["status-detail"].className, /status-warning/);
  assert.match(elements["status-detail"].textContent, /仍在继续加载中/);
  assert.match(elements["status-detail"].textContent, /下次打开会更快/);
  assert.equal(elements["status-progress-wrap"].hidden, false);
  assert.equal(elements["status-progress-bar"].style.opacity, "0.45");

  window.__vocalBootMarkReady();
  assert.equal(window.__vocalBooted, true);
  assert.ok(clearedTimeouts.includes(bootTimer.id), "app boot should clear watchdog timer");
});

test("watchdog does not overwrite booted or already-failed status", () => {
  const readyRun = runInlineScript({ supportsModule: true });
  readyRun.workers[0].onmessage();
  const readyTimer = readyRun.timeouts.find((timer) => timer.ms === 15000);
  readyRun.window.__vocalBootMarkReady();
  readyTimer.fn();
  assert.equal(readyRun.elements["status-title"].textContent, "正在加载模型…");
  assert.ok(!readyRun.window.__vocalBootTimedOut);

  const failedRun = runInlineScript({ supportsModule: true });
  failedRun.workers[0].onerror();
  const failedTimer = failedRun.timeouts.find((timer) => timer.ms === 15000);
  failedTimer.fn();
  assert.equal(failedRun.elements["status-title"].textContent, "浏览器版本过低");
  assert.ok(!failedRun.window.__vocalBootTimedOut);
});

test("app.js integrates boot fallback and watchdog cleanup", () => {
  assert.match(appJs, /function showBrowserUnsupported\(/);
  assert.match(appJs, /window\.__vocalBootFail/);
  assert.match(appJs, /function createDummyWorker\(/);
  assert.match(appJs, /try\s*\{\s*worker = new Worker\(new URL\("\.\/worker\.js", import\.meta\.url\), \{ type: "module" \}\);/);
  assert.match(appJs, /if \(window\.__vocalBootFailed\) \{/);
  assert.match(appJs, /if \(window\.__vocalBootFailed\) return;/);
  assert.match(appJs, /window\.__vocalBootMarkReady\(\)/);
});
