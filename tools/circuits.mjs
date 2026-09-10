/**
 * Circuit layouts, digitised from the official F1 circuit maps.
 *
 * Each corner is a polygon vertex in the reference map's pixel space, carrying
 * a real corner radius in METRES. `build-tracks.mjs` fillets the polygon with
 * those radii and solves the pixel->metre scale so the lap measures its
 * official length. A closed polygon closes exactly, so the layout you digitise
 * is the layout you drive.
 *
 *   v(px, py, radiusM, opts)
 *
 * opts, all optional, are the value AT that corner and interpolate along the
 * track between annotated corners:
 *   name  corner name (shown in the racing-line/track debug views)
 *   w     track width, kerb to kerb, in metres
 *   y     elevation in metres relative to the start/finish line
 *   wall  distance from centreline to the barrier, in metres
 *   ro    runoff beyond the kerb: 0 asphalt, 1 gravel, 2 grass
 *
 * A ~180-degree hairpin cannot be one vertex (its fillet tangents run to
 * infinity), so hairpins are digitised as two vertices of about 90 degrees.
 */

export const v = (px, py, r, opts = {}) => ({ px, py, r, ...opts });

// ---------------------------------------------------------------------------
// MONZA — 5.793 km, 11 turns, clockwise. Flat parkland, huge asphalt runoff.
// ---------------------------------------------------------------------------
export const monza = {
  id: 'monza',
  cornerCount: 11,
  name: 'Monza',
  fullName: 'Autodromo Nazionale di Monza',
  country: 'Italy',
  realLength: 5793,
  targetLap: 82.0,
  theme: 'parkland',
  base: { width: 13.5, y: 0, wall: 26, ro: 0 },
  sectorVertex: [3, 8],
  start: { afterVertex: 12, offset: 400 },
  vertices: [
    v(812, 800, 22, { name: 'Variante del Rettifilo', w: 12.5 }),
    v(742, 752, 20, { name: 'Turn 2', w: 13 }),
    v(400, 848, 190, { name: 'Curva Grande', w: 14 }),
    v(338, 386, 26, { name: 'Variante della Roggia', w: 12, ro: 1 }),
    v(252, 360, 24, { name: 'Turn 5', w: 13, ro: 2 }),
    v(152, 108, 70, { name: 'Curva di Lesmo 1', w: 12.5, ro: 2 }),
    v(438, 34, 85, { name: 'Curva di Lesmo 2', w: 12.5, ro: 0 }),
    v(886, 634, 60, { name: 'Variante Ascari', w: 13 }),
    v(972, 540, 55, { name: 'Turn 9', w: 13 }),
    v(1026, 662, 80, { name: 'Turn 10', w: 14 }),
    v(1836, 660, 80, { name: 'Parabolica', w: 13 }),
    v(1836, 802, 90, { name: 'Parabolica exit', w: 14 }),
  ],
};

// ---------------------------------------------------------------------------
// SPA-FRANCORCHAMPS — 7.004 km, 19 turns, clockwise.
// Eau Rouge/Raidillon climbs ~38 m in ~250 m; the lap spans ~100 m of height.
// ---------------------------------------------------------------------------
export const spa = {
  id: 'spa',
  cornerCount: 19,
  name: 'Spa-Francorchamps',
  fullName: 'Circuit de Spa-Francorchamps',
  country: 'Belgium',
  realLength: 7004,
  targetLap: 107.0,
  theme: 'forest',
  base: { width: 14, y: 0, wall: 18, ro: 0 },
  sectorVertex: [5, 14],
  start: { afterVertex: 20, offset: 250 },
  vertices: [
    v(250, 1010, 22, { name: 'La Source', w: 12, y: 9, ro: 0 }),
    v(223, 981, 22, { name: 'La Source exit', w: 14, y: 8 }),
    v(618, 648, 70, { name: 'Eau Rouge', w: 15, y: -20 }),
    v(552, 470, 75, { name: 'Raidillon', w: 14, y: 2 }),
    v(710, 440, 160, { name: 'Raidillon crest', w: 14, y: 20 }),
    v(1436, 58, 42, { name: 'Les Combes', w: 13, y: 34, ro: 1 }),
    v(1470, 155, 40, { name: 'Malmedy', w: 13, y: 33 }),
    v(1598, 56, 75, { name: 'Turn 7', w: 14, y: 30, ro: 0 }),
    v(1750, 320, 25, { name: 'Rivage', w: 12, y: 22 }),
    v(1712, 367, 25, { name: 'Rivage exit', w: 13, y: 19 }),
    v(1440, 248, 45, { name: 'Bruxelles', w: 13, y: 14 }),
    v(1293, 405, 80, { name: 'Speaker\u2019s Corner', w: 14, y: 6 }),
    v(1305, 478, 200, { name: 'No Name', w: 14, y: 2 }),
    v(1543, 675, 105, { name: 'Pouhon', w: 15, y: -10 }),
    v(1620, 745, 90, { name: 'Pouhon 2', w: 14, y: -14 }),
    v(1790, 840, 55, { name: 'Fagnes', w: 13, y: -16, ro: 1 }),
    v(1680, 1050, 60, { name: 'Campus', w: 13, y: -22 }),
    v(1255, 758, 130, { name: 'Stavelot', w: 14, y: -18, ro: 0 }),
    v(1055, 658, 200, { name: 'Courbe Paul Fr\u00e8re', w: 14, y: -12 }),
    v(700, 780, 22, { name: 'Bus Stop', w: 12, y: 0, ro: 1 }),
    v(660, 720, 20, { name: 'Bus Stop exit', w: 13, y: 1 }),
  ],
};

