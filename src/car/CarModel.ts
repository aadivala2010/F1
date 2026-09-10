import { Color, Group, Mesh, MeshLambertMaterial, Object3D } from 'three';
import { QuadBuilder } from '../render/TrackMesh';
import { F1_CONFIG, type VehicleConfig } from '../physics/VehicleConfig';

/**
 * Low-poly ground-effect F1 car, built at true scale: 1 unit = 1 metre.
 * 5.6 m long, 2.0 m wide, on a 3.6 m wheelbase.
 *
 * Local frame matches the physics: +X forward, +Y up, +Z to the car's left.
 */

export const CAR_LENGTH = 5.6;
export const CAR_WIDTH = 2.0;
export const CAR_HALF_WIDTH = CAR_WIDTH / 2;

interface Section {
  /** Longitudinal station, metres from the CG. */
  x: number;
  /** Centre height. */
  y: number;
  halfWidth: number;
  halfHeight: number;
}

/** Sweeps a rectangular cross-section along X, producing a tapered solid. */
function sweep(qb: QuadBuilder, sections: Section[], colour: Color, cap = true): void {
  for (let i = 0; i < sections.length - 1; i++) {
    const s = sections[i], t = sections[i + 1];
    const sy0 = s.y - s.halfHeight, sy1 = s.y + s.halfHeight;
    const ty0 = t.y - t.halfHeight, ty1 = t.y + t.halfHeight;
    const sw = s.halfWidth, tw = t.halfWidth;
    qb.quadFacing(s.x, sy1, -sw, t.x, ty1, -tw, t.x, ty1, tw, s.x, sy1, sw, colour, 0, 1, 0);
    qb.quadFacing(s.x, sy0, sw, t.x, ty0, tw, t.x, ty0, -tw, s.x, sy0, -sw, colour, 0, -1, 0);
    qb.quadFacing(s.x, sy0, sw, s.x, sy1, sw, t.x, ty1, tw, t.x, ty0, tw, colour, 0, 0, 1);
    qb.quadFacing(t.x, ty0, -tw, t.x, ty1, -tw, s.x, sy1, -sw, s.x, sy0, -sw, colour, 0, 0, -1);
  }
  if (cap) {
    const f = sections[0], r = sections[sections.length - 1];
    qb.quadFacing(f.x, f.y - f.halfHeight, -f.halfWidth, f.x, f.y + f.halfHeight, -f.halfWidth,
      f.x, f.y + f.halfHeight, f.halfWidth, f.x, f.y - f.halfHeight, f.halfWidth, colour, 1, 0, 0);
    qb.quadFacing(r.x, r.y - r.halfHeight, r.halfWidth, r.x, r.y + r.halfHeight, r.halfWidth,
      r.x, r.y + r.halfHeight, -r.halfWidth, r.x, r.y - r.halfHeight, -r.halfWidth, colour, -1, 0, 0);
  }
}

/** Axis-aligned box from its centre and half-extents. */
function boxAt(qb: QuadBuilder, cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, colour: Color): void {
  const x0 = cx - hx, x1 = cx + hx, y0 = cy - hy, y1 = cy + hy, z0 = cz - hz, z1 = cz + hz;
  qb.quadFacing(x0, y1, z0, x1, y1, z0, x1, y1, z1, x0, y1, z1, colour, 0, 1, 0);
  qb.quadFacing(x0, y0, z1, x1, y0, z1, x1, y0, z0, x0, y0, z0, colour, 0, -1, 0);
  qb.quadFacing(x0, y0, z1, x0, y1, z1, x1, y1, z1, x1, y0, z1, colour, 0, 0, 1);
  qb.quadFacing(x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z0, colour, 0, 0, -1);
  qb.quadFacing(x1, y0, z1, x1, y1, z1, x1, y1, z0, x1, y0, z0, colour, 1, 0, 0);
  qb.quadFacing(x0, y0, z0, x0, y1, z0, x0, y1, z1, x0, y0, z1, colour, -1, 0, 0);
}

