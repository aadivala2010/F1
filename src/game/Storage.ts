const PREFIX = 'apexlap.v1.';

function safeGet(key: string): string | null {
  try { return localStorage.getItem(PREFIX + key); } catch { return null; }
}
function safeSet(key: string, value: string): void {
  try { localStorage.setItem(PREFIX + key, value); } catch { /* private mode, quota — not fatal */ }
}

export function load<T>(key: string, fallback: T): T {
  const raw = safeGet(key);
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

export function save(key: string, value: unknown): void {
  safeSet(key, JSON.stringify(value));
}

export function remove(key: string): void {
  try { localStorage.removeItem(PREFIX + key); } catch { /* ignore */ }
}
