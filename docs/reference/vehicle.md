# Vehicle, Input and Camera

Evidence (read-only originals): `DevMidlineGenerator.7013ef99.js` — class `Oi`
(`classicV3`, lines 6058–7875), the Coupe subclass `yt` (8677–8706, 9262) and its
tuning config `ji` (8632–8645), the Coach `ut` (7928–8612, tuning `It` 7915–7927),
the bike physics `Fi` (9553–10668) and bike `di` (11152–11661), the drift physics
`ua` (11694–13558) and DriftCoupe `ft` (13559–13725), the class list `fa`, type
order `rn` and option row `Bi` (13866–13888), the vehicle node `Ec` (13896–14110,
`setVehicle` 13996–14031), the input manager (3374–3700, 3880–3935) and the
ground constants (21686–21707); `nodes/3.da2ad8c8.js` — `updateVehicleState`
(1113–1128), the touch component `of` (template 8465–8638, logic 8644–8840), the
HUD `kv` (19522–19760); `conifers.26f84295.js` — the Gameplay store.
Reconstruction: `src/vehicle/`, `src/input/`, `src/camera/`,
`src/ui/TouchControls.ts`.

## Physics

`ClassicVehicle.ts` is a port of `Oi` (variant `classic`) and of the drift physics
`ua` (variant `drift`), not a simplified model: the two classes share the wheel
set-up and differ in the snow-aware traction/drag terms, the 40 ms fixed step and
the manual-drive rule while autodrive is in full control. The Coupe and Coach use
`classic`; the DriftCoupe uses `drift`. `BikePhysics.ts` is the two-wheel port of
`Fi` (`di` is its vehicle class). The original drives the singleton vehicle node
`n`: `position` is the rear-axle contact point, `com` the centre of mass,
`heading` the three.js yaw, and the wheels live in the node's local frame.
`VehicleBase.ts` plays the node `Ec`: it holds the node state, swaps the physics
class in place (`setVehicle` 13996–14031), feeds input, and drives visuals and the
dash screen.

Ported `Oi` sections, by the original's line ranges:

| Original | Content |
| --- | --- |
| 6058–6124 | metrics, tuning and layout constants |
| 6303–6452 | wheel set-up, per-wheel state, `setPose` |
| 6529–6598 | `reset`, `updateStationed`, `updateLive`, `updatePhysics` |
| 6599–6894 | `updateNew`: per-wheel velocity, traction, slip, drive, drag |
| 6895–7080 | `resolveChassisTransformNew`: chassis pose from the wheels |
| 7233–7283 | `updateWheelsPost`, `updateChassisState` |
| 7289–7419 | `updateWheelWorldPos`, `updateWheelContact` (ground and walls) |
| 7420–7548 | `resolveCollisions`, `applyChassisUpdate` |
| 7549–7882 | `handleInput`, steer / accel state, wall contact helpers |

Metrics (recovered `Oi.metrics`): axle width 1.46 m, wheelbase 2.65 m, wheel width
0.2 m, wheel radius 0.342665 m, wheel mass 20 kg, collision margin 0.2 m, centre of
mass height 0.5 m, body box 1.42 × 2.75 m.

Tuning: each spec carries its class's `tuning`, `metrics`, `layout`, `geometry`,
`maps`, `tuningConfig` defaults and `tuningConfigMeta` (`src/vehicle/specs.ts`).
The `tuningConfig` store merges its defaults over the base tuning on construction,
as the original's subscriber does; the reconstruction keeps the stores read-only
(they are never edited, see the omissions table).

The driving settings the physics reads (`speedFactor`, `steerAssist`, `gripFactor`,
`softBrakeForce`, `accelFactor`) are a live view of the Gameplay and Keyboard
stores, so a settings change takes effect on the next frame. Drive modes are
AWD / FWD / RWD.

Conventions kept from the original even where they look odd: `insideWall` is true on
the road side of a wall face; `setPose` pitches the car with `tan(slope)`, not
`atan(slope)`; `Math.acos` is applied to raw dot products without clamping.
`BikePhysics` keeps `Fi`'s oddities too (e.g. `wheelF.velocity` zeroed by
`wheelR.static`, the never-assigned `shockExcess` bounce check, braking force
computed in `updateAccelState`).

## Vehicle classes and registry

`registry.ts` implements `fa` / `rn` / `Bi` (13866–13885) and `Ec.setVehicle`:

