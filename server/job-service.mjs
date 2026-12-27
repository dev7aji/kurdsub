/**
 * Real job/project/health service bridging the Node control plane with the
 * local CPU AI worker. No simulated progress, demo timers, or fake workers.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  workerHealth,
  workerGetJob,
  workerListJobs,
  workerCancelJob,
  workerRetryJob,
  workerDeleteJob,
  WORKER_URL,
} from './worker-client.mjs';
import {
  getDb,
  saveDb,
  makeRecordId,
  addLog,
  addActivity,
  queueCounts,
} from './admin-store.mjs';

export const EXPORT_FORMATS = ['srt', 'vtt', 'txt', 'json'];
export const VIDEO_EXTENSIONS = ['mp4', 'mkv', 'mov', 'webm'];

export function extensionFromFilename(filename) {
  const name = String(filename || '').trim();
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

export function extensionForMedia(...candidates) {
  for (const candidate of candidates) {
    const ext = String(candidate || '').trim().toLowerCase().replace(/^\./, '');
    if (ext) return ext;
  }
  return '';
}

export function isVideoExtension(extOrName) {
  const raw = String(extOrName || '').trim().toLowerCase();
  if (VIDEO_EXTENSIONS.includes(raw)) return true;
  return VIDEO_EXTENSIONS.includes(extensionFromFilename(raw));
}

export const STAGE_LABELS = {
  queued: 'Waiting in the CPU queue',
  normalizing: 'Normalizing audio with FFmpeg (16 kHz mono PCM WAV)',
  transcribing: 'Transcribing English speech with faster-whisper (CPU INT8)',
  translating: 'Translating into Kurdish Sorani (ckb_Arab) with NLLB-200',
  finalizing: 'Building synchronized Sorani segments and RTL-safe exports',
  completed: 'Completed',
  failed: 'Processing failed',
  cancelled: 'Cancelled',
};

const LOG_BUCKETS = ['ffmpeg', 'whisper', 'nllb'];

function nowIso() {
  return new Date().toISOString();
}

export function titleFromFilename(filename) {
  return String(filename || 'Untitled Project')
    .replace(/\.[^/.]+$/, '')
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140) || 'Untitled Project';
}

export function toPublicSegments(rawSegments) {
  if (!Array.isArray(rawSegments)) return [];
  return rawSegments.map((seg, idx) => {
    const start = Math.max(0, Number(seg && seg.start) || 0);
    const end = Math.max(start, Number(seg && seg.end) || start + 0.5);
    return {
      id: `seg-${idx + 1}`,
      start: Math.round(start * 1000) / 1000,
      end: Math.round(end * 1000) / 1000,
      en: String((seg && (seg.en ?? seg.text)) || '').trim(),
      ckb: String((seg && (seg.ckb ?? seg.translation)) || '').trim(),
    };
  }).filter((seg) => seg.en || seg.ckb);
}

export function normalizeProjectSegments(rawSegments) {
  if (!Array.isArray(rawSegments)) return [];
  if (rawSegments.length > 5000) throw new Error('A project can contain at most 5000 segments.');
  return rawSegments.map((seg, idx) => {
    if (!seg || typeof seg !== 'object') throw new Error('Each segment must be an object.');
    const start = Number(seg.start);
    const end = Number(seg.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < 0) {
      throw new Error('Segment timestamps must be non-negative numbers.');
    }
    const en = String(seg.en ?? '').slice(0, 5000);
    const ckb = String(seg.ckb ?? '').slice(0, 5000);
    const id = typeof seg.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(seg.id) ? seg.id : `seg-${idx + 1}`;
    return {
      id,
      start: Math.round(start * 1000) / 1000,
      end: Math.round(Math.max(start, end) * 1000) / 1000,
      en,
      ckb,
    };
  });
}

export function categorizeLogs(lines) {
  const buckets = { ffmpeg: [], whisper: [], nllb: [] };
  const list = Array.isArray(lines) ? lines : [];
  for (const raw of list) {
    const line = String(raw || '').trim();
    if (!line) continue;
    const lower = line.toLowerCase();
    let key = 'ffmpeg';
    if (lower.includes('whisper') || lower.includes('transcrib') || lower.includes('vad')) key = 'whisper';
    else if (lower.includes('nllb') || lower.includes('translat') || lower.includes('sorani') || lower.includes('ckb')) key = 'nllb';
    buckets[key].push(line);
    if (buckets[key].length > 120) buckets[key].splice(0, buckets[key].length - 120);
  }
  return buckets;
}

export function flattenLogs(logs) {
  if (!logs || typeof logs !== 'object') return [];
  const out = [];
  for (const key of LOG_BUCKETS) {
    if (Array.isArray(logs[key])) out.push(...logs[key]);
  }
  return out.slice(-80);
}

function ensureJobLogs(job) {
  if (!job.logs || typeof job.logs !== 'object') job.logs = { ffmpeg: [], whisper: [], nllb: [] };
  for (const key of LOG_BUCKETS) {
    if (!Array.isArray(job.logs[key])) job.logs[key] = [];
  }
  return job.logs;
}

function applyProjectMediaFields(project, job) {
  if (!project || !job) return;
  const ext = extensionForMedia(job.extension, extensionFromFilename(job.filename), extensionFromFilename(project.audioName));
  if (ext && !project.extension) project.extension = ext;
  if (typeof project.isVideo !== 'boolean') {
    project.isVideo = Boolean(job.isVideo) || isVideoExtension(project.extension || ext);
  }
}

export function ensureProjectForJob(db, job) {
  if (!job || !job.userId) return null;
  if (job.projectId) {
    const existing = db.projects.find((p) => p.id === job.projectId);
    if (existing) {
      applyProjectMediaFields(existing, job);
      return existing;
    }
  }
  const existing = db.projects.find((p) => p.jobId === job.id && p.userId === job.userId);
  if (existing) {
    job.projectId = existing.id;
    applyProjectMediaFields(existing, job);
    return existing;
  }
  const now = nowIso();
  const segments = Array.isArray(job.segments) ? job.segments.map((s, idx) => ({
    id: `seg-${idx + 1}`,
    start: s.start,
    end: s.end,
    en: s.en,
    ckb: s.ckb,
  })) : [];
  const extension = extensionForMedia(job.extension, extensionFromFilename(job.filename));
  const project = {
    id: makeRecordId('proj'),
    userId: job.userId,
    jobId: job.id,
    title: titleFromFilename(job.filename),
    audioName: job.filename || 'audio',
    extension,
    isVideo: Boolean(job.isVideo) || isVideoExtension(extension),
    duration: Number(job.durationSec) || 0,
    segments,
    createdAt: now,
    updatedAt: now,
  };
  db.projects.unshift(project);
  job.projectId = project.id;
  return project;
}

/** Apply a worker job snapshot to a DB job record. Returns true when changed. */
function applyWorkerJob(db, job, w) {
  const beforeStatus = job.status;
  let changed = false;
  const workerStatus = String(w.status || 'queued');
  const mappedStatus = workerStatus === 'processing' ? 'running' : workerStatus;
  const nextStatus = ['queued', 'running', 'completed', 'failed', 'cancelled'].includes(mappedStatus) ? mappedStatus : job.status;

  const nextProgress = Math.max(0, Math.min(100, Math.round(Number(w.progress) || 0)));
  const nextStage = String(w.stage || (nextStatus === 'running' ? 'processing' : nextStatus));
  const nextLogs = categorizeLogs(w.logs);
  const nextSegments = nextStatus === 'completed' ? toPublicSegments(w.segments) : (Array.isArray(job.segments) ? job.segments : []);
  const nextError = w.error && typeof w.error === 'object'
    ? { code: String(w.error.code || 'PROCESSING_FAILED'), message: String(w.error.message || 'Processing failed.'), stage: w.error.stage || null }
    : null;

  const assign = (key, value) => {
    if (JSON.stringify(job[key]) !== JSON.stringify(value)) {
      job[key] = value;
      changed = true;
    }
  };

  assign('status', nextStatus);
  assign('progress', nextProgress);
  assign('stage', nextStage);
  if (w.whisper_model) assign('whisperModel', w.whisper_model);
  if (w.translation_model) assign('translationModel', w.translation_model);
  assign('segments', nextSegments);
  assign('error', nextError);
  assign('durationSec', Number(w.duration_sec) || Number(job.durationSec) || 0);
  assign('language', w.language || job.language || null);
  assign('startedAt', w.started_at || job.startedAt || null);
  assign('finishedAt', w.finished_at || job.finishedAt || null);
  assign('createdAt', w.created_at || job.createdAt);
  assign('logs', nextLogs);
  const nextExtension = extensionForMedia(w.extension, job.extension, extensionFromFilename(w.filename || job.filename));
  if (nextExtension) assign('extension', nextExtension);
  if (w.content_type) assign('contentType', String(w.content_type));
  if (typeof job.isVideo !== 'boolean') {
    job.isVideo = isVideoExtension(nextExtension);
    changed = true;
  }
  const nextUpdated = w.updated_at || nowIso();
  if (job.updatedAt !== nextUpdated) {
    job.updatedAt = nextUpdated;
  }

  if (nextStatus === 'completed' && (beforeStatus !== 'completed' || !job.projectId)) {
    job.projectId = job.projectId || null;
    ensureProjectForJob(db, job);
    changed = true;
    if (beforeStatus !== 'completed') {
      const durationMin = Math.round(((Number(job.durationSec) || 0) / 60) * 10) / 10;
      addLog({
        level: 'info',
        category: 'system',
        message: `Translation job completed: ${job.filename} (${(job.segments || []).length} segments)`,
        meta: { jobId: job.id, durationMin },
      });
      addActivity('job', `Translation job completed: ${job.filename}`, { jobId: job.id, durationMin, segments: (job.segments || []).length });
    }
  } else if (nextStatus === 'failed' && beforeStatus !== 'failed') {
    addLog({
      level: 'error',
      category: 'api_error',
      message: `Translation job failed: ${job.filename} — ${nextError ? nextError.message : 'unknown error'}`,
      meta: { jobId: job.id, code: nextError ? nextError.code : null },
    });
    addActivity('alert', `Job failed: ${job.filename}`, { jobId: job.id, code: nextError ? nextError.code : null });
  }

  return changed;
}

