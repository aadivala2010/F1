import { PerspectiveCamera, Vector3 } from 'three';
import { TrackModel } from '../track/TrackModel';
import { Vehicle } from '../physics/Vehicle';
import { clamp, damp } from '../core/math';

export type CameraMode = 'chase' | 'cockpit' | 'tv';
export const CAMERA_MODES: CameraMode[] = ['chase', 'cockpit', 'tv'];
export const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Chase', cockpit: 'Cockpit', tv: 'Trackside',
};

interface TvPost {
  pos: Vector3;
  /** Centreline distance the post sits beside. */
  s: number;
}

export class CameraRig {
  readonly camera: PerspectiveCamera;
  mode: CameraMode = 'chase';

  private pos = new Vector3();
  private look = new Vector3();
  private posed = false;
  private posts: TvPost[] = [];
  private activePost = -1;
  private fov = 62;
  private headLateral = 0;

  constructor(private track: TrackModel, aspect: number) {
    this.camera = new PerspectiveCamera(this.fov, aspect, 0.35, 6000);
    this.buildTvPosts();
  }

  private buildTvPosts(): void {
    const spacing = 230;
    const count = Math.max(4, Math.round(this.track.length / spacing));
    for (let k = 0; k < count; k++) {
      const s = (k / count) * this.track.length;
      const i = this.track.indexAt(s);
      const side = k % 2 === 0 ? 1 : -1;
      const lat = side * (this.track.wall[i] + 16);
      this.posts.push({
        pos: new Vector3(
          this.track.x[i] + this.track.nx[i] * lat,
          this.track.y[i] + 9.5,
          this.track.z[i] + this.track.nz[i] * lat
        ),
        s,
      });
    }
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  cycle(): CameraMode {
    const i = CAMERA_MODES.indexOf(this.mode);
    this.mode = CAMERA_MODES[(i + 1) % CAMERA_MODES.length];
    this.posed = false;
    return this.mode;
  }

  set(mode: CameraMode): void {
    this.mode = mode;
    this.posed = false;
  }

  /** Snap immediately, used after a restart so there is no swing-in. */
  reset(): void { this.posed = false; this.activePost = -1; }

  update(car: Vehicle, dt: number): void {
    const speed = car.speed;
    const cy = Math.cos(car.yaw), sy = Math.sin(car.yaw);
    const fwd = new Vector3(cy, 0, sy);
    const left = new Vector3(-sy, 0, cy);
    const carPos = new Vector3(car.x, car.y, car.z);

    let targetPos: Vector3;
    let targetLook: Vector3;
    let targetFov = 62;
    let posRate = 7;
    let lookRate = 9;

    if (this.mode === 'cockpit') {
      // Roughly where a broadcast onboard sits: above the airbox, looking out
      // over the halo and the nose.
      targetPos = carPos.clone()
        .addScaledVector(fwd, 0.10)
        .add(new Vector3(0, 1.30, 0));
      // A little head movement under lateral load, without making it seasick.
      this.headLateral = damp(this.headLateral, clamp(-car.latAccel * 0.004, -0.12, 0.12), 8, dt);
      targetPos.addScaledVector(left, this.headLateral);
      targetLook = targetPos.clone().addScaledVector(fwd, 36).add(new Vector3(0, -1.5, 0));
      targetFov = 68 + clamp(speed * 0.09, 0, 12);
      posRate = 60; lookRate = 26;
    } else if (this.mode === 'tv') {
      const s = car.distance;
      let best = -1, bestD = Infinity;
      for (let k = 0; k < this.posts.length; k++) {
        const d = Math.abs(((this.posts[k].s - s + this.track.length * 1.5) % this.track.length) - this.track.length * 0.5);
        const dist = this.posts[k].pos.distanceTo(carPos);
        // Prefer a post the car is heading toward, and never one behind a lap.
        const score = dist + d * 0.05;
        if (score < bestD) { bestD = score; best = k; }
      }
      // Hysteresis: hold the current post until the car is clearly past it.
      if (this.activePost < 0 || this.posts[this.activePost].pos.distanceTo(carPos) > 190) {
        this.activePost = best;
      }
      const post = this.posts[this.activePost] ?? this.posts[0];
      targetPos = post.pos;
      targetLook = carPos.clone().add(new Vector3(0, 0.6, 0));
      targetFov = clamp(58 - post.pos.distanceTo(carPos) * 0.18, 22, 58);
      posRate = 90; lookRate = 12;
    } else {
      // Chase: pulls back as speed rises, and an exponential follower adds a
      // little real lag on top. The follower's steady-state lag is v / rate,
      // so the rate has to stay high or the car ends up a speck at 300 km/h.
      const t = clamp(speed / 85, 0, 1);
      const back = 6.0 + t * 2.0;
      const up = 2.3 + t * 0.7;
      targetPos = carPos.clone().addScaledVector(fwd, -back).add(new Vector3(0, up, 0));
      targetLook = carPos.clone().addScaledVector(fwd, 13).add(new Vector3(0, 0.9, 0));
      targetFov = 60 + t * 10;
      posRate = 12; lookRate = 8;
    }

    // A portrait viewport shows a tall slice of mostly sky, so aim lower and
    // put the road where the player is looking.
    if (this.camera.aspect < 1) targetLook.y -= 2.2 * (1 - this.camera.aspect);

    // The FOV values above are tuned as vertical angles on a widescreen
    // viewport. On a narrow or portrait one, hold the horizontal field of view
    // instead, or the car ends up filling the screen.
    const REF_ASPECT = 16 / 9;
    if (this.camera.aspect < REF_ASPECT) {
      const rad = (targetFov * Math.PI) / 180;
      const horizontal = 2 * Math.atan(Math.tan(rad / 2) * REF_ASPECT);
      const corrected = 2 * Math.atan(Math.tan(horizontal / 2) / Math.max(0.35, this.camera.aspect));
      targetFov = clamp((corrected * 180) / Math.PI, 30, 98);
    }

    if (!this.posed) {
      this.pos.copy(targetPos);
      this.look.copy(targetLook);
      this.fov = targetFov;
      this.posed = true;
    } else {
      const k = (rate: number) => 1 - Math.exp(-rate * dt);
      this.pos.lerp(targetPos, k(posRate));
      this.look.lerp(targetLook, k(lookRate));
      this.fov += (targetFov - this.fov) * k(4);
    }

    // Never let the camera sink through the ground.
    const ground = this.track.query(this.pos.x, this.pos.z).height;
    if (this.pos.y < ground + 0.7) this.pos.y = ground + 0.7;

    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
