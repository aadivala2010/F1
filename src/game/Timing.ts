import { TrackModel } from '../track/TrackModel';
import { GHOST_HZ, TRACE_STEP, traceTimeAt, type LapRecord } from './Records';

export interface SectorResult {
  index: number;
  time: number;
  /** 'purple' best ever, 'green' personal best this session, 'yellow' slower. */
  grade: 'purple' | 'green' | 'yellow';
  /** Set once the HUD has announced this split. */
  shown?: boolean;
}

export interface CompletedLap {
  time: number;
  sectors: number[];
  topSpeed: number;
  valid: boolean;
  trace: number[];
  ghost: number[];
  isBest: boolean;
}

/**
 * Lap and sector timing for a single circuit, plus the two recordings a lap
 * produces: the distance/time trace that drives the live delta, and the ghost
 * frames replayed as a translucent car.
 */
export class LapTimer {
  lapTime = 0;
  lastLap = NaN;
  bestLap = NaN;
  bestSectors: number[] = [];
  sessionBestSectors: number[] = [];
  currentSectors: number[] = [];
  sector = 0;
  delta = NaN;
  invalid = false;
  topSpeed = 0;
  lapCount = 0;
  lastSector: SectorResult | null = null;
  lastSectorAt = -1e9;
  /** Set for one frame when a lap is completed. */
  justCompleted: CompletedLap | null = null;

  private sectorDistances: number[];
  private prevS = 0;
  private started = false;
  private armed = false;
  private seeded = false;
  private trace: number[] = [];
  private nextTraceIndex = 0;
  private ghost: number[] = [];
  private ghostAccum = 0;
  private reference: LapRecord | null = null;
  private elapsed = 0;

  constructor(private track: TrackModel) {
    this.sectorDistances = track.data.sectors.map((f) => f * track.length);
  }

  setReference(rec: LapRecord | null): void {
    this.reference = rec;
    if (rec) {
      this.bestLap = rec.time;
      this.bestSectors = rec.sectors.slice();
    } else {
      this.bestLap = NaN;
      this.bestSectors = [];
    }
  }

  /** Restart from a standing start: everything to zero, instantly. */
  reset(startDistance: number): void {
    this.lapTime = 0;
    this.sector = 0;
    this.currentSectors = [];
    this.delta = NaN;
    this.invalid = false;
    this.topSpeed = 0;
    this.prevS = startDistance;
    this.started = true;
    this.armed = false;
    this.seeded = false;
    this.trace = [];
    this.nextTraceIndex = 0;
    this.ghost = [];
    this.ghostAccum = 0;
    this.elapsed = 0;
    this.justCompleted = null;
    this.lastSector = null;
  }

