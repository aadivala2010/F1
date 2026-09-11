import { TrackModel } from '../track/TrackModel';
import { Surface, type SurfaceInfo } from '../track/types';
import { clamp, wrapPi, approach, damp } from '../core/math';
import { tireForce, type TireForce } from './Tire';
import {
  engineTorque, F1_CONFIG, SURFACE_DRAG, SURFACE_GRIP, type VehicleConfig,
} from './VehicleConfig';

export interface VehicleInput {
  /** 0..1 */
  throttle: number;
  /** 0..1 */
  brake: number;
  /** -1..1, positive steers right */
  steer: number;
  handbrake: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
}

export type TcLevel = 'off' | 'medium' | 'full';

export interface Assists {
  tc: TcLevel;
  abs: boolean;
  autoGearbox: boolean;
  /** Fraction of brake torque sent to the front axle. */
  brakeBias: number;
}

export interface WheelState {
  /** Position in the car's frame: x forward, y right. */
  ax: number;
  ay: number;
  steer: number;
  omega: number;
  /** Accumulated rotation for rendering. */
  spin: number;
  load: number;
  slipRatio: number;
  slipAngle: number;
  /** Wheel-to-ground slip velocity, m/s: positive means the tyre is spinning up. */
  slipSpeed: number;
  /** Suspension deflection in metres; positive is compressed. */
  travel: number;
  fx: number;
  fy: number;
  surface: Surface;
  slipMag: number;
}

export interface WallHit {
  /** Speed lost to the impact, m/s. */
  severity: number;
  x: number;
  y: number;
  z: number;
}

const TC_TARGET: Record<TcLevel, number> = { off: Infinity, medium: 0.20, full: 0.11 };
const ABS_TARGET = -0.14;
const SUBSTEP = 1 / 240;
const MAX_FRAME = 0.05;

/**
 * Speed-sensitive steering lock. The same stick or key travel means far less
 * angle at 300 km/h than in a hairpin, which is what keeps keyboard input from
 * being twitchy at speed.
 *
 * The angle a corner actually needs falls off as the square of speed: the
 * steer angle is roughly wheelbase / radius, and the grip-limited radius is
 * v^2 / a_max. Handing the driver more lock than that does not make the car
 * turn any harder -- it only drags the front tyres past their peak slip angle,
 * where the tyre makes *less* grip the harder you pull. That is what made full
 * lock feel like driving on ice and wash the car straight off the road. So the
 * lock decays as 1 / (1 + (v/ref)^2), which tracks the real requirement across
 * the speed range, with a floor so there is always something left to steer.
 */
export function steerLockAt(speed: number, cfg: VehicleConfig = F1_CONFIG): number {
  const t = Math.max(0, speed) / cfg.steerSpeedRef;
  return Math.max(cfg.minSteerAngle, cfg.maxSteerAngle / (1 + t * t));
}

export class Vehicle {
  readonly cfg: VehicleConfig;
  private track: TrackModel;

  // --- rigid body state ---------------------------------------------------
  x = 0; y = 0; z = 0;
  yaw = 0;
  yawRate = 0;
  /** Body-frame velocity: vx forward, vy right. */
  vx = 0; vy = 0;

  gear = 1;
  rpm = 0;
  private shiftTimer = 0;
  private shiftCooldown = 0;
  private smoothRpm = 0;

  wheels: WheelState[] = [];

  // --- derived / telemetry ------------------------------------------------
  longAccel = 0;
  latAccel = 0;
  bodyRoll = 0;
  bodyPitch = 0;
  downforce = 0;
  surface: Surface = Surface.Track;
  offTrack = false;
  distance = 0;
  lastWallHit: WallHit | null = null;
  tcActive = 0;
  absActive = 0;
  /** Yaw damping coefficient, 1/s. */
  yawDamping = 0.8;

  private info: SurfaceInfo = {} as SurfaceInfo;
  private tf: TireForce = { fx: 0, fy: 0, load: 0, stiffness: 0 };
  private tcFactor = 1;
  private absFactor = [1, 1];
  private accum = 0;
  private prevUp = false;
  private prevDown = false;

  constructor(track: TrackModel, cfg: VehicleConfig = F1_CONFIG) {
    this.track = track;
    this.cfg = cfg;
    const { frontAxle, rearAxle, trackFront, trackRear } = cfg;
    const mk = (ax: number, ay: number): WheelState => ({
      ax, ay, steer: 0, omega: 0, spin: 0, load: 0, slipRatio: 0, slipAngle: 0,
      slipSpeed: 0, travel: 0, fx: 0, fy: 0, surface: Surface.Track, slipMag: 0,
    });
    this.wheels = [
      mk(frontAxle, trackFront / 2),
      mk(frontAxle, -trackFront / 2),
      mk(-rearAxle, trackRear / 2),
      mk(-rearAxle, -trackRear / 2),
    ];
  }

