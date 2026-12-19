# Road Generation and Roadside Objects

Evidence (read-only originals): `DevMidlineGenerator.7013ef99.js` (midline generator
`DA`, segment builder `Pe`, paint material `cm`, wall generators, signs, bridges),
`SettingsManager.a31845d6.js` (marking hysteresis, per-style marking thresholds),
`conifers.26f84295.js` (Gameplay store), `nodes/3.da2ad8c8.js` (vehicle progress).
Reconstruction: `src/road/`, `src/config/RoadStyles.ts`.

## Styles

`RoadStyles.ts` translates the five `bH.roadStyle` entries field for field.
`halfWidth` is the recovered `width` used as-is: the ribbon offsets each node by
± width along its normal, and a width below 2.25 selects the single-track road
textures.

| # | Label | Width | feelDist | maxGrad | maxTurnDelta | smoothFactor | roadSink | minFineSegs | Heightmap: scale / offset / layers / depth factor / temper |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Straight | 1.8 | 10 | 0.20 | 0.25 | 0.7 | 0.2 | 4 | 80 / 90 / [3, 21, 17, 31] / 0.7 / below 400, min 0 |
| 1 | Rolling | 4 | 30 | 0.16 | 0.10 | 0.5 | 0.2 | 3 | 110 / 110 / [3, 9, 17] / 0.8 / min 0.2 |
| 2 | Regular | 3.2 | 10 | 0.14 | 0.25 | 0.7 | 0.2 | 2 | 75 / 105 / [3, 11, 5, 27] / 1 / below 250, min 0.7 |
| 3 | Mountain | 1.8 | 10 | 0.12 | 0.20 | 0.75 | 0.4 | 2 | 60 / 100 / [3, 9, 13, 27, 31] / 1.25 / below 500, min 0.5 |
| 4 | Wide | 20 | 10 | 0.15 | 0.40 | 0.9 | 0.4 | 2 | 0 / 150 / [2, 3, 5] / 1.1 / min 0.75 |

Straight and Wide are `isStraight` and turn `spiralise` off; styles 1–3 inherit the
heightmap class default `spiralise: true`. `tileScaleRandom` is 0.3 / 0.35 / 0.5 /
0.25 / 0.25. The default style is Regular (index 2); `resolveRoadStyle` accepts a
name or an index.

Only the first four can be selected, as in the original: the share-code parser
accepts 0–4, but the World store's sanitise folds the value into the four
labels (`roadStyle %= 4`, `DevMidlineGenerator.7013ef99.js:5520`), and the
settings panel steps the style through the same sanitise
(`nodes/3.da2ad8c8.js:10627-10629`). A share code `#A4-…` is therefore the
Straight road in both builds, and no generated road uses the Wide entry.

The other road fields come from `NORMAL_ROAD_CONFIG` (`RoadPath.ts`): node spacing
10 m, feel angle 0.463, min elevation 2, start elevation 10–180, generation radius
9000 (margin 4000, min 5000), min fine segments 2, fine horizon 400, smoothing
strength 1, bridges 3–35 nodes, restart margin 200.

## Road width setting

The Gameplay `roadWidth` setting (recovered `Rp`, `DevMidlineGenerator:21871-21886`)
overrides the style width: AUTO uses the style's own width, NARROW 1.8, REGULAR 3.2,
WIDE 4 (`_i = [3.2, 1.8, 3.2, 4]`, `it = l == AUTO ? As : _i[l]`).
`deriveRoadWidthConstants` derives `ms = it < 2.25` (narrow: the other barrier
constants, barriers disabled), the wall distance `it + 2`, half the width, the
corridor blend margin `20 - it` and the barrier thresholds.

## Midline

`RoadPath.ts` is a line-by-line port of the recovered generator `DA` (v2.4.0). The
original builds a doubly linked list of midline nodes every `nodeSpacing` (10 m); the
port keeps the same control flow, including the parts that look odd:

- **Start** (`makeHeadNode`): a candidate on the circle of radius `genRadius`, up to
  200 attempts for an elevation inside `minStartElev..maxStartElev`.
- **Extension** (`extendMidline`): each node is steered by terrain feel samples
  (`feelDist`, `feelAng`), a spiral target direction, four turn trackers that force
  the route to keep curving, anti-target overflow handling and bridge tests. Nodes
  carry `da` (turn), `t` (the clamped turn ratio), `g` / `gf` (lateral and
  longitudinal gradients) and an optional `o` (overflow).
- **Heightmap layers** (`checkUpdateHeadHeightmap`, `checkUpdateTailHeightmap`): the
  generator's private heightmap keeps 8 tiles cached and switches its layer pair at
  each end of the route.
- **Smoothing** (`smoothHeight`, `smoothCurves`, `applyBlend`): the trailing window
  that shifts node heights and curves.
- **Bridges** (`testForBridge`, `checkBridgeQuality`, `improveBridgeStartNode`,
  `resetBridgeState`): a span over water with a revert when the landing is poor.
- **Restart** (`restartGeneration`) when the route leaves the generation radius.
- **Fine nodes** (`fineSegs`, `extendFine`, `makeFineNode`): centripetal Catmull-Rom
  samples of each midline segment (`Pi` = prev / cur / next / nextnext, sampled at
  `1/3 + 1/3 * k/segs`).