/** Sync a single DB job from the worker. Returns true when the record changed. */
export async function syncJobFromWorker(db, job, { force = false } = {}) {
  if (!job) return false;
  const active = job.status === 'queued' || job.status === 'running';
  if (!force && job.status === 'completed' && Array.isArray(job.segments) && job.segments.length) {
    if (!job.projectId) {
      const project = ensureProjectForJob(db, job);
      if (project) return true;
    }
    return false;
  }
  if (!force && !active && job.status !== 'failed' && job.status !== 'cancelled') return false;

  const res = await workerGetJob(job.id);
  if (res.ok && res.data && typeof res.data === 'object') {
    return applyWorkerJob(db, job, res.data);
  }
  if (res.status === 404 && active) {
    const was = job.status;
    job.status = 'failed';
    job.stage = 'failed';
    job.error = {
      code: 'WORKER_JOB_MISSING',
      message: 'The AI worker no longer has this job. Please upload the file again.',
      stage: 'failed',
    };
    job.finishedAt = nowIso();
    job.updatedAt = nowIso();
    ensureJobLogs(job).ffmpeg.push(`${nowIso()}  Job missing from worker storage.`);
    addLog({
      level: 'error',
      category: 'api_error',
      message: `Job disappeared from worker storage: ${job.filename}`,
      meta: { jobId: job.id, previousStatus: was },
    });
    addActivity('alert', `Job failed: ${job.filename} (worker lost job)`, { jobId: job.id });
    return true;
  }
  return false;
}

