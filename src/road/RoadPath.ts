import { Vector3 } from "three";
import { debugLog } from "../config/DebugLog";
import { currentWorldCodeWithDistance, randomSeed, worldSettings } from "../config/WorldSettings";
import { Alea } from "../core/Random";
import { HeightField } from "../terrain/HeightField";
import { HeightmapLayerState } from "../terrain/HeightmapLayerState";
import type { HeightmapLayers } from "../terrain/HeightmapLayerState";
import { GradientNoise } from "../terrain/PerlinNoise";
import { coarseLookup, createCoarseLookup } from "./RoadLookups";
import { RoadMarkings } from "./RoadMarkings";
import { RoadNode } from "./RoadNode";

export { RoadNode } from "./RoadNode";

/**
 * Centreline generation — a line-by-line port of the recovered midline
 * generator (`DevMidlineGenerator` class `DA`, v2.4.0).
 *
 * The original builds a doubly linked list of midline nodes every
 * `nodeSpacing` (10 m), steered by terrain feel samples (`feelDist`,
 * `feelAng`), a spiral target direction, turn trackers that force the route to
 * keep curving, anti-target overflow handling and bridges over water. Nodes
 * carry `da` (turn), `t` (the clamped turn ratio `bT`), `g`/`gf` (lateral and
 * longitudinal gradients) and an optional `o` (overflow); a trailing smoothing
 * window shifts node heights and curves. Fine nodes are centripetal
 * Catmull-Rom samples of each midline segment (`Pi` = prev/cur/next/nextnext,
 * sampled at `1/3 + 1/3 * k/segs`).
 *
 * The reconstruction previously used a simplified turn model, which produced a
 * visibly different route for the same seed. This port follows the recovered
 * control flow (including turnback reverts and bridge spawning) so the route
 * matches the original for a given seed, style and heightmap.
 *
 * The two public lists are views of the live chain and start at its head, as
 * in the original: `midNodes` holds the midline nodes from the head to the
 * tail and `fineNodes` the fine samples from the head to the fine tail. A node
 * that falls behind the head is dropped from both, so the road never keeps the
 * driven road alive. `RoadNode.index` and `RoadNode.midIndex` count from the
 * first node of the road and do not move when the head does, so the vehicle's
 * hint and `fineIndexOfMid` stay valid.
 */

/**
 * Recovered `is = new m(1, 5, 1)` (`DevMidlineGenerator.7013ef99.js:22312`):
 * the module-level vector whose y scales the height of the segment directions
 * in `extendFine`. Every generator writes it when it is built (22505), so the
 * generator built last sets it for all of them.
 */
let curvatureHeightScale = 5;

export interface RoadConfig {
  seed: string | number;
  nodeSpacing: number;
  feelDist: number;
  feelAng: number;
  maxTurnDelta: number;
  maxGrad: number;
  minElev: number;
  minStartElev: number;
  maxStartElev: number;
  genRadius: number;
  genRadiusMargin: number;
  genMinRadius: number;
  roadSink: number;
  smoothFactor: number;
  squared: boolean;
  minFineSegs: number;
  fineHorizon: number;
  isStraight: boolean;
  spiralise: boolean;
  smoothingStrength: number;
  maxBridgeNodes: number;
  minBridgeNodes: number;
  restartMargin: number;
  /** First midline node the vehicle sits on (`W.startNode`). */
  startNode: number;
  halfWidth: number;
  /** Recovered per-style marking thresholds (SettingsManager `Mr`). */
  solidLineThreshold: number;
  solidLineCrestThreshold: number;
  markingsMargin: number;
  /**
   * Nodes the smoothing window trails the tail by in `update()` (recovered
   * `bt` = 7). The Driftmas generator uses 11 (`Tn`).
   */
  smoothLag: number;
  /**
   * Recovered `direction`: a direction the road is steered towards. Without
   * it a road that does not spiralise aims for the origin.
   */
  direction?: { x: number; z: number } | null;
  /** Recovered `startPos`: a dedicated start position (the first three attempts use it). */
  startPos?: { x: number; z: number } | null;
  /** Recovered `startHeading`: the heading that goes with `startPos`. */
  startHeading?: { x: number; z: number } | null;
  /** Recovered `turnbackLimits`: per-turn-tracker turn limits, in radians. */
  turnbackLimits?: readonly number[];
  /** Recovered `turnTrackers`: per-tracker overrides of the default trackers. */
  turnTrackers?: readonly Partial<TurnTracker>[];
  /**
   * Recovered `curvatureHeightFactor`: the height scale of the segment
   * direction vectors whose dot products decide the number of fine samples in
   * a span (`is.y` in `extendFine`).
   */
  curvatureHeightFactor: number;
  /**
   * Whether the generator annotates road markings. The Hills generator does
   * (`Mr.updateMarkings`); the Driftmas generator does not.
   */
  markings: boolean;
}

/**
 * What the generator needs from a heightmap. The Hills height field and the
 * Driftmas peak heightmap both satisfy it.
 */
export interface RoadHeightSource {
  config: { seed: string | number; maxCached: number };
  /**
   * The config object the scene's heightmap was constructed from (recovered
   * `r` in `SettingsManager.a31845d6.js:33977-33985`, which the scene passes
   * both to `new K6(r)` and on to the generator's `new s(e)`). The generator
   * builds its private heightmap from this rather than from `config`: a
   * heightmap constructor may adjust its own config — the Driftmas map lowers
   * `depth` to `layerResolutions.length` — and its detail noise map is built
   * from the depth as configured, so a copy made from the adjusted config
   * samples different terrain than the scene's heightmap.
   */
  sourceConfig?: { seed?: string | number; maxCached?: number };
  getXZ(x: number, z: number): number;
  /** Height the generator steers by (recovered `getMidlineXZ`). */
  getMidlineXZ(x: number, z: number): number;
  setLayers(layers: HeightmapLayers, force?: boolean): void;
}

/** Builds the generator's private heightmap from the scene's config. */
export type RoadHeightSourceFactory = (config: {
  seed?: string | number;
  maxCached: number;
}) => RoadHeightSource;

export const NORMAL_ROAD_CONFIG: RoadConfig = {
  // Recovered `_a.seed` (`DevMidlineGenerator.7013ef99.js:22313`): the midline
  // config's own seed. It seeds the start-pose stream only
  // (`new Ff(_.seed + "" + this.generationCount)`); the generator's heightmap
  // and its random stream are seeded with the world seed.
  seed: 1,
  nodeSpacing: 10,
  feelDist: 10,
  feelAng: 0.463,
  maxTurnDelta: 0.25,
  maxGrad: 0.14,
  minElev: 2,
  minStartElev: 10,
  maxStartElev: 180,
  genRadius: 9000,
  genRadiusMargin: 4000,
  genMinRadius: 5000,
  roadSink: 0.2,
  smoothFactor: 0.7,
  squared: false,
  minFineSegs: 1,
  fineHorizon: 400,
  isStraight: false,
  spiralise: true,
  smoothingStrength: 1,
  maxBridgeNodes: 35,
  minBridgeNodes: 3,
  restartMargin: 200,
  startNode: 1,
  halfWidth: 3.2,
  solidLineThreshold: 0.08,
  solidLineCrestThreshold: -0.5,
  markingsMargin: 6,
  smoothLag: 7,
  markings: true,
  curvatureHeightFactor: 3,
};

export interface TurnTracker {
  i: number;
  m: number;
  r: number;
  n: RoadNode | null;
  a: number;
  da: number;
  o: number;
  toleranceFactor: number;
  tolerance: number;
  daThreshold: number;
  gThreshold?: number;
}

/** Per-end spiral layer switch state (recovered `headHeightmap`/`tailHeightmap`). */
interface LayerSwitchState {
  prevSide: number;
  curSide: number;
  nextLayerSwitch: number;
  layers: [number, number];
}

interface BridgeState {
  landing: Vector3;
  /** Deck height fixed when the bridge revert starts (`bridge.height`). */
  height: number;
  distance: number;
  spawnNode: RoadNode | null;
  quality: number;
  optionA: Vector3;
  optionB: Vector3;
  optionC: Vector3;
}

// Recovered module constants (`DevMidlineGenerator`).
const hi = 500;
const es = 2500;
const Mi = 1900;
const Pp = 20;
const bt = 7;
const Ep = 150;
const ts = Math.floor(bt / 2);
const Op = 100;
const TAU = Math.PI * 2;
/** Recovered `Up`: the generator's private heightmap keeps 8 tiles cached. */
const GENERATOR_HEIGHTMAP_MAX_CACHED = 8;
/** Recovered vehicle progress thresholds (`Gd`, `jd`): 20 m and 120 m squared. */
const OFFROAD_DISTANCE_SQ = 20 * 20;
const ROGUE_DISTANCE_SQ = 120 * 120;

/**
 * What the recovered `updateProgress` asked the prompt store to show:
 * the "turn back" or "ever onward" prompt, or `clear` for the cases where it
 * removes whichever of those two is showing.
 */
export type RoadProgressPrompt = "uturn" | "onward" | "clear" | null;

/** Result of `advanceVehicleNode`. */
export interface RoadProgress {
  /** Recovered `vehicleNodeDidChange`. */
  didChange: boolean;
  prompt: RoadProgressPrompt;
}
/** Recovered node-shadow constants (`v5`, `M2`). */
const SHADOW_HEIGHT_FADE = 5;
const SHADOW_GRADIENT_LIMIT = 2;

const TURN_TRACKERS: TurnTracker[] = [
  { i: 0, m: 15, r: 15, n: null, a: 3.3, da: 0, o: 0, toleranceFactor: 1, tolerance: 0, daThreshold: 3.3 },
  { i: 1, m: 30, r: 10, n: null, a: 3.3, da: 0, o: 0.5, toleranceFactor: 1, tolerance: 0, daThreshold: 3.3, gThreshold: 20 },
  { i: 2, m: 60, r: 15, n: null, a: 3.4, da: 0, o: 0.75, toleranceFactor: 1, tolerance: 0, daThreshold: 3.3, gThreshold: 25 },
  { i: 3, m: 120, r: 20, n: null, a: 3.6, da: 0, o: 0.8, toleranceFactor: 1, tolerance: 0, daThreshold: 3.3 },
];

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

export class RoadPath {
  readonly config: RoadConfig;
  readonly midNodes: RoadNode[] = [];
  readonly fineNodes: RoadNode[] = [];
  readonly markings: RoadMarkings;

  /** Recovered `v.head`: the oldest midline node still kept. */
  private headRef!: RoadNode;
  /** Recovered `v.tail`: the newest generated midline node. */
  private tailRef!: RoadNode;
  private readonly heightmap: RoadHeightSource;
  /** The world seed (`w0.seed`): seeds `this.rand` and the private heightmap. */
  private readonly worldSeed: string | number;
  /** Recovered `I.vehicleIndex`: the midline index the vehicle occupies. */
  vehicleIndex = 0;
  private readonly rand: Alea;
  private readonly bridgeNodesMax: number;
  private readonly bridgeNodesMin: number;

