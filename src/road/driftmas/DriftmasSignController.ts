import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Float32BufferAttribute, Mesh, Vector3 } from "three";
import type { Material } from "three";
import type { DriftmasConfig } from "../../config/DriftmasConfig";
import type { RoadNode } from "../RoadNode";
import type { RoadPath } from "../RoadPath";
import type { RoadsideObjectManager } from "../walls/RoadsideObjects";

/**
 * Driftmas road signs — the recovered `u8` sign controller
 * (`SettingsManager.a31845d6.js:20452-20556`), its `H3` sign mesh (20570-20702)
 * and the generators `Lo` (turns, 20703-20771), `To` (gradients, 20772-20824)
 * and `Ro` (chevrons, 20825-20912).
 *
 * The controller walks a `root` node from the vehicle's node to
 * `vehicleIndex + signLookahead` and feeds every node to the generators. Each
 * generator keeps its own head/tail window over the midline and decides where
 * a sign belongs; the controller owns the placement (`placeSign`), the sign
 * pool and the merge rule that stacks a second sign on the previous sign's
 * post.
 *
 * Differences from the Hills sign controller (`N7`, ported in
 * `src/road/signs/SignController.ts`): signs stand on the right by default, the
 * gradient signs come in one steepness only, and the checkpoint generator
 * `Eo` (20913-20922) is left out — its `update` is empty and the groups it
 * creates are never used, so the controller's calls to it do nothing.
 *
 * Original quirks that are kept:
 * - The original's intermediate fine samples carry no `i`, so both index
 *   comparisons in `placeSign` are false for them; only a midline node can
 *   join the last post or be moved to the next node.
 * - `To` stores `curHillDir = 0` for a descent, so the "hill ended" test
 *   (`curHillDir < 0 && taildH > 0`) never fires on a descent.
 * - `u8.reset` disposes the sign geometries but leaves `signPool` populated.
 * - `Z0.addCustom` takes an unused fourth argument, for which `placeSign`
 *   passes `I.vehicleIndex`.
 */

/** Recovered `l1`: the atlas cell of every sign variant. */
export const DriftmasSignVariant = {
  Left: 0,
  Right: 1,
  LeftDouble: 2,
  RightDouble: 3,
  Uphill15: 4,
  Slippery: 5,
  Downhill15: 6,
  Uneven: 7,
  ChevronLeft: 8,
  ChevronRight: 9,
} as const;
export type DriftmasSignVariant = (typeof DriftmasSignVariant)[keyof typeof DriftmasSignVariant];

/** Recovered `Kt`: sign face height, also the step between stacked signs. */
const SIGN_HEIGHT = 0.7;
/** Recovered `D1`: half the sign face width — the faces are square. */
const SIGN_HALF_WIDTH = SIGN_HEIGHT / 2;
/** Recovered `H5`: how far the post reaches below the node. */
const POST_BOTTOM = -0.2;
/** Recovered `L1`: height of the sign face's bottom edge above the node. */
const SIGN_BOTTOM = 1.8;
/** Recovered `e1`: half the post's width, and the sign faces' z offset. */
const POST_HALF_WIDTH = 0.04;
/** The post's front faces sit just behind the sign faces. */
const POST_FACE_INSET = 0.01;
/** Recovered `No`: default distance from the road edge to the post. */
const SIGN_OFFSET = 0.6;
/** Recovered `Do`: the sign faces along the node normal. */
const FACING_ROTATION = -Math.PI / 2;
/** Recovered `J0` / `t1`: the atlas is six columns by two rows. */
const CELL_U = 1 / 6;
const CELL_V = 1 / 2;
/** Recovered `B5` / `Z5`: chevrons sit lower and further from the road. */
const CHEVRON_SINK = 1;
const CHEVRON_OFFSET = 1;

/**
 * Recovered `H3`: one sign — a front face, a back face and a triangular post
 * — on its own clone of the shared proto geometry, because `setVariant`
 * rewrites the clone's UVs. The material (`tt`) is a Lambert material on the
 * signs atlas with flat shading and an alpha test.
 */
export class DriftmasSignMesh {
  /** The geometry every sign clones; disposed by `DriftmasSignController.destroy`. */
  static readonly protoGeo: BufferGeometry = DriftmasSignMesh.makeProtoGeo();

  readonly geo: BufferGeometry;
  readonly mesh: Mesh;
  private readonly uvs: Float32Array;
  private curVariant: DriftmasSignVariant | null = null;