/** Sync all jobs against the worker's job list. Returns true when anything changed. */
export async function syncAllJobsFromWorker() {
  const db = getDb();
  if (!Array.isArray(db.jobs)) db.jobs = [];
  const res = await workerListJobs(200);
  let changed = false;
  if (res.ok && res.data && Array.isArray(res.data.jobs)) {
    const byId = new Map();
    for (const w of res.data.jobs) {
      if (w && w.id) byId.set(String(w.id), w);
    }
    for (const job of db.jobs) {
      const w = byId.get(job.id);
      if (w) {
        if (applyWorkerJob(db, job, w)) changed = true;
      }
    }
  }
  if (changed) saveDb();
  return changed;
}

export function publicUserJob(job) {
  if (!job) return null;
  const stage = job.stage || job.status || 'queued';
  const completed = job.status === 'completed';
  const id = encodeURIComponent(job.id);
  return {
    id: job.id,
    status: job.status,
    progress: Number(job.progress) || 0,
    stage,
    stageLabel: STAGE_LABELS[stage] || stage,
    filename: job.filename || '',
    durationSec: Number(job.durationSec) || 0,
    language: job.language || null,
    segments: Array.isArray(job.segments) ? job.segments : [],
    error: job.error || null,
    createdAt: job.createdAt || null,
    updatedAt: job.updatedAt || null,
    startedAt: job.startedAt || null,
    finishedAt: job.finishedAt || null,
    projectId: job.projectId || null,
    extension: extensionForMedia(job.extension, extensionFromFilename(job.filename)),
    isVideo: Boolean(job.isVideo) || isVideoExtension(job.extension || job.filename),
    audioUrl: `/api/jobs/${id}/audio`,
    exportUrls: completed
      ? { srt: `/api/jobs/${id}/export/srt`, vtt: `/api/jobs/${id}/export/vtt`, txt: `/api/jobs/${id}/export/txt`, json: `/api/jobs/${id}/export/json` }
      : {},
    logs: flattenLogs(job.logs),
  };
}

