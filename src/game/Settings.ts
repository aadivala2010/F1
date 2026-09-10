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
  return { ...DEFAULT_SETTINGS, ...load<Partial<Settings>>('settings', {}) };
}

export function saveSettings(s: Settings): void {
  save('settings', s);
}