  constructor(material: Material) {
    this.geo = DriftmasSignMesh.protoGeo.clone();
    this.uvs = (this.geo.getAttribute("uv") as BufferAttribute).array as Float32Array;
    // Unlike the Hills sign mesh, `H3` leaves the mesh's matrix auto-update on.
    this.mesh = new Mesh(this.geo, material);
  }

  /** Recovered `ne.makeProtoGeo`: 14 vertices, 12 triangles. */
  static makeProtoGeo(): BufferGeometry {
    const w = SIGN_HALF_WIDTH;
    const top = SIGN_BOTTOM + SIGN_HEIGHT;
    const bottom = SIGN_BOTTOM;
    const z = POST_HALF_WIDTH;
    const postZ = z - POST_FACE_INSET;
    const positions = [
      // Front face: top-left, top-right, bottom-left, bottom-right.
      -w, top, z,
      w, top, z,
      -w, bottom, z,
      w, bottom, z,
      // Back face: the same quad wound the other way, x mirrored.
      w, top, z,
      -w, top, z,
      w, bottom, z,
      -w, bottom, z,
      // Post: a triangular prism whose front edge sits behind the faces. It
      // reaches up to the middle of the sign faces (`L1 + D1`), so it never
      // shows above the plate.
      z, bottom + w, postZ,
      -z, bottom + w, postZ,
      0, bottom + w, -z,
      z, POST_BOTTOM, postZ,
      -z, POST_BOTTOM, postZ,
      0, POST_BOTTOM, -z,
    ];
    const uvs = [
      // Front face: atlas column 1, top row.
      CELL_U, CELL_V * 2,
      CELL_U * 2, CELL_V * 2,
      CELL_U, CELL_V,
      CELL_U * 2, CELL_V,
      // Back face: atlas column 0, top row.
      0, CELL_V * 2,
      CELL_U, CELL_V * 2,
      0, CELL_V,
      CELL_U, CELL_V,
      // Post: a strip of the grey post cell in column 0.
      0.06, 0.48,
      0.08, 0.48,
      0.1, 0.48,
      0.06, 0,
      0.08, 0,
      0.1, 0,
    ];
    const index = [
      0, 2, 1, 1, 2, 3,
      4, 6, 5, 5, 6, 7,
      8, 9, 11, 11, 9, 12,
      9, 10, 12, 12, 10, 13,
      10, 8, 13, 13, 8, 11,
    ];
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
    (geometry.getAttribute("uv") as BufferAttribute).setUsage(DynamicDrawUsage);
    geometry.setIndex(index);
    return geometry;
  }

  /** Points the faces at the variant's atlas cell and the post at its strip. */
  setVariant(variant: DriftmasSignVariant): void {
    if (variant === this.curVariant) return;
    const uvs = this.uvs;
    // Even variants use the atlas' top row, odd ones the bottom row; the
    // column is 1 + floor(variant / 2), leaving column 0 for the post.
    const row = variant % 2 === 0 ? 1 : 0;
    const column = 1 + Math.floor(variant / 2);
    uvs[0] = CELL_U * column;
    uvs[1] = CELL_V * (row + 1);
    uvs[2] = CELL_U * (column + 1);
    uvs[3] = CELL_V * (row + 1);
    uvs[4] = CELL_U * column;
    uvs[5] = CELL_V * row;
    uvs[6] = CELL_U * (column + 1);
    uvs[7] = CELL_V * row;
    if (variant === DriftmasSignVariant.ChevronLeft || variant === DriftmasSignVariant.ChevronRight) {
      // Chevrons have no post: the post maps to the transparent top-left cell.
      uvs[8] = 0;
      uvs[9] = CELL_V;
      uvs[10] = CELL_U;
      uvs[11] = CELL_V;
      uvs[12] = 0;
      uvs[13] = 0;
      uvs[14] = CELL_U;
      uvs[15] = 0;
    } else {
      // Inset the faces by a texel so the cell edge never bleeds, and map the
      // post to the full-height post cell.
      uvs[0] = CELL_U * column + 0.001;
      uvs[2] = CELL_U * (column + 1) - 0.001;
      uvs[4] = CELL_U * column + 0.001;
      uvs[6] = CELL_U * (column + 1) - 0.001;
      uvs[8] = 0;
      uvs[9] = CELL_V * 2;
      uvs[10] = CELL_U;
      uvs[11] = CELL_V * 2;
      uvs[12] = 0;
      uvs[13] = CELL_V;
      uvs[14] = CELL_U;
      uvs[15] = CELL_V;
    }
    this.curVariant = variant;
    (this.geo.getAttribute("uv") as BufferAttribute).needsUpdate = true;
  }
}

