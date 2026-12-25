import { createHmac, randomBytes } from 'node:crypto';

// Fallback only applies when SESSION_SECRET is not configured (for example a
// local test process). Production always receives SESSION_SECRET via .env.
const fallbackKey = randomBytes(32);

function getKey() {
  return process.env.SESSION_SECRET || fallbackKey;
}

export function sessionToken(scope) {
  return createHmac('sha256', getKey()).update(scope).update(randomBytes(32)).digest('hex');
}