  update(
    dt: number,
    state: { s: number; speed: number; lateral: number; width: number; x: number; y: number; z: number; yaw: number; steer: number }
  ): void {
    this.justCompleted = null;
    if (!this.started) return;

    // The car is placed exactly on the line, where the projection can land on
    // either side of the seam. Seed the previous position from the first real
    // sample rather than assuming it, or the very first frame reads as a lap.
    if (!this.seeded) {
      this.prevS = state.s;
      this.seeded = true;
      return;
    }

    this.lapTime += dt * 1000;
    this.elapsed += dt;
    this.topSpeed = Math.max(this.topSpeed, state.speed * 3.6);

    // All four wheels beyond the kerb invalidates the lap. The runoff is
    // slower, but at somewhere like Monza straight-lining a chicane could
    // still pay, and a time-attack best has to mean something.
    const edge = state.width / 2 + this.track.data.kerbWidth;
    if (Math.abs(state.lateral) - 1.0 > edge + 0.2) this.invalid = true;

    // --- distance/time trace for the live delta ---------------------------
    const len = this.track.length;
    const traceLen = Math.ceil(len / TRACE_STEP) + 1;
    while (this.nextTraceIndex < traceLen && this.nextTraceIndex * TRACE_STEP <= state.s) {
      this.trace[this.nextTraceIndex] = this.lapTime;
      this.nextTraceIndex++;
    }

    // --- ghost frames -----------------------------------------------------
    this.ghostAccum += dt;
    const frameDt = 1 / GHOST_HZ;
    while (this.ghostAccum >= frameDt) {
      this.ghostAccum -= frameDt;
      const r2 = (v: number) => Math.round(v * 100) / 100;
      const r3 = (v: number) => Math.round(v * 1000) / 1000;
      this.ghost.push(r2(state.x), r2(state.y), r2(state.z), r3(state.yaw), r3(state.steer));
    }

    // --- live delta to the reference lap ----------------------------------
    if (this.reference) {
      const refTime = traceTimeAt(this.reference.trace, state.s);
      this.delta = isFinite(refTime) ? this.lapTime - refTime : NaN;
    } else {
      this.delta = NaN;
    }

    // --- sector splits -----------------------------------------------------
    for (let i = 0; i < this.sectorDistances.length; i++) {
      const d = this.sectorDistances[i];
      if (this.sector === i && this.prevS < d && state.s >= d && state.s - this.prevS < len * 0.5) {
        const split = this.lapTime;
        this.currentSectors[i] = split - (i > 0 ? (this.currentSectors[i - 1] ?? 0) : 0);
        this.gradeSector(i);
        this.sector = i + 1;
      }
    }

    // --- start/finish -------------------------------------------------------
    // A lap only counts once the car has actually driven through the far side
    // of the circuit, so nudging back and forth over the line does nothing.
    const half = len * 0.5;
    if (this.prevS < half && state.s >= half && state.s - this.prevS < len * 0.5) this.armed = true;
    const forwardCross = this.prevS > len * 0.75 && state.s < len * 0.25;
    if (forwardCross && this.armed) this.completeLap();
    this.prevS = state.s;
  }

  private gradeSector(i: number): void {
    const t = this.currentSectors[i];
    const sessionBest = this.sessionBestSectors[i];
    const overallBest = this.bestSectors[i];
    let grade: SectorResult['grade'] = 'yellow';
    if (!isFinite(overallBest) || overallBest === undefined || t < overallBest) grade = 'purple';
    else if (sessionBest === undefined || t < sessionBest) grade = 'green';
    if (sessionBest === undefined || t < sessionBest) this.sessionBestSectors[i] = t;
    this.lastSector = { index: i, time: t, grade };
    this.lastSectorAt = this.elapsed;
  }

  private completeLap(): void {
    // Final sector runs from the last split to the line.
    const n = this.sectorDistances.length;
    const prior = this.currentSectors.slice(0, n).reduce((a, b) => a + (b ?? 0), 0);
    this.currentSectors[n] = this.lapTime - prior;
    this.gradeSector(n);

    const time = this.lapTime;
    const sectors = this.currentSectors.slice(0, n + 1);
    const valid = !this.invalid;
    const isBest = valid && (!isFinite(this.bestLap) || time < this.bestLap);

    // Pad the trace out to the full lap so the delta covers every metre.
    const traceLen = Math.ceil(this.track.length / TRACE_STEP) + 1;
    while (this.trace.length < traceLen) this.trace.push(time);

    this.justCompleted = {
      time, sectors, topSpeed: this.topSpeed, valid,
      trace: this.trace.slice(), ghost: this.ghost.slice(), isBest,
    };
    this.lastLap = time;
    this.lapCount++;
    if (isBest) {
      this.bestLap = time;
      this.bestSectors = sectors.slice();
    }

    // Roll straight into the next lap without a pause.
    this.armed = false;
    this.lapTime = 0;
    this.sector = 0;
    this.currentSectors = [];
    this.invalid = false;
    this.topSpeed = 0;
    this.trace = [];
    this.nextTraceIndex = 0;
    this.ghost = [];
    this.ghostAccum = 0;
  }
}