  private targetDir = new Vector3(1, 0, 0);
  private midlineDir = new Vector3();
  private midlineOrth = new Vector3();
  private tVec = new Vector3();
  private antiDir = new Vector3();
  private antiTarget = new Vector3();
  private antiTargetTriggerPoint = new Vector3();
  private antiBridgePoint = new Vector3();
  private landing = new Vector3();
  private antiTargetRange = 0;
  private antiTargetRevert = 40;
  private antiTargetTriggerCount = 0;
  private antiWeight = 0;
  private targetOverflow = 0;
  private accumulatedOverflow = 0;
  private inOverflow = false;
  private prevTargetSide = 0;
  private prevT = 0;
  /** Recovered `revertTrackerIndex`: the tracker that caused the last revert. */
  private revertTrackerIndex: number | null = null;
  private lastResetIndex = 0;
  private maxRetractIndex = 0;
  private totalDA = 0;
  private waterFactor = 0;
  private byWater = false;
  private bridging = false;
  private onBridgeApproach = false;
  private bridgeApproachFactor = 1;
  private onBridgeDismount = false;
  private allowEmergencyBridge = false;
  /** Recovered `p.targetDot` of the node being extended (read by `testForBridge`). */
  private targetDotNow = 0;
  private restartCount = 0;
  private generationCount = 0;
  private generationResets = 0;
  private turnTrackers: TurnTracker[] = [];
  private bridge!: BridgeState;
  protected smoothWindowHead!: RoadNode;
  private smoothMidlineHeadH = 0;

  private targetRadius = 0;
  private targetMargin = 0;
  private targetRadiusMin = 0;
  private targetRadiusMax = 0;

  private readonly headHeightmap: LayerSwitchState = {
    prevSide: 1,
    curSide: 1,
    nextLayerSwitch: 1,
    layers: [0, 0],
  };
  private readonly tailHeightmap: LayerSwitchState = {
    prevSide: 1,
    curSide: 1,
    nextLayerSwitch: 1,
    layers: [0, 0],
  };

  private fineBuiltMid: RoadNode | null = null;
  /** Midline index -> absolute fine index of the span's first sample. */
  private readonly midFineIndex = new Map<number, number>();
  /** Next absolute fine index (`RoadNode.index`); reset with the road. */
  private fineSerial = 0;
  /** Next absolute midline index (`RoadNode.midIndex`); reset with the road. */
  private midSerial = 0;

  /** Recovered `v.vehicleNode` and the vehicle's leap-ahead target. */
  private vehicleNodeRef!: RoadNode;
  private targetVehicleNodeIndex = 0;
  private nodeCheckFrame = 0;
  /** Recovered `load()` watchdog: the last check's time, tail index and countdown. */
  private loadCheckTime = 0;
  private loadCheckProgress = 0;
  private loadCheckCounter = 3;
  /** Recovered `loadCheckLog`: the last tail index (multiple of 500) that was logged. */
  private loadCheckLog = 0;
  /** True while the vehicle is further than 120 m from its node's lookahead. */
  isRogue = false;
  /** Recovered `wrongWay`: the car is on the road but facing against it. */
  wrongWay = false;
  /** Recovered `reversingTooFar`: the car is reversing along the road. */
  reversingTooFar = false;
  /** Recovered `v.vehicleNodeDidChange`. */
  vehicleNodeDidChange = false;
  private readonly vehicleLookup = createCoarseLookup();

  /**
   * Recovered `Ir` (`SettingsManager.a31845d6.js:12303`): the corridor blend
   * field. `repeated`, and no seed key — so it is seeded with the noise
   * class's default `"a"`.
   */
  private readonly blendNoise = new GradientNoise({
    scale: 1,
    offset: 0.5,
    resolution: 5,
    depth: 3,
    upscale: 3,
    tileSize: 400,
    repeated: true,
  });

  /** Recovered `P0.getShadowDensityAt`, provided by the tree distribution. */
  private shadowDensity: ((x: number, z: number) => number) | null = null;

  /**
   * @param sceneHeightField the scene's heightmap; only the config it was
   *   constructed from is used. The original builds the generator's own
   *   heightmap from that same config object (`new s(e)` after
   *   `e.maxCached = Up`), so the tail-side spiral layers never change the
   *   terrain under the vehicle.
   * @param heightmapLayerState shared head-side layer state; the scene
   *   heightmap and tree density map subscribe to it.
   * @param shadowDensity recovered `P0.getShadowDensityAt` (the tree density
   *   map). The load loop extends the fine chain, so the node shadows have to
   *   be available while the road is being generated.
   * @param createHeightSource builds the generator's private heightmap from
   *   the scene heightmap's config. The scene passes its own heightmap class
   *   (`HeightmapClass`); the default is the Hills height field.
   */
  constructor(
    sceneHeightField: RoadHeightSource,
    private readonly heightmapLayerState: HeightmapLayerState,
    config: Partial<RoadConfig> = {},
    shadowDensity: ((x: number, z: number) => number) | null = null,
    createHeightSource: RoadHeightSourceFactory = (c) => new HeightField(c),
    /**
     * Seed of the generator's own random stream (`this.rand`). The original
     * seeds it in `initialise(worldSeed, …)`; it defaults to the scene
     * heightmap's seed, which is that world seed. The midline config's own
     * seed (`config.seed`) does not feed this stream.
     */
    randSeed?: string | number,
  ) {
    this.config = { ...NORMAL_ROAD_CONFIG, ...config };
    // `is.y = _.curvatureHeightFactor` (22505): the fine segment count's height
    // scale is a module-level value, so the generator built last sets it for
    // every generator that is still extending its fine chain.
    curvatureHeightScale = this.config.curvatureHeightFactor;
    const sourceConfig = sceneHeightField.sourceConfig ?? sceneHeightField.config;
    // Recovered `e.maxCached = Up; this.heightmap = new s(e)`: the private
    // heightmap is built from the scene heightmap's config and keeps its seed.
    this.heightmap = createHeightSource({ ...sourceConfig, maxCached: GENERATOR_HEIGHTMAP_MAX_CACHED });
    this.worldSeed = randSeed ?? sceneHeightField.config.seed;
    this.rand = new Alea(`${this.worldSeed}`);
    this.bridgeNodesMax = this.config.maxBridgeNodes * 10;
    this.bridgeNodesMin = this.config.minBridgeNodes * 10;
    this.shadowDensity = shadowDensity;
    this.markings = new RoadMarkings(this);
    this.initialise();
  }

  /** `_.seed`: the midline config's own seed, which seeds the start pose. */
  get seed(): string | number {
    return this.config.seed;
  }

  /** Recovered `I.head`: the oldest midline node the original still keeps. */
  get head(): RoadNode {
    return this.headRef;
  }

  /** Recovered `I.tail`: the newest generated midline node. */
  get tail(): RoadNode {
    return this.tailRef;
  }

  /** Recovered `I.vehicleNode`: the midline node the vehicle occupies. */
  get vehicleNode(): RoadNode {
    return this.vehicleNodeRef;
  }

  /** Recovered `v.fineTail`: the newest midline node with a fine span. */
  get fineTail(): RoadNode | null {
    return this.fineBuiltMid;
  }

  // ---------------------------------------------------------------------
  // Initialisation / start pose (recovered `initialise`, `makeHeadNode`,
  // `getNextStartingPose`).
  // ---------------------------------------------------------------------

  private initialise(): void {
    const cfg = this.config;
    debugLog.add("MIDLINE: Initialising at node " + cfg.startNode);
    this.turnTrackers = TURN_TRACKERS.map((tracker) => ({ ...tracker }));
    // Recovered constructor: per-tracker overrides, then the turnback limits.
    if (cfg.turnTrackers) {
      for (let t = 0; t < this.turnTrackers.length; t++) {
        const override = cfg.turnTrackers[t];
        if (override) this.turnTrackers[t] = { ...this.turnTrackers[t]!, ...override };
      }
    }
    if (cfg.turnbackLimits) {
      for (let t = 0; t < this.turnTrackers.length && cfg.turnbackLimits[t]; t++) {
        this.turnTrackers[t]!.a = cfg.turnbackLimits[t]!;
      }
    }
    this.bridge = {
      landing: new Vector3(),
      height: 0,
      distance: 0,
      spawnNode: null,
      quality: 0,
      optionA: new Vector3(),
      optionB: new Vector3(),
      optionC: new Vector3(),
    };
    this.targetRadius = cfg.genRadius;
    this.targetMargin = cfg.genRadius - cfg.genMinRadius;
    this.targetRadiusMin = this.targetRadius - this.targetMargin;
    this.targetRadiusMax = this.targetRadius + this.targetMargin;
    this.restartCount = 0;
    this.generationCount = 0;
    this.makeHeadNode();
    if (cfg.markings) this.markings.reset(this.headRef);
    // Recovered `DA.initialise(w0.seed, w0.startNode)` tail
    // (`DevMidlineGenerator.7013ef99.js:22511-22533`): the generator is left
    // empty with the vehicle node on the tail; `load()` then steps it one
    // `update()` at a time from the load queue.
    this.loadCheckTime = Date.now();
    this.loadCheckProgress = 0;
    this.loadCheckCounter = 3;
    this.vehicleNodeRef = this.tailRef;
    this.vehicleIndex = this.vehicleNodeRef.i;
    this.targetVehicleNodeIndex = this.vehicleIndex;
  }

  /**
   * Recovered `DA.load()` (`DevMidlineGenerator.7013ef99.js:22535-22576`): one
   * generator step per call while the tail is short of `startNode + es`. When
   * the tail has arrived, the vehicle node is walked on to `startNode` and the
   * job reports done. After three 2 s windows in which the tail advanced by
   * fewer than 50 nodes the load gives up (the original re-seeds the world and
   * refreshes the page there).
   */
  load(): boolean {
    if (Date.now() - this.loadCheckTime > 2000) {
      if (
        this.tailRef.i - this.loadCheckProgress < 50 &&
        (--this.loadCheckCounter,
        debugLog.add(
          " - Midline failing to progress; tail at " + this.tailRef.i + ", last check " + this.loadCheckProgress,
        ),
        this.loadCheckCounter <= 0)
      ) {
        // The original names the failing world by its full code, re-seeds the
        // world store silently, writes the new code to the address bar and
        // then throws a plain error.
        const failedCode = currentWorldCodeWithDistance();
        worldSettings.set("seed", randomSeed(), true);
        location.hash = currentWorldCodeWithDistance();
        throw new Error(`Failed to generate road ${failedCode} - please refresh to try a different seed.`);
      }
      this.loadCheckTime = Date.now();
      this.loadCheckProgress = this.tailRef.i;
    }
    if (this.tailRef.i < this.config.startNode + es) {
      this.update();
      if (this.tailRef.i > this.loadCheckLog && this.tailRef.i % 500 == 0) {
        this.loadCheckLog = this.tailRef.i;
        console.log("Midline loaded to " + this.tailRef.i / 100 + "km");
      }
      if (this.vehicleIndex < this.config.startNode && this.tailRef.i - this.vehicleIndex > Mi) {
        this.vehicleNodeRef = this.vehicleNodeRef.next ?? this.vehicleNodeRef;
        this.vehicleIndex = this.vehicleNodeRef.i;
      }
      return false;
    }
    while (this.vehicleNodeRef.i < this.config.startNode && this.vehicleNodeRef.next) {
      this.vehicleNodeRef = this.vehicleNodeRef.next;
    }
    this.vehicleIndex = this.vehicleNodeRef.i;
    return true;
  }

