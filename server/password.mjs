import crypto from 'node:crypto';

const KEY_LEN = 64;

export function hashPassword(password, saltHex) {
  const salt = saltHex ? Buffer.from(saltHex, 'hex') : crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, KEY_LEN).toString('hex');
  return { salt: salt.toString('hex'), hash };
}

export function verifyPassword(password, saltHex, expectedHash) {
  try {
    const salt = Buffer.from(saltHex, 'hex');
    const actual = crypto.scryptSync(String(password), salt, KEY_LEN);
    const expected = Buffer.from(expectedHash, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch (e) {
    return false;
  }
}

/**
 * Create a self-contained per-user password hash for regular user accounts.
 * Format: scrypt$<saltHex>$<derivedKeyHex>. The plain-text password is never stored.
 */
export function createPasswordHash(password) {
  const { salt, hash } = hashPassword(password);
  return `scrypt$${salt}$${hash}`;
}

/**
 * Verify a plain-text password against a stored `scrypt$salt$hash` string.
 */
export function verifyPasswordHash(password, storedHash) {
  try {
    const parts = String(storedHash || '').split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const [, saltHex, expectedHash] = parts;
    if (!/^[0-9a-f]+$/i.test(saltHex) || !/^[0-9a-f]+$/i.test(expectedHash)) return false;
    return verifyPassword(password, saltHex, expectedHash);
  } catch (e) {
    return false;
  }
}
