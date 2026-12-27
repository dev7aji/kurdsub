import {
  getDb,
  saveDb,
  makeRecordId,
  addLog,
  addActivity,
  queueCounts,
  findUserByUsername,
  findUserByEmail,
  findUserByIdentifier,
} from './admin-store.mjs';
import {
  buildAdminHealthPayload,
  buildAdminDashboardPayload,
  buildSubtitleExport,
  exportMediaType,
  EXPORT_FORMATS,
  normalizeProjectSegments,
  publicUserJob,
  syncAllJobsFromWorker,
  syncJobFromWorker,
  titleFromFilename,
  VIDEO_EXTENSIONS,
  extensionForMedia,
  extensionFromFilename,
  isVideoExtension,
} from './job-service.mjs';
import {
  workerCancelJob,
  workerRetryJob,
  workerDeleteJob,
  workerForwardUpload,
  workerOpenStream,
  workerOpenPostStream,
  workerJson,
  WORKER_URL,
} from './worker-client.mjs';
import { createPasswordHash, verifyPasswordHash } from './password.mjs';
import { normalizeSubtitleStyle } from './subtitle-style.mjs';
import {
  buildSubtitleRefinementMessages,
  mergeProjectGlossary,
  selectGlossaryTerms,
} from './refinement-prompt.mjs';
import {
  createUserSession,
  destroyUserSessionByRequest,
  getUserSessionFromRequest,
  buildUserSessionCookie,
  buildClearUserSessionCookie,
  touchUserActivity,
} from './user-auth.mjs';
import {
  authenticateAdmin,
  markAdminLogin,
  createSession,
  destroySessionByRequest,
  getSessionFromRequest,
  buildSessionCookie,
  buildClearSessionCookie,
  getIdleTimeoutMinutes,
  sessionHasRole,
} from './admin-auth.mjs';

const DAY = 24 * 60 * 60 * 1000;
const PLAN_VALUES = ['local', 'trial', 'pro', 'team'];
const PLAN_LABELS = {
  local: 'Local Open',
  trial: 'Pro Studio / 14-Day Trial',
  pro: 'Pro Studio',
  team: 'Team / Media House',
};
const JOB_STATUSES = ['queued', 'running', 'completed', 'failed', 'cancelled'];
const LOG_LEVELS = ['error', 'warn', 'info'];
const LOG_CATEGORIES = ['api_error', 'upload_error', 'rate_limit', 'admin_audit', 'auth', 'system'];
const ALLOWED_EXTENSIONS = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'mp4', 'mkv', 'mov', 'webm'];
const ANNOUNCEMENT_TONES = ['info', 'warning', 'success'];
const USERNAME_RE = /^[A-Za-z0-9_]{3,24}$/;

const loginLimiter = new Map();
const userLoginLimiter = new Map();
const apiLimiter = new Map();

/* ================= LOW-LEVEL HTTP HELPERS ================= */
function clientIp(req) {
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function readJsonBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks = [];
    req.on('data', (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > limit) {
        tooLarge = true;
        reject(httpError(413, 'Request body is too large.', 'PAYLOAD_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return;
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(httpError(400, 'Invalid JSON body.', 'INVALID_JSON'));
          return;
        }
        resolve(parsed);
      } catch (e) {
        reject(httpError(400, 'Invalid JSON body.', 'INVALID_JSON'));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function hasValidOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return parsed.host === req.headers.host;
  } catch (e) {
    return false;
  }
}

function paginate(items, pageParam, limitParam, defaultLimit = 10) {
  const total = items.length;
  const parsedLimit = Number(limitParam);
  const limit = Number.isFinite(parsedLimit) ? Math.min(100, Math.max(1, Math.round(parsedLimit))) : defaultLimit;
  const pages = Math.max(1, Math.ceil(total / limit));
  const parsedPage = Number(pageParam);
  const page = Number.isFinite(parsedPage) ? Math.min(pages, Math.max(1, Math.round(parsedPage))) : 1;
  const start = (page - 1) * limit;
  return { items: items.slice(start, start + limit), total, page, limit, pages };
}

function audit(req, auth, action, target, details) {
  addLog({
    level: 'info',
    category: 'admin_audit',
    message: `${auth.admin.name} (${auth.admin.email}) ${action}${target ? ` — ${target}` : ''}`,
    meta: { action, target: target || null, ...(details || {}) },
    actor: { id: auth.admin.id, email: auth.admin.email, role: auth.admin.role },
    ip: clientIp(req),
  });
}

/* ================= RATE LIMITING ================= */
function checkLoginRate(ip) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const maxFailures = 8;
  let entry = loginLimiter.get(ip);
  if (!entry || now - entry.windowStart > windowMs) {
    entry = { windowStart: now, failures: 0, blockedLogged: false };
    loginLimiter.set(ip, entry);
  }
  if (entry.failures >= maxFailures) {
    if (!entry.blockedLogged) {
      entry.blockedLogged = true;
      addLog({
        level: 'warn',
        category: 'rate_limit',
        message: 'Admin login rate limit hit for /api/admin/auth/login',
        meta: { endpoint: '/api/admin/auth/login', failures: entry.failures },
        ip,
      });
    }
    return { blocked: true, retryAfterSec: Math.ceil((entry.windowStart + windowMs - now) / 1000) };
  }
  return { blocked: false };
}

function registerLoginFailure(ip) {
  const now = Date.now();
  let entry = loginLimiter.get(ip);
  if (!entry || now - entry.windowStart > 15 * 60 * 1000) {
    entry = { windowStart: now, failures: 0, blockedLogged: false };
    loginLimiter.set(ip, entry);
  }
  entry.failures += 1;
}

function checkUserLoginRate(ip) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const maxFailures = 12;
  let entry = userLoginLimiter.get(ip);
  if (!entry || now - entry.windowStart > windowMs) {
    entry = { windowStart: now, failures: 0, blockedLogged: false };
    userLoginLimiter.set(ip, entry);
  }
  if (entry.failures >= maxFailures) {
    if (!entry.blockedLogged) {
      entry.blockedLogged = true;
      addLog({
        level: 'warn',
        category: 'rate_limit',
        message: 'User login rate limit hit for /api/auth/login',
        meta: { endpoint: '/api/auth/login', failures: entry.failures },
        ip,
      });
    }
    return { blocked: true, retryAfterSec: Math.ceil((entry.windowStart + windowMs - now) / 1000) };
  }
  return { blocked: false };
}

function registerUserLoginFailure(ip) {
  const now = Date.now();
  let entry = userLoginLimiter.get(ip);
  if (!entry || now - entry.windowStart > 15 * 60 * 1000) {
    entry = { windowStart: now, failures: 0, blockedLogged: false };
    userLoginLimiter.set(ip, entry);
  }
  entry.failures += 1;
}

function checkApiRate(session, ip) {
  const now = Date.now();
  const windowMs = 60 * 1000;
  const max = 300;
  let entry = apiLimiter.get(session.token);
  if (!entry || now - entry.windowStart > windowMs) {
    entry = { windowStart: now, count: 0, blockedLogged: false };
    apiLimiter.set(session.token, entry);
  }
  entry.count += 1;
  if (entry.count > max) {
    if (!entry.blockedLogged) {
      entry.blockedLogged = true;
      addLog({
        level: 'warn',
        category: 'rate_limit',
        message: 'Admin API rate limit exceeded',
        meta: { admin: session.email, endpoint: '/api/admin/*' },
        ip,
      });
    }
    return { blocked: true, retryAfterSec: Math.ceil((entry.windowStart + windowMs - now) / 1000) };
  }
  return { blocked: false };
}

/* ================= REAL JOBS / PROJECTS / FILES HELPERS ================= */
async function requireStudioAuth(req) {
  const auth = getUserSessionFromRequest(req);
  if (!auth.ok) {
    if (auth.suspended) throw httpError(403, 'This account has been suspended.', 'ACCOUNT_SUSPENDED');
    throw httpError(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  }
  touchUserActivity(auth.user);
  return auth.user;
}

function findOwnedJob(user, jobId) {
  const job = getDb().jobs.find((j) => j.id === jobId && j.userId === user.id);
  if (!job) throw httpError(404, 'Job not found.', 'JOB_NOT_FOUND');
  return job;
}

function findOwnedProject(user, projectId) {
  const project = getDb().projects.find((p) => p.id === projectId && p.userId === user.id);
  if (!project) throw httpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
  return project;
}

function projectMediaInfo(project) {
  if (!project) return { extension: '', isVideo: false };
  const extension = extensionForMedia(project.extension, extensionFromFilename(project.audioName));
  const isVideo = typeof project.isVideo === 'boolean'
    ? project.isVideo
    : isVideoExtension(extension || project.audioName);
  return { extension, isVideo };
}

function publicProject(project) {
  if (!project) return null;
  const media = projectMediaInfo(project);
  return {
    id: project.id,
    jobId: project.jobId || null,
    title: project.title || 'Untitled Project',
    audioName: project.audioName || 'audio',
    extension: media.extension,
    isVideo: media.isVideo,
    duration: Number(project.duration) || 0,
    segments: Array.isArray(project.segments) ? project.segments : [],
    subtitleStyle: normalizeSubtitleStyle(project.subtitleStyle),
    createdAt: project.createdAt || null,
    updatedAt: project.updatedAt || null,
  };
}

function parsePositiveNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 1000) / 1000 : fallback;
}

/* ================= AUTHENTICATED USER JOBS (proxied to CPU worker) ================= */
async function handleCreateUserJob(req, res) {
  const user = await requireStudioAuth(req);
  const db = getDb();
  const settings = db.settings || {};

  if (settings.maintenanceMode) {
    throw httpError(503, 'KurdSub is temporarily under maintenance. Uploads are paused.', 'MAINTENANCE_MODE');
  }

  const contentType = String(req.headers['content-type'] || '');
  if (!/^multipart\/form-data/i.test(contentType)) {
    throw httpError(400, 'Upload must use multipart/form-data with a "file" field.', 'INVALID_UPLOAD');
  }

  const maxMb = Math.max(1, Number(settings.maxFileSizeMb) || 500);
  const maxBytes = maxMb * 1024 * 1024;
  const declared = Number(req.headers['content-length']);
  // Allow a small overhead for multipart boundaries and form headers.
  if (Number.isFinite(declared) && declared > maxBytes + 256 * 1024) {
    throw httpError(413, `File exceeds the ${maxMb} MB upload limit.`, 'FILE_TOO_LARGE');
  }

  const glossary = new Map();
  for (const { en, ckb } of [...(db.glossary || []), ...(user.translationGlossary || [])]) {
    if (en && ckb) glossary.set(en.toLowerCase(), { en, ckb });
  }
  const worker = await workerForwardUpload(req, maxMb, settings.allowedExtensions, [...glossary.values()].slice(-500));
  if (!worker.ok || !worker.data || !worker.data.id) {
    const status = [400, 401, 403, 404, 409, 413, 415, 422, 503].includes(Number(worker.status)) ? Number(worker.status) : 502;
    throw httpError(status, worker.error || 'The local AI worker is unavailable. Please try again shortly.', 'WORKER_UPLOAD_FAILED');
  }

  const w = worker.data;
  const now = new Date().toISOString();
  const filename = String(w.filename || 'audio');
  const extension = extensionForMedia(w.extension, extensionFromFilename(filename));
  const job = {
    id: String(w.id),
    userId: user.id,
    userName: user.fullName || user.name || user.username || 'User',
    userEmail: user.email || '',
    filename,
    extension,
    contentType: String(w.content_type || ''),
    isVideo: isVideoExtension(extension),
    fileSizeMb: Math.round(((Number(w.size_bytes) || 0) / (1024 * 1024)) * 100) / 100,
    sizeBytes: Number(w.size_bytes) || 0,
    durationSec: Number(w.duration_sec) || 0,
    whisperModel: process.env.WHISPER_MODEL || 'small.en',
    translationModel: `nllb-200-distilled-${process.env.NLLB_VARIANT || '1.3b'}-int8`,
    device: 'cpu',
    status: 'queued',
    progress: 0,
    stage: 'queued',
    segments: [],
    error: null,
    language: null,
    projectId: null,
    logs: { ffmpeg: [], whisper: [], nllb: [] },
    createdAt: w.created_at || now,
    updatedAt: w.updated_at || now,
    startedAt: null,
    finishedAt: null,
  };
  db.jobs.unshift(job);
  user.filesUsed = (Number(user.filesUsed) || 0) + 1;
  saveDb();

  addLog({
    level: 'info',
    category: 'system',
    message: `User uploaded audio/video for translation: ${filename}`,
    meta: { jobId: job.id, userId: user.id, sizeBytes: job.sizeBytes, extension },
    actor: { id: user.id, username: user.username, role: user.role || 'user' },
    ip: clientIp(req),
  });
  addActivity('job', `New audio/video upload: ${filename}`, { jobId: job.id, userId: user.id });

  sendJson(res, 202, { job: publicUserJob(job) });
}

