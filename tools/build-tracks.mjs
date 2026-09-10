/**
 * Fillets each digitised circuit polygon, solves the pixel->metre scale so the
 * lap measures its official length, and writes tracks/<id>.json — the format
 * the game loads. Run: `npm run tracks`.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { circuits } from './circuits.mjs';
import { sampleLoop, DEG } from './geom.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, '..', 'tracks');

/** Interpolate an annotated per-vertex property around the loop by distance. */
function interpolateProperty(samples, vertices, key, fallback) {
  const n = vertices.length;
  // Distance at which each vertex's arc is centred.
  const anchor = new Array(n).fill(null);
  for (const s of samples) {
    if (s.vertex >= 0 && anchor[s.vertex] === null) anchor[s.vertex] = s.dist;
  }
  const known = [];
  for (let i = 0; i < n; i++) {
    if (vertices[i][key] !== undefined && anchor[i] !== null) {
      known.push({ d: anchor[i], val: vertices[i][key] });
    }
  }
  const total = samples[samples.length - 1].dist + (samples[1].dist - samples[0].dist);
  if (known.length === 0) return samples.map(() => fallback);
  if (known.length === 1) return samples.map(() => known[0].val);

  return samples.map((s) => {
    // Find the bracketing pair, wrapping around the lap.
    let lo = known[known.length - 1], hi = known[0];
    for (let i = 0; i < known.length; i++) {
      if (known[i].d <= s.dist) lo = known[i];
    }
    for (let i = known.length - 1; i >= 0; i--) {
      if (known[i].d >= s.dist) hi = known[i];
    }
    let span = hi.d - lo.d;
    let along = s.dist - lo.d;
    if (span <= 0) { span += total; }
    if (along < 0) along += total;
    if (span <= 0) return lo.val;
    const t = Math.min(1, Math.max(0, along / span));
    const e = t * t * (3 - 2 * t); // smoothstep — no kinks in the elevation
    return lo.val + (hi.val - lo.val) * e;
  });
}

/** Runoff is categorical, so it steps at the nearest annotated vertex. */
function stepProperty(samples, vertices, key, fallback) {
  const n = vertices.length;
  const anchor = new Array(n).fill(null);
  for (const s of samples) if (s.vertex >= 0 && anchor[s.vertex] === null) anchor[s.vertex] = s.dist;
  const known = [];
  for (let i = 0; i < n; i++) {
    if (vertices[i][key] !== undefined && anchor[i] !== null) known.push({ d: anchor[i], val: vertices[i][key] });
  }
  if (!known.length) return samples.map(() => fallback);
  return samples.map((s) => {
    let val = known[known.length - 1].val;
    for (const k of known) if (k.d <= s.dist) val = k.val;
    return val;
  });
}

