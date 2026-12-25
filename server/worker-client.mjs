/**
 * Minimal HTTP client for the local CPU-only KurdSub AI worker (FastAPI).
 *
 * The Node server is the single public origin; all job traffic is proxied to
 * the local worker at WORKER_URL (default http://127.0.0.1:8000). The worker
 * is never exposed directly to the internet.
 */
import http from 'node:http';
import https from 'node:https';

export const WORKER_URL = String(process.env.WORKER_URL || 'http://127.0.0.1:8000').trim().replace(/\/+$/, '');
export const WORKER_API_TOKEN = String(process.env.WORKER_API_TOKEN || '').trim();

function authHeaders(extra = {}) {
  const headers = { ...extra };
  if (WORKER_API_TOKEN) headers['X-API-Token'] = WORKER_API_TOKEN;
  return headers;
}

function workerTransport(path) {
  let url;
  try {
    url = new URL(WORKER_URL + path);
  } catch (e) {
    throw new Error(`Invalid WORKER_URL: ${WORKER_URL}`);
  }
  return { url, lib: url.protocol === 'https:' ? https : http };
}

/** JSON request to the worker. Never throws for HTTP/network errors. */
export async function workerJson(path, { method = 'GET', body, timeoutMs = 12000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = authHeaders({ Accept: 'application/json' });
    let payload;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${WORKER_URL}${path}`, {
      method,
      headers,
      body: payload,
      signal: controller.signal,
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch (e) {
      data = null;
    }
    return {
      ok: res.ok,
      status: res.status,
      data,
      error: res.ok ? null : ((data && (data.error || data.message)) || `Worker returned HTTP ${res.status}`),
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: err && err.name === 'AbortError' ? 'Worker request timed out.' : (err && err.message) || 'Worker is unreachable.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export function workerHealth(timeoutMs = 4000) {
  return workerJson('/api/health', { timeoutMs });
}

export function workerGetJob(jobId) {
  return workerJson(`/api/jobs/${encodeURIComponent(jobId)}`, { timeoutMs: 10000 });
}

export function workerListJobs(limit = 200) {
  return workerJson(`/api/jobs?limit=${Math.max(1, Math.min(500, Number(limit) || 200))}`, { timeoutMs: 10000 });
}

export function workerCancelJob(jobId) {
  return workerJson(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST', timeoutMs: 10000 });
}

export function workerRetryJob(jobId) {
  return workerJson(`/api/jobs/${encodeURIComponent(jobId)}/retry`, { method: 'POST', timeoutMs: 10000 });
}

export function workerDeleteJob(jobId) {
  return workerJson(`/api/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE', timeoutMs: 10000 });
}

/**
 * Forward a multipart upload stream from the browser to the worker without
 * buffering the whole file in Node memory (safe for small 4GB VPS instances).
 */
export function workerForwardUpload(req, maxMb, extensions, glossary = []) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    let target;
    try {
      target = workerTransport('/api/jobs');
    } catch (err) {
      finish({ ok: false, status: 0, data: null, error: err.message });
      return;
    }

    const headers = authHeaders({
      Accept: 'application/json',
      'Content-Type': req.headers['content-type'] || 'application/octet-stream',
      'X-Upload-Limit-Mb': String(maxMb),
      'X-Allowed-Extensions': extensions.join(','),
    });
    const boundaryMatch = /(?:^|;)\s*boundary=(?:"([^"\r\n]+)"|([^;\s]+))/i.exec(headers['Content-Type']);
    const boundary = boundaryMatch?.[1] || boundaryMatch?.[2];
    const glossaryPart = glossary.length && boundary
      ? Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="kurdsub_glossary"\r\n\r\n${JSON.stringify(glossary)}\r\n`)
      : null;
    if (req.headers['content-length']) {
      headers['Content-Length'] = Number(req.headers['content-length']) + (glossaryPart?.length || 0);
    }

    const workerReq = target.lib.request(target.url, { method: 'POST', headers }, (workerRes) => {
      const chunks = [];
      workerRes.on('data', (chunk) => {
        // Worker error/response bodies are tiny JSON payloads.
        if (chunks.length < 64) chunks.push(chunk);
      });
      workerRes.on('end', () => {
        let data = null;
        try {
          data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch (e) {
          data = null;
        }
        finish({
          ok: workerRes.statusCode >= 200 && workerRes.statusCode < 300,
          status: workerRes.statusCode || 502,
          data,
          error: workerRes.statusCode >= 300
            ? ((data && (data.error || data.message)) || `Worker returned HTTP ${workerRes.statusCode}`)
            : null,
        });
      });
      workerRes.on('error', (err) => finish({ ok: false, status: 502, data: null, error: err.message }));
    });

    workerReq.setTimeout(30 * 60 * 1000, () => workerReq.destroy(new Error('Worker upload timed out.')));
    workerReq.on('error', (err) => finish({ ok: false, status: 0, data: null, error: err.message }));
    req.on('aborted', () => workerReq.destroy());
    if (glossaryPart) workerReq.write(glossaryPart);
    req.pipe(workerReq);
  });
}

/**
 * Open a streaming GET request to the worker (audio playback). Resolves with
 * the IncomingMessage so callers can copy status/headers and pipe the body.
 */
export function workerOpenStream(path, range) {
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = workerTransport(path);
    } catch (err) {
      reject(err);
      return;
    }
    const workerReq = target.lib.request(
      target.url,
      { method: 'GET', headers: authHeaders({ Accept: '*/*', ...(range ? { Range: range } : {}) }) },
      (workerRes) => resolve(workerRes),
    );
    workerReq.setTimeout(30000, () => workerReq.destroy(new Error('Worker stream timed out.')));
    workerReq.on('error', reject);
    workerReq.end();
  });
}

/**
 * Open a streaming POST request to the worker (burned-in MP4 export). Resolves
 * with the IncomingMessage once the worker starts responding; callers inspect
 * statusCode and either stream the body or read the small JSON error payload.
 */
export function workerOpenPostStream(path, body, timeoutMs = 30 * 60 * 1000) {
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = workerTransport(path);
    } catch (err) {
      reject(err);
      return;
    }
    const payload = Buffer.from(JSON.stringify(body || {}), 'utf8');
    const headers = authHeaders({
      Accept: 'video/mp4, application/json',
      'Content-Type': 'application/json',
      'Content-Length': String(payload.length),
    });
    const workerReq = target.lib.request(
      target.url,
      { method: 'POST', headers },
      (workerRes) => resolve(workerRes),
    );
    workerReq.setTimeout(timeoutMs, () => workerReq.destroy(new Error('Worker export timed out.')));
    workerReq.on('error', reject);
    workerReq.end(payload);
  });
}
