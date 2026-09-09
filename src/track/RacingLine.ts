import { TrackModel } from './TrackModel';
import { clamp } from '../core/math';
import { engineTorque, F1_CONFIG, peakPower, type VehicleConfig } from '../physics/VehicleConfig';

export const enum LineState {
  Throttle = 0,
  Lift = 1,
  Brake = 2,
  Apex = 3,
}

export interface RacingLineResult {
  /** Number of points. */
  n: number;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  /** Lateral offset from the centreline, metres (+ve = track-left). */
  offset: Float32Array;
  /** Distance along the racing line at each point. */
  dist: Float32Array;
  curvature: Float32Array;
  /** Target speed, m/s. */
  speed: Float32Array;
  state: Uint8Array;
  /** Sum of ds/v — the lap time this line implies. */
  estimatedLap: number;
  /** Spacing between points along the centreline, metres. */
  spacing: number;
  /** Centreline distance for each point, for delta lookups. */
  centreS: Float32Array;
}

/**
 * Builds the ideal line for a circuit in two stages.
 *
 * 1. Minimum curvature: each point may slide laterally inside the track
 *    boundaries; a Gauss-Seidel sweep drives the discrete second difference of
 *    the path toward zero, which is the classic minimum-curvature formulation.
 * 2. Velocity profile: a grip-limited cap per point, then a forward pass
 *    limited by power and a backward pass limited by braking. Taking the
 *    minimum of the three yields the achievable speed, and the colour at each
 *    point simply falls out of it.
 *
 * Because both stages are computed from the track data, adding a circuit
 * requires no hand-drawn line.
 */
