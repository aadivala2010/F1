export interface Waypoint {
  x: number;
  z: number;
  y: number;
  width: number;
  banking: number;
  wall: number;
  runoff?: number;
  name?: string;
}

export interface TrackData {
  id: string;
  name: string;
  fullName: string;
  country: string;
  /** Official circuit length in metres. */
  length: number;
  /** Rough reference lap time in seconds, used only for UI copy. */
  targetLap: number;
  theme: 'parkland' | 'forest' | 'city' | 'coastal';
  /** Sector split points as a fraction of the lap. */
  sectors: number[];
  kerbWidth: number;
  waypoints: Waypoint[];
}

export const enum Surface {
  Track = 0,
  Kerb = 1,
  AsphaltRunoff = 2,
  Gravel = 3,
  Grass = 4,
}

export interface SurfaceInfo {
  /** Distance along the centreline, metres. */
  s: number;
  /** Signed lateral offset from the centreline; +ve is track-left. */
  lateral: number;
  /** Index of the nearest centreline sample. */
  index: number;
  width: number;
  wall: number;
  surface: Surface;
  /** Ground height at the queried point. */
  height: number;
  /** Track heading (yaw) at that point. */
  heading: number;
  /** Gradient along the track direction, dy/ds. */
  gradient: number;
}
