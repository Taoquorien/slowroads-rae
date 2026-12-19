# Driftmas Scene

Scene index 2 (`SceneId.Driftmas`, share-code letter `D`), unlocked by the seed
`unlockdriftmas` or the `enableDriftmasScene` key. It is reached with
`#D<style>-<seed>[@<km>]` or `?scene=driftmas` once unlocked. This report records
the evidence for the Driftmas scene and what the reconstruction implements from it.

## Where the original keeps it

| Part | Original |
| --- | --- |
| Scene class `Ed extends b9` | `SettingsManager.a31845d6.js:33690-34562` |
| Scene constants and helpers | `DriftmasMidlineGenerator.13fc1bad.js:5314-6100` |
| Terrain shader and materials | `DriftmasMidlineGenerator.13fc1bad.js:91-5312` |
| Heightmap `cn extends Ja` | `DriftmasMidlineGenerator.13fc1bad.js:6100-6623` |
| Perlin map `vn` | `DriftmasMidlineGenerator.13fc1bad.js:6628-6706` |
| Tree arrangement data and `xn` | `DriftmasMidlineGenerator.13fc1bad.js:6706-6951` |
| Midline generator `jn extends $a` | `DriftmasMidlineGenerator.13fc1bad.js:6962-7085` |
| Driftmas vehicle `ua extends Ke`, visual `ft` | `DevMidlineGenerator.7013ef99.js:11694-13543`, `13562-13727` |

The scene is scene index 2 (`Pd`, `DevMidlineGenerator.7013ef99.js:5432`), is
unlocked by the seed `unlockdriftmas` (`nodes/3.da2ad8c8.js:10663`) and by the
`enableDriftmasScene` localStorage key, which the scene itself sets when it is
built (`SettingsManager.a31845d6.js:33767`).

## Names the scene class uses from the Driftmas chunk

`SettingsManager` imports them at lines 249-389; the chunk exports them at
7086-7228.

| Scene name | Chunk name | Meaning |
| --- | --- | --- |
| `K6` | `cn` | heightmap class |
| `ke` | `on` | loads the bundled scene config (`Fa`) |
| `q6` | `nn` | road-width setter |
| `ba` | `jn` | midline generator class |
| `Ca` | `be` | midline config |
| `Na`, `Da` | `dt`, `ct` | snow offset, snow margin |
| `J6` | `Ra` | midline index margin |
| `t7` | `Oe` | cats-eyes enabled |
| `La` | `Xo` | roadside object library (verge marker, Driftmas marker) |
| `Ue` | `l` | terrain material |
| `Ta`, `Ra` | `Bt`, `I` | road nodes, road material |
| `Ea`, `Oa`, `ka` | `co`, `he`, `oe` | cell size, cell resolution, LOD 1 horizon |
| `e7` | `dn` | road-blended height |
| `Ua` | `at` | midline fine horizon |
| `_a`, `Ha`, `i7`, `Ga`, `Fa`, `Ba`, `ja`, `Pa` | `Vt`, `Xt`, `Zt`, `Yt`, `uo`, `mo`, `vo`, `de` | ground friction and surface constants |
| `Za`, `Xa`, `Wa`, `Va` | `ta`, `aa`, `Ao`, `Do` | water colours and constants |
| `Ya` | `nt` | tree type count |
| `s7` | `Na` | snowfall config |
| `a7` | `Se` | exponential fog flag |
| `$a` | `Wt` | LOD 0 horizon |
| `Qa` | `Ae` | single-track road flag |
| `l5` | `ha` | water present (not frozen) |
| `Ka`, `qa` | `ho`, `po` | water ground constants |
| `Ja` | `Bn` | scene init function |

## What the reconstruction implements