/** The controller's `placeSign`, as the generators receive it. */
export type DriftmasPlaceSign = (
  node: RoadNode,
  variant: DriftmasSignVariant,
  canMerge?: boolean,
  side?: number | null,
  sink?: number,
  offset?: number,
) => DriftmasSignMesh;

/** Recovered `J3`: a head/tail window over the midline that places signs. */
abstract class SignGenerator {
  head!: RoadNode;
  tail!: RoadNode;
  placeSign: DriftmasPlaceSign = () => {
    throw new Error("placeSign is replaced by the controller's bound method");
  };

  constructor(placeSign: DriftmasPlaceSign) {
    this.placeSign = placeSign;
  }

  init(_node: RoadNode, _roadStyle: number): void {}
  update(_node: RoadNode): void {}
}

/** Recovered `Lo`: turn signs, upgraded to the double variant on an S-bend. */
class TurnSignGenerator extends SignGenerator {
  lookaheadHorizon = 5;
  turnThreshold = 1.2;
  discardThreshold = 0.4;
  minSpacing = 10;
  placementMargin = 3;
  /** Sum of `da` over the nodes from `head` to `tail`, both included. */
  dA = 0;
  lastIndex = this.minSpacing;
  lastSignDir = 0;
  lastSign: DriftmasSignMesh | null = null;
  lastSignWasSingle = false;
  turnDir = 0;
  placementNode!: RoadNode;
  placementDA = 0;

  override init(node: RoadNode, roadStyle: number): void {
    this.head = node;
    this.tail = node;
    this.dA += this.head.da;
    for (; this.tail.i < this.head.i + this.lookaheadHorizon; ) {
      this.update(this.head);
    }
    // Applied after the window is primed, so the first nodes use the defaults.
    if (roadStyle == 1) {
      this.turnThreshold = 0.5;
      this.lookaheadHorizon = 10;
      this.minSpacing = 20;
      this.placementMargin = 6;
    } else if (roadStyle == 3) {
      this.turnThreshold = 1.6;
      this.lookaheadHorizon = 5;
      this.placementMargin = 4;
    }
  }

  override update(node: RoadNode): void {
    if (node.i > this.head.i) {
      this.dA -= this.head.da;
      this.head = this.head.next!;
    }
    if (this.tail.i < this.head.i + this.lookaheadHorizon) {
      this.tail = this.tail.next!;
      this.dA += this.tail.da;
      this.turnDir = this.dA < 0 ? 1 : -1;
      if (this.dA < -this.turnThreshold || this.dA > this.turnThreshold) {
        if (this.tail.i - this.lastIndex >= this.minSpacing) {
          this.placementNode = this.head;
          this.placementDA = this.head.da;
          for (let step = 0; step < this.placementMargin; step++) {
            this.placementNode = this.placementNode.prev!;
            this.placementDA += this.placementNode.da;
          }
          // The sign belongs before the turn: skip it when the road was
          // already turning that way at the placement node.
          if (Math.sign(this.placementDA) == this.turnDir && Math.abs(this.placementDA) > this.discardThreshold) {
            return;
          }
          this.lastSign = this.placeSign(
            this.placementNode,
            this.turnDir < 0 ? DriftmasSignVariant.Left : DriftmasSignVariant.Right,
          );
          this.lastIndex = this.tail.i;
          this.lastSignDir = this.turnDir;
          this.lastSignWasSingle = true;
        } else if (this.lastSignWasSingle && this.lastSignDir != this.turnDir) {
          // A second bend in the other direction inside the spacing: the
          // previous sign becomes a double bend.
          this.lastSign!.setVariant(
            this.lastSignDir > 0 ? DriftmasSignVariant.RightDouble : DriftmasSignVariant.LeftDouble,
          );
          this.lastSignWasSingle = false;
        }
      }
    }
  }
}

/** Recovered `To`: gradient signs for climbs and descents steeper than 15 %. */
class GradientSignGenerator extends SignGenerator {
  lookaheadHorizon = 10;
  minSpacing = this.lookaheadHorizon * 2;
  lookaheadDist = this.lookaheadHorizon * 10;
  dH = 0;
  taildH = 0;
  climbing = false;
  steepness = 0;
  onHill = false;
  curHillDir = 0;
  lastSignIndex = -this.minSpacing;

  override init(node: RoadNode): void {
    this.head = node;
    for (this.tail = node; this.tail.i < this.head.i + this.lookaheadHorizon; ) {
      this.tail = this.tail.next!;
    }
  }

