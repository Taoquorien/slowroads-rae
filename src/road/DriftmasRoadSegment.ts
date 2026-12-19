import { BufferAttribute, DynamicDrawUsage, type Material } from "three";
import type { RoadNode } from "./RoadNode";
import { RoadSegmentBase } from "./RoadSegment";

/**
 * Driftmas road surface segment — the recovered `e2`
 * (`SettingsManager.a31845d6.js:10034-10293`), the segment the Driftmas
 * scene's SimpleRoad (`Wn`, 9966-10032) pools.
 *
 * It is the base segment plus the two attributes the Driftmas road shader
 * reads, and nothing else: there are no road markings in the Driftmas scene.
 *
 * - `bridge`: interpolated across the span between its start and end node, so
 *   the deck texture fades in over the first span of a bridge (the Hills
 *   segment takes the end node's flag for the whole span instead);
 * - `shadow`: the tree shadow density of each fine node, left then right.
 *
 * `regenerateShadows()` is left out: the original defines it, but nothing in
 * the game calls it.
 */
export class DriftmasRoadSegment extends RoadSegmentBase {
  private readonly bridgeArr: Float32Array;
  private readonly shadowArr: Float32Array;
  private bridgeIndex = 0;
  private shadowIndex = 0;

  constructor(count: number, material: Material, width: number) {
    super(count, material, width);
    const attribute = (name: string): Float32Array => {
      const buffer = new BufferAttribute(new Float32Array(this.vertCount), 1);
      buffer.setUsage(DynamicDrawUsage);
      this.geo.setAttribute(name, buffer);
      return buffer.array as Float32Array;
    };
    this.bridgeArr = attribute("bridge");
    this.shadowArr = attribute("shadow");
  }

  override initGeneration(head: RoadNode): void {
    super.initGeneration(head);
    this.bridgeIndex = 0;
    this.bridgeArr[this.bridgeIndex++] = head.bridge ? 1 : 0;
    this.bridgeArr[this.bridgeIndex++] = head.bridge ? 1 : 0;
    this.shadowIndex = 0;
    this.shadowArr[this.shadowIndex++] = head.shadowLeft;
    this.shadowArr[this.shadowIndex++] = head.shadowRight;
  }

  override finalise(vehicleIndex: number): void {
    super.finalise(vehicleIndex);
    this.geo.attributes.bridge!.needsUpdate = true;
    this.geo.attributes.shadow!.needsUpdate = true;
  }

  protected override customGenNext(node: RoadNode): void {
    this.shadowArr[this.shadowIndex++] = node.shadowLeft;
    this.shadowArr[this.shadowIndex++] = node.shadowRight;
  }

  protected override customGenFine(
    start: RoadNode,
    end: RoadNode,
    _startV: number,
    _endV: number,
    startFrac: number,
    _endFrac: number,
  ): void {
    const bridge = (start.bridge ? 1 : 0) * (1 - startFrac) + (end.bridge ? 1 : 0) * startFrac;
    this.bridgeArr[this.bridgeIndex++] = bridge;
    this.bridgeArr[this.bridgeIndex++] = bridge;
  }
}