async function syncUserJob(user, jobId, { force = true } = {}) {
  const db = getDb();
  const job = findOwnedJob(user, jobId);
  const changed = await syncJobFromWorker(db, job, { force });
  if (changed) saveDb();
  return job;
}

async function handleListUserJobs(req) {
  const user = await requireStudioAuth(req);
  await syncAllJobsFromWorker();
  const db = getDb();
  const jobs = db.jobs
    .filter((j) => j.userId === user.id)
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
    .map(publicUserJob);
  return { jobs };
}

async function handleGetUserJob(req, jobId) {
  const user = await requireStudioAuth(req);
  const job = await syncUserJob(user, jobId);
  return { job: publicUserJob(job) };
}

async function handleDeleteUserJob(req, jobId) {
  const user = await requireStudioAuth(req);
  const db = getDb();
  const job = findOwnedJob(user, jobId);
  const result = await workerDeleteJob(jobId);
  if (!result.ok && result.status !== 404) throw httpError(502, result.error, 'WORKER_UNAVAILABLE');
  db.jobs = db.jobs.filter((j) => j.id !== jobId);
  db.projects = db.projects.filter((p) => !(p.jobId === jobId && p.userId === user.id));
  saveDb();
  addLog({
    level: 'info',
    category: 'system',
    message: `User deleted job and uploaded file: ${job.filename}`,
    meta: { jobId, userId: user.id },
    actor: { id: user.id, username: user.username, role: user.role || 'user' },
    ip: clientIp(req),
  });
  addActivity('job', `Audio file deleted: ${job.filename}`, { jobId, userId: user.id });
  return { ok: true, id: jobId };
}

async function handleExportUserJob(req, res, jobId, format) {
  const user = await requireStudioAuth(req);
  const fmt = String(format || '').toLowerCase();
  if (!EXPORT_FORMATS.includes(fmt)) {
    throw httpError(400, `Unsupported export format "${format}". Use srt, vtt, txt, or json.`, 'UNSUPPORTED_EXPORT_FORMAT');
  }
  const db = getDb();
  const job = await syncUserJob(user, jobId);
  if (job.status !== 'completed') {
    throw httpError(409, `Job is "${job.status}", not completed. Wait for completion before exporting.`, 'JOB_NOT_COMPLETED');
  }
  const params = new URL(req.url, 'http://localhost').searchParams;
  const project = params.has('project') ? findOwnedProject(user, params.get('project')) :
    db.projects.find((p) => p.jobId === job.id && p.userId === user.id);
  if (project && project.jobId !== job.id) throw httpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
  const sourceSegments = project ? project.segments : job.segments;
  let payload;
  try {
    payload = buildSubtitleExport(fmt, sourceSegments, {
      title: project && project.title ? project.title : titleFromFilename(job.filename),
      audioName: job.filename, bilingual: params.get('bilingual') === 'true',
    });
  } catch (err) {
    throw httpError(400, (err && err.message) || 'No subtitle segments are available to export.', 'EXPORT_FAILED');
  }
  if (!db.metrics || typeof db.metrics !== 'object') db.metrics = {};
  if (!db.metrics.exportFormats || typeof db.metrics.exportFormats !== 'object') {
    db.metrics.exportFormats = { srt: 0, vtt: 0, txt: 0, json: 0, mp4: 0 };
  }
  db.metrics.exportFormats[fmt] = (Number(db.metrics.exportFormats[fmt]) || 0) + 1;
  saveDb();

  const safeStem = String(job.filename || 'subtitles')
    .replace(/\.[^/.]+$/, '')
    .replace(/[^0-9A-Za-z._-]+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 80) || 'subtitles';
  res.writeHead(200, {
    'Content-Type': exportMediaType(fmt),
    'Content-Length': String(payload.length),
    'Content-Disposition': `attachment; filename="${safeStem}.${fmt}"`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(payload);
}

async function handleUserJobAudio(req, res, jobId) {
  const user = await requireStudioAuth(req);
  findOwnedJob(user, jobId);
  let upstream;
  try {
    upstream = await workerOpenStream(`/api/jobs/${encodeURIComponent(jobId)}/audio`, req.headers.range);
  } catch (err) {
    throw httpError(502, 'The local AI worker is unavailable for audio playback.', 'WORKER_UNAVAILABLE');
  }
  const headers = {
    'Content-Type': upstream.headers['content-type'] || 'application/octet-stream',
    'Cache-Control': 'private, max-age=0, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': upstream.headers['accept-ranges'] || 'none',
  };
  if (upstream.headers['content-length']) headers['Content-Length'] = upstream.headers['content-length'];
  if (upstream.headers['content-range']) headers['Content-Range'] = upstream.headers['content-range'];
  if (upstream.headers['content-disposition']) headers['Content-Disposition'] = upstream.headers['content-disposition'];
  res.writeHead(upstream.statusCode || 502, headers);
  upstream.on('error', () => { try { res.end(); } catch (e) { /* ignore */ } });
  upstream.pipe(res);
}

function readSmallStream(stream, limit = 64 * 1024) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    const done = () => resolve(Buffer.concat(chunks).toString('utf8'));
    stream.on('data', (chunk) => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
    });
    stream.on('end', done);
    stream.on('error', done);
  });
}

/**
 * Burn the project's edited Sorani subtitles into its original video using
 * the worker's FFmpeg/libass pipeline, then stream the finished MP4 back.
 * The worker enforces a single concurrent burn-in job (409 EXPORT_BUSY).
 */