  override update(node: RoadNode): void {
    if (node.i == this.head.i) return;
    this.head = this.head.next!;
    this.tail = this.tail.next!;
    this.dH = this.tail.p.y - this.head.p.y;
    this.climbing = this.dH > 0;
    this.steepness = Math.abs(this.dH) / this.lookaheadDist;
    this.steepness = this.steepness > 0.15 ? 1 : 0;
    this.taildH = this.tail.p.y - this.tail.prev!.p.y;
    if (this.onHill) {
      if ((this.curHillDir > 0 && this.taildH < 0) || (this.curHillDir < 0 && this.taildH > 0)) {
        this.onHill = false;
      }
    } else if (this.steepness > 0 && this.tail.i - this.lastSignIndex > this.minSpacing) {
      this.onHill = true;
      this.curHillDir = this.climbing ? 1 : 0;
      this.lastSignIndex = this.tail.i;
      // The sign is placed three nodes back, or at the head when the chain
      // does not reach that far.
      const threeBack = this.head.prev?.prev?.prev;
      this.placeSign(
        threeBack ?? this.head,
        this.climbing ? DriftmasSignVariant.Uphill15 : DriftmasSignVariant.Downhill15,
      );
    }
  }
}

/** Recovered `Ro`: three chevrons on the outside of a sharp bend. */
class ChevronSignGenerator extends SignGenerator {
  lookaheadHorizon = 4;
  priorThreshold = 0.5;
  threshold = 0.28;
  nextThreshold = 0.12;
  /** Sum of `|da|` over the nodes from `head` up to, but not including, `tail`. */
  da = 0;
  lastPlaced = -5;
  minSpacing = 10;
  chevDir = 0;
  placementNode!: RoadNode;
  fineNode!: RoadNode;
  fineNodeCount = 0;
  secondChevNode: RoadNode | null = null;
  thirdChevNode: RoadNode | null = null;

  override init(node: RoadNode, roadStyle: number): void {
    this.head = node;
    this.tail = node;
    this.da = Math.abs(this.head.da);
    if (roadStyle == 1) {
      this.threshold = 0.2;
      this.nextThreshold = 0.1;
      this.priorThreshold = 0.8;
    } else if (roadStyle == 3) {
      this.threshold = 0.34;
      this.nextThreshold = 0.15;
      this.priorThreshold = 0.6;
    }
    for (; this.tail.i < this.head.i + this.lookaheadHorizon; ) {
      this.update(this.head);
    }
  }

  override update(node: RoadNode): void {
    if (node.i > this.head.i) {
      this.da -= Math.abs(this.head.da);
      this.head = this.head.next!;
    }
    if (this.tail.i < this.head.i + this.lookaheadHorizon) {
      this.tail = this.tail.next!;
      const tail = this.tail;
      const next = tail.next!;
      if (
        node.i - this.lastPlaced > this.minSpacing &&
        this.da < this.priorThreshold &&
        Math.abs(tail.da) > this.threshold &&
        Math.abs(next.da) > this.nextThreshold &&
        Math.sign(tail.da) == Math.sign(next.da)
      ) {
        this.chevDir = tail.da < 0 ? 1 : -1;
        // The chevrons follow the bend at fine resolution: the 4th and 8th
        // fine node of the span before the tail, if the span is that long.
        this.placementNode = tail.prev!;
        this.fineNode = this.placementNode;
        this.fineNodeCount = 0;
        this.secondChevNode = null;
        this.thirdChevNode = null;
        for (; this.fineNode.i != tail.i; ) {
          this.fineNode = this.fineNode.nextFine!;
          this.fineNodeCount++;
          if (this.fineNodeCount == 4) {
            this.secondChevNode = this.fineNode;
          } else if (this.fineNodeCount == 8) {
            this.thirdChevNode = this.fineNode;
          }
        }
        if (this.thirdChevNode) {
          this.lastPlaced = node.i;
          const variant =
            this.chevDir < 0 ? DriftmasSignVariant.ChevronLeft : DriftmasSignVariant.ChevronRight;
          const side = -this.chevDir;
          this.placeSign(this.placementNode, variant, false, side, CHEVRON_SINK, CHEVRON_OFFSET);
          this.placeSign(this.secondChevNode!, variant, false, side, CHEVRON_SINK, CHEVRON_OFFSET);
          this.placeSign(this.thirdChevNode, variant, false, side, CHEVRON_SINK, CHEVRON_OFFSET);
        }
      }
      this.da += Math.abs(tail.da);
    }
  }
}

export interface DriftmasSignContext {
  /** Recovered `I`. */
  road: RoadPath;
  /** Recovered `Z0`: the shared roadside object manager. */
  objects: RoadsideObjectManager;
  /**
   * The scene's config: the road width (`S0`), `signLookahead` (`Le`) and
   * `signRetireHorizon` (`aa`).
   */
  config: DriftmasConfig;
  /** Recovered `w0.roadStyle`: 1 and 3 change the turn and chevron thresholds. */
  roadStyle: number;
  /** Recovered `sa` (`tt`). */
  material: Material;
}