  /**
   * Recovered `resetMidline()` (the `HILLS` scene manager): walk the chain from
   * the head to the node before the tail, clearing the wall distances and the
   * tree shadows on every midline node and on the fine samples between it and
   * the next midline node, then rebuild the fine spans.
   */
  resetMidline(): void {
    let node: RoadNode | null = this.headRef;
    while (node && node.i < this.tailRef.i) {
      node.dswl = 0;
      node.dswr = 0;
      node.rWallDist = 0;
      node.lWallDist = 0;
      node.wallSide = 0;
      node.shadowLeft = 0;
      node.shadowRight = 0;
      let fine: RoadNode | null = node.nextFine;
      while (fine && fine !== node.next) {
        fine.shadowLeft = 0;
        fine.shadowRight = 0;
        fine = fine.nextFine;
      }
      node = node.next;
    }
    this.rebuildFine(this.config.fineHorizon);
  }

  /** Recovered `P0.getShadowDensityAt` source (the tree density map). */
  setShadowDensity(fn: ((x: number, z: number) => number) | null): void {
    this.shadowDensity = fn;
  }

  private makeHeadNode(): void {
    const pose = this.getNextStartingPose();
    // Recovered: an existing head object is reused rather than replaced, so the
    // markings node (which starts on the head) stays on the live chain across
    // the restarts that happen while the road is being loaded. `gf` is only
    // set when the head is first created, exactly as in the original.
    const existing = this.headRef as RoadNode | undefined;
    const node = existing ?? new RoadNode(true, -5, new Vector3(), { x: 0, z: 0 });
    node.i = -5;
    node.p.set(pose.position.x, pose.position.y, pose.position.z);
    node.n.x = -pose.vector.z;
    node.n.z = pose.vector.x;
    node.a = pose.heading;
    node.da = 0;
    node.t = 0;
    node.g = 0;
    node.gfa = 0;
    node.h = 0;
    node.next = null;
    node.prev = null;
    node.nextFine = null;
    node.prevFine = null;
    node.dswl = 0;
    node.dswr = 0;
    node.lWallDist = 0;
    node.rWallDist = 0;
    this.headRef = node;
    this.tailRef = node;
    this.midNodes.length = 0;
    this.fineNodes.length = 0;
    this.midFineIndex.clear();
    this.fineSerial = 0;
    this.midSerial = 0;
    // Recovered `v.fineTail = v.head`: the fine chain starts at the head and
    // grows one span per `update()`.
    this.fineBuiltMid = node;
    this.pushMidNode(node);
    this.emitFineMid(node);
    this.vehicleIndex = node.i;
    this.vehicleNodeRef = node;
    if (this.config.spiralise) {
      this.targetDir.copy(node.p).negate().normalize();
      this.targetDir.set(-this.targetDir.z, 0, this.targetDir.x).normalize();
    } else if (this.config.direction) {
      this.targetDir.set(this.config.direction.x, 0, this.config.direction.z).normalize();
    } else {
      console.log("MIDLINE: No target direction given; aiming for origin");
      this.targetDir.set(-node.p.x, 0, -node.p.z).normalize();
    }
    this.midlineDir.set(Math.cos(node.a), 0, Math.sin(node.a));
    this.midlineOrth.set(-this.midlineDir.z, 0, this.midlineDir.x);
    this.prevTargetSide = Math.sign(this.midlineOrth.dot(this.targetDir) * -1);
    this.smoothWindowHead = node;
    for (const tracker of this.turnTrackers) {
      tracker.n = node;
      tracker.da = 0;
    }
  }

  private getNextStartingPose(): {
    position: { x: number; y: number; z: number };
    vector: { x: number; z: number };
    heading: number;
  } {
    const cfg = this.config;
    // Recovered `new Ff(_.seed + "" + this.generationCount)`
    // (`DevMidlineGenerator.7013ef99.js:22683`): seeded per generation from the
    // midline config's own seed — `1` for every road style that carries none —
    // and it advances across attempts. Not the world seed.
    const startRand = new Alea(`${cfg.seed}${this.generationCount}`);
    let offset = 0;
    for (let attempt = 0; attempt < 200; attempt++) {
      let x = 0;
      let z = this.targetRadius;
      // `r`: the pose is the dedicated start position, so the elevation test is skipped.
      let dedicated = false;
      if (cfg.startPos && this.restartCount > 2) console.log("FAILED TO GENERATE FROM START POS");
      if (cfg.startPos && this.restartCount < 3) {
        console.log("Loading dedicated start pos");
        console.log(cfg.startPos);
        x = cfg.startPos.x;
        z = cfg.startPos.z;
        dedicated = true;
      } else if (cfg.spiralise) {
        if (this.restartCount > 20) {
          // Recovered: bump both heightmap layers and try again. The tail's
          // layers are forced onto the generator's own heightmap; the head's
          // go through the shared layer state, so the scene terrain follows.
          this.tailHeightmap.layers[0] += 1;
          this.tailHeightmap.layers[1] += 1;
          this.heightmap.setLayers(this.tailHeightmap.layers, true);
          this.headHeightmap.layers[0] += 1;
          this.headHeightmap.layers[1] += 1;
          this.heightmapLayerState.set([this.headHeightmap.layers[0], this.headHeightmap.layers[1]]);
          this.restartCount = 0;
          offset = 0;
        } else if (this.restartCount > 0) {
          if (this.restartCount % 2 === 1) offset = cfg.restartMargin * Math.ceil(this.restartCount / 2);
          else offset = cfg.restartMargin * -(this.restartCount / 2);
        }
        z = this.targetRadius + offset;
      } else {
        // Recovered non-spiralise branch: a random point within `restartMargin`
        // of the origin; past 20 failed attempts the radius accumulates.
        if (this.restartCount > 20) {
          offset += startRand.next() * cfg.restartMargin;
          this.restartCount = 0;
        } else {
          offset = startRand.next() * cfg.restartMargin;
        }
        const angle = startRand.next() * TAU;
        x = Math.cos(angle) * offset;
        z = Math.sin(angle) * offset;
      }
      const y = this.heightmap.getXZ(x, z);
      if (!dedicated && (y < cfg.minStartElev || y > cfg.maxStartElev)) {
        this.restartCount++;
        continue;
      }
      const c = this.heightmap.getXZ(x, z - 10);
      const g = this.heightmap.getXZ(x + 10, z);
      const f = this.heightmap.getXZ(x, z + 10);
      if (cfg.startHeading && this.restartCount < 3) {
        console.log("Start heading given", cfg.startHeading);
        this.tVec.set(cfg.startHeading.x, 0, cfg.startHeading.z);
        this.tVec.normalize();
      } else if (g - c === 0 || f - g === 0) {
        this.tVec.set(0.99, 0, 0.01);
      } else {
        const px = (y - c) / (g - c);
        const pw = (y - g) / (f - g);
        if (px >= 0 && px <= 1) {
          this.tVec.set(px, 0, (1 - px) * -1).normalize();
        } else if (pw >= 0 && pw <= 1) {
          this.tVec.set(1 - pw, 0, pw).normalize();
        } else {
          this.restartCount++;
          console.log("Starting angle issue ", px, pw);
          continue;
        }
      }
      if (this.restartCount) debugLog.add("MIDLINE: Start-pose attempts: " + this.restartCount);
      return {
        position: { x, y, z },
        vector: { x: this.tVec.x, z: this.tVec.z },
        heading: Math.atan2(this.tVec.z, this.tVec.x),
      };
    }
    return {
      position: { x: 0, y: this.heightmap.getXZ(0, this.targetRadius), z: this.targetRadius },
      vector: { x: 0.99, z: 0.01 },
      heading: Math.atan2(0.01, 0.99),
    };
  }

  // ---------------------------------------------------------------------
  // Midline extension (recovered `extendMidline`).
  // ---------------------------------------------------------------------

