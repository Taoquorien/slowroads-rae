# Terrain, Fields and Vegetation

Evidence (read-only originals): `HillsHeightmap.1d759caa.js` (the heightmap class,
exported as `H`); `SettingsManager.a31845d6.js` (tile terrain `L9`, road-corridor
chunk `a0`/`G1`, field manager `Gn`, tree distribution `Un`, sprite placement in
class `I0`); `DevMidlineGenerator.7013ef99.js` (bush and grass materials, shader
chunks). Reconstruction: `src/terrain/`.

## Height field

`HeightField.ts` is a port of the recovered heightmap class: layered value noise on
3000 m tiles with radial smooth interpolation.

- Base configuration `HILLS_HEIGHTMAP` (the style-0 values): scale 80, offset 90,
  resolution 5, upresFactor 2, depth 4, depthHeightFactor 0.7, layerResolutions
  [3, 21, 17, 31], squared, temper (base 50, below 400, min 0), tileScaleRandom 0.3,
  maxCached 32. Every road style overrides part of it (`config/RoadStyles.ts`).
- Tile `(tx, tz)` seeds Alea with `` `${seed}#${layerIndex}#${tx}#${tz}` `` and draws
  `tileScale = 1 + rand * tileScaleRandom - tileScaleRandom / 2`.
- Per layer with resolution `r`: `amplitude = (5 / r) * depthHeightFactor`
  (`depthHeightFactor *= 0.7` after each layer); lattice height `h ∈ [-1, 1]` shaped
  by the squared curve (`h < 0: h *= -h (1 + h) 4`, `h ≥ 0: h *= h (1 - h) 4`);
  `y = h * amplitude * scale * tileScale`; lattice position `((i + 0.5) / r, (j + 0.5) / r)`,
  influence radius `1 / r`.
- Sampling: the four lattice points around the sample each contribute
  `smootherLerp(d² / r²) * y`; layers above the first are tempered by
  `clamp((heightSoFar + offset + temperBase) / temperBelow, temperMin, 1)`; the result
  is `height + offset`.
- `getCurvature(x, z)` = (average of the four ±5 m samples − centre) × 0.005.
- Cache: `Map` keyed by layer pair and `tx + 100`, `tz + 100`, pruned by access count.
- `setLayers([a, b])` switches the head-side layer pair. `HeightmapLayerState` is the
  shared state (recovered `tt`) that the road generator and the tree density map
  subscribe to.

## Tree density map

`TreeDistribution.ts` recovers `Un`: a second height field (`TREEMAP_REGULAR`: scale
0.5, offset 2.6, layerResolutions [3, 11, 5, 17, 29], squared, depthHeightFactor 2,
temper off, tileScaleRandom 0.5, maxCached 16), a gradient-noise type field and a
value-noise variant field.

- `densityAt = (1 - clamp(map.getXZ, 0, 1)) * (0.5 + min(0.5, detail / 5))`
- `shadowDensityAt = d > 0.05 ? min(1, d * 1.5 + 0.3) : 0` — the `tm` value the
  sprites, road nodes and fields read.
- Per 10 m cell: clump count from the density (doubled for conifers at detail > 0),
  arrangement index from the `slowroads` streams, the recovered offset table `u7`
  (8 × 4), rotation/scale table `g7` (4 × 4) and variant tables `bn` / `cn`.
- Visibility rules for streamed cells: height ≥ 2 m, road clearance 1.8 m, flatness
  ≥ 0.7.

## Streamed terrain

| File | Recovered | Role |
| --- | --- | --- |
| `tiles/TileTerrain.ts` | `L9` (`LodTileTerrain`) | tile grid that follows the road's lookahead node |
| `tiles/TerrainTile.ts` | tile | LOD 0 / LOD 1 grid, sea grid, custom attributes |
| `tiles/TerrainChunk.ts` | `a0` / `G1` | road-corridor chunk of 10 m cells |
| `tiles/TerrainCell.ts` | cell | one 10 m cell and its tree / sprite bookkeeping |
| `tiles/TileGeometry.ts` | shared geometry | index buffers reused by tiles and chunks |
| `tiles/DevTile.ts`, `tiles/DevChunk.ts` | Dev scene subclasses | tree density, field colour, road proximity, trees, sprites |
| `tiles/TerrainShared.ts` | `L9` constructor | every derived constant as one immutable config |
| `tiles/LoadQueue.ts` | `bd` | the job scheduler (see [streaming](streaming.md)) |

Derived constants (`Z` = tile size, `t = Z / 10`): LOD 0 quads per tile edge
`round(Z / cellSize)`, LOD 1 quads `2 ×` that, chunk cell edge `cellSize / 2` (10 m),
subdivisions per cell `cellRes`, chunk vertex spacing `cellSize / 2 / cellRes`, cells
per chunk `min(100, 20 + t)`, display lead `max(40, sqrt(Z) * 4)`, upgrade lead
`lod1Horizon`, downgrade lead `min(-6, -0.4 * lod1Horizon)`, retire lead
`min(-12, -0.4 * displayLead)`, road width `roadWidth || 3`. The recovered name of
each constant is kept next to its field.

A chunk holds up to `p2` cells in a five-cell band around the road. All cells share
one vertex buffer laid out as `[inner LOD 0 | outer LOD 0 | inner LOD 1]`, so one draw
call renders outer cells at LOD 0 and inner cells at LOD 1. `load0` generates
positions (road-blended, fine road lookups), LOD 0 normals and the custom attributes;
`load1` refines the inner cells' normals at full stride, and in `DevChunk` also places
the trees and sprites. Both run as scheduler jobs, a few rows per call.

