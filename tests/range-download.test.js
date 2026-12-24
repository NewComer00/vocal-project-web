import test from "node:test";
import assert from "node:assert/strict";
import {
  parseContentRange,
  probeRangeOrFullResponse,
  downloadRangeBytes,
} from "../web/js/range_download.js";

test("parseContentRange parses valid ranges and rejects malformed values", () => {
  assert.deepEqual(parseContentRange("bytes 0-1023/9011966"), {
    start: 0,
    end: 1023,
    total: 9011966,
  });
  assert.deepEqual(parseContentRange("bytes 10-19/*"), { start: 10, end: 19, total: null });
  assert.equal(parseContentRange("bytes 10-5/100"), null);
  assert.equal(parseContentRange("bytes 0-10/0"), null);
  assert.equal(parseContentRange("bytes 0-100/100"), null);
  assert.equal(parseContentRange("items 0-1/2"), null);
  assert.equal(parseContentRange(""), null);
});

test("probeRangeOrFullResponse identifies supported Range, full 200, and unsupported 206", async () => {
  const calls = [];
  const size = 9_011_966;
  const supported = await probeRangeOrFullResponse("https://example.test/model", size, {
    fetchImpl: async (url, init) => {
      calls.push({ url, range: new Headers(init.headers).get("range") });
      return new Response(new Uint8Array(1024), {
        status: 206,
        headers: { "content-range": `bytes 0-1023/${size}`, "content-length": "1024" },
      });
    },
  });
  assert.equal(supported.kind, "supported");
  assert.equal(calls[0].range, "bytes=0-1023");

  const fullResponse = new Response("full", { status: 200 });
  const full = await probeRangeOrFullResponse("https://example.test/model", size, {
    fetchImpl: async () => fullResponse,
  });
  assert.equal(full.kind, "full");
  assert.equal(full.response, fullResponse);

  const wrongTotal = await probeRangeOrFullResponse("https://example.test/model", size, {
    fetchImpl: async () => new Response(new Uint8Array(1024), {
      status: 206,
      headers: { "content-range": `bytes 0-1023/${size + 1}` },
    }),
  });
  assert.equal(wrongTotal.kind, "unsupported");

  const encoded = await probeRangeOrFullResponse("https://example.test/model", size, {
    fetchImpl: async () => new Response(new Uint8Array(1024), {
      status: 206,
      headers: {
        "content-range": `bytes 0-1023/${size}`,
        "content-encoding": "gzip",
      },
    }),
  });
  assert.equal(encoded.kind, "unsupported");
});

test("downloadRangeBytes downloads fixed segments concurrently and assembles bytes", async () => {
  const data = Uint8Array.from({ length: 10 }, (_, i) => i + 1);
  const pending = [];
  const progress = [];
  const promise = downloadRangeBytes({
    url: "https://example.test/model",
    size: data.byteLength,
    concurrency: 3,
    fetchImpl: (url, init) => {
      const range = new Headers(init.headers).get("range");
      const m = /^bytes=(\d+)-(\d+)$/.exec(range);
      assert.ok(m, `unexpected range ${range}`);
      const start = Number(m[1]);
      const end = Number(m[2]);
      return new Promise((resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        pending.push({ start, end, resolve });
      });
    },
    onProgress: (loaded, total) => progress.push([loaded, total]),
  });
  // All three segment requests should start before any response resolves.
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(pending.length, 3);
  for (const p of pending) {
    const body = data.slice(p.start, p.end + 1);
    p.resolve(new Response(body, {
      status: 206,
      headers: {
        "content-range": `bytes ${p.start}-${p.end}/${data.byteLength}`,
        "content-length": String(body.byteLength),
      },
    }));
  }
  const bytes = await promise;
  assert.deepEqual([...bytes], [...data]);
  assert.equal(progress.at(-1)[0], data.byteLength);
  assert.equal(progress.at(-1)[1], data.byteLength);
});

function segmentedFetch(data, { badStatus = false, badRange = false } = {}) {
  return async (url, init) => {
    if (badStatus) return new Response("no", { status: 200 });
    const range = new Headers(init.headers).get("range");
    const m = /^bytes=(\d+)-(\d+)$/.exec(range);
    const start = Number(m[1]);
    const end = Number(m[2]);
    const body = data.slice(start, end + 1);
    const contentRange = badRange
      ? `bytes ${start}-${end + 1}/${data.byteLength}`
      : `bytes ${start}-${end}/${data.byteLength}`;
    return new Response(body, {
      status: 206,
      headers: {
        "content-range": contentRange,
        "content-length": String(body.byteLength),
      },
    });
  };
}

test("downloadRangeBytes rejects wrong status or Content-Range", async () => {
  const data = Uint8Array.from({ length: 8 }, (_, i) => i);
  await assert.rejects(
    () => downloadRangeBytes({
      url: "https://example.test/model",
      size: data.byteLength,
      concurrency: 2,
      fetchImpl: segmentedFetch(data, { badStatus: true }),
    }),
    /HTTP 200/,
  );
  await assert.rejects(
    () => downloadRangeBytes({
      url: "https://example.test/model",
      size: data.byteLength,
      concurrency: 2,
      fetchImpl: segmentedFetch(data, { badRange: true }),
    }),
    /invalid Content-Range/,
  );
});