  private extendMidline(): boolean {
    const cfg = this.config;
    const tail = this.tailRef;

    if (tail.i > es && tail.i - this.vehicleIndex < Mi && !this.allowEmergencyBridge && !this.bridging) {
      this.allowEmergencyBridge = true;
    }

    const feelDist = cfg.feelDist * (1 + this.waterFactor);
    // Recovered: the feel samples use `getMidlineXZ(x, z, heightmap.midlineDepth)`.
    // No heightmap sets `midlineDepth`, so the full depth applies; the Driftmas
    // heightmap overrides `getMidlineXZ` to steer by a reduced peak height.
    const feelL = this.heightmap.getMidlineXZ(
      Math.cos(tail.a - cfg.feelAng) * feelDist + tail.p.x,
      Math.sin(tail.a - cfg.feelAng) * feelDist + tail.p.z,
    );
    const feelR = this.heightmap.getMidlineXZ(
      Math.cos(tail.a + cfg.feelAng) * feelDist + tail.p.x,
      Math.sin(tail.a + cfg.feelAng) * feelDist + tail.p.z,
    );
    let feelA = this.heightmap.getMidlineXZ(tail.p.x, tail.p.z);
    feelA = Math.max(feelA, cfg.minElev);
    this.waterFactor = 0;
    this.byWater = false;
    if (feelR < cfg.minElev * 2) this.byWater = true;
    else if (feelL < cfg.minElev * 2) this.byWater = true;
    const feelAvg = (feelR + feelL) / 2;
    if (feelAvg < cfg.minElev * 3) {
      if (feelAvg > cfg.minElev) this.waterFactor = 1 - (feelAvg - cfg.minElev) / (cfg.minElev * 2);
      else this.waterFactor = 1;
    }
    const feelDif = (feelR - feelL) / 2;
    let gradLat = (feelL - feelR) / feelDist;
    gradLat /= cfg.maxGrad;
    let gradLon = (feelAvg - feelA) / feelDist;
    gradLon /= cfg.maxGrad;
    let bT = 0;
    if (feelDif !== 0) bT = (feelAvg - feelA) / feelDif;
    bT = Math.max(Math.min(bT, 1), -1);

    this.midlineDir.set(Math.cos(tail.a), 0, Math.sin(tail.a));
    this.midlineOrth.set(-this.midlineDir.z, 0, this.midlineDir.x);
    let targetDot = Math.max(Math.min(1, this.midlineDir.dot(this.targetDir)), -1);
    let targetSide = Math.sign(this.midlineOrth.dot(this.targetDir) * -1) || this.prevTargetSide;
    if (targetSide === this.prevTargetSide && this.targetOverflow > 1.5) {
      targetSide = targetSide === 1 ? -2 : 2;
    }
    if (targetSide !== this.prevTargetSide) {
      if (targetSide > this.prevTargetSide) {
        if (this.prevT < 0) {
          this.targetOverflow += this.prevT;
          if (this.inOverflow && this.targetOverflow <= 0) this.targetOverflow = 0.01;
          if (this.targetOverflow > 0) {
            targetSide = this.prevTargetSide;
            targetDot = -1;
          } else {
            this.targetOverflow = 0;
          }
        } else {
          this.targetOverflow += this.prevT;
          targetSide = this.prevTargetSide;
          targetDot = -1;
        }
      } else if (this.prevT > 0) {
        this.targetOverflow -= this.prevT;
        if (this.inOverflow && this.targetOverflow <= 0) this.targetOverflow = 0.01;
        if (this.targetOverflow > 0) {
          targetSide = this.prevTargetSide;
          targetDot = -1;
        } else {
          this.targetOverflow = 0;
        }
      } else {
        this.targetOverflow -= this.prevT;
        targetSide = this.prevTargetSide;
        targetDot = -1;
      }
      this.accumulatedOverflow += this.targetOverflow;
    } else {
      this.targetOverflow = 0;
      if (this.accumulatedOverflow > 0) {
        this.accumulatedOverflow -= 3;
        if (this.accumulatedOverflow < 0) this.accumulatedOverflow = 0;
      }
    }
    this.inOverflow = this.targetOverflow > 0;
    this.prevTargetSide = targetSide;
    const targetAng = Math.acos(targetDot);

    const gradLeft = (feelL - feelA) / feelDist / cfg.maxGrad;
    const gradRight = (feelR - feelA) / feelDist / cfg.maxGrad;
    let maxT = 1;
    let minT = -1;
    const gradLeftAbs = Math.abs(gradLeft);
    const gradRightAbs = Math.abs(gradRight);
    if (gradLeftAbs > 1 || gradRightAbs > 1) {
      const gradDif = (gradLeft - gradRight) / 2;
      const gradAvg2 = (gradLeft + gradRight) / 2;
      if ((gradLeft > 1 && gradRight > 1) || (gradLeft < -1 && gradRight < -1)) {
        if (gradLeftAbs < gradRightAbs) {
          maxT = 1;
          minT = 1;
        } else {
          maxT = -1;
          minT = -1;
        }
      } else {
        if (gradLeftAbs > 1) {
          if (gradLeft < 0) maxT = (1 + gradAvg2) / Math.abs(gradDif);
          else maxT = (1 - gradAvg2) / Math.abs(gradDif);
        }
        if (gradRightAbs > 1) {
          if (gradRight < 0) minT = (1 + gradAvg2) / Math.abs(gradDif);
          else minT = (1 - gradAvg2) / Math.abs(gradDif);
          minT *= -1;
        }
      }
    }
    const gradAvg = (Math.abs(gradLat) + Math.abs(gradLon)) / 2;
    const maxDif = cfg.maxTurnDelta + Math.abs(gradAvg) * 0.5;
    if (maxT > this.prevT) maxT = Math.min(maxT, this.prevT + maxDif);
    else maxT = Math.max(maxT, this.prevT - maxDif);
    if (minT < this.prevT) minT = Math.max(minT, this.prevT - maxDif);
    else minT = Math.min(minT, this.prevT + maxDif);
    if (this.byWater) {
      if (gradLat < 0) {
        if (maxT > 0) maxT *= 1 - this.waterFactor;
      } else if (minT < 0) {
        minT *= 1 - this.waterFactor;
      }
    }
    bT = Math.max(Math.min(maxT, bT), minT);
    // Recovered `p.targetDot`: the bridge search reads the scratch object's
    // current target dot product, not the previous node's turn.
    this.targetDotNow = targetDot;

    // Bridge search while the route is near water (recovered inline block).
    if (!this.bridging && this.byWater) {
      this.tVec.set(0, 0, 0);
      if (this.targetOverflow <= 0 && gradLon < -0.3 && Math.abs(gradLat) < 0.5) {
        this.tVec.x = this.midlineDir.x;
        this.tVec.z = this.midlineDir.z;
        this.tVec.normalize();
        if (tail.prev) this.testForBridge(tail.prev, 1, this.tVec);
        this.bridge.optionA.copy(this.landing);
      } else {
        this.bridge.optionA.set(0, 0, 0);
      }
      const bridgeSide = Math.sign(gradLat);
      let bridgeTargetSide = 1;
      if (bridgeSide === targetSide) bridgeTargetSide = -1;
      this.tVec.x = (tail.prev?.n.x ?? 0) * bridgeSide;
      this.tVec.z = (tail.prev?.n.z ?? 0) * bridgeSide;
      this.tVec.normalize();
      if (targetDot + 1 * bridgeTargetSide > -1) {
        if (tail.prev) this.testForBridge(tail.prev, 1, this.tVec);
        this.bridge.optionB.copy(this.landing);
      } else {
        this.bridge.optionB.set(0, 0, 0);
      }
      if (targetDot + 0.7071 * bridgeTargetSide > -1) {
        this.tVec.x += this.midlineDir.x;
        this.tVec.z += this.midlineDir.z;
        this.tVec.normalize();
        if (tail.prev) this.testForBridge(tail.prev, 1, this.tVec);
        this.bridge.optionC.copy(this.landing);
      } else {
        this.bridge.optionC.set(0, 0, 0);
      }
    }

    const gradLon2 = gradLon * gradLon;
    if (gradLon2 <= 1) {
      if (!this.byWater || gradLon > 0) bT *= gradLon2;
    } else if (bT < 0) {
      bT = minT;
    } else {
      bT = maxT;
    }
    bT = Math.max(Math.min(maxT, bT), minT);

    this.antiWeight = 0;
    if (this.antiTargetRange > 0) {
      let d = tail.p.x - this.antiTarget.x;
      d = d * d + (tail.p.z - this.antiTarget.z) * (tail.p.z - this.antiTarget.z);
      this.antiDir.set(this.antiTarget.x - tail.p.x, 0, this.antiTarget.z - tail.p.z);
      this.antiDir.normalize();
      const antiDot = this.midlineDir.dot(this.antiDir);
      if (d < this.antiTargetRange) {
        this.antiWeight = 1 - d / this.antiTargetRange;
        const antiSide = this.midlineOrth.dot(this.antiDir);
        let antiRedirect = cfg.feelAng * 2 * antiSide;
        const antiAdjust = (antiDot + 1) / 2;
        this.antiWeight *= antiAdjust;
        antiRedirect = Math.max(Math.min(maxT, antiRedirect), minT);
        bT = this.antiWeight * antiRedirect + (1 - this.antiWeight) * bT;
      } else if (antiDot < -0.707) {
        this.antiTargetRange = 0;
        this.antiTargetTriggerCount = 0;
        this.revertTrackerIndex = null;
        this.allowEmergencyBridge = false;
      }
    }

    let targetAdjust = (1 - (targetDot + 1) / 2) * (1 - this.waterFactor * this.waterFactor);
    targetAdjust *= 1 - this.antiWeight;
    let targetRedirect = (targetAng * targetSide) / cfg.feelAng;
    targetRedirect = Math.max(Math.min(maxT, targetRedirect), minT);
    bT = targetAdjust * targetRedirect + (1 - targetAdjust) * bT;

    const violatedOverflow = (this.accumulatedOverflow > Ep || this.targetOverflow > 3) && !this.bridging;
    let shouldBridge = false;
    if (!this.bridging && this.bridge.spawnNode) {
      const bridgeRevertNodes = tail.i - this.bridge.spawnNode.i;
      if (bridgeRevertNodes > hi) this.resetBridgeState();
      let bridgeQualityThreshold = targetDot < 0 ? 0.5 + targetDot / 2 : 0.5 + targetDot * 0.25;
      bridgeQualityThreshold -= this.antiTargetTriggerCount * 0.1;
      if (this.targetOverflow > 0) bridgeQualityThreshold = 0;
      const bridgeRevertMinNodes = (1 - this.bridge.quality) * 20;
      const bridgeRevertMaxNodes = (1 - bridgeQualityThreshold) * 150;
      shouldBridge =
        !this.bridging &&
        this.bridge.quality >= bridgeQualityThreshold &&
        bridgeRevertNodes >= bridgeRevertMinNodes &&
        bridgeRevertNodes <= bridgeRevertMaxNodes;
    }

    let violatedTurnback = false;
    let violatedTracker: TurnTracker | null = null;
    for (const tracker of this.turnTrackers) {
      tracker.da += tail.da;
      if (tracker.n && tracker.n.i <= tail.i - tracker.m) {
        tracker.da -= tracker.n.da;
        tracker.n = tracker.n.next;
      }
      tracker.daThreshold = tracker.a;
      if (Math.abs(tracker.da) > tracker.daThreshold && tracker.n) {
        // `p.trackerDir.copy(v.tail.p).sub(p.tracker.n.p).normalize()` and
        // `p.trackerDir.dot(this.targetDir)` (23111-23112): both vectors are
        // 3D, so the height difference over the tracker's window is part of
        // the dot, and `targetDir.y` is not zero once the spiral target has
        // pulled it toward the origin. The arithmetic follows three.js:
        // normalise by multiplying with the reciprocal length, then dot.
        const dx = tail.p.x - tracker.n.p.x;
        const dy = tail.p.y - tracker.n.p.y;
        const dz = tail.p.z - tracker.n.p.z;
        const inv = 1 / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1);
        const trackerTargetDot = dx * inv * this.targetDir.x + dy * inv * this.targetDir.y + dz * inv * this.targetDir.z;
        tracker.tolerance = (trackerTargetDot + targetDot) / 2;
        if (((targetDot < 0 || trackerTargetDot < 0) && this.byWater) || this.targetOverflow > 0) tracker.tolerance = 0;
        if (tracker.tolerance > 0) tracker.daThreshold = tracker.a + tracker.tolerance * tracker.toleranceFactor;
      }
      if (
        Math.abs(tracker.da) > tracker.daThreshold ||
        shouldBridge ||
        (tracker.gThreshold && Math.abs(tail.g) > tracker.gThreshold) ||
        Math.abs(gradLon) > 5
      ) {
        violatedTurnback = true;
        violatedTracker = tracker;
        break;
      }
    }
    if (!cfg.isStraight && (violatedTurnback || shouldBridge || violatedOverflow)) {
      return this.revertMidline(violatedTurnback, violatedTracker, shouldBridge, violatedOverflow);
    }

