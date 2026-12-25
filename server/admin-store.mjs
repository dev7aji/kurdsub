import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword, createPasswordHash } from './password.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const MAX_LOGS = 600;
const MAX_ACTIVITY = 120;

const DAY = 24 * 60 * 60 * 1000;

let db = null;

function dataDir() {
  return process.env.UNDERTONE_DATA_DIR
    ? path.resolve(process.env.UNDERTONE_DATA_DIR)
    : path.join(ROOT, 'data');
}

function dbPath() {
  return path.join(dataDir(), 'admin-db.json');
}

function makeId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

const USERNAME_RE = /^[A-Za-z0-9_]{3,24}$/;

function sanitizeUsernameBase(value) {
  let base = String(value || '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  if (!base) base = 'user';
  if (base.length < 3) base = `${base}user`.slice(0, 24);
  return base.slice(0, 24);
}

function uniqueUsername(base, taken) {
  let candidate = base;
  let counter = 2;
  while (taken.has(candidate.toLowerCase())) {
    const suffix = `_${counter}`;
    candidate = `${base.slice(0, Math.max(1, 24 - suffix.length))}${suffix}`;
    counter += 1;
  }
  return candidate;
}

function defaultPlans() {
  return {
    local: {
      id: 'local',
      label: 'Local Open',
      locked: true,
      message: '',
      updatedAt: null,
      updatedBy: null,
    },
    trial: {
      id: 'trial',
      label: 'Pro Studio / 14-Day Trial',
      locked: true,
      message: '',
      updatedAt: null,
      updatedBy: null,
    },
    pro: {
      id: 'pro',
      label: 'Pro Studio',
      locked: true,
      message: '',
      updatedAt: null,
      updatedBy: null,
    },
    team: {
      id: 'team',
      label: 'Team / Media House',
      locked: true,
      message: '',
      updatedAt: null,
      updatedBy: null,
    },
  };
}

const DEFAULT_ALLOWED_EXTENSIONS = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'mp4', 'mkv', 'mov', 'webm'];
const VIDEO_EXTENSIONS = ['mp4', 'mkv', 'mov', 'webm'];
const EXPORT_FORMAT_KEYS = ['srt', 'vtt', 'txt', 'json', 'mp4'];

