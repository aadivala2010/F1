/**
 * Turns a closed polygon of corner vertices into a smooth, sampled centerline.
 *
 * Each vertex carries a real corner radius in metres; the path is straight
 * between vertices and filleted with a constant-radius arc at each one. A
 * closed polygon closes by construction, so no gap-fixing is needed — the
 * layout you digitise is the layout you drive.
 */

const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (a) => Math.hypot(a[0], a[1]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

/**
 * @param pts   [[x,z], ...] closed polygon (no repeated last point)
 * @param radii per-vertex fillet radius in world units
 * @returns per-vertex fillet descriptions
 */
export function fillets(pts, radii) {
  const n = pts.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const P = pts[i];
    const A = pts[(i - 1 + n) % n];
    const C = pts[(i + 1) % n];
    const dIn = norm(sub(P, A));
    const dOut = norm(sub(C, P));
    const sinD = cross(dIn, dOut);
    const cosD = dot(dIn, dOut);
    const delta = Math.atan2(sinD, cosD); // signed deflection, + = left

    if (Math.abs(delta) < 1e-6) {
      out.push({ kind: 'point', P, delta: 0, r: 0, t: 0, start: P, end: P });
      continue;
    }
    // Never let a fillet eat more than 45% of either neighbouring leg.
    const maxT = 0.45 * Math.min(len(sub(P, A)), len(sub(C, P)));
    let r = radii[i];
    let t = r * Math.abs(Math.tan(delta / 2));
    if (t > maxT) { t = maxT; r = t / Math.abs(Math.tan(delta / 2)); }

    const start = [P[0] - dIn[0] * t, P[1] - dIn[1] * t];
    const end = [P[0] + dOut[0] * t, P[1] + dOut[1] * t];
    // Arc centre sits perpendicular to the incoming direction.
    // Centre lies perpendicular-left of travel for a left turn, right for a right.
    const sgn = Math.sign(delta);
    const cx = start[0] - dIn[1] * r * sgn;
    const cz = start[1] + dIn[0] * r * sgn;
    out.push({ kind: 'arc', P, delta, r, t, start, end, centre: [cx, cz], dIn, dOut });
  }
  return out;
}

/**
 * Sample the filleted polygon. Returns {pts:[{x,z,dist,vertex,tArc}], length}.
 * `vertex` is the index of the vertex a sample belongs to (arc samples), or -1
 * for samples on the straight leading into it.
 */
export function sampleLoop(pts, radii, opts = {}) {
  const straightStep = opts.straightStep ?? 25;
  const arcStepDeg = opts.arcStepDeg ?? 6;
  const arcStepM = opts.arcStepM ?? 8;
  const n = pts.length;
  const f = fillets(pts, radii);
  const out = [];
  let dist = 0;

  const push = (x, z, vertex, frac) => {
    out.push({ x, z, dist, vertex, frac });
  };

  for (let i = 0; i < n; i++) {
    const cur = f[i];
    const prev = f[(i - 1 + n) % n];
    // straight from prev.end to cur.start
    const a = prev.end, b = cur.start;
    const segLen = len(sub(b, a));
    const steps = Math.max(1, Math.round(segLen / straightStep));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      push(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, -1, 0);
      dist += segLen / steps;
    }
    if (cur.kind === 'point') { push(cur.P[0], cur.P[1], i, 0); continue; }

    // arc
    const arcLen = Math.abs(cur.delta) * cur.r;
    const asteps = Math.max(2, Math.ceil(Math.max(Math.abs(cur.delta) / DEG / arcStepDeg, arcLen / arcStepM)));
    const a0 = Math.atan2(cur.start[1] - cur.centre[1], cur.start[0] - cur.centre[0]);
    for (let s = 0; s < asteps; s++) {
      const t = s / asteps;
      const ang = a0 + cur.delta * t;
      push(cur.centre[0] + Math.cos(ang) * cur.r, cur.centre[1] + Math.sin(ang) * cur.r, i, t);
      dist += arcLen / asteps;
    }
  }
  // Every straight (including the wrap-around one) was walked inside the loop,
  // so `dist` is already the full perimeter.
  return { pts: out, length: dist, fillets: f };
}

export { TAU };