- Type indices: `coupe` 0, `coach` 1, `bike` 2; the DriftCoupe is added to the row
  once the Driftmas unlock flag is set (subscription at 13881–13885), and the
  Driftmas scene (`SceneId.Driftmas` = 2) forces the drift class whatever the
  `type` setting says (14002).
- An unknown index falls back to the Coupe and writes `type = 0`; an unknown key
  is refused. Switching is in place: `setVehicleLoading(true)`, speed-control
  target clamped to `topSpeed * 3.6`, spec swapped, camera table installed, and
  autodrive state is kept across the switch.

| Class | Original | Physics | Model / assets |
| --- | --- | --- | --- |
| `Vehicle` (Coupe) | `yt` 8677–9271 | `Oi` (`classic`) | `coupe_main`, `coupe_wheel`, interior, steering, dash and map textures; `DashScreen.ts` |
| `Coach` | `ut` 7928–8612 | `Oi` (`classic`) | `coach_main`, `coach_wheel`, interior, steer, dash GLB and map, window map; same `DashScreen` state |
| `Bike` | `di` 11152–11661 | `Fi` 9553–10668 | `bike_main`, `bike_wheel`, `bike_interior`, `bike_interior_bars`, interior map, window map; own canvas dash screen (`di.updateDashScreen` 11324–11655) |
| `Drift` (DriftCoupe) | `ft` 13559–13725 | `ua` 11694–13558 | `drift_coupe_main.glb`; no dash screen |

Shared behaviour from the original: the group origin is the rear axle (the coupe
GLB is authored with the rear axle at x = 0), wheels are ordered `[FL, FR, RL, RR]`,
materials are assigned by mesh-name suffix as the original does, and a procedural
model is built if a GLB fails to load. The Coupe adds the steering wheel and dash
screen, head and tail lamps and two forward spot lights at night. Assets live in
`public/assets/vehicle/`.

## Input

`VehicleInputManager.ts` recovers the original's input manager: keyboard, gamepad,
mouse and on-screen input merged into the per-frame signals (`forward`, `backward`,
`left`, `right`, `boost`, `handbrake`, the smoothed `steer`, `stickySteer`,
`hasScreenSteer`/`hasScreenAccel`, `directSteer`, `isCinecam`, `autodrive`). Keys
are sampled once per frame; the steering smoother is the base controller's
0.9 / 0.1 for keyboard and the Coupe's 0.8 / 0.2 for the wheel. Double-tap boost
uses the recovered 0.2 s window. `InputManager.ts` owns the DOM listeners and the
key lock used while a load is pending.