function buildWheel(radius: number, width: number, rimColour: Color, segments = 14): Group {
  const g = new Group();
  const tyre = new QuadBuilder();
  const rim = new QuadBuilder();
  const black = new Color(0x15171a);
  const hw = width / 2;
  const rimR = radius * 0.62;
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const x0 = Math.cos(a0) * radius, y0 = Math.sin(a0) * radius;
    const x1 = Math.cos(a1) * radius, y1 = Math.sin(a1) * radius;
    // tread
    const mx = Math.cos((a0 + a1) / 2), my = Math.sin((a0 + a1) / 2);
    tyre.quadFacing(x0, y0, -hw, x1, y1, -hw, x1, y1, hw, x0, y0, hw,
      i % 2 ? black : new Color(0x1b1e22), mx, my, 0);
    // sidewalls out to the rim
    const rx0 = Math.cos(a0) * rimR, ry0 = Math.sin(a0) * rimR;
    const rx1 = Math.cos(a1) * rimR, ry1 = Math.sin(a1) * rimR;
    tyre.quadFacing(x0, y0, hw, x1, y1, hw, rx1, ry1, hw, rx0, ry0, hw, black, 0, 0, 1);
    tyre.quadFacing(rx0, ry0, -hw, rx1, ry1, -hw, x1, y1, -hw, x0, y0, -hw, black, 0, 0, -1);
    // rim face — one flat colour so the wheel's rotation reads clearly
    rim.triFacing(0, 0, hw * 0.98, rx0, ry0, hw * 0.98, rx1, ry1, hw * 0.98,
      i % 2 ? rimColour : new Color(0x8b9199), 0, 0, 1);
    rim.triFacing(0, 0, -hw * 0.98, rx1, ry1, -hw * 0.98, rx0, ry0, -hw * 0.98,
      i % 2 ? rimColour : new Color(0x8b9199), 0, 0, -1);
  }
  for (const qb of [tyre, rim]) {
    const geo = qb.build();
    if (geo) g.add(new Mesh(geo, new MeshLambertMaterial({ vertexColors: true, flatShading: true })));
  }
  return g;
}

export interface CarVisual {
  root: Group;
  /** Body group — carries the visible roll and pitch. */
  body: Group;
  wheels: Group[];
  dispose(): void;
}

