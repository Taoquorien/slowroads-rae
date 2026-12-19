# Reconstruction Architecture

Location: the repository root. Independent of the recovered code: no original bundle is
imported or executed. The only runtime dependency is `three@0.155.0`, the version the
original ships.

## Project layout

```
index.html
package.json, package-lock.json, tsconfig.json, vite.config.ts
privacy/index.html          the privacy page
public/                     the original's assets (models, textures, audio, fonts, images)
src/
│   ├── main.ts             mounts the page shell
│   ├── styles.css          HUD, load bar, prompts, touch controls
│   ├── app/                GameApplication, Page, Odometer, PromptDirector
│   ├── assets/             Assets.ts: common and per-season loaders
│   ├── audio/              AudioManager, VehicleAudio, SoundSets
│   ├── camera/             CameraController, CameraModes
│   ├── config/             settings stores, metadata, rules, profile, world, graphics,
│   │                       controls, vehicle, audio, touch, flags, live state
│   ├── core/               Random (Alea, CycleFloat, CycleInt), TinyStore, GameLoop
│   ├── environment/        Environment, Atmosphere, CloudMaterial, Presets, PresetData,
│   │                       Seasons, Snow, Stars, StyleSettings
│   ├── input/              InputManager, VehicleInputManager, ScreenInput
│   ├── road/               RoadPath, RoadNode, RoadLookups, TileIndex, RoadCorridor,
│   │                       RoadSegment, RoadMesh, RoadMaterial, RoadShader, RoadMarkings,
│   │                       BridgeController, CatsEyesController, signs/, walls/,
│   │                       DriftmasRoadPath, DriftmasRoadSegment, driftmas/, offworld/
│   ├── terrain/            HeightField, HeightmapLayerState, PerlinNoise, TerrainSurface,
│   │                       TerrainMaterial, TerrainShader, SeaMaterial, TreeDistribution,
│   │                       DriftmasHeightmap, DriftmasTreeDistribution, OffWorldHeightmap,
│   │                       tiles/ (Hills, Driftmas, Off-World), fields/, vegetation/
│   ├── ui/                 ConfigPanel, HUD, SplashScreen, LoadBar, Prompts, ErrorScreen,
│   │                       UpcomingRoad, MouseSteerBar, TouchControls, splashContent,
│   │                       settings/ (menu, rows, list, tabs, audio control)
│   ├── vehicle/            Vehicle, Coach, Bike, Drift, VehicleBase, ClassicVehicle,
│   │                       BikePhysics, Autodriver, DashScreen, SpeedControl,
│   │                       SteerSmoother, VehicleMaterials, registry, specs
│   └── world/              World (Hills), DriftmasWorld, OffWorldWorld, DriftmasSurface,
│                           OffWorldSurface, driftmas/ (managers, materials, shaders),
│                           offworld/ (materials, shaders, rubble, style table)
└── tests/                  24 Vitest files, 264 tests
```

## Composition

`Page` is the shell the original's Svelte page controller plays: it applies the
visit / splash rule, creates the UI layer (`#ui-dynamic` on touch-capable devices,
`#ui-fixed` otherwise) inside `#main` before the canvas, mounts the settings menu for
the whole session, creates the game once the splash is dismissed, and owns the error
screen, the embed notice and the load bar.

`GameApplication` wires the game: renderer, scene, load queue, the current world,
the vehicle from the registry (`createVehicle` / `switchVehicleType`, installed
camera table), the camera controller, the input managers, speed control, HUD,
odometer, prompts, the upcoming-road map, the WORLD / STYLE / VEHICLE panel,
audio, the touch controls and the ticker. Audio is the recovered `AudioManager`
(`src/audio/AudioManager.ts`: listener, looping and positional nodes, chimes and the
`src + "_" + key` cache), the vehicle controllers in `VehicleAudio.ts` and the sound
tables in `SoundSets.ts`. Each world cross-fades its style's ambiance and wind loops;
`updateScene` syncs the listener and positional panners to the camera after every
render. It runs both phases: `updateLoad` drains
the scheduler's blocking lanes and runs the scene's load update while a world is
being built; `updateLive` runs the game, the scene's live update and — after the
draw — the background queue. The game's update goes live at the scene's first
blocking job (`OnSceneReady`); the draw starts when the blocking lanes are empty
(see [streaming](reference/streaming.md)).

