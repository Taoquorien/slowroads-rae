import type { RoadNode } from "../road/RoadNode";

/**
 * The "upcoming road worm" — the small map of the road ahead that the HUD
 * draws above the autodrive label.
 *
 * Recovered from `nodes/3.da2ad8c8.js:16615-16862` (the `upcoming-container`
 * component and its inner class). The original markup is
 *
 * ```html
 * <div id="upcoming-container" class="upcoming-bottom">
 *   <svg viewBox="0 0 160 160" width="100%" height="100%">
 *     <g transform="translate(80 96) scale(-0.5 -0.5)">
 *       <polyline filter="drop-shadow( 0px 0px 6px var(--sr-white) )" points=""
 *                 transform="translate(0 0)" stroke="var(--sr-white)"
 *                 stroke-width="10" stroke-linecap="round" fill="none"></polyline>
 *       <circle fill="var(--sr-primary)" r="2"></circle>
 *     </g>
 *   </svg>
 * </div>
 * ```
 *
 * The polyline holds the next `El` (16) midline nodes of the road, each
 * subdivided `ns` (16) times, in world coordinates. The group flips and scales
 * them by -0.5 and anchors the vehicle's node at viewBox (80, 96); the
 * polyline's own transform rotates the world so the road's heading at the
 * vehicle points up the screen, then translates the vehicle's position to the
 * origin. The heading is low-pass filtered (`pA * 0.95 + angle * 0.05`) on
 * every slow tick (33 ms).
 *
 * Its visibility (`opacity` 1 or 0) follows the Gameplay setting
 * `showUpcomingRoad` and autodrive (`u`, 16826-16829): shown when the setting
 * is ALWAYS, or MANUAL while autodrive is off.
 */

/** Recovered `El`: midline nodes of road shown ahead of the vehicle. */
const NODE_COUNT = 16;
/** Recovered `ns`: points appended per node. */
const SUB_NODES = 16;
const SVG_NS = "http://www.w3.org/2000/svg";

/** The part of the world the map reads (recovered `H` and `Ee`). */
export interface UpcomingRoadSource {
  /** World position of the vehicle (`H.position`). */
  readonly vehiclePosition: { x: number; z: number };
  /** The midline node the vehicle occupies (`Ee.vehicleNode`). */
  readonly vehicleNode: RoadNode;
}

/**
 * Recovered `ak` (`DevMidlineGenerator.7013ef99.js:3055-3071`): the vehicle's
 * progress along the segment `node.p -> node.next.p`, clamped to 0..1.
 */
export function segmentProgress(x: number, z: number, node: RoadNode): number {
  const ax = node.p.x;
  const az = node.p.z;
  const bx = node.next?.p.x ?? ax;
  const bz = node.next?.p.z ?? az;
  const lengthSq = (bx - ax) * (bx - ax) + (bz - az) * (bz - az);
  const t = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / lengthSq;
  if (Number.isNaN(t)) return 0;
  return Math.max(Math.min(t, 1), 0);
}

export class UpcomingRoad {
  readonly container: HTMLDivElement;
  private readonly svg: SVGSVGElement;
  private readonly line: SVGPolylineElement;
  private readonly circle: SVGCircleElement;
  private readonly points: SVGPointList;
  /** The node the buffer has been filled up to (`loadedNode`). */
  private loadedNode: RoadNode | null = null;
  /** Accumulated heading of the newest point (`baseA`). */
  private baseA = 0;
  /** Sub-node index reached within `loadedNode` (`subNode`). */
  private subNode = 0;
  /** Heading at each buffered point (`angles`). */
  private readonly angles: number[] = [];
  /** Position of the oldest buffered point — the vehicle's (`pos`). */
  private readonly pos = { x: 0, y: 0 };
  /** Filtered heading used for the rotation (`pA`). */
  private pA = 0;
  private progressCounter = 0;
  private visible = true;
  /** The load state last reported by `setLoaded` (`fi.value`). */
  private loaded = false;
  /** The map is in the document (`{#if !interior}`). */
  private mounted = true;
  private readonly parent: HTMLElement;
  /** `position` prop: `0` = bottom, `1` = top (`nodes/3.da2ad8c8.js:19552`). */
  private position: 0 | 1 = 0;

  /**
   * @param position Recovered `position` prop: `0` = bottom of the screen,
   *   `1` = top (the original puts it on top on touch devices).
   */
  constructor(
    parent: HTMLElement,
    private readonly source: UpcomingRoadSource,
    position: 0 | 1 = 0,
  ) {
    this.svg = document.createElementNS(SVG_NS, "svg");
    this.svg.setAttribute("viewBox", "0 0 160 160");
    this.svg.setAttribute("width", "100%");
    this.svg.setAttribute("height", "100%");

    const group = document.createElementNS(SVG_NS, "g");
    group.setAttribute("transform", "translate(80 96) scale(-0.5 -0.5)");

    this.line = document.createElementNS(SVG_NS, "polyline");
    this.line.setAttribute("filter", "drop-shadow( 0px 0px 6px var(--sr-white) )");
    this.line.setAttribute("points", "");
    this.line.setAttribute("transform", "translate(0 0)");
    this.line.setAttribute("stroke", "var(--sr-white)");
    this.line.setAttribute("stroke-width", "10");
    this.line.setAttribute("stroke-linecap", "round");
    this.line.setAttribute("fill", "none");
    this.points = this.line.points;

    this.circle = document.createElementNS(SVG_NS, "circle");
    this.circle.setAttribute("fill", "var(--sr-primary)");
    this.circle.setAttribute("r", "2");

    group.append(this.line, this.circle);
    this.svg.appendChild(group);

    this.container = document.createElement("div");
    this.container.id = "upcoming-container";
    this.container.appendChild(this.svg);
    this.parent = parent;
    parent.appendChild(this.container);
    this.setPosition(position);

    this.reset();
  }