export function buildCar(
  primaryHex: number, accentHex: number, cfg: VehicleConfig = F1_CONFIG, opts: { ghost?: boolean } = {}
): CarVisual {
  const root = new Group();
  const body = new Group();
  root.add(body);

  const primary = new Color(primaryHex);
  const accent = new Color(accentHex);
  const dark = new Color(0x1e2126);
  const carbon = new Color(0x26292e);
  const metal = new Color(0x9aa0a8);

  const shell = new QuadBuilder();   // livery-coloured
  const trim = new QuadBuilder();    // accent + carbon

  // --- monocoque, nose and engine cover ---------------------------------
  sweep(shell, [
    { x: 2.34, y: 0.30, halfWidth: 0.13, halfHeight: 0.09 },
    { x: 1.90, y: 0.32, halfWidth: 0.20, halfHeight: 0.13 },
    { x: 1.25, y: 0.36, halfWidth: 0.30, halfHeight: 0.19 },
    { x: 0.55, y: 0.42, halfWidth: 0.40, halfHeight: 0.26 },
    { x: 0.05, y: 0.46, halfWidth: 0.42, halfHeight: 0.30 },
    { x: -0.55, y: 0.50, halfWidth: 0.38, halfHeight: 0.30 },
    { x: -1.30, y: 0.44, halfWidth: 0.28, halfHeight: 0.23 },
    { x: -2.00, y: 0.38, halfWidth: 0.16, halfHeight: 0.14 },
  ], primary);

  // Cockpit opening, sunk into the top of the tub.
  boxAt(trim, 0.62, 0.66, 0, 0.42, 0.05, 0.30, dark);
  // Airbox above and behind the driver's head.
  sweep(trim, [
    { x: -0.10, y: 0.80, halfWidth: 0.20, halfHeight: 0.14 },
    { x: -0.60, y: 0.76, halfWidth: 0.15, halfHeight: 0.11 },
    { x: -1.25, y: 0.62, halfWidth: 0.09, halfHeight: 0.07 },
  ], accent);

  // --- sidepods, with the modern undercut ---------------------------------
  for (const s of [1, -1]) {
    // Upper pod body, then the tapered tail that funnels down to the diffuser.
    boxAt(shell, 0.05, 0.38, s * 0.66, 0.62, 0.19, 0.24, primary);
    boxAt(shell, -0.72, 0.36, s * 0.60, 0.30, 0.16, 0.20, primary);
    boxAt(shell, -1.24, 0.32, s * 0.46, 0.28, 0.12, 0.14, primary);
    // Undercut shelf below the pod.
    boxAt(trim, -0.10, 0.19, s * 0.74, 0.70, 0.02, 0.16, carbon);
    // Radiator inlet.
    boxAt(trim, 0.66, 0.38, s * 0.66, 0.03, 0.14, 0.18, dark);
  }

  // --- floor and diffuser --------------------------------------------------
  sweep(trim, [
    { x: 1.45, y: 0.09, halfWidth: 0.42, halfHeight: 0.025 },
    { x: 0.60, y: 0.09, halfWidth: 0.88, halfHeight: 0.025 },
    { x: -1.40, y: 0.09, halfWidth: 0.88, halfHeight: 0.025 },
    { x: -2.05, y: 0.16, halfWidth: 0.66, halfHeight: 0.05 },
    { x: -2.35, y: 0.22, halfWidth: 0.58, halfHeight: 0.07 },
  ], carbon);

  // --- front wing ----------------------------------------------------------
  sweep(trim, [
    { x: 2.80, y: 0.11, halfWidth: 1.00, halfHeight: 0.018 },
    { x: 2.62, y: 0.13, halfWidth: 1.00, halfHeight: 0.022 },
    { x: 2.40, y: 0.16, halfWidth: 1.00, halfHeight: 0.028 },
  ], accent);
  sweep(shell, [
    { x: 2.66, y: 0.20, halfWidth: 1.00, halfHeight: 0.03 },
    { x: 2.42, y: 0.24, halfWidth: 1.00, halfHeight: 0.035 },
  ], primary);
  for (const s of [1, -1]) {
    boxAt(shell, 2.58, 0.24, s * 0.99, 0.24, 0.20, 0.02, primary);   // endplate
    boxAt(trim, 2.30, 0.30, s * 0.40, 0.02, 0.14, 0.30, accent);      // cape
  }

  // --- rear wing -----------------------------------------------------------
  for (const s of [1, -1]) {
    boxAt(shell, -2.42, 0.72, s * 0.52, 0.22, 0.30, 0.025, primary); // endplate
  }
  boxAt(trim, -2.40, 0.96, 0, 0.20, 0.022, 0.52, accent);            // main plane
  boxAt(trim, -2.54, 0.84, 0, 0.10, 0.018, 0.50, accent);            // upper flap
  boxAt(trim, -2.30, 0.34, 0, 0.12, 0.020, 0.46, carbon);            // beam wing
  boxAt(trim, -2.28, 0.55, 0, 0.05, 0.22, 0.05, carbon);             // wing pylon

  // --- halo ----------------------------------------------------------------
  // A front pillar plus two side rails that arc back around the cockpit.
  const HALO_Y = 0.84;
  boxAt(trim, 1.16, 0.74, 0, 0.045, 0.12, 0.045, dark);
  const HOOP = 7;
  for (let i = 0; i < HOOP; i++) {
    const t0 = i / HOOP, t1 = (i + 1) / HOOP;
    // Rail runs from the pillar (front, centre) back and outboard.
    const rx0 = 1.16 - 1.45 * t0 * t0, rx1 = 1.16 - 1.45 * t1 * t1;
    const rz0 = 0.34 * Math.sin(Math.PI * 0.5 * t0), rz1 = 0.34 * Math.sin(Math.PI * 0.5 * t1);
    const ry0 = HALO_Y - 0.10 * t0 * t0, ry1 = HALO_Y - 0.10 * t1 * t1;
    for (const s of [1, -1]) {
      boxAt(trim, (rx0 + rx1) / 2, (ry0 + ry1) / 2, (s * (rz0 + rz1)) / 2,
        Math.max(0.035, Math.abs(rx1 - rx0) / 2), 0.032,
        Math.max(0.032, Math.abs(rz1 - rz0) / 2), dark);
    }
  }
  // Rear hoop bar closing the halo behind the driver's head.
  boxAt(trim, -0.30, HALO_Y - 0.10, 0, 0.05, 0.030, 0.35, dark);

  // --- suspension ----------------------------------------------------------
  for (const s of [1, -1]) {
    for (const [ax, inner, hy] of [[cfg.frontAxle, 0.30, 0.26], [-cfg.rearAxle, 0.28, 0.30]] as [number, number, number][]) {
      const outer = (ax > 0 ? cfg.trackFront : cfg.trackRear) / 2 - 0.16;
      const mid = (inner + outer) / 2;
      boxAt(trim, ax + 0.20, hy, s * mid, 0.30, 0.022, (outer - inner) / 2, metal);
      boxAt(trim, ax - 0.22, hy + 0.05, s * mid, 0.26, 0.022, (outer - inner) / 2, metal);
    }
  }

  for (const qb of [shell, trim]) {
    const geo = qb.build();
    if (!geo) continue;
    const mat = new MeshLambertMaterial({
      vertexColors: true, flatShading: true,
      transparent: !!opts.ghost, opacity: opts.ghost ? 0.42 : 1,
      depthWrite: !opts.ghost,
    });
    body.add(new Mesh(geo, mat));
  }

  // --- wheels ---------------------------------------------------------------
  const wheels: Group[] = [];
  const layout: [number, number, number][] = [
    [cfg.frontAxle, cfg.trackFront / 2, 0.155],
    [cfg.frontAxle, -cfg.trackFront / 2, 0.155],
    [-cfg.rearAxle, cfg.trackRear / 2, 0.205],
    [-cfg.rearAxle, -cfg.trackRear / 2, 0.205],
  ];
  for (const [ax, az, halfW] of layout) {
    const pivot = new Group();          // steering
    const spin = buildWheel(cfg.wheelRadius, halfW * 2, metal);
    pivot.add(spin);
    pivot.position.set(ax, cfg.wheelRadius, az);
    root.add(pivot);
    wheels.push(pivot);
    if (opts.ghost) {
      spin.traverse((o: Object3D) => {
        const m = o as Mesh;
        if (m.isMesh) {
          const mat = m.material as MeshLambertMaterial;
          mat.transparent = true; mat.opacity = 0.42; mat.depthWrite = false;
        }
      });
    }
  }

  const dispose = () => {
    root.traverse((o: Object3D) => {
      const m = o as Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        const mat = m.material;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat.dispose();
      }
    });
  };

  return { root, body, wheels, dispose };
}