Each scene is a world class with the same interface: `World` (Hills),
`DriftmasWorld` (scene 2, snow, walls, signs, bridge, snow spray, forced
DriftCoupe) and `OffWorldWorld` (scene 1, locations, craters, rubble, dust spray,
barrier walls). A world change replaces the current world in place; the vehicle
node swaps its class in place, while the camera, HUD and input outlive both.

Touch support is split the way the original is: `TouchControls` writes the
`ScreenInput` stores, `VehicleInputManager` subscribes to them only while
`screenInputEnabled` is true, and `GameApplication` gates `enabled` on the config
panel and settings menu and mounts the touch root inside the HUD block before the
HUD anchor. `Page` switches the UI layer's id between `#ui-fixed` and `#ui-dynamic`
with `touchCapable`; in portrait the whole `#ui-dynamic` layer (HUD, config panel,
settings menu and bar) rotates as one surface, matching the original stylesheet.

## State

| Piece | Role |
| --- | --- |
| `core/TinyStore.ts` | `ScalarStore` and `TinyStore`: minimal observable values |
| `config/SettingsStore.ts` | `SettingsStore<T>`: defaults, per-key validation and sanitising, storage key, listeners |
| `config/settingsMeta.ts`, `settingsRules.ts` | row metadata and the validators derived from it |
| `config/*Settings.ts` | the Gameplay, Graphics, Audio, Mouse, Keyboard, Gamepad, Touch, Vehicle, World, Profile and Flag stores |
| `config/LiveState.ts` | splash, settings-open, loading flag, autodrive, touchscreen / touch-capable, prompts, crash state |
| `input/ScreenInput.ts` | touch/on-screen input stores written by `TouchControls` and read by `VehicleInputManager` |
| `config/ProfileManager.ts` | profiles, save file (version `2.4.2`), load / save / overwrite |
| `config/WorldSettings.ts` | share code parsing and writing, world history |

## UI

Plain DOM that mirrors the original's component structure rather than its Svelte
runtime: `ConfigPanel` (WORLD / STYLE / VEHICLE and GENERATE), `SettingsMenu` (HOME,
GAMEPLAY, GRAPHICS, CONTROLS, AUDIO, PROFILE) with boolean, enum and range rows,
`SplashScreen` with the recovered content, `HUD` (including the autodrive label's
hover-revealed mode arrows), `Prompts`, `LoadBar`, `ErrorScreen`,
`UpcomingRoad`, `MouseSteerBar` and `TouchControls`. Styles are in `styles.css`,
`ui/splash.css`, `ui/configPanel.css` and `ui/settings/settings.css`.

## Asset pipeline

`Assets.ts` exposes `loadCommonAssets()` and `loadSeasonAssets(season)`. The loaders
fetch the original's assets, listed in
[assets-manifest.sha256](assets-manifest.sha256), from `public/assets` with
GLTFLoader, OBJLoader and TextureLoader and rebuild the original's material
assignments. Loading is fail-soft per component, so a partly populated
`public/assets` tree does not block the game. With no assets at all the game
still starts: every component falls back to a procedural stand-in, and the UI
loses its icons, splash images and fonts.

## Boundaries

| Layer | Rule |
| --- | --- |
| core / terrain / road | no DOM, no renderer; deterministic and unit-testable |
| vehicle / camera | three.js math only; no DOM |
| environment / ui / app | browser and rendering concerns |
| world | owns generated objects; never imports the application |

Domain modules never import `GameApplication`. The camera depends on the vehicle
interface; the vehicle depends on the terrain surface and road interfaces.

## TypeScript

`strict: true`, `noUncheckedIndexedAccess`, `noImplicitAny`, `strictNullChecks`,
`isolatedModules`, `moduleResolution: Bundler`. Array access is guarded rather than
asserted, and public interfaces are explicit. Recovered identifiers are kept in
comments next to the fields they name.

## Build and test

| Command | Effect |
| --- | --- |
| `npm run check` | `tsc -p tsconfig.json --noEmit` |
| `npm test` | Vitest: 24 files, 264 tests |
| `npm run build` | type-check + Vite production build |
| `npm run dev` | Vite at 127.0.0.1:5173 |
| `npm run preview` | static preview at 127.0.0.1:4173 |

## Instrumentation

In development builds only (`import.meta.env.DEV`), `window.__slowroads` and
`window.__SLOWROADS__.app` expose the running application for validation. They are
read-only test hooks, not a gameplay API; the production bundle sets neither.