/* ===================== SUBTITLE EXPORTS (BOM + RTL) ===================== */
const BOM = '\uFEFF';
export function wrapRtl(text) {
  return `\u2067${String(text || '').trim()}\u2069`;
}
export function formatTimestamp(seconds, separator = '.') {
  let ms = Math.max(0, Math.round((Number(seconds) || 0) * 1000));
  const hours = Math.floor(ms / 3600000);
  ms -= hours * 3600000;
  const minutes = Math.floor(ms / 60000);
  ms -= minutes * 60000;
  const secs = Math.floor(ms / 1000);
  const millis = ms - secs * 1000;
  const pad = (n, width = 2) => String(n).padStart(width, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(secs)}${separator}${pad(millis, 3)}`;
}

export function exportMediaType(format) {
  return {
    srt: 'application/x-subrip; charset=utf-8',
    vtt: 'text/vtt; charset=utf-8',
    txt: 'text/plain; charset=utf-8',
    json: 'application/json; charset=utf-8',
  }[String(format).toLowerCase()] || 'application/octet-stream';
}

export function buildSubtitleExport(format, segments, { title = '', audioName = '', bilingual = false } = {}) {
  const fmt = String(format || '').toLowerCase();
  const list = Array.isArray(segments) ? segments : [];
  if (!EXPORT_FORMATS.includes(fmt)) throw new Error('Unsupported export format.');
  if (!list.length) throw new Error('No subtitle segments are available to export.');

  if (fmt === 'srt') {
    const blocks = list.map((seg, i) => {
      const text = wrapRtl(seg.ckb) + (bilingual ? `\n${seg.en}` : '');
      return `${i + 1}\n${formatTimestamp(seg.start, ',')} --> ${formatTimestamp(seg.end, ',')}\n${text}`;
    });
    return Buffer.from(`${BOM}${blocks.join('\n\n')}\n`, 'utf8');
  }
  if (fmt === 'vtt') {
    const cues = list.map((seg) => `${formatTimestamp(seg.start, '.')} --> ${formatTimestamp(seg.end, '.')}\n${wrapRtl(seg.ckb || seg.en || '')}`);
    return Buffer.from(`${BOM}WEBVTT\n\n${cues.join('\n\n')}\n`, 'utf8');
  }
  if (fmt === 'txt') {
    const lines = [BOM + (title ? `# ${title}` : '# KurdSub subtitle transcript'), ''];
    for (const seg of list) {
      lines.push(`[${formatTimestamp(seg.start, '.')} - ${formatTimestamp(seg.end, '.')}]`);
      lines.push(`EN: ${String(seg.en || '').trim()}`);
      lines.push(`CKB: ${wrapRtl(seg.ckb || '')}`);
      lines.push('');
    }
    return Buffer.from(`${lines.join('\n').replace(/\n+$/, '')}\n`, 'utf8');
  }
  const payload = {
    title: title || 'KurdSub subtitles',
    audioName: audioName || null,
    sourceLanguage: 'en',
    targetLanguage: 'ckb_Arab',
    encoding: 'UTF-8',
    rtlIsolated: true,
    segments: list.map((seg, i) => ({
      id: i + 1,
      start: Math.round((Number(seg.start) || 0) * 1000) / 1000,
      end: Math.round((Number(seg.end) || 0) * 1000) / 1000,
      en: String(seg.en || '').trim(),
      ckb: wrapRtl(seg.ckb || ''),
    })),
  };
  return Buffer.from(`${BOM}${JSON.stringify(payload, null, 2)}`, 'utf8');
}

/* ===================== REAL HEALTH / DASHBOARD ===================== */
const bytesToGb = (bytes) => Math.round((Number(bytes) / (1024 ** 3)) * 100) / 100;