export function buildRacingLine(
  track: TrackModel,
  cfg: VehicleConfig = F1_CONFIG,
  opts: { stride?: number; carHalfWidth?: number; margin?: number; sweeps?: number; grip?: number } = {}
): RacingLineResult {
  const stride = opts.stride ?? 2;
  const carHalfWidth = opts.carHalfWidth ?? 1.0;
  const margin = opts.margin ?? 0.25;
  const sweeps = opts.sweeps ?? 900;
  // The line is a target, not a limit case — back the grip off slightly so the
  // profile is something a driver can actually hold.
  const grip = opts.grip ?? cfg.peakGrip * 0.98;

  const n = Math.floor(track.n / stride);
  const spacing = track.spacing * stride;

  const cx = new Float64Array(n), cz = new Float64Array(n), cy = new Float64Array(n);
  const nx = new Float64Array(n), nz = new Float64Array(n);
  const lim = new Float64Array(n);
  const centreS = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const k = i * stride;
    cx[i] = track.x[k]; cz[i] = track.z[k]; cy[i] = track.y[k];
    nx[i] = track.nx[k]; nz[i] = track.nz[k];
    lim[i] = Math.max(0, track.width[k] / 2 - carHalfWidth - margin);
    centreS[i] = k * track.spacing;
  }

  // --- Stage 1: minimum curvature -----------------------------------------
  const alpha = new Float64Array(n);
  const px = new Float64Array(n), pz = new Float64Array(n);
  const qx = new Float64Array(n), qz = new Float64Array(n);

  const refreshPoints = () => {
    for (let i = 0; i < n; i++) {
      px[i] = cx[i] + nx[i] * alpha[i];
      pz[i] = cz[i] + nz[i] * alpha[i];
    }
  };
  const refreshSecondDiff = () => {
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n, b = (i + 1) % n;
      qx[i] = px[a] - 2 * px[i] + px[b];
      qz[i] = pz[a] - 2 * pz[i] + pz[b];
    }
  };

  refreshPoints();
  refreshSecondDiff();

  const relax = 1.35;
  for (let sweep = 0; sweep < sweeps; sweep++) {
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n, b = (i + 1) % n;
      // d(sum |q|^2)/d(alpha_i) = 2 * (q_{i-1} - 2 q_i + q_{i+1}) . n_i, and the
      // second derivative is a constant 6, so this is an exact Newton step.
      const gx = qx[a] - 2 * qx[i] + qx[b];
      const gz = qz[a] - 2 * qz[i] + qz[b];
      const g = gx * nx[i] + gz * nz[i];
      const next = clamp(alpha[i] - relax * (g / 6), -lim[i], lim[i]);
      const d = next - alpha[i];
      if (d === 0) continue;
      alpha[i] = next;
      const dx = nx[i] * d, dz = nz[i] * d;
      px[i] += dx; pz[i] += dz;
      // Keep the second differences current for the rest of this sweep.
      qx[i] -= 2 * dx; qz[i] -= 2 * dz;
      qx[a] += dx; qz[a] += dz;
      qx[b] += dx; qz[b] += dz;
    }
  }

  // --- Geometry of the resulting path --------------------------------------
  const x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n);
  const offset = new Float32Array(n);
  const dist = new Float32Array(n);
  const curvature = new Float32Array(n);
  const ds = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    x[i] = px[i]; z[i] = pz[i]; y[i] = cy[i]; offset[i] = alpha[i];
  }
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    ds[i] = Math.hypot(x[j] - x[i], z[j] - z[i]);
    dist[i] = acc;
    acc += ds[i];
  }
  const lineLength = acc;

  for (let i = 0; i < n; i++) {
    const a = (i - 1 + n) % n, b = (i + 1) % n;
    const abx = x[i] - x[a], abz = z[i] - z[a];
    const bcx = x[b] - x[i], bcz = z[b] - z[i];
    const cross = abx * bcz - abz * bcx;
    const la = Math.hypot(abx, abz), lb = Math.hypot(bcx, bcz);
    const lc = Math.hypot(x[b] - x[a], z[b] - z[a]);
    const denom = la * lb * lc;
    curvature[i] = denom > 1e-6 ? Math.abs((2 * cross) / denom) : 0;
  }
  // A little smoothing — discrete curvature is noisy and the velocity profile
  // is very sensitive to single-point spikes.
  const smooth = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0, wsum = 0;
    for (let k = -3; k <= 3; k++) {
      const w = 1 / (1 + Math.abs(k));
      sum += curvature[(i + k + n) % n] * w;
      wsum += w;
    }
    smooth[i] = sum / wsum;
  }
  curvature.set(smooth);

  // --- Stage 2: velocity profile -------------------------------------------
  const m = cfg.mass;
  const g = 9.81;
  const power = peakPower(cfg);
  const vTop = Math.cbrt(power / cfg.dragK);
  // The brakes, not the tyres, set the ceiling on deceleration at high speed.
  const maxBrakeForce = cfg.maxBrakeTorque / cfg.wheelRadius;
  const speed = new Float32Array(n);

  /** Total vertical load on the tyres at speed v. */
  const normalForce = (v: number) => m * g + cfg.downforceK * v * v;

  // Tyre mu is linear in load: mu(Fz) = muA - muB * Fz.
  const muA = grip * (1 + cfg.loadSensitivity);
  const muB = (grip * cfg.loadSensitivity) / cfg.nominalLoad;
  /** Grip from one axle carrying `perWheel` newtons a side, transferring `d`. */
  const axleGrip = (perWheel: number, d: number) => {
    const even = 2 * (muA * perWheel - muB * perWheel * perWheel);
    return Math.max(0, even - 2 * muB * d * d);
  };

  /**
   * Total grip available at speed `v` while pulling `ay` of lateral
   * acceleration. Cornering transfers load onto the outer tyres, and because a
   * loaded tyre makes proportionally less grip, that transfer costs the car
   * real capability. Ignoring it makes every fast corner look flat out and
   * produces a line the car cannot actually follow.
   */
  const gripAt = (v: number, ay: number) => {
    const df = cfg.downforceK * v * v;
    const frontPer = (m * g * cfg.rearAxle / cfg.wheelbase + df * cfg.aeroBalance) / 2;
    const rearPer = (m * g * cfg.frontAxle / cfg.wheelbase + df * (1 - cfg.aeroBalance)) / 2;
    const moment = m * Math.abs(ay) * cfg.cgHeight;
    const df1 = (moment * cfg.rollBalance) / cfg.trackFront;
    const dr = (moment * (1 - cfg.rollBalance)) / cfg.trackRear;
    return axleGrip(frontPer, df1) + axleGrip(rearPer, dr);
  };

  /** Straight-line grip, where there is no lateral transfer to pay for. */
  const gripForce = (v: number) => gripAt(v, 0);

  /**
   * Longitudinal force the engine can put down at a road speed, using the
   * best available gear. Assuming flat peak power at every speed badly
   * overstates acceleration out of slow corners.
   */
  const tractiveForce = (v: number) => {
    let best = 0;
    const wheelOmega = Math.max(v, 1) / cfg.wheelRadius;
    for (const gr of cfg.gearRatios) {
      const ratio = gr * cfg.finalDrive;
      const rpm = wheelOmega * ratio * (60 / (2 * Math.PI));
      if (rpm > cfg.limiterRpm) continue;
      const f = (engineTorque(Math.max(rpm, cfg.idleRpm), cfg) * ratio * cfg.driveEfficiency) / cfg.wheelRadius;
      if (f > best) best = f;
    }
    return best;
  };

  /**
   * The car is rear-wheel drive, so only the rear axle's share of the grip
   * pushes it forward — and that share grows as weight transfers rearward
   * under acceleration.
   */
  const rearTractionAccel = (v: number, latForce: number) => {
    const h = cfg.cgHeight, Lw = cfg.wheelbase;
    const staticRear = (m * g * cfg.frontAxle) / Lw;
    const aeroRear = cfg.downforceK * v * v * (1 - cfg.aeroBalance);
    // mu evaluated at the rear axle's own per-wheel load.
    const per = (staticRear + aeroRear) / 2;
    const mu = Math.max(0.4, muA - muB * per);
    const denom = 1 - (mu * h) / Lw;
    const aPure = denom > 0.05 ? (mu * (staticRear + aeroRear)) / (m * denom) : 20;
    if (latForce <= 0) return aPure;
    const rearLoad = staticRear + aeroRear + (m * aPure * h) / Lw;
    const share = rearLoad / Math.max(1, normalForce(v));
    const gripRear = mu * rearLoad;
    const used = share * latForce;
    const spare = Math.sqrt(Math.max(0, gripRear * gripRear - used * used));
    return Math.min(aPure, spare / m);
  };

  /**
   * Grip-limited cornering speed for a curvature. Both the available grip and
   * the lateral acceleration depend on speed, so this is solved by fixed point.
   */
  const corneringSpeed = (k: number) => {
    if (k < 1e-6) return vTop;
    let v = 30;
    for (let it = 0; it < 30; it++) {
      const ay = v * v * k;
      const next = Math.sqrt(gripAt(v, ay) / (m * k));
      v = v + (Math.min(next, vTop) - v) * 0.5;
    }
    return Math.min(v, vTop);
  };

  for (let i = 0; i < n; i++) speed[i] = corneringSpeed(curvature[i]);

  // Forward pass: how hard can we accelerate out of each point?
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < n; k++) {
      const i = k, j = (k + 1) % n;
      const v = speed[i];
      const latF = m * v * v * curvature[i];
      void gripForce;
      const tractionA = rearTractionAccel(v, latF);
      const engineA = tractiveForce(v) / m;
      const dragA = (cfg.dragK * v * v) / m;
      const a = Math.max(0, Math.min(tractionA, engineA) - dragA);
      const vNext = Math.sqrt(Math.max(0, v * v + 2 * a * ds[i]));
      if (vNext < speed[j]) speed[j] = vNext;
    }
  }

  // Backward pass: how late can we brake into each point?
  for (let pass = 0; pass < 2; pass++) {
    for (let k = n - 1; k >= 0; k--) {
      const i = k, j = (k + 1) % n;
      const v = speed[j];
      const latF = m * v * v * curvature[j];
      const gripF = gripAt(v, latF / m);
      const spare = Math.min(Math.sqrt(Math.max(0, gripF * gripF - latF * latF)), maxBrakeForce);
      const dragA = (cfg.dragK * v * v) / m;
      const a = spare / m + dragA;
      const vPrev = Math.sqrt(Math.max(0, v * v + 2 * a * ds[i]));
      if (vPrev < speed[i]) speed[i] = vPrev;
    }
  }

  // --- Colour states --------------------------------------------------------
  const state = new Uint8Array(n);
  const accel = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    accel[i] = (speed[j] * speed[j] - speed[i] * speed[i]) / (2 * Math.max(0.5, ds[i]));
  }
  for (let i = 0; i < n; i++) {
    if (accel[i] < -2.5) state[i] = LineState.Brake;
    else if (accel[i] < 0.4) state[i] = LineState.Lift;
    else state[i] = LineState.Throttle;
  }
  // Mark the minimum-speed point of each braking-to-throttle transition as the
  // apex, and give it enough length to be legible from the car.
  for (let i = 0; i < n; i++) {
    const a = (i - 1 + n) % n, b = (i + 1) % n;
    const isMin = speed[i] <= speed[a] && speed[i] <= speed[b] && speed[i] < vTop * 0.92;
    if (!isMin) continue;
    const span = Math.max(1, Math.round(9 / spacing));
    for (let k = -span; k <= span; k++) state[(i + k + n) % n] = LineState.Apex;
  }

  let lap = 0;
  for (let i = 0; i < n; i++) lap += ds[i] / Math.max(3, speed[i]);

  void lineLength;
  void power;
  return { n, x, y, z, offset, dist, curvature, speed, state, estimatedLap: lap, spacing, centreS };
}
