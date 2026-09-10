# Circuit data

Each circuit is one JSON file in this folder. The game reads nothing else — a
new circuit is pure data, and the racing line, kerbs, barriers, minimap and
sector timing all fall out of it automatically.

`index.json` is generated alongside them and holds only what the menu needs
(name, length, and a decimated outline), so picking a circuit does not require
downloading every circuit's full waypoint list.

## Format

```jsonc
{
  "id": "monza",                       // must match the filename
  "name": "Monza",                     // shown in the menu and HUD
  "fullName": "Autodromo Nazionale di Monza",
  "country": "Italy",
  "length": 5793,                      // official length, metres
  "targetLap": 82.0,                   // reference lap, seconds (menu copy only)
  "theme": "parkland",                 // parkland | forest | city | coastal
  "sectors": [0.34, 0.67],             // sector splits, as a fraction of the lap
  "kerbWidth": 1.2,                    // metres, outboard of the track edge
  "waypoints": [ /* see below */ ]
}
```

A waypoint describes the centreline at one station. Waypoints run in the
driving direction, and the list is a closed loop — the last one joins back to
the first. Index 0 is the start/finish line.

| Field     | Units  | Meaning                                                        |
| --------- | ------ | -------------------------------------------------------------- |
| `x`, `z`  | metres | Position on the ground plane. **1 unit = 1 metre, everywhere.**   |
| `y`       | metres | Elevation, relative to the start/finish line.                    |
| `width`   | metres | Track width kerb to kerb, so the edge sits at `±width / 2`.      |
| `banking` | radians| Cross-slope. Supported; all four shipped circuits use `0`.       |
| `wall`    | metres | Distance from the centreline to the barrier, each side.          |
| `runoff`  | enum   | What lies between kerb and barrier: `0` asphalt (default), `1` gravel, `2` grass. |
| `name`    | string | Optional corner name, shown as the car approaches.               |

```jsonc
{ "x": -420.5, "z": 118.2, "y": 0, "width": 13.5, "banking": 0, "wall": 26, "name": "Curva Grande" }
```

Spacing between waypoints is not required to be uniform — the loader resamples
the whole loop onto a fixed 2 m spacing through a Catmull-Rom spline, then
builds the ribbon mesh by extruding along it. Anything from roughly 5 m to 25 m
apart works well; closer together where the curvature changes quickly.

## What the data drives

* **Track mesh** — surface, kerbs (added automatically wherever the corner
  radius drops below ~420 m), runoff apron and barriers.
* **Surface behaviour** — kerbs, asphalt runoff, gravel and grass each have
  their own grip and drag, and the barrier sits at `wall`.
* **Racing line** — a minimum-curvature path is solved inside the track
  boundaries, then a velocity profile is run over it. The green/yellow/red/blue
  colouring is read straight off that profile, so a new circuit gets a correct
  line with no hand-drawing.
* **Timing** — sector splits, the live delta and the minimap.

## Adding a circuit

The quickest route is to digitise the official circuit map, which is what the
four shipped circuits do. `tools/circuits.mjs` holds each layout as a polygon of
corner vertices in the reference map's pixel space, with a **real corner radius
in metres** at each one:

```js
v(1436, 58, 42, { name: 'Les Combes', w: 13, y: 34 }),
```

`npm run tracks` fillets those polygons with the given radii, solves the
pixel-to-metre scale so the lap measures its official length, interpolates the
width/elevation/barrier annotations along the loop, and writes the JSON here.
Because a closed polygon closes exactly, the layout you digitise is the layout
you drive — there is no gap to fudge.

Two things to know when digitising:

* A hairpin of about 180° cannot be a single vertex: its fillet tangents run to
  infinity. Split it into two vertices of roughly 90° each.
* If the tool reports `radius clamped`, the straights either side were too short
  for the radius you asked for, and it shrank the corner to fit. That usually
  means the radius guess was too large for the layout.

You can equally well write a JSON file by hand or generate it from survey data;
nothing in the game requires the tool.
