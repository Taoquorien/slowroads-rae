# Off-World Scene

The Off-World scene is scene index 1 (`SceneId.OffWorld`, share-code letter `O`,
LOCATION `OFF-WORLD`): three locations (`mars`, `moon`, `venus`), each with a day
and a night look, five road styles and road widths 3.3 / 4.1 / 5 m. It is
selected with `#O<style>-<seed>[@<km>]` or `?scene=offworld`.

## Where the original keeps it

| Part | Original |
| --- | --- |
| Scene class `Rd` | `SettingsManager.a31845d6.js:18707-19128` |
| Configuration, loaders, corridor blend `x9` | `SettingsManager.a31845d6.js:17397-17595` |
| Style table `C4` (styles, road styles, graphics presets) | `SettingsManager.a31845d6.js:16962-17380` |
| Heightmap `q7 extends Fs` (on base `Rf`) | `SettingsManager.a31845d6.js:17764-18108`, `DevMidlineGenerator.7013ef99.js:21338-21546` |
| Midline generator `th extends R8` | `SettingsManager.a31845d6.js:16154-16183` |
| Terrain shaders and materials | `SettingsManager.a31845d6.js:16183-16905` |
| Terrain factory `new L9({ chunkClass: c9 })` | `SettingsManager.a31845d6.js:18970-18995` |
| Corridor chunk `w1 extends G1` (road UV, rubble scatter) | `SettingsManager.a31845d6.js:18128-18198` (+ state 18109-18127) |
| Rubble instance `L0` (`F3`) and sprite manager `F2` | `SettingsManager.a31845d6.js:18053-18109` (bases `we`/`Ae` 10945-11090) |
| Wall config | `SettingsManager.a31845d6.js:18199-18464` |
| Dust spray `mo` and its shaders | `SettingsManager.a31845d6.js:18467-18706` |
| Surface (`getGroundState`, `getRoadsideHeight`) | `SettingsManager.a31845d6.js:19046-19089` |

## What the reconstruction implements

| Reconstruction file | Recovers |
| --- | --- |
| `src/config/OffWorldConfig.ts` | loaders (`li` graphics, `ui` road style, `p9` road width, `gi` aesthetic style), `x9` corridor blend, blend curves |
| `src/world/offworld/styleTable.ts` | `C4`: locations × day/night style blocks, five road styles, graphics presets, friction and audio constants (bundle quirks kept, e.g. `craterlayers` spelling) |
| `src/terrain/OffWorldHeightmap.ts` | `q7`: tiling gradient noise, crater layers with central peaks, cache/prune rules including the crater-cache key quirk |
| `src/road/OffWorldRoadPath.ts` | `th`: corridor blend per tail node, bank annotation (0.6 × heading change) |
| `src/terrain/tiles/OffWorldTileTerrain.ts`, `OffWorldChunk.ts` | terrain pipeline, `roadUv`, rubble scatter stream, rock-model wait (`geoHasLoaded`), upgrade refresh |
| `src/world/offworld/OffWorldRubble.ts` | `L0` rock tiers and `F2` manager (three `InstancedMesh` tiers, one shared rock OBJ) |
| `src/world/offworld/OffWorldMaterials.ts`, `materials/`, `shaders/` | terrain, sky/clouds, dust spray shaders and shared textures (recovered as text from the bundle) |
| `src/road/offworld/OffWorldDustSpray.ts` | `mo`: 1000-sprite ring buffer, 0.15 m spawn step, per-wheel contact puffs |
| `src/road/offworld/OffWorldWall.ts` | barrier wall configuration and generators |
| `src/world/OffWorldSurface.ts` | ground interface: corridor blend height, road width/friction/bounce/surface, wall distances |
| `src/world/OffWorldWorld.ts` | scene `Rd`: load, terrain, walls, rubble, dust, sky/fog, lights, stars, audio loops, live style updates |
| `src/environment/StyleSettings.ts` | Off-World style store (`location`, `time`) and live config |
| `src/ui/ConfigPanel.ts` | STYLE tab rows for location and time in the Off-World scene |

The off-world assets are under `public/assets/offworld/` (24 files: Mars / Moon /
Venus sky maps, surface, regolith, shale, cliff, rock and rubble textures,
`rock.94cc093e.obj`, barrier textures, `snow_spray.03bb4bca.webp` shared with the
dust spray, ambient and wind audio).

## Deliberate conventions kept from the original

- `q7`'s config drops `spiralise`, so `setLayers` is a no-op unless forced; the
  tile cache is keyed `tx + 100`, the crater cache by raw tile coordinates, so
  crater pruning never matches its own tile.
- The per-style `craterlayers` key never takes effect because `q7` reads
  `craterLayers`; the default of 2 layers is always used.
- Chunks wait for the shared rock model before finishing the LOD 1 upgrade.
- The dust spray's live-style listener is never removed, and `reset` clears
  positions but not birth times or per-wheel distance trackers.
- The generator `th` gives the head node no corridor blend (the Hills generator
  does: `I.head.blend || (I.head.blend = 0)`), and `x9` interpolates the segment's
  two blends with no default (`SettingsManager.a31845d6.js:17554-17555`). For the
  segment that starts at the head the interpolation is NaN, so `rm` is NaN, the
  corridor test fails and the terrain height is returned untouched: over the first
  10 m span and behind the head the road is painted on the plain terrain, with no
  road profile, bump or bank. `getRoadBlendedHeight` in `src/config/OffWorldConfig.ts`
  keeps that arithmetic.

- The scratch object the rock matrices are composed in uses XZY rotation order
  (`X4.rotation.order = "XZY"`, `SettingsManager.a31845d6.js:10943-10945`);
  `rockObject` in `src/world/offworld/OffWorldRubble.ts` sets it.
- The rubble sprite manager updates only its current instance
  (`update() { this.curInstance.update(); }`), so a partial instance shows its
  rocks only after a chunk `upgrade()` → `customUpgrade()` → `F2.update()`.
- Each star's direction comes from `Vector3.randomDirection()`
  (`SettingsManager.a31845d6.js:10658`), which draws from `Math.random()`; only
  the glow values come from the seeded stream (`S7 = new f0("stars", 101)`).
  The star field is therefore placed at random on every load.

## Tests

`tests/offworld.test.ts` (25): heightmap gradients, hand-computed heights,
determinism and continuity across tiles, crater caches and curvature, road
generator start circle/continuity/bank/corridor blend, the corridor blend on the
head segment and on the segments that follow, chunk rubble scatter order
and filters, road UVs, rubble upgrade, and the Off-World chunk pipeline.