async function handleExportProjectVideo(req, res, projectId) {
  const user = await requireStudioAuth(req);
  const db = getDb();
  const project = findOwnedProject(user, projectId);
  const job = project.jobId
    ? db.jobs.find((j) => j.id === project.jobId && j.userId === user.id)
    : null;
  if (!job) {
    throw httpError(404, 'The video job for this project is no longer available.', 'JOB_NOT_FOUND');
  }
  if (job.status !== 'completed') {
    try {
      if (await syncJobFromWorker(db, job)) saveDb();
    } catch (err) {
      // The export request below reports worker availability errors cleanly.
    }
  }
  if (job.status !== 'completed') {
    throw httpError(409, `Job is "${job.status}", not completed. Wait for completion before exporting.`, 'JOB_NOT_COMPLETED');
  }
  const media = projectMediaInfo(project);
  const extension = extensionForMedia(job.extension, media.extension, extensionFromFilename(job.filename));
  if (!VIDEO_EXTENSIONS.includes(extension) && !isVideoExtension(extension)) {
    throw httpError(400, 'Burned-in MP4 export is only available for video projects (MP4, MKV, MOV, WEBM).', 'NOT_A_VIDEO');
  }

  const body = await readJsonBody(req, 4 * 1024 * 1024);
  const subtitleStyle = normalizeSubtitleStyle(body.subtitleStyle ?? project.subtitleStyle);
  let segments = body.segments !== undefined
    ? validateProjectSegments(body.segments)
    : (Array.isArray(project.segments) ? project.segments : []);
  segments = segments
    .map((seg) => ({
      start: seg.start,
      end: seg.end,
      en: String(seg.en || ''),
      ckb: String(seg.ckb || ''),
    }))
    .filter((seg) => (subtitleStyle?.language !== 'english' && seg.ckb.trim())
      || (subtitleStyle && subtitleStyle.language !== 'sorani' && seg.en.trim()));
  if (!segments.length) {
    throw httpError(400, 'Add subtitles in the selected language before exporting MP4.', 'NO_SEGMENTS');
  }

  let upstream;
  try {
    upstream = await workerOpenPostStream(`/api/jobs/${encodeURIComponent(job.id)}/export-video`, {
      segments,
      subtitleStyle,
      title: project.title || job.filename || 'KurdSub subtitles',
    });
  } catch (err) {
    throw httpError(502, 'The local AI worker is unavailable for MP4 export.', 'WORKER_UNAVAILABLE');
  }

  if (upstream.statusCode !== 200) {
    const raw = await readSmallStream(upstream);
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch (e) { data = null; }
    const status = Number(upstream.statusCode) || 502;
    const mapped = [400, 404, 409, 413, 415, 422, 503].includes(status) ? status : 502;
    const message = (data && (data.error || data.message)) || `Worker returned HTTP ${status}.`;
    const code = (data && data.code) || 'VIDEO_EXPORT_FAILED';
    throw httpError(mapped, message, code);
  }

  if (!db.metrics || typeof db.metrics !== 'object') db.metrics = {};
  if (!db.metrics.exportFormats || typeof db.metrics.exportFormats !== 'object') {
    db.metrics.exportFormats = { srt: 0, vtt: 0, txt: 0, json: 0, mp4: 0 };
  }
  db.metrics.exportFormats.mp4 = (Number(db.metrics.exportFormats.mp4) || 0) + 1;
  saveDb();

  const label = project.title || job.filename || 'video';
  addLog({
    level: 'info',
    category: 'system',
    message: `User exported burned-in MP4 with Sorani subtitles: ${label}`,
    meta: { jobId: job.id, projectId: project.id, userId: user.id },
    actor: { id: user.id, username: user.username, role: user.role || 'user' },
    ip: clientIp(req),
  });
  addActivity('job', `MP4 burned-in export: ${label}`, { jobId: job.id, projectId: project.id, userId: user.id });

  const safeStem = String(label)
    .replace(/\.[^/.]+$/, '')
    .replace(/[^0-9A-Za-z._-]+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 80) || 'kurdsub-video';
  const headers = {
    'Content-Type': 'video/mp4',
    'Content-Disposition': `attachment; filename="${safeStem}.mp4"`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (upstream.headers['content-length']) headers['Content-Length'] = upstream.headers['content-length'];
  res.writeHead(200, headers);
  upstream.on('error', () => { try { res.end(); } catch (e) { /* ignore */ } });
  res.on('close', () => {
    if (!res.writableEnded) upstream.destroy();
  });
  upstream.pipe(res);
}

/* ================= PROJECTS (persisted per logged-in user) ================= */
function normalizeProjectTitle(value, fallback = 'Untitled Project') {
  const title = String(value ?? '').trim().slice(0, 140);
  return title || fallback;
}

function validateProjectSegments(raw) {
  const segments = normalizeProjectSegments(raw);
  return segments.map((seg) => ({
    id: seg.id,
    start: seg.start,
    end: seg.end,
    en: seg.en,
    ckb: seg.ckb,
  }));
}

const pendingRefinements = new Set();

function refinementConfigured() {
  return Boolean(process.env.SUBTITLE_REFINE_API_KEY?.trim() && process.env.SUBTITLE_REFINE_MODEL?.trim());
}

async function handleSubtitleRefinement(req, projectId) {
  const user = await requireStudioAuth(req);
  findOwnedProject(user, projectId);
  const db = getDb();
  if (!db.settings.subtitleRefinementEnabled || !refinementConfigured()) {
    throw httpError(403, 'External subtitle refinement is disabled.', 'REFINEMENT_DISABLED');
  }
  const { en, ckb, duration } = await readJsonBody(req, 48 * 1024);
  if (typeof en !== 'string' || typeof ckb !== 'string' || !en.trim() || en.length > 5000 || ckb.length > 5000) {
    throw httpError(400, 'Provide an English subtitle and a Sorani draft of up to 5000 characters each.');
  }
  if (pendingRefinements.has(user.id)) {
    throw httpError(429, 'Wait for the current subtitle refinement to finish.');
  }
  const durationNumber = Number(duration);
  const durationSeconds = Number.isFinite(durationNumber) && durationNumber > 0 && durationNumber <= 3600
    ? durationNumber
    : null;
  const glossary = selectGlossaryTerms(
    en,
    mergeProjectGlossary(db.glossary, user.translationGlossary),
  );
  let endpoint;
  try {
    endpoint = new URL(process.env.SUBTITLE_REFINE_API_URL || 'https://api.openai.com/v1/chat/completions');
  } catch {
    endpoint = null;
  }
  if (!endpoint || endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) {
    throw httpError(503, 'The refinement provider needs a valid HTTPS API URL.', 'REFINEMENT_CONFIG');
  }
  pendingRefinements.add(user.id);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(25000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.SUBTITLE_REFINE_API_KEY.trim()}`,
      },
      body: JSON.stringify({
        model: process.env.SUBTITLE_REFINE_MODEL.trim(),
        messages: buildSubtitleRefinementMessages({ en, ckb, durationSeconds, glossary }),
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('Provider rejected the request.');
    }
    const reader = response.body.getReader();
    const chunks = [];
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 128 * 1024) {
        await reader.cancel();
        throw new Error('Provider response is too large.');
      }
      chunks.push(value);
    }
    const result = JSON.parse(Buffer.concat(chunks).toString('utf8')).choices?.[0]?.message?.content;
    if (typeof result !== 'string' || !result.trim() || result.trim().length > 5000) throw new Error('Invalid result.');
    return { ckb: result.trim() };
  } catch {
    throw httpError(502, 'The external refinement provider could not complete this request.', 'REFINEMENT_FAILED');
  } finally {
    pendingRefinements.delete(user.id);
  }
}

async function handleProjectsList(req) {
  const user = await requireStudioAuth(req);
  const db = getDb();
  for (const job of db.jobs.filter(j => j.userId === user.id && ['queued', 'running'].includes(j.status))) {
    if (await syncJobFromWorker(db, job)) saveDb();
  }
  const projects = db.projects
    .filter((p) => p.userId === user.id)
    .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))
    .map(publicProject);
  return { projects };
}

async function handleProjectCreate(req) {
  const user = await requireStudioAuth(req);
  const db = getDb();
  const body = await readJsonBody(req, 4 * 1024 * 1024);
  const existing = db.projects.filter((p) => p.userId === user.id);
  if (existing.length >= 200) {
    throw httpError(400, 'Project limit reached (200). Delete an old project before saving a new one.', 'PROJECT_LIMIT');
  }

  let jobId = null;
  if (body.jobId) {
    const job = db.jobs.find((j) => j.id === String(body.jobId) && j.userId === user.id);
    if (!job) throw httpError(404, 'Linked job not found.', 'JOB_NOT_FOUND');
    jobId = job.id;
  }
  const now = new Date().toISOString();
  const linkedJob = jobId ? db.jobs.find((j) => j.id === jobId) : null;
  const title = normalizeProjectTitle(body.title, linkedJob ? titleFromFilename(linkedJob.filename) : 'Untitled Project');
  const audioName = String(body.audioName || '').trim().slice(0, 255) || 'audio';
  const extension = extensionForMedia(
    body.extension,
    linkedJob && linkedJob.extension,
    extensionFromFilename(linkedJob && linkedJob.filename),
    extensionFromFilename(audioName),
  );
  const project = {
    id: makeRecordId('proj'),
    userId: user.id,
    jobId,
    title,
    audioName,
    extension,
    isVideo: body.isVideo !== undefined
      ? Boolean(body.isVideo)
      : (Boolean(linkedJob && linkedJob.isVideo) || isVideoExtension(extension)),
    duration: parsePositiveNumber(body.duration, 0),
    segments: validateProjectSegments(body.segments || []),
    subtitleStyle: normalizeSubtitleStyle(body.subtitleStyle),
    createdAt: now,
    updatedAt: now,
  };
  db.projects.unshift(project);
  if (jobId) {
    const job = db.jobs.find((j) => j.id === jobId);
    if (job && !job.projectId) job.projectId = project.id;
  }
  saveDb();
  return { project: publicProject(project) };
}

async function handleProjectUpdate(req, projectId) {
  const user = await requireStudioAuth(req);
  const db = getDb();
  const project = findOwnedProject(user, projectId);
  const body = await readJsonBody(req, 4 * 1024 * 1024);
  if (body.title !== undefined) project.title = normalizeProjectTitle(body.title, project.title);
  if (body.audioName !== undefined) project.audioName = String(body.audioName || '').trim().slice(0, 255) || project.audioName;
  if (body.duration !== undefined) project.duration = parsePositiveNumber(body.duration, Number(project.duration) || 0);
  if (body.segments !== undefined) {
    // Keep segment ids stable where supplied; normalizeProjectSegments preserves them.
    project.segments = validateProjectSegments(body.segments);
  }
  if (body.subtitleStyle !== undefined) {
    project.subtitleStyle = normalizeSubtitleStyle(body.subtitleStyle);
  }
  if (!project.extension || typeof project.isVideo !== 'boolean') {
    const media = projectMediaInfo(project);
    if (media.extension) project.extension = media.extension;
    project.isVideo = media.isVideo;
  }
  project.updatedAt = new Date().toISOString();
  saveDb();
  return { project: publicProject(project) };
}

async function handleProjectDelete(req, projectId) {
  const user = await requireStudioAuth(req);
  const db = getDb();
  const project = findOwnedProject(user, projectId);
  db.projects = db.projects.filter((p) => p.id !== project.id);
  saveDb();
  return { ok: true, id: project.id };
}

async function handleProjectsClear(req) {
  const user = await requireStudioAuth(req);
  const db = getDb();
  const before = db.projects.length;
  db.projects = db.projects.filter((p) => p.userId !== user.id);
  saveDb();
  return { ok: true, removed: before - db.projects.length };
}

/* ================= ADMIN REAL FILES / MODEL SYNC ================= */
function listRealUploadedFiles(db) {
  return (db.jobs || [])
    .map((job) => ({
      id: job.id,
      jobId: job.id,
      filename: job.filename || 'audio',
      extension: extensionForMedia(job.extension, extensionFromFilename(job.filename)),
      isVideo: Boolean(job.isVideo) || isVideoExtension(job.extension || job.filename),
      sizeBytes: Number(job.sizeBytes) || Math.round((Number(job.fileSizeMb) || 0) * 1024 * 1024),
      fileSizeMb: Number(job.fileSizeMb) || 0,
      userId: job.userId || null,
      userName: job.userName || 'Unknown user',
      userEmail: job.userEmail || '',
      status: job.status || 'queued',
      durationSec: Number(job.durationSec) || 0,
      projectId: job.projectId || null,
      createdAt: job.createdAt || null,
      updatedAt: job.updatedAt || null,
    }))
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
}

async function handleAdminFiles() {
  await syncAllJobsFromWorker();
  const items = listRealUploadedFiles(getDb());
  return { items, total: items.length, generatedAt: new Date().toISOString() };
}

/* ================= SERIALIZERS / VALIDATION ================= */
function publicUser(user) {
  if (!user) return null;
  const fullName = String(user.fullName || user.name || user.username || '').trim();
  const lastActive = user.lastActiveAt || user.lastActive || user.createdAt || null;
  return {
    id: user.id,
    username: user.username || '',
    fullName,
    // `name` is kept as an alias so existing admin/studio UI code continues to work.
    name: fullName,
    email: user.email || '',
    role: user.role || 'user',
    plan: user.plan || 'local',
    status: user.status || 'active',
    trialDaysLeft: Number(user.trialDaysLeft) || 0,
    trialStartedAt: user.trialStartedAt || null,
    filesUsed: Number(user.filesUsed) || 0,
    filesLimit: Number(user.filesLimit) || 5,
    createdAt: user.createdAt || null,
    lastActiveAt: lastActive,
    lastActive,
  };
}

function publicJob(job) {
  const { logs, ...rest } = job;
  return rest;
}

function findUserOr404(id) {
  const user = getDb().users.find((u) => u.id === id);
  if (!user) throw httpError(404, 'User not found.', 'USER_NOT_FOUND');
  return user;
}

function findJobOr404(id) {
  const job = getDb().jobs.find((j) => j.id === id);
  if (!job) throw httpError(404, 'Job not found.', 'JOB_NOT_FOUND');
  return job;
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

function planStateFor(db, planId) {
  const raw = db && db.plans && db.plans[planId] ? db.plans[planId] : null;
  return {
    id: planId,
    label: PLAN_LABELS[planId] || (raw && raw.label) || planId,
    locked: raw && typeof raw.locked === 'boolean' ? raw.locked : true,
    message: raw && typeof raw.message === 'string' ? raw.message : '',
  };
}

function publicPlans(db) {
  const out = {};
  for (const id of PLAN_VALUES) out[id] = planStateFor(db, id);
  return out;
}

function publicConfig() {
  const db = getDb();
  const s = db.settings || {};
  return {
    siteName: 'KurdSub',
    maintenanceMode: Boolean(s.maintenanceMode),
    maintenanceMessage: String(s.maintenanceMessage || ''),
    backendApiUrl: String(s.backendApiUrl || ''),
    announcement: {
      enabled: Boolean(s.announcement && s.announcement.enabled),
      message: String((s.announcement && s.announcement.message) || ''),
      tone: String((s.announcement && s.announcement.tone) || 'info'),
    },
    upload: {
      maxFileSizeMb: Number(s.maxFileSizeMb) || 500,
      allowedExtensions: Array.isArray(s.allowedExtensions) && s.allowedExtensions.length
        ? s.allowedExtensions
        : ALLOWED_EXTENSIONS,
    },
    models: {
      whisper: process.env.WHISPER_MODEL || 'small.en',
      translation: `nllb-200-distilled-${process.env.NLLB_VARIANT || '1.3b'}-int8`,
      device: 'cpu',
    },
    subtitleRefinementEnabled: Boolean(s.subtitleRefinementEnabled && refinementConfigured()),
    plans: publicPlans(db),
    updatedAt: s.updatedAt || null,
  };
}

function validateSettingsPayload(body, current) {
  const errors = [];
  const next = {
    ...current,
    announcement: { ...(current.announcement || { enabled: false, message: '', tone: 'info' }) },
  };
  if (body.subtitleRefinementEnabled !== undefined) {
    if (typeof body.subtitleRefinementEnabled !== 'boolean') errors.push('subtitleRefinementEnabled must be a boolean.');
    else if (body.subtitleRefinementEnabled && !refinementConfigured()) errors.push('Configure the refinement API key and model on the server first.');
    else next.subtitleRefinementEnabled = body.subtitleRefinementEnabled;
  }

  if (body.backendApiUrl !== undefined) {
    const rawUrl = String(body.backendApiUrl || '').trim().replace(/\/+$/, '');
    if (!rawUrl) {
      next.backendApiUrl = '';
    } else {
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('Invalid protocol');
        next.backendApiUrl = rawUrl;
      } catch (e) {
        errors.push('Backend API URL must be a valid http(s) URL or empty.');
      }
    }
  }
  if (body.maxFileSizeMb !== undefined) {
    const mb = Number(body.maxFileSizeMb);
    if (!Number.isFinite(mb) || mb < 1 || mb > 4096) errors.push('Max file size must be between 1 and 4096 MB.');
    else next.maxFileSizeMb = Math.round(mb);
  }
  if (body.allowedExtensions !== undefined) {
    if (!Array.isArray(body.allowedExtensions)) {
      errors.push('allowedExtensions must be an array.');
    } else {
      const cleaned = [...new Set(body.allowedExtensions.map((e) => String(e).toLowerCase().replace(/^\./, '').trim()))];
      const invalid = cleaned.filter((e) => !ALLOWED_EXTENSIONS.includes(e));
      if (invalid.length) errors.push(`Unsupported extensions: ${invalid.join(', ')}.`);
      else if (cleaned.length === 0) errors.push('At least one allowed extension is required.');
      else next.allowedExtensions = ALLOWED_EXTENSIONS.filter((e) => cleaned.includes(e));
    }
  }
  if (body.maintenanceMode !== undefined) {
    if (typeof body.maintenanceMode !== 'boolean') errors.push('maintenanceMode must be a boolean.');
    else next.maintenanceMode = body.maintenanceMode;
  }
  if (body.maintenanceMessage !== undefined) {
    const msg = String(body.maintenanceMessage || '').trim();
    if (msg.length > 500) errors.push('Maintenance message must be 500 characters or fewer.');
    else next.maintenanceMessage = msg;
  }
  if (body.announcement !== undefined) {
    if (!body.announcement || typeof body.announcement !== 'object') {
      errors.push('announcement must be an object.');
    } else {
      const a = body.announcement;
      if (a.enabled !== undefined) {
        if (typeof a.enabled !== 'boolean') errors.push('announcement.enabled must be a boolean.');
        else next.announcement.enabled = a.enabled;
      }
      if (a.message !== undefined) {
        const msg = String(a.message || '').trim();
        if (msg.length > 300) errors.push('Announcement message must be 300 characters or fewer.');
        else next.announcement.message = msg;
      }
      if (a.tone !== undefined) {
        if (!ANNOUNCEMENT_TONES.includes(a.tone)) errors.push('announcement.tone must be info, warning, or success.');
        else next.announcement.tone = a.tone;
      }
      if (next.announcement.enabled && !next.announcement.message) {
        errors.push('An announcement message is required when the announcement is enabled.');
      }
    }
  }

  return { errors, settings: next };
}

/* ================= REGULAR USER AUTH HANDLERS ================= */
async function handleUserRegister(req, res) {
  const ip = clientIp(req);
  const body = await readJsonBody(req, 16 * 1024);

  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  const rawFullName = typeof body.fullName === 'string'
    ? body.fullName.trim()
    : (typeof body.name === 'string' ? body.name.trim() : '');

  if (!USERNAME_RE.test(username)) {
    throw httpError(400, 'Username must be 3–24 characters using only letters, numbers, and underscores.', 'INVALID_USERNAME');
  }
  if (!isValidEmail(email)) {
    throw httpError(400, 'Enter a valid email address.', 'INVALID_EMAIL');
  }
  if (password.length < 8) {
    throw httpError(400, 'Password must be at least 8 characters.', 'WEAK_PASSWORD');
  }
  if (password.length > 200) {
    throw httpError(400, 'Password must be 200 characters or fewer.', 'INVALID_PASSWORD');
  }
  if (rawFullName && rawFullName.length > 80) {
    throw httpError(400, 'Full name must be 80 characters or fewer.', 'INVALID_FULLNAME');
  }

  // Username and email uniqueness are enforced case-insensitively.
  if (findUserByUsername(username)) {
    throw httpError(409, 'Username already taken.', 'USERNAME_TAKEN');
  }
  if (findUserByEmail(email)) {
    throw httpError(409, 'Email is already registered.', 'EMAIL_TAKEN');
  }

  const db = getDb();
  const now = new Date().toISOString();
  const fullName = rawFullName || username;

  // Role is always forced to "user": public registration can never create an
  // admin or super_admin, even if the request body includes a role field.
  const user = {
    id: makeRecordId('usr'),
    username,
    fullName,
    name: fullName,
    email,
    passwordHash: createPasswordHash(password),
    role: 'user',
    plan: 'local',
    trialDaysLeft: 0,
    trialStartedAt: null,
    filesUsed: 0,
    filesLimit: 5,
    status: 'active',
    createdAt: now,
    lastActiveAt: now,
    lastActive: now,
  };

  db.users.push(user);
  saveDb();

  const session = createUserSession(user);
  addLog({
    level: 'info',
    category: 'auth',
    message: `New user registered: @${user.username} (${user.email})`,
    meta: { userId: user.id, username: user.username, plan: user.plan },
    actor: { id: user.id, username: user.username, role: user.role },
    ip,
  });
  addActivity('signup', `New signup: ${user.fullName} (@${user.username})`, {
    userId: user.id,
    username: user.username,
    plan: user.plan,
  });

  sendJson(res, 201, {
    user: publicUser(user),
    message: 'Account created successfully.',
  }, {
    'Set-Cookie': buildUserSessionCookie(session.token, req),
  });
}

async function handleUserLogin(req, res) {
  const ip = clientIp(req);
  const rate = checkUserLoginRate(ip);
  if (rate.blocked) {
    sendJson(res, 429, {
      error: 'Too many sign-in attempts. Please try again later.',
      code: 'RATE_LIMITED',
      retryAfterSec: rate.retryAfterSec,
    }, { 'Retry-After': String(rate.retryAfterSec) });
    return;
  }

  const body = await readJsonBody(req, 8 * 1024);
  const identifier = String(
    body.identifier !== undefined ? body.identifier : (body.username || body.email || '')
  ).trim();
  const password = typeof body.password === 'string' ? body.password : '';

  if (!identifier || !password) {
    throw httpError(400, 'Username/email and password are required.', 'INVALID_INPUT');
  }

  const user = findUserByIdentifier(identifier);
  const verified = Boolean(user && user.passwordHash && verifyPasswordHash(password, user.passwordHash));
  if (!verified) {
    registerUserLoginFailure(ip);
    addLog({
      level: 'warn',
      category: 'auth',
      message: 'Failed user sign-in attempt',
      meta: { identifier },
      ip,
    });
    sendJson(res, 401, {
      error: 'Invalid username/email or password.',
      code: 'INVALID_CREDENTIALS',
    });
    return;
  }

  if (user.status !== 'active') {
    addLog({
      level: 'warn',
      category: 'auth',
      message: `Sign-in attempt for suspended user: @${user.username}`,
      meta: { userId: user.id, username: user.username },
      ip,
    });
    sendJson(res, 403, {
      error: 'This account has been suspended.',
      code: 'ACCOUNT_SUSPENDED',
    });
    return;
  }

  userLoginLimiter.delete(ip);
  const now = new Date().toISOString();
  user.lastActiveAt = now;
  user.lastActive = now;
  saveDb();

  const session = createUserSession(user);
  addLog({
    level: 'info',
    category: 'auth',
    message: `User signed in: @${user.username}`,
    meta: { userId: user.id, username: user.username },
    actor: { id: user.id, username: user.username, role: user.role || 'user' },
    ip,
  });

  sendJson(res, 200, {
    user: publicUser(user),
  }, {
    'Set-Cookie': buildUserSessionCookie(session.token, req),
  });
}

function handleUserLogout(req, res) {
  destroyUserSessionByRequest(req);
  sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearUserSessionCookie(req) });
}

function handleUserMe(req, res) {
  const auth = getUserSessionFromRequest(req);
  if (!auth.ok) {
    if (auth.suspended) {
      sendJson(res, 403, {
        error: 'This account has been suspended.',
        code: 'ACCOUNT_SUSPENDED',
      }, { 'Set-Cookie': buildClearUserSessionCookie(req) });
      return;
    }
    const headers = auth.expired ? { 'Set-Cookie': buildClearUserSessionCookie(req) } : {};
    sendJson(res, 401, { error: 'Not signed in.', code: 'UNAUTHENTICATED' }, headers);
    return;
  }
  touchUserActivity(auth.user);
  sendJson(res, 200, { user: publicUser(auth.user) });
}

async function handleUserPasswordChange(req, res) {
  const auth = getUserSessionFromRequest(req);
  if (!auth.ok) {
    throw httpError(401, 'Authentication required.', 'UNAUTHENTICATED');
  }
  const body = await readJsonBody(req, 8 * 1024);
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

  if (!auth.user.passwordHash || !verifyPasswordHash(currentPassword, auth.user.passwordHash)) {
    throw httpError(400, 'Current password is incorrect.', 'INVALID_CURRENT_PASSWORD');
  }
  if (newPassword.length < 8) {
    throw httpError(400, 'New password must be at least 8 characters.', 'WEAK_PASSWORD');
  }
  if (newPassword.length > 200) {
    throw httpError(400, 'New password must be 200 characters or fewer.', 'INVALID_PASSWORD');
  }

  auth.user.passwordHash = createPasswordHash(newPassword);
  saveDb();
  addLog({
    level: 'info',
    category: 'auth',
    message: `User changed password: @${auth.user.username}`,
    meta: { userId: auth.user.id, username: auth.user.username },
    ip: clientIp(req),
  });
  sendJson(res, 200, { ok: true });
}

async function handleUserProfileUpdate(req, res) {
  const auth = getUserSessionFromRequest(req);
  if (!auth.ok) {
    throw httpError(401, 'Authentication required.', 'UNAUTHENTICATED');
  }
  const body = await readJsonBody(req, 16 * 1024);

  let nextFullName = auth.user.fullName || auth.user.name || '';
  if (body.fullName !== undefined || body.name !== undefined) {
    const raw = body.fullName !== undefined ? body.fullName : body.name;
    if (typeof raw !== 'string') throw httpError(400, 'Full name must be a string.', 'INVALID_FULLNAME');
    nextFullName = raw.trim();
    if (!nextFullName) throw httpError(400, 'Enter your full name.', 'INVALID_FULLNAME');
    if (nextFullName.length > 80) throw httpError(400, 'Full name must be 80 characters or fewer.', 'INVALID_FULLNAME');
  }

  let nextEmail = normalizeEmail(auth.user.email);
  if (body.email !== undefined) {
    nextEmail = normalizeEmail(body.email);
    if (!isValidEmail(nextEmail)) throw httpError(400, 'Enter a valid email address.', 'INVALID_EMAIL');
    const conflict = findUserByEmail(nextEmail);
    if (conflict && conflict.id !== auth.user.id) {
      throw httpError(409, 'Email is already registered.', 'EMAIL_TAKEN');
    }
  }

  auth.user.fullName = nextFullName;
  auth.user.name = nextFullName;
  auth.user.email = nextEmail;
  saveDb();
  addLog({
    level: 'info',
    category: 'auth',
    message: `User updated profile: @${auth.user.username}`,
    meta: { userId: auth.user.id, username: auth.user.username },
    ip: clientIp(req),
  });
  sendJson(res, 200, { user: publicUser(auth.user) });
}

/* ================= ROUTE HANDLERS ================= */
async function handleLogin(req, res) {
  const ip = clientIp(req);
  const rate = checkLoginRate(ip);
  if (rate.blocked) {
    sendJson(res, 429, { error: 'Too many sign-in attempts. Please try again later.', code: 'RATE_LIMITED', retryAfterSec: rate.retryAfterSec }, { 'Retry-After': String(rate.retryAfterSec) });
    return;
  }

  const body = await readJsonBody(req, 8 * 1024);
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';

  if (!email || !password) {
    throw httpError(400, 'Email and password are required.', 'INVALID_INPUT');
  }

  const result = authenticateAdmin(email, password);
  if (!result || result.suspended) {
    registerLoginFailure(ip);
    addLog({
      level: 'warn',
      category: 'auth',
      message: result && result.suspended ? 'Sign-in attempt for suspended admin account' : 'Failed admin sign-in attempt',
      meta: { email },
      ip,
    });
    sendJson(res, result && result.suspended ? 403 : 401, {
      error: result && result.suspended ? 'This admin account is suspended.' : 'Invalid email or password.',
    });
    return;
  }

  loginLimiter.delete(ip);
  markAdminLogin(result.admin);
  const session = createSession(result.admin);
  addLog({
    level: 'info',
    category: 'auth',
    message: `Admin signed in: ${result.admin.email}`,
    meta: { role: result.admin.role },
    actor: { id: result.admin.id, email: result.admin.email, role: result.admin.role },
    ip,
  });

  sendJson(res, 200, {
    user: {
      id: result.admin.id,
      name: result.admin.name,
      email: result.admin.email,
      role: result.admin.role,
    },
    csrfToken: session.csrfToken,
    idleTimeoutMinutes: getIdleTimeoutMinutes(),
  }, {
    'Set-Cookie': buildSessionCookie(session.token, req),
  });
}

async function handleLogout(req, res) {
  const auth = getSessionFromRequest(req);
  const sessionTokenSession = destroySessionByRequest(req);
  apiLimiter.delete(sessionTokenSession ? sessionTokenSession.token : '');
  if (auth.ok) {
    addLog({
      level: 'info',
      category: 'auth',
      message: `Admin signed out: ${auth.admin.email}`,
      actor: { id: auth.admin.id, email: auth.admin.email, role: auth.admin.role },
      ip: clientIp(req),
    });
  }
  sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie(req) });
}

async function handleUsersList(url) {
  const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
  const plan = url.searchParams.get('plan') || '';
  const status = url.searchParams.get('status') || '';

  const db = getDb();
  const summary = { total: db.users.length, byPlan: { local: 0, trial: 0, pro: 0, team: 0 }, active: 0, suspended: 0 };
  for (const u of db.users) {
    if (summary.byPlan[u.plan] !== undefined) summary.byPlan[u.plan] += 1;
    if (u.status === 'suspended') summary.suspended += 1;
    else summary.active += 1;
  }

  let users = [...db.users];
  if (q) {
    users = users.filter((u) => {
      const haystack = `${u.username || ''} ${u.fullName || u.name || ''} ${u.email || ''} ${u.id || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }
  if (PLAN_VALUES.includes(plan)) users = users.filter((u) => u.plan === plan);
  if (status === 'active' || status === 'suspended') users = users.filter((u) => u.status === status);
  users.sort((a, b) => new Date(b.lastActiveAt || b.lastActive || b.createdAt) - new Date(a.lastActiveAt || a.lastActive || a.createdAt));

  const paged = paginate(users, url.searchParams.get('page'), url.searchParams.get('limit'), 10);
  return { ...paged, items: paged.items.map(publicUser), summary };
}

async function handleUserAction(req, auth, action, userId, url) {
  // Admin plan overrides intentionally ignore global plan locks: an admin can
  // always assign any plan to a specific user from Admin -> Users.
  const user = findUserOr404(userId);
  const ip = clientIp(req);

  if (action === 'extend-trial') {
    const body = await readJsonBody(req, 16 * 1024);
    const days = body.days === undefined ? 7 : Number(body.days);
    if (!Number.isInteger(days) || days < 1 || days > 30) {
      throw httpError(400, 'Days must be a whole number between 1 and 30.', 'INVALID_DAYS');
    }
    user.trialDaysLeft = Math.min(90, Math.max(0, Number(user.trialDaysLeft) || 0) + days);
    if (user.plan === 'local' || user.plan === 'trial') {
      user.plan = 'trial';
      if (!user.trialStartedAt) user.trialStartedAt = new Date().toISOString();
    }
    saveDb();
    audit(req, auth, `extended trial for ${user.name} by ${days} day(s)`, user.email, { userId: user.id, days, trialDaysLeft: user.trialDaysLeft });
    addActivity('admin', `Admin extended trial for ${user.name} (+${days} days)`, { userId: user.id });
    return { user: publicUser(user) };
  }

  if (action === 'reset-trial') {
    user.plan = 'trial';
    user.trialDaysLeft = 14;
    user.trialStartedAt = new Date().toISOString();
    user.filesUsed = 0;
    saveDb();
    audit(req, auth, `reset 14-day free trial for ${user.name}`, user.email, { userId: user.id });
    addActivity('admin', `Admin reset 14-day trial for ${user.name}`, { userId: user.id });
    return { user: publicUser(user) };
  }

  if (action === 'reset-counter') {
    user.filesUsed = 0;
    saveDb();
    audit(req, auth, `reset trial upload counter for ${user.name}`, user.email, { userId: user.id });
    return { user: publicUser(user) };
  }

  if (action === 'plan') {
    const body = await readJsonBody(req, 16 * 1024);
    const plan = String(body.plan || '');
    if (!PLAN_VALUES.includes(plan)) throw httpError(400, 'Invalid plan.', 'INVALID_PLAN');
    const previous = user.plan;
    user.plan = plan;
    if (plan === 'trial') {
      user.trialDaysLeft = Math.max(1, Number(user.trialDaysLeft) || 14);
      if (!user.trialStartedAt) user.trialStartedAt = new Date().toISOString();
    } else if (plan === 'local') {
      user.trialDaysLeft = 0;
    } else {
      user.trialDaysLeft = 0;
    }
    saveDb();
    audit(req, auth, `changed plan for ${user.name} from ${previous} to ${plan}`, user.email, { userId: user.id, previous, plan });
    addActivity('admin', `Admin changed ${user.name} to ${plan}`, { userId: user.id });
    return { user: publicUser(user) };
  }

  if (action === 'status') {
    const body = await readJsonBody(req, 16 * 1024);
    const status = String(body.status || '');
    if (status !== 'active' && status !== 'suspended') throw httpError(400, 'Invalid status.', 'INVALID_STATUS');
    user.status = status;
    saveDb();
    audit(req, auth, `${status === 'suspended' ? 'suspended' : 'reactivated'} account for ${user.name}`, user.email, { userId: user.id, status });
    addActivity('admin', `Admin ${status === 'suspended' ? 'suspended' : 'reactivated'} ${user.name}`, { userId: user.id });
    return { user: publicUser(user) };
  }

  throw httpError(404, 'Unknown user action.', 'UNKNOWN_ACTION');
}

async function handleJobsList(url) {
  await syncAllJobsFromWorker();
  const db = getDb();
  const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
  const status = url.searchParams.get('status') || '';

  let jobs = [...db.jobs];
  if (q) {
    jobs = jobs.filter((j) =>
      j.filename.toLowerCase().includes(q)
      || String(j.userName || '').toLowerCase().includes(q)
      || String(j.userEmail || '').toLowerCase().includes(q)
      || j.id.toLowerCase().includes(q)
    );
  }
  if (JOB_STATUSES.includes(status)) jobs = jobs.filter((j) => j.status === status);
  jobs.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  const paged = paginate(jobs, url.searchParams.get('page'), url.searchParams.get('limit'), 10);
  return {
    ...paged,
    items: paged.items.map(publicJob),
    counts: queueCounts(db),
    generatedAt: new Date().toISOString(),
  };
}

async function handleJobAction(req, auth, action, jobId) {
  const db = getDb();
  const job = findJobOr404(jobId);
  const pushAdminLog = (line) => {
    if (!job.logs || typeof job.logs !== 'object') job.logs = { ffmpeg: [], whisper: [], nllb: [] };
    if (!Array.isArray(job.logs.ffmpeg)) job.logs.ffmpeg = [];
    job.logs.ffmpeg.push(`${new Date().toISOString()}  [admin] ${line}`);
  };

  if (action === 'logs') {
    const changed = await syncJobFromWorker(db, job, { force: true });
    if (changed) saveDb();
    return {
      job: publicJob(job),
      logs: job.logs || { ffmpeg: [], whisper: [], nllb: [] },
    };
  }

  if (action === 'retry') {
    if (job.status !== 'failed' && job.status !== 'cancelled') {
      throw httpError(400, 'Only failed or cancelled jobs can be retried.', 'JOB_NOT_RETRYABLE');
    }
    const res = await workerRetryJob(job.id);
    if (!res.ok) {
      throw httpError([400, 404, 409].includes(Number(res.status)) ? Number(res.status) : 502, res.error || 'Could not queue this job for retry on the AI worker.', 'JOB_NOT_RETRYABLE');
    }
    pushAdminLog(`Retried by ${auth.admin.email}.`);
    await syncJobFromWorker(db, job, { force: true });
    saveDb();
    audit(req, auth, `retried job ${job.filename}`, job.id, { jobId: job.id });
    addActivity('admin', `Admin retried failed job: ${job.filename}`, { jobId: job.id });
    addLog({ level: 'info', category: 'system', message: `Admin retried job: ${job.filename}`, meta: { jobId: job.id, admin: auth.admin.email } });
    return { job: publicJob(job) };
  }

  if (action === 'cancel') {
    if (job.status !== 'queued' && job.status !== 'running') {
      throw httpError(400, 'Only queued or running jobs can be cancelled.', 'JOB_NOT_CANCELLABLE');
    }
    const res = await workerCancelJob(job.id);
    if (!res.ok) {
      throw httpError([400, 404, 409].includes(Number(res.status)) ? Number(res.status) : 502, res.error || 'Could not cancel this job on the AI worker.', 'JOB_NOT_CANCELLABLE');
    }
    pushAdminLog(`Cancelled by ${auth.admin.email} (stuck job cleanup).`);
    await syncJobFromWorker(db, job, { force: true });
    saveDb();
    audit(req, auth, `cancelled job ${job.filename}`, job.id, { jobId: job.id });
    addActivity('admin', `Admin cancelled job: ${job.filename}`, { jobId: job.id });
    addLog({ level: 'info', category: 'system', message: `Admin cancelled job: ${job.filename}`, meta: { jobId: job.id, admin: auth.admin.email } });
    return { job: publicJob(job) };
  }

  if (action === 'delete') {
    const res = await workerDeleteJob(job.id);
    if (!res.ok && Number(res.status) !== 404) {
      throw httpError(502, res.error || 'Could not delete the job files from the AI worker.', 'WORKER_UNAVAILABLE');
    }
    db.jobs = db.jobs.filter((j) => j.id !== jobId);
    db.projects = (db.projects || []).filter((p) => p.jobId !== jobId);
    saveDb();
    audit(req, auth, `deleted job ${job.filename} and associated files`, job.id, { jobId: job.id, fileSizeMb: job.fileSizeMb });
    addActivity('admin', `Admin deleted job and files: ${job.filename}`, { jobId: job.id });
    addLog({ level: 'info', category: 'system', message: `Admin deleted job and uploaded files: ${job.filename}`, meta: { jobId: job.id, admin: auth.admin.email } });
    return { ok: true, id: jobId };
  }

  throw httpError(404, 'Unknown job action.', 'UNKNOWN_ACTION');
}

async function handleSettingsUpdate(req, auth) {
  if (!sessionHasRole(auth.admin, ['super_admin'])) {
    addLog({
      level: 'warn',
      category: 'api_error',
      message: 'Forbidden: non-super_admin attempted to update system settings',
      meta: { admin: auth.admin.email, role: auth.admin.role },
      ip: clientIp(req),
    });
    throw httpError(403, 'Only super administrators can change system settings.', 'FORBIDDEN_ROLE');
  }
  const db = getDb();
  const body = await readJsonBody(req, 64 * 1024);
  const { errors, settings } = validateSettingsPayload(body, db.settings);
  if (errors.length) throw httpError(400, errors.join(' '), 'VALIDATION_FAILED');

  db.settings = {
    ...settings,
    updatedAt: new Date().toISOString(),
    updatedBy: auth.admin.email,
  };
  saveDb();
  audit(req, auth, 'updated system settings', null, {
    backendApiUrl: db.settings.backendApiUrl,
    maintenanceMode: db.settings.maintenanceMode,
    announcementEnabled: db.settings.announcement.enabled,
    maxFileSizeMb: db.settings.maxFileSizeMb,
    allowedExtensions: db.settings.allowedExtensions,
  });
  if (settings.maintenanceMode !== undefined) {
    addActivity('system', `Maintenance mode ${db.settings.maintenanceMode ? 'enabled' : 'disabled'} by ${auth.admin.name}`, { maintenanceMode: db.settings.maintenanceMode });
  }
  return { settings: db.settings };
}

async function handleAdminPlanUpdate(req, auth, planId) {
  const db = getDb();
  if (!db.plans || !db.plans[planId]) throw httpError(404, 'Plan not found.', 'PLAN_NOT_FOUND');
  const plan = db.plans[planId];
  const body = await readJsonBody(req, 16 * 1024);

  if (body.locked !== undefined && typeof body.locked !== 'boolean') {
    throw httpError(400, 'locked must be a boolean.', 'VALIDATION_FAILED');
  }
  let nextMessage = typeof plan.message === 'string' ? plan.message : '';
  if (body.message !== undefined) {
    if (typeof body.message !== 'string') throw httpError(400, 'message must be a string.', 'VALIDATION_FAILED');
    nextMessage = body.message.trim();
    if (nextMessage.length > 120) throw httpError(400, 'Plan status message must be 120 characters or fewer.', 'VALIDATION_FAILED');
  }
  if (body.locked === undefined && body.message === undefined) {
    throw httpError(400, 'Provide locked and/or message to update.', 'VALIDATION_FAILED');
  }

  plan.id = planId;
  plan.label = PLAN_LABELS[planId] || plan.label || planId;
  plan.locked = body.locked === undefined ? plan.locked !== false : body.locked;
  plan.message = nextMessage;
  plan.updatedAt = new Date().toISOString();
  plan.updatedBy = auth.admin.email;
  saveDb();

  const verb = plan.locked ? 'locked' : 'unlocked';
  audit(req, auth, `${verb} plan "${plan.label}"`, plan.label, {
    plan: planId,
    locked: plan.locked,
    message: plan.message,
  });
  addActivity('system', `Admin ${verb} plan: ${plan.label}`, { plan: planId, locked: plan.locked });
  return { plan, plans: db.plans };
}

async function handleAdminPlansLockAll(req, auth) {
  const db = getDb();
  const body = await readJsonBody(req, 16 * 1024);
  if (typeof body.locked !== 'boolean') throw httpError(400, 'locked must be a boolean.', 'VALIDATION_FAILED');
  const now = new Date().toISOString();
  for (const planId of PLAN_VALUES) {
    if (!db.plans[planId]) continue;
    db.plans[planId].locked = body.locked;
    db.plans[planId].updatedAt = now;
    db.plans[planId].updatedBy = auth.admin.email;
  }
  saveDb();

  const verb = body.locked ? 'locked' : 'unlocked';
  audit(req, auth, `${verb} all plans`, null, { locked: body.locked, plans: PLAN_VALUES });
  addActivity('system', `Admin ${verb} all plans`, { locked: body.locked });
  return { plans: db.plans };
}

async function handleGlossaryCreate(req, auth) {
  const body = await readJsonBody(req, 32 * 1024);
  const en = String(body.en || '').trim();
  const ckb = String(body.ckb || '').trim();
  const category = String(body.category || 'General').trim() || 'General';
  if (!en || !ckb) throw httpError(400, 'English term and Kurdish Sorani translation are required.', 'INVALID_INPUT');
  if (en.length > 200 || ckb.length > 300 || category.length > 60) throw httpError(400, 'Term is too long.', 'INVALID_INPUT');

  const db = getDb();
  if (db.glossary.some((g) => g.en.toLowerCase() === en.toLowerCase())) {
    throw httpError(409, `A glossary term for "${en}" already exists.`, 'DUPLICATE_TERM');
  }
  const item = {
    id: makeRecordId('glo'),
    en,
    ckb,
    category,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  db.glossary.unshift(item);
  saveDb();
  audit(req, auth, `added glossary term "${en}"`, item.id, { en, ckb, category });
  return { item };
}

async function handleGlossaryUpdate(req, auth, id) {
  const db = getDb();
  const item = db.glossary.find((g) => g.id === id);
  if (!item) throw httpError(404, 'Glossary term not found.', 'TERM_NOT_FOUND');
  const body = await readJsonBody(req, 32 * 1024);
  const en = body.en !== undefined ? String(body.en).trim() : item.en;
  const ckb = body.ckb !== undefined ? String(body.ckb).trim() : item.ckb;
  const category = body.category !== undefined ? (String(body.category).trim() || 'General') : item.category;
  if (!en || !ckb) throw httpError(400, 'English term and Kurdish Sorani translation are required.', 'INVALID_INPUT');
  if (en.length > 200 || ckb.length > 300 || category.length > 60) throw httpError(400, 'Term is too long.', 'INVALID_INPUT');
  if (db.glossary.some((g) => g.id !== id && g.en.toLowerCase() === en.toLowerCase())) {
    throw httpError(409, `A glossary term for "${en}" already exists.`, 'DUPLICATE_TERM');
  }
  item.en = en;
  item.ckb = ckb;
  item.category = category;
  item.updatedAt = new Date().toISOString();
  saveDb();
  audit(req, auth, `updated glossary term "${en}"`, item.id, { en, ckb, category });
  return { item };
}

async function handleGlossaryDelete(req, auth, id) {
  const db = getDb();
  const item = db.glossary.find((g) => g.id === id);
  if (!item) throw httpError(404, 'Glossary term not found.', 'TERM_NOT_FOUND');
  db.glossary = db.glossary.filter((g) => g.id !== id);
  saveDb();
  audit(req, auth, `deleted glossary term "${item.en}"`, item.id, { en: item.en, ckb: item.ckb });
  return { ok: true, id };
}

function handleGlossaryExport() {
  const db = getDb();
  return {
    version: 1,
    sourceLanguage: 'en',
    targetLanguage: 'ckb_Arab',
    exportedAt: new Date().toISOString(),
    total: db.glossary.length,
    terms: db.glossary.map((g) => ({ en: g.en, ckb: g.ckb, category: g.category })),
  };
}

async function handleGlossaryImport(req, auth) {
  const body = await readJsonBody(req, 1024 * 1024);
  const rawTerms = Array.isArray(body) ? body : Array.isArray(body.terms) ? body.terms : null;
  if (!rawTerms) throw httpError(400, 'JSON must contain a "terms" array.', 'INVALID_INPUT');
  if (rawTerms.length > 5000) throw httpError(400, 'Import is limited to 5000 terms per file.', 'TOO_MANY_TERMS');

  const db = getDb();
  const existingByEn = new Map(db.glossary.map((g) => [g.en.toLowerCase(), g]));
  let added = 0;
  let updated = 0;
  let skipped = 0;
  const seen = new Set();

  for (const raw of rawTerms) {
    if (!raw || typeof raw !== 'object') {
      skipped += 1;
      continue;
    }
    const en = String(raw.en || '').trim();
    const ckb = String(raw.ckb || '').trim();
    const category = String(raw.category || 'General').trim() || 'General';
    if (!en || !ckb || en.length > 200 || ckb.length > 300 || category.length > 60) {
      skipped += 1;
      continue;
    }
    const key = en.toLowerCase();
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    const existing = existingByEn.get(key);
    if (existing) {
      existing.ckb = ckb;
      existing.category = category;
      existing.updatedAt = new Date().toISOString();
      updated += 1;
    } else {
      const item = {
        id: makeRecordId('glo'),
        en,
        ckb,
        category,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      db.glossary.unshift(item);
      existingByEn.set(key, item);
      added += 1;
    }
  }
  saveDb();
  audit(req, auth, `imported glossary (${added} added, ${updated} updated, ${skipped} skipped)`, 'glossary', { added, updated, skipped });
  return { added, updated, skipped, total: db.glossary.length };
}

async function handleLogsList(url) {
  const db = getDb();
  const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
  const level = url.searchParams.get('level') || '';
  const category = url.searchParams.get('category') || '';

  let logs = [...db.logs];
  if (LOG_LEVELS.includes(level)) logs = logs.filter((l) => l.level === level);
  if (LOG_CATEGORIES.includes(category)) logs = logs.filter((l) => l.category === category);
  if (q) {
    logs = logs.filter((l) => {
      const text = [
        l.message,
        l.category,
        l.level,
        l.actor && l.actor.email,
        l.ip,
        l.meta ? JSON.stringify(l.meta) : '',
      ].join(' ').toLowerCase();
      return text.includes(q);
    });
  }
  const paged = paginate(logs, url.searchParams.get('page'), url.searchParams.get('limit'), 25);
  return { ...paged, categories: LOG_CATEGORIES, levels: LOG_LEVELS };
}

/* ================= MAIN ROUTER ================= */
function methodNotAllowed() {
  throw httpError(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
}

export async function handleApiRequest(req, res, url) {
  const pathname = url.pathname;
  const method = (req.method || 'GET').toUpperCase();

  try {
    // Public config can be read cross-origin? Only same-origin is needed; no CORS headers are emitted.
    if (pathname === '/api/public/config') {
      if (method !== 'GET') methodNotAllowed();
      sendJson(res, 200, publicConfig());
      return;
    }

    if (pathname === '/api/auth/glossary') {
      const user = await requireStudioAuth(req);
      if (method === 'GET') {
        sendJson(res, 200, { terms: user.translationGlossary || [] });
        return;
      }
      if (method !== 'PUT') methodNotAllowed();
      if (!hasValidOrigin(req)) throw httpError(403, 'Cross-origin requests are not allowed.');
      const { terms } = await readJsonBody(req, 64 * 1024);
      if (!Array.isArray(terms) || terms.length > 200) {
        throw httpError(400, 'Provide up to 200 glossary entries.', 'INVALID_GLOSSARY');
      }
      const unique = new Map();
      for (const row of terms) {
        const en = typeof row?.en === 'string' ? row.en.trim().replace(/\s+/g, ' ') : '';
        const ckb = typeof row?.ckb === 'string' ? row.ckb.trim().replace(/\s+/g, ' ') : '';
        if (!en || !ckb || en.length > 160 || ckb.length > 160) {
          throw httpError(400, 'Each glossary entry needs English and Sorani text (up to 160 characters each).', 'INVALID_GLOSSARY');
        }
        unique.set(en.toLowerCase(), { en, ckb });
      }
      user.translationGlossary = [...unique.values()];
      saveDb();
      sendJson(res, 200, { terms: user.translationGlossary });
      return;
    }

    // ---- Regular user authentication ----
    if (pathname === '/api/auth/me') {
      if (method !== 'GET') methodNotAllowed();
      handleUserMe(req, res);
      return;
    }

    if (
      pathname === '/api/auth/register'
      || pathname === '/api/auth/login'
      || pathname === '/api/auth/logout'
      || pathname === '/api/auth/password'
      || pathname === '/api/auth/profile'
    ) {
      const allowedMethod = pathname === '/api/auth/profile' ? 'PUT' : 'POST';
      if (method !== allowedMethod) methodNotAllowed();
      if (!hasValidOrigin(req)) {
        sendJson(res, 403, { error: 'Cross-origin requests are not allowed.', code: 'ORIGIN_FORBIDDEN' });
        return;
      }
      if (pathname === '/api/auth/register') {
        await handleUserRegister(req, res);
        return;
      }
      if (pathname === '/api/auth/login') {
        await handleUserLogin(req, res);
        return;
      }
      if (pathname === '/api/auth/logout') {
        handleUserLogout(req, res);
        return;
      }
      if (pathname === '/api/auth/password') {
        await handleUserPasswordChange(req, res);
        return;
      }
      await handleUserProfileUpdate(req, res);
      return;
    }

    // Public plan availability and lock enforcement for regular users.
    if (pathname === '/api/plans') {
      if (method !== 'GET') methodNotAllowed();
      sendJson(res, 200, { plans: publicPlans(getDb()) });
      return;
    }

    if (pathname === '/api/plans/select' || pathname === '/api/trial/start') {
      if (method !== 'POST') methodNotAllowed();
      if (!hasValidOrigin(req)) {
        sendJson(res, 403, { error: 'Cross-origin requests are not allowed.', code: 'ORIGIN_FORBIDDEN' });
        return;
      }
      const db = getDb();
      const body = await readJsonBody(req, 16 * 1024);
      const requestedPlan = pathname === '/api/trial/start'
        ? 'trial'
        : String(body.plan || '').trim().toLowerCase();
      if (!PLAN_VALUES.includes(requestedPlan)) {
        sendJson(res, 400, { error: 'Invalid plan. Choose local, trial, pro, or team.', code: 'INVALID_PLAN' });
        return;
      }
      const state = planStateFor(db, requestedPlan);
      if (state.locked) {
        sendJson(res, 403, {
          error: 'This plan is currently locked by the administrator.',
          code: 'PLAN_LOCKED',
          plan: requestedPlan,
          statusMessage: state.message || '',
        });
        return;
      }
      const session = getUserSessionFromRequest(req);
      if (!session.ok) {
        if (session.suspended) throw httpError(403, 'This account has been suspended.', 'ACCOUNT_SUSPENDED');
        // Public callers can check availability. Account changes require a session.
        sendJson(res, 200, { ok: true, plan: requestedPlan, label: state.label, locked: false, signInRequired: true });
        return;
      }
      const user = session.user;
      if (requestedPlan === 'trial' && !user.trialStartedAt) {
        user.trialStartedAt = new Date().toISOString();
        user.trialDaysLeft = 14;
      }
      user.plan = requestedPlan;
      saveDb();
      sendJson(res, 200, { ok: true, plan: requestedPlan, label: state.label, locked: false, user: publicUser(user) });
      return;
    }

    // ---- Signed-in studio API: real uploads/jobs + backend-persisted projects ----
    if (pathname === '/api/jobs') {
      if (method !== 'GET' && method !== 'POST') methodNotAllowed();
      if (method === 'POST' && !hasValidOrigin(req)) {
        sendJson(res, 403, { error: 'Cross-origin requests are not allowed.', code: 'ORIGIN_FORBIDDEN' });
        return;
      }
      if (method === 'POST') {
        await handleCreateUserJob(req, res);
        return;
      }
      sendJson(res, 200, await handleListUserJobs(req));
      return;
    }

    const jobAudioMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/audio$/);
    if (jobAudioMatch) {
      if (method !== 'GET') methodNotAllowed();
      await handleUserJobAudio(req, res, decodeURIComponent(jobAudioMatch[1]));
      return;
    }

    const jobExportMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/export\/([^/]+)$/);
    if (jobExportMatch) {
      if (method !== 'GET') methodNotAllowed();
      await handleExportUserJob(req, res, decodeURIComponent(jobExportMatch[1]), decodeURIComponent(jobExportMatch[2]));
      return;
    }

    const jobItemMatch = pathname.match(/^\/api\/jobs\/([^/]+)$/);
    if (jobItemMatch) {
      const jobId = decodeURIComponent(jobItemMatch[1]);
      if (method === 'GET') {
        sendJson(res, 200, await handleGetUserJob(req, jobId));
        return;
      }
      if (method === 'DELETE') {
        if (!hasValidOrigin(req)) {
          sendJson(res, 403, { error: 'Cross-origin requests are not allowed.', code: 'ORIGIN_FORBIDDEN' });
          return;
        }
        sendJson(res, 200, await handleDeleteUserJob(req, jobId));
        return;
      }
      methodNotAllowed();
    }

    if (pathname === '/api/projects') {
      if (!['GET', 'POST', 'DELETE'].includes(method)) methodNotAllowed();
      if (method !== 'GET' && !hasValidOrigin(req)) {
        sendJson(res, 403, { error: 'Cross-origin requests are not allowed.', code: 'ORIGIN_FORBIDDEN' });
        return;
      }
      if (method === 'GET') {
        sendJson(res, 200, await handleProjectsList(req));
        return;
      }
      if (method === 'POST') {
        sendJson(res, 201, await handleProjectCreate(req));
        return;
      }
      sendJson(res, 200, await handleProjectsClear(req));
      return;
    }

    const projectVideoExportMatch = pathname.match(/^\/api\/projects\/([^/]+)\/export-video$/);
    if (projectVideoExportMatch) {
      if (method !== 'POST') methodNotAllowed();
      if (!hasValidOrigin(req)) {
        sendJson(res, 403, { error: 'Cross-origin requests are not allowed.', code: 'ORIGIN_FORBIDDEN' });
        return;
      }
      await handleExportProjectVideo(req, res, decodeURIComponent(projectVideoExportMatch[1]));
      return;
    }

    const refinementMatch = pathname.match(/^\/api\/projects\/([^/]+)\/refine-subtitle$/);
    if (refinementMatch) {
      if (method !== 'POST') methodNotAllowed();
      if (!hasValidOrigin(req)) throw httpError(403, 'Cross-origin requests are not allowed.');
      sendJson(res, 200, await handleSubtitleRefinement(req, decodeURIComponent(refinementMatch[1])));
      return;
    }

    const projectItemMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
    if (projectItemMatch) {
      const projectId = decodeURIComponent(projectItemMatch[1]);
      if (!['GET', 'PUT', 'DELETE'].includes(method)) methodNotAllowed();
      if (method !== 'GET' && !hasValidOrigin(req)) {
        sendJson(res, 403, { error: 'Cross-origin requests are not allowed.', code: 'ORIGIN_FORBIDDEN' });
        return;
      }
      if (method === 'GET') {
        const user = await requireStudioAuth(req);
        sendJson(res, 200, { project: publicProject(findOwnedProject(user, projectId)) });
        return;
      }
      if (method === 'PUT') {
        sendJson(res, 200, await handleProjectUpdate(req, projectId));
        return;
      }
      sendJson(res, 200, await handleProjectDelete(req, projectId));
      return;
    }

    if (!pathname.startsWith('/api/admin')) {
      sendJson(res, 404, { error: 'API endpoint not found.' });
      return;
    }

    // Reject cross-origin mutating requests (defense in depth on top of SameSite cookies + CSRF token).
    if (method !== 'GET' && method !== 'HEAD' && !hasValidOrigin(req)) {
      addLog({ level: 'warn', category: 'api_error', message: 'Blocked cross-origin admin API request', meta: { method, path: pathname }, ip: clientIp(req) });
      sendJson(res, 403, { error: 'Cross-origin requests are not allowed.', code: 'ORIGIN_FORBIDDEN' });
      return;
    }

    if (pathname === '/api/admin/auth/login') {
      if (method !== 'POST') methodNotAllowed();
      await handleLogin(req, res);
      return;
    }

    if (pathname === '/api/admin/auth/logout') {
      if (method !== 'POST') methodNotAllowed();
      await handleLogout(req, res);
      return;
    }

    const auth = getSessionFromRequest(req);
    if (!auth.ok) {
      sendJson(res, 401, {
        error: auth.expired ? 'Your admin session expired. Please sign in again.' : 'Authentication required.',
        code: auth.expired ? 'SESSION_EXPIRED' : 'UNAUTHENTICATED',
      });
      return;
    }

    // Strictly require an admin role; regular studio users have no admin session.
    if (!sessionHasRole(auth.admin, ['admin', 'super_admin'])) {
      sendJson(res, 403, { error: 'Admin access is required.', code: 'FORBIDDEN_ROLE' });
      return;
    }

    const ip = clientIp(req);
    const rate = checkApiRate(auth.session, ip);
    if (rate.blocked) {
      sendJson(res, 429, { error: 'Too many requests. Please slow down.', code: 'RATE_LIMITED', retryAfterSec: rate.retryAfterSec }, { 'Retry-After': String(rate.retryAfterSec) });
      return;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      const csrfHeader = String(req.headers['x-csrf-token'] || '');
      const expected = String(auth.session.csrfToken || '');
      if (!csrfHeader || csrfHeader.length !== expected.length || csrfHeader !== expected) {
        sendJson(res, 403, { error: 'Invalid CSRF token. Please refresh and try again.', code: 'CSRF_INVALID' });
        return;
      }
    }

    // ---- Session ----
    if (pathname === '/api/admin/session') {
      if (method !== 'GET') methodNotAllowed();
      sendJson(res, 200, {
        user: auth.admin,
        csrfToken: auth.session.csrfToken,
        idleTimeoutMinutes: auth.idleTimeoutMinutes,
        sessionExpiresAt: new Date(Date.now() + auth.idleTimeoutMinutes * 60 * 1000).toISOString(),
        serverTime: new Date().toISOString(),
      });
      return;
    }

    // ---- Dashboard & Health (real worker + host metrics) ----
    if (pathname === '/api/admin/dashboard') {
      if (method !== 'GET') methodNotAllowed();
      sendJson(res, 200, await buildAdminDashboardPayload());
      return;
    }

    if (pathname === '/api/admin/health') {
      if (method !== 'GET') methodNotAllowed();
      sendJson(res, 200, await buildAdminHealthPayload());
      return;
    }

    // ---- AI model manager (proxied to local worker) ----
    if (pathname === '/api/admin/models') {
      if (method !== 'GET') methodNotAllowed();
      const r = await workerJson('/api/admin/models', { timeoutMs: 15000 });
      if (!r.ok) {
        sendJson(res, r.status >= 400 ? r.status : 502, {
          error: r.error || 'Worker model API is unavailable.',
          code: (r.data && r.data.code) || 'WORKER_UNAVAILABLE',
        });
        return;
      }
      sendJson(res, 200, r.data || { models: [] });
      return;
    }

    const modelActionMatch = pathname.match(/^\/api\/admin\/models\/([a-z0-9._-]+)\/(download|load|unload)$/i);
    if (modelActionMatch) {
      if (method !== 'POST') methodNotAllowed();
      const modelId = decodeURIComponent(modelActionMatch[1]).toLowerCase();
      const action = decodeURIComponent(modelActionMatch[2]).toLowerCase();
      const r = await workerJson(`/api/admin/models/${encodeURIComponent(modelId)}/${action}`, { method: 'POST', timeoutMs: 30000 });
      if (!r.ok) {
        const status = Number(r.status) || 502;
        audit(req, auth, `failed to ${action} AI model ${modelId}`, modelId, { modelId, action, status, error: r.error || null });
        sendJson(res, status >= 400 ? status : 502, {
          error: r.error || `Could not ${action} model.`,
          code: (r.data && r.data.code) || 'WORKER_MODEL_ACTION_FAILED',
          ...(r.data && r.data.details ? { details: r.data.details } : {}),
        });
        return;
      }
      const data = r.data || {};
      audit(req, auth, `${action} AI model ${modelId}`, modelId, { modelId, action, status: r.status });
      addLog({
        level: 'info',
        category: 'admin_audit',
        message: `Admin ${action}ed AI model: ${modelId}`,
        meta: { modelId, action },
        actor: { id: auth.admin.id, email: auth.admin.email, role: auth.admin.role },
        ip: clientIp(req),
      });
      addActivity('admin', `AI model ${action}: ${modelId}`, { modelId, action });
      sendJson(res, 200, data);
      return;
    }

    const modelDeleteMatch = pathname.match(/^\/api\/admin\/models\/([a-z0-9._-]+)$/i);
    if (modelDeleteMatch) {
      if (method !== 'DELETE') methodNotAllowed();
      const modelId = decodeURIComponent(modelDeleteMatch[1]).toLowerCase();
      const r = await workerJson(`/api/admin/models/${encodeURIComponent(modelId)}`, { method: 'DELETE', timeoutMs: 30000 });
      if (!r.ok) {
        const status = Number(r.status) || 502;
        audit(req, auth, `failed to delete AI model ${modelId}`, modelId, { modelId, action: 'delete', status, error: r.error || null });
        sendJson(res, status >= 400 ? status : 502, {
          error: r.error || 'Could not delete model.',
          code: (r.data && r.data.code) || 'WORKER_MODEL_ACTION_FAILED',
        });
        return;
      }
      audit(req, auth, `deleted AI model ${modelId}`, modelId, { modelId, action: 'delete' });
      addLog({
        level: 'info',
        category: 'admin_audit',
        message: `Admin deleted AI model: ${modelId}`,
        meta: { modelId, action: 'delete' },
        actor: { id: auth.admin.id, email: auth.admin.email, role: auth.admin.role },
        ip: clientIp(req),
      });
      addActivity('admin', `AI model deleted: ${modelId}`, { modelId, action: 'delete' });
      sendJson(res, 200, r.data || { ok: true, modelId });
      return;
    }

    // ---- Real uploaded files ----
    if (pathname === '/api/admin/files') {
      if (method !== 'GET') methodNotAllowed();
      sendJson(res, 200, await handleAdminFiles());
      return;
    }

    // ---- Users ----
    if (pathname === '/api/admin/users') {
      if (method !== 'GET') methodNotAllowed();
      sendJson(res, 200, await handleUsersList(url));
      return;
    }

    const userActionMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/(extend-trial|reset-trial|reset-counter|plan|status)$/);
    if (userActionMatch) {
      if (method !== 'POST') methodNotAllowed();
      const userId = decodeURIComponent(userActionMatch[1]);
      sendJson(res, 200, await handleUserAction(req, auth, userActionMatch[2], userId, url));
      return;
    }

    // ---- Jobs ----
    if (pathname === '/api/admin/jobs') {
      if (method !== 'GET') methodNotAllowed();
      sendJson(res, 200, await handleJobsList(url));
      return;
    }

    const jobLogsMatch = pathname.match(/^\/api\/admin\/jobs\/([^/]+)\/logs$/);
    if (jobLogsMatch) {
      if (method !== 'GET') methodNotAllowed();
      sendJson(res, 200, await handleJobAction(req, auth, 'logs', decodeURIComponent(jobLogsMatch[1])));
      return;
    }

    const jobActionMatch = pathname.match(/^\/api\/admin\/jobs\/([^/]+)\/(retry|cancel)$/);
    if (jobActionMatch) {
      if (method !== 'POST') methodNotAllowed();
      sendJson(res, 200, await handleJobAction(req, auth, jobActionMatch[2], decodeURIComponent(jobActionMatch[1])));
      return;
    }

    const jobDeleteMatch = pathname.match(/^\/api\/admin\/jobs\/([^/]+)$/);
    if (jobDeleteMatch) {
      if (method !== 'DELETE') methodNotAllowed();
      sendJson(res, 200, await handleJobAction(req, auth, 'delete', decodeURIComponent(jobDeleteMatch[1])));
      return;
    }

    // ---- Plan controls ----
    if (pathname === '/api/admin/plans') {
      if (method !== 'GET') methodNotAllowed();
      sendJson(res, 200, { plans: getDb().plans });
      return;
    }

    if (pathname === '/api/admin/plans/lock-all') {
      if (method !== 'POST') methodNotAllowed();
      sendJson(res, 200, await handleAdminPlansLockAll(req, auth));
      return;
    }

    const adminPlanMatch = pathname.match(/^\/api\/admin\/plans\/(local|trial|pro|team)$/);
    if (adminPlanMatch) {
      if (method !== 'PUT') methodNotAllowed();
      sendJson(res, 200, await handleAdminPlanUpdate(req, auth, adminPlanMatch[1]));
      return;
    }

    // ---- Settings ----
    if (pathname === '/api/admin/settings') {
      if (method === 'GET') {
        const healthPayload = await buildAdminHealthPayload();
        const db = getDb();
        sendJson(res, 200, {
          settings: db.settings,
          plans: db.plans,
          environment: {
            nodeEnv: process.env.NODE_ENV || 'development',
            dataDir: process.env.UNDERTONE_DATA_DIR || './data',
            sessionTimeoutMinutes: getIdleTimeoutMinutes(),
            adminApiBase: '/api/admin',
            publicConfigPath: '/api/public/config',
            workerUrl: WORKER_URL,
            workerOnline: Boolean(healthPayload.workerOnline),
            workerError: healthPayload.workerError || null,
            workerHealth: healthPayload.workerHealth || null,
            refinementConfigured: refinementConfigured(),
          },
          canEdit: sessionHasRole(auth.admin, ['super_admin']),
          updatedAt: db.settings.updatedAt || null,
          updatedBy: db.settings.updatedBy || null,
        });
        return;
      }
      if (method === 'PUT') {
        sendJson(res, 200, await handleSettingsUpdate(req, auth));
        return;
      }
      methodNotAllowed();
    }

    // ---- Glossary ----
    if (pathname === '/api/admin/glossary/export') {
      if (method !== 'GET') methodNotAllowed();
      const payload = handleGlossaryExport();
      sendJson(res, 200, payload, { 'Content-Disposition': 'attachment; filename="kurdsub-glossary.json"' });
      return;
    }

    if (pathname === '/api/admin/glossary/import') {
      if (method !== 'POST') methodNotAllowed();
      sendJson(res, 200, await handleGlossaryImport(req, auth));
      return;
    }

    if (pathname === '/api/admin/glossary') {
      if (method === 'GET') {
        const db = getDb();
        const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
        const items = q
          ? db.glossary.filter((g) => g.en.toLowerCase().includes(q) || g.ckb.toLowerCase().includes(q) || String(g.category || '').toLowerCase().includes(q))
          : [...db.glossary];
        sendJson(res, 200, { items, total: items.length });
        return;
      }
      if (method === 'POST') {
        sendJson(res, 201, await handleGlossaryCreate(req, auth));
        return;
      }
      methodNotAllowed();
    }

    const glossaryItemMatch = pathname.match(/^\/api\/admin\/glossary\/([^/]+)$/);
    if (glossaryItemMatch) {
      const id = decodeURIComponent(glossaryItemMatch[1]);
      if (method === 'PUT') {
        sendJson(res, 200, await handleGlossaryUpdate(req, auth, id));
        return;
      }
      if (method === 'DELETE') {
        sendJson(res, 200, await handleGlossaryDelete(req, auth, id));
        return;
      }
      methodNotAllowed();
    }

    // ---- Logs ----
    if (pathname === '/api/admin/logs') {
      if (method !== 'GET') methodNotAllowed();
      sendJson(res, 200, await handleLogsList(url));
      return;
    }

    sendJson(res, 404, { error: 'API endpoint not found.' });
  } catch (err) {
    const status = Number(err && err.status) || 500;
    if (status >= 500) {
      try {
        addLog({
          level: 'error',
          category: 'api_error',
          message: `Unhandled admin API error: ${err && err.message ? err.message : 'unknown'}`,
          meta: { method, path: pathname },
          ip: clientIp(req),
        });
      } catch (e) {
        // ignore logging failure
      }
      console.error('[admin-api]', err);
    }
    if (!res.headersSent) {
      sendJson(res, status, {
        error: status >= 500 ? 'Internal server error.' : (err && err.message) || 'Request failed.',
        code: (err && err.code) || undefined,
      }, status === 405 ? { Allow: 'GET, POST, PUT, DELETE' } : {});
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}
