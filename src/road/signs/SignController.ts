import {
  BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Mesh,
  MeshLambertMaterial,
  Vector3,
} from "three";
import type { BufferAttribute, Material, Texture } from "three";
import type { RoadNode } from "../RoadNode";
import type { RoadPath } from "../RoadPath";
import type { RoadsideObjectManager } from "../walls/RoadsideObjects";

/**
 * Road signs — the recovered `N7` sign controller, its `S4`/`D7` sign mesh and
 * the three generators `Ar` (turns), `vr` (gradients) and `yr` (chevrons).
 *
 * Evidence: the lazily loaded chunk `xr` of `SettingsManager.a31845d6.js`
 * (recovered as `SettingsManager.a31845d6/chunk_xr.js`, lines 169-650) and the
 * wiring in `SettingsManager.a31845d6.js:15694-15698` (load), `15834-15839`
 * (world reset), `15905` (destroy) and `16017` (per-frame update, run
 * only when the vehicle's midline index advanced).
 *
 * The controller walks a `root` node from the vehicle's node to
 * `vehicleIndex + SIGN_LOOKAHEAD` and feeds every node to the three
 * generators. Each generator keeps its own head/tail window over the midline
 * and decides where a sign belongs; the controller owns the placement
 * (`placeSign`), the sign pool and the merge rule that stacks a second sign
 * on the previous sign's post.
 *
 * Original quirks that are kept:
 * - `Ar.init` primes its window with the default thresholds and only then
 *   applies the road-style overrides.
 * - `vr` stores `curHillDir = 0` for a descent, so the "hill ended" test
 *   (`curHillDir < 0 && taildH > 0`) never fires on a descent.
 * - `N7.reset` disposes the sign geometries but leaves `signPool` populated.
 * - `Z0.addCustom` takes an unused fourth argument, for which `placeSign`
 *   passes `M.vehicleIndex`.
 */

/** Recovered `a1`: the atlas cell of every sign variant. */
export const SignVariant = {
  Left: 0,
  Right: 1,
  LeftDouble: 2,
  RightDouble: 3,
  Uphill15: 4,
  Uphill20: 5,
  Downhill15: 6,
  Downhill20: 7,
  ChevronLeft: 8,
  ChevronRight: 9,
} as const;
export type SignVariant = (typeof SignVariant)[keyof typeof SignVariant];

/** Recovered `Yt`: sign face height, also the step between stacked signs. */
const SIGN_HEIGHT = 0.7;
/** Recovered `b1`: half the sign face width — the faces are square. */
const SIGN_HALF_WIDTH = SIGN_HEIGHT / 2;
/** Recovered `z5`: how far the post reaches below the node. */
const POST_BOTTOM = -0.2;
/** Recovered `C1`: height of the sign face's bottom edge above the node. */
const SIGN_BOTTOM = 1.8;
/** Recovered `K0`: half the post's width, and the sign faces' z offset. */
const POST_HALF_WIDTH = 0.04;
/** The post's front faces sit just behind the sign faces. */
const POST_FACE_INSET = 0.01;
/** Recovered `zr`: default distance from the road edge to the post. */
const SIGN_OFFSET = 0.6;
/** Recovered `wr`: the sign faces along the node normal. */
const FACING_ROTATION = -Math.PI / 2;
/** Recovered `$0` / `Q0`: the atlas is six columns by two rows. */
const CELL_U = 1 / 6;
const CELL_V = 1 / 2;
/** Recovered `w5` / `A5`: chevrons sit lower and further from the road. */
const CHEVRON_SINK = 1;
const CHEVRON_OFFSET = 1;

/**
 * Recovered `be` (`DevMidlineGenerator.7013ef99.js:22885-22897`): a Lambert
 * material on the signs atlas with flat shading and an alpha test. The
 * emissive map is the same texture and its intensity is 0 by day.
 *
 * The original also swaps `#include <lights_pars_begin>` for an older copy of
 * that chunk (`nf`, `DevMidlineGenerator.7013ef99.js:21972-22195`). Its light
 * maths is identical to the chunk three r155 ships; only the helper signatures
 * differ, so the replacement is not ported.
 */
