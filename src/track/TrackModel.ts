import { Surface, type SurfaceInfo, type TrackData } from './types';
import { clamp } from '../core/math';

/** Centreline resample spacing, metres. Everything downstream assumes this. */
export const SAMPLE_SPACING = 2;
const CELL = 20;

/** Catmull-Rom (centripetal-ish, uniform is fine at this spacing). */
function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

export interface CornerMark {
  name: string;
  s: number;
}

/**
 * A resampled, queryable circuit. The centreline is re-spaced at a fixed arc
 * length so that indexing by distance is O(1), and a uniform grid maps world
 * positions back onto it in constant time.
 */
export class TrackModel {
  readonly data: TrackData;
  readonly n: number;
  readonly length: number;

  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  /** Unit tangent in the XZ plane. */
  readonly tx: Float32Array;
  readonly tz: Float32Array;
  /** Unit left-normal in the XZ plane (tangent rotated +90 degrees). */
  readonly nx: Float32Array;
  readonly nz: Float32Array;
  readonly width: Float32Array;
  readonly wall: Float32Array;
  readonly runoff: Uint8Array;
  readonly curvature: Float32Array;
  readonly heading: Float32Array;
  readonly gradient: Float32Array;
  readonly hasKerb: Uint8Array;
  readonly corners: CornerMark[] = [];

  private grid = new Map<number, number[]>();

