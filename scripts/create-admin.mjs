import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from './load-env.mjs';
import { upsertAdmin, publicAdmin } from '../server/admin-store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
await loadEnvFile(ROOT);

const [email, password, roleArg = 'admin', ...nameParts] = process.argv.slice(2);

if (!email || !password) {
  console.error('Usage: npm run create-admin -- <email> <password> [admin|super_admin] ["Full Name"]');
  process.exit(1);
}
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
  console.error('Error: invalid email address.');
  process.exit(1);
}
if (password.length < 8) {
  console.error('Error: password must be at least 8 characters long.');
  process.exit(1);
}
const role = roleArg === 'super_admin' ? 'super_admin' : 'admin';
if (!['admin', 'super_admin'].includes(roleArg)) {
  console.error('Error: role must be "admin" or "super_admin".');
  process.exit(1);
}
const name = nameParts.join(' ').trim() || (role === 'super_admin' ? 'KurdSub Admin' : 'Admin User');

try {
  const admin = upsertAdmin({ email, password, role, name });
  const safe = publicAdmin(admin);
  console.log(`[create-admin] Admin account ready: ${safe.email} (${safe.role}) — ${safe.name}`);
} catch (err) {
  console.error('[create-admin] Failed:', err.message);
  process.exit(1);
}
