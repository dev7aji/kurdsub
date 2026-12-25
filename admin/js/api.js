const BASE = '/api/admin';

let csrfToken = '';
let unauthorizedHandler = null;

export function setCsrfToken(token) {
  csrfToken = String(token || '');
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = typeof handler === 'function' ? handler : null;
}

export class ApiError extends Error {
  constructor(message, { status = 0, code = '', details = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request(path, options = {}) {
  const method = options.method || 'GET';
  const timeout = options.timeout || 15000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  const headers = {
    Accept: 'application/json',
    'X-Requested-With': 'undertone-admin',
  };
  if (options.background) headers['X-Admin-Background'] = '1';
  const fetchOptions = {
    method,
    credentials: 'same-origin',
    headers,
    signal: controller.signal,
  };

  if (options.body !== undefined && options.body !== null) {
    headers['Content-Type'] = 'application/json';
    fetchOptions.body = JSON.stringify(options.body);
  }
  if (method !== 'GET' && method !== 'HEAD' && csrfToken) {
    headers['X-CSRF-Token'] = csrfToken;
  }

  let res;
  try {
    res = await fetch(BASE + path, fetchOptions);
  } catch (err) {
    clearTimeout(timer);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('admin-api-status', { detail: { ok: false } }));
    }
    if (err && err.name === 'AbortError') {
      throw new ApiError('The request timed out. Please try again.', { code: 'TIMEOUT' });
    }
    throw new ApiError('Cannot reach the admin API. Make sure the KurdSub server is running.', { code: 'NETWORK' });
  }
  clearTimeout(timer);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('admin-api-status', { detail: { ok: true } }));
  }

  let payload = null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      payload = await res.json();
    } catch (e) {
      payload = null;
    }
  }

  if (!res.ok) {
    const code = payload && payload.code ? payload.code : '';
    const message = (payload && (payload.error || payload.message)) || `Request failed (HTTP ${res.status}).`;
    if (res.status === 401 && typeof unauthorizedHandler === 'function') {
      unauthorizedHandler({ status: 401, code });
    }
    throw new ApiError(message, {
      status: res.status,
      code,
      details: payload && payload.details ? payload.details : null,
    });
  }

  return payload;
}

export const api = {
  request,
  get: (path, options) => request(path, { ...(options || {}), method: 'GET' }),
  post: (path, body) => request(path, { method: 'POST', body }),
  put: (path, body) => request(path, { method: 'PUT', body }),
  del: (path) => request(path, { method: 'DELETE' }),
  login: (email, password) => request('/auth/login', { method: 'POST', body: { email, password }, timeout: 12000 }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  session: () => request('/session'),
};

export default api;