  constructor(data: TrackData) {
    this.data = data;
    const wps = data.waypoints;
    const m = wps.length;

    // 1. Densify the waypoint loop with a Catmull-Rom pass so the resample
    //    below has something smooth to walk along.
    const fx: number[] = [], fy: number[] = [], fz: number[] = [];
    const fw: number[] = [], fwall: number[] = [], fro: number[] = [];
    const SUB = 6;
    for (let i = 0; i < m; i++) {
      const p0 = wps[(i - 1 + m) % m], p1 = wps[i], p2 = wps[(i + 1) % m], p3 = wps[(i + 2) % m];
      for (let k = 0; k < SUB; k++) {
        const t = k / SUB;
        fx.push(catmull(p0.x, p1.x, p2.x, p3.x, t));
        fy.push(catmull(p0.y, p1.y, p2.y, p3.y, t));
        fz.push(catmull(p0.z, p1.z, p2.z, p3.z, t));
        fw.push(p1.width + (p2.width - p1.width) * t);
        fwall.push(p1.wall + (p2.wall - p1.wall) * t);
        fro.push(t < 0.5 ? (p1.runoff ?? 0) : (p2.runoff ?? 0));
      }
    }

    // 2. Cumulative arc length of the dense polyline.
    const f = fx.length;
    const cum = new Float64Array(f + 1);
    for (let i = 0; i < f; i++) {
      const j = (i + 1) % f;
      cum[i + 1] = cum[i] + Math.hypot(fx[j] - fx[i], fz[j] - fz[i]);
    }
    const total = cum[f];
    this.length = total;
    const n = Math.max(16, Math.round(total / SAMPLE_SPACING));
    this.n = n;
    const step = total / n;

    this.x = new Float32Array(n); this.y = new Float32Array(n); this.z = new Float32Array(n);
    this.tx = new Float32Array(n); this.tz = new Float32Array(n);
    this.nx = new Float32Array(n); this.nz = new Float32Array(n);
    this.width = new Float32Array(n); this.wall = new Float32Array(n);
    this.runoff = new Uint8Array(n); this.curvature = new Float32Array(n);
    this.heading = new Float32Array(n); this.gradient = new Float32Array(n);
    this.hasKerb = new Uint8Array(n);

    // 3. Walk the dense polyline emitting evenly spaced samples.
    let seg = 0;
    for (let i = 0; i < n; i++) {
      const d = i * step;
      while (seg < f - 1 && cum[seg + 1] < d) seg++;
      const segLen = cum[seg + 1] - cum[seg] || 1;
      const t = clamp((d - cum[seg]) / segLen, 0, 1);
      const a = seg, b = (seg + 1) % f;
      this.x[i] = fx[a] + (fx[b] - fx[a]) * t;
      this.y[i] = fy[a] + (fy[b] - fy[a]) * t;
      this.z[i] = fz[a] + (fz[b] - fz[a]) * t;
      this.width[i] = fw[a] + (fw[b] - fw[a]) * t;
      this.wall[i] = fwall[a] + (fwall[b] - fwall[a]) * t;
      this.runoff[i] = t < 0.5 ? fro[a] : fro[b];
    }

    // 4. Tangents, normals, curvature, gradient.
    for (let i = 0; i < n; i++) {
      const p = (i - 1 + n) % n, q = (i + 1) % n;
      let dx = this.x[q] - this.x[p];
      let dz = this.z[q] - this.z[p];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l; dz /= l;
      this.tx[i] = dx; this.tz[i] = dz;
      this.nx[i] = -dz; this.nz[i] = dx;
      this.heading[i] = Math.atan2(dz, dx);
      this.gradient[i] = (this.y[q] - this.y[p]) / (2 * step);
    }
    for (let i = 0; i < n; i++) {
      const p = (i - 1 + n) % n, q = (i + 1) % n;
      // Menger curvature of the three neighbouring samples, signed by the
      // cross product so left-hand corners come out positive.
      const ax = this.x[p], az = this.z[p];
      const bx = this.x[i], bz = this.z[i];
      const cx = this.x[q], cz = this.z[q];
      const cross = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
      const la = Math.hypot(bx - ax, bz - az);
      const lb = Math.hypot(cx - bx, cz - bz);
      const lc = Math.hypot(cx - ax, cz - az);
      const denom = la * lb * lc;
      this.curvature[i] = denom > 1e-6 ? (2 * cross) / denom : 0;
    }

    // 5. Kerbs only where there is a corner worth kerbing, dilated so they run
    //    into and out of the turn rather than snapping on at the apex.
    const KERB_MIN_CURV = 1 / 420;
    const dil = Math.round(30 / step);
    const raw = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (Math.abs(this.curvature[i]) > KERB_MIN_CURV) raw[i] = 1;
    for (let i = 0; i < n; i++) {
      if (!raw[i]) continue;
      for (let k = -dil; k <= dil; k++) this.hasKerb[(i + k + n) % n] = 1;
    }

    // 6. Corner name markers, mapped from the source waypoints.
    for (let i = 0; i < m; i++) {
      const name = wps[i].name;
      if (!name) continue;
      const q = this.nearestIndexBrute(wps[i].x, wps[i].z);
      this.corners.push({ name, s: q * step });
    }
    this.corners.sort((a, b) => a.s - b.s);

    // 7. Uniform grid for point queries.
    for (let i = 0; i < n; i++) {
      const key = this.cellKey(this.x[i], this.z[i]);
      let list = this.grid.get(key);
      if (!list) { list = []; this.grid.set(key, list); }
      list.push(i);
    }
  }

  get spacing(): number { return this.length / this.n; }

  private cellKey(x: number, z: number): number {
    const cx = Math.floor(x / CELL) + 4096;
    const cz = Math.floor(z / CELL) + 4096;
    return cx * 8192 + cz;
  }

  private nearestIndexBrute(x: number, z: number): number {
    let best = 0, bd = Infinity;
    for (let i = 0; i < this.n; i++) {
      const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  /** Nearest centreline sample index to a world position. */
  nearestIndex(x: number, z: number): number {
    let best = -1, bd = Infinity;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const list = this.grid.get((cx + ox + 4096) * 8192 + (cz + oz + 4096));
        if (!list) continue;
        for (const i of list) {
          const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
          if (d < bd) { bd = d; best = i; }
        }
      }
    }
    return best >= 0 ? best : this.nearestIndexBrute(x, z);
  }

