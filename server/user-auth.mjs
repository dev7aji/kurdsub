import { sessionToken } from './session-token.mjs';
import { createSessionStore } from './session-store.mjs';
import { findUserById, saveDb } from './admin-store.mjs';
import { parseCookies } from './admin-auth.mjs';

const COOKIE_NAME = 'undertone_user_session';
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_MAX_AGE_SEC = 7 * 24 * 60 * 60;

const userSessions = createSessionStore(
  'user-sessions.json',
  (session, now) => !session.createdAt || now - session.createdAt > SESSION_MAX_AGE_MS,
);

function isSecureRequest(req) {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (req.socket && req.socket.encrypted) return true;
  const proto = String((req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim();
  return proto === 'https';
}

function requestToken(req) {
  const cookies = parseCookies(req.headers && req.headers.cookie);
  return cookies[COOKIE_NAME] || null;
}

export function buildUserSessionCookie(token, req) {
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

export function buildClearUserSessionCookie(req) {
  const parts = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

export function createUserSession(user) {
  const token = sessionToken('studio');
  const now = Date.now();
  const session = {
    token,
    userId: user.id,
    createdAt: now,
    lastSeen: now,
  };
  userSessions.set(token, session);
  return session;
}

export function destroyUserSessionByRequest(req) {
  const token = requestToken(req);
  if (!token) return null;
  const session = userSessions.get(token) || null;
  userSessions.delete(token);
  return session;
}

export function getUserSessionFromRequest(req) {
  const token = requestToken(req);
  if (!token) return { ok: false, expired: false };
  const session = userSessions.get(token);
  if (!session) return { ok: false, expired: true };

  const now = Date.now();
  if (now - session.createdAt > SESSION_MAX_AGE_MS) {
    userSessions.delete(token);
    return { ok: false, expired: true };
  }

  const user = findUserById(session.userId);
  if (!user) {
    userSessions.delete(token);
    return { ok: false, expired: false };
  }
  if (user.status !== 'active') {
    userSessions.delete(token);
    return { ok: false, expired: false, suspended: true };
  }

  session.lastSeen = now;
  return { ok: true, session, user };
}

/**
 * Update lastActiveAt for an authenticated user at most once per minute so
 * polling /api/auth/me does not rewrite the database on every request.
 */
export function touchUserActivity(user) {
  if (!user) return;
  const now = Date.now();
  const previous = user.lastActiveAt ? new Date(user.lastActiveAt).getTime() : 0;
  if (!previous || now - previous > 60 * 1000) {
    const stamp = new Date(now).toISOString();
    user.lastActiveAt = stamp;
    user.lastActive = stamp;
    saveDb();
  }
}

export function getUserSessionMaxAgeSeconds() {
  return SESSION_MAX_AGE_SEC;
}
