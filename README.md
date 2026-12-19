# slowroads.io — TypeScript reconstruction

An independent reconstruction of the observable behaviour of
[slowroads.io](https://slowroads.io/) v2.4.0, written in strict TypeScript on
Three.js r155. It is not a port of the original bundles: the architecture is
this project's own, and each recovered behaviour is cited in the source by the
original's file and line.

Three scenes (Hills, Off-World, Driftmas), four vehicle classes (Coupe, Coach,
Bike, DriftCoupe), the settings and config UI, autodrive, camera modes, audio,
and keyboard, mouse, gamepad and touch input are reconstructed. The original's
competition pages and developer preview pages are not.

## Requirements

- Node.js 18 or newer

## Quick start

```bash
npm install
npm run dev        # http://127.0.0.1:5173/
```

| Command | What it does |
| --- | --- |
| `npm run dev` | development server at http://127.0.0.1:5173/ |
| `npm run build` | type-check, then production build into `dist/` |
| `npm run preview` | serve the production build at http://127.0.0.1:4173/ |
| `npm test` | unit tests (Vitest) |
| `npm run check` | type-check only |

Click **BEGIN** on the splash. The splash also returns when the address has no
share code or when the last visit is older than five minutes.

Share codes are `#<scene><style>-<seed>@<km>`: the scene letter is `A` Hills,
`O` Off-World or `D` Driftmas (hidden until the seed `unlockdriftmas` has been
applied), and the road style is `0` Straight, `1` Casual, `2` Normal, `3`
Winding or `4` Dev. The query form `?seed=&style=&startKm=&season=&time=&weather=`
and the overrides `?viewDistance=&detail=` are also accepted.

Open `http://127.0.0.1:5173/#A2-a@2.5` for scene A, road style 2, seed `a`, starting at 2.5 km.

## Assets

`public/` holds the game's assets: the original's models, textures, audio,
fonts and images (264 files, 41 MB), which the game loads at run time. They
are the original author's work under CC BY-NC-ND 4.0.

```
public/
├── assets/        models, textures, audio
├── fonts/         Sono.ttf, Space.ttf
├── img/           splash images and UI icons
├── favicon.svg
└── apple-touch-icon.png
```

[docs/assets-manifest.sha256](docs/assets-manifest.sha256) lists the 264 files
with their SHA-256 hashes; check them with

```bash
cd public && shasum -a 256 -c ../docs/assets-manifest.sha256
```

Without these files the game still starts and drives on procedural stand-ins:
an untextured car, terrain and road, procedural vegetation, no audio, system
fonts, and missing UI icons and splash images. Keep them in place when running
`npm run build`: the production build rewrites the stylesheets' asset URLs only
for files that exist when it runs.

## Controls

| Action | Key | Action | Key |
| --- | --- | --- | --- |
| Throttle / reverse | `W` / `S` | Autodrive / mode | `F` / `G` |
| Steer | `A` / `D` | Handbrake / toggle | `Space` / `B` |
| Boost | `Shift` | Headlights | `H` |
| Reset | `R` | Sticky steer | `V` |
| Camera mode | `C` | Mute | `M` |
| Next / previous scene | `E` / `Q` | Pause | `P` |
| Speed control | `J` toggle, `I` / `K` + / −, `L` mode | Toggle UI | `U` |
| Cinecam | `T` | Debug | `F4` |

`Escape` opens and closes the settings menu. A standard gamepad and on-screen
touch buttons are also supported.

## Project layout

| Path | Contents |
| --- | --- |
| `src/` | the game: TypeScript modules and stylesheets |
| `tests/` | Vitest unit tests |
| `privacy/` | the privacy page |
| `scripts/` | analysis and comparison drivers — [scripts/README.md](scripts/README.md) |
| `docs/` | documentation — [docs/README.md](docs/README.md) |
| `site/` | the landing page and the deployment — [site/README.md](site/README.md) |

## Scope

Implemented:

- the recovered height field, tree density map, streamed tile terrain with
  road-corridor chunks, authored fields with walls, and roadside walls, signs,
  cats' eyes and bridges;
- the recovered midline generator, fine interpolation, road surface and paint;
- the three scenes: Hills (`src/world/World.ts`), Off-World (`OffWorldWorld.ts`,
  Mars / Moon / Venus, craters, rubble, dust, barrier walls) and Driftmas
  (`DriftmasWorld.ts`, snow, winter trees/grass/bushes, Driftmas walls, signs,
  bridges and snow spray);
- the four vehicle classes on the shared node and physics: Coupe, Coach, Bike
  and DriftCoupe (drift physics, forced in the Driftmas scene, unlocked for the
  TYPE row), with their models, dash screens, headlights, camera tables and
  autodrive;
- trees, imposters, grass and bushes with the recovered shaders and textures;
- sky, fog, clouds, stars, snow, time-of-day, weather and season presets;
- the WORLD / STYLE / VEHICLE panel, the settings menu with its stores and
  profiles, the splash, HUD (including the autodrive mode arrows), prompts, the
  recovered AudioManager with positional vehicle audio, world ambiance/wind
  loops and autodrive chimes;
- keyboard, gamepad, mouse and on-screen touch input, including the original's
  `#main` / `#ui-fixed` / `#ui-dynamic` UI layer, touch-control layout, HUD touch
  classes and portrait rotation of the whole UI layer.

Not implemented: the original's auxiliary routes outside the main game
(competition and developer preview pages).

## Licence

[CC BY-NC-ND 4.0](LICENSE) — the original's licence — for the whole repository,
including the reconstruction's own code. The repository contains the
original's assets but none of its source code; see [NOTICE.md](NOTICE.md).
