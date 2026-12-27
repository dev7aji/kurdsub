import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from './load-env.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

if (!process.env.UNDERTONE_ENV_LOADED) await loadEnvFile(ROOT);
const { handleApiRequest } = await import('../server/admin-api.mjs');
const { getSessionFromRequest } = await import('../server/admin-auth.mjs');

const targetArg = process.argv[2] || 'dist';
const BASE_DIR = path.resolve(ROOT, targetArg);
const PORT = Number(process.env.PORT) || 4173;
const HOST = process.env.HOST || '127.0.0.1';
const API_URL = (process.env.UNDERTONE_API_URL || '').replace(/\/+$/, '');
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const ADMIN_SPA_ROUTES = new Set([
  '/admin',
  '/admin/',
  '/admin/index.html',
  '/admin/users',
  '/admin/jobs',
  '/admin/settings',
  '/admin/glossary',
  '/admin/logs',
]);

function isAdminDocumentRoute(pathname) {
  if (ADMIN_SPA_ROUTES.has(pathname)) return true;
  return pathname.startsWith('/admin/') && path.extname(pathname) === '';
}

function buildCsp() {
  let connect = "'self' blob:";
  if (API_URL) {
    try {
      connect += ` ${new URL(API_URL).origin}`;
    } catch (e) {
      // Ignore invalid API URL in CSP calculation
    }
  }
  const directives = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    `connect-src ${connect}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  if (IS_PRODUCTION && process.env.SITE_URL?.startsWith('https://')) directives.push('upgrade-insecure-requests');
  return directives.join('; ');
}

function securityHeaders() {
  const headers = {
    'Content-Security-Policy': buildCsp(),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'X-XSS-Protection': '0',
  };
  if (IS_PRODUCTION) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}

function cacheControlFor(ext) {
  // Asset filenames are not content-hashed (e.g. js/app.js, styles.css), so a
  // long max-age lets browsers run stale JS against fresh HTML after a rebuild
  // (missing-element / null classList errors and old UI reappearing). Always
  // revalidate HTML/CSS/JS; immutable-ish media/fonts can cache for a day.
  if (ext === '.html' || ext === '.css' || ext === '.js') {
    return 'no-cache, must-revalidate';
  }
  return 'public, max-age=86400';
}

function sendPlain(res, status, message) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...securityHeaders() });
  res.end(message);
}

function sendRedirect(res, status, location) {
  res.writeHead(status, {
    Location: location,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  res.end();
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch (e) {
    sendPlain(res, 400, 'Bad Request');
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch (e) {
    sendPlain(res, 400, 'Bad Request');
    return;
  }

  // Admin + public API handled by the Node API layer
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    await handleApiRequest(req, res, url);
    return;
  }

  if (!existsSync(BASE_DIR)) {
    sendPlain(res, 500, 'Build output not found. Run "npm run build" first.');
    return;
  }

  // Development serves the checkout; only expose the same assets as the build.
  if (BASE_DIR === ROOT && !/^\/(?:$|(?:assets|css|js)\/|admin(?:\/|$)|studio\.html$|robots\.txt$|sitemap\.xml$|site\.webmanifest$)/.test(pathname)) {
    sendPlain(res, 404, 'Not Found');
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendPlain(res, 405, 'Method Not Allowed');
    return;
  }

  // Admin login page + guarded admin SPA routes
  const isAdminSession = (auth) => auth.ok && auth.admin && (auth.admin.role === 'admin' || auth.admin.role === 'super_admin');
  if (pathname === '/admin/login' || pathname === '/admin/login.html') {
    const auth = getSessionFromRequest(req);
    if (isAdminSession(auth)) {
      sendRedirect(res, 302, '/admin');
      return;
    }
    pathname = '/admin/login.html';
  } else if (isAdminDocumentRoute(pathname)) {
    const auth = getSessionFromRequest(req);
    if (!isAdminSession(auth)) {
      sendRedirect(res, 302, auth.ok ? '/admin/login' : (auth.expired ? '/admin/login?expired=1' : '/admin/login'));
      return;
    }
    pathname = '/admin/index.html';
  }

  if (pathname === '/') {
    pathname = existsSync(path.join(BASE_DIR, 'index.html')) ? '/index.html' : '/studio.html';
  }

  const baseResolved = path.resolve(BASE_DIR);
  const filePath = path.resolve(baseResolved, '.' + pathname);
  if (filePath !== baseResolved && !filePath.startsWith(baseResolved + path.sep)) {
    sendPlain(res, 403, 'Forbidden');
    return;
  }

  try {
    const info = await stat(filePath);
    if (!info.isFile()) {
      sendPlain(res, 404, 'Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': cacheControlFor(ext),
      ...securityHeaders(),
    };
    if (pathname.startsWith('/admin/')) headers['X-Robots-Tag'] = 'noindex, nofollow';
    let range;
    if (ext === '.mp4' || ext === '.mp3') {
      headers['Accept-Ranges'] = 'bytes';
      const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (match && req.method === 'GET' && (match[1] || match[2])) {
        const start = match[1] ? Number(match[1]) : Math.max(0, info.size - Number(match[2]));
        const end = match[1] && match[2] ? Math.min(info.size - 1, Number(match[2])) : info.size - 1;
        if (start > end) {
          res.writeHead(416, { 'Content-Range': `bytes */${info.size}`, ...securityHeaders() });
          res.end();
          return;
        }
        range = { start, end };
        headers['Content-Length'] = end - start + 1;
        headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
      }
    }
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(filePath, range).on('error', () => {
      res.destroy();
    }).pipe(res);
  } catch (e) {
    sendPlain(res, 404, 'Not Found');
  }
});

// When launched as part of the stack, let in-flight requests finish on shutdown.
if (process.connected) process.once('disconnect', () => server.close());

server.listen(PORT, HOST, () => {
  console.log(`[serve] KurdSub (${path.relative(ROOT, BASE_DIR) || '.'}) -> http://${HOST}:${PORT}`);
  console.log(`[serve] Admin console -> http://${HOST}:${PORT}/admin`);
});