  get speed(): number { return Math.hypot(this.vx, this.vy); }
  get speedKph(): number { return this.speed * 3.6; }

  /** Place the car stationary on the centreline at distance `s`. */
  reset(s = 0): void {
    const p = { x: 0, y: 0, z: 0 };
    this.track.pointAt(s, 0, p);
    this.x = p.x; this.y = p.y; this.z = p.z;
    this.yaw = this.track.headingAt(s);
    this.yawRate = 0;
    this.vx = 0; this.vy = 0;
    this.gear = 1;
    this.rpm = this.cfg.idleRpm;
    this.shiftTimer = 0;
    this.shiftCooldown = 0;
    this.smoothRpm = this.cfg.idleRpm;
    this.tcFactor = 1;
    this.absFactor = [1, 1];
    this.accum = 0;
    this.longAccel = 0; this.latAccel = 0;
    this.bodyRoll = 0; this.bodyPitch = 0;
    this.distance = s;
    this.lastWallHit = null;
    for (const w of this.wheels) {
      w.omega = 0; w.spin = 0; w.load = 0; w.slipRatio = 0; w.slipAngle = 0;
      w.slipSpeed = 0; w.travel = 0; w.fx = 0; w.fy = 0; w.slipMag = 0;
    }
  }

  update(dtRaw: number, input: VehicleInput, assists: Assists): void {
    const dt = Math.min(dtRaw, MAX_FRAME);
    this.accum += dt;
    let guard = 0;
    while (this.accum >= SUBSTEP && guard++ < 24) {
      this.accum -= SUBSTEP;
      this.step(SUBSTEP, input, assists);
    }
    // Visual body attitude follows the real load transfer, smoothed like a
    // stiff suspension rather than driven directly by the inputs.
    this.bodyRoll = damp(this.bodyRoll, -this.latAccel * 0.0009, 9, dt);
    this.bodyPitch = damp(this.bodyPitch, -this.longAccel * 0.0011, 9, dt);
    for (const w of this.wheels) w.spin += w.omega * dt;
  }

