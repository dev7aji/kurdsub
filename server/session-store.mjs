import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function dataDir() {
  return process.env.UNDERTONE_DATA_DIR
    ? path.resolve(process.env.UNDERTONE_DATA_DIR)
    : path.join(ROOT, 'data');
}

/**
 * Small JSON-backed session map. Survives service restarts and upgrades so
 * HttpOnly session cookies remain valid while SESSION_SECRET and the data
 * directory stay unchanged. Files are created with owner-only permissions.
 */
export function createSessionStore(fileName, isExpired) {
  const entries = new Map();
  let loaded = false;

  function filePath() {
    return path.join(dataDir(), fileName);
  }

  function load() {
    if (loaded) return;
    loaded = true;
    let raw;
    try {
      raw = fs.readFileSync(filePath(), 'utf8');
    } catch (err) {
      if (!err || err.code !== 'ENOENT') {
        console.warn(`[sessions] Could not read ${fileName}: ${err && err.message ? err.message : err}`);
      }
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      const now = Date.now();
      for (const item of parsed) {
        if (!item || typeof item !== 'object' || typeof item.token !== 'string' || !item.token) continue;
        if (typeof isExpired === 'function' && isExpired(item, now)) continue;
        entries.set(item.token, item);
      }
    } catch (err) {
      console.warn(`[sessions] Ignoring unreadable ${fileName}: ${err && err.message ? err.message : err}`);
    }
  }

  function persist() {
    try {
      fs.mkdirSync(dataDir(), { recursive: true });
      fs.writeFileSync(filePath(), JSON.stringify([...entries.values()]), { encoding: 'utf8', mode: 0o600 });
    } catch (err) {
      console.warn(`[sessions] Could not persist ${fileName}: ${err && err.message ? err.message : err}`);
    }
  }

  return {
    get(token) {
      load();
      return entries.get(token) || null;
    },
    set(token, session) {
      load();
      entries.set(token, session);
      persist();
      return session;
    },
    delete(token) {
      load();
      const existed = entries.delete(token);
      if (existed) persist();
      return existed;
    },
    values() {
      load();
      return [...entries.values()];
    },
    persist,
  };
}
