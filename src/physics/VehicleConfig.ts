/**
 * Every tunable number for the car lives here, in SI units.
 * 1 world unit = 1 metre, everywhere, no exceptions.
 */
export interface VehicleConfig {
  mass: number;              // kg, car + driver
  yawInertia: number;        // kg m^2
  wheelbase: number;         // m
  frontAxle: number;         // m ahead of the CG (positive)
  rearAxle: number;          // m behind the CG (positive)
  trackFront: number;        // m, full track width between front contact patches
  trackRear: number;
  cgHeight: number;          // m
  wheelRadius: number;       // m
  wheelInertia: number;      // kg m^2 per wheel

  /** Downforce = downforceK * v^2 (newtons). */
  downforceK: number;
  /** Drag = dragK * v^2 (newtons). */
  dragK: number;
  /** Fraction of downforce carried by the front axle. */
  aeroBalance: number;

  peakGrip: number;          // tyre mu at the nominal load
  loadSensitivity: number;   // mu falls off as load rises
  nominalLoad: number;       // N per tyre for the mu reference
  peakSlipRatio: number;
  peakSlipAngle: number;     // radians

  gearRatios: number[];
  finalDrive: number;
  driveEfficiency: number;
  idleRpm: number;
  limiterRpm: number;
  shiftUpRpm: number;
  shiftDownRpm: number;
  shiftTime: number;         // s of torque cut per shift

  maxBrakeTorque: number;    // Nm, both axles combined at full pedal
  rollingResistance: number; // N per newton of load

  maxSteerAngle: number;     // rad at a standstill
  minSteerAngle: number;     // rad at high speed
  steerSpeedRef: number;     // m/s at which the lock is half of maxSteerAngle

  /** Fraction of lateral load transfer taken by the front axle. */
  rollBalance: number;
}

export const F1_CONFIG: VehicleConfig = {
  mass: 798,
  yawInertia: 1050,
  wheelbase: 3.6,
  frontAxle: 1.98,
  rearAxle: 1.62,
  trackFront: 1.6,
  trackRear: 1.55,
  cgHeight: 0.3,
  wheelRadius: 0.36,
  wheelInertia: 1.3,

  downforceK: 3.45,
  dragK: 0.75,
  aeroBalance: 0.44,

  peakGrip: 1.96,
  loadSensitivity: 0.28,
  nominalLoad: 4200,
  peakSlipRatio: 0.12,
  peakSlipAngle: 9 * (Math.PI / 180),

  gearRatios: [5.4, 4.47, 3.69, 3.05, 2.53, 2.09, 1.73, 1.43],
  finalDrive: 3.5,
  driveEfficiency: 0.92,
  idleRpm: 4000,
  limiterRpm: 13200,
  shiftUpRpm: 12400,
  shiftDownRpm: 8200,
  shiftTime: 0.06,

  maxBrakeTorque: 17500,
  rollingResistance: 0.014,

  maxSteerAngle: 20 * (Math.PI / 180),
  minSteerAngle: 1.6 * (Math.PI / 180),
  steerSpeedRef: 28,

  rollBalance: 0.56,
};

/** Engine torque (Nm) at wide-open throttle. */
export function engineTorque(rpm: number, cfg: VehicleConfig): number {
  if (rpm > cfg.limiterRpm) return 0;
  // Piecewise curve: strong midrange, peak around 10.5k, tapering to the limiter.
  const pts: [number, number][] = [
    [0, 260], [3000, 330], [5000, 420], [7000, 480],
    [9000, 512], [10500, 524], [11500, 510], [12500, 470], [13200, 430],
  ];
  for (let i = 0; i < pts.length - 1; i++) {
    const [r0, t0] = pts[i], [r1, t1] = pts[i + 1];
    if (rpm <= r1) {
      const t = (rpm - r0) / (r1 - r0);
      return t0 + (t1 - t0) * Math.max(0, t);
    }
  }
  return pts[pts.length - 1][1];
}

/** Peak crank power in watts, used by the racing-line velocity profile. */
export function peakPower(cfg: VehicleConfig): number {
  let best = 0;
  for (let rpm = 1000; rpm <= cfg.limiterRpm; rpm += 100) {
    const p = engineTorque(rpm, cfg) * (rpm * Math.PI / 30);
    if (p > best) best = p;
  }
  return best * cfg.driveEfficiency;
}

/** Surface grip multipliers, indexed by Surface. */
export const SURFACE_GRIP = [1.0, 0.78, 0.86, 0.58, 0.48];
/** Extra drag (N per (m/s)^2 of speed) applied by loose surfaces. */
export const SURFACE_DRAG = [0, 0, 0.05, 1.9, 0.8];