export function createSignMaterial(texture: Texture): MeshLambertMaterial {
  return new MeshLambertMaterial({
    map: texture,
    flatShading: true,
    alphaTest: 0.75,
    emissive: 0xffffff,
    emissiveMap: texture,
    emissiveIntensity: 0,
  });
}

/**
 * Recovered `S4` (aliased `D7`): one sign — a front face, a back face and a
 * triangular post — on its own clone of the shared proto geometry, because
 * `setVariant` rewrites the clone's UVs.
 */
export class SignMesh {
  /** The geometry every sign clones; disposed by `SignController.destroy`. */
  static readonly protoGeo: BufferGeometry = SignMesh.makeProtoGeo();

  readonly geo: BufferGeometry;
  readonly mesh: Mesh;
  private readonly uvs: Float32Array;
  private curVariant: SignVariant | null = null;

  constructor(material: Material) {
    this.geo = SignMesh.protoGeo.clone();
    this.uvs = (this.geo.getAttribute("uv") as BufferAttribute).array as Float32Array;
    this.mesh = new Mesh(this.geo, material);
    this.mesh.matrixAutoUpdate = false;
  }

  /** Recovered `S4.makeProtoGeo`: 14 vertices, 12 triangles. */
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
      // reaches up to the middle of the sign faces (`C1 + b1`), so it never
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
  setVariant(variant: SignVariant): void {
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
    if (variant === SignVariant.ChevronLeft || variant === SignVariant.ChevronRight) {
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
export type PlaceSign = (
  node: RoadNode,
  variant: SignVariant,
  canMerge?: boolean,
  side?: number | null,
  sink?: number,
  offset?: number,
) => SignMesh;

/** Recovered `R9`: a head/tail window over the midline that places signs. */
abstract class SignGenerator {
  head!: RoadNode;
  tail!: RoadNode;

  constructor(protected readonly placeSign: PlaceSign) {}

  abstract init(node: RoadNode, roadStyle: number): void;
  abstract update(node: RoadNode): void;
}

/** Recovered `Ar`: turn signs, upgraded to the double variant on an S-bend. */
class TurnSignGenerator extends SignGenerator {
  lookaheadHorizon = 5;
  turnThreshold = 1.2;
  discardThreshold = 0.4;
  minSpacing = 10;
  placementMargin = 3;
  /** Sum of `da` over the nodes in `(head, tail]`. */
  dA = 0;
  lastIndex = this.minSpacing;
  lastSignDir = 0;
  lastSign: SignMesh | null = null;
  lastSignWasSingle = false;
  turnDir = 0;

  init(node: RoadNode, roadStyle: number): void {
    this.head = node;
    this.tail = node;
    for (this.dA += this.head.da; this.tail.i < this.head.i + this.lookaheadHorizon; ) {
      this.update(this.head);
    }
    // Applied after the window is primed, so the first nodes use the defaults.
    if (roadStyle === 1) {
      this.turnThreshold = 0.5;
      this.lookaheadHorizon = 10;
      this.minSpacing = 20;
      this.placementMargin = 6;
    } else if (roadStyle === 3) {
      this.turnThreshold = 1.6;
      this.lookaheadHorizon = 5;
      this.placementMargin = 4;
    }
  }

  update(node: RoadNode): void {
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
          let placementNode = this.head;
          let placementDA = this.head.da;
          for (let step = 0; step < this.placementMargin; step++) {
            placementNode = placementNode.prev!;
            placementDA += placementNode.da;
          }
          // The sign belongs before the turn: skip it when the road was
          // already turning that way at the placement node.
          if (Math.sign(placementDA) === this.turnDir && Math.abs(placementDA) > this.discardThreshold) {
            return;
          }
          this.lastSign = this.placeSign(
            placementNode,
            this.turnDir < 0 ? SignVariant.Left : SignVariant.Right,
          );
          this.lastIndex = this.tail.i;
          this.lastSignDir = this.turnDir;
          this.lastSignWasSingle = true;
        } else if (this.lastSignWasSingle && this.lastSignDir !== this.turnDir) {
          // A second bend in the other direction inside the spacing: the
          // previous sign becomes a double bend.
          this.lastSign!.setVariant(
            this.lastSignDir > 0 ? SignVariant.RightDouble : SignVariant.LeftDouble,
          );
          this.lastSignWasSingle = false;
        }
      }
    }
  }
}