// ---------------------------------------------------------------------------
// BAKU — 6.003 km, 20 turns, anti-clockwise. Walls everywhere; the old city
// section squeezes to 7.6 m and climbs past the castle.
// ---------------------------------------------------------------------------
export const baku = {
  id: 'baku',
  cornerCount: 20,
  name: 'Baku',
  fullName: 'Baku City Circuit',
  country: 'Azerbaijan',
  realLength: 6003,
  targetLap: 104.0,
  theme: 'city',
  base: { width: 13, y: 0, wall: 9, ro: 0 },
  sectorVertex: [4, 12],
  start: { afterVertex: 19, offset: 757 },
  vertices: [
    v(1650, 1050, 28, { name: 'Turn 1', w: 12, wall: 8 }),
    v(1815, 785, 24, { name: 'Turn 2', w: 12, wall: 8 }),
    v(1200, 408, 30, { name: 'Turn 3', w: 13, wall: 9 }),
    v(1095, 545, 26, { name: 'Government House', w: 12, wall: 8 }),
    v(900, 452, 34, { name: 'Turn 5', w: 13, wall: 9 }),
    v(838, 487, 40, { name: 'Turn 6', w: 12, wall: 8, y: 2 }),
    v(648, 430, 22, { name: 'Old City gate', w: 9.5, wall: 6.2, y: 6 }),
    v(705, 345, 14, { name: 'Turn 8 (castle)', w: 7.6, wall: 5.0, y: 10 }),
    v(605, 320, 18, { name: 'Turn 9', w: 8, wall: 5.2, y: 12 }),
    v(690, 283, 16, { name: 'Turn 10', w: 8.5, wall: 5.4, y: 12 }),
    v(575, 263, 20, { name: 'Turn 11', w: 9.5, wall: 6.2, y: 10 }),
    v(700, 210, 26, { name: 'Castle exit', w: 11, wall: 7.5, y: 8 }),
    v(390, 32, 60, { name: 'Turn 13', w: 13, wall: 9, y: 2 }),
    v(205, 95, 45, { name: 'Turn 14', w: 13, wall: 9, y: 0 }),
    v(45, 237, 40, { name: 'Turn 15', w: 12, wall: 8 }),
    v(127, 548, 35, { name: 'Turn 16', w: 12, wall: 8 }),
    v(292, 433, 45, { name: 'Turn 17', w: 13, wall: 9 }),
    v(475, 560, 55, { name: 'Turn 18', w: 13, wall: 9 }),
    v(580, 522, 80, { name: 'Filarmoniya', w: 13, wall: 9 }),
    v(840, 597, 200, { name: 'Turn 20', w: 14, wall: 11 }),
  ],
};

// ---------------------------------------------------------------------------
// MIAMI — 5.412 km, 19 turns, anti-clockwise. Wide, flat, half street circuit
// and half stadium infield.
// ---------------------------------------------------------------------------
export const miami = {
  id: 'miami',
  cornerCount: 19,
  name: 'Miami',
  fullName: 'Miami International Autodrome',
  country: 'United States',
  realLength: 5412,
  targetLap: 90.0,
  theme: 'coastal',
  base: { width: 15, y: 0, wall: 13, ro: 0 },
  sectorVertex: [7, 13],
  start: { afterVertex: 19, offset: 90 },
  vertices: [
    v(798, 364, 30, { name: 'Turn 1', w: 14, wall: 11 }),
    v(712, 410, 40, { name: 'Turn 2', w: 14, wall: 11 }),
    v(742, 492, 35, { name: 'Turn 3', w: 15, wall: 13 }),
    v(338, 388, 55, { name: 'Turn 4', w: 15 }),
    v(233, 470, 45, { name: 'Turn 5', w: 15 }),
    v(150, 376, 42, { name: 'Turn 6', w: 15 }),
    v(22, 466, 38, { name: 'Turn 7', w: 14, wall: 11 }),
    v(60, 522, 45, { name: 'Turn 8', w: 15, wall: 13 }),
    v(492, 547, 150, { name: 'Turn 9', w: 15, wall: 15 }),
    v(690, 553, 150, { name: 'Turn 10', w: 15, wall: 15 }),
    v(1163, 406, 28, { name: 'Turn 11', w: 13, wall: 9 }),
    v(1078, 328, 32, { name: 'Turn 12', w: 13, wall: 8 }),
    v(1177, 325, 30, { name: 'Turn 13', w: 13, wall: 8 }),
    v(1225, 257, 26, { name: 'Turn 14', w: 13, wall: 8 }),
    v(1175, 252, 34, { name: 'Turn 15', w: 13, wall: 8 }),
    v(1196, 170, 45, { name: 'Turn 16', w: 15, wall: 13 }),
    v(185, 140, 30, { name: 'Turn 17', w: 14, wall: 11 }),
    v(171, 193, 30, { name: 'Turn 17 exit', w: 14, wall: 11 }),
    v(270, 200, 50, { name: 'Turn 18', w: 14, wall: 11 }),
    v(400, 186, 55, { name: 'Turn 19', w: 15, wall: 13 }),
  ],
};

export const circuits = [monza, spa, baku, miami];