  private step(dt: number, input: VehicleInput, assists: Assists): void {
    const cfg = this.cfg;
    const g = 9.81;
    const m = cfg.mass;
    const v = this.speed;

    // --- where are we ------------------------------------------------------
    const info = this.track.query(this.x, this.z, this.info);
    this.surface = info.surface;
    this.offTrack = info.surface !== Surface.Track && info.surface !== Surface.Kerb;
    const gripMul = SURFACE_GRIP[info.surface];

    // --- steering ----------------------------------------------------------
    // Speed-sensitive lock: the same stick or key travel means far less angle
    // at 300 km/h than in a hairpin.
    const maxSteer = steerLockAt(v, cfg);
    const steerAngle = input.steer * maxSteer;
    // Simple Ackermann: the inside wheel turns a touch more.
    const ack = 0.12 * Math.abs(steerAngle);
    this.wheels[0].steer = steerAngle + (steerAngle > 0 ? ack : -ack) * 0.5;
    this.wheels[1].steer = steerAngle - (steerAngle > 0 ? ack : -ack) * 0.5;

    // --- aero --------------------------------------------------------------
    const df = cfg.downforceK * v * v;
    this.downforce = df;
    const dragForce = cfg.dragK * v * v + SURFACE_DRAG[info.surface] * v * v;

    // --- vertical loads ----------------------------------------------------
    const L = cfg.wheelbase;
    const staticFront = (m * g * cfg.rearAxle) / L;
    const staticRear = (m * g * cfg.frontAxle) / L;
    const aeroFront = df * cfg.aeroBalance;
    const aeroRear = df * (1 - cfg.aeroBalance);
    // Longitudinal transfer uses the previous step's acceleration, which is the
    // usual explicit treatment and is stable at 240 Hz.
    const longT = (m * this.longAccel * cfg.cgHeight) / L;
    const latMoment = m * this.latAccel * cfg.cgHeight;
    const latFront = (latMoment * cfg.rollBalance) / cfg.trackFront;
    const latRear = (latMoment * (1 - cfg.rollBalance)) / cfg.trackRear;

    const frontAxleLoad = staticFront + aeroFront - longT;
    const rearAxleLoad = staticRear + aeroRear + longT;
    // Positive latAccel is to the right, so load moves to the left-hand wheels.
    const loads = [
      Math.max(0, frontAxleLoad / 2 - latFront),
      Math.max(0, frontAxleLoad / 2 + latFront),
      Math.max(0, rearAxleLoad / 2 - latRear),
      Math.max(0, rearAxleLoad / 2 + latRear),
    ];

    // --- engine ------------------------------------------------------------
    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    this.handleGears(input, assists, dt);

    const ratio = cfg.gearRatios[this.gear - 1] * cfg.finalDrive;
    const rearOmega = (this.wheels[2].omega + this.wheels[3].omega) / 2;
    const rawRpm = Math.abs(rearOmega) * ratio * (60 / (2 * Math.PI));
    this.rpm = clamp(rawRpm, cfg.idleRpm, cfg.limiterRpm + 150);

    let throttle = input.throttle;
    if (this.shiftTimer > 0) throttle = 0;
    let crankTorque = engineTorque(this.rpm, cfg) * throttle;
    if (rawRpm > cfg.limiterRpm) crankTorque = 0;

    // --- traction control ---------------------------------------------------
    const tcTarget = TC_TARGET[assists.tc];
    if (isFinite(tcTarget)) {
      // Regulate slip *speed*, not slip ratio: at a standing start any ratio
      // target would clamp the engine to nothing, and the car could never
      // leave the line. The floor keeps a launch possible while still holding
      // corner exit to the same proportional slip once rolling.
      const worst = Math.max(this.wheels[2].slipSpeed, this.wheels[3].slipSpeed);
      const allowed = tcTarget * Math.max(Math.abs(this.vx), 6);
      const err = worst - allowed;
      if (err > 0) {
        // Fast attack: cut hard the instant the rears start to spin up.
        this.tcFactor = Math.max(0, this.tcFactor - (err * 8 + 1.5) * dt);
      } else {
        this.tcFactor = Math.min(1, this.tcFactor + 2.2 * dt);
      }
    } else {
      this.tcFactor = 1;
    }
    this.tcActive = 1 - this.tcFactor;
    crankTorque *= this.tcFactor;

    const wheelTorque = crankTorque * ratio * cfg.driveEfficiency;
    // Limited-slip differential: shift torque toward the slower rear wheel.
    const dOmega = this.wheels[2].omega - this.wheels[3].omega;
    const lsd = clamp(dOmega * 0.02, -0.35, 0.35);
    const driveTorque = [0, 0, (wheelTorque / 2) * (1 - lsd), (wheelTorque / 2) * (1 + lsd)];

    // --- brakes -------------------------------------------------------------
    const biasF = clamp(assists.brakeBias, 0.4, 0.8);
    const pedal = clamp(input.brake, 0, 1);
    const brakeShare = [biasF / 2, biasF / 2, (1 - biasF) / 2, (1 - biasF) / 2];
    if (assists.abs) {
      for (let axle = 0; axle < 2; axle++) {
        const a = this.wheels[axle * 2].slipRatio;
        const b = this.wheels[axle * 2 + 1].slipRatio;
        const worst = Math.min(a, b);
        if (worst < ABS_TARGET) this.absFactor[axle] = Math.max(0.15, this.absFactor[axle] - (Math.abs(worst - ABS_TARGET) * 26 + 2) * dt);
        else this.absFactor[axle] = Math.min(1, this.absFactor[axle] + 3.5 * dt);
      }
    } else {
      this.absFactor[0] = 1; this.absFactor[1] = 1;
    }
    this.absActive = 1 - Math.min(this.absFactor[0], this.absFactor[1]);

    // --- per-wheel forces ----------------------------------------------------
    let fxTotal = 0, fyTotal = 0, mz = 0;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      w.load = loads[i];
      w.surface = info.surface;

      // Contact-patch velocity in the car frame.
      const cvx = this.vx - this.yawRate * w.ay;
      const cvy = this.vy + this.yawRate * w.ax;
      // Rotate into the wheel's frame.
      const cs = Math.cos(w.steer), sn = Math.sin(w.steer);
      const wvx = cvx * cs + cvy * sn;
      const wvy = -cvx * sn + cvy * cs;

      // Slip ratio uses a floored reference speed (the usual SAE treatment):
      // below a walking pace the ratio is meaningless, and without a floor it
      // blows up and makes a standing start impossible.
      const denom = Math.max(Math.abs(wvx), 2.0);
      const alpha = Math.atan2(wvy, Math.max(Math.abs(wvx), 1.5));
      const slipSpeed = w.omega * cfg.wheelRadius - wvx;
      const kappa = slipSpeed / denom;
      w.slipAngle = alpha;
      w.slipRatio = kappa;
      w.slipSpeed = slipSpeed;

      const f = tireForce(kappa, alpha, loads[i], gripMul, cfg, this.tf);
      w.slipMag = f.load;

      // Wheel spin dynamics. The tyre is stiff compared with the wheel's
      // rotational inertia, so the reaction term is linearised and solved
      // implicitly — an explicit step at this rate oscillates violently and
      // leaves the undriven wheels dragging.
      const rrFade = Math.min(1, Math.abs(w.omega) / 0.5);
      const rr = cfg.rollingResistance * loads[i] * cfg.wheelRadius * rrFade * Math.sign(w.omega);
      const effInertia = cfg.wheelInertia +
        (dt * cfg.wheelRadius * cfg.wheelRadius * f.stiffness) / denom;
      let omega = w.omega + (dt * (driveTorque[i] - f.fx * cfg.wheelRadius - rr)) / effInertia;

      const axle = i < 2 ? 0 : 1;
      let brakeTorque = pedal * cfg.maxBrakeTorque * brakeShare[i] * this.absFactor[axle];
      if (input.handbrake && i >= 2) brakeTorque = Math.max(brakeTorque, cfg.maxBrakeTorque * 0.26);
      const dwBrake = (brakeTorque / cfg.wheelInertia) * dt;
      if (Math.abs(omega) <= dwBrake) omega = 0;
      else omega -= Math.sign(omega) * dwBrake;
      w.omega = omega;

      // Back to the car frame.
      const fxc = f.fx * cs - f.fy * sn;
      const fyc = f.fx * sn + f.fy * cs;
      w.fx = fxc; w.fy = fyc;
      fxTotal += fxc;
      fyTotal += fyc;
      mz += w.ax * fyc - w.ay * fxc;

      // Suspension travel, for the visible wheel/body movement.
      const staticLoad = i < 2 ? staticFront / 2 : staticRear / 2;
      w.travel = clamp((loads[i] - staticLoad) / 260000, -0.045, 0.045);
    }