/** Recovered `vr`: gradient signs for climbs and descents steeper than 15 %. */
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
  curHillSteepness = 0;
  lastSign: SignMesh | null = null;
  lastSignIndex = -this.minSpacing;

  init(node: RoadNode): void {
    this.head = node;
    for (this.tail = node; this.tail.i < this.head.i + this.lookaheadHorizon; ) {
      this.tail = this.tail.next!;
    }
  }

  update(node: RoadNode): void {
    if (node.i === this.head.i) return;
    this.head = this.head.next!;
    this.tail = this.tail.next!;
    this.dH = this.tail.p.y - this.head.p.y;
    this.climbing = this.dH > 0;
    const gradient = Math.abs(this.dH) / this.lookaheadDist;
    this.steepness = gradient > 0.15 ? (gradient > 0.2 ? 2 : 1) : 0;
    this.taildH = this.tail.p.y - this.tail.prev!.p.y;
    if (this.onHill) {
      if ((this.curHillDir > 0 && this.taildH < 0) || (this.curHillDir < 0 && this.taildH > 0)) {
        this.onHill = false;
      } else if (this.steepness > this.curHillSteepness) {
        this.lastSign!.setVariant(
          this.curHillDir > 0 ? SignVariant.Uphill20 : SignVariant.Downhill20,
        );
      }
    } else if (this.steepness > 0 && this.tail.i - this.lastSignIndex > this.minSpacing) {
      this.onHill = true;
      this.curHillDir = this.climbing ? 1 : 0;
      this.curHillSteepness = this.steepness;
      this.lastSignIndex = this.tail.i;
      const placementNode = this.head.prev?.prev?.prev ?? this.head;
      const steep = this.steepness === 2;
      this.lastSign = this.placeSign(
        placementNode,
        steep
          ? this.climbing
            ? SignVariant.Uphill20
            : SignVariant.Downhill20
          : this.climbing
            ? SignVariant.Uphill15
            : SignVariant.Downhill15,
      );
    }
  }
}

/** Recovered `yr`: three chevrons on the outside of a sharp bend. */
class ChevronSignGenerator extends SignGenerator {
  lookaheadHorizon = 4;
  priorThreshold = 0.5;
  threshold = 0.28;
  nextThreshold = 0.12;
  /** Sum of `|da|` over the nodes in `(head, tail]`. */
  da = 0;
  lastPlaced = -5;
  minSpacing = 10;
  chevDir = 0;

  init(node: RoadNode, roadStyle: number): void {
    this.head = node;
    this.tail = node;
    this.da = Math.abs(this.head.da);
    if (roadStyle === 1) {
      this.threshold = 0.2;
      this.nextThreshold = 0.1;
      this.priorThreshold = 0.8;
    } else if (roadStyle === 3) {
      this.threshold = 0.34;
      this.nextThreshold = 0.15;
      this.priorThreshold = 0.6;
    }
    while (this.tail.i < this.head.i + this.lookaheadHorizon) {
      this.update(this.head);
    }
  }

  update(node: RoadNode): void {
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
        Math.sign(tail.da) === Math.sign(next.da)
      ) {
        this.chevDir = tail.da < 0 ? 1 : -1;
        // The chevrons follow the bend at fine resolution: the 4th and 8th
        // fine node of the span before the tail, if the span is that long.
        const placementNode = tail.prev!;
        let fineNode = placementNode;
        let fineNodeCount = 0;
        let secondChevNode: RoadNode | null = null;
        let thirdChevNode: RoadNode | null = null;
        for (; fineNode.i !== tail.i; ) {
          fineNode = fineNode.nextFine!;
          fineNodeCount++;
          if (fineNodeCount === 4) {
            secondChevNode = fineNode;
          } else if (fineNodeCount === 8) {
            thirdChevNode = fineNode;
          }
        }
        if (thirdChevNode) {
          this.lastPlaced = node.i;
          const variant = this.chevDir < 0 ? SignVariant.ChevronLeft : SignVariant.ChevronRight;
          const side = -this.chevDir;
          this.placeSign(placementNode, variant, false, side, CHEVRON_SINK, CHEVRON_OFFSET);
          this.placeSign(secondChevNode!, variant, false, side, CHEVRON_SINK, CHEVRON_OFFSET);
          this.placeSign(thirdChevNode, variant, false, side, CHEVRON_SINK, CHEVRON_OFFSET);
        }
      }
      this.da += Math.abs(tail.da);
    }
  }
}

