import { Color } from 'three';

export interface ThemePalette {
  sky: Color;
  fog: Color;
  ground: Color;
  groundAlt: Color;
  asphaltRunoff: Color;
  gravel: Color;
  grass: Color;
  wall: Color;
  wallTop: Color;
  scenery: Color[];
  /** Landmark accent, used for the blocky per-circuit silhouette. */
  landmark: Color;
  water?: Color;
}

const c = (hex: number) => new Color(hex);

export const TRACK_ASPHALT = c(0x35383d);
export const TRACK_ASPHALT_ALT = c(0x3a3d43);
export const KERB_RED = c(0xc8352f);
export const KERB_WHITE = c(0xe6e6e6);
export const LINE_WHITE = c(0xf0f0f0);

export const PALETTES: Record<string, ThemePalette> = {
  parkland: {
    sky: c(0x8fc3e8), fog: c(0xb9d6ea),
    ground: c(0x4d7a3c), groundAlt: c(0x56844a),
    asphaltRunoff: c(0x6a6e74), gravel: c(0xb3a179), grass: c(0x4d7a3c),
    wall: c(0xc6c9cd), wallTop: c(0xd7dade),
    scenery: [c(0x2f5a2a), c(0x376a30), c(0x274d24), c(0x407a38)],
    landmark: c(0xb8b3a8),
  },
  forest: {
    sky: c(0x9dbdd6), fog: c(0xc2d4e0),
    ground: c(0x3f6b34), groundAlt: c(0x477539),
    asphaltRunoff: c(0x6a6e74), gravel: c(0xb0a07c), grass: c(0x3f6b34),
    wall: c(0xd2d5d9), wallTop: c(0xe2e5e9),
    scenery: [c(0x244a26), c(0x1d3d20), c(0x2c5730), c(0x35663a)],
    landmark: c(0xc9ccd0),
  },
  city: {
    sky: c(0x8fb8d8), fog: c(0xbfd0dd),
    ground: c(0x6d6a63), groundAlt: c(0x767268),
    asphaltRunoff: c(0x5d6165), gravel: c(0xa89b7d), grass: c(0x5f7a4a),
    wall: c(0xcfc7b5), wallTop: c(0xdcd5c6),
    scenery: [c(0xc9bda6), c(0xd8cdb8), c(0xb3a894), c(0xe0d7c4)],
    landmark: c(0xc2b393),
  },
  coastal: {
    sky: c(0x87c6e6), fog: c(0xbfdcec),
    ground: c(0x7d9268), groundAlt: c(0x879b70),
    asphaltRunoff: c(0x5d6165), gravel: c(0xc2b48e), grass: c(0x7d9268),
    wall: c(0xd9dbdf), wallTop: c(0xe7e9ec),
    scenery: [c(0xe4e0d6), c(0xd2cec2), c(0xf0ece2), c(0x9fb98d)],
    landmark: c(0xe8e4d8),
    water: c(0x2f7fa3),
  },
};

export const LIVERIES: { name: string; primary: number; accent: number }[] = [
  { name: 'Papaya', primary: 0xff8a24, accent: 0x2a2d33 },
  { name: 'Scarlet', primary: 0xd4232a, accent: 0x1c1e22 },
  { name: 'Cyan', primary: 0x18b6c4, accent: 0x14161a },
  { name: 'Midnight', primary: 0x2c46b8, accent: 0xd9dde6 },
  { name: 'Lime', primary: 0x9ad321, accent: 0x1c1e22 },
  { name: 'Violet', primary: 0x8b45d6, accent: 0xe6e2ee },
];

export function paletteFor(theme: string): ThemePalette {
  return PALETTES[theme] ?? PALETTES.parkland;
}
