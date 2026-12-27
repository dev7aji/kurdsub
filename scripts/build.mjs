import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from './load-env.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

await loadEnvFile(ROOT);

const SITE_URL = (process.env.SITE_URL || 'https://your-domain.com').replace(/\/+$/, '');
const API_URL = (process.env.UNDERTONE_API_URL || '').replace(/\/+$/, '');
const MAX_FILE_MB = String(Number(process.env.UNDERTONE_MAX_FILE_MB) || 500);
const REQUEST_TIMEOUT_MS = String(Number(process.env.UNDERTONE_REQUEST_TIMEOUT_MS) || 30000);

function escapeAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;');
}

function apiOrigin(apiUrl) {
  if (!apiUrl) return '';
  try {
    return new URL(apiUrl).origin;
  } catch (e) {
    return '';
  }
}

function connectSrc(apiUrl) {
  const origin = apiOrigin(apiUrl);
  return origin ? `'self' blob: ${origin}` : "'self' blob:";
}

let esbuild = null;
try {
  esbuild = await import('esbuild');
} catch (e) {
  console.warn('[build] esbuild is not installed — copying assets without minification. Run "npm install" for optimized output.');
}

await rm(DIST, { recursive: true, force: true });
await mkdir(path.join(DIST, 'css'), { recursive: true });
await mkdir(path.join(DIST, 'js'), { recursive: true });

/* ---------- HTML ---------- */
let html = await readFile(path.join(ROOT, 'studio.html'), 'utf8');
html = html.replaceAll('https://your-domain.com', SITE_URL);
html = html.replace(/<meta name="undertone-api-url" content="[^"]*"/, `<meta name="undertone-api-url" content="${escapeAttr(API_URL)}"`);
html = html.replace(/<meta name="undertone-site-url" content="[^"]*"/, `<meta name="undertone-site-url" content="${escapeAttr(SITE_URL)}"`);
html = html.replace(/<meta name="undertone-max-file-mb" content="[^"]*"/, `<meta name="undertone-max-file-mb" content="${MAX_FILE_MB}"`);
html = html.replace(/<meta name="undertone-request-timeout-ms" content="[^"]*"/, `<meta name="undertone-request-timeout-ms" content="${REQUEST_TIMEOUT_MS}"`);

await writeFile(path.join(DIST, 'index.html'), html, 'utf8');
await writeFile(path.join(DIST, 'studio.html'), html, 'utf8');

/* ---------- CSS ---------- */
async function buildStyles(file) {
  const source = await readFile(path.join(ROOT, 'css', file), 'utf8');
  const result = await esbuild?.transform(source, { loader: 'css', minify: true, sourcefile: file });
  if (result?.warnings.length) throw new Error(result.warnings.map(w => `${file}: ${w.text}`).join('\n'));
  const out = result?.code ?? source;
  await writeFile(path.join(DIST, 'css', file), out, 'utf8');
  return out;
}
const cssOut = await buildStyles('styles.css');
await buildStyles('test-motion.css');
await buildStyles('folio.css');

/* ---------- JS ---------- */
for (const file of ['config.js', 'app.js', 'i18n-ckb.js', 'subtitle-editor.js', 'test-motion.js']) {
  const source = await readFile(path.join(ROOT, 'js', file), 'utf8');
  let out = source;
  if (esbuild) {
    const result = await esbuild.transform(source, {
      loader: 'js',
      minify: true,
      target: ['es2020'],
      legalComments: 'none',
    });
    out = result.code;
  }
  await writeFile(path.join(DIST, 'js', file), out, 'utf8');
}

/* ---------- Admin Panel ---------- */
async function copyAdminDir(srcDir, destDir) {
  await mkdir(destDir, { recursive: true });
  const entries = await readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const src = path.join(srcDir, entry.name);
    const dest = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      await copyAdminDir(src, dest);
    } else if (entry.name.endsWith('.css') && esbuild) {
      const source = await readFile(src, 'utf8');
      const result = await esbuild.transform(source, { loader: 'css', minify: true });
      await writeFile(dest, result.code, 'utf8');
    } else if (entry.name.endsWith('.js') && esbuild) {
      const source = await readFile(src, 'utf8');
      const result = await esbuild.transform(source, { loader: 'js', minify: true, target: ['es2020'], legalComments: 'none' });
      await writeFile(dest, result.code, 'utf8');
    } else {
      await cp(src, dest, { recursive: true });
    }
  }
}
await copyAdminDir(path.join(ROOT, 'admin'), path.join(DIST, 'admin'));

/* ---------- Static assets ---------- */
await cp(path.join(ROOT, 'assets'), path.join(DIST, 'assets'), { recursive: true });

const siteFiles = ['site.webmanifest', 'robots.txt', 'sitemap.xml'];
for (const file of siteFiles) {
  let content = await readFile(path.join(ROOT, file), 'utf8');
  content = content.replaceAll('https://your-domain.com', SITE_URL);
  await writeFile(path.join(DIST, file), content, 'utf8');
}

/* ---------- Security headers for Netlify / Cloudflare Pages ---------- */
const headersTemplate = await readFile(path.join(ROOT, '_headers'), 'utf8');
const headersOut = headersTemplate.replaceAll('__CONNECT_SRC__', connectSrc(API_URL));
await writeFile(path.join(DIST, '_headers'), headersOut, 'utf8');

const kb = (text) => `${(Buffer.byteLength(text, 'utf8') / 1024).toFixed(1)} KB`;
console.log('[build] Output:', path.relative(ROOT, DIST));
console.log(`[build] SITE_URL=${SITE_URL} | API=${API_URL || '(local-only)'}`);
console.log(`[build] index.html ${kb(html)} | styles.css ${kb(cssOut)}${esbuild ? ' (minified)' : ''} | js minified: ${Boolean(esbuild)}`);
