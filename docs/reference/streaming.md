# Streaming and the Load Scheduler

Evidence (read-only originals): `SettingsManager.a31845d6.js` (scheduler `bd`,
`LodTileTerrain` `L9`, chunk `a0`/`G1`, field manager `Gn`),
`DevMidlineGenerator.7013ef99.js` (preset tables), `conifers.26f84295.js` (Graphics
store). Reconstruction: `src/terrain/tiles/`,
`src/config/GraphicsSettings.ts`, `src/world/World.ts`, `src/app/GameApplication.ts`.

## Scheduler

`LoadQueue.ts` recovers `bd` (original lines 4581–4779).

- `addJob(load, deadline = tail.i, label, stage, blocking = false, urgent = false)`.
  Blocking jobs go to the urgent or priority lane; everything else is a FIFO
  background queue.
- A job returns `true` (done), `false` (stay at the head) or `null` (move to the back
  of the background queue).
- `updateInitialise(frameMs)` drains the urgent lane, then the priority lane, within
  17 ms per call, and reports the load finished once both are empty.
- `updateLive(dtMs, vehicleIndex)` drains urgent, then priority, then background
  within a smoothed time budget derived from the frame time. While `distribute` is
  false the background queue takes the plain `smoothDT / 2` budget (and that value
  is also assigned to the smoothed budget, so the first frames are not held back).
  `noneQueued` records that the background queue has been empty at least once
  since the last job was added.
- `reset()` clears every lane for a new world; the scene's `initLoad` sets
  `distribute` back to false.

## Terrain streaming

`TileTerrain.ts` recovers `L9`. The terrain is a grid of tiles that follows the road's
lookahead node.

Initial load, in the original's order:

1. `init()` creates the 5 × 5 tiles around the vehicle, one per call, in `(ti, tj)`
   order from −2..2 with `tj` inner. Each tile's `init()` runs `customInit()` and
   `initGeneration(doDisplay, doUpgrade = inner, blocking = inner, urgent = centre)`.
2. The terrain queues one blocking job `LodTileTerrain.load`, stages the current
   chunk, enables its update queues and advances the lookahead
   (`while (lookaheadNode.next && lookaheadNode.i < vehicleIndex + 20) update()`).

After that, per `update()` call:

- the lookahead advances one midline node;
- crossing a tile boundary spawns the new row or column of tiles, upgrades the tiles
  that became inner, downgrades the ones that became outer and retires the ones left
  behind;
- crossing a 10 m cell boundary adds that column of cells to the current chunk;
- one chunk `load0` job is queued per call with `(displayIndex, "Environment",
  priority, priority)`;
- `initUpgrade()` queues `load1` with `(upgradeIndex, "Chunk_" + id + ".load1",
  "Environment", priority)`. `load1` runs `loadNormals1` over the inner cells, then
  `loadCustom1` over all cells (trees and sprites in the Dev scene).

Tiles and chunks move through their stage / display / upgrade / downgrade / retire
queues as the vehicle index passes their schedule index. Retired tiles and chunks are
pooled and reused. Road-corridor chunks are five cells deep on each side of the road;
their cells are registered on the tiles as `overlap` so the tile vertices sink beneath
them.

