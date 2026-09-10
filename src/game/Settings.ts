import type { TcLevel } from '../physics/Vehicle';
import type { CameraMode } from './Cameras';
import { load, save } from './Storage';

export interface Settings {
  tc: TcLevel;
  abs: boolean;
  autoGearbox: boolean;
  /** Fraction of braking on the front axle. */
  brakeBias: number;
  showLine: boolean;
  lineOpacity: number;
  camera: CameraMode;
  livery: number;
  ghost: boolean;
  showHud: boolean;
  shadows: boolean;
  sound: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  tc: 'full',
  abs: true,
  autoGearbox: true,
  brakeBias: 0.62,
  showLine: true,
  lineOpacity: 0.45,
  camera: 'chase',
  livery: 0,
  ghost: true,
  showHud: true,
  shadows: true,
  sound: true,
};

export function loadSettings(): Settings {
  const stored = load<Partial<Settings> | null>('settings', null);
  if (stored) return { ...DEFAULT_SETTINGS, ...stored };
  // First run: a small screen is almost certainly a phone, where shadows are
  // the first thing worth spending the frame budget on something else.
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;
  return { ...DEFAULT_SETTINGS, shadows: !small };
}

export function saveSettings(s: Settings): void {
  save('settings', s);
}
