import { readFileSync } from 'node:fs';

const schema = JSON.parse(readFileSync(new URL('../assets/subtitle-style.json', import.meta.url), 'utf8'));

export function normalizeSubtitleStyle(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  return Object.fromEntries(Object.entries(schema).map(([key, rule]) => {
    const value = input[key];
    if (typeof rule === 'boolean') return [key, typeof value === 'boolean' ? value : rule];
    if (typeof rule === 'string') return [key, typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : rule];
    const [fallback, min, max] = rule;
    if (typeof fallback === 'string') return [key, rule.includes(value) ? value : fallback];
    return [key, Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback];
  }));
}
