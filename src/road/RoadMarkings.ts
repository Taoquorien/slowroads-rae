import type { RoadNode } from "./RoadNode";
import type { RoadPath } from "./RoadPath";

/**
 * Per-node road-marking selection.
 *
 * Evidence: the recovered markings-aware midline generator `Mr`
 * (`SettingsManager.a31845d6.js:12320-12540`, `extendFine` / `updateMarkings`).
 * It keeps a trailing window of `K1` midline nodes (`markingsMargin`, 5-12 per
 * style), accumulates their turn `da`, lateral terrain gradient `g` and tree
 * shadow coverage, smooths the crest crossing of the longitudinal gradient
 * `gf`, and drives two hysteresis state machines that write
 * `paintSolidLeftWeight` / `paintSolidRightWeight` plus `paintMergeLeft` /
 * `paintMergeRight` on the midline nodes. Those flags become the road shader's
 * vertex weights: both sides solid selects the double solid line, one side
 * selects the asymmetric solid maps, a merge flag selects the merge arrow, and
 * the default layer is the dashed centre line.
 *
 * The state machine advances one midline node per fine span, exactly like the
 * original (`updateMarkings` runs at the end of every `extendFine` call for the
 * span's start node), so the tree-shadow inputs are the ones the generator had
 * when the span was built.
 */

const TREE_WINDOW = 9; // L7
/** Nodes between the end of the backwards extension and the merge arrow. */
const MERGE_STEPS = 3;

interface SolidSegment {
  start: RoadNode | null;
  end: RoadNode | null;
}

export class RoadMarkings {
  private readonly margin: number;
  private readonly halfMargin: number;
  private markingsNode: RoadNode | null = null;
  private markingsDa = 0;
  private markingsAbsDa = 0;
  private markingsGradLat = 0;
  private markingsTrees = 0;
  private markingsGradLonDiff = 0;
  private prevGradLonDiff = 0;
  private prevMarkingsDa = 0;
  private readonly prevSolidLeft: SolidSegment = { start: null, end: null };
  private readonly prevSolidRight: SolidSegment = { start: null, end: null };
  private hasSolidLineLeft = false;
  private hasSolidLineRight = false;
  private solidLineLeftExtensions: number;
  private solidLineRightExtensions: number;

  constructor(private readonly path: RoadPath) {
    this.margin = path.config.markingsMargin ?? 6;
    this.halfMargin = this.margin / 2;
    this.solidLineLeftExtensions = this.halfMargin;
    this.solidLineRightExtensions = this.halfMargin;
  }

  /** Recovered `initialise`: the window starts at the head node. */
  reset(head: RoadNode): void {
    this.markingsNode = head;
  }

  /** Recovered `updateMarkings`, called once per fine span for its start node. */
  extendFine(spanStart: RoadNode): void {
    const observed = spanStart;
    const margin = this.margin;
    this.markingsDa += observed.da;
    this.markingsAbsDa += Math.abs(observed.da);
    this.markingsGradLat += observed.g;
    this.markingsTrees += Math.min(observed.shadowLeft, observed.shadowRight);
    const node = this.markingsNode;
    if (!node || node.i > observed.i - margin + 1) return;
    const next = node.next;
    if (!next) return;
    this.classify(node, observed);
    this.markingsDa -= node.da;
    this.markingsAbsDa -= Math.abs(node.da);
    this.markingsGradLat -= node.g;
    this.markingsTrees -= Math.min(node.shadowLeft, node.shadowRight);
    this.markingsNode = next;
  }

