import {
  BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshLambertMaterial,
} from 'three';
import { TrackModel } from '../track/TrackModel';
import { paletteFor, KERB_RED, KERB_WHITE, LINE_WHITE, TRACK_ASPHALT, TRACK_ASPHALT_ALT } from './palette';

/**
 * Accumulates flat-shaded quads with per-quad colours into one non-indexed
 * geometry. Flat colours and hard edges are the whole look, so sharing
 * vertices between quads would be counterproductive.
 */
export class QuadBuilder {
  private pos: number[] = [];
  private col: number[] = [];

  /** Vertices in winding order a-b-c-d (counter-clockwise seen from above). */
  quad(
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    color: Color
  ): void {
    const { r, g, b } = color;
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    this.pos.push(ax, ay, az, cx, cy, cz, dx, dy, dz);
    for (let i = 0; i < 6; i++) this.col.push(r, g, b);
  }

  tri(
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    color: Color
  ): void {
    const { r, g, b } = color;
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    for (let i = 0; i < 3; i++) this.col.push(r, g, b);
  }

  /**
   * Emits a quad wound so its face normal points along the reference
   * direction. Hand-winding every strip and box by eye is how you end up with
   * an inside-out world, so the orientation is derived rather than assumed.
   */
  quadFacing(
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    colour: Color, rx: number, ry: number, rz: number
  ): void {
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (nx * rx + ny * ry + nz * rz >= 0) {
      this.quad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, colour);
    } else {
      this.quad(dx, dy, dz, cx, cy, cz, bx, by, bz, ax, ay, az, colour);
    }
  }

  triFacing(
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    colour: Color, rx: number, ry: number, rz: number
  ): void {
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (nx * rx + ny * ry + nz * rz >= 0) this.tri(ax, ay, az, bx, by, bz, cx, cy, cz, colour);
    else this.tri(cx, cy, cz, bx, by, bz, ax, ay, az, colour);
  }

  get count(): number { return this.pos.length / 3; }

  build(): BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

function meshFrom(qb: QuadBuilder, opts: { flat?: boolean } = {}): Mesh | null {
  const geo = qb.build();
  if (!geo) return null;
  const mat = new MeshLambertMaterial({ vertexColors: true, flatShading: opts.flat ?? true });
  const m = new Mesh(geo, mat);
  m.matrixAutoUpdate = false;
  return m;
}

export interface TrackMeshResult {
  group: Group;
  triangles: number;
}

/**
 * Builds the circuit's geometry: surface, kerbs, runoff, barriers and the
 * terrain apron that carries the elevation out beyond the barriers.
 */