    if (this.bridging) {
      if (this.onBridgeApproach) {
        const dx = this.bridge.landing.x - this.bridge.spawnNode!.p.x;
        const dz = this.bridge.landing.z - this.bridge.spawnNode!.p.z;
        const len = Math.hypot(dx, dz) || 1;
        const bridgeHeading = Math.atan2(dz / len, dx / len);
        let delta = tail.a - bridgeHeading;
        if (delta < -Math.PI) delta += TAU;
        else if (delta > Math.PI) delta -= TAU;
        const ratio = delta / cfg.feelAng;
        bT = Math.min(Math.max(-this.bridgeApproachFactor, ratio), this.bridgeApproachFactor);
        if (this.bridgeApproachFactor < 1.4) this.bridgeApproachFactor = 1.4;
        if (Math.abs(bT) < 0.25) bT = 0;
      } else {
        bT = 0;
      }
    }
    if (cfg.isStraight) bT = 0;
    if (!this.bridging) bT *= cfg.smoothFactor;
    if (cfg.squared && bT < 1 && bT > -1) {
      if (bT < 0) bT = bT * bT * -1;
      else bT *= bT;
    }
    this.prevT = bT;
    let bDir = tail.a - bT * cfg.feelAng;
    if (bDir < -Math.PI) bDir += TAU;
    else if (bDir > Math.PI) bDir -= TAU;

    let roadSinkFactor = cfg.roadSink;
    if (feelAvg < 10) roadSinkFactor = 0;
    // Recovered source has a typo here (`roadSinkFacotr`), so the 10-20 m
    // blend never applies; keep the resulting behaviour.
    else if (feelAvg < 20) roadSinkFactor *= 1;

    const nx = Math.cos(bDir) * cfg.nodeSpacing + tail.p.x;
    const nz = Math.sin(bDir) * cfg.nodeSpacing + tail.p.z;
    const dx = nx - tail.p.x;
    const dz = nz - tail.p.z;
    const dxz = Math.sqrt(dx * dx + dz * dz);
    tail.n.x = -dz / dxz;
    tail.n.z = dx / dxz;

    const node = new RoadNode(
      true,
      tail.i + 1,
      new Vector3(nx, Math.max(this.heightmap.getXZ(nx, nz), cfg.minElev) - roadSinkFactor, nz),
      { x: 0, z: 1 },
    );
    node.a = bDir;
    node.d = targetDot;
    node.da = bT * cfg.feelAng;
    node.t = bT;
    node.g = gradLat;
    node.gf = gradLon;
    node.gfa = Math.abs(gradLon);
    node.prev = tail;
    this.totalDA += Math.abs(node.da);

    if (this.bridging) {
      if (this.onBridgeApproach) {
        if (node.p.y <= this.bridge.height && bT === 0) {
          tail.bridge = true;
          this.onBridgeApproach = false;
        }
        if (node.p.y > this.bridge.height) node.p.y = (this.bridge.height + node.p.y) / 2;
        else node.p.y = Math.max(node.p.y, this.bridge.height);
      } else if (node.p.y > cfg.minElev && node.p.y > this.bridge.height - 1) {
        this.onBridgeDismount = false;
        this.bridging = false;
        this.allowEmergencyBridge = false;
        this.resetBridgeState();
        node.p.y = (node.p.y + this.bridge.height) / 2;
      } else {
        node.p.y = Math.max(node.p.y, this.bridge.height);
      }
    }
    if ((this.bridging && !this.onBridgeApproach && !this.onBridgeDismount) || (cfg.isStraight && node.p.y <= 2)) {
      node.bridge = true;
    }
    if (this.targetOverflow > 0) node.o = this.targetOverflow * targetSide;

    tail.next = node;
    if (Number.isNaN(nx)) {
      // Recovered code logs and bails; keep the node chain consistent.
      return false;
    }
    this.tailRef = node;
    this.pushMidNode(node);
    this.maxRetractIndex = Math.max(this.maxRetractIndex, this.tailRef.i - hi);

    if (cfg.spiralise) {
      this.tVec.copy(this.tailRef.p).negate().normalize();
      this.targetDir.set(-this.tVec.z, 0, this.tVec.x).normalize();
      let factor = 0;
      if (!cfg.isStraight) {
        const rad = this.tailRef.p.length();
        if (rad < this.targetRadius) {
          if (rad < this.targetRadiusMin) factor = 1;
          else factor = 1 - (rad - this.targetRadiusMin) / this.targetMargin;
          factor *= factor;
          this.targetDir.lerp(this.tVec.clone().negate(), factor).normalize();
        } else {
          if (rad > this.targetRadiusMax) factor = 1;
          else factor = (rad - this.targetRadius) / this.targetMargin;
          factor *= factor;
          this.targetDir.lerp(this.tVec, factor).normalize();
        }
      }
    }