function build(circuit) {
  const verts = circuit.vertices;
  const radii = verts.map((p) => p.r);

  // Solve pixel->metre scale: fillet radii are already in metres, so the
  // filleted length is not simply linear in scale. Two or three fixed-point
  // iterations converge to well under a metre.
  let scale = 1;
  {
    // Seed from the raw polygon perimeter.
    let peri = 0;
    for (let i = 0; i < verts.length; i++) {
      const a = verts[i], b = verts[(i + 1) % verts.length];
      peri += Math.hypot(b.px - a.px, b.py - a.py);
    }
    scale = circuit.realLength / peri;
    for (let it = 0; it < 40; it++) {
      const pts = verts.map((p) => [p.px * scale, p.py * scale]);
      const { length } = sampleLoop(pts, radii, { straightStep: 1e9, arcStepDeg: 30 });
      scale *= circuit.realLength / length;
    }
  }

  const pts = verts.map((p) => [p.px * scale, p.py * scale]);
  const { pts: samples, length, fillets: fil } = sampleLoop(pts, radii, {
    straightStep: 22, arcStepDeg: 5, arcStepM: 7,
  });

  // Rotate the sample ring so index 0 sits on the start/finish line.
  const vertexDist = new Array(verts.length).fill(null);
  for (const s2 of samples) if (s2.vertex >= 0 && vertexDist[s2.vertex] === null) vertexDist[s2.vertex] = s2.dist;
  const startSpec = circuit.start ?? { afterVertex: 0, offset: 0 };
  const startDist = ((vertexDist[startSpec.afterVertex] ?? 0) + startSpec.offset) % length;
  let startIndex = 0;
  for (let i = 0; i < samples.length; i++) if (samples[i].dist <= startDist) startIndex = i;
  const rot = (arr) => arr.slice(startIndex).concat(arr.slice(0, startIndex));

  const base = circuit.base;
  const width = interpolateProperty(samples, verts, 'w', base.width);
  const elev = interpolateProperty(samples, verts, 'y', base.y ?? 0);
  const wall = interpolateProperty(samples, verts, 'wall', base.wall);
  const runoff = stepProperty(samples, verts, 'ro', base.ro ?? 0);

  const rSamples = rot(samples);
  const rWidth = rot(width), rElev = rot(elev), rWall = rot(wall), rRunoff = rot(runoff);

  // Centre the world on the circuit's bounding box.
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of samples) {
    minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
    minZ = Math.min(minZ, s.z); maxZ = Math.max(maxZ, s.z);
  }
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;

  const r2 = (n) => Math.round(n * 100) / 100;
  const waypoints = rSamples.map((s, i) => {
    const wp = {
      x: r2(s.x - cx),
      z: r2(s.z - cz),
      y: r2(rElev[i]),
      width: r2(rWidth[i]),
      banking: 0,
      wall: r2(rWall[i]),
    };
    if (rRunoff[i]) wp.runoff = rRunoff[i];
    if (s.vertex >= 0 && s.frac === 0 && verts[s.vertex].name) wp.name = verts[s.vertex].name;
    return wp;
  });

  // Sector splits, as a fraction of the lap measured from the start line.
  const sectors = circuit.sectorVertex.map((vi) => {
    const d = ((vertexDist[vi] ?? 0) - startDist + length) % length;
    return r2(d / length);
  });

  // Report corners whose radius the fillet had to shrink to fit its straights.
  const clamped = [];
  fil.forEach((f, i) => {
    if (f.kind !== 'arc') return;
    if (f.r < radii[i] - 0.5) {
      clamped.push(`${verts[i].name ?? '#' + i} ${radii[i]}m->${Math.round(f.r)}m`);
    }
  });

  return {
    data: {
      id: circuit.id,
      name: circuit.name,
      fullName: circuit.fullName,
      country: circuit.country,
      length: circuit.realLength,
      targetLap: circuit.targetLap,
      theme: circuit.theme,
      sectors,
      kerbWidth: 1.2,
      waypoints,
    },
    report: {
      wp: waypoints.length,
      length,
      scale,
      clamped,
      extent: [maxX - minX, maxZ - minZ],
      elevRange: [Math.min(...elev), Math.max(...elev)],
      corners: fil.filter((f) => f.kind === 'arc').map((f) => Math.abs(f.delta) / DEG),
    },
  };
}

mkdirSync(OUT, { recursive: true });
const f = (v, d = 1) => v.toFixed(d);
const index = [];
for (const circuit of circuits) {
  const { data, report: r } = build(circuit);
  writeFileSync(resolve(OUT, `${circuit.id}.json`), JSON.stringify(data, null, 1) + '\n');

  // A decimated outline for the menu previews, so picking a circuit does not
  // require downloading every circuit's full waypoint list.
  const stride = Math.max(1, Math.round(data.waypoints.length / 90));
  const outline = [];
  for (let i = 0; i < data.waypoints.length; i += stride) {
    outline.push(Math.round(data.waypoints[i].x), Math.round(data.waypoints[i].z));
  }
  index.push({
    id: data.id, name: data.name, fullName: data.fullName, country: data.country,
    length: data.length, targetLap: data.targetLap, theme: data.theme,
    corners: circuit.cornerCount,
    outline,
  });
  console.log(
    `${data.name.padEnd(18)} ${f(r.length, 1).padStart(7)}m (${data.length})  ${String(r.wp).padStart(4)}wp  ` +
    `scale ${f(r.scale, 3)} m/px  extent ${f(r.extent[0], 0)}x${f(r.extent[1], 0)}m  ` +
    `elev ${f(r.elevRange[0], 0)}..${f(r.elevRange[1], 0)}m  sectors ${data.sectors.join('/')}`
  );
  if (r.clamped.length) console.log(`   radius clamped: ${r.clamped.join(', ')}`);
}
writeFileSync(resolve(OUT, 'index.json'), JSON.stringify(index) + '\n');
console.log(`wrote tracks/index.json (${index.length} circuits)`);