  /**
   * Recovered `Go` (`nodes/3.da2ad8c8.js:19859-19890`): the map sits at the
   * bottom of the screen, or at the top while the touchscreen layout is on.
   */
  setPosition(position: 0 | 1): void {
    this.position = position;
    this.container.classList.toggle("upcoming-top", this.position === 1);
    this.container.classList.toggle("upcoming-bottom", this.position === 0);
  }

  /**
   * Recovered `{#if !interior}` around the map (`nodes/3.da2ad8c8.js:19550`
   * with the interior store `wn`, 20396): the component is destroyed while the
   * camera is inside the car and rebuilt from the vehicle's node when it
   * leaves, so the worm does not cover the dashboard.
   */
  setInterior(interior: boolean): void {
    if (interior === !this.mounted) return;
    if (interior) {
      this.mounted = false;
      this.container.remove();
      return;
    }
    this.mounted = true;
    this.parent.appendChild(this.container);
    this.reset();
  }

  /**
   * The original builds this once per HUD mount, reading the vehicle's node at
   * that moment. The reconstruction keeps one instance for the page's lifetime
   * and re-reads the node whenever the scene is rebuilt.
   */
  reset(): void {
    const node = this.source.vehicleNode;
    this.loadedNode = node;
    this.baseA = node.a;
    this.angles.length = 0;
    this.angles.push(this.baseA);
    this.pA = this.baseA;
    this.pos.x = node.p.x;
    this.pos.y = node.p.z;
    this.subNode = 0;
    this.progressCounter = 0;
    while (this.points.length > 0) this.points.removeItem(0);
  }

  /** Recovered opacity binding: `1` when shown, `0` otherwise (CSS fades it). */
  setVisible(visible: boolean): void {
    if (visible === this.visible) return;
    this.visible = visible;
    this.container.style.opacity = visible ? "1" : "0";
  }

  /**
   * Recovered `onLoadProgress` (16750-16755): the map is on the slow ticker
   * (33 ms) only while the load progress has reached 1. The application owns
   * the listener and calls `tick` from it; this is the flag it reads.
   */
  setLoaded(loaded: boolean): void {
    this.loaded = loaded;
  }

  destroy(): void {
    this.container.remove();
  }

  private appendPoint(node: RoadNode, next: RoadNode, l: number): void {
    const l1 = 1 - l;
    const point = this.svg.createSVGPoint();
    point.x = node.p.x * l1 + next.p.x * l;
    point.y = node.p.z * l1 + next.p.z * l;
    this.points.appendItem(point);
    this.baseA -= next.da / SUB_NODES;
    this.angles.push(this.baseA);
  }

  /** Recovered `tick()`; it only runs while the world has finished loading. */
  tick(): void {
    if (!this.loaded || !this.mounted) return;
    const vehicleNode = this.source.vehicleNode;
    if (!this.loadedNode || this.loadedNode.i < vehicleNode.i) this.reset();
    let node = this.loadedNode as RoadNode;

    const lerp = Math.floor(segmentProgress(this.source.vehiclePosition.x, this.source.vehiclePosition.z, vehicleNode) * SUB_NODES);
    if (!(node.i === vehicleNode.i + NODE_COUNT && lerp <= this.subNode)) {
      // Fill the buffer up to `El` nodes ahead of the vehicle.
      while (node.i < vehicleNode.i + NODE_COUNT) {
        const next = node.next;
        // The original relies on the world being fully loaded; the
        // reconstruction stops at the end of the generated road instead.
        if (!next) break;
        for (let i = this.subNode; i < SUB_NODES; i++) this.appendPoint(node, next, i / SUB_NODES);
        node = next;
        this.loadedNode = next;
        this.progressCounter++;
        if (this.progressCounter > 100 && Math.abs(next.a - this.baseA) < 0.1) {
          this.baseA = next.a;
          this.progressCounter = 0;
        }
        this.subNode = 0;
      }
      // The part of the vehicle's own node that it has already driven.
      const next = node.next;
      if (next) {
        for (let i = this.subNode; i < lerp; i++) this.appendPoint(node, next, i / SUB_NODES);
      }
      this.subNode = lerp;
      while (this.points.length > NODE_COUNT * SUB_NODES) {
        this.points.removeItem(0);
        this.angles.shift();
        const first = this.points.getItem(0);
        this.pos.x = first.x;
        this.pos.y = first.y;
      }
    }

    this.pA = this.pA * 0.95 + (this.angles[0] ?? this.baseA) * 0.05;
    const transform = `rotate(${90 - (this.pA * 180) / Math.PI}) translate(${-this.pos.x} ${-this.pos.y})`;
    this.line.setAttribute("transform", transform);
    this.circle.setAttribute("cx", String(this.pos.x));
    this.circle.setAttribute("cy", String(this.pos.y));
    this.circle.setAttribute("transform", transform);
  }
}
