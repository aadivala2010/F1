# Apex Lap

A browser F1 time-attack game. Clean low-poly geometry, flat colours, no
textures — the look is simple so the driving can be deep.

There are no opponents, no grid, no positions and no championship. One car, one
track, one goal: the fastest lap you can set. Everything is built around the
restart-and-retry loop, because you will drive the same corner fifty times
chasing a tenth.

**Circuits:** Monza, Spa-Francorchamps, Baku, Miami.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static bundle in dist/
```

Builds to a static bundle with no backend; `vercel.json` is set up for Vercel.

## Controls

|                  | Keyboard             | Gamepad          |
| ---------------- | -------------------- | ---------------- |
| Steer            | `A` `D` / `←` `→`    | Left stick       |
| Throttle         | `W` / `↑`            | Right trigger    |
| Brake            | `S` / `↓`            | Left trigger     |
| Handbrake        | `Space`              | A                |
| Shift up / down  | `Shift` / `Ctrl`     | RB / LB          |
| Restart lap      | `R`                  | X                |
| Camera           | `C`                  | Back             |
| Racing line      | `L`                  | Y                |
| Hide HUD         | `H`                  | —                |
| Pause            | `Esc`                | Start            |

Gamepad steering and triggers are analog and pass straight through to the car;
keyboard steering is rate-limited so it is not an on/off switch. Both run
through a speed-sensitive steering lock, so the same input means far less angle
at 300 km/h than in a hairpin.

`R` is instant: the car is placed stationary on the start line and the timer
resets. No confirmation, no fade, no reload.

## The driving model

Semi-sim, written by hand so it stays tunable — no physics library. A rigid body
at 798 kg with a low centre of gravity, four contact points each with their own
load, slip angle and slip ratio, and a simplified Pacejka tyre whose grip peaks
around 9° of slip and falls away past it, so overdriving is slower.

* Longitudinal and lateral load transfer under braking, power and cornering,
  with tyre load sensitivity — a loaded tyre makes proportionally less grip, so
  transferring weight onto the outside tyres genuinely costs you.
* Downforce scaling with v² (plus drag). This is what makes a fast corner
  flat-out at speed and not at low speed.
* Engine torque curve, 8-speed box with auto or manual shifting, rev limiter.
* Traction control **on and at full strength by default**: you can go to full
  throttle at the apex and the car simply drives out of the corner. The skill
  lives in entry speed, braking points and hitting the apex. TC (Full / Medium /
  Off), ABS and brake bias are all in the settings for anyone who wants the car
  to bite back.

No ERS, no DRS, no fuel, no tyre wear, deliberately. The only inputs that matter
are steering, throttle and brake.

Barriers never break the car. A hit costs speed and heading, nothing else — a
glancing contact scrubs you along the wall, a square one costs a lot. The
punishment is the time you lose.

### Measured behaviour

From the headless test harness, on the shipped setup:

| | |
| --- | --- |
| 0–100 / 0–200 km/h | 2.8 s / 5.4 s |
| Top speed | 318 km/h |
| 318–0 km/h | 91 m, peaking at 6.5 g |
| ABS off, same stop | 104 m |
| Steady state, 80 m radius | 200 km/h, 3.8 g |
| Ideal-line lap | Monza 83.1 s · Spa 107.2 s · Baku 102.9 s · Miami 89.8 s |

## The racing line

The line is generated, not drawn. A minimum-curvature path is solved inside the
track boundaries by Gauss-Seidel relaxation, then a velocity profile is run over
it: a grip-limited cap per point, a forward pass limited by traction and gearing,
and a backward pass limited by braking capacity, taking the minimum of the three.

The colour at each point falls out of that profile: **green** full throttle,
**yellow** lift, **red** braking, **blue** the minimum-speed point. Because it
is all computed from the circuit data, a new circuit gets a correct line for
free.

The grip model behind it accounts for downforce, tyre load sensitivity and
lateral load transfer, so the speeds it asks for are ones the car can actually
hold — on constant-radius tests it predicts what the car achieves within 1–6%.

## Scale

**1 world unit = 1 metre, everywhere, no exceptions.** The car is 5.6 m long and
2.0 m wide on a 3.6 m wheelbase. Track widths come straight from the waypoint
data in real metres — Baku's castle section really is 7.6 m, most circuits are
12–15 m — and corner radii are real. Two cars fit side by side on a straight
with room to spare, and the car takes up about a sixth of the track width. If
something looks wrong, the camera distance or FOV is what to change.

## Layout

```
src/
  track/      circuit loading, resampling and world queries; racing-line solver
  physics/    vehicle model, tyre model, all tunables in VehicleConfig.ts
  render/     track and racing-line meshes, palettes
  car/        the low-poly car
  scenery/    per-theme surroundings and landmarks
  game/       main loop, cameras, timing, ghost records, settings, audio
  input/      keyboard and gamepad
  ui/         HUD, menus, results
tracks/       circuit JSON + format documentation
tools/        circuit digitisation and the JSON generator
```

`npm run tracks` regenerates `tracks/*.json` from `tools/circuits.mjs`. See
[tracks/README.md](tracks/README.md) for the data format and how to add one.