/** Recovered `u8`. */
export class DriftmasSignController {
  private root!: RoadNode;
  private turnGenerator?: TurnSignGenerator;
  private gradGenerator?: GradientSignGenerator;
  private chevGenerator?: ChevronSignGenerator;
  private readonly placementPos = new Vector3();
  private readonly signPool: DriftmasSignMesh[] = [];
  private readonly signMeshes: DriftmasSignMesh[] = [];
  private lastSignNode: RoadNode | undefined = undefined;
  private canMergeLast = true;
  /** Nodes within which a sign joins the last post. */
  private readonly minSpacing = 3;

  constructor(private readonly context: DriftmasSignContext) {}

  /** Returns true, as the original load job does. */
  initialise(): boolean {
    const { road, roadStyle } = this.context;
    this.turnGenerator = new TurnSignGenerator(this.placeSign.bind(this));
    this.turnGenerator.init(road.vehicleNode, roadStyle);
    this.gradGenerator = new GradientSignGenerator(this.placeSign.bind(this));
    this.gradGenerator.init(road.vehicleNode);
    this.chevGenerator = new ChevronSignGenerator(this.placeSign.bind(this));
    this.chevGenerator.init(road.vehicleNode, roadStyle);
    this.root = road.vehicleNode;
    while (this.root.i - road.vehicleIndex < this.context.config.signLookahead) this.advance();
    return true;
  }

  /**
   * Places one sign at `node`. With `canMerge` a sign within `minSpacing`
   * nodes of the previous one is stacked 0.7 m lower on the same post; two
   * signs on the same node are moved to the next node instead. `side` is 1
   * (the default) or -1 along the node normal; `sink` lowers and `offset`
   * widens the placement.
   */
  placeSign(
    node: RoadNode,
    variant: DriftmasSignVariant,
    canMerge = true,
    side: number | null = null,
    sink = 0,
    offset = SIGN_OFFSET,
  ): DriftmasSignMesh {
    const { objects, config } = this.context;
    let sign: DriftmasSignMesh;
    if (this.signPool.length) {
      sign = this.signPool.pop()!;
    } else {
      sign = new DriftmasSignMesh(this.context.material);
      this.signMeshes.push(sign);
    }
    sign.setVariant(variant);
    this.placementPos.copy(node.p);
    let target = node;
    const last = this.lastSignNode;
    // The original's intermediate fine samples carry no `i`, so both index
    // comparisons below are false for them: only a midline node can join the
    // last post or be moved to the next node.
    if (last && node.isMid) {
      if (canMerge && this.canMergeLast && node.i - last.i < this.minSpacing) {
        target = last;
        this.placementPos.copy(target.p);
        this.placementPos.y -= SIGN_HEIGHT;
      } else if (node.i == last.i) {
        target = node.next!;
        this.placementPos.copy(target.p);
      }
    }
    const lateral = (side ?? 1) * (config.roadWidth + offset);
    this.placementPos.x += lateral * target.n.x;
    this.placementPos.y -= sink;
    this.placementPos.z += lateral * target.n.z;
    // The sign is oriented by, and retires with, the midline node that starts
    // the span `target` belongs to.
    const anchor = target.next!.prev!;
    objects.addCustom(sign.mesh, this.placementPos, FACING_ROTATION - anchor.a, anchor.i + config.signRetireHorizon, () => {
      this.retireSign(sign);
    });
    this.lastSignNode = anchor;
    this.canMergeLast = canMerge;
    return sign;
  }

  private retireSign(sign: DriftmasSignMesh): void {
    sign.mesh.visible = false;
    this.signPool.push(sign);
  }

  update(): void {
    const limit = this.context.road.vehicleIndex + this.context.config.signLookahead;
    if (this.root.i < limit) {
      this.advance();
      if (this.root.i < limit) {
        while (this.root.i < limit) this.advance();
      }
    }
  }

  private advance(): void {
    this.root = this.root.next!;
    this.turnGenerator!.update(this.root);
    this.gradGenerator!.update(this.root);
    this.chevGenerator!.update(this.root);
  }

  reset(): void {
    for (const sign of this.signMeshes) sign.mesh.geometry.dispose();
    delete this.turnGenerator;
    delete this.gradGenerator;
    delete this.chevGenerator;
    this.signMeshes.length = 0;
  }

  destroy(): void {
    this.reset();
    DriftmasSignMesh.protoGeo.dispose();
  }
}
