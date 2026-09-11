import { clamp } from '../core/math';

export interface DriverInput {
  throttle: number;
  brake: number;
  /** -1..1, positive steers right. */
  steer: number;
  handbrake: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
  /** True while any analog device is supplying the steering. */
  analogSteer: boolean;
  analogPedals: boolean;
}

export type Action = 'restart' | 'camera' | 'line' | 'pause' | 'hud';

const KEY_ALIASES: Record<string, string> = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
};

const DEADZONE = 0.12;

/** Slight expo so small stick movements are fine and full lock is still full. */
function expo(v: number): number {
  const s = Math.sign(v);
  const a = Math.abs(v);
  if (a < DEADZONE) return 0;
  const t = (a - DEADZONE) / (1 - DEADZONE);
  return s * (t * t * 0.55 + t * 0.45);
}

export class Input {
  private keys = new Set<string>();
  private actionQueue: Action[] = [];
  private prevGamepadButtons: boolean[] = [];
  gamepadConnected = false;
  gamepadName = '';

  private onKeyDown = (e: KeyboardEvent) => {
    const code = e.code;
    if (e.repeat) { e.preventDefault(); return; }
    const mapped = KEY_ALIASES[code] ?? code;
    this.keys.add(mapped);
    switch (code) {
      case 'KeyR': this.actionQueue.push('restart'); break;
      case 'KeyC': this.actionQueue.push('camera'); break;
      case 'KeyL': this.actionQueue.push('line'); break;
      case 'KeyH': this.actionQueue.push('hud'); break;
      case 'Escape': this.actionQueue.push('pause'); break;
      default: break;
    }
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(code)) e.preventDefault();
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(KEY_ALIASES[e.code] ?? e.code);
  };

  private onBlur = () => this.keys.clear();

  private onGamepad = (e: GamepadEvent) => {
    this.gamepadConnected = true;
    this.gamepadName = e.gamepad.id;
  };

  private onGamepadOut = () => {
    this.gamepadConnected = navigator.getGamepads().some((g) => !!g);
  };

  attach(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('gamepadconnected', this.onGamepad as EventListener);
    window.addEventListener('gamepaddisconnected', this.onGamepadOut as EventListener);
  }

  detach(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('gamepadconnected', this.onGamepad as EventListener);
    window.removeEventListener('gamepaddisconnected', this.onGamepadOut as EventListener);
  }

  takeActions(): Action[] {
    const a = this.actionQueue;
    this.actionQueue = [];
    return a;
  }

  isDown(key: string): boolean { return this.keys.has(key); }

  /**
   * Reads keyboard and gamepad together. Analog steering and analog
   * throttle/brake triggers are first-class: when a pad is supplying them the
   * values pass straight through, without the keyboard's rate limiting.
   */
  read(): DriverInput {
    const out: DriverInput = {
      throttle: 0, brake: 0, steer: 0, handbrake: false,
      shiftUp: false, shiftDown: false, analogSteer: false, analogPedals: false,
    };

    // --- keyboard ---------------------------------------------------------
    if (this.keys.has('up')) out.throttle = 1;
    if (this.keys.has('down')) out.brake = 1;
    let keySteer = 0;
    if (this.keys.has('left')) keySteer -= 1;
    if (this.keys.has('right')) keySteer += 1;
    out.steer = keySteer;
    out.handbrake = this.keys.has('Space');
    out.shiftUp = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    out.shiftDown = this.keys.has('ControlLeft') || this.keys.has('ControlRight');

    // --- gamepad ----------------------------------------------------------
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads.find((p) => p && p.connected) ?? null;
    if (pad) {
      this.gamepadConnected = true;
      this.gamepadName = pad.id;

      // Steering: left stick X. Positive stick X is right, which matches the
      // sign convention, so it passes straight through.
      const stick = expo(pad.axes[0] ?? 0);
      if (stick !== 0) { out.steer = stick; out.analogSteer = true; }

      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (rt > 0.02 || lt > 0.02) {
        out.throttle = Math.max(out.throttle, clamp(rt, 0, 1));
        out.brake = Math.max(out.brake, clamp(lt, 0, 1));
        out.analogPedals = true;
      }
      // Some pads report triggers as axes instead of buttons.
      if (!out.analogPedals && pad.axes.length >= 6) {
        const at = ((pad.axes[5] ?? -1) + 1) / 2;
        const ab = ((pad.axes[4] ?? -1) + 1) / 2;
        if (at > 0.02 || ab > 0.02) {
          out.throttle = Math.max(out.throttle, clamp(at, 0, 1));
          out.brake = Math.max(out.brake, clamp(ab, 0, 1));
          out.analogPedals = true;
        }
      }

      out.handbrake = out.handbrake || !!pad.buttons[0]?.pressed;
      out.shiftUp = out.shiftUp || !!pad.buttons[5]?.pressed;
      out.shiftDown = out.shiftDown || !!pad.buttons[4]?.pressed;

      const edge = (i: number, action: Action) => {
        const now = !!pad.buttons[i]?.pressed;
        if (now && !this.prevGamepadButtons[i]) this.actionQueue.push(action);
        this.prevGamepadButtons[i] = now;
      };
      edge(2, 'restart');   // X / Square
      edge(3, 'line');      // Y / Triangle
      edge(8, 'camera');    // Back / Share
      edge(9, 'pause');     // Start / Options
    }

    return out;
  }
}