    // --- gravity along the slope, drag, integration ---------------------------
    const headingRel = wrapPi(this.yaw - info.heading);
    const slopeLong = info.gradient * Math.cos(headingRel);
    const gravLong = -g * Math.sin(Math.atan(slopeLong));

    if (v > 0.01) {
      fxTotal -= (dragForce * this.vx) / v;
      fyTotal -= (dragForce * this.vy) / v;
    }

    const ax = fxTotal / m + gravLong;
    const ay = fyTotal / m;
    this.longAccel = ax;
    this.latAccel = ay;

    // Body-frame integration includes the rotating-frame (centripetal) terms.
    this.vx += (ax + this.vy * this.yawRate) * dt;
    this.vy += (ay - this.vx * this.yawRate) * dt;

    let yawAccel = mz / cfg.yawInertia;
    // Aerodynamic yaw damping. Real cars get this from the bodywork and wings;
    // without it a car that steps out has nothing pulling it straight again.
    yawAccel -= this.yawRate * this.yawDamping;
    this.yawRate = clamp(this.yawRate + yawAccel * dt, -4.5, 4.5);
    this.yaw = wrapPi(this.yaw + this.yawRate * dt);

    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const worldVx = this.vx * cy - this.vy * sy;
    const worldVz = this.vx * sy + this.vy * cy;
    this.x += worldVx * dt;
    this.z += worldVz * dt;

    this.resolveWalls(info, dt);