  /**
   * Project a world position onto the track and describe what is under it.
   * The projection refines onto the better of the two adjacent segments so the
   * lateral offset is exact rather than quantised to the sample spacing.
   */
  query(x: number, z: number, out?: SurfaceInfo): SurfaceInfo {
    const n = this.n;
    const i = this.nearestIndex(x, z);
    const step = this.spacing;

    // Project onto [i-1, i] and [i, i+1]; keep whichever is closer.
    let bestT = 0, bestSeg = i, bestDist = Infinity, bestLat = 0;
    for (const seg of [(i - 1 + n) % n, i]) {
      const j = (seg + 1) % n;
      const ax = this.x[seg], az = this.z[seg];
      const bx = this.x[j], bz = this.z[j];
      const ex = bx - ax, ez = bz - az;
      const len2 = ex * ex + ez * ez || 1;
      const t = clamp(((x - ax) * ex + (z - az) * ez) / len2, 0, 1);
      const px = ax + ex * t, pz = az + ez * t;
      const d = (x - px) ** 2 + (z - pz) ** 2;
      if (d < bestDist) {
        bestDist = d;
        bestSeg = seg;
        bestT = t;
        // Sign the offset with the left-normal at the segment start.
        bestLat = (x - px) * this.nx[seg] + (z - pz) * this.nz[seg];
      }
    }

    const j = (bestSeg + 1) % n;
    const t = bestT;
    const width = this.width[bestSeg] + (this.width[j] - this.width[bestSeg]) * t;
    const wall = this.wall[bestSeg] + (this.wall[j] - this.wall[bestSeg]) * t;
    const baseY = this.y[bestSeg] + (this.y[j] - this.y[bestSeg]) * t;
    const banking = 0;
    const s = (bestSeg + t) * step;

    const half = width / 2;
    const kerb = this.hasKerb[bestSeg] ? this.data.kerbWidth : 0;
    const a = Math.abs(bestLat);
    let surface: Surface;
    if (a <= half) surface = Surface.Track;
    else if (a <= half + kerb) surface = Surface.Kerb;
    else {
      const ro = this.runoff[bestSeg];
      surface = ro === 1 ? Surface.Gravel : ro === 2 ? Surface.Grass : Surface.AsphaltRunoff;
    }

    const r = out ?? ({} as SurfaceInfo);
    r.s = s;
    r.lateral = bestLat;
    r.index = bestSeg;
    r.width = width;
    r.wall = wall;
    r.surface = surface;
    r.height = baseY + banking * bestLat + (surface === Surface.Kerb ? 0.05 : 0);
    r.heading = this.heading[bestSeg];
    r.gradient = this.gradient[bestSeg] + (this.gradient[j] - this.gradient[bestSeg]) * t;
    return r;
  }

  /** Index for a distance along the lap (wraps). */
  indexAt(s: number): number {
    const i = Math.floor((s / this.length) * this.n);
    return ((i % this.n) + this.n) % this.n;
  }

  /** World position of a point at distance `s` and lateral offset `lat`. */
  pointAt(s: number, lat: number, out: { x: number; y: number; z: number }): void {
    const step = this.spacing;
    const f = s / step;
    const i = ((Math.floor(f) % this.n) + this.n) % this.n;
    const j = (i + 1) % this.n;
    const t = f - Math.floor(f);
    const cxp = this.x[i] + (this.x[j] - this.x[i]) * t;
    const czp = this.z[i] + (this.z[j] - this.z[i]) * t;
    const cyp = this.y[i] + (this.y[j] - this.y[i]) * t;
    let nxv = this.nx[i] + (this.nx[j] - this.nx[i]) * t;
    let nzv = this.nz[i] + (this.nz[j] - this.nz[i]) * t;
    const l = Math.hypot(nxv, nzv) || 1;
    nxv /= l; nzv /= l;
    out.x = cxp + nxv * lat;
    out.z = czp + nzv * lat;
    out.y = cyp;
  }

  headingAt(s: number): number {
    return this.heading[this.indexAt(s)];
  }

  /** The corner whose braking zone the car is currently in or approaching. */
  cornerNameAt(s: number): string | null {
    let best: CornerMark | null = null;
    for (const c of this.corners) {
      const d = ((c.s - s) % this.length + this.length) % this.length;
      if (d < 220 && (!best || d < ((best.s - s) % this.length + this.length) % this.length)) best = c;
    }
    return best ? best.name : null;
  }
}