Tile lifecycle: Dead → Staging → Staged → Live → Retired → Repooling. Chunk
lifecycle: Pending → Staging → Live → Upgrading → Upgraded → Downgraded → Retired.
Retired tiles and chunks go to pools and are reused.

Ground rendering: `TerrainMaterial.ts` / `TerrainShader.ts` (the recovered ground
shader chunks), `SeaMaterial.ts` (per-tile sea grid), `TerrainSurface.ts` (the single
height / normal query the vehicle, road and vegetation share) and
`road/RoadCorridor.ts` (recovered `_p`, the blend toward road height).

## Fields

`fields/FieldManager.ts` recovers `Gn`. One manager belongs to one Dev tile. It draws
the walls of the authored fields whose centre lies inside the tile, paints the field
colour into the tile's `fieldCol` attribute, and flags the road nodes it runs beside
with `dswl` / `dswr` so the roadside wall generator can continue the field wall along
the road. Work is spread over three stages (`checkFieldInclusions` → `loadNextField`
→ `finalise`) that the tile's `genCustom0` steps through, one field per call.

- `fields/FieldLayout.ts`: the authored field polygons on 1000 m field tiles.
- `fields/FieldTileStore.ts`: which fields belong to which terrain tile.
- `fields/FieldWallMaterial.ts`: wall section constants (top half 0.16, base half
  0.38, sink 0.2, height 1.1) and the material.
- Inclusion thresholds: node clearance 15 m, field tree offset 2 m, wall verge 2 m,
  cross slope ≤ 2, node heights 15–220 m, grade ≤ 0.7, inclusion score ≥ 0.5, tree
  cover ≤ 0.15.
- Shared state (`FieldWorld`): layout, tile store, inclusion noise and the cyclic
  random streams (`x3` seed/251, `rot` 31/2π, `scale` 41/0.8/−0.7, `type` 51,
  `var` 39/4, `placement` 101, `offset` 41/1.8/0.9, `treeDensity`). They are
  singletons in the original too, advanced in generation order. `x3` takes the
  World store's seed as it stands when the module is evaluated — the store's random
  default, because the share code is loaded afterwards — so the far stream starts
  from a new seed on every page load.

The reconstruction's field layout, road-overlap detection, wall loop, roadside tree
loop and inclusion test were compared line by line with the original and match.

## Vegetation

| File | Role |
| --- | --- |
| `vegetation/TreeManager.ts` | 3D trees for streamed chunk cells (instanced, pooled) |
| `vegetation/ImposterManager.ts` | billboard imposters for the whole tile grid |
| `vegetation/SpriteManager.ts` | grass and bush instances (`addGrass` / `addBush`) |
| `vegetation/TreeShader.ts`, `TreeShaderType1.ts`, `TreeImposterShader.ts`, `GrassShader.ts`, `BushShader.ts` | the recovered shader chunks |
| `vegetation/TreeMaterial.ts`, `TreeImposterMaterial.ts`, `GrassMaterial.ts`, `BushMaterial.ts` | materials built from the recovered uniforms and textures |

Sprite placement (`DevChunk.loadCustom1`, original `I0`, `SettingsManager` 11295–11660):

- Streams: `x3` (the field world's `far` stream, period 251, shared with the field
  manager's roadside trees and never reset), `posRand`, `rotRand`, `scaleRand`,
  `grassScaleRand` (`"slowroads"`, 101 values, range 0.4, offset −0.8), `slopeRand`,
  `sinkRand`, the grass thinning stream `C7` (default seed `"a"`, 101 values),
  `bushPerlin = ValueNoise(3, 9)`.
- A vertex is skipped when `rp < 0.1` (on the carriageway), `-1.6 < rp < -0.5`,
  its height `wy < 1.5`, or `norm.y + slopeRand.next() < 0.7`.
- Gorse country (`tm < 0.1 && rp > 1.5 && wy > 100`) uses two `bushPerlin` samples and
  one extra `x3` draw for the sink.
- Otherwise the bush probability comes from the wall strip, the forest (`tm * 0.65`)
  or open ground (`0.4` scaled by height and `bushPerlin`); it is squared, then scaled
  by road proximity (`rp < 1`, `rp > 2`).
- Every surviving vertex consumes one `x3` draw for the bush test. A bush then takes
  `posRand` ×2, `rotRand`; otherwise the grass test takes a second `x3` draw unless
  `rp > margin`, and a grass tuft takes `grassScaleRand`, two `C7` draws, `sinkRand`,
  `posRand` ×2 and `rotRand`.

`x3` has period 251, so one differing draw anywhere in a chunk changes every later
placement in that chunk. Its seed is the random default of the World store (see
above), so the sprite placement differs between page loads in the original as in the
reconstruction.

## Verification

- `tests/heightfield.test.ts` (5): recovered tile layout, determinism, finite and
  continuous heights, 3000 m seams, `smootherLerp` endpoints.
- `tests/vegetation.test.ts` (7): arrangement decoding, imposter LOD bucket, stream
  rebuild for the vertex spacing, instance fill / cycle / retire, bush queue.
- `tests/world.test.ts` (4): 5 × 5 staging, road height on the carriageway, streaming
  and recycling, teardown.
- `tests/walls.test.ts` (11): wall generators, segments, pools, field flags.
