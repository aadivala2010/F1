import type { VehicleConfig } from './VehicleConfig';

/**
 * Simplified Pacejka Magic Formula.
 *
 * B/C/E shape the curve; the constants below are then normalised at module
 * load so that the peak lands at exactly s = 1 with a magnitude of 1. That
 * lets the caller express slip in "fractions of peak slip" and keeps the
 * physical peak grip entirely in D = mu * Fz.
 */
// Shaped so that, once normalised, grip peaks at the configured slip and then
// falls away: ~95% of peak at twice peak slip, ~86% at four times, ~65% fully
// sliding. Overdriving the tyre is therefore genuinely slower.
const B = 6, C = 1.55, E = 0.55;

function raw(s: number): number {
  const bs = B * s;
  return Math.sin(C * Math.atan(bs - E * (bs - Math.atan(bs))));
}

const { sPeak, fPeak } = (() => {
  let sBest = 1, fBest = 0;
  for (let s = 0.01; s < 4; s += 0.001) {
    const f = raw(s);
    if (f > fBest) { fBest = f; sBest = s; }
  }
  return { sPeak: sBest, fPeak: fBest };
})();

/** Normalised force curve: peaks at 1.0 when s === 1, falls away beyond it. */
export function slipCurve(s: number): number {
  return raw(s * sPeak) / fPeak;
}

/** Grip retained when the tyre is fully sliding, relative to peak. */
export const SLIDING_RATIO = slipCurve(6);

/** Local slope of the normalised curve, used to linearise the tyre. */
function slipSlope(s: number): number {
  const h = 0.02 + s * 0.05;
  return (slipCurve(s + h) - slipCurve(Math.max(0, s - h))) / (h + Math.min(h, s));
}

export interface TireForce {
  fx: number;
  fy: number;
  /** Combined slip magnitude in units of peak slip; > 1 means overdriven. */
  load: number;
  /**
   * Longitudinal slip stiffness dFx/dKappa at the current operating point.
   * The wheel-spin integrator needs it to stay stable: the tyre is far stiffer
   * than the wheel's rotational inertia, so an explicit step oscillates.
   */
  stiffness: number;
}

const scratch: TireForce = { fx: 0, fy: 0, load: 0, stiffness: 0 };

/**
 * Combined-slip tyre force in the wheel's own frame.
 * @param kappa slip ratio, (omega*r - v)/|v|
 * @param alpha slip angle in radians
 * @param fz    vertical load, N
 * @param gripMul surface grip multiplier
 */
export function tireForce(
  kappa: number, alpha: number, fz: number, gripMul: number, cfg: VehicleConfig, out: TireForce = scratch
): TireForce {
  if (fz <= 1) { out.fx = 0; out.fy = 0; out.load = 0; out.stiffness = 0; return out; }

  // Load sensitivity: a tyre carrying twice the load does not make twice the grip.
  const mu = Math.max(0.15, cfg.peakGrip * gripMul * (1 - cfg.loadSensitivity * (fz / cfg.nominalLoad - 1)));
  const D = mu * fz;

  const sx = kappa / cfg.peakSlipRatio;
  const sy = Math.tan(alpha) / Math.tan(cfg.peakSlipAngle);
  const s = Math.hypot(sx, sy);
  // Keep a floor under the linearised stiffness so the implicit wheel step
  // still damps when the tyre is deep into the sliding region.
  out.stiffness = (D * Math.max(slipSlope(s), 0.12)) / cfg.peakSlipRatio;
  if (s < 1e-5) { out.fx = 0; out.fy = 0; out.load = 0; return out; }

  const f = slipCurve(s) * D;
  out.fx = (sx / s) * f;
  out.fy = -(sy / s) * f;
  out.load = s;
  return out;
}
