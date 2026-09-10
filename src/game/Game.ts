import {
  AmbientLight, Color, DirectionalLight, Fog, Group, HemisphereLight, Mesh,
  MeshLambertMaterial, Object3D, Scene, WebGLRenderer,
} from 'three';

import { TrackModel } from '../track/TrackModel';
import { loadTrackData } from '../track/loader';
import { buildRacingLine, type RacingLineResult } from '../track/RacingLine';
import { buildTrackMesh } from '../render/TrackMesh';
import { buildRacingLineMesh } from '../render/RacingLineMesh';
import { buildScenery } from '../scenery/Scenery';
import { paletteFor, LIVERIES } from '../render/palette';
import { buildCar, type CarVisual } from '../car/CarModel';
import { Vehicle, type Assists, type VehicleInput } from '../physics/Vehicle';
import { Input } from '../input/Input';
import { CameraRig } from './Cameras';
import { LapTimer } from './Timing';
import { HUD } from '../ui/HUD';
import { Menu } from '../ui/Menu';
import { ResultsCard } from '../ui/Results';
import { EngineAudio } from './Audio';
import { loadSettings, saveSettings, type Settings } from './Settings';
import { ghostFrameAt, loadRecord, saveRecord, type GhostFrame, type LapRecord } from './Records';
import { clamp } from '../core/math';

export class Game {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private ui: HTMLElement;
  private settings: Settings = loadSettings();
  private input = new Input();
  private audio = new EngineAudio();
  private menu: Menu;
  private results = new ResultsCard();
  private loadingEl: HTMLElement;

  private track: TrackModel | null = null;
  private line: RacingLineResult | null = null;
  private lineMesh: Mesh | null = null;
  private worldGroup = new Group();
  private car: Vehicle | null = null;
  private carVisual: CarVisual | null = null;
  private ghostVisual: CarVisual | null = null;
  private camera: CameraRig | null = null;
  private timer: LapTimer | null = null;
  private hud: HUD | null = null;
  private record: LapRecord | null = null;

  private sun = new DirectionalLight(0xffffff, 1.55);
  private hemi = new HemisphereLight(0xffffff, 0x40482f, 0.85);
  private ambient = new AmbientLight(0xffffff, 0.28);

  private running = false;
  private paused = false;
  private lastFrame = 0;
  private steerFilter = 0;
  private ghostFrame: GhostFrame = { x: 0, y: 0, z: 0, yaw: 0, steer: 0 };
  private lastInput = { throttle: 0, brake: 0 };