| Reconstruction file | Recovers |
| --- | --- |
| `src/config/DriftmasConfig.ts` | scene constants, `ke` config loader (`Fa`), road/snow blend helpers, snow and water constants |
| `src/config/DriftmasStyle.ts`, `src/world/driftmas/styleTable.ts`, `DriftmasStyle.ts` | per-style winter look table and live style store |
| `src/terrain/DriftmasHeightmap.ts` | `cn`: tiling peaks, shared peak cache, low-ground road steering |
| `src/terrain/DriftmasTreeDistribution.ts` | `xn`: 192 arrangements, valley filling, clumps of up to three conifers |
| `src/road/DriftmasRoadPath.ts`, `DriftmasRoadSegment.ts` | `jn`: 3.9 m single-width road, bank annotation, bridge weight, shadows, fine samples |
| `src/terrain/tiles/DriftmasTileTerrain.ts`, `DriftmasTile.ts`, `DriftmasChunk.ts` | Driftmas tile pipeline, snow depth, corridor blend, LOD upgrades |
| `src/terrain/DriftmasTreeDistribution.ts`, `src/world/driftmas/DriftmasBushManager.ts`, `DriftmasGrassManager.ts`, `DriftmasBushModel.ts`, `assets.ts` | winter conifers, snow-covered bushes, frozen grass, asset set |
| `src/world/driftmas/materials/`, `shaders/` | terrain, road, tree, grass, bush, imposter, sea, sky/clouds, signs, walls, snow-spray shaders and materials from `DriftmasMidlineGenerator.13fc1bad.js:91-5312` |
| `src/road/driftmas/DriftmasBridgeController.ts`, `DriftmasParapetSegment.ts`, `DriftmasDrystoneSegment.ts`, `DriftmasFenceSegment.ts`, `DriftmasWallConfig.ts`, `DriftmasWallContext.ts`, `DriftmasWallGenerators.ts` | bridge and wall systems of the scene |
| `src/road/driftmas/DriftmasRoadsideLibrary.ts`, `DriftmasSignController.ts`, `SnowSpray.ts` | roadside markers, signs and chevrons, snow spray |
| `src/road/CatsEyesController.ts` | cats' eyes flag used by the scene |
| `src/world/DriftmasSurface.ts` | snow on road and verges, ploughed snow factor 0.95, ice or clamped water below the water line, wall distances |
| `src/world/DriftmasWorld.ts` | scene `Ed`: load, terrain, walls, snow, stars, lights, fog, cats' eyes, signs, audio loops, live style updates |
| `src/ui/ConfigPanel.ts` | Driftmas gate in the WORLD tab (seed unlock check, scene option) |

Details that came out of the matched-capture comparison (2026-12-17):

- The Driftmas billboard mesh `ae` (`SettingsManager.a31845d6.js:19131-19250`)
  is the Dev/Hills mesh `se` with a **10 m** proto quad (`o5 = 10`,
  `DriftmasMidlineGenerator.13fc1bad.js:5376`) instead of 11 m (`e5 = 11`); the
  reconstruction's `DriftmasTreeImposterMesh`
  (`src/terrain/vegetation/ImposterManager.ts`) carries that geometry. The
  pooled manager label `"tree"` and its `O8 = -0.3` y-offset are shared.
- The grass and bush stream `o8 = new f0(w0.seed, 251)`
  (`SettingsManager.a31845d6.js:20004`) is a module-level singleton seeded
  from the World store's random default, so Driftmas vegetation is scattered
  from a new random seed on every page load, as in the Hills scene. The
  reconstruction mirrors it with the module-level `spriteRand` in
  `src/world/DriftmasWorld.ts`.
- The scene reads its own graphics preset tables `K.graphics`
  (`DriftmasMidlineGenerator.13fc1bad.js:824-955`, derived by `rn` 5466-5508):
  every detail level uses 24 cell subdivisions, the grass densities are
  0 / 0.2 / 0.3 / 0.4 / 0.4 and the imposter instance sizes 800–25000.
  `DRIFTMAS_GRAPHICS_PRESETS` in `src/config/GraphicsSettings.ts` holds them and
  `DriftmasWorld` derives its constants from them.
- The Driftmas road material (a Lambert material) reads `cameraPosition`; three
  r155 does not upload that uniform to Lambert materials, so the scene feeds its
  own `driftmasCameraPosition` updated from the camera before each draw
  (`src/world/driftmas/materials/shared.ts`).

Both builds log the same `texSubImage2D` warning in this scene.

The Driftmas vehicle (DriftCoupe) and its seat in the TYPE row are described in
[vehicle](vehicle.md); the scene forces it (`Le.scene == 2`).

## Tests

- `tests/driftmas.test.ts` (25): heightmap peaks/determinism/cache, tree
  arrangements and valley distribution, config constants and corridor blend,
  style resolution, road path/segment, surface friction and snow rules.
- `tests/driftmas-roadside.test.ts` (52): parapet, drystone and fence segments,
  wall generators, sign controller (single/double bends, climbs, chevrons) and
  the bridge controller.
- `tests/drift.test.ts` (21): the drift physics, snow response and model.