    if (this.smoothWindowHead.i < this.tailRef.i - bt) {
      this.smoothHeight();
      this.smoothCurves();
    }
    if (cfg.spiralise) this.checkUpdateTailHeightmap();
    this.applyMidlinePostStep(node);
    return true;
  }

  /**
   * Recovered `Mr.extendMidline` post-step (the Hills generator): the corridor
   * blend of a new tail node, and the head's blend default of `0`. The base
   * generator — which the Driftmas generator extends — has no post-step.
   */
  protected applyMidlinePostStep(tail: RoadNode): void {
    if (!tail.blend) {
      const clamped = Math.min(Math.max(0, this.blendNoise.getXZ(tail.p.x, tail.p.z)), 1);
      tail.blend = 1 - clamped ** 2;
      if (tail.prev?.blend) tail.blend = tail.prev.blend * 0.5 + tail.blend * 0.5;
    }
    if (!this.headRef.blend) this.headRef.blend = 0;
  }

  /**
   * Recovered `Mr.checkUpdateHeadHeightmap` (`DevMidlineGenerator.7013ef99.js:22649-22660`):
   * like the tail check, the layer switch only happens while the road
   * spiralises.
   */
  private checkUpdateHeadHeightmap(): void {
    const head = this.headRef;
    if (
      this.config.spiralise &&
      this.headHeightmap.prevSide !== Math.sign(head.p.z) &&
      this.headHeightmap.nextLayerSwitch === Math.sign(head.p.x)
    ) {
      this.headHeightmap.prevSide = Math.sign(head.p.z);
      this.headHeightmap.nextLayerSwitch = Math.sign(head.p.x) * -1;
      this.headHeightmap.curSide = (this.headHeightmap.curSide + 1) % 2;
      const layers = this.headHeightmap.layers;
      layers[this.headHeightmap.curSide] = layers[this.headHeightmap.curSide]! + 1;
      this.heightmapLayerState.set([this.headHeightmap.layers[0], this.headHeightmap.layers[1]]);
    }
  }

  private revertMidline(
    violatedTurnback: boolean,
    tracker: TurnTracker | null,
    shouldBridge: boolean,
    violatedOverflow: boolean,
  ): boolean {
    const cfg = this.config;
    if (this.bridging) {
      shouldBridge = false;
      this.bridging = false;
      this.antiBridgePoint.copy(this.bridge.landing);
      this.resetBridgeState();
    }
    let revertDistance = 0;
    let violatedTurnbackMulti = false;
    if (violatedTurnback && tracker) {
      if (
        (this.lastResetIndex > 0 && Math.abs(this.lastResetIndex - this.tailRef.i) < tracker.m * 2) ||
        (this.revertTrackerIndex === tracker.i && this.antiWeight > 0)
      ) {
        violatedTurnbackMulti = true;
        revertDistance = Math.max(tracker.m, this.antiTargetRevert + tracker.r * (this.antiTargetTriggerCount + 1));
        if (this.tailRef.i - revertDistance < this.maxRetractIndex) {
          revertDistance = this.tailRef.i - this.maxRetractIndex + (this.antiTargetTriggerCount + 1);
        }
      } else {
        revertDistance = tracker.m;
      }
    } else if (violatedOverflow) {
      revertDistance = this.antiTargetRevert + 25;
      if (revertDistance > hi) revertDistance = hi;
      revertDistance = Math.max(50, revertDistance);
    }

    if (
      shouldBridge ||
      (!this.bridging && this.bridge.spawnNode && this.bridge.quality > 0 && this.tailRef.i - this.bridge.spawnNode.i < revertDistance)
    ) {
      this.bridging = true;
      this.onBridgeApproach = true;
      this.bridgeApproachFactor = 1;
      this.onBridgeDismount = false;
      this.improveBridgeStartNode();
      this.bridge.landing.y = this.bridge.spawnNode!.p.y;
      this.bridge.height = this.bridge.landing.y;
      this.revertTrackerIndex = null;
      this.antiTargetRange = 0;
      revertDistance = this.tailRef.i - this.bridge.spawnNode!.i;
    } else if (violatedOverflow) {
      this.antiTargetRevert += 25;
      if (this.antiTargetRevert > hi) this.antiTargetRevert = hi;
      revertDistance = Math.max(50, this.antiTargetRevert);
      this.antiTarget.lerp(this.tailRef.p, 1 / (this.antiTargetTriggerCount + 1));
      this.allowEmergencyBridge = true;
    } else {
      this.antiTargetTriggerPoint.copy(this.tailRef.p);
      if (violatedTurnbackMulti && tracker) {
        this.antiTargetTriggerCount++;
        this.antiTargetRevert = Math.max(tracker.m, this.antiTargetRevert + tracker.r * this.antiTargetTriggerCount);
        if (this.tailRef.i - this.antiTargetRevert < this.maxRetractIndex) {
          this.antiTarget.lerp(this.tailRef.p, this.rand.next());
          this.antiTargetRevert = this.tailRef.i - this.maxRetractIndex + this.antiTargetTriggerCount;
          this.allowEmergencyBridge = true;
        } else {
          this.antiTarget.lerp(this.tailRef.p, 1 / (this.antiTargetTriggerCount + 1));
        }
        revertDistance = this.antiTargetRevert;
      } else if (tracker) {
        this.revertTrackerIndex = tracker.i;
        this.antiTarget.copy(this.tailRef.p).add(tracker.n!.p).multiplyScalar(0.5);
        this.antiTargetRevert = tracker.m;
        this.antiTargetTriggerPoint.copy(this.antiTarget);
        this.antiTargetTriggerCount = 0;
        revertDistance = this.antiTargetRevert;
      }
    }

    const resetIndex = this.tailRef.i - revertDistance;
    if (resetIndex < this.headRef.i + bt) {
      this.restartGeneration();
      return false;
    }
    while (this.tailRef.i > resetIndex) {
      if (!this.tailRef.bridge && this.tailRef.prev?.bridge) {
        let bn: RoadNode | null = this.tailRef.prev;
        while (bn && bn.bridge) bn = bn.prev;
        if (bn && bn.i < resetIndex) break;
        this.antiBridgePoint.copy(this.tailRef.p);
      }
      if (
        this.tailRef.prev == null ||
        this.tailRef.i - this.headRef.i < bt ||
        (this.tailRef.d > 0 &&
          this.tailRef.gfa < 0.1 &&
          Math.abs(this.tailRef.g) < 0.1 &&
          Math.abs(this.tailRef.i - this.lastResetIndex) > this.antiTargetRevert / 4)
      ) {
        break;
      }
      if (this.tailRef.o) {
        if (this.tailRef.o < 0) this.accumulatedOverflow += this.tailRef.o;
        else this.accumulatedOverflow -= this.tailRef.o;
      }
      this.totalDA -= Math.abs(this.tailRef.da);
      this.tailRef = this.tailRef.prev;
      this.tailRef.next = null;
      this.midNodes.pop();
    }

    if (this.smoothWindowHead.i > this.tailRef.i - bt) {
      let startI = 0;
      if (this.smoothWindowHead.i <= this.tailRef.i) {
        startI = Math.max(0, this.tailRef.i - this.smoothWindowHead.i);
      } else {
        this.smoothWindowHead = this.tailRef;
        this.smoothWindowHead.p.y += this.smoothWindowHead.h;
      }
      for (let i = startI; i <= bt; i++) {
        if (this.smoothWindowHead.prev) {
          this.smoothWindowHead = this.smoothWindowHead.prev;
          this.smoothWindowHead.p.y += this.smoothWindowHead.h;
        }
      }
    }

    if (!this.bridging) {
      this.antiTargetRange = this.antiTarget.distanceToSquared(this.tailRef.p) * 4;
      this.lastResetIndex = this.tailRef.i;
    }
    if (!this.bridging && this.bridge.spawnNode && this.bridge.spawnNode.i > this.tailRef.i) {
      this.resetBridgeState();
    }
    // Fine nodes live in the same linked chain as midline nodes in the
    // original, so a retraction drops the samples that belonged to the removed
    // segments. Mirror that here: keep samples up to the new tail, then let
    // `rebuildFine` re-create the rest.
    if (this.fineBuiltMid && this.fineBuiltMid.i > this.tailRef.i) {
      let cut = this.fineNodes.length;
      for (let i = this.fineNodes.length - 1; i >= 0; i--) {
        const fine = this.fineNodes[i];
        if (fine && fine.isMid && fine.i === this.tailRef.i) {
          cut = i + 1;
          break;
        }
      }
      for (let i = cut; i < this.fineNodes.length; i++) {
        const fine = this.fineNodes[i];
        if (!fine) continue;
        fine.nextFine = null;
        fine.prevFine = null;
        if (fine.isMid) fine.index = -1;
      }
      if (cut > 0) this.fineNodes[cut - 1]!.nextFine = null;
      this.fineNodes.length = cut;
      for (const key of [...this.midFineIndex.keys()]) {
        if (key > this.tailRef.i) this.midFineIndex.delete(key);
      }
      this.fineBuiltMid = this.tailRef;
    }
    if (this.vehicleIndex > this.tailRef.i) {
      console.error("Midline has somehow reverted behind car?");
      console.error("Vehicle index, tail index:", this.vehicleIndex, this.tailRef.i);
      this.vehicleIndex = this.tailRef.i;
      this.restartGeneration();
      return false;
    }
    for (const tracker2 of this.turnTrackers) {
      tracker2.n = this.tailRef;
      tracker2.da = this.tailRef.da;
      for (let i = 0; i < tracker2.m && tracker2.n.prev; i++) {
        tracker2.n = tracker2.n.prev;
        tracker2.da += tracker2.n.da;
      }
    }
    this.prevT = this.tailRef.t;
    this.waterFactor = Math.max(Math.min(1, 1 - (this.tailRef.p.y - cfg.minElev) / (cfg.minElev * 2)), 0);
    if (this.tailRef.o !== undefined) {
      if (this.tailRef.o < 0) {
        this.prevTargetSide = -1;
        this.targetOverflow = -this.tailRef.o;
      } else {
        this.prevTargetSide = 1;
        this.targetOverflow = this.tailRef.o;
      }
    } else {
      this.midlineDir.set(Math.cos(this.tailRef.a), 0, Math.sin(this.tailRef.a));
      this.midlineOrth.set(-this.midlineDir.z, 0, this.midlineDir.x);
      const targetDot = this.midlineDir.dot(this.targetDir);
      let side = this.midlineOrth.dot(this.targetDir) * -1;
      if (side !== 0) side /= Math.abs(side);
      this.prevTargetSide = side;
      this.targetOverflow = 0;
      this.accumulatedOverflow = 0;
      this.inOverflow = false;
    }
    return false;
  }

  private restartGeneration(): void {
    this.restartCount++;
    this.accumulatedOverflow = 0;
    this.targetOverflow = 0;
    this.antiTargetRange = 0;
    this.inOverflow = false;
    this.generationCount++;
    this.generationResets++;
    this.makeHeadNode();
    this.smoothMidlineHeadH = 0;
    this.bridging = false;
    this.onBridgeApproach = false;
    this.resetBridgeState();
  }

  private checkUpdateTailHeightmap(): void {
    const tail = this.tailRef;
    if (
      this.tailHeightmap.prevSide !== Math.sign(tail.p.z) &&
      this.tailHeightmap.nextLayerSwitch === Math.sign(tail.p.x)
    ) {
      this.tailHeightmap.prevSide = Math.sign(tail.p.z);
      this.tailHeightmap.nextLayerSwitch = Math.sign(tail.p.x) * -1;
      this.tailHeightmap.curSide = (this.tailHeightmap.curSide + 1) % 2;
      if (this.tailHeightmap.curSide === 0) this.tailHeightmap.layers[0] += 1;
      else this.tailHeightmap.layers[1] += 1;
      this.heightmap.setLayers(this.tailHeightmap.layers);
    }
  }

  // ---------------------------------------------------------------------
  // Smoothing (recovered `smoothHeight`, `smoothCurves`).
  // ---------------------------------------------------------------------

  protected smoothHeight(): void {
    let avg = 0;
    let n: RoadNode | null = this.smoothWindowHead;
    let s: RoadNode = this.smoothWindowHead;
    for (let i = 0; i < bt && n; i++) {
      avg += n.p.y;
      n = n.next;
      if (i <= ts && n) s = n;
    }
    avg /= bt;
    s.h = s.p.y - avg;
    if (this.smoothWindowHead.i <= this.headRef.i + ts) {
      if (this.smoothWindowHead.i === this.headRef.i) this.smoothMidlineHeadH = s.h;
      this.smoothWindowHead.h = this.smoothMidlineHeadH;
    }
    this.smoothWindowHead.p.y -= this.smoothWindowHead.h;
    if (this.smoothWindowHead.next) this.smoothWindowHead = this.smoothWindowHead.next;
  }

  private smoothCurves(): void {
    if (this.config.smoothingStrength === 0) return;
    const s = this.smoothWindowHead;
    if (!s.prev) return;
    const prev = s.prev;
    const next = s.next;
    if (next) {
      const ax = (prev.p.x + next.p.x) / 2;
      const az = (prev.p.z + next.p.z) / 2;
      const r = (prev.da + s.da + next.da) / 3;
      let c = 1 - Math.max(0.25, Math.min(1, Math.abs(r) / 0.4));
      c *= this.config.smoothingStrength;
      s.p.x = s.p.x * (1 - c) + ax * c;
      s.p.z = s.p.z * (1 - c) + az * c;
    }
    const heading = Math.atan2(s.p.z - prev.p.z, s.p.x - prev.p.x);
    s.a = heading;
    let da = prev.a - s.a;
    if (da > Math.PI) da -= TAU;
    else if (da < -Math.PI) da += TAU;
    s.da = da;
    s.curvature = s.da / this.config.nodeSpacing;
  }

  // ---------------------------------------------------------------------
  // Bridges (recovered `resetBridgeState`, `improveBridgeStartNode`,
  // `testForBridge`, `checkBridgeQuality`).
  // ---------------------------------------------------------------------

  private resetBridgeState(): void {
    this.bridge.spawnNode = null;
    this.bridge.distance = 0;
    this.bridge.quality = 0;
    this.bridge.landing.set(0, 0, 0);
  }

  private improveBridgeStartNode(): void {
    let spawnNode = this.bridge.spawnNode;
    if (!spawnNode) return;
    let bestDist = spawnNode.p.distanceToSquared(this.bridge.landing);
    const threshold = bestDist + 225;
    const dir = { x: 0, z: 0 };
    const toLanding = { x: 0, z: 0 };
    const dot = (): number => dir.x * toLanding.x + dir.z * toLanding.z;
    dir.x = spawnNode.p.x - (spawnNode.prev?.p.x ?? spawnNode.p.x);
    dir.z = spawnNode.p.z - (spawnNode.prev?.p.z ?? spawnNode.p.z);
    const dirLen = Math.hypot(dir.x, dir.z) || 1;
    dir.x /= dirLen;
    dir.z /= dirLen;
    toLanding.x = this.bridge.landing.x - spawnNode.p.x;
    toLanding.z = this.bridge.landing.z - spawnNode.p.z;
    const toLen = Math.hypot(toLanding.x, toLanding.z) || 1;
    toLanding.x /= toLen;
    toLanding.z /= toLen;
    let bestDot = dot();
    spawnNode = spawnNode.prev;
    for (let f = 0; f < 10 && spawnNode && spawnNode.prev && !(spawnNode.p.y > this.bridge.landing.y + 4); f++) {
      const dist = spawnNode.p.distanceToSquared(this.bridge.landing);
      dir.x = spawnNode.p.x - spawnNode.prev.p.x;
      dir.z = spawnNode.p.z - spawnNode.prev.p.z;
      const dl = Math.hypot(dir.x, dir.z) || 1;
      dir.x /= dl;
      dir.z /= dl;
      toLanding.x = this.bridge.landing.x - spawnNode.p.x;
      toLanding.z = this.bridge.landing.z - spawnNode.p.z;
      const tl = Math.hypot(toLanding.x, toLanding.z) || 1;
      toLanding.x /= tl;
      toLanding.z /= tl;
      const e = dot();
      if (dist < bestDist) {
        bestDist = dist;
        this.bridge.spawnNode = spawnNode;
      }
      if (e > bestDot && (e > 0.707 || dist < threshold)) {
        bestDot = e;
        this.bridge.spawnNode = spawnNode;
      }
      if (e < 0.707) this.bridge.spawnNode = spawnNode;
      spawnNode = spawnNode.prev;
    }
  }

  private testForBridge(from: RoadNode, side: number, dir: { x: number; z: number }): void {
    const cfg = this.config;
    const maxDist = this.bridgeNodesMax;
    const minDist = this.bridgeNodesMin;
    let low = 0;
    let high = maxDist;
    let mid = high / 2;
    let wasDry = false;
    // Recovered `r`: the bisection's iteration count, which the emergency
    // search below grows by 0.51 per extension of the reach.
    let steps = 5;
    this.landing.x = from.p.x + dir.x * high * side;
    this.landing.z = from.p.z + dir.z * high * side;
    this.landing.y = this.heightmap.getXZ(this.landing.x, this.landing.z);
    if (this.landing.y < 2) {
      this.landing.y = 0;
      low = maxDist;
      wasDry = true;
    }
    // Recovered condition: `allowEmergencyBridge && p.targetDot < 0 && !bs`,
    // where the module flag `bs` is the constant `false`.
    if (this.allowEmergencyBridge && this.targetDotNow < 0) {
      wasDry = false;
      do {
        this.landing.x = from.p.x + dir.x * high * side;
        this.landing.z = from.p.z + dir.z * high * side;
        this.landing.y = this.heightmap.getXZ(this.landing.x, this.landing.z);
        high += maxDist / 2;
        steps += 0.51;
      } while (this.landing.y < 2);
    }
    for (let x = 0; x < steps; x++) {
      this.landing.x = from.p.x + dir.x * mid * side;
      this.landing.z = from.p.z + dir.z * mid * side;
      this.landing.y = this.heightmap.getXZ(this.landing.x, this.landing.z);
      if (this.landing.y < 2) {
        if (wasDry) return;
        low = mid;
        mid = low * 0.5 + high * 0.5;
      } else {
        high = mid;
        mid = low * 0.5 + high * 0.5;
      }
      wasDry = false;
    }
    if (mid < minDist || this.landing.distanceTo(this.antiBridgePoint) < Op) return;
    const quality = this.checkBridgeQuality(from.p, this.landing, mid);
    if (quality > 0 && (quality > this.bridge.quality || (this.bridge.spawnNode && this.bridge.spawnNode.i < this.tailRef.i - 50))) {
      this.bridge.quality = quality;
      this.bridge.spawnNode = from;
      this.bridge.distance = mid;
      this.bridge.landing.copy(this.landing);
    }
  }

  private checkBridgeQuality(a: Vector3, b: Vector3, span: number): number {
    const cfg = this.config;
    const mid = new Vector3().copy(a).add(b).multiplyScalar(0.5);
    const aFactor = 1 - (span - this.bridgeNodesMin) / this.bridgeNodesMax;
    const tFactor = 1 - Math.min(1, Math.abs(a.y - b.y) / 4);
    let r = this.heightmap.getXZ(mid.x, mid.z);
    if (r > 0) return -1;
    r = r > -2 ? r / -2 : 1;
    const dir = new Vector3().copy(b).sub(a);
    dir.y = 0;
    dir.normalize();
    const c = (dir.dot(this.targetDir) + 1) / 2;
    const nx = -dir.z;
    const nz = dir.x;
    let checkRight = this.heightmap.getXZ(mid.x + nx * span, mid.z + nz * span);
    if (checkRight > 0) return -1;
    checkRight = checkRight > -4 ? checkRight / -4 : 1;
    let checkLeft = this.heightmap.getXZ(mid.x - nx * span, mid.z - nz * span);
    if (checkLeft > 0) return -1;
    checkLeft = checkLeft > -4 ? checkLeft / -4 : 1;
    const g = (checkLeft + checkRight) / 2;
    const halfRight = this.heightmap.getXZ(mid.x + nx * (span / 2), mid.z + nz * (span / 2));
    if (halfRight > 0) return -1;
    const halfLeft = this.heightmap.getXZ(mid.x - nx * (span / 2), mid.z - nz * (span / 2));
    if (halfLeft > 0) return -1;
    return (aFactor + tFactor + r + c + g) / 5;
  }

  // ---------------------------------------------------------------------
  // Fine nodes (recovered `extendFine` + centripetal Catmull-Rom).
  // ---------------------------------------------------------------------

  private fineSegs(n: RoadNode): number {
    const next = n.next;
    if (!next || !next.next) return this.config.minFineSegs;
    const dot = (a: Vector3, b: Vector3): number => {
      // Recovered `is = (1, curvatureHeightFactor, 1)`: the module-level
      // vector every generator overwrites when it is built.
      const yScale = curvatureHeightScale;
      const ax = a.x, ay = a.y * yScale, az = a.z;
      const bx = b.x, by = b.y * yScale, bz = b.z;
      // three.js `normalize()` (multiply by the reciprocal length), then `dot`.
      const ia = 1 / (Math.sqrt(ax * ax + ay * ay + az * az) || 1);
      const ib = 1 / (Math.sqrt(bx * bx + by * by + bz * bz) || 1);
      return ax * ia * (bx * ib) + ay * ia * (by * ib) + az * ia * (bz * ib);
    };
    const vecA = new Vector3().copy(next.p).sub(n.p);
    const vecC = new Vector3().copy(next.next.p).sub(next.p);
    let minDot: number;
    if (n.prev) {
      const vecB = new Vector3().copy(n.p).sub(n.prev.p);
      minDot = Math.min(dot(vecA, vecB), dot(vecA, vecC));
      if (minDot > 1) minDot = 1;
    } else {
      minDot = dot(vecA, vecC);
    }
    minDot = (1 - Math.max(minDot, 0.99)) * 100;
    minDot = Math.sqrt(minDot);
    let segs = Math.floor(minDot * 10);
    if (segs > 10) segs = 10;
    if (segs < this.config.minFineSegs) segs = this.config.minFineSegs;
    return segs;
  }

  /**
   * Recovered `rebuildFine(horizon)`: restart the fine chain at the head and
   * extend it to `vehicleIndex + horizon` (bounded by `tail - Mi`). Samples
   * behind the head are dropped, as in the original.
   */
  rebuildFine(fineHorizon = this.config.fineHorizon): void {
    this.config.fineHorizon = fineHorizon;
    const head = this.headRef;
    // Keep the samples up to the head, none when the head has no span yet.
    const cut = head.index < 0 ? 0 : this.finePosition(head.index) + 1;
    for (let i = cut; i < this.fineNodes.length; i++) {
      const fine = this.fineNodes[i]!;
      fine.nextFine = null;
      fine.prevFine = null;
      if (fine.isMid) fine.index = -1;
    }
    this.fineNodes.length = cut;
    for (const key of [...this.midFineIndex.keys()]) {
      if (key > head.i) this.midFineIndex.delete(key);
    }
    if (head.index < 0) this.emitFineMid(head);
    head.nextFine = null;
    head.prevFine = null;
    this.fineBuiltMid = head;
    this.extendFineToHorizon();
  }

  private extendFineToHorizon(): void {
    let guard = 0;
    while (
      this.fineBuiltMid &&
      this.fineBuiltMid.next &&
      this.fineBuiltMid.next.next &&
      this.fineBuiltMid.i < this.vehicleIndex + this.config.fineHorizon &&
      this.fineBuiltMid.i < this.tailRef.i - Mi &&
      guard++ < 100000
    ) {
      this.extendFine(this.fineBuiltMid, this.fineBuiltMid.next);
      this.fineBuiltMid = this.fineBuiltMid.next;
    }
  }

  /**
   * Recovered `extendFine` (`DevMidlineGenerator.7013ef99.js:22832-22878`):
   * chain `segs - 1` Catmull-Rom samples between `n` and `next`, link them
   * into the fine chain (midline nodes are chain members too) and overwrite
   * each chain node's normal with the central difference of its fine
   * neighbours — including the midline node normals.
   */
  private extendFine(n: RoadNode, next: RoadNode): void {
    const segs = this.fineSegs(n);
    const p0 = n.prev ? n.prev.p : n.p;
    const p1 = n.p;
    const p2 = next.p;
    const p3 = next.next!.p;
    n.fs = segs;
    let prevFine: RoadNode = n;
    for (let k = 1; k <= segs; k++) {
      let nextFine: RoadNode;
      if (k < segs) {
        // The original evaluates `Bp.getPoint(Sr + Sr * A.t)` with `Sr = 1/3`.
        // Three.js maps a curve parameter `t` to segment `floor(3t)` with local
        // weight `3t - 1`, so that call is segment 1 (`n` -> `next`) at weight
        // `A.t = k / segs`; the helper below takes the segment weight directly.
        const point = centripetalCatmullRom(p0, p1, p2, p3, k / segs);
        nextFine = this.makeFineNode(point, n, next);
        this.fineNodes.push(nextFine);
      } else {
        nextFine = next;
      }
      prevFine.nextFine = nextFine;
      nextFine.prevFine = prevFine;
      const before = prevFine.prevFine;
      if (before) {
        const dx = nextFine.p.x - before.p.x;
        const dz = nextFine.p.z - before.p.z;
        const len = Math.sqrt(dx * dx + dz * dz);
        prevFine.n.x = -dz / len;
        prevFine.n.z = dx / len;
      }
      prevFine = nextFine;
    }
    this.emitFineMid(next);
    this.applyNodeShadows(n);
    if (this.config.markings) this.markings.extendFine(n);
  }

  /**
   * Recovered `Mr.extendFine` post-step: the tree-shadow density on each side
   * of the span's start node (`P0.getShadowDensityAt` at `+/- n * roadWidth`),
   * faded by the node's height above its smoothed height and by the lateral
   * gradient, cleared on bridges, then interpolated across the previous span's
   * fine samples.
   */
  private applyNodeShadows(n: RoadNode): void {
    const density = this.shadowDensity;
    const width = this.config.halfWidth;
    if (density) {
      const left = density(n.p.x - n.n.x * width, n.p.z - n.n.z * width);
      const right = density(n.p.x + n.n.x * width, n.p.z + n.n.z * width);
      n.shadowLeft = n.shadowLeft ? Math.max(n.shadowLeft, left) : left;
      n.shadowRight = n.shadowRight ? Math.max(n.shadowRight, right) : right;
    }
    const th = n.p.y - n.h;
    if (th < SHADOW_HEIGHT_FADE) {
      let tgLeft = 1;
      let tgRight = 1;
      if (n.g < 0) tgLeft = Math.max(0, 1 - n.g / -SHADOW_GRADIENT_LIMIT);
      else tgRight = Math.max(0, 1 - n.g / SHADOW_GRADIENT_LIMIT);
      n.shadowLeft *= Math.min(th / SHADOW_HEIGHT_FADE, tgLeft);
      n.shadowRight *= Math.min(th / SHADOW_HEIGHT_FADE, tgRight);
    }
    if (n.bridge) {
      n.shadowLeft = 0;
      n.shadowRight = 0;
    }
    const prev = n.prev;
    if (prev && prev.fs > 0) {
      const fs = prev.fs + 1;
      let nn: RoadNode | null = prev.nextFine;
      for (let i = 1; i < fs && nn; i++) {
        const l = i / fs;
        nn.shadowLeft = n.shadowLeft * l + prev.shadowLeft * (1 - l);
        nn.shadowRight = n.shadowRight * l + prev.shadowRight * (1 - l);
        nn = nn.nextFine;
      }
    }
  }

  private makeFineNode(point: Vector3, from: RoadNode, to: RoadNode): RoadNode {
    const node = new RoadNode(false, from.i, point, { x: to.n.x, z: to.n.z });
    node.index = this.fineSerial++;
    node.midIndex = from.midIndex;
    node.next = to;
    node.prev = from;
    node.a = from.a;
    node.da = to.da / Math.max(1, from.fs);
    node.curvature = to.da / this.config.nodeSpacing;
    node.g = to.g;
    node.gf = to.gf;
    node.bridge = from.bridge || to.bridge;
    return node;
  }

  /** Append a midline node to the fine view (the same object, not a copy). */
  private emitFineMid(ref: RoadNode): void {
    ref.index = this.fineSerial++;
    this.midFineIndex.set(ref.i, ref.index);
    this.fineNodes.push(ref);
  }

  // ---------------------------------------------------------------------
  // Public array sync and driving hooks.
  // ---------------------------------------------------------------------

  private pushMidNode(ref: RoadNode): void {
    ref.midIndex = this.midSerial++;
    ref.curvature = ref.da / this.config.nodeSpacing;
    this.midNodes.push(ref);
  }

  /** Absolute fine index of the first sample in `fineNodes`. */
  private get fineBase(): number {
    return this.fineNodes.length ? this.fineNodes[0]!.index : this.fineSerial;
  }

  /** Place of an absolute fine index in `fineNodes` (negative once pruned). */
  private finePosition(index: number): number {
    return index - this.fineBase;
  }

  /** The sample with an absolute fine index, clamped to the live chain. */
  fineAt(index: number): RoadNode | undefined {
    const last = this.fineNodes.length - 1;
    if (last < 0) return undefined;
    return this.fineNodes[Math.max(0, Math.min(last, this.finePosition(index)))];
  }

  /** Absolute fine index of the midline node with recovered index `midId`. */
  fineIndexOfMid(midId: number): number {
    const index = this.midFineIndex.get(midId);
    if (index !== undefined) return index;
    // The requested node may be beyond the current fine horizon; fall back to
    // the closest available fine node.
    return this.fineNodes[this.fineNodes.length - 1]?.index ?? 0;
  }

  /**
   * Heading used by the recovered vehicle `reset()`: it places the car on
   * `vehicleNode` but faces it along `vehicleNode.next.a` (the next 10 m
   * midline node's tangent), not the local node tangent. On a curve that is
   * up to several degrees ahead of the node heading.
   */
  startHeading(midId: number): number {
    const node = this.midNodes[midId + 1 - this.headRef.i] ?? this.midNodes[midId - this.headRef.i];
    return node?.heading ?? 0;
  }

  /** Midline node with recovered index `midId` (the head pre-roll starts at -5). */
  midNode(midId: number): RoadNode | undefined {
    return this.midNodes[midId - this.headRef.i];
  }

  /**
   * Fine samples of the span that starts at midline node `midId`: the mid node
   * itself followed by its intermediate Catmull-Rom samples. Empty when the
   * span is beyond the fine horizon.
   */
  fineSpan(midId: number): RoadNode[] {
    const start = this.midFineIndex.get(midId);
    if (start === undefined) return [];
    const from = this.finePosition(start);
    if (from < 0) return [];
    const next = this.midFineIndex.get(midId + 1);
    const stop = next !== undefined ? this.finePosition(next) : this.fineNodes.length;
    return this.fineNodes.slice(from, stop);
  }

  /** Midline node index the vehicle currently occupies. */
  get vehicleMidIndex(): number {
    return this.vehicleIndex;
  }

  /**
   * Highest midline index whose fine span has been built. Fine samples only
   * exist up to `min(tail - Mi, vehicle + fineHorizon)`.
   */
  get fineHorizonMidId(): number {
    return this.fineBuiltMid ? this.fineBuiltMid.i : this.headRef.i;
  }

  /**
   * Recovered `update()`: one generator step per frame. Extends the midline
   * while the tail is less than `es` nodes ahead of the vehicle, moves the
   * head on by one node once it trails the tail by more than `es + Pp`, and
   * extends one fine span while the fine tail is inside the fine horizon.
   */
  update(): boolean {
    let didExtend = false;
    if (this.tailRef.i < this.vehicleIndex + es) {
      didExtend = this.extendMidline();
      if (this.smoothWindowHead.i < this.tailRef.i - this.config.smoothLag) this.smoothHeight();
    }
    if (didExtend && this.tailRef.i - this.headRef.i > es + Pp) {
      const next = this.headRef.next;
      if (next) {
        // Recovered: `delete v.head`, `v.head.prev = null`, `delete v.head.prevFine`.
        this.dropHead(this.headRef, next);
        this.headRef = next;
        next.prev = null;
        next.prevFine = null;
        this.checkUpdateHeadHeightmap();
      }
    }
    const fineTail = this.fineBuiltMid;
    if (
      fineTail &&
      fineTail.i < this.vehicleIndex + this.config.fineHorizon &&
      fineTail.i < this.tailRef.i - Mi
    ) {
      // One span per update, as in the original. `tail - Mi` guarantees that
      // the span's end and the node after it exist.
      const next = fineTail.next;
      if (next && next.next) {
        this.extendFine(fineTail, next);
        this.fineBuiltMid = next;
      }
    }
    return didExtend;
  }

  /**
   * Recovered `updateProgress` (nodes/3.da2ad8c8.js:1054-1115): the vehicle's
   * node advance. The node moves on when the car is closer to the node two
   * ahead than to its own; a car more than 120 m away is "rogue" and every 60
   * frames re-targets the closest node within 100 nodes ahead. A car that is
   * on the road but more than 20 m from its node is checked against the road's
   * heading (`wrongWay`) and its direction of travel (`reversingTooFar`); the
   * prompts those checks raise are returned for the HUD to show.
   */
  advanceVehicleNode(
    position: Vector3,
    vehicle: { onRoad: boolean; heading: number; direction: number; speed: number },
  ): RoadProgress {
    this.vehicleNodeDidChange = false;
    let prompt: RoadProgressPrompt = null;
    const node = this.vehicleNodeRef;
    if (node.i < this.targetVehicleNodeIndex && node.next) {
      this.wrongWay = false;
      this.vehicleNodeRef = node.next;
      this.vehicleIndex = node.next.i;
      this.vehicleNodeDidChange = true;
      return { didChange: true, prompt };
    }
    const d1 = position.distanceToSquared(node.p);
    const ahead = node.next?.next;
    const d2 = ahead ? position.distanceToSquared(ahead.p) : d1;
    this.isRogue = false;
    if (d2 > ROGUE_DISTANCE_SQ) {
      this.isRogue = true;
      this.nodeCheckFrame--;
      if (this.nodeCheckFrame <= 0) {
        this.nodeCheckFrame = 60;
        const closest = coarseLookup(position.x, position.z, node, this.vehicleLookup);
        if (closest.n.i > node.i && closest.n.i < node.i + 100) {
          if (this.targetVehicleNodeIndex !== closest.n.i) {
            debugLog.add("VEHICLE: Leaping ahead to node " + closest.n.i);
          }
          this.targetVehicleNodeIndex = closest.n.i;
        }
      }
    } else if (d2 < d1 && node.next) {
      this.wrongWay = false;
      prompt = "clear";
      this.vehicleNodeRef = node.next;
      this.vehicleIndex = node.next.i;
      this.vehicleNodeDidChange = true;
    } else if (d1 > OFFROAD_DISTANCE_SQ && vehicle.onRoad) {
      this.isRogue = true;
      const alignment = this.alignment(position, node, vehicle.heading);
      if (this.wrongWay) {
        if (alignment < 0.5) {
          this.wrongWay = false;
          prompt = "clear";
        }
      } else if (alignment > 1.8) {
        this.wrongWay = true;
        prompt = "uturn";
      }
      if (!this.wrongWay && alignment < 1 && vehicle.direction < 0 && vehicle.speed > 5) {
        this.reversingTooFar = true;
        prompt = "onward";
      }
      if (this.reversingTooFar && vehicle.direction > 0) {
        this.reversingTooFar = false;
        prompt = "clear";
      }
    } else if (this.wrongWay) {
      if (this.alignment(position, node, vehicle.heading) < 1) {
        this.wrongWay = false;
        prompt = "clear";
      } else {
        this.isRogue = true;
      }
    } else if (this.reversingTooFar) {
      this.reversingTooFar = false;
      prompt = "clear";
    }
    return { didChange: this.vehicleNodeDidChange, prompt };
  }

  /**
   * Recovered `gt.alignment = Math.abs(gt.closest.n.a + H.heading)`: the angle
   * between the road's heading at the closest node and the car's. The original
   * adds because its vehicle heading is stored with the opposite sign to the
   * node angle; the reconstruction stores both the same way round, so it takes
   * the difference, normalised to +-pi.
   */
  private alignment(position: Vector3, node: RoadNode, heading: number): number {
    const closest = coarseLookup(position.x, position.z, node, this.vehicleLookup);
    const delta = closest.n.a - heading;
    return Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta)));
  }

  /**
   * Drop the span that starts at the old head from the two views. The caller
   * cuts the chain links; nothing else in the road keeps the nodes, so they
   * are left to the garbage collector as in the original.
   */
  private dropHead(old: RoadNode, next: RoadNode): void {
    if (this.midNodes[0] === old) this.midNodes.shift();
    this.midFineIndex.delete(old.i);
    const keep = next.index >= 0 ? this.finePosition(next.index) : 0;
    if (keep > 0) this.fineNodes.splice(0, keep);
  }

  /** Nearest centreline sample around a world position. */
  nearest(position: Vector3, hint = this.fineBase, window = 80): { node: RoadNode; distance: number; index: number } {
    const last = this.fineNodes.length - 1;
    const centre = Math.max(0, Math.min(last, this.finePosition(hint)));
    const start = Math.max(0, centre - window);
    const end = Math.min(last, centre + window);
    let best = start;
    let bestD = Infinity;
    for (let i = start; i <= end; i++) {
      const n = this.fineNodes[i];
      if (!n) continue;
      const d = (n.position.x - position.x) ** 2 + (n.position.z - position.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const node = this.fineNodes[best] as RoadNode;
    return { node, distance: Math.sqrt(bestD), index: node?.index ?? -1 };
  }
}

/** Three.js centripetal Catmull-Rom (`CatmullRomCurve3`) at one segment. */
function centripetalCatmullRom(p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3, u: number): Vector3 {
  const dist2 = (a: Vector3, b: Vector3): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
  let t0 = dist2(p0, p1) ** 0.25;
  let t1 = dist2(p1, p2) ** 0.25;
  let t2 = dist2(p2, p3) ** 0.25;
  if (t1 < 0.0001) t1 = 1;
  if (t0 < 0.0001) t0 = t1;
  if (t2 < 0.0001) t2 = t1;
  const axis = (a0: number, a1: number, a2: number, a3: number): number => {
    let d = (a1 - a0) / t0 - (a2 - a0) / (t0 + t1) + (a2 - a1) / t1;
    let e = (a2 - a1) / t1 - (a3 - a1) / (t1 + t2) + (a3 - a2) / t2;
    d *= t1;
    e *= t1;
    // three.js CubicPoly.init(x0, x1, t0, t1): c0 = x0, c1 = t0 (tangent).
    const c0 = a1;
    const c1 = d;
    const c2 = -3 * a1 + 3 * a2 - 2 * d - e;
    const c3 = 2 * a1 - 2 * a2 + d + e;
    const u2 = u * u;
    const u3 = u2 * u;
    return c0 + c1 * u + c2 * u2 + c3 * u3;
  };
  return new Vector3(axis(p0.x, p1.x, p2.x, p3.x), axis(p0.y, p1.y, p2.y, p3.y), axis(p0.z, p1.z, p2.z, p3.z));
}

export function smoothLerp(t: number): number {
  return -1 * (3 - t * 2) * t * t + 1;
}