  private classify(node: RoadNode, observed: RoadNode): void {
    const cfg = this.path.config;
    const margin = this.margin;

    let solidLineThreshold = cfg.solidLineThreshold;
    const n = this.markingsTrees / margin;
    let r = this.markingsGradLat / margin;
    if (Math.abs(r) < 0.5 || Math.sign(r) !== Math.sign(this.markingsDa)) {
      r = 0;
    } else {
      r = Math.abs(r);
      r = r < 0.5 ? 0 : Math.min(1, (r - 0.5) * 2);
    }

    const crestThreshold = cfg.solidLineCrestThreshold;
    if (Math.sign(observed.gf) === Math.sign(node.gf)) {
      this.markingsGradLonDiff = 0;
    } else {
      this.markingsGradLonDiff = observed.gf - node.gf;
      let n0 = Math.abs(observed.gf) / (Math.abs(observed.gf) + Math.abs(node.gf));
      n0 = Math.abs(n0 - 0.5) * 2;
      this.markingsGradLonDiff *= 1 - n0;
    }
    const d = this.markingsGradLonDiff * 0.3 + 0.7 * this.prevGradLonDiff;
    this.prevGradLonDiff = d;
    const m = d / crestThreshold;
    let v = Math.max(n, r, m);
    v *= 1 + Math.min(1, m);
    solidLineThreshold *= 1 - v * 0.5;
    const N = solidLineThreshold * (1 - (this.markingsDa / margin) * 4 * v);
    const D = solidLineThreshold * (1 + (this.markingsDa / margin) * 4 * v);
    const U = Math.abs(this.markingsDa / margin) * 0.75 + 0.25 * this.prevMarkingsDa;
    this.prevMarkingsDa = U;

    // Left line: the recovered hysteresis, including the backwards extension
    // (`n0` nodes before the trigger) and the merge arrow three nodes earlier.
    node.paintSolidLeftWeight = 0;
    if (U > N) {
      node.paintSolidLeftWeight = 1;
      this.solidLineLeftExtensions = margin - 2;
      if (!this.hasSolidLineLeft) {
        this.hasSolidLineLeft = true;
        let n0 = this.halfMargin;
        if (N === 0) n0 += 2;
        const previousEnd = this.prevSolidLeft.end;
        if (previousEnd && node.i - previousEnd.i < TREE_WINDOW + n0) {
          for (let end = previousEnd; end.i < node.i; ) {
            end = end.next!;
            end.paintSolidLeftWeight = 1;
            this.prevSolidLeft.end = end;
          }
        } else {
          this.prevSolidLeft.start = node;
          let c: RoadNode | null = node.prev;
          for (; c && c.i > node.i - n0; ) {
            c.paintSolidLeftWeight = 1;
            // Recovered quirk: `if (c0.i < this.prevSolidLeftSeg.start)` compares
            // a number with a node object, so it is never true and the segment
            // start stays on the trigger node. Nothing reads `start`.
            c = c.prev;
          }
          let merge: RoadNode | null | undefined = c;
          for (let step = 0; step < MERGE_STEPS && merge; step++) merge = merge.prev;
          if (merge) merge.paintMergeLeft = true;
        }
        this.prevSolidLeft.end = node;
      }
    } else if (this.hasSolidLineLeft) {
      node.paintSolidLeftWeight = 1;
      this.prevSolidLeft.end = node;
      const threshold = N * 0.6;
      if (U < threshold) {
        this.solidLineLeftExtensions--;
        if (U < threshold * 0.5) this.solidLineLeftExtensions--;
        if (this.solidLineLeftExtensions <= 0) this.hasSolidLineLeft = false;
      }
    }

    // Right line, mirroring the recovered (slightly different) branch.
    node.paintSolidRightWeight = 0;
    if (U > D) {
      node.paintSolidRightWeight = 1;
      this.solidLineRightExtensions = margin + 1;
      if (!this.hasSolidLineRight) {
        this.hasSolidLineRight = true;
        const previousEnd = this.prevSolidRight.end;
        if (previousEnd && node.i - previousEnd.i < TREE_WINDOW) {
          for (let end = previousEnd; end.i < node.i; ) {
            end = end.next!;
            end.paintSolidRightWeight = 1;
            this.prevSolidRight.end = end;
          }
        } else {
          if (previousEnd) {
            const merge = previousEnd.next?.next?.next;
            if (merge) merge.paintMergeRight = true;
          }
          this.prevSolidRight.start = node;
        }
        this.prevSolidRight.end = node;
      }
    } else if (this.hasSolidLineRight) {
      node.paintSolidRightWeight = 1;
      this.prevSolidRight.end = node;
      const threshold = D * 0.6;
      if (U < threshold) {
        this.solidLineRightExtensions--;
        if (this.solidLineRightExtensions <= 0) this.hasSolidLineRight = false;
      }
    }
  }
}
