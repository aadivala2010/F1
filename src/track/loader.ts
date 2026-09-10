import type { TrackData } from './types';
import indexData from '../../tracks/index.json';

export interface TrackSummary {
  id: string;
  name: string;
  fullName: string;
  country: string;
  length: number;
  targetLap: number;
  theme: string;
  corners: number;
  /** Flattened x,z pairs of a decimated centreline, for the menu preview. */
  outline: number[];
}

export const TRACK_INDEX = indexData as TrackSummary[];

/**
 * Circuits load on demand — the menu only needs the decimated outlines in
 * index.json, so the full waypoint lists stay out of the initial bundle.
 */
const LOADERS: Record<string, () => Promise<{ default: unknown }>> = {
  monza: () => import('../../tracks/monza.json'),
  spa: () => import('../../tracks/spa.json'),
  baku: () => import('../../tracks/baku.json'),
  miami: () => import('../../tracks/miami.json'),
};

const cache = new Map<string, TrackData>();

export async function loadTrackData(id: string): Promise<TrackData> {
  const cached = cache.get(id);
  if (cached) return cached;
  const loader = LOADERS[id];
  if (!loader) throw new Error(`Unknown circuit: ${id}`);
  const mod = await loader();
  const data = mod.default as TrackData;
  cache.set(id, data);
  return data;
}