`ScreenInput.ts` holds the six stores the touch component writes:
`screenInputEnabled` (false), `screenAccel`, `screenBrake`, `screenBoost`,
`screenSteer`, `screenReset`. `VehicleInputManager` subscribes to them when
`screenInputEnabled` turns true and unsubscribes when it turns false without
zeroing their values (matching the original's `updateScreen`). `updateScreen`
maps acceleration and steering to the directional signals (leaving keyboard accel
in charge when held), the brake button to the backward/brake amount
`min(max(0.5, speed / topSpeed * 2), 1)`, and consumes the reset pulse. Gamepad
detection sets the `touchscreen` setting to false once a pad is used while idle and
slow, which drops `touchCapable` and disposes the touch controls.

### Touch controls

`TouchControls.ts` ports the original component `of` (template `rf`
8465–8638, logic `af` 8644–8840). DOM order and classes match the bundle:
`div.touch-visible` (`touch-hidden` added while autodrive is on in FULL mode) with
`.accel-slider` (`.slider-thumb` inline `top: p*100%` and `slider-dragging`,
`.accel-slider-track`, `.accel-slider-zero` at 90%), `.steer` → `.steer-bar` →
`.steer-thumb-container` (containing `.steer-thumb`) and `.steer-bar-zero`, then the
buttons `.touch-reset`, `.touch-brake`, `.touch-boost`, `.touch-cam`. CSS is copied
from the original stylesheet (`3.988f5726.css` 804–947).

Recovered constants and curves: `di = 0.9` (accel zero point), `l = π/4` (steer
half angle), `a = π/2` (steer span). Acceleration signal
`d = (di - p) / di; d < 0 ? d * di * 10 : d * d`. Steering signal
`h < 0 ? h*h*-(1-L) + h*L : h*h*(1-L) + h*L` with the touch `linearity` setting.
Touch drag formulas: portrait `p = (rect.right - x) / width`,
`de = (bottom - y) / width`, `K = (x - left) / width`; landscape
`p = (y - rect.top) / height`, `de = (right - x) / height`,
`K = 1 - (y - top) / height`; `ce = clamp(atan2(K, de), 0, a)`, `h = (ce - l)/l`,
landscape transform `rotate(-(a - ce) rad)`. Release snaps the accelerator to
0.9 on the brake side, un-presses steering and re-centres it unless sticky steer
is on. BRAKE/BOOST hold/release write 1/0; CAM cycles the camera; RESET resets
acceleration unless `resetMaintainsAccel` and bumps the reset store. The component
is hidden while autodrive is FULL when listening to the autodrive store and mode
setting, and is enabled only when the config panel and settings menu are closed
(`enabled = !showConfig && !settingsOpen`). Touch-capable sessions (`touchCapable`,
set from `isTouchCapable()` and the `touchscreen` setting) switch the UI layer
from `#ui-fixed` to `#ui-dynamic` (which rotates as a whole in portrait and covers
the viewport in landscape), mount the controls before the HUD anchor, add the
HUD touch classes (`speed-touch`, `distance-touch`, `stat-top`,
`dash-icons-top`, `underlay-top`, menu underlay), hide the speed-control widget
and the boost icon, and hide road markings prompt hints.

Default keys (`KEY_MAPPING_DEFAULTS`, `KeyboardEvent.code`):

| Action | Key | Action | Key |
| --- | --- | --- | --- |
| Forward / Backward | `W` / `S` | Autodrive / mode | `F` / `G` |
| Left / Right | `A` / `D` | Handbrake / toggle | `Space` / `B` |
| Boost | `ShiftLeft` | Headlights | `H` |
| Reset | `R` | Sticky steer | `V` |
| Camera mode | `C` | Mute | `M` |
| Next / previous scene | `E` / `Q` | Pause | `P` |
| Speed control toggle / + / − / mode | `J` / `I` / `K` / `L` | Toggle UI | `U` |
| Cinecam | `T` | Debug | `F4` |
| Camera nudge | `Numpad 4 / 6 / 8 / 2` | | |

## Autodrive

`Autodriver.ts` is the original's controller, run inside the physics every frame
(`Oi.handleInput`). `F` toggles it and `G` cycles the modes: **full** (steering and
speed), **speed** (speed assist only; the player steers) and **steer** (steering
assist only; the player drives). The driver's outputs replace the player's only in
the modes that leave them to it. The autodriver has no boost.

## Camera

`CameraController.ts` recovers the original's camera controller with its mode tables
(`CameraModes.ts`): Chase, ChaseFar, FirstPerson, Bonnet and Bumper, plus the
free cinecam (`T`) with its start offset and field of view. The camera depends on
the vehicle interface only. Each vehicle class's camera table (`cameras`) is
installed into the shared mode table when the class is created or switched in
(`installCameraModes` in `registry.ts`, the original's `this.cameras = a.cameras`
at 14019 and the `ModelChanged` event at 14022); the Coach, Bike and Drift tables
include their own seat offsets and distances (e.g. `ut.cameras` 8561–8612).

## Deliberate omissions and limits

| Item | Status |
| --- | --- |
| Vehicle selection | all four classes: Coupe, Coach, Bike, and DriftCoupe (offered after the Driftmas unlock, forced in the Driftmas scene) |
| Gamepad | mapping implemented and exercised with a synthetic pad in headless Chromium; not on physical hardware |
| Touch layout | ported and compared with the original in headless Chromium with touch emulation; not tested on a physical device |
| Tuning-config stores | defaults are merged as in the original and the physics listens to them; no original web v2.4.0 UI sets them (`tuningConfigMeta` is defined on the vehicle classes and deleted from the settings tree), so the stores are never edited |

## Tests

- `tests/vehicle.test.ts` (10): Coupe start on road, accelerate, brake, reverse,
  steer, water, autodrive modes.
- `tests/coach.test.ts` (15): Coach API/tuning/layout/camera/tuning menu,
  driving, autodrive, and the vehicle registry (type resolution, create, in-place
  switch, autodrive kept across a switch).
- `tests/bike.test.ts` (10): bike statics, two-wheel metrics, start, accelerate,
  brake, reverse, lean, upright straight, switching with car classes, autodrive.
- `tests/drift.test.ts` (21): drift physics, tuning, model, snow response, snow
  drag, drift model material/cockpit, and registry forcing the drift class in the
  Driftmas scene.
- `tests/input.test.ts` (6): ScreenInput stores and subscriptions, `updateScreen`
  mapping, gamepad detection and button/axis mapping, touch curves.