function ensureSchema(database) {
  if (!database.settings || typeof database.settings !== 'object') database.settings = {};
  if (typeof database.settings.backendApiUrl !== 'string') database.settings.backendApiUrl = '';
  delete database.modelCache;

  // Real data collections only. Legacy demo seeds are never recreated.
  if (!Array.isArray(database.jobs)) database.jobs = [];
  if (!Array.isArray(database.projects)) database.projects = [];
  if (!Array.isArray(database.glossary)) database.glossary = [];
  if (!Array.isArray(database.logs)) database.logs = [];
  if (!Array.isArray(database.activity)) database.activity = [];
  if (!database.metrics || typeof database.metrics !== 'object') database.metrics = {};
  if (!database.metrics.exportFormats || typeof database.metrics.exportFormats !== 'object') {
    database.metrics.exportFormats = {};
  }
  for (const key of EXPORT_FORMAT_KEYS) {
    if (!Number.isFinite(Number(database.metrics.exportFormats[key]))) database.metrics.exportFormats[key] = 0;
  }

  // One-time migration: existing stores start with audio + mp4 allowed; add the
  // new video containers once. Later admin choices (including disabling them)
  // are preserved because the migration flag stays set.
  if (!Array.isArray(database.settings.allowedExtensions) || database.settings.allowedExtensions.length === 0) {
    database.settings.allowedExtensions = [...DEFAULT_ALLOWED_EXTENSIONS];
  }
  if (!database.settings.videoExtensionsAdded) {
    for (const ext of VIDEO_EXTENSIONS) {
      if (!database.settings.allowedExtensions.includes(ext)) database.settings.allowedExtensions.push(ext);
    }
    database.settings.videoExtensionsAdded = true;
  }
  delete database.workers;
  delete database.storage;

  for (const job of database.jobs) {
    if (!job || typeof job !== 'object') continue;
    if (!Array.isArray(job.segments)) job.segments = [];
    if (!job.logs || typeof job.logs !== 'object') job.logs = { ffmpeg: [], whisper: [], nllb: [] };
    for (const key of ['ffmpeg', 'whisper', 'nllb']) {
      if (!Array.isArray(job.logs[key])) job.logs[key] = [];
    }
    if (typeof job.stage !== 'string') job.stage = job.status || 'queued';
    if (typeof job.progress !== 'number') job.progress = Number(job.progress) || 0;
    if (job.durationSec === undefined) job.durationSec = 0;
  }

  // Every plan starts locked by default. Existing saved lock states and custom
  // messages are preserved across restarts; missing plans are added locked.
  const planDefaults = defaultPlans();
  const plans = database.plans && typeof database.plans === 'object' && !Array.isArray(database.plans)
    ? database.plans
    : {};
  const normalizedPlans = {};
  for (const [id, def] of Object.entries(planDefaults)) {
    const current = plans[id] && typeof plans[id] === 'object' ? plans[id] : {};
    normalizedPlans[id] = {
      id,
      label: def.label,
      locked: typeof current.locked === 'boolean' ? current.locked : true,
      message: typeof current.message === 'string' ? current.message : '',
      updatedAt: current.updatedAt || null,
      updatedBy: current.updatedBy || null,
    };
  }
  database.plans = normalizedPlans;

  // Normalize user accounts so every record follows the auth schema. Existing
  // users receive a unique username and keep their data; passwords are only
  // ever stored as scrypt$salt$hash strings (or null for legacy/demo accounts).
  if (!Array.isArray(database.users)) database.users = [];
  if (!Array.isArray(database.admins)) database.admins = [];
  if (typeof database.createdAt !== 'string') database.createdAt = iso(Date.now());
  const takenUsernames = new Set();
  const fallbackNow = iso(Date.now());
  for (const user of database.users) {
    if (!user || typeof user !== 'object') continue;
    const email = String(user.email || '').trim().toLowerCase();
    if (email) user.email = email;

    const fullName = String(
      user.fullName
      || user.name
      || user.username
      || (email ? email.split('@')[0] : '')
      || 'KurdSub User'
    ).trim() || 'KurdSub User';
    user.fullName = fullName;
    user.name = fullName;

    let candidate = typeof user.username === 'string' ? user.username.trim() : '';
    if (!USERNAME_RE.test(candidate) || takenUsernames.has(candidate.toLowerCase())) {
      const base = sanitizeUsernameBase(candidate || (email ? email.split('@')[0] : '') || fullName);
      candidate = uniqueUsername(base, takenUsernames);
    }
    user.username = candidate;
    takenUsernames.add(candidate.toLowerCase());

    const validHash = typeof user.passwordHash === 'string'
      && /^scrypt\$[0-9a-f]+\$[0-9a-f]+$/i.test(user.passwordHash);
    // Legacy/seeded records have no known password. Give them a salted hash of
    // an unguessable random secret so every account carries a valid hash and
    // the account cannot be signed into until a real password is set.
    user.passwordHash = validHash
      ? user.passwordHash
      : createPasswordHash(crypto.randomBytes(24).toString('hex'));
    if (!['user', 'admin', 'super_admin'].includes(user.role)) user.role = 'user';
    if (!['local', 'trial', 'pro', 'team'].includes(user.plan)) user.plan = 'local';
    if (user.status !== 'suspended') user.status = 'active';
    if (!user.createdAt) user.createdAt = fallbackNow;
    if (!user.lastActiveAt) user.lastActiveAt = user.lastActive || user.createdAt;
    if (!user.lastActive) user.lastActive = user.lastActiveAt;
    if (!Number.isFinite(Number(user.trialDaysLeft))) user.trialDaysLeft = 0;
    if (!Number.isFinite(Number(user.filesUsed))) user.filesUsed = 0;
    if (!Number.isFinite(Number(user.filesLimit))) user.filesLimit = 5;
    // Never retain stray plaintext or legacy credential fields.
    delete user.password;
    delete user.salt;
    delete user.hash;
  }
}

function iso(ms) {
  return new Date(ms).toISOString();
}

function buildSeed() {
  const now = Date.now();
  const dbOut = {
    version: 1,
    createdAt: iso(now),
    admins: [],
    users: [],
    jobs: [],
    projects: [],
    glossary: [],
    plans: defaultPlans(),
    settings: {
      backendApiUrl: '',
      maxFileSizeMb: 500,
      allowedExtensions: [...DEFAULT_ALLOWED_EXTENSIONS],
      videoExtensionsAdded: true,
      maintenanceMode: false,
      maintenanceMessage: 'KurdSub is temporarily under maintenance. Uploads are paused — please check back shortly.',
      announcement: { enabled: false, message: '', tone: 'info' },
      updatedAt: iso(now),
      updatedBy: null,
    },
    logs: [],
    activity: [],
    metrics: { exportFormats: { srt: 0, vtt: 0, txt: 0, json: 0, mp4: 0 } },
  };
  seedAdmins(dbOut);
  return dbOut;
}

function seedAdmins(target) {
  if (target.admins.length > 0) return;
  const isProd = process.env.NODE_ENV === 'production';
  const envEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const envPassword = process.env.ADMIN_PASSWORD || '';
  const envName = (process.env.ADMIN_NAME || 'KurdSub Admin').trim();

  if (envEmail && envPassword) {
    const { salt, hash } = hashPassword(envPassword);
    target.admins.push({
      id: makeId('adm'),
      name: envName,
      email: envEmail,
      role: 'super_admin',
      status: 'active',
      salt,
      hash,
      createdAt: iso(Date.now()),
      lastLoginAt: null,
    });
    return;
  }

  if (isProd) {
    console.warn('[admin] NODE_ENV=production and no admin account exists. Set ADMIN_EMAIL and ADMIN_PASSWORD or run `npm run create-admin`.');
    return;
  }

  // Development-only bootstrap accounts (never created in production).
  const devAccounts = [
    { email: 'admin@kurdsub.local', name: 'KurdSub Admin', role: 'super_admin' },
    { email: 'editor@kurdsub.local', name: 'Content Editor', role: 'admin' },
  ];
  for (const acct of devAccounts) {
    const { salt, hash } = hashPassword('KurdSub#2026');
    target.admins.push({
      id: makeId('adm'),
      name: acct.name,
      email: acct.email,
      role: acct.role,
      status: 'active',
      salt,
      hash,
      createdAt: iso(Date.now()),
      lastLoginAt: null,
    });
  }
  console.warn('[admin] Development bootstrap admins: admin@kurdsub.local / editor@kurdsub.local (password: KurdSub#2026). Change these before production.');
}

