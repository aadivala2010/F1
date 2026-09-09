export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (t: number) => t * t * (3 - 2 * t);
export const sign = Math.sign;

/** Wrap an angle into (-PI, PI]. */
export function wrapPi(a: number): number {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

/** Move `cur` toward `target` by at most `rate * dt`. */
export function approach(cur: number, target: number, rate: number, dt: number): number {
  const d = target - cur;
  const step = rate * dt;
  if (Math.abs(d) <= step) return target;
  return cur + Math.sign(d) * step;
}

/** Frame-rate independent exponential smoothing. `rate` is 1/seconds. */
export function damp(cur: number, target: number, rate: number, dt: number): number {
  return target + (cur - target) * Math.exp(-rate * dt);
}

export function formatTime(ms: number, forceSign = false): string {
  if (!isFinite(ms)) return '--:--.---';
  const sgn = ms < 0 ? '-' : forceSign ? '+' : '';
  const a = Math.abs(ms);
  const m = Math.floor(a / 60000);
  const s = Math.floor((a % 60000) / 1000);
  const t = Math.floor(a % 1000);
  if (forceSign) {
    // Deltas read better as seconds only.
    return `${sgn}${(a / 1000).toFixed(3)}`;
  }
  return `${sgn}${m}:${String(s).padStart(2, '0')}.${String(t).padStart(3, '0')}`;
}