function realOsSnapshot() {
  const total = os.totalmem();
  const free = os.freemem();
  let cpuPct = 0;
  try {
    const load = os.loadavg()[0];
    if (Number.isFinite(load) && os.cpus().length) cpuPct = Math.min(100, Math.round((load / os.cpus().length) * 100));
  } catch (e) {
    cpuPct = 0;
  }
  return {
    cpu_percent: cpuPct,
    cpu_count: os.cpus().length,
    processor: (os.cpus()[0] && os.cpus()[0].model) || 'CPU',
    memory: { total_mb: total / 1048576, available_mb: free / 1048576 },
  };
}

function realDiskSnapshot() {
  try {
    const candidates = [process.env.UNDERTONE_DATA_DIR, path.join(process.cwd(), 'data')].filter(Boolean);
    const target = candidates.find((dir) => fs.existsSync(dir)) || process.cwd();
    const stat = fs.statfsSync(target);
    const total = Number(stat.blocks) * Number(stat.bsize);
    const free = Number(stat.bavail) * Number(stat.bsize);
    return { total_gb: bytesToGb(total), free_gb: bytesToGb(free), used_gb: bytesToGb(total - free) };
  } catch (e) {
    return { total_gb: 0, free_gb: 0, used_gb: 0 };
  }
}

export function buildRealWorkers(db, health, reachable, workerError) {
  const sys = (health && health.system) || {};
  const snap = realOsSnapshot();
  const mem = sys.memory || snap.memory;
  const ramTotalGb = Math.round((Number(mem.total_mb) || 0) / 1024 * 10) / 10;
  const ramUsedGb = Math.round(Math.max(0, ((Number(mem.total_mb) || 0) - (Number(mem.available_mb) || 0))) / 1024 * 10) / 10;
  const cpuCount = Number(sys.cpu_count) || snap.cpu_count;
  const processor = `${(health && health.config && health.config.whisper_device) ? 'CPU-only' : 'Local'} · ${sys.processor || snap.processor} · ${cpuCount} vCPU`;

  let modelsLoaded = [];
  if (reachable && health && health.models) {
    const m = health.models;
    if (m.whisper && m.whisper.loaded) modelsLoaded.push(`faster-whisper ${m.whisper.model} (${m.whisper.compute_type || 'int8'})`);
    if (m.translation && m.translation.loaded) modelsLoaded.push(`NLLB-200 ${m.translation.model || '600M'} (${m.translation.backend || 'ct2'} INT8)`);
  } else if (!reachable) {
    modelsLoaded = [];
  }

  return [{
    id: 'local-cpu-worker',
    name: 'Local CPU AI Worker',
    type: 'cpu',
    status: reachable ? 'online' : 'offline',
    processor,
    cuda: false,
    gpuName: null,
    cpuUsagePct: reachable ? Math.max(0, Math.min(100, Math.round(Number(sys.cpu_percent ?? snap.cpu_percent)))) : 0,
    ramUsedGb,
    ramTotalGb,
    vramUsedGb: 0,
    vramTotalGb: 0,
    activeJobs: reachable && health && health.queue && health.queue.active_job_id ? 1 : 0,
    modelsLoaded,
    workerUrl: WORKER_URL,
    queueLength: reachable && health && health.queue ? Number(health.queue.length) || 0 : 0,
    degraded: Boolean(reachable && health && health.status !== 'ok'),
    error: reachable ? null : (workerError || 'Worker is unreachable.'),
  }];
}

export function buildRealStorage(db, health, reachable) {
  const sys = (health && health.system) || {};
  const disk = reachable && sys.disk ? sys.disk : realDiskSnapshot();
  const usedGb = Number(disk.used_gb) || 0;
  const totalGb = Number(disk.total_gb) || 0;
  return {
    usedGb: Math.round(usedGb * 100) / 100,
    totalGb: Math.round(totalGb * 100) / 100,
    audioFiles: Array.isArray(db.jobs) ? db.jobs.length : 0,
    percent: totalGb > 0 ? Math.round((usedGb / totalGb) * 1000) / 10 : 0,
  };
}

export async function collectRealHealth() {
  const res = await workerHealth(4000);
  const reachable = Boolean(res.ok && res.data && typeof res.data === 'object');
  const health = reachable ? res.data : null;
  const db = getDb();
  return {
    reachable,
    health,
    error: reachable ? null : (res.error || 'AI worker is offline.'),
    db,
  };
}

