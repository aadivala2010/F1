import { Color, Group, Mesh, MeshLambertMaterial } from 'three';
import { QuadBuilder } from '../render/TrackMesh';
import { TrackModel } from '../track/TrackModel';
import { paletteFor } from '../render/palette';

/** Deterministic PRNG so a circuit's surroundings are the same every session. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function boxAt(qb: QuadBuilder, cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, colour: Color): void {
  const x0 = cx - hx, x1 = cx + hx, y0 = cy - hy, y1 = cy + hy, z0 = cz - hz, z1 = cz + hz;
  qb.quadFacing(x0, y1, z0, x1, y1, z0, x1, y1, z1, x0, y1, z1, colour, 0, 1, 0);
  qb.quadFacing(x0, y0, z1, x1, y0, z1, x1, y0, z0, x0, y0, z0, colour, 0, -1, 0);
  qb.quadFacing(x0, y0, z1, x0, y1, z1, x1, y1, z1, x1, y0, z1, colour, 0, 0, 1);
  qb.quadFacing(x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z0, colour, 0, 0, -1);
  qb.quadFacing(x1, y0, z1, x1, y1, z1, x1, y1, z0, x1, y0, z0, colour, 1, 0, 0);
  qb.quadFacing(x0, y0, z0, x0, y1, z0, x0, y1, z1, x0, y0, z1, colour, -1, 0, 0);
}

/** A five-sided cone — enough silhouette for a tree, almost no triangles. */
function cone(qb: QuadBuilder, cx: number, baseY: number, cz: number, radius: number, height: number, colour: Color): void {
  const S = 5;
  for (let i = 0; i < S; i++) {
    const a0 = (i / S) * Math.PI * 2, a1 = ((i + 1) / S) * Math.PI * 2;
    const mx = Math.cos((a0 + a1) / 2), mz = Math.sin((a0 + a1) / 2);
    qb.triFacing(
      cx + Math.cos(a0) * radius, baseY, cz + Math.sin(a0) * radius,
      cx + Math.cos(a1) * radius, baseY, cz + Math.sin(a1) * radius,
      cx, baseY + height, cz, colour, mx, 0.35, mz
    );
  }
}

function tree(qb: QuadBuilder, x: number, y: number, z: number, h: number, r: number, leaf: Color, broadleaf: boolean): void {
  const trunk = new Color(0x4a3a2c);
  boxAt(qb, x, y + h * 0.14, z, r * 0.13, h * 0.14, r * 0.13, trunk);
  if (broadleaf) {
    cone(qb, x, y + h * 0.22, z, r, h * 0.55, leaf);
    cone(qb, x, y + h * 0.5, z, r * 0.72, h * 0.45, leaf);
  } else {
    cone(qb, x, y + h * 0.18, z, r, h * 0.5, leaf);
    cone(qb, x, y + h * 0.45, z, r * 0.75, h * 0.42, leaf);
    cone(qb, x, y + h * 0.68, z, r * 0.5, h * 0.35, leaf);
  }
}

/** Sloped seating bank with a flat roof, aligned to the track direction. */
function grandstand(
  qb: QuadBuilder, x: number, y: number, z: number, dirX: number, dirZ: number,
  length: number, height: number, depth: number, body: Color, roof: Color
): void {
  const nx = -dirZ, nz = dirX; // outward normal
  const hl = length / 2;
  const p = (along: number, out: number, up: number): [number, number, number] =>
    [x + dirX * along + nx * out, y + up, z + dirZ * along + nz * out];

  const [a0x, a0y, a0z] = p(-hl, 0, 0);
  const [b0x, b0y, b0z] = p(hl, 0, 0);
  const [a1x, a1y, a1z] = p(-hl, depth, height);
  const [b1x, b1y, b1z] = p(hl, depth, height);
  // Seating face, tilted back and up toward the track.
  qb.quadFacing(a0x, a0y, a0z, b0x, b0y, b0z, b1x, b1y, b1z, a1x, a1y, a1z, body, -nx, 1, -nz);
  // Back wall.
  const [a2x, a2y, a2z] = p(-hl, depth, 0);
  const [b2x, b2y, b2z] = p(hl, depth, 0);
  qb.quadFacing(a2x, a2y, a2z, b2x, b2y, b2z, b1x, b1y, b1z, a1x, a1y, a1z, body, nx, 0, nz);
  // Roof slab, cantilevered forward over the seats.
  const [r0x, r0y, r0z] = p(-hl, depth * 0.1, height + 1.2);
  const [r1x, r1y, r1z] = p(hl, depth * 0.1, height + 1.2);
  const [r2x, r2y, r2z] = p(hl, depth, height + 1.2);
  const [r3x, r3y, r3z] = p(-hl, depth, height + 1.2);
  qb.quadFacing(r0x, r0y, r0z, r1x, r1y, r1z, r2x, r2y, r2z, r3x, r3y, r3z, roof, 0, 1, 0);
  // Roof supports.
  for (const t of [-0.8, -0.27, 0.27, 0.8]) {
    const [sx, sy, sz] = p(hl * t, depth * 0.92, 0);
    boxAt(qb, sx, sy + (height + 1.2) / 2, sz, 0.25, (height + 1.2) / 2, 0.25, roof);
  }
}

