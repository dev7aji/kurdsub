import crypto from 'node:crypto';
import { sessionToken } from './session-token.mjs';
import { createSessionStore } from './session-store.mjs';
import {
  findAdminByEmail,
  findAdminById,
  getDb,
  publicAdmin,
  saveDb,
} from './admin-store.mjs';
import { verifyPassword } from './password.mjs';

const COOKIE_NAME = 'undertone_admin_session';
const ABSOLUTE_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const MAX_COOKIE_AGE_SEC = 12 * 60 * 60;

const sessions = createSessionStore(
  'admin-sessions.json',
  (session, now) => !session.createdAt || now - session.createdAt > ABSOLUTE_MAX_AGE_MS,
);

export function getIdleTimeoutMinutes() {
  const raw = Number(process.env.ADMIN_SESSION_TIMEOUT_MINUTES);
  if (!Number.isFinite(raw) || raw < 5) return 30;
  return Math.min(240, Math.round(raw));
}

export function getIdleTimeoutMs() {
  return getIdleTimeoutMinutes() * 60 * 1000;
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(value);
      } catch (e) {
        out[key] = value;
      }
    }
  }
  return out;
}

function requestToken(req) {
  const cookies = parseCookies(req.headers && req.headers.cookie);
  return cookies[COOKIE_NAME] || null;
}

function isSecureRequest(req) {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (req.socket && req.socket.encrypted) return true;
  const proto = String((req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim();
  return proto === 'https';
}

export function buildSessionCookie(token, req) {
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${MAX_COOKIE_AGE_SEC}`,
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

export function buildClearSessionCookie(req) {
  const parts = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=0',
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

export function authenticateAdmin(email, password) {
  const admin = findAdminByEmail(email);
  if (!admin) return null;
  if (admin.status !== 'active') return { suspended: true, admin: null };
  const ok = verifyPassword(password, admin.salt, admin.hash);
  if (!ok) return null;
  return { suspended: false, admin };
}

export function markAdminLogin(admin) {
  const db = getDb();
  const record = db.admins.find((a) => a.id === admin.id);
  if (record) {
    record.lastLoginAt = new Date().toISOString();
    saveDb();
  }
}

export function createSession(admin) {
  const token = sessionToken('admin');
  const csrfToken = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  const session = {
    token,
    adminId: admin.id,
    role: admin.role,
    email: admin.email,
    name: admin.name,
    csrfToken,
    createdAt: now,
    lastSeen: now,
  };
  sessions.set(token, session);
  return session;
}

export function destroySessionByToken(token) {
  if (!token) return null;
  const session = sessions.get(token) || null;
  sessions.delete(token);
  return session;
}

export function destroySessionByRequest(req) {
  return destroySessionByToken(requestToken(req));
}

export function getSessionTokenFromRequest(req) {
  return requestToken(req);
}

export function getSessionFromRequest(req) {
  const token = requestToken(req);
  if (!token) return { ok: false, expired: false };
  const session = sessions.get(token);
  if (!session) return { ok: false, expired: true };

  const now = Date.now();
  if (now - session.createdAt > ABSOLUTE_MAX_AGE_MS) {
    sessions.delete(token);
    return { ok: false, expired: true };
  }
  if (now - session.lastSeen > getIdleTimeoutMs()) {
    sessions.delete(token);
    return { ok: false, expired: true };
  }

  const admin = findAdminById(session.adminId);
  if (!admin || admin.status !== 'active') {
    sessions.delete(token);
    return { ok: false, expired: false };
  }

  // Background polling (e.g. live jobs table) must not keep an idle session alive.
  const isBackground = String((req.headers && req.headers['x-admin-background']) || '') === '1';
  if (!isBackground) session.lastSeen = now;
  // Keep session identity synced with latest admin record
  session.name = admin.name;
  session.email = admin.email;
  session.role = admin.role;

  return {
    ok: true,
    session,
    admin: publicAdmin(admin),
    idleTimeoutMinutes: getIdleTimeoutMinutes(),
  };
}

export function sessionHasRole(subject, allowedRoles) {
  const role = subject && subject.role;
  return Array.isArray(allowedRoles) && allowedRoles.includes(role);
}
