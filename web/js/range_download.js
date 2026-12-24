// Concurrent HTTP Range downloader for large remote model files.
// Probes the first 1 KiB with a Range request, then downloads fixed-size
// segments in parallel when the server returns a matching 206 response.
// Callers are responsible for hash/size verification after assembly.

export const RANGE_CONCURRENCY = 6;
export const RANGE_MIN_SIZE = 2 * 1024 * 1024;
export const RANGE_PROBE_END = 1023;
export const RANGE_PROBE_TIMEOUT_MS = 8000;
const PROGRESS_INTERVAL_MS = 120;
const PROGRESS_BYTES_STEP = 256 * 1024;

export function parseContentRange(value) {
  if (!value) return null;
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(String(value).trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const total = match[3] === "*" ? null : Number(match[3]);
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end < start ||
    (total !== null && (!Number.isSafeInteger(total) || total <= 0 || end >= total))
  ) {
    return null;
  }
  return { start, end, total };
}

function withRangeInit(init, range) {
  const headers = new Headers(init?.headers || {});
  headers.set("Range", range);
  return { ...(init || {}), headers };
}

function isIdentityEncoding(response) {
  const encoding = (response.headers.get("content-encoding") || "").trim().toLowerCase();
  return !encoding || encoding === "identity";
}

/**
 * Probe whether a URL supports byte ranges matching knownSize.
 * - supported: 206 with valid raw byte Content-Range for 0..1023/knownSize
 * - full: server ignored Range (200); caller can reuse response for streaming
 * - unsupported: 206 malformed/compressed, or non-200/206 status
 * - error: network/CORS/timeout
 */
export async function probeRangeOrFullResponse(url, knownSize, {
  fetchImpl = fetch,
  init = {},
  timeoutMs = RANGE_PROBE_TIMEOUT_MS,
} = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const requestInit = withRangeInit(init, `bytes=0-${RANGE_PROBE_END}`);
    requestInit.signal = controller.signal;
    const response = await fetchImpl(url, requestInit);
    if (response.status === 206) {
      const contentRange = response.headers.get("content-range");
      const range = parseContentRange(contentRange);
      const identity = isIdentityEncoding(response);
      try { await response.body?.cancel(); } catch { /* ignore */ }
      if (
        range &&
        range.start === 0 &&
        range.end === RANGE_PROBE_END &&
        range.total === knownSize &&
        identity
      ) {
        return { kind: "supported" };
      }
      const encoding = response.headers.get("content-encoding");
      return {
        kind: "unsupported",
        message: `unexpected Content-Range ${contentRange ?? "missing"}${!identity ? ` (Content-Encoding: ${encoding})` : ""}`,
      };
    }
    if (response.status === 200) {
      return { kind: "full", response };
    }
    try { await response.body?.cancel(); } catch { /* ignore */ }
    return { kind: "unsupported", message: `HTTP ${response.status} ${response.statusText}` };
  } catch (e) {
    if (controller.signal.aborted) return { kind: "error", message: "timed out waiting for response" };
    return { kind: "error", message: e instanceof Error ? e.message : String(e) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Download `size` bytes using parallel Range requests and return the assembled bytes.
 * Rejects on any segment failure; aborts other in-flight segment requests on error.
 */
export async function downloadRangeBytes({
  url,
  size,
  concurrency = RANGE_CONCURRENCY,
  fetchImpl = fetch,
  init = {},
  onProgress = () => {},
} = {}) {
  if (!Number.isSafeInteger(size) || size <= 0) {
    throw new Error(`invalid range download size: ${size}`);
  }
  const workers = Math.max(1, Math.min(Math.floor(Number(concurrency) || 1), RANGE_CONCURRENCY));
  const segmentSize = Math.ceil(size / workers);
  const segments = [];
  for (let start = 0; start < size; start += segmentSize) {
    segments.push({ start, end: Math.min(size, start + segmentSize) - 1 });
  }
  const bytes = new Uint8Array(size);
  const controller = new AbortController();
  let loaded = 0;
  let lastEmit = 0;
  let lastLoaded = -1;
  const emit = (force = false) => {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (
      !force &&
      loaded - lastLoaded < PROGRESS_BYTES_STEP &&
      now - lastEmit < PROGRESS_INTERVAL_MS
    ) {
      return;
    }
    lastEmit = now;
    lastLoaded = loaded;
    onProgress(loaded, size);
  };

  const tasks = segments.map((segment) => (async () => {
    const expected = segment.end - segment.start + 1;
    const requestInit = withRangeInit(init, `bytes=${segment.start}-${segment.end}`);
    requestInit.signal = controller.signal;
    const response = await fetchImpl(url, requestInit);
    if (response.status !== 206) {
      try { await response.body?.cancel(); } catch { /* ignore */ }
      throw new Error(`HTTP ${response.status} ${response.statusText} for bytes ${segment.start}-${segment.end}`);
    }
    const contentRange = response.headers.get("content-range");
    const range = parseContentRange(contentRange);
    if (
      !range ||
      range.start !== segment.start ||
      range.end !== segment.end ||
      range.total !== size
    ) {
      try { await response.body?.cancel(); } catch { /* ignore */ }
      throw new Error(
        `invalid Content-Range ${contentRange ?? "missing"} for bytes ${segment.start}-${segment.end}/${size}`,
      );
    }
    if (!isIdentityEncoding(response)) {
      const encoding = response.headers.get("content-encoding");
      try { await response.body?.cancel(); } catch { /* ignore */ }
      throw new Error(`unexpected Content-Encoding ${encoding} for Range response`);
    }
    const headerLength = response.headers.get("content-length");
    if (headerLength !== null && Number(headerLength) !== expected) {
      try { await response.body?.cancel(); } catch { /* ignore */ }
      throw new Error(`unexpected Content-Length ${headerLength} for segment ${expected} bytes`);
    }
    if (!response.body) {
      const body = new Uint8Array(await response.arrayBuffer());
      if (body.byteLength !== expected) {
        throw new Error(`segment length mismatch ${body.byteLength} != ${expected}`);
      }
      bytes.set(body, segment.start);
      loaded += body.byteLength;
      emit();
      return;
    }
    const reader = response.body.getReader();
    let written = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      if (written + value.byteLength > expected) {
        try { await reader.cancel(); } catch { /* ignore */ }
        throw new Error(`segment overflow (${written + value.byteLength} > ${expected})`);
      }
      bytes.set(value, segment.start + written);
      written += value.byteLength;
      loaded += value.byteLength;
      emit();
    }
    if (written !== expected) {
      throw new Error(`segment short (${written} != ${expected})`);
    }
  })().catch((e) => {
    controller.abort();
    throw e;
  }));

  const settled = await Promise.allSettled(tasks);
  const rejected = settled.filter((r) => r.status === "rejected");
  if (rejected.length > 0) {
    const failure = rejected.find((r) => !/abort/i.test(String(r.reason))) ?? rejected[0];
    throw failure.reason instanceof Error ? failure.reason : new Error(String(failure.reason));
  }
  if (loaded !== size) {
    throw new Error(`range download incomplete (${loaded}/${size})`);
  }
  emit(true);
  return bytes;
}