/* ================= PERSISTENCE ================= */
function load() {
  const file = dbPath();
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.users)) {
        db = parsed;
        if (!Array.isArray(db.admins)) db.admins = [];
        ensureSchema(db);
        seedAdmins(db);
        saveDb();
        return;
      }
    }
  } catch (err) {
    db = null;
    throw new Error(`Cannot load the KurdSub database: ${err.message}`, { cause: err });
  }
  db = buildSeed();
  ensureSchema(db);
  saveDb();
}

export function getDb() {
  if (!db) load();
  return db;
}

export function saveDb() {
  if (!db) return;
  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = dbPath();
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

export function makeRecordId(prefix) {
  return makeId(prefix);
}

/* ================= ADMINS ================= */
export function findAdminByEmail(email) {
  const target = String(email || '').trim().toLowerCase();
  return getDb().admins.find((a) => String(a.email || '').toLowerCase() === target) || null;
}

export function findAdminById(id) {
  return getDb().admins.find((a) => a.id === id) || null;
}

/* ================= REGULAR USER LOOKUPS ================= */
export function findUserById(id) {
  return getDb().users.find((u) => u.id === id) || null;
}

export function findUserByUsername(username) {
  const target = String(username || '').trim().toLowerCase();
  if (!target) return null;
  return getDb().users.find((u) => String(u.username || '').trim().toLowerCase() === target) || null;
}

export function findUserByEmail(email) {
  const target = String(email || '').trim().toLowerCase();
  if (!target) return null;
  return getDb().users.find((u) => String(u.email || '').trim().toLowerCase() === target) || null;
}

export function findUserByIdentifier(identifier) {
  const target = String(identifier || '').trim().toLowerCase();
  if (!target) return null;
  return getDb().users.find((u) => (
    String(u.username || '').trim().toLowerCase() === target
    || String(u.email || '').trim().toLowerCase() === target
  )) || null;
}

export function upsertAdmin({ email, password, role = 'admin', name = 'Admin User' }) {
  const database = getDb();
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized) throw new Error('Email is required');
  const existing = database.admins.find((a) => String(a.email).toLowerCase() === normalized);
  const { salt, hash } = hashPassword(password);
  if (existing) {
    existing.name = name || existing.name;
    existing.role = role === 'super_admin' ? 'super_admin' : 'admin';
    existing.salt = salt;
    existing.hash = hash;
    existing.status = 'active';
    saveDb();
    return existing;
  }
  const admin = {
    id: makeId('adm'),
    name: String(name || 'Admin User').trim(),
    email: normalized,
    role: role === 'super_admin' ? 'super_admin' : 'admin',
    status: 'active',
    salt,
    hash,
    createdAt: iso(Date.now()),
    lastLoginAt: null,
  };
  database.admins.push(admin);
  saveDb();
  return admin;
}

export function publicAdmin(admin) {
  if (!admin) return null;
  return {
    id: admin.id,
    name: admin.name,
    email: admin.email,
    role: admin.role,
    status: admin.status,
    createdAt: admin.createdAt,
    lastLoginAt: admin.lastLoginAt || null,
  };
}

/* ================= LOGS & ACTIVITY ================= */
export function addLog(entry) {
  const database = getDb();
  const record = {
    id: makeId('log'),
    level: entry.level || 'info',
    category: entry.category || 'system',
    message: String(entry.message || ''),
    meta: entry.meta && typeof entry.meta === 'object' ? entry.meta : undefined,
    actor: entry.actor || undefined,
    ip: entry.ip || undefined,
    createdAt: iso(Date.now()),
  };
  database.logs.unshift(record);
  if (database.logs.length > MAX_LOGS) database.logs.length = MAX_LOGS;
  saveDb();
  return record;
}

export function addActivity(entry, message, meta) {
  if (typeof entry === 'string') entry = { type: entry, message, meta };
  const database = getDb();
  const record = {
    id: makeId('act'),
    type: entry.type || 'system',
    message: String(entry.message || ''),
    meta: entry.meta || undefined,
    createdAt: iso(Date.now()),
  };
  database.activity.unshift(record);
  if (database.activity.length > MAX_ACTIVITY) database.activity.length = MAX_ACTIVITY;
  saveDb();
  return record;
}

export function queueCounts(database = getDb()) {
  const counts = { queued: 0, running: 0, completed: 0, failed: 0, cancelled: 0 };
  for (const job of database.jobs) {
    if (counts[job.status] !== undefined) counts[job.status] += 1;
  }
  return { ...counts, total: database.jobs.length };
}