  constructor(canvas: HTMLCanvasElement, ui: HTMLElement) {
    this.ui = ui;
    this.renderer = new WebGLRenderer({
      canvas, antialias: window.devicePixelRatio < 2, powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = true;

    this.scene.add(this.worldGroup);
    this.scene.add(this.hemi, this.ambient, this.sun, this.sun.target);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const cam = this.sun.shadow.camera;
    cam.left = -46; cam.right = 46; cam.top = 46; cam.bottom = -46;
    cam.near = 1; cam.far = 240;
    this.sun.shadow.bias = -0.0012;
    this.sun.shadow.normalBias = 0.035;

    this.loadingEl = document.createElement('div');
    this.loadingEl.className = 'loading hidden';
    this.loadingEl.innerHTML = '<div class="spin"></div><div>Building circuit…</div>';

    this.menu = new Menu(this.settings, {
      onStart: (id) => void this.start(id),
      onResume: () => this.resume(),
      onRestart: () => this.restartLap(),
      onQuitToMenu: () => this.toMenu(),
      onSettingsChange: () => this.applySettings(),
      onClearRecord: () => {
        this.record = null;
        this.timer?.setReference(null);
        if (this.ghostVisual) this.ghostVisual.root.visible = false;
      },
    });

    this.ui.append(this.results.root, this.menu.root, this.loadingEl);
    window.addEventListener('resize', this.onResize);
    this.input.attach();
    // Audio can only start from a gesture.
    const unlock = () => { this.audio.start(); window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  boot(): void {
    this.onResize();
    this.menu.showMain();
    this.lastFrame = performance.now();
    requestAnimationFrame(this.frame);
  }

  private onResize = () => {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera?.setAspect(w / h);
  };

  // ------------------------------------------------------------- loading ---
  private async start(trackId: string): Promise<void> {
    this.menu.close();
    this.loadingEl.classList.remove('hidden');
    // Let the browser paint the loading state before the synchronous build.
    await new Promise((r) => setTimeout(r, 16));

    const data = await loadTrackData(trackId);
    this.teardownWorld();

    const track = new TrackModel(data);
    this.track = track;
    this.line = buildRacingLine(track);

    const pal = paletteFor(data.theme);
    this.scene.background = pal.sky.clone();
    this.scene.fog = new Fog(pal.fog.getHex(), 260, 1900);
    this.hemi.color = new Color(pal.sky.getHex());
    this.hemi.groundColor = new Color(pal.ground.getHex());

    const { group: trackGroup } = buildTrackMesh(track);
    const { group: sceneryGroup } = buildScenery(track);
    trackGroup.traverse((o: Object3D) => { const m = o as Mesh; if (m.isMesh) m.receiveShadow = true; });
    sceneryGroup.traverse((o: Object3D) => { const m = o as Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    this.worldGroup.add(trackGroup, sceneryGroup);

    this.lineMesh = buildRacingLineMesh(this.line);
    this.worldGroup.add(this.lineMesh);

    const livery = LIVERIES[this.settings.livery % LIVERIES.length];
    this.carVisual = buildCar(livery.primary, livery.accent);
    this.carVisual.root.userData.livery = this.settings.livery;
    this.carVisual.root.traverse((o: Object3D) => { const m = o as Mesh; if (m.isMesh) m.castShadow = true; });
    this.worldGroup.add(this.carVisual.root);

    this.ghostVisual = buildCar(0x8f9bb0, 0xc9d2e0, undefined, { ghost: true });
    this.ghostVisual.root.visible = false;
    this.worldGroup.add(this.ghostVisual.root);

    this.car = new Vehicle(track);
    this.camera = new CameraRig(track, window.innerWidth / window.innerHeight);
    this.camera.set(this.settings.camera);
    this.timer = new LapTimer(track);
    this.record = loadRecord(trackId);
    this.timer.setReference(this.record);

    if (this.hud) this.hud.root.remove();
    this.hud = new HUD(track);
    this.ui.append(this.hud.root);

    this.menu.setSelected(trackId);
    this.applySettings();
    this.restartLap();

    this.loadingEl.classList.add('hidden');
    this.running = true;
    this.paused = false;
  }

  private teardownWorld(): void {
    for (const child of [...this.worldGroup.children]) {
      this.worldGroup.remove(child);
      child.traverse((o: Object3D) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        const mat = m.material;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else (mat as MeshLambertMaterial).dispose();
      });
    }
    this.carVisual = null;
    this.ghostVisual = null;
    this.lineMesh = null;
  }

  // --------------------------------------------------------------- state ---
  /**
   * Instant restart: the car is placed stationary on the start line and the
   * timer resets. No confirmation, no fade, no reload — this gets pressed
   * hundreds of times a session, so it is nothing more than resetting state.
   */
  private restartLap(): void {
    if (!this.car || !this.timer || !this.camera) return;
    this.car.reset(0);
    this.timer.reset(0);
    this.camera.reset();
    this.steerFilter = 0;
    this.results.hide();
    this.syncCarVisual(0);
    this.camera.update(this.car, 1 / 60);
  }

  private resume(): void {
    this.paused = false;
    this.menu.close();
  }

  private pause(): void {
    if (!this.track || !this.timer) return;
    this.paused = true;
    this.menu.showPause(this.track.data.name, this.timer.bestLap);
  }

  private toMenu(): void {
    this.running = false;
    this.paused = false;
    this.results.hide();
    this.hud?.setVisible(false);
    this.menu.showMain();
  }

  private applySettings(): void {
    saveSettings(this.settings);
    if (this.lineMesh) {
      this.lineMesh.visible = this.settings.showLine;
      (this.lineMesh.material as MeshLambertMaterial).opacity = this.settings.lineOpacity;
    }
    this.renderer.shadowMap.enabled = this.settings.shadows;
    this.sun.castShadow = this.settings.shadows;
    this.hud?.setVisible(this.settings.showHud);
    this.audio.setEnabled(this.settings.sound);
    // Only re-seat the camera when the mode actually changed — otherwise
    // toggling the line or the HUD would snap the view mid-corner.
    if (this.camera && this.camera.mode !== this.settings.camera) this.camera.set(this.settings.camera);

    // Livery changes rebuild the car, which is cheap and keeps the mesh simple.
    if (this.carVisual && this.track) {
      const livery = LIVERIES[this.settings.livery % LIVERIES.length];
      const current = this.carVisual.root.userData.livery as number | undefined;
      if (current !== this.settings.livery) {
        this.worldGroup.remove(this.carVisual.root);
        this.carVisual.dispose();
        this.carVisual = buildCar(livery.primary, livery.accent);
        this.carVisual.root.userData.livery = this.settings.livery;
        this.carVisual.root.traverse((o: Object3D) => { const m = o as Mesh; if (m.isMesh) m.castShadow = true; });
        this.worldGroup.add(this.carVisual.root);
      }
    }
  }

  // ---------------------------------------------------------------- loop ---
  private frame = (now: number) => {
    requestAnimationFrame(this.frame);
    // One clamped step drives physics, timing and rendering alike. On a slow
    // machine the world runs in slow motion rather than the clock running away
    // from the car, so lap times stay meaningful.
    const dt = Math.min((now - this.lastFrame) / 1000, 0.05);
    this.lastFrame = now;

    for (const action of this.input.takeActions()) {
      switch (action) {
        case 'restart': if (this.running && !this.paused) this.restartLap(); break;
        case 'camera':
          if (this.camera) { this.settings.camera = this.camera.cycle(); saveSettings(this.settings); }
          break;
        case 'line':
          this.settings.showLine = !this.settings.showLine;
          this.applySettings();
          break;
        case 'hud':
          this.settings.showHud = !this.settings.showHud;
          this.applySettings();
          break;
        case 'pause':
          if (this.running) { if (this.paused) this.resume(); else this.pause(); }
          break;
      }
    }

    if (this.running && !this.paused) this.step(dt);
    this.results.update(dt);
    if (this.camera) this.renderer.render(this.scene, this.camera.camera);
  };

  private step(dt: number): void {
    const car = this.car, track = this.track, timer = this.timer, cam = this.camera;
    if (!car || !track || !timer || !cam) return;

    // --- input ------------------------------------------------------------
    const raw = this.input.read();
    // Keyboard steering is rate limited so it is not an on/off switch; an
    // analog stick passes straight through.
    if (raw.analogSteer) this.steerFilter = raw.steer;
    else this.steerFilter = Vehicle.filterKeyboardSteer(this.steerFilter, raw.steer, car.speed, dt);

    const vin: VehicleInput = {
      throttle: raw.throttle,
      brake: raw.brake,
      steer: clamp(this.steerFilter, -1, 1),
      handbrake: raw.handbrake,
      shiftUp: raw.shiftUp,
      shiftDown: raw.shiftDown,
    };
    this.lastInput.throttle = vin.throttle;
    this.lastInput.brake = vin.brake;

    const assists: Assists = {
      tc: this.settings.tc,
      abs: this.settings.abs,
      autoGearbox: this.settings.autoGearbox,
      brakeBias: this.settings.brakeBias,
    };

    // --- physics ------------------------------------------------------------
    car.update(dt, vin, assists);

    if (car.lastWallHit) {
      this.audio.impact(car.lastWallHit.severity);
      car.lastWallHit = null;
    }

    // --- timing --------------------------------------------------------------
    const info = track.query(car.x, car.z);
    timer.update(dt, {
      s: info.s, speed: car.speed, lateral: info.lateral, width: info.width,
      x: car.x, y: car.y, z: car.z, yaw: car.yaw, steer: car.wheels[0].steer,
    });

    if (timer.lastSector && timer.lastSectorAt >= 0) {
      const s = timer.lastSector;
      if (!s.shown) {
        this.hud?.showToast(`S${s.index + 1}  ${(s.time / 1000).toFixed(3)}`, s.grade);
        s.shown = true;
      }
    }

    const lap = timer.justCompleted;
    if (lap) {
      this.results.show(lap, timer.bestSectors);
      if (lap.isBest && track) {
        const rec: LapRecord = {
          time: lap.time, sectors: lap.sectors, topSpeed: lap.topSpeed,
          date: Date.now(), trace: lap.trace, ghost: lap.ghost,
        };
        saveRecord(track.data.id, rec);
        this.record = rec;
        timer.setReference(rec);
        this.hud?.showToast('NEW BEST LAP', 'purple', 3);
      }
    }

    // --- ghost ----------------------------------------------------------------
    let ghostPos: { x: number; z: number } | null = null;
    if (this.ghostVisual) {
      const show = this.settings.ghost && !!this.record && this.record.ghost.length > 10;
      if (show && ghostFrameAt(this.record!.ghost, timer.lapTime, this.ghostFrame)) {
        const g = this.ghostFrame;
        this.ghostVisual.root.visible = true;
        this.ghostVisual.root.position.set(g.x, g.y, g.z);
        this.ghostVisual.root.rotation.set(0, -g.yaw, 0, 'YXZ');
        this.ghostVisual.wheels[0].rotation.y = -g.steer;
        this.ghostVisual.wheels[1].rotation.y = -g.steer;
        ghostPos = { x: g.x, z: g.z };
      } else {
        this.ghostVisual.root.visible = false;
      }
    }

    // --- visuals ---------------------------------------------------------------
    this.syncCarVisual(dt);
    cam.update(car, dt);

    // Keep the shadow frustum on the car; a circuit-wide shadow map would be
    // far too coarse to show anything.
    this.sun.position.set(car.x + 60, car.y + 110, car.z + 42);
    this.sun.target.position.set(car.x, car.y, car.z);
    this.sun.target.updateMatrixWorld();

    // --- audio / hud ------------------------------------------------------------
    let slip = 0;
    for (const w of car.wheels) slip = Math.max(slip, w.slipMag);
    this.audio.update(car.rpm, vin.throttle, slip, car.speed);
    this.hud?.update(dt, car, timer, this.settings, this.lastInput, ghostPos);
  }

  private syncCarVisual(dt: number): void {
    const car = this.car, vis = this.carVisual, track = this.track;
    if (!car || !vis || !track) return;

    vis.root.position.set(car.x, car.y, car.z);
    // YXZ order: yaw first, then the local lateral axis (pitch), then forward (roll).
    const info = track.query(car.x, car.z);
    const slope = Math.atan(info.gradient * Math.cos(car.yaw - info.heading));
    vis.root.rotation.set(0, -car.yaw, slope, 'YXZ');
    vis.body.rotation.set(car.bodyRoll, 0, car.bodyPitch, 'YXZ');

    for (let i = 0; i < 4; i++) {
      const w = car.wheels[i];
      const pivot = vis.wheels[i];
      pivot.rotation.y = -w.steer;
      pivot.position.y = car.cfg.wheelRadius - w.travel * 0.45;
      const spin = pivot.children[0];
      if (spin) spin.rotation.z = -w.spin;
    }
    void dt;
  }

  dispose(): void {
    this.input.detach();
    this.audio.dispose();
    window.removeEventListener('resize', this.onResize);
    this.teardownWorld();
    this.renderer.dispose();
  }
}