A Dev tile's `genCustom0` waits for its field manager (`if (!fieldManager.ready)
return (fieldManager.load(), false)`). The field manager's `load` steps through
`checkFieldInclusions` → `loadNextField` → `finalise`, one field per call. Its `init`
queues nothing; only `reinit()` (after `checkRegenerate()` sees a new tile-index tail)
queues a background job.

## Presets

`GraphicsSettings.ts` holds the recovered `viewDistance` and `detail` tables.

| Level | tileSize | roadNodes | lod0Horizon | lod1Horizon | imposterDissolveStart | objectDespawnHorizon | bridgeLookahead | cloudAltitude | fieldMapScale | midlineIndexMargin | midlineFineHorizon | maxWallLength | heightmapMaxCached | imposterInstanceSize | treeInstanceSize |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 Low | 240 | 20 | 50 | 13 | 32 | 5 | 50 | 300 | 700 | 140 | 200 | 20 | 12 | 400 | 400 |
| 1 Medium | 480 | 25 | 80 | 16 | 48 | 10 | 90 | 300 | 800 | 160 | 300 | 25 | 16 | 1600 | 450 |
| 2 High | 840 | 30 | 100 | 19 | 64 | 15 | 160 | 400 | 1000 | 180 | 400 | 30 | 20 | 4000 | 475 |
| 3 Very high | 1500 | 35 | 120 | 22 | 96 | 15 | 200 | 500 | 1000 | 200 | 500 | 30 | 28 | 7500 | 500 |
| 4 Ultra | 2000 | 40 | 140 | 25 | 128 | 15 | 300 | 600 | 1000 | 200 | 600 | 30 | 40 | 16000 | 525 |

| Level | shadowRes | cellRes | sea res / depth / waves | trees 3D / types | bridges arches / segments | grass margin / density | fields render / treeDensity / colour / boundary |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 Low | 256 | 10 | 0.2 / no / no | no / 2 | no / 4 | 0 / 0 | no / 0 / no / no |
| 1 Medium | 512 | 16 | 0.3 / no / yes | yes / 2 | yes / 4 | 16 / 0.5 | yes / 0.7 / no / no |
| 2 High | 1024 | 20 | 0.4 / yes / yes | yes / 2 | yes / 8 | 20 / 0.65 | yes / 1 / yes / no |
| 3 Very high | 2048 | 20 | 0.5 / yes / yes | yes / 2 | yes / 8 | 24 / 0.75 | yes / 1 / yes / no |
| 4 Ultra | 2048 | 20 | 0.5 / yes / yes | yes / 2 | yes / 8 | 28 / 0.85 | yes / 1 / yes / yes |

`deriveGraphicsConstants` turns the two selections into every scene constant the
original derives (`Mp` + `df` + `cf`): fog distance, sign lookahead and retire
horizon, sea resolution, tree and imposter instance sizes, wall split margin, cloud
range, grass instance budget, dissolve and sprout distances, water defines. Each
field carries its recovered name.

The selection comes from the Graphics store, with the first-visit rule, or from
`?viewDistance=` and `?detail=` in the address.

## World lifetime

A world is one `World` (the original's scene manager). Changing the share code
(GENERATE) rebuilds it in place: the old container is disposed, a new one is created
and the scheduler is reset. The vehicle, camera, HUD and input outlive the world;
`attachVehicle` points them at the new one and the vehicle is re-posed, not
recreated — as in the original, where the vehicle singleton is added to the render
scene once and `setScene` only recreates the scene container (`vehicleManager.onSceneLoading()`
then `setVehicle(Ye.type)`, a no-op when the type is unchanged). Rebuilds are
serialised, so a second request waits for the first to finish. A style change
(season / time / weather) does not rebuild anything: it re-lights the scene, installs
a new fog object, rewrites the palette uniforms and swaps the season's maps once
they have loaded.

The ticker drives both phases, in the original's order:

- the scene's first blocking job is the game's `onSceneReady` (camera init, the
  loading flag cleared, the odometer started); from then on the game's update is
  the live one, while the scene still runs its load update;
- the draw, the key unlock, the HUD and the vehicle update start when the blocking
  lanes are empty (progress 1);
- the scene's own live update (generator, terrain, road surface, walls, cats-eyes)
  starts only once the background queue has been empty once, and sets `distribute`;
- the queue is stepped after the draw, on frames whose update was the live one;
- `SceneHasLoaded` (the last blocking job) gates the roadside streams, and
  `visibilityFactor` (0.6 four nodes into tree shadow on both sides) scales the
  tiles' LOD 1 radius.
