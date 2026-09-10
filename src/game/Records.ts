import { load, save } from './Storage';

/** Elapsed time is sampled every this many metres for the live delta. */
export const TRACE_STEP = 10;
/** Ghost playback rate. */
export const GHOST_HZ = 20;

export interface GhostFrame {
  x: number; y: number; z: number; yaw: number; steer: number;
}

export interface LapRecord {
  /** Lap time in milliseconds. */
  time: number;
  sectors: number[];
  topSpeed: number;
  date: number;
  /** Elapsed ms at each TRACE_STEP metres of lap distance. */
  trace: number[];
  /** Flattened ghost frames: x, y, z, yaw, steer, at GHOST_HZ. */
  ghost: number[];
}

const key = (trackId: string) => `best.${trackId}`;

export function loadRecord(trackId: string): LapRecord | null {
  return load<LapRecord | null>(key(trackId), null);
}

export function saveRecord(trackId: string, rec: LapRecord): void {
  save(key(trackId), rec);
}

export function clearRecord(trackId: string): void {
  save(key(trackId), null);
}

/** Interpolated elapsed time from a trace at a given lap distance. */
export function traceTimeAt(trace: number[], distance: number): number {
  if (!trace.length) return NaN;
  const f = distance / TRACE_STEP;
  const i = Math.floor(f);
  if (i < 0) return trace[0];
  if (i >= trace.length - 1) return trace[trace.length - 1];
  const t = f - i;
  return trace[i] + (trace[i + 1] - trace[i]) * t;
}

export function ghostFrameAt(ghost: number[], timeMs: number, out: GhostFrame): boolean {
  const frames = ghost.length / 5;
  if (frames < 2) return false;
  const f = (timeMs / 1000) * GHOST_HZ;
  const i = Math.floor(f);
  if (i < 0 || i >= frames - 1) return false;
  const t = f - i;
  const a = i * 5, b = (i + 1) * 5;
  out.x = ghost[a] + (ghost[b] - ghost[a]) * t;
  out.y = ghost[a + 1] + (ghost[b + 1] - ghost[a + 1]) * t;
  out.z = ghost[a + 2] + (ghost[b + 2] - ghost[a + 2]) * t;
  // Yaw is wrapped, so interpolate the short way around.
  let dy = ghost[b + 3] - ghost[a + 3];
  while (dy > Math.PI) dy -= Math.PI * 2;
  while (dy < -Math.PI) dy += Math.PI * 2;
  out.yaw = ghost[a + 3] + dy * t;
  out.steer = ghost[a + 4] + (ghost[b + 4] - ghost[a + 4]) * t;
  return true;
}