- **Node shadows** (`applyNodeShadows`): the fake tree-shadow values the terrain
  chunks blend near the road.
- **Vehicle progress** (`update`): advances `vehicleIndex` / `vehicleNode` and raises
  the "turn back" / "ever onward" prompts at the recovered thresholds (20 m and
  120 m off the road).

Pruning (2026-12-19): the two public lists are views of the live chain and start
at its head, as in the original. `midNodes` holds the midline nodes from the head
to the tail and `fineNodes` the fine samples from the head to the fine tail; a node
that falls behind the head is dropped from both lists, and the road keeps no other
reference to it; other systems may still point at it, as in the original.
`RoadNode.index` and `RoadNode.midIndex` count from the first node of
the road and do not move when the head does, so the vehicle's hint and
`fineIndexOfMid` stay valid.

Start pose, load and pruning (2026-12-18):

- **Start pose** (`getNextStartingPose`): the head node is index −5. With
  `spiralise` it sits at `x = 0`, `z = targetRadius + offset`, where the offset
  alternates by `restartMargin` (200 m) with each restart; without it (Straight and
  Wide) it is a random point within `restartMargin` of the origin. That point comes
  from `new Alea(`${cfg.seed}${generationCount}`)` — the midline config's own seed
  (1 for every style that carries none) and the generation count, not the world
  seed.
- **Load** (`load`): one `update()` per call while the tail is short of
  `startNode + 2500` nodes; the vehicle node is walked forward while the tail is
  more than 1900 nodes ahead of it, and put on `startNode` when the tail arrives.
  Three 2 s windows in which the tail advanced by fewer than 50 nodes raise
  `RoadGenerationError`.
- **Generation and pruning** (`update`): the midline is extended while the tail is
  less than 2500 nodes ahead of the vehicle; the head moves on by one node once it
  trails the tail by more than 2500 + 20 nodes (`es + Pp`), and the span that starts
  at the old head is dropped from both lists; one fine span is built per call while
  the fine tail is inside the fine horizon.
- **Share codes**: the style index in a share code is taken modulo the four road
  style labels by the World store, so `#A4-…` is the Straight style (index 0) in
  both builds.

## Lookups and index

| File | Recovered | Role |
| --- | --- | --- |
| `RoadNode.ts` | node | mid and fine node fields |
| `RoadLookups.ts` | `Q` and friends | `fineLookup` / `coarseLookup` (closest node, distance, side), `sideOfNode`, `closestOnSegment` |
| `TileIndex.ts` | `U1` | per-tile midline index segments and the closest-node scan |
| `RoadCorridor.ts` | `_p` | the blend of natural terrain toward road height |
| `RoadSegment.ts`, `RoadMesh.ts` | `Qr` | pooled road surface segments |

Conventions: `a = atan2(dz, dx)`, `n = (-dz, dx)`, the road surface is `d < g0` from the
centreline, and `s = 1` on the left side.

## Paint

`RoadMarkings.ts` ports the recovered marking state machine onto the 10 m mid nodes.
A trailing window of `markingsMargin` nodes accumulates turn, lateral gradient,
crest crossing and tree-shadow coverage; two hysteresis branches write the solid-line
flags, prepend up to half a window of solid line before a trigger, and mark the merge
arrows three nodes before a solid run starts. Fine vertices inherit their mid node's
flags. `RoadMaterial.ts` / `RoadShader.ts` mix the recovered paint maps per vertex.

| Style | `solidLineThreshold` | `solidLineCrestThreshold` | `markingsMargin` |
| --- | --- | --- | --- |
| Straight | 0.10 | -0.02 | 12 |
| Rolling | 0.08 | -0.30 | 8 |
| Regular | 0.08 | -0.50 | 6 |
| Mountain | 0.18 | -0.50 | 5 |
| Wide | 0.18 | -0.50 | 5 |

## Roadside objects

| File | Role |
| --- | --- |
| `walls/WallController.ts`, `walls/WallGenerators.ts` | bridge parapets, sea walls, barriers, drystone walls along the road |
| `walls/WallTypes.ts`, `walls/WallConfig.ts` | wall constants (max length 30, min barrier 3, min gap 4, sea-wall elevations), segment and generator base classes |
| `walls/DrystoneSegment.ts`, `ParapetSegment.ts`, `FenceSegment.ts`, `BarrierSegment.ts` | the segment meshes, pooled |
| `walls/RoadsideObjects.ts` | verge markers at the free ends of wall runs |
| `signs/SignController.ts` | sign proto geometry, variants, placement and retirement |
| `CatsEyesController.ts` | cats' eyes |
| `BridgeController.ts` | bridge decks and rails |

The sign proto geometry follows the recovered constants: faces span y = 1.8 … 2.5,
the post reaches the middle of the faces (y = 2.15) with its front edge 0.01 m behind
them (z = 0.03 against the faces' z = 0.04), and the post bottom is at y = −0.2.

## Verification

- `tests/road.test.ts` (6): 10 m mid spacing, per-node turn bounds, fine
  interpolation, nearest-node lookup, continuity (no node-to-node zigzag), extension.
- `tests/styles.test.ts` (5): the five entries, name / index resolution, straight
  styles without heading drift, flat Wide profile, `roadSink`.
- `tests/walls.test.ts` (11): each generator and segment, verge markers, pooled
  retirement, parapet runs along a deck, sea walls, barriers / fences, field flags.