export interface SignContext {
  road: RoadPath;
  /** Recovered `Z0`: the shared roadside object manager. */
  objects: RoadsideObjectManager;
  /** Recovered `aL`: the road width. */
  roadWidth: number;
  /** Recovered `W.roadStyle`. */
  roadStyle: number;
  /** Recovered `be`. */
  material: Material;
  /** Recovered `SIGN_LOOKAHEAD` (`bf`). */
  lookahead: number;
  /** Recovered `SIGN_RETIRE_HORIZON` (`bg`). */
  retireHorizon: number;
}

/** Recovered `N7`. */
export class SignController {
  private root!: RoadNode;
  private turnGenerator!: TurnSignGenerator;
  private gradGenerator!: GradientSignGenerator;
  private chevGenerator!: ChevronSignGenerator;
  private readonly placementPos = new Vector3();
  private readonly signPool: SignMesh[] = [];
  private readonly signMeshes: SignMesh[] = [];
  private lastSignNode: RoadNode | null = null;
  private canMergeLast = true;
  /** Recovered `minSpacing`: nodes within which a sign joins the last post. */
  private readonly minSpacing = 3;

  constructor(private readonly context: SignContext) {}

  /** Returns true, as the original load job does. */
  initialise(): boolean {
    const { road, roadStyle } = this.context;
    this.turnGenerator = new TurnSignGenerator(this.placeSign.bind(this));
    this.turnGenerator.init(road.vehicleNode, roadStyle);
    this.gradGenerator = new GradientSignGenerator(this.placeSign.bind(this));
    this.gradGenerator.init(road.vehicleNode);
    this.chevGenerator = new ChevronSignGenerator(this.placeSign.bind(this));
    this.chevGenerator.init(road.vehicleNode, roadStyle);
    for (this.root = road.vehicleNode; this.root.i - road.vehicleIndex < this.context.lookahead; ) {
      this.advance();
    }
    return true;
  }

  /**
   * Places one sign at `node`. With `canMerge` a sign within `minSpacing`
   * nodes of the previous one is stacked 0.7 m lower on the same post; two
   * signs on the same node are moved to the next node instead. `side` is -1
   * (the default) or 1 along the node normal; `sink` lowers and `offset`
   * widens the placement.
   */
  placeSign(
    node: RoadNode,
    variant: SignVariant,
    canMerge = true,
    side: number | null = null,
    sink = 0,
    offset = SIGN_OFFSET,
  ): SignMesh {
    const { road, objects, roadWidth, retireHorizon } = this.context;
    let sign = this.signPool.pop();
    if (!sign) {
      sign = new SignMesh(this.context.material);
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
      } else if (node.i === last.i) {
        target = node.next!;
        this.placementPos.copy(target.p);
      }
    }
    const lateral = (side ?? -1) * (roadWidth + offset);
    this.placementPos.x += lateral * target.n.x;
    this.placementPos.y -= sink;
    this.placementPos.z += lateral * target.n.z;
    // The sign is oriented by, and retires with, the midline node that starts
    // the span `target` belongs to.
    const anchor = target.next!.prev!;
    objects.addCustom(sign.mesh, this.placementPos, FACING_ROTATION - anchor.a, anchor.i + retireHorizon, () => {
      this.retireSign(sign);
    });
    this.lastSignNode = anchor;
    this.canMergeLast = canMerge;
    return sign;
  }

  private retireSign(sign: SignMesh): void {
    sign.mesh.visible = false;
    this.signPool.push(sign);
  }

  update(): void {
    const limit = this.context.road.vehicleIndex + this.context.lookahead;
    if (this.root.i < limit) {
      this.advance();
      if (this.root.i < limit) {
        while (this.root.i < limit) this.advance();
      }
    }
  }

  private advance(): void {
    this.root = this.root.next!;
    this.turnGenerator.update(this.root);
    this.gradGenerator.update(this.root);
    this.chevGenerator.update(this.root);
  }

  reset(): void {
    for (const sign of this.signMeshes) sign.mesh.geometry.dispose();
    this.signMeshes.length = 0;
  }

  destroy(): void {
    this.reset();
    SignMesh.protoGeo.dispose();
  }
}