export async function buildAdminHealthPayload() {
  const info = await collectRealHealth();
  const { db, health, reachable, error } = info;
  const counts = queueCounts(db);
  if (reachable && health && health.queue && health.queue.counts) {
    // Worker counts are authoritative for queued/processing/completed/failed states.
    const wc = health.queue.counts;
    counts.queued = Number(wc.queued) || 0;
    counts.running = Number(wc.processing) || 0;
    counts.completed = Number(wc.completed) || 0;
    counts.failed = Number(wc.failed) || 0;
  }
  return {
    workers: buildRealWorkers(db, health, reachable, error),
    queue: counts,
    storage: buildRealStorage(db, health, reachable),
    workerOnline: reachable,
    workerError: error,
    workerHealth: health,
    generatedAt: nowIso(),
  };
}

export async function buildAdminDashboardPayload() {
  const syncChanged = await syncAllJobsFromWorker();
  const info = await collectRealHealth();
  const { db, health, reachable, error } = info;
  const counts = queueCounts(db);
  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;

  const userPlans = { local: 0, trial: 0, pro: 0, team: 0 };
  let suspended = 0;
  for (const user of db.users || []) {
    if (userPlans[user.plan] !== undefined) userPlans[user.plan] += 1;
    if (user.status === 'suspended') suspended += 1;
  }

  const completedJobs = (db.jobs || []).filter((j) => j.status === 'completed');
  const completedMinutes = completedJobs.reduce((sum, j) => sum + (Number(j.durationSec) || 0), 0) / 60;
  const totalAudioMinutes = Math.round(completedMinutes * 10) / 10;

  const daySlots = [];
  for (let i = 13; i >= 0; i--) {
    const date = new Date(now - i * DAY).toISOString().slice(0, 10);
    const startMs = new Date(`${date}T00:00:00.000Z`).getTime();
    daySlots.push({ date, startMs, endMs: startMs + DAY - 1 });
  }

  const uploadCounts = new Map(daySlots.map((d) => [d.date, 0]));
  for (const job of db.jobs || []) {
    const key = new Date(job.createdAt || now).toISOString().slice(0, 10);
    if (uploadCounts.has(key)) uploadCounts.set(key, uploadCounts.get(key) + 1);
  }
  const dailyUploads = daySlots.map((d) => ({ date: d.date, count: uploadCounts.get(d.date) || 0 }));

  const trialUsers = (db.users || []).filter((u) => u.plan === 'trial' && u.status === 'active' && u.trialStartedAt);
  const activeTrials = daySlots.map((d) => {
    let count = 0;
    for (const user of trialUsers) {
      const startMs = new Date(user.trialStartedAt).getTime();
      const endMs = now + Math.max(0, Number(user.trialDaysLeft) || 0) * DAY;
      if (startMs <= d.endMs && endMs >= d.startMs) count += 1;
    }
    return { date: d.date, count };
  });

  const rawExports = (db.metrics && db.metrics.exportFormats) || {};
  const exportFormats = {
    srt: Number(rawExports.srt) || 0,
    vtt: Number(rawExports.vtt) || 0,
    txt: Number(rawExports.txt) || 0,
    json: Number(rawExports.json) || 0,
    mp4: Number(rawExports.mp4) || 0,
  };
  const exportTotal = exportFormats.srt + exportFormats.vtt + exportFormats.txt + exportFormats.json + exportFormats.mp4;

  if (syncChanged) saveDb();
  const recentFiles = (db.jobs || [])
    .slice()
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
    .slice(0, 8)
    .map((job) => ({
      id: job.id,
      jobId: job.id,
      filename: job.filename || 'audio',
      extension: extensionForMedia(job.extension, extensionFromFilename(job.filename)),
      sizeBytes: Number(job.sizeBytes) || Math.round((Number(job.fileSizeMb) || 0) * 1048576),
      fileSizeMb: Number(job.fileSizeMb) || 0,
      userId: job.userId || null,
      userName: job.userName || 'Unknown user',
      userEmail: job.userEmail || '',
      status: job.status || 'queued',
      durationSec: Number(job.durationSec) || 0,
      projectId: job.projectId || null,
      createdAt: job.createdAt || null,
      updatedAt: job.updatedAt || null,
    }));
  return {
    users: { total: (db.users || []).length, plans: userPlans, suspended },
    audio: { totalMinutes: totalAudioMinutes, completedJobs: completedJobs.length },
    jobs: counts,
    storage: buildRealStorage(db, health, reachable),
    workers: buildRealWorkers(db, health, reachable, error),
    charts: {
      dailyUploads,
      activeTrials,
      exportFormats: { ...exportFormats, total: exportTotal },
    },
    recentActivity: (db.activity || []).slice(0, 10),
    recentFiles,
    generatedAt: nowIso(),
  };
}