export interface SceneryResult {
  group: Group;
  triangles: number;
}

/**
 * Surroundings are deliberately simple — flat-shaded blocks and silhouettes,
 * no windows, signage or architectural detail. Enough that Baku reads as a
 * city street circuit and Spa as a forest, while the geometry budget stays on
 * the track surface and the driving model.
 */
export function buildScenery(track: TrackModel): SceneryResult {
  const pal = paletteFor(track.data.theme);
  const rand = rng(hash(track.data.id));
  const qb = new QuadBuilder();
  const n = track.n;
  const theme = track.data.theme;

  /** True if a world position is clear of the racing surface. */
  const clearOfTrack = (x: number, z: number, margin: number): boolean => {
    const info = track.query(x, z);
    return Math.abs(info.lateral) > info.wall + margin;
  };

  const place = (i: number, side: number, out: number): [number, number, number] => {
    const lat = side * (track.wall[i] + out);
    return [track.x[i] + track.nx[i] * lat, track.y[i] - 0.5, track.z[i] + track.nz[i] * lat];
  };

  // --- vegetation / buildings along the lap --------------------------------
  const step = theme === 'city' ? 12 : 7;
  for (let i = 0; i < n; i += step) {
    for (const side of [1, -1]) {
      const count = theme === 'forest' ? 3 : theme === 'parkland' ? 2 : 1;
      for (let k = 0; k < count; k++) {
        const out = 8 + rand() * (theme === 'city' ? 26 : 70);
        const [x, y, z] = place(i, side, out);
        if (!clearOfTrack(x, z, 4)) continue;
        const leaf = pal.scenery[Math.floor(rand() * pal.scenery.length)];
        if (theme === 'city') {
          const h = 12 + rand() * 46;
          const w = 8 + rand() * 16, d = 8 + rand() * 16;
          if (out < 34) boxAt(qb, x, y + h / 2, z, w / 2, h / 2, d / 2, leaf);
        } else if (theme === 'coastal') {
          if (rand() < 0.45) {
            // Palms: a bare trunk with a small crown.
            boxAt(qb, x, y + 4, z, 0.2, 4, 0.2, new Color(0x6b5a44));
            cone(qb, x, y + 7.4, z, 2.2, 2.0, new Color(0x4f8a3f));
          } else {
            boxAt(qb, x, y + 3, z, 4 + rand() * 6, 3, 4 + rand() * 6, leaf);
          }
        } else {
          const h = (theme === 'forest' ? 14 : 10) + rand() * (theme === 'forest' ? 12 : 8);
          tree(qb, x, y, z, h, h * (theme === 'forest' ? 0.2 : 0.3), leaf, theme === 'parkland');
        }
      }
    }
  }

  // --- grandstands flanking the start/finish straight ----------------------
  for (const s of [0, -170, 150]) {
    const i = track.indexAt(((s % track.length) + track.length) % track.length);
    for (const side of [1, -1]) {
      const out = 6;
      const [x, y, z] = place(i, side, out);
      if (!clearOfTrack(x, z, 2)) continue;
      grandstand(qb, x, y, z, track.tx[i] * side, track.tz[i] * side, 110, 12, 18,
        new Color(0xb9bec6), new Color(0x8f959d));
    }
  }

  // --- per-circuit landmarks ------------------------------------------------
  landmarks(qb, track, rand);

  const group = new Group();
  const geo = qb.build();
  if (geo) {
    const m = new Mesh(geo, new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    m.matrixAutoUpdate = false;
    group.add(m);
  }
  return { group, triangles: qb.count / 3 };
}

/**
 * A distinct silhouette per circuit, from a handful of blocky shapes:
 * Baku's old city walls, Monza's parkland gantry, Spa's pit tower and pine
 * banks, Miami's stadium mass and marina.
 */
function landmarks(qb: QuadBuilder, track: TrackModel, rand: () => number): void {
  const n = track.n;
  const at = (i: number, lat: number, dy = 0): [number, number, number] => [
    track.x[i] + track.nx[i] * lat,
    track.y[i] + dy,
    track.z[i] + track.nz[i] * lat,
  ];

  // Start/finish gantry, common to every circuit.
  {
    const i = track.indexAt(6);
    const hw = track.width[i] / 2 + 1.5;
    const dark = new Color(0x2c3037);
    for (const s of [1, -1]) {
      const [x, y, z] = at(i, s * hw);
      boxAt(qb, x, y + 3.4, z, 0.35, 3.4, 0.35, dark);
    }
    const [cx, cy, cz] = at(i, 0);
    boxAt(qb, cx, cy + 6.9, cz, 0.5, 0.55, hw, dark);
  }

  switch (track.data.theme) {
    case 'city': {
      // Baku: the old city walls — a continuous low sandstone run with
      // crenellations, following the narrow castle section.
      const stone = new Color(0xc4b393);
      const stoneDark = new Color(0xb0a084);
      let start = -1, end = -1;
      for (let i = 0; i < n; i++) {
        if (track.width[i] < 10.5) { if (start < 0) start = i; end = i; }
      }
      if (start >= 0) {
        for (let i = start - 30; i < end + 30; i += 3) {
          const k = (i + n) % n;
          for (const s of [1, -1]) {
            const [x, y, z] = at(k, s * (track.wall[k] + 2.2));
            boxAt(qb, x, y + 3.0, z, 1.6, 3.0, 1.2, stone);
            if (i % 12 === 0) boxAt(qb, x, y + 6.6, z, 0.8, 0.7, 1.0, stoneDark);
          }
        }
        // A gate tower where the section is tightest.
        const mid = Math.floor((start + end) / 2);
        const [gx, gy, gz] = at(mid, track.wall[mid] + 6);
        boxAt(qb, gx, gy + 9, gz, 4, 9, 4, stone);
        boxAt(qb, gx, gy + 19, gz, 3, 1.2, 3, stoneDark);
      }
      break;
    }
    case 'forest': {
      // Spa: the pit-straight tower and dense pine banks on the hillsides.
      const i = track.indexAt(40);
      const [x, y, z] = at(i, -(track.wall[i] + 14));
      boxAt(qb, x, y + 14, z, 7, 14, 5, new Color(0xd6d9dd));
      boxAt(qb, x, y + 29, z, 8, 1.2, 6, new Color(0xaeb3ba));
      // Pine bank on the outside of the fast section.
      for (let k = 0; k < n; k += 5) {
        if (Math.abs(track.curvature[k]) > 1 / 200) continue;
        const side = rand() < 0.5 ? 1 : -1;
        const out = 60 + rand() * 90;
        const [tx, ty, tz] = at(k, side * (track.wall[k] + out), -1);
        const info = track.query(tx, tz);
        if (Math.abs(info.lateral) < info.wall + 6) continue;
        tree(qb, tx, ty, tz, 18 + rand() * 12, 3.4, new Color(0x1f4423), false);
      }
      break;
    }
    case 'coastal': {
      // Miami: the stadium mass beside the slow infield, and a marina.
      const slow = findSlowestSection(track);
      const [sx, sy, sz] = at(slow, -(track.wall[slow] + 90));
      const shell = new Color(0xe8e4d8);
      for (let r = 0; r < 4; r++) {
        const a = (r / 4) * Math.PI * 2;
        boxAt(qb, sx + Math.cos(a) * 70, sy + 16, sz + Math.sin(a) * 70,
          r % 2 ? 74 : 12, 16, r % 2 ? 12 : 74, shell);
      }
      // Marina: a quay with a row of moored boats on the fastest straight.
      const fast = findStraightestSection(track);
      const water = new Color(0x2f7fa3);
      const [wx, wy, wz] = at(fast, track.wall[fast] + 150);
      boxAt(qb, wx, wy - 1.2, wz, 150, 0.6, 90, water);
      for (let b = 0; b < 14; b++) {
        const bx = wx - 120 + b * 18 + rand() * 6;
        const bz = wz - 40 + rand() * 70;
        boxAt(qb, bx, wy + 0.6, bz, 5, 1.0, 1.6, new Color(0xf2f0ea));
        boxAt(qb, bx - 1, wy + 4.5, bz, 0.15, 3.5, 0.15, new Color(0xd8d5cc));
      }
      break;
    }
    default: {
      // Monza: the parkland reads through the trees; add the old banking stub
      // as a blocky curved wall behind the main straight.
      const i = track.indexAt(track.length * 0.94);
      const grey = new Color(0xb4b0a6);
      for (let k = 0; k < 16; k++) {
        const idx = (i + k * 4) % n;
        const [x, y, z] = at(idx, -(track.wall[idx] + 40), -1);
        if (Math.abs(track.query(x, z).lateral) < track.query(x, z).wall + 8) continue;
        boxAt(qb, x, y + 2 + k * 0.25, z, 5, 2 + k * 0.25, 3, grey);
      }
      break;
    }
  }
}

function findSlowestSection(track: TrackModel): number {
  let best = 0, worst = 0;
  for (let i = 0; i < track.n; i++) {
    const c = Math.abs(track.curvature[i]);
    if (c > worst) { worst = c; best = i; }
  }
  return best;
}

function findStraightestSection(track: TrackModel): number {
  let best = 0, bestRun = 0, run = 0, runStart = 0;
  for (let i = 0; i < track.n; i++) {
    if (Math.abs(track.curvature[i]) < 1 / 900) {
      if (run === 0) runStart = i;
      run++;
      if (run > bestRun) { bestRun = run; best = runStart + Math.floor(run / 2); }
    } else run = 0;
  }
  return best % track.n;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