    const after = this.track.query(this.x, this.z, this.info);
    this.y = after.height;
    this.distance = after.s;
  }

  private handleGears(input: VehicleInput, assists: Assists, dt: number): void {
    const cfg = this.cfg;
    const top = cfg.gearRatios.length;
    if (this.shiftCooldown > 0) this.shiftCooldown -= dt;
    // Wheelspin makes the instantaneous engine speed jump around; shift
    // decisions run off a smoothed value so the box cannot hunt.
    this.smoothRpm = damp(this.smoothRpm, this.rpm, 12, dt);
    const upEdge = input.shiftUp && !this.prevUp;
    const downEdge = input.shiftDown && !this.prevDown;
    this.prevUp = input.shiftUp;
    this.prevDown = input.shiftDown;

    if (!assists.autoGearbox) {
      if (upEdge && this.gear < top) { this.gear++; this.shiftTimer = cfg.shiftTime; }
      if (downEdge && this.gear > 1) { this.gear--; this.shiftTimer = cfg.shiftTime; }
      return;
    }
    if (this.shiftTimer > 0 || this.shiftCooldown > 0) return;
    const rpm = this.smoothRpm;
    if (rpm > cfg.shiftUpRpm && this.gear < top) {
      this.gear++; this.shiftTimer = cfg.shiftTime; this.shiftCooldown = 0.35;
    } else if (rpm < cfg.shiftDownRpm && this.gear > 1) {
      // Only drop a gear if the lower one will not immediately bounce off the limiter.
      const lower = cfg.gearRatios[this.gear - 2] / cfg.gearRatios[this.gear - 1];
      if (rpm * lower < cfg.shiftUpRpm * 0.95) {
        this.gear--; this.shiftTimer = cfg.shiftTime; this.shiftCooldown = 0.35;
      }
    }
  }

  /**
   * Barriers never break the car. A hit costs speed and heading and nothing
   * else: the car is pushed back inside, the wall-normal velocity is killed
   * (with a little bounce for a real impact), and the along-wall component is
   * scrubbed in proportion to how square the hit was.
   *
   * Crucially, resting against a barrier must never take away the car's
   * ability to rotate: the tyres can only pull it away from the wall once the
   * nose is pointing somewhere useful, so yaw is only disturbed by genuine
   * impacts, never by mere contact.
   */
  private resolveWalls(info: SurfaceInfo, dt: number): void {
    const halfWidth = 1.0;
    const limit = info.wall - halfWidth;
    const lat = info.lateral;
    if (Math.abs(lat) <= limit) return;

    const s = Math.sign(lat);
    const pen = Math.abs(lat) - limit;
    const idx = info.index;
    // Inward normal in world space.
    const inX = -s * this.track.nx[idx];
    const inZ = -s * this.track.nz[idx];

    // Push clear, with a hair of extra clearance so the next step starts free.
    this.x += inX * (pen + 0.02);
    this.z += inZ * (pen + 0.02);

    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    let wvx = this.vx * cy - this.vy * sy;
    let wvz = this.vx * sy + this.vy * cy;

    // Which way along the barrier the car is pointing.
    let tX = -inZ, tZ = inX;
    if (tX * cy + tZ * sy < 0) { tX = -tX; tZ = -tZ; }
    const wallHeading = Math.atan2(tZ, tX);

    const vn = wvx * inX + wvz * inZ; // negative when driving into the wall
    if (vn < 0) {
      const impact = -vn;
      // No bounce at a crawl, or the car jitters while leaning on the barrier.
      const restitution = impact > 2 ? 0.28 : 0;
      wvx -= (1 + restitution) * vn * inX;
      wvz -= (1 + restitution) * vn * inZ;

      // Tangential scrub: glancing contact barely slows the car, a square hit
      // takes most of the speed out of it.
      const vt = wvx * tX + wvz * tZ;
      const keep = Math.exp(-0.055 * impact);
      const newVt = vt * keep;
      wvx += (newVt - vt) * tX;
      wvz += (newVt - vt) * tZ;

      if (impact > 1.5) {
        this.lastWallHit = { severity: impact, x: this.x, y: this.y, z: this.z };
        // Swing the car back toward the barrier's direction rather than
        // spinning it. Only a real impact does this; leaning on the wall at
        // walking pace leaves the driver free to steer away.
        const err = wrapPi(wallHeading - this.yaw);
        const authority = Math.min(1, (impact - 1.5) / 8);
        const aligned = this.yawRate * (1 - 0.55 * authority) + err * Math.min(2.5, impact * 0.22) * authority;
        this.yawRate = clamp(aligned, -2.6, 2.6);
      }
    }

    // Below walking pace, the barrier itself squares the car up. Without this
    // a nose-in car can sit against the wall with its wheels turned and no
    // input that frees it — and there is no reverse gear to back out with.
    // At speed it does nothing; impacts are handled above.
    if (this.speed < 9) {
      const err = wrapPi(wallHeading - this.yaw);
      this.yaw = wrapPi(this.yaw + err * Math.min(1, 6.5 * dt));
    }

    this.vx = wvx * cy + wvz * sy;
    this.vy = -wvx * sy + wvz * cy;
  }

  /** Rate-limited steering for digital (keyboard) input. */
  static filterKeyboardSteer(current: number, target: number, speed: number, dt: number): number {
    const fast = clamp(1 - speed / 120, 0.35, 1);
    const rate = (target === 0 ? 5.5 : 3.4) * fast;
    return approach(current, target, rate, dt);
  }
}