export function buildTrackMesh(track: TrackModel): TrackMeshResult {
  const pal = paletteFor(track.data.theme);
  const n = track.n;
  const group = new Group();
  group.name = 'track';

  const surface = new QuadBuilder();
  const kerbs = new QuadBuilder();
  const runoff = new QuadBuilder();
  const walls = new QuadBuilder();
  const terrain = new QuadBuilder();
  const markings = new QuadBuilder();

  const KERB_W = track.data.kerbWidth;
  const WALL_H = 1.15;
  const TERRAIN_OUT = 190;

  // Offsets from the centreline, in metres, for sample i.
  const px = (i: number, lat: number, dy: number, out: number[]) => {
    out[0] = track.x[i] + track.nx[i] * lat;
    out[1] = track.y[i] + dy;
    out[2] = track.z[i] + track.nz[i] * lat;
  };

  const a: number[] = [0, 0, 0], b: number[] = [0, 0, 0], c: number[] = [0, 0, 0], d: number[] = [0, 0, 0];

  const runoffColour = (i: number): Color => {
    const ro = track.runoff[i];
    return ro === 1 ? pal.gravel : ro === 2 ? pal.grass : pal.asphaltRunoff;
  };

  /** Emits a horizontal strip quad between samples i and j, facing upward. */
  const strip = (
    qb: QuadBuilder, i: number, j: number,
    latIA: number, latIB: number, latJA: number, latJB: number,
    dyA: number, dyB: number, colour: Color
  ) => {
    px(i, latIA, dyA, a); px(j, latJA, dyA, b);
    px(j, latJB, dyB, c); px(i, latIB, dyB, d);
    qb.quadFacing(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2], colour, 0, 1, 0);
  };

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const hi = track.width[i] / 2, hj = track.width[j] / 2;

    // --- road surface ------------------------------------------------------
    strip(surface, i, j, -hi, hi, -hj, hj, 0, 0, (i >> 3) % 2 ? TRACK_ASPHALT : TRACK_ASPHALT_ALT);

    // --- kerbs, only through the corners ----------------------------------
    if (track.hasKerb[i] && track.hasKerb[j]) {
      const col = Math.floor(i / 2) % 2 ? KERB_RED : KERB_WHITE;
      for (const sgn of [-1, 1]) {
        strip(kerbs, i, j,
          sgn * hi, sgn * (hi + KERB_W),
          sgn * hj, sgn * (hj + KERB_W),
          0.02, 0.06, col);
      }
    }

    // --- runoff, from the kerb edge out to the barrier ---------------------
    const ki = track.hasKerb[i] ? KERB_W : 0, kj = track.hasKerb[j] ? KERB_W : 0;
    const wi = track.wall[i], wj = track.wall[j];
    const rc = runoffColour(i);
    for (const sgn of [-1, 1]) {
      if (wi - (hi + ki) < 0.2) continue;
      strip(runoff, i, j,
        sgn * (hi + ki), sgn * wi,
        sgn * (hj + kj), sgn * wj,
        -0.02, -0.06, rc);
    }

    // --- barriers ----------------------------------------------------------
    for (const sgn of [-1, 1]) {
      px(i, sgn * wi, -0.06, a); px(j, sgn * wj, -0.06, b);
      const topA = a[1] + WALL_H, topB = b[1] + WALL_H;
      // The visible face is the one pointing back at the track.
      const inX = -sgn * track.nx[i], inZ = -sgn * track.nz[i];
      walls.quadFacing(
        a[0], a[1], a[2], b[0], b[1], b[2], b[0], topB, b[2], a[0], topA, a[2],
        pal.wall, inX, 0, inZ
      );
      // A thin cap so the barrier reads as a solid object from the cockpit.
      px(i, sgn * (wi + 0.35), 0, c); px(j, sgn * (wj + 0.35), 0, d);
      walls.quadFacing(
        a[0], topA, a[2], b[0], topB, b[2], d[0], topB, d[2], c[0], topA, c[2],
        pal.wallTop, 0, 1, 0
      );
    }
  }

  // --- terrain apron, at a coarser stride --------------------------------
  const TS = 6;
  for (let i = 0; i < n; i += TS) {
    const j = (i + TS) % n;
    const wi = track.wall[i] + 0.4, wj = track.wall[j] + 0.4;
    const col = (i / TS) % 2 ? pal.ground : pal.groundAlt;
    for (const sgn of [-1, 1]) {
      strip(terrain, i, j,
        sgn * wi, sgn * (wi + TERRAIN_OUT),
        sgn * wj, sgn * (wj + TERRAIN_OUT),
        -0.5, -3.5, col);
    }
  }

  // --- start/finish line and sector markers -------------------------------
  const band = (s: number, colour: Color, depth: number, checker: boolean) => {
    const i = track.indexAt(s);
    const j = (i + Math.max(1, Math.round(depth / track.spacing))) % n;
    const hi = track.width[i] / 2, hj = track.width[j] / 2;
    const CELLS = checker ? 18 : 1;
    for (let k = 0; k < CELLS; k++) {
      const t0 = k / CELLS, t1 = (k + 1) / CELLS;
      const l0i = -hi + 2 * hi * t0, l1i = -hi + 2 * hi * t1;
      const l0j = -hj + 2 * hj * t0, l1j = -hj + 2 * hj * t1;
      const col = checker ? (k % 2 ? LINE_WHITE : new Color(0x1a1c20)) : colour;
      strip(markings, i, j, l0i, l1i, l0j, l1j, 0.012, 0.012, col);
    }
  };
  band(0, LINE_WHITE, 1.6, true);
  for (const frac of track.data.sectors) band(frac * track.length, new Color(0xf2d13b), 0.6, false);

  // A single distant plane closes the gap between the terrain apron's edge and
  // the horizon, so the world does not simply stop in mid-air.
  {
    let minY = Infinity, cx = 0, cz = 0;
    for (let i = 0; i < n; i++) { minY = Math.min(minY, track.y[i]); cx += track.x[i]; cz += track.z[i]; }
    cx /= n; cz /= n;
    const R = 7000;
    terrain.quadFacing(
      cx - R, minY - 4, cz - R, cx + R, minY - 4, cz - R,
      cx + R, minY - 4, cz + R, cx - R, minY - 4, cz + R,
      pal.ground, 0, 1, 0
    );
  }

  let triangles = 0;
  for (const qb of [terrain, runoff, surface, kerbs, markings, walls]) {
    const m = meshFrom(qb);
    if (m) { group.add(m); triangles += qb.count / 3; }
  }
  return { group, triangles };
}
