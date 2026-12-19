import { describe, expect, it } from "vitest";
import { Mesh, MeshBasicMaterial, MeshLambertMaterial, PointsMaterial, Sphere, Vector3 } from "three";
import type { BufferAttribute, BufferGeometry, Object3D } from "three";
import { DRIFTMAS_WALL_TYPE, DriftmasConfig } from "../src/config/DriftmasConfig";
import { RoadNode } from "../src/road/RoadNode";
import type { RoadPath } from "../src/road/RoadPath";
import type { LoadQueue } from "../src/terrain/tiles/LoadQueue";
import type { RoadsideObjectManager } from "../src/road/walls/RoadsideObjects";
import { WallSegment } from "../src/road/walls/WallTypes";
import type { WallSegmentObject } from "../src/road/walls/WallTypes";
import { DriftmasBridgeController } from "../src/road/driftmas/DriftmasBridgeController";
import { DriftmasDrystoneSegment } from "../src/road/driftmas/DriftmasDrystoneSegment";
import { DriftmasFenceSegment } from "../src/road/driftmas/DriftmasFenceSegment";
import { DriftmasParapetSegment } from "../src/road/driftmas/DriftmasParapetSegment";
import { driftmasRoadsideLibrary } from "../src/road/driftmas/DriftmasRoadsideLibrary";
import { DriftmasSignController, DriftmasSignVariant } from "../src/road/driftmas/DriftmasSignController";
import type { DriftmasWallContext } from "../src/road/driftmas/DriftmasWallContext";
import {
  DriftmasBarrierGenerator,
  DriftmasBridgeWallGenerator,
  DriftmasDrystoneGenerator,
  DriftmasSeaWallGenerator,
} from "../src/road/driftmas/DriftmasWallGenerators";
import { SnowSpray, snowSprayIntensity } from "../src/road/driftmas/SnowSpray";
import type {
  SnowSprayGraphicsStore,
  SnowSprayLiveConfig,
  SnowSprayLiveConfigStore,
  SnowSpraySettingsStore,
  SnowSprayVehicle,
  SnowSprayWheel,
} from "../src/road/driftmas/SnowSpray";

/**
 * Driftmas roadside checks: the wall segments' vertex and UV generation, the
 * wall generators' run rules, the sign controller's placement decisions, the
 * bridge controller's lifecycle and the snow spray's intensity maths. Every
 * test runs on a synthetic straight node chain so the node flags that drive
 * the decisions can be set exactly.
 */

const NODE_SPACING = 10;

/**
 * A straight midline chain of `count` nodes along +x, so the right-hand normal
 * is +z. Each span holds `fineSegments` fine sections whose intermediate
 * samples carry their span's start index, as the reconstruction's road does.
 */
function makeChain(count: number, fineSegments = 5): RoadNode[] {
  const mid: RoadNode[] = [];
  for (let i = 0; i < count; i++) {
    const node = new RoadNode(true, i, new Vector3(i * NODE_SPACING, 0, 0), { x: 0, z: 1 });
    node.fs = fineSegments;
    mid.push(node);
  }
  for (let i = 0; i < count; i++) {
    const node = mid[i]!;
    node.prev = i > 0 ? mid[i - 1]! : null;
    node.next = i < count - 1 ? mid[i + 1]! : null;
    if (i == count - 1) continue;
    const next = mid[i + 1]!;
    let previous = node;
    for (let section = 1; section < fineSegments; section++) {
      const position = new Vector3((i + section / fineSegments) * NODE_SPACING, 0, 0);
      const fine = new RoadNode(false, i, position, { x: 0, z: 1 });
      fine.prev = node;
      fine.next = next;
      fine.prevFine = previous;
      previous.nextFine = fine;
      previous = fine;
    }
    previous.nextFine = next;
    next.prevFine = previous;
  }
  return mid;
}

function makeConfig(): DriftmasConfig {
  const config = new DriftmasConfig();
  config.loadWorldSettings();
  config.loadRoadWidth(null);
  return config;
}

function attribute(geometry: BufferGeometry, name: string): BufferAttribute {
  return geometry.getAttribute(name) as BufferAttribute;
}

function floats(geometry: BufferGeometry, name: string): Float32Array {
  return attribute(geometry, name).array as Float32Array;
}

/** Compares float32 data against doubles without tripping over the rounding. */
function expectFloats(actual: ArrayLike<number>, expected: number[], precision = 5): void {
  expect(Array.from(actual)).toHaveLength(expected.length);
  expected.forEach((value, index) => expect(actual[index]).toBeCloseTo(value, precision));
}

// ---------------------------------------------------------------------------
// Walls
// ---------------------------------------------------------------------------

interface Placed {
  type: string;
  x: number;
  y: number;
  z: number;
  rotation: number;
  index: number;
}

function wallContext(
  placed: Placed[],
  options: { detail?: number; roadsideHeight?: (x: number, z: number, node: RoadNode) => number } = {},
): DriftmasWallContext {
  const roadsideHeight = options.roadsideHeight ?? (() => 0);
  return {
    road: {} as RoadPath,
    loadQueue: {} as LoadQueue,
    detail: options.detail ?? 1,
    terrain: { getRoadsideHeight: roadsideHeight },
    objects: {
      addObject: (type: string, position: Vector3, rotationY: number, nodeIndex: number) => {
        placed.push({ type, x: position.x, y: position.y, z: position.z, rotation: rotationY, index: nodeIndex });
        return null;
      },
    } as unknown as RoadsideObjectManager,
    config: makeConfig(),
    materials: {
      parapet: new MeshLambertMaterial(),
      fence: new MeshLambertMaterial(),
      drystone: new MeshLambertMaterial(),
    },
  };
}

function drawToEnd(object: WallSegmentObject, seg: WallSegment): void {
  let guard = 0;
  let done = object.drawSegment(seg);
  while (!done) {
    done = object.drawNextNode();
    guard++;
    expect(guard).toBeLessThan(200);
  }
}

/** Every triangle in the draw range must reference a written, finite vertex. */
function expectSaneGeometry(object: WallSegmentObject): void {
  const geometry = object.mesh.geometry;
  const count = geometry.drawRange.count;
  expect(count).toBeGreaterThan(0);
  expect(count % 3).toBe(0);
  const index = geometry.index!.array;
  const position = floats(geometry, "position");
  const uv = floats(geometry, "uv");
  let maxIndex = 0;
  for (let i = 0; i < count; i++) {
    const v = index[i]!;
    if (v > maxIndex) maxIndex = v;
    const x = position[v * 3]!;
    const y = position[v * 3 + 1]!;
    const z = position[v * 3 + 2]!;
    expect(Number.isFinite(x + y + z)).toBe(true);
    // An unwritten vertex would still read as the zero-initialised origin.
    expect(x !== 0 || y !== 0 || z !== 0).toBe(true);
    expect(Number.isFinite(uv[v * 2]! + uv[v * 2 + 1]!)).toBe(true);
  }
  expect(maxIndex).toBeLessThan(position.length / 3);
  const sphere = geometry.boundingSphere!;
  expect(Number.isFinite(sphere.radius)).toBe(true);
  expect(sphere.radius).toBeGreaterThan(0);
  expect(object.mesh.visible).toBe(true);
}

/** The three coordinates of vertex `v` of a position array. */
function vertex(position: Float32Array, v: number): [number, number, number] {
  return [position[v * 3]!, position[v * 3 + 1]!, position[v * 3 + 2]!];
}

function expectVertex(position: Float32Array, v: number, x: number, y: number, z: number, precision = 4): void {
  const [vx, vy, vz] = vertex(position, v);
  expect(vx).toBeCloseTo(x, precision);
  expect(vy).toBeCloseTo(y, precision);
  expect(vz).toBeCloseTo(z, precision);
}

/** As `expectVertex`, for a vertex whose y may be off by up to `slack`. */
function expectVertexNear(position: Float32Array, v: number, x: number, y: number, z: number, slack: number): void {
  const [vx, vy, vz] = vertex(position, v);
  expect(vx).toBeCloseTo(x, 4);
  expect(Math.abs(vy - y)).toBeLessThanOrEqual(slack);
  expect(vz).toBeCloseTo(z, 4);
}

describe("Driftmas parapet segment", () => {
  const chain = makeChain(20);
  const node = (i: number): RoadNode => chain[i]!;
  const config = makeConfig();
  const PARAPET_HEIGHT = 1;
  const THICKNESS = 0.25;
  const SPREAD = 0.15;

  it("draws three sections per span, one texture span per node, with a marker and ramps at free ends", () => {
    node(11).shadowRight = 0.5;
    const placed: Placed[] = [];
    const object = new DriftmasParapetSegment(wallContext(placed));
    drawToEnd(object, new WallSegment(node(10), node(12), DRIFTMAS_WALL_TYPE.BridgeWall, config.roadWidth));
    expectSaneGeometry(object);
    const geometry = object.mesh.geometry;
    // 3 sections per span and one closing section: 6 x 18 indices.
    expect(geometry.drawRange.count).toBe(108);
    const position = floats(geometry, "position");
    const uv = floats(geometry, "uv");
    const shadow = floats(geometry, "shadow");
    const d = config.roadWidth;
    // Section 0 (node 10): foot, inner top, outer top, foot, ramped down by the
    // parapet height because the start is free.
    expectVertex(position, 0, 0, -PARAPET_HEIGHT, d - SPREAD);
    expectVertex(position, 1, 0, 0, d);
    expectVertex(position, 2, 0, 0, d + THICKNESS);
    expectVertex(position, 3, 0, -PARAPET_HEIGHT, d + THICKNESS + SPREAD);
    // The remaining sections sit at 0.4 and 0.8 of each span.
    expectVertex(position, 4, 4, 0, d - SPREAD);
    expectVertex(position, 8, 8, 0, d - SPREAD);
    expectVertex(position, 12, 10, 0, d - SPREAD);
    expectVertex(position, 16, 14, 0, d - SPREAD);
    expectVertex(position, 20, 18, 0, d - SPREAD);
    // Closing section (node 12), ramped down at the free end.
    expectVertex(position, 24, 20, -PARAPET_HEIGHT, d - SPREAD);
    expectVertex(position, 25, 20, 0, d);
    expectVertex(position, 26, 20, 0, d + THICKNESS);
    expectVertex(position, 27, 20, -PARAPET_HEIGHT, d + THICKNESS + SPREAD);
    // Every written section shares one u; the span's 2.5 texture metres are
    // spread over the five steps the subsampling skipped.
    expectFloats([0, 1, 2, 3, 4, 5, 6].map((s) => uv[s * 8]!), [0, 1, 2, 2.5, 3.5, 4.5, 5]);
    const face = Math.atan(PARAPET_HEIGHT / SPREAD);
    const total = face + THICKNESS + face;
    expect(uv[1]).toBeCloseTo(2, 5);
    expect(uv[3]).toBeCloseTo(2 * (1 - face / total), 5);
    expect(uv[5]).toBeCloseTo(2 * (1 - (face + THICKNESS) / total), 5);
    expect(uv[7]).toBe(0);
    // Each section writes the shadow value of its own node, four times.
    expectFloats(shadow.slice(12, 16), [0.5, 0.5, 0.5, 0.5]);
    expectFloats(shadow.slice(0, 12), new Array(12).fill(0));
    expect(object.mesh.position.x).toBeCloseTo(100, 5);
    expect(object.mesh.position.y).toBeCloseTo(-0.2, 5);
    expect(object.mesh.position.z).toBeCloseTo(0, 5);
    expect(placed).toHaveLength(1);
    expect(placed[0]!.type).toBe("VergeMarker");
    expect(placed[0]!.x).toBeCloseTo(100, 4);
    expect(placed[0]!.y).toBeCloseTo(0, 4);
    expect(placed[0]!.z).toBeCloseTo(d + THICKNESS / 2, 4);
    expect(placed[0]!.rotation).toBeCloseTo(Math.PI * 1.5, 5);
    expect(placed[0]!.index).toBe(10);
    node(11).shadowRight = 0;
  });

  it("gives a sea wall no marker", () => {
    const placed: Placed[] = [];
    const object = new DriftmasParapetSegment(wallContext(placed));
    const distance = config.roadWidth + config.seawallDist;
    drawToEnd(object, new WallSegment(node(10), node(12), DRIFTMAS_WALL_TYPE.SeaWall, distance));
    expectSaneGeometry(object);
    expect(placed).toEqual([]);
  });

  it("omits the marker and both ramps on a contiguous parapet", () => {
    const placed: Placed[] = [];
    const object = new DriftmasParapetSegment(wallContext(placed));
    const seg = new WallSegment(node(10), node(12), DRIFTMAS_WALL_TYPE.BridgeWall, config.roadWidth);
    seg.contiguousStart = true;
    seg.contiguousEnd = true;
    drawToEnd(object, seg);
    expectSaneGeometry(object);
    expect(placed).toEqual([]);
    const position = floats(object.mesh.geometry, "position");
    const d = config.roadWidth;
    expectVertex(position, 0, 0, 0, d - SPREAD);
    expectVertex(position, 1, 0, PARAPET_HEIGHT, d);
    expectVertex(position, 2, 0, PARAPET_HEIGHT, d + THICKNESS);
    expectVertex(position, 3, 0, 0, d + THICKNESS + SPREAD);
    expectVertex(position, 24, 20, 0, d - SPREAD);
    expectVertex(position, 25, 20, PARAPET_HEIGHT, d);
  });

  it("keeps the inner face of a left-hand wall on the road edge and takes the left shadow", () => {
    node(10).shadowLeft = 0.25;
    const placed: Placed[] = [];
    const object = new DriftmasParapetSegment(wallContext(placed));
    const seg = new WallSegment(node(10), node(12), DRIFTMAS_WALL_TYPE.BridgeWall, -config.roadWidth);
    seg.contiguousStart = true;
    seg.contiguousEnd = true;
    drawToEnd(object, seg);
    const position = floats(object.mesh.geometry, "position");
    const d = config.roadWidth;
    // Foot, inner top, outer top, foot: the outer face stands one thickness
    // beyond the road edge.
    expectVertex(position, 0, 0, 0, -d - THICKNESS - SPREAD);
    expectVertex(position, 1, 0, PARAPET_HEIGHT, -d - THICKNESS);
    expectVertex(position, 2, 0, PARAPET_HEIGHT, -d);
    expectVertex(position, 3, 0, 0, -d + SPREAD);
    expectFloats(floats(object.mesh.geometry, "shadow").slice(0, 4), [0.25, 0.25, 0.25, 0.25]);
    node(10).shadowLeft = 0;
  });

  it("retires a drawn segment back into its pool", () => {
    const object = new DriftmasParapetSegment(wallContext([]));
    drawToEnd(object, new WallSegment(node(10), node(12), DRIFTMAS_WALL_TYPE.BridgeWall, config.roadWidth));
    object.retire();
    expect(object.mesh.visible).toBe(false);
  });
});

describe("Driftmas drystone segment", () => {
  const chain = makeChain(50);
  const node = (i: number): RoadNode => chain[i]!;
  const TOP = 0.32;
  const SPREAD = 0.2375;
  const HEIGHT = 1.1;
  // The wall stands about a thousand metres up in this test, where float32
  // rounds to a tenth of a millimetre.
  const P = 3;

  it("sits on the roadside height of each span's first node and jitters the later spans", () => {
    const placed: Placed[] = [];
    const context = wallContext(placed, { roadsideHeight: (_x, z, base) => base.i * 100 + z });
    const object = new DriftmasDrystoneSegment(context);
    drawToEnd(object, new WallSegment(node(10), node(12), DRIFTMAS_WALL_TYPE.Drystone, -8));
    expectSaneGeometry(object);
    const geometry = object.mesh.geometry;
    expect(geometry.drawRange.count).toBe(108);
    const position = floats(geometry, "position");
    // Left wall: the outer face is kept on the flagged distance (-8), the
    // inner face is one wall width nearer the road.
    const inner = -8 - TOP;
    const elev = 1000 + inner;
    expectVertex(position, 0, 0, elev, inner - SPREAD, P);
    expectVertex(position, 1, 0, elev + HEIGHT, inner, P);
    expectVertex(position, 2, 0, elev + HEIGHT, -8, P);
    expectVertex(position, 3, 0, elev, -8 + SPREAD, P);
    // The fine sections of the first span share the span's base node.
    expectVertex(position, 4, 4, elev, inner - SPREAD, P);
    expectVertex(position, 8, 8, elev, inner - SPREAD, P);
    // The second span has its own base node; its distance and height wander
    // by up to 0.1 m.
    const elev2 = 1100 + inner;
    const [, top2, z2] = vertex(position, 13);
    expect(top2).toBeGreaterThanOrEqual(elev2 + HEIGHT - 0.1 - 1e-3);
    expect(top2).toBeLessThanOrEqual(elev2 + HEIGHT + 0.1 + 1e-3);
    expect(z2).toBeGreaterThanOrEqual(inner - 0.1 - 1e-4);
    expect(z2).toBeLessThanOrEqual(inner + 0.1 + 1e-4);
    // The closing section returns to the unjittered wall on the end node.
    const elev3 = 1200 + inner;
    expectVertex(position, 24, 20, elev3, inner - SPREAD, P);
    expectVertex(position, 25, 20, elev3 + HEIGHT, inner, P);
    expectVertex(position, 26, 20, elev3 + HEIGHT, -8, P);
    expectVertex(position, 27, 20, elev3, -8 + SPREAD, P);
    expect(placed).toEqual([]);
  });

  it("spreads a right-hand wall outwards from the flagged distance", () => {
    const object = new DriftmasDrystoneSegment(wallContext([], { roadsideHeight: () => 5 }));
    const seg = new WallSegment(node(10), node(11), DRIFTMAS_WALL_TYPE.Drystone, 8);
    seg.contiguousStart = true;
    seg.contiguousEnd = true;
    drawToEnd(object, seg);
    const position = floats(object.mesh.geometry, "position");
    expectVertex(position, 0, 0, 5, 8 - SPREAD);
    expectVertex(position, 1, 0, 5 + HEIGHT, 8);
    expectVertex(position, 2, 0, 5 + HEIGHT, 8 + TOP);
    expectVertex(position, 3, 0, 5, 8 + TOP + SPREAD);
  });

  it("gives an over-length segment a geometry long enough for it", () => {
    const object = new DriftmasDrystoneSegment(wallContext([]));
    const capacity = object.mesh.geometry.getAttribute("position").count;
    drawToEnd(object, new WallSegment(node(5), node(40), DRIFTMAS_WALL_TYPE.Drystone, -8));
    expectSaneGeometry(object);
    const geometry = object.mesh.geometry;
    // (35 spans x 5 fine sections + 1) x 4 vertices.
    expect(geometry.getAttribute("position").count).toBe(176 * 4);
    expect(geometry.getAttribute("position").count).toBeGreaterThan(capacity);
    // 35 spans x 3 drawn sections, and one closing section.
    expect(geometry.drawRange.count).toBe(105 * 18);
  });
});

describe("Driftmas fence segment", () => {
  const chain = makeChain(20);
  const node = (i: number): RoadNode => chain[i]!;
  const config = makeConfig();
  const distance = config.roadWidth + config.barrierDist;
  const HEIGHT = 1.15;
  const RAIL = 0.08;
  const JITTER = 0.03 + 1e-6;

  it("draws two rail sections and a post per node, with a marker and ramps at free ends", () => {
    const placed: Placed[] = [];
    const object = new DriftmasFenceSegment(wallContext(placed));
    drawToEnd(object, new WallSegment(node(10), node(13), DRIFTMAS_WALL_TYPE.Fence, distance));
    expectSaneGeometry(object);
    const geometry = object.mesh.geometry;
    // 6 rail sections and 5 posts, 30 indices each: a free start has no post
    // on its first section, and the closing section has none either.
    expect(geometry.drawRange.count).toBe(330);
    expect(geometry.index!.count).toBe(330);
    const position = floats(geometry, "position");
    const normal = floats(geometry, "normal");
    const uv = floats(geometry, "uv");
    // Section 0 at node 10: two rails, front and back, ramped down by the
    // fence height. The rails are jittered vertically by up to 3 cm.
    expectVertexNear(position, 0, 0, -HEIGHT, distance, JITTER);
    expectVertexNear(position, 1, 0, -HEIGHT + HEIGHT * 0.565, distance, JITTER);
    expectVertexNear(position, 2, 0, -HEIGHT + HEIGHT * 0.565, distance + RAIL, JITTER);
    expectVertexNear(position, 3, 0, -HEIGHT + HEIGHT * 0.82, distance, JITTER);
    expectVertexNear(position, 4, 0, 0, distance, JITTER);
    expectVertexNear(position, 5, 0, 0, distance + RAIL, JITTER);
    // One section sits at every node and one half way to the next; only the
    // first section is ramped.
    expectVertexNear(position, 6, 5, 0, distance, JITTER);
    expectVertexNear(position, 12, 10, 0, distance, JITTER);
    expectVertexNear(position, 18, 15, 0, distance, JITTER);
    expectVertexNear(position, 24, 20, 0, distance, JITTER);
    expectVertexNear(position, 30, 25, 0, distance, JITTER);
    // The closing section at node 13 has no jitter and a thicker back.
    expectVertex(position, 36, 30, -HEIGHT, distance);
    expectVertex(position, 37, 30, -HEIGHT + HEIGHT * 0.565, distance);
    expectVertex(position, 38, 30, -HEIGHT + HEIGHT * 0.565, distance + 0.1);
    expectVertex(position, 39, 30, -HEIGHT + HEIGHT * 0.82, distance);
    expectVertex(position, 40, 30, 0, distance);
    expectVertex(position, 41, 30, 0, distance + 0.1);
    // The fence faces the road.
    expectVertex(normal, 0, 0, 0, -1);
    expectVertex(normal, 5, 0, 0, -1);
    // u counts sections; v runs up the rails.
    expectFloats([0, 1, 2, 3, 4, 5, 6].map((s) => uv[s * 12]!), [0, 1, 2, 3, 4, 5, 6]);
    expectFloats(
      [0, 1, 2, 3, 4, 5].map((v) => uv[v * 2 + 1]!),
      [0, 0.54, 0.565, 0.82, 0.956, 1].map((v) => v * 0.4),
    );
    // Posts follow the rails: the first one stands at the mid section, since
    // a free start has no post on its first section.
    expectVertex(position, 42, 5 - 0.06, 0, distance - 0.02);
    expectVertex(position, 43, 5 - 0.06, HEIGHT + 0.03, distance - 0.02);
    expectVertex(normal, 42, 0, 1, 0);
    expectFloats(uv.slice(84, 102), [0.25, 1, 0.25, 0.5, 0.5, 1, 0.5, 0.5, 0.75, 1, 0.75, 0.5, 0, 1, 0, 0.5, 0.5, 0.42]);
    expect(placed).toHaveLength(1);
    expect(placed[0]!.type).toBe("VergeMarker");
    expect(placed[0]!.x).toBeCloseTo(100, 4);
    expect(Math.abs(placed[0]!.y)).toBeLessThanOrEqual(JITTER);
    expect(placed[0]!.z).toBeCloseTo(distance, 4);
    expect(placed[0]!.rotation).toBeCloseTo(Math.PI / 2, 5);
    expect(placed[0]!.index).toBe(10);
  });

  it("puts a post on the first section and no marker when it continues another run", () => {
    const placed: Placed[] = [];
    const object = new DriftmasFenceSegment(wallContext(placed));
    const seg = new WallSegment(node(10), node(13), DRIFTMAS_WALL_TYPE.Barrier, distance);
    seg.contiguousStart = true;
    seg.contiguousEnd = true;
    drawToEnd(object, seg);
    expectSaneGeometry(object);
    // 6 rail sections and 6 posts.
    expect(object.mesh.geometry.drawRange.count).toBe(360);
    expect(placed).toEqual([]);
    const position = floats(object.mesh.geometry, "position");
    expectVertex(position, 42, -0.06, 0, distance - 0.02);
    expectVertexNear(position, 0, 0, 0, distance, JITTER);
    // No end ramps either.
    expectVertex(position, 36, 30, 0, distance);
    expectVertex(position, 40, 30, HEIGHT, distance);
  });

  it("faces a left-hand fence the other way", () => {
    const placed: Placed[] = [];
    const object = new DriftmasFenceSegment(wallContext(placed));
    drawToEnd(object, new WallSegment(node(10), node(12), DRIFTMAS_WALL_TYPE.Barrier, -distance));
    expectSaneGeometry(object);
    const position = floats(object.mesh.geometry, "position");
    const normal = floats(object.mesh.geometry, "normal");
    expectVertexNear(position, 0, 0, -HEIGHT, -distance, JITTER);
    expectVertexNear(position, 2, 0, -HEIGHT + HEIGHT * 0.565, -distance - RAIL, JITTER);
    expectVertex(normal, 0, 0, 0, 1);
    expect(placed[0]!.rotation).toBeCloseTo(Math.PI * 1.5, 5);
  });
});

describe("Driftmas wall generators", () => {
  const chain = makeChain(120);
  const node = (i: number): RoadNode => chain[i]!;
  const config = makeConfig();

  function flag(from: number, to: number, apply: (n: RoadNode) => void): void {
    for (let i = from; i <= to; i++) apply(node(i));
  }

  function spans(segments: WallSegment[]): Array<[number, number]> {
    return segments.map((s) => [s.startNode.i, s.endNode.i]);
  }

  function collect(
    generator: DriftmasBridgeWallGenerator | DriftmasSeaWallGenerator | DriftmasBarrierGenerator | DriftmasDrystoneGenerator,
    from: number,
    to: number,
  ): WallSegment[] {
    const segments: WallSegment[] = [];
    for (let i = from; i <= to; i++) {
      const seg = generator.generateLeft(node(i));
      if (seg) segments.push(seg);
    }
    return segments;
  }

  it("runs bridge parapets along the deck and joins the runs", () => {
    flag(20, 60, (n) => (n.bridge = true));
    const generator = new DriftmasBridgeWallGenerator(wallContext([]), node(0));
    const segments = collect(generator, 20, 65);
    // The first run starts one node before the deck and is cut at the maximum
    // length; the second continues it and ends one node past the deck.
    expect(spans(segments)).toEqual([
      [19, 49],
      [49, 61],
    ]);
    for (const seg of segments) {
      expect(seg.type).toBe(DRIFTMAS_WALL_TYPE.BridgeWall);
      expect(seg.distance).toBe(-config.roadWidth);
    }
    expect(segments[0]!.contiguousStart).toBe(false);
    expect(segments[0]!.contiguousEnd).toBe(true);
    expect(segments[1]!.contiguousStart).toBe(true);
    expect(segments[1]!.contiguousEnd).toBe(false);
    expect(generator.generateLeft(node(62))).toBeNull();
    expect(generator.testLeft(node(30))).toBe(true);
    expect(generator.testRight(node(30))).toBe(true);
    expect(generator.testGenLeft(node(19))).toBe(false);
    // The right side mirrors the left.
    const right = new DriftmasBridgeWallGenerator(wallContext([]), node(0));
    const rightSegment = right.generateRight(node(20));
    expect([rightSegment!.startNode.i, rightSegment!.endNode.i]).toEqual([19, 49]);
    expect(rightSegment!.distance).toBe(config.roadWidth);
    flag(20, 60, (n) => (n.bridge = false));
  });

  it("runs sea walls along low, steep nodes and stops where the slope ends", () => {
    flag(0, 119, (n) => {
      n.p.y = 20;
      n.g = 0;
      n.h = 0;
    });
    flag(30, 50, (n) => {
      n.p.y = 2;
      n.g = -0.5;
    });
    const generator = new DriftmasSeaWallGenerator(wallContext([]), node(0));
    const segments = collect(generator, 30, 55);
    expect(spans(segments)).toEqual([[29, 51]]);
    expect(segments[0]!.type).toBe(DRIFTMAS_WALL_TYPE.SeaWall);
    expect(segments[0]!.distance).toBe(-(config.roadWidth + config.seawallDist));
    expect(segments[0]!.contiguousStart).toBe(false);
    expect(segments[0]!.contiguousEnd).toBe(false);
    // The right side wants the opposite cross slope.
    expect(generator.testLeft(node(40))).toBe(true);
    expect(generator.testRight(node(40))).toBe(false);
    expect(generator.testLeft(node(60))).toBe(false);
    flag(30, 50, (n) => (n.g = 0));
  });

  it("cuts a long sea wall at the maximum length and continues it", () => {
    flag(0, 119, (n) => {
      n.p.y = 20;
      n.g = 0;
      n.h = 0;
    });
    flag(30, 70, (n) => {
      n.p.y = 2;
      n.g = -0.5;
    });
    const generator = new DriftmasSeaWallGenerator(wallContext([]), node(0));
    const segments = collect(generator, 30, 75);
    expect(spans(segments)).toEqual([
      [29, 59],
      [59, 71],
    ]);
    expect(segments[0]!.contiguousEnd).toBe(true);
    expect(segments[1]!.contiguousStart).toBe(true);
    expect(segments[1]!.distance).toBe(segments[0]!.distance);
    flag(30, 70, (n) => (n.g = 0));
  });

  it("only starts a sea wall low, or where a height offset calls for one", () => {
    flag(0, 119, (n) => {
      n.p.y = 20;
      n.g = 0;
      n.h = 0;
    });
    // Between the start elevation (3) and the sea wall elevation (4) a run
    // may not begin.
    flag(30, 45, (n) => {
      n.p.y = 3.5;
      n.g = -0.5;
    });
    const generator = new DriftmasSeaWallGenerator(wallContext([]), node(0));
    expect(collect(generator, 30, 50)).toEqual([]);
    // A low node with no cross slope still qualifies through its height offset.
    flag(30, 45, (n) => {
      n.p.y = 2;
      n.g = 0;
      n.h = -2;
    });
    const byHeight = new DriftmasSeaWallGenerator(wallContext([]), node(0));
    expect(spans(collect(byHeight, 30, 50))).toEqual([[29, 46]]);
    flag(30, 45, (n) => (n.h = 0));
  });

  it("lays barriers on steep cross slopes, and fences in their place at detail 2", () => {
    flag(0, 119, (n) => {
      n.p.y = 20;
      n.g = 0;
      n.da = 0;
      n.h = 0;
      n.bridge = false;
    });
    flag(40, 80, (n) => (n.g = -3));
    const low = new DriftmasBarrierGenerator(wallContext([], { detail: 1 }), node(0));
    const high = new DriftmasBarrierGenerator(wallContext([], { detail: 2 }), node(0));
    const lowSegments = collect(low, 40, 85);
    const highSegments = collect(high, 40, 85);
    // Runs are cut at the maximum length and continue from the cut node.
    expect(spans(lowSegments)).toEqual([
      [39, 69],
      [69, 81],
    ]);
    expect(spans(highSegments)).toEqual(spans(lowSegments));
    expect(lowSegments.map((s) => s.type)).toEqual([DRIFTMAS_WALL_TYPE.Barrier, DRIFTMAS_WALL_TYPE.Barrier]);
    // Both runs start on an odd node, so detail 2 keeps the barrier.
    expect(highSegments.map((s) => s.type)).toEqual([DRIFTMAS_WALL_TYPE.Barrier, DRIFTMAS_WALL_TYPE.Barrier]);
    expect(lowSegments[0]!.distance).toBe(-(config.roadWidth + config.barrierDist));
    expect(lowSegments[1]!.contiguousStart).toBe(true);
    flag(40, 80, (n) => (n.g = 0));

    // A run that starts on an even node is fenced at detail 2.
    flag(41, 80, (n) => (n.g = -3));
    const fenced = new DriftmasBarrierGenerator(wallContext([], { detail: 2 }), node(0));
    const fencedSegments = collect(fenced, 41, 85);
    expect(spans(fencedSegments)).toEqual([
      [40, 70],
      [70, 81],
    ]);
    expect(fencedSegments.map((s) => s.type)).toEqual([DRIFTMAS_WALL_TYPE.Fence, DRIFTMAS_WALL_TYPE.Fence]);
    expect(fencedSegments[1]!.contiguousStart).toBe(true);
    flag(41, 80, (n) => (n.g = 0));
  });

  it("keeps a fence going where an odd continuation node would otherwise be a barrier", () => {
    flag(0, 119, (n) => {
      n.p.y = 20;
      n.g = 0;
      n.da = 0;
      n.h = 0;
    });
    flag(41, 46, (n) => (n.g = -3));
    flag(48, 60, (n) => (n.g = -3));
    const high = new DriftmasBarrierGenerator(wallContext([], { detail: 2 }), node(0));
    const segments = collect(high, 41, 65);
    expect(spans(segments)).toEqual([
      [40, 47],
      [47, 61],
    ]);
    expect(segments.map((s) => s.type)).toEqual([DRIFTMAS_WALL_TYPE.Fence, DRIFTMAS_WALL_TYPE.Fence]);
    expect(segments[1]!.contiguousStart).toBe(true);
    const low = new DriftmasBarrierGenerator(wallContext([], { detail: 1 }), node(0));
    expect(collect(low, 41, 65).map((s) => s.type)).toEqual([DRIFTMAS_WALL_TYPE.Barrier, DRIFTMAS_WALL_TYPE.Barrier]);
    flag(41, 46, (n) => (n.g = 0));
    flag(48, 60, (n) => (n.g = 0));
  });

  it("drops a barrier run shorter than the minimum length and stops short of an unbuilt span", () => {
    flag(0, 119, (n) => {
      n.p.y = 20;
      n.g = 0;
      n.da = 0;
      n.h = 0;
    });
    // A single steep node gives a run of two nodes: too short.
    flag(90, 90, (n) => (n.g = -3));
    const short = new DriftmasBarrierGenerator(wallContext([]), node(0));
    expect(collect(short, 90, 95)).toEqual([]);
    flag(90, 90, (n) => (n.g = 0));
    // The last node of the chain has no fine nodes, so a run ends one node
    // before it.
    flag(100, 119, (n) => (n.g = -3));
    const toTheEnd = new DriftmasBarrierGenerator(wallContext([]), node(0));
    expect(spans(collect(toTheEnd, 100, 118))).toEqual([[99, 118]]);
    flag(100, 119, (n) => (n.g = 0));
  });

  it("tests barrier nodes against the start and maintenance thresholds", () => {
    flag(0, 119, (n) => {
      n.p.y = 10;
      n.g = 0;
      n.da = 0;
      n.h = 0;
      n.bridge = false;
    });
    const generator = new DriftmasBarrierGenerator(wallContext([]), node(0));
    const n = node(5);
    // A left-hand curve on a slight left cross slope: the start test and the
    // maintenance test disagree.
    n.g = -0.1;
    n.da = 0.5;
    expect(generator.testGenLeft(n)).toBe(true);
    expect(generator.testLeft(n)).toBe(false);
    n.da = -0.3;
    expect(generator.testGenLeft(n)).toBe(false);
    expect(generator.testLeft(n)).toBe(true);
    n.h = 0.7;
    expect(generator.testLeft(n)).toBe(false);
    // The right side is the mirror image.
    n.h = 0;
    n.g = 0.1;
    n.da = -0.5;
    expect(generator.testGenRight(n)).toBe(true);
    expect(generator.testRight(n)).toBe(false);
    n.da = 0.3;
    expect(generator.testGenRight(n)).toBe(false);
    expect(generator.testRight(n)).toBe(true);
    // Cross slopes: 2 to start, 1.5 to stay.
    n.da = 0;
    n.g = -1.6;
    expect(generator.testGenLeft(n)).toBe(false);
    expect(generator.testLeft(n)).toBe(true);
    n.g = -2.1;
    expect(generator.testGenLeft(n)).toBe(true);
    n.g = 1.6;
    expect(generator.testGenRight(n)).toBe(false);
    expect(generator.testRight(n)).toBe(true);
    n.g = 2.1;
    expect(generator.testGenRight(n)).toBe(true);
    // Below the sea wall elevation nothing is generated, and never on a bridge.
    n.g = -3;
    n.p.y = 3.5;
    expect(generator.testGenLeft(n)).toBe(false);
    expect(generator.testLeft(n)).toBe(false);
    n.p.y = 10;
    n.bridge = true;
    expect(generator.testGenLeft(n)).toBe(false);
    expect(generator.testLeft(n)).toBe(false);
    expect(generator.testGenRight(n)).toBe(false);
    expect(generator.testRight(n)).toBe(false);
  });

  it("follows the field system's drystone flags and cuts long runs", () => {
    flag(0, 119, (n) => {
      n.dswl = 0;
      n.dswr = 0;
      n.bridge = false;
    });
    flag(60, 100, (n) => (n.dswl = -8));
    const generator = new DriftmasDrystoneGenerator(wallContext([]), node(0));
    const segments = collect(generator, 60, 105);
    expect(spans(segments)).toEqual([
      [60, 90],
      [90, 101],
    ]);
    for (const seg of segments) {
      expect(seg.type).toBe(DRIFTMAS_WALL_TYPE.Drystone);
      expect(seg.distance).toBe(-8);
      expect(seg.length).toBeLessThanOrEqual(30);
    }
    expect(segments[1]!.contiguousStart).toBe(true);
    // The node after a cut is remembered so the next run continues there.
    expect(generator.lastExceededIndexLeft).toBe(90);
    expect(generator.testLeft(node(91), true)).toBe(true);
    expect(generator.testLeft(node(102), true)).toBe(false);
    flag(60, 100, (n) => (n.dswl = 0));
  });

  it("continues a cut drystone run on the remembered node only", () => {
    flag(0, 119, (n) => {
      n.dswl = 0;
      n.dswr = 0;
    });
    flag(60, 90, (n) => (n.dswl = -8));
    const generator = new DriftmasDrystoneGenerator(wallContext([]), node(0));
    const segments = collect(generator, 60, 95);
    // The flags stop exactly at the cut, so the remembered node 91 makes a
    // one-node run that joins the first.
    expect(spans(segments)).toEqual([
      [60, 90],
      [90, 91],
    ]);
    expect(segments[1]!.contiguousStart).toBe(true);
    expect(segments[1]!.distance).toBe(-8);
    expect(generator.testLeft(node(91))).toBe(true);
    expect(generator.testLeft(node(91), true)).toBe(false);
    flag(60, 90, (n) => (n.dswl = 0));

    flag(60, 90, (n) => (n.dswr = 8));
    const right = new DriftmasDrystoneGenerator(wallContext([]), node(0));
    const rightSegments: WallSegment[] = [];
    for (let i = 60; i <= 95; i++) {
      const seg = right.generateRight(node(i));
      if (seg) rightSegments.push(seg);
    }
    expect(spans(rightSegments)).toEqual([
      [60, 90],
      [90, 91],
    ]);
    expect(rightSegments[0]!.distance).toBe(8);
    expect(right.lastExceededIndexRight).toBe(90);
    expect(right.lastExceededIndexLeft).toBe(-100);
    flag(60, 90, (n) => (n.dswr = 0));
  });
});

// ---------------------------------------------------------------------------
// Signs
// ---------------------------------------------------------------------------

interface PlacedSign {
  object: Object3D;
  position: Vector3;
  rotationY: number;
  retireIndex: number;
  onRetire?: () => void;
}

function signHarness(roadStyle = 0): {
  chain: RoadNode[];
  node: (i: number) => RoadNode;
  fine: (i: number, steps: number) => RoadNode;
  placed: PlacedSign[];
  road: RoadPath;
  config: DriftmasConfig;
  controller: DriftmasSignController;
} {
  const chain = makeChain(80, 10);
  const placed: PlacedSign[] = [];
  const road = { vehicleNode: chain[0]!, vehicleIndex: 0 } as unknown as RoadPath;
  const objects = {
    addCustom: (object: Object3D, position: Vector3, rotationY: number, retireIndex: number, onRetire?: () => void) => {
      placed.push({ object, position: position.clone(), rotationY, retireIndex, onRetire });
    },
  } as unknown as RoadsideObjectManager;
  const config = makeConfig();
  const controller = new DriftmasSignController({
    road,
    objects,
    config,
    roadStyle,
    material: new MeshLambertMaterial(),
  });
  const fine = (i: number, steps: number): RoadNode => {
    let node = chain[i]!;
    for (let s = 0; s < steps; s++) node = node.nextFine!;
    return node;
  };
  return { chain, node: (i) => chain[i]!, fine, placed, road, config, controller };
}

/** The atlas cell a sign's faces point at, read back from the UVs of its mesh. */
function expectCell(mesh: Object3D, variant: DriftmasSignVariant): void {
  const uv = floats((mesh as Mesh).geometry, "uv");
  const column = 1 + Math.floor(variant / 2);
  const row = variant % 2 === 0 ? 1 : 0;
  const chevron = variant === DriftmasSignVariant.ChevronLeft || variant === DriftmasSignVariant.ChevronRight;
  const inset = chevron ? 0 : 0.001;
  expect(uv[0]).toBeCloseTo(column / 6 + inset, 6);
  expect(uv[1]).toBeCloseTo((row + 1) / 2, 6);
  expect(uv[2]).toBeCloseTo((column + 1) / 6 - inset, 6);
  expect(uv[3]).toBeCloseTo((row + 1) / 2, 6);
  expect(uv[4]).toBeCloseTo(column / 6 + inset, 6);
  expect(uv[5]).toBeCloseTo(row / 2, 6);
  expect(uv[6]).toBeCloseTo((column + 1) / 6 - inset, 6);
  expect(uv[7]).toBeCloseTo(row / 2, 6);
}

describe("Driftmas sign controller", () => {
  it("places a sign on the right by default and retires it with its span", () => {
    const { node, placed, config, controller } = signHarness();
    const sign = controller.placeSign(node(5), DriftmasSignVariant.Left);
    expect(placed).toHaveLength(1);
    expect(placed[0]!.object).toBe(sign.mesh);
    expect(placed[0]!.position.x).toBeCloseTo(50, 5);
    expect(placed[0]!.position.y).toBeCloseTo(0, 5);
    expect(placed[0]!.position.z).toBeCloseTo(config.roadWidth + 0.6, 5);
    expect(placed[0]!.rotationY).toBeCloseTo(-Math.PI / 2 - node(5).a, 5);
    expect(placed[0]!.retireIndex).toBe(5 + config.signRetireHorizon);
    expectCell(sign.mesh,DriftmasSignVariant.Left);
    // The post maps to the full-height post cell.
    expectFloats(floats(sign.mesh.geometry, "uv").slice(8, 16), [0, 1, 1 / 6, 1, 0, 0.5, 1 / 6, 0.5]);
  });

  it("stacks a second sign on the previous post, and moves a same-node sign when it cannot merge", () => {
    const { node, placed, controller } = signHarness();
    const first = controller.placeSign(node(5), DriftmasSignVariant.Left);
    const second = controller.placeSign(node(7), DriftmasSignVariant.Right);
    expect(second).not.toBe(first);
    expectCell(second.mesh,DriftmasSignVariant.Right);
    // 7 - 5 < 3: the sign joins node 5's post, one sign height lower.
    expect(placed[1]!.position.x).toBeCloseTo(50, 5);
    expect(placed[1]!.position.y).toBeCloseTo(-0.7, 5);
    expect(placed[1]!.retireIndex).toBe(15);
    // Four nodes on it stands on its own.
    controller.placeSign(node(9), DriftmasSignVariant.Right);
    expect(placed[2]!.position.x).toBeCloseTo(90, 5);
    expect(placed[2]!.position.y).toBeCloseTo(0, 5);
    // A sign that cannot merge and shares the last node moves to the next one,
    // and stops the next sign from merging.
    controller.placeSign(node(9), DriftmasSignVariant.Left, false);
    expect(placed[3]!.position.x).toBeCloseTo(100, 5);
    expect(placed[3]!.retireIndex).toBe(20);
    controller.placeSign(node(10), DriftmasSignVariant.Right);
    expect(placed[4]!.position.x).toBeCloseTo(110, 5);
    expect(placed[4]!.position.y).toBeCloseTo(0, 5);
  });

  it("never merges onto, or shifts, a fine node", () => {
    const { node, fine, placed, controller } = signHarness();
    controller.placeSign(node(5), DriftmasSignVariant.Left);
    controller.placeSign(fine(5, 5), DriftmasSignVariant.Right);
    // The original's fine samples carry no index, so neither index test in
    // `placeSign` fires for them.
    expect(placed[1]!.position.x).toBeCloseTo(55, 5);
    expect(placed[1]!.position.y).toBeCloseTo(0, 5);
    expect(placed[1]!.retireIndex).toBe(15);
  });

  it("takes a side, a sink and an offset, and reuses retired signs", () => {
    const { node, placed, config, controller } = signHarness();
    const sign = controller.placeSign(node(5), DriftmasSignVariant.ChevronLeft, false, -1, 1, 1);
    expect(placed[0]!.position.z).toBeCloseTo(-(config.roadWidth + 1), 5);
    expect(placed[0]!.position.y).toBeCloseTo(-1, 5);
    expectCell(sign.mesh,DriftmasSignVariant.ChevronLeft);
    // A chevron has no post: the post maps to the transparent cell.
    expectFloats(floats(sign.mesh.geometry, "uv").slice(8, 16), [0, 0.5, 1 / 6, 0.5, 0, 0, 1 / 6, 0]);
    // Retiring hides the sign and returns it to the pool.
    placed[0]!.onRetire!();
    expect(sign.mesh.visible).toBe(false);
    const reused = controller.placeSign(node(6), DriftmasSignVariant.Uphill15);
    expect(reused).toBe(sign);
    expectCell(reused.mesh,DriftmasSignVariant.Uphill15);
  });

  it("signs a bend once the turn in the lookahead window passes the threshold", () => {
    const { chain, node, placed, controller } = signHarness();
    // Under the chevron threshold, so only the turn generator fires.
    for (let i = 11; i <= 20; i++) chain[i]!.da = -0.25;
    expect(controller.initialise()).toBe(true);
    // One sign, placed three nodes before the head of the window that first
    // crossed the threshold with room to spare.
    expect(placed.map((p) => p.position.x)).toEqual([node(12).p.x]);
    expectCell(placed[0]!.object,DriftmasSignVariant.Right);
    expect(placed[0]!.retireIndex).toBe(12 + 10);
  });

  it("skips a sign when the road was already turning that way at the placement node", () => {
    const { chain, node, placed, controller } = signHarness();
    for (let i = 10; i <= 15; i++) chain[i]!.da = 0.2;
    for (let i = 16; i <= 22; i++) chain[i]!.da = -0.3;
    controller.initialise();
    // The first opportunity (node 12) is discarded; the next one (node 13)
    // finds the placement stretch straight enough.
    expect(placed.map((p) => p.position.x)).toEqual([node(13).p.x]);
  });

  it("upgrades the previous sign to a double bend on an S-bend", () => {
    const { chain, node, placed, controller } = signHarness();
    for (let i = 11; i <= 20; i++) chain[i]!.da = -0.25;
    for (let i = 21; i <= 30; i++) chain[i]!.da = 0.25;
    controller.initialise();
    expect(placed.map((p) => p.position.x)).toEqual([node(12).p.x, node(22).p.x]);
    expectCell(placed[0]!.object,DriftmasSignVariant.RightDouble);
    expectCell(placed[1]!.object,DriftmasSignVariant.Left);
  });

  it("changes the turn window with the road style", () => {
    const setup = (roadStyle: number, turn: number): number[] => {
      const { chain, placed, road, controller } = signHarness(roadStyle);
      for (let i = 11; i <= 40; i++) chain[i]!.da = turn;
      controller.initialise();
      road.vehicleIndex = 20;
      controller.update();
      return placed.map((p) => p.position.x / NODE_SPACING);
    };
    // Default: a five-node window, signs ten nodes apart, three nodes back.
    expect(setup(0, -0.25)).toEqual([12, 22, 32]);
    // Style 1: a lower threshold, twenty nodes between signs, six nodes
    // back. Its chevron threshold is lower, so the turn is gentler here.
    // The window itself was primed at five nodes before the style applied.
    expect(setup(1, -0.15)).toEqual([19]);
    // Style 3: a sharper bend is needed than six fifths of a radian.
    expect(setup(3, -0.25)).toEqual([]);
  });

  it("signs climbs and descents steeper than fifteen per cent", () => {
    const { chain, node, placed, road, controller } = signHarness();
    for (let i = 20; i <= 40; i++) chain[i]!.p.y = (i - 20) * 2;
    for (let i = 41; i <= 60; i++) chain[i]!.p.y = 40 - (i - 40) * 2;
    controller.initialise();
    road.vehicleIndex = 20;
    controller.update();
    // Three nodes behind the head of the first steep window (head 18, whose
    // tail has climbed 16 m), and again for the descent once the climb has
    // ended and the tail has dropped 16 m (head 39).
    expect(placed.map((p) => p.position.x)).toEqual([node(15).p.x, node(36).p.x]);
    expectCell(placed[0]!.object,DriftmasSignVariant.Uphill15);
    expectCell(placed[1]!.object,DriftmasSignVariant.Downhill15);
  });

  it("puts three chevrons on the outside of a sharp bend", () => {
    const { chain, fine, placed, config, controller } = signHarness();
    chain[20]!.da = -0.39;
    chain[21]!.da = -0.39;
    chain[22]!.da = -0.39;
    controller.initialise();
    // The bend's first node, then the 4th and 8th fine node of the span
    // before it.
    expect(placed).toHaveLength(3);
    expect(placed.map((p) => p.position.x)).toEqual([190, 194, 198]);
    expect(fine(19, 4).p.x).toBe(194);
    for (const p of placed) {
      expect(p.position.y).toBeCloseTo(-1, 5);
      expect(p.position.z).toBeCloseTo(-(config.roadWidth + 1), 5);
      expect(p.retireIndex).toBe(29);
      expectCell(p.object, DriftmasSignVariant.ChevronRight);
    }
  });

  it("places no chevrons when the span before the bend is too short", () => {
    const chain = makeChain(80, 5);
    const placed: PlacedSign[] = [];
    const road = { vehicleNode: chain[0]!, vehicleIndex: 0 } as unknown as RoadPath;
    const objects = {
      addCustom: (object: Object3D, position: Vector3, rotationY: number, retireIndex: number, onRetire?: () => void) => {
        placed.push({ object, position: position.clone(), rotationY, retireIndex, onRetire });
      },
    } as unknown as RoadsideObjectManager;
    const controller = new DriftmasSignController({
      road,
      objects,
      config: makeConfig(),
      roadStyle: 0,
      material: new MeshLambertMaterial(),
    });
    chain[20]!.da = -0.39;
    chain[21]!.da = -0.39;
    chain[22]!.da = -0.39;
    controller.initialise();
    // Five fine steps never reach the third chevron's eighth.
    expect(placed).toEqual([]);
  });

  it("only walks the road when the vehicle index moves", () => {
    const { chain, node, placed, road, controller } = signHarness();
    for (let i = 31; i <= 40; i++) chain[i]!.da = -0.25;
    controller.initialise();
    controller.update();
    expect(placed).toEqual([]);
    road.vehicleIndex = 4;
    controller.update();
    expect(placed).toEqual([]);
    road.vehicleIndex = 5;
    controller.update();
    expect(placed.map((p) => p.position.x)).toEqual([node(27).p.x]);
  });

  it("starts afresh after a reset", () => {
    const { node, placed, controller } = signHarness();
    const first = controller.placeSign(node(5), DriftmasSignVariant.Left);
    controller.reset();
    const second = controller.placeSign(node(5), DriftmasSignVariant.Left);
    expect(second).not.toBe(first);
    expect(placed).toHaveLength(2);
    controller.destroy();
  });
});

// ---------------------------------------------------------------------------
// Bridges
// ---------------------------------------------------------------------------

interface Job {
  load: () => boolean;
  deadline: number;
  label: string;
  stage: string;
  blocking: boolean;
}

function bridgeHarness(
  lookahead: number,
  skipFoliage = false,
): {
  chain: RoadNode[];
  node: (i: number) => RoadNode;
  jobs: Job[];
  road: RoadPath;
  config: DriftmasConfig;
  controller: DriftmasBridgeController;
} {
  const chain = makeChain(40);
  const jobs: Job[] = [];
  const queue = {
    addJob: (load: () => boolean, deadline = 0, label = "", stage = "", blocking = false) => {
      jobs.push({ load, deadline, label, stage, blocking });
    },
  } as unknown as LoadQueue;
  const road = { head: chain[0]!, vehicleIndex: 0 } as unknown as RoadPath;
  const config = makeConfig();
  config.bridgeLookahead = lookahead;
  config.bridgeSegments = 4;
  config.bridgeHeights = [1, 0.25, 0, 0.25, 1];
  config.skipFoliage = skipFoliage;
  const controller = new DriftmasBridgeController({
    road,
    loadQueue: queue,
    config,
    deckMaterial: new MeshLambertMaterial(),
    shadowMaterial: new MeshBasicMaterial(),
  });
  return { chain, node: (i) => chain[i]!, jobs, road, config, controller };
}

function runJob(job: Job): number {
  let steps = 0;
  while (!job.load()) steps++;
  return steps;
}

describe("Driftmas bridge controller", () => {
  it("walks the lookahead onto the bridge, builds it in load steps and moves it through the four queues", () => {
    const { chain, node, jobs, road, config, controller } = bridgeHarness(5);
    for (let i = 10; i <= 20; i++) chain[i]!.bridge = true;
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.label).toBe("bridgeControllerInit");
    expect(jobs[0]!.stage).toBe("Bridges");
    expect(jobs[0]!.blocking).toBe(true);
    expect(jobs[0]!.deadline).toBe(0);
    // The blocking job walks the lookahead to its horizon, one node per call.
    expect(runJob(jobs[0]!)).toBe(5);
    expect(controller.activeBridges).toBe(0);
    // The lookahead only moves on as the vehicle index does: it steps onto
    // the bridge when the vehicle is `lookahead` nodes before its head.
    for (let index = 1; index <= 5; index++) {
      road.vehicleIndex = index;
      controller.update();
    }
    expect(controller.activeBridges).toBe(1);
    expect(jobs).toHaveLength(2);
    expect(jobs[1]!.label).toBe("bridge_10");
    expect(jobs[1]!.deadline).toBe(5);
    expect(jobs[1]!.blocking).toBe(false);
    // Its display index has passed too, so the empty bridge is in the scene
    // until its job finishes.
    expect(controller.container.children).toHaveLength(1);
    const bridge = controller.container.children[0]!;
    expect(bridge.children).toEqual([]);
    expect(bridge.visible).toBe(true);
    // One deck pass, then one arch-and-pylon pass per chunk.
    expect(runJob(jobs[1]!)).toBe(10);
    expect(bridge.children).toHaveLength(2);
    expect(bridge.visible).toBe(true);
    expect(bridge.position.x).toBeCloseTo(node(10).p.x, 5);
    expect(bridge.position.z).toBeCloseTo(node(10).p.z, 5);
    const deck = bridge.children[0] as Mesh<BufferGeometry, MeshLambertMaterial>;
    const shadow = bridge.children[1] as Mesh<BufferGeometry, MeshBasicMaterial>;
    expect(deck.material).toBeInstanceOf(MeshLambertMaterial);
    expect(shadow.material).toBeInstanceOf(MeshBasicMaterial);
    expect(shadow.visible).toBe(false);
    const geometry = deck.geometry;
    // 44 deck vertices, 9 pylons of 8 and 10 arches of 14.
    expect(geometry.getAttribute("position").count).toBe(44 + 72 + 140);
    expect(geometry.getAttribute("uv").count).toBe(256);
    // 10 deck strips, 10 arches of 30 + 54 indices, 9 pylons of 24.
    expect(geometry.index!.count).toBe(180 + 300 + 216 + 540);
    expect(geometry.drawRange).toEqual({ start: 0, count: 696 });
    const position = floats(geometry, "position");
    const uv = floats(geometry, "uv");
    const d = config.roadWidth;
    // The deck of the head node: parapet top, road edge, road edge, parapet top.
    expectVertex(position, 0, 0, 0.75, d);
    expectVertex(position, 1, 0, 0, d);
    expectVertex(position, 2, 0, 0, -d);
    expectVertex(position, 3, 0, 0.75, -d);
    expectFloats(uv.slice(0, 8), [0, 0.8, 0, 0.6, 0, 0.6, 0, 0.8]);
    // The next node's deck, with u counting nodes from the head.
    expectVertex(position, 4, 10, 0.75, d);
    expectFloats(uv.slice(8, 10), [1, 0.8]);
    expectVertex(position, 40, 100, 0.75, d);
    expectFloats(uv.slice(80, 82), [10, 0.8]);
    // The first arch: the girder's top edges and its first, deepest rib.
    expectVertex(position, 44, 0, 0, d * 0.9);
    expectVertex(position, 45, 0, 0, -d * 0.9);
    expectVertex(position, 46, 10, 0, d * 0.9);
    expectVertex(position, 47, 10, 0, -d * 0.9);
    expectVertex(position, 48, 0, -4, d * 0.9);
    expectVertex(position, 52, 5, -1, d * 0.9);
    expectFloats(uv.slice(88, 92), [0, 0.5, 0, -0.5]);
    // The first pylon, at node 11, flared to the water.
    expectVertex(position, 58, 9.4, -0.1, d * 0.95);
    expectVertex(position, 59, 8.95, -1, d);
    expectFloats(uv.slice(116, 120), [0, 0.5, 0, 1]);
    // The water shadow is a flat strip under the deck.
    const shadowPosition = floats(shadow.geometry, "position");
    expect(shadowPosition.length / 3).toBe(22);
    expectVertex(shadowPosition, 0, 0, 0.01, d);
    expectVertex(shadowPosition, 1, 0, 0.01, -d);
    expect(shadow.geometry.index!.count).toBe(60);
    // The meshes carry the bridge's own bounding sphere.
    const sphere = (deck as unknown as { boundingSphere: Sphere }).boundingSphere;
    expect(sphere.center.x).toBeCloseTo(50, 5);
    expect(sphere.center.y).toBeCloseTo(0, 5);
    expect(sphere.center.z).toBeCloseTo(0, 5);
    expect(sphere.radius).toBeCloseTo(110, 5);

    // Upgrade at head - 0.4 lookahead: full arches and the shadow.
    road.vehicleIndex = 8;
    controller.update();
    expect(geometry.drawRange).toEqual({ start: 480, count: 756 });
    expect(shadow.visible).toBe(true);
    // Downgrade at tail + 0.1 lookahead.
    road.vehicleIndex = 21;
    controller.update();
    expect(geometry.drawRange).toEqual({ start: 0, count: 696 });
    expect(shadow.visible).toBe(false);
    // Retire 0.2 lookahead later.
    road.vehicleIndex = 22;
    controller.update();
    expect(controller.container.children).toEqual([]);
    expect(controller.activeBridges).toBe(0);
  });

  it("leaves the arches out when foliage is skipped", () => {
    const { chain, jobs, road, controller } = bridgeHarness(5, true);
    for (let i = 10; i <= 20; i++) chain[i]!.bridge = true;
    runJob(jobs[0]!);
    for (let index = 1; index <= 5; index++) {
      road.vehicleIndex = index;
      controller.update();
    }
    expect(runJob(jobs[1]!)).toBe(10);
    const deck = controller.container.children[0]!.children[0] as Mesh;
    // Deck and pylons only; upgrading redraws the pylons.
    expect(deck.geometry.getAttribute("position").count).toBe(44 + 72);
    expect(deck.geometry.index!.count).toBe(180 + 216);
    expect(deck.geometry.drawRange).toEqual({ start: 0, count: 396 });
    road.vehicleIndex = 8;
    controller.update();
    expect(deck.geometry.drawRange).toEqual({ start: 180, count: 216 });
  });

  it("makes one arch and no pylon for a short bridge", () => {
    const { chain, jobs, road, controller } = bridgeHarness(5);
    for (let i = 10; i <= 12; i++) chain[i]!.bridge = true;
    runJob(jobs[0]!);
    for (let index = 1; index <= 5; index++) {
      road.vehicleIndex = index;
      controller.update();
    }
    expect(jobs[1]!.label).toBe("bridge_10");
    expect(runJob(jobs[1]!)).toBe(1);
    const deck = controller.container.children[0]!.children[0] as Mesh;
    expect(deck.geometry.getAttribute("position").count).toBe(8 + 14);
    expect(deck.geometry.index!.count).toBe(18 + 30 + 54);
    expect(deck.geometry.drawRange).toEqual({ start: 0, count: 48 });
  });

  it("makes the first bridge a blocking job and displays it when the controller initialises", () => {
    const { chain, jobs, controller } = bridgeHarness(5);
    for (let i = 3; i <= 6; i++) chain[i]!.bridge = true;
    // The lookahead steps onto the bridge before the init job has finished.
    expect(runJob(jobs[0]!)).toBe(3);
    expect(jobs[1]!.label).toBe("bridge_3");
    expect(jobs[1]!.deadline).toBe(-2);
    expect(jobs[1]!.blocking).toBe(true);
    // Initialising displays every bridge whose display index has passed.
    expect(controller.container.children).toHaveLength(1);
    runJob(jobs[1]!);
    const bridge = controller.container.children[0]!;
    expect(bridge.children).toHaveLength(2);
    expect((bridge.children[1] as Mesh).visible).toBe(false);
  });

  it("destroys the bridges still queued", () => {
    const { chain, jobs, road, controller } = bridgeHarness(5);
    for (let i = 10; i <= 20; i++) chain[i]!.bridge = true;
    runJob(jobs[0]!);
    for (let index = 1; index <= 5; index++) {
      road.vehicleIndex = index;
      controller.update();
    }
    expect(controller.activeBridges).toBe(1);
    controller.destroy();
    expect(controller.container.children).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Roadside library
// ---------------------------------------------------------------------------

describe("Driftmas roadside library", () => {
  it("defines the verge marker and the Driftmas marker", () => {
    const white = new MeshLambertMaterial();
    const black = new MeshLambertMaterial();
    const reflect = new MeshLambertMaterial();
    const marker = new MeshLambertMaterial();
    const library = driftmasRoadsideLibrary({
      vergeMarkerSrc: "verge-marker.obj",
      driftmasMarkerSrc: "driftmas-marker.obj",
      vergeMarkerMaterials: { white, black, reflect },
      driftmasMarkerMaterials: { default: marker },
    });
    expect(Object.keys(library)).toEqual(["VergeMarker", "DriftmasMarker"]);
    expect(library.VergeMarker).toEqual({
      src: "verge-marker.obj",
      materials: { white, black, reflect },
      retireMargin: 10,
    });
    expect(library.DriftmasMarker).toEqual({
      src: "driftmas-marker.obj",
      materials: { default: marker },
      retireMargin: 10,
    });
  });
});

// ---------------------------------------------------------------------------
// Snow spray
// ---------------------------------------------------------------------------

function makeWheel(overrides: Partial<SnowSprayWheel> = {}): SnowSprayWheel {
  return {
    i: 0,
    dS: 0,
    downforce: 1,
    worldPos: new Vector3(0, 0, 0),
    accel: new Vector3(1, 0, 0),
    velocityDir: new Vector3(1, 0, 0),
    speed: 0,
    slip: 0,
    locked: false,
    snowDepth: 0,
    ...overrides,
  };
}

class FakeVehicle implements SnowSprayVehicle {
  controller: { wheels: SnowSprayWheel[] | null } = { wheels: null };
  speedLerp = 1;
  readonly com = new Vector3(0, 1, 0);
  private readonly listeners: Array<() => void> = [];

  addEventListener(_type: "modelChanged", listener: () => void): void {
    this.listeners.push(listener);
  }

  removeEventListener(_type: "modelChanged", listener: () => void): void {
    const index = this.listeners.indexOf(listener);
    if (index >= 0) this.listeners.splice(index, 1);
  }

  fireModelChanged(): void {
    for (const listener of [...this.listeners]) listener();
  }

  get listenerCount(): number {
    return this.listeners.length;
  }
}

class FakeGraphics implements SnowSprayGraphicsStore {
  private readonly listeners: Array<(value: boolean) => void> = [];

  constructor(private value = true) {}

  addListener(_key: "snowEffects", listener: (value: boolean) => void): void {
    this.listeners.push(listener);
    listener(this.value);
  }

  removeListener(_key: "snowEffects", listener: (value: boolean) => void): void {
    const index = this.listeners.indexOf(listener);
    if (index >= 0) this.listeners.splice(index, 1);
  }

  set(value: boolean): void {
    this.value = value;
    for (const listener of [...this.listeners]) listener(value);
  }

  get listenerCount(): number {
    return this.listeners.length;
  }
}

class FakeLiveConfig implements SnowSprayLiveConfigStore {
  private readonly listeners: Array<(live: SnowSprayLiveConfig) => void> = [];

  constructor(private value: SnowSprayLiveConfig) {}

  addListener(_key: "any", listener: (live: SnowSprayLiveConfig) => void): void {
    this.listeners.push(listener);
    listener(this.value);
  }

  set(value: SnowSprayLiveConfig): void {
    this.value = value;
    for (const listener of [...this.listeners]) listener(value);
  }
}

class FakeSettings implements SnowSpraySettingsStore {
  liveConfig: SnowSprayLiveConfigStore;
  private readonly listeners: Array<(liveConfig: SnowSprayLiveConfigStore | null) => void> = [];

  constructor(liveConfig: SnowSprayLiveConfigStore) {
    this.liveConfig = liveConfig;
  }

  addListener(_key: "liveConfig", listener: (liveConfig: SnowSprayLiveConfigStore | null) => void): void {
    this.listeners.push(listener);
    listener(this.liveConfig);
  }

  removeListener(_key: "liveConfig", listener: (liveConfig: SnowSprayLiveConfigStore | null) => void): void {
    const index = this.listeners.indexOf(listener);
    if (index >= 0) this.listeners.splice(index, 1);
  }

  get listenerCount(): number {
    return this.listeners.length;
  }
}

function sprayHarness(): {
  material: PointsMaterial;
  vehicle: FakeVehicle;
  graphics: FakeGraphics;
  settings: FakeSettings;
  live: FakeLiveConfig;
  spray: SnowSpray;
} {
  const material = new PointsMaterial({ size: 5 });
  material.userData.appTime = { value: 0 };
  const vehicle = new FakeVehicle();
  const graphics = new FakeGraphics(true);
  const live = new FakeLiveConfig({ time: "morning", weather: "clear" });
  const settings = new FakeSettings(live);
  const spray = new SnowSpray({
    material,
    vehicle,
    graphics,
    settings,
    snowColor: (config) => (config.time == "evening" ? 0x111111 : 0x222222),
  });
  return { material, vehicle, graphics, settings, live, spray };
}

describe("snow spray intensity", () => {
  const com = new Vector3(0, 1, 0);
  const scratch = new Vector3();

  it("is a quarter strength in thin snow for a wheel under the centre of mass", () => {
    const wheel = makeWheel({ speed: 30, downforce: 1, snowDepth: 0 });
    expect(snowSprayIntensity(wheel, com, scratch)).toBeCloseTo(0.125, 10);
  });

  it("follows the snow depth between a quarter and one", () => {
    const at = (snowDepth: number): number => snowSprayIntensity(makeWheel({ speed: 30, snowDepth }), com, scratch);
    expect(at(0)).toBeCloseTo(0.125, 10);
    expect(at(0.125)).toBeCloseTo(0.125, 10);
    expect(at(0.2)).toBeCloseTo(0.2, 10);
    expect(at(0.5)).toBeCloseTo(0.5, 10);
    expect(at(0.75)).toBeCloseTo(0.5, 10);
  });

  it("takes the larger of rolling speed and slip", () => {
    // Half speed, half the weight on the wheel: 0.5 * 0.5 = 0.25.
    const rolling = makeWheel({ speed: 15, downforce: 0.5, snowDepth: 1 });
    expect(snowSprayIntensity(rolling, com, scratch)).toBeCloseTo(0.125, 10);
    // Slipping wheels throw more.
    const slipping = makeWheel({ speed: 15, downforce: 0.5, snowDepth: 1, slip: 0.8 });
    expect(snowSprayIntensity(slipping, com, scratch)).toBeCloseTo(0.4, 10);
  });

  it("is strongest behind the centre of mass and never less than half ahead of it", () => {
    const behind = makeWheel({ speed: 30, snowDepth: 1, worldPos: new Vector3(-1, 1, 0) });
    expect(snowSprayIntensity(behind, com, scratch)).toBeCloseTo(1, 10);
    const ahead = makeWheel({ speed: 30, snowDepth: 1, worldPos: new Vector3(1, 1, 0) });
    expect(snowSprayIntensity(ahead, com, scratch)).toBeCloseTo(0.5, 10);
  });

  it("adds the depth factor for a locked wheel and caps at one", () => {
    const thin = makeWheel({ speed: 30, snowDepth: 0, locked: true });
    expect(snowSprayIntensity(thin, com, scratch)).toBeCloseTo(0.375, 10);
    const deep = makeWheel({ speed: 30, snowDepth: 1, locked: true, worldPos: new Vector3(-1, 1, 0) });
    expect(snowSprayIntensity(deep, com, scratch)).toBe(1);
    const fast = makeWheel({ speed: 60, downforce: 2, snowDepth: 1, worldPos: new Vector3(-1, 1, 0) });
    expect(snowSprayIntensity(fast, com, scratch)).toBe(1);
  });
});

describe("snow spray", () => {
  it("writes a puff at a wheel that has rolled far enough", () => {
    const { material, vehicle, spray } = sprayHarness();
    const wheel = makeWheel({ dS: 0.2, speed: 30, snowDepth: 0.4, worldPos: new Vector3(1, 2, 3) });
    vehicle.controller.wheels = [wheel];
    spray.init();
    const position = attribute(spray.geo, "position");
    const time = attribute(spray.geo, "time");
    const direction = attribute(spray.geo, "direction");
    const intensity = attribute(spray.geo, "intensity");
    spray.update(0.016);
    const positions = position.array as Float32Array;
    expect(positions[0]).toBe(1);
    expect(positions[1]).toBeCloseTo(2 + 0.1 + 0.2, 5);
    expect(positions[2]).toBe(3);
    // atan2(0, 1) plus up to a tenth of a radian.
    const directions = direction.array as Float32Array;
    expect(directions[0]).toBeGreaterThanOrEqual(0);
    expect(directions[0]).toBeLessThan(0.1);
    // Under the centre of mass, with the snow depth scaling it to 0.8.
    expect((intensity.array as Float32Array)[0]).toBeCloseTo(0.4, 5);
    expect((time.array as Float32Array)[0]).toBeCloseTo(0.016, 5);
    expect(material.userData.appTime.value).toBeCloseTo(0.016, 10);
    expect(position.version).toBe(1);
    expect(direction.version).toBe(1);
    expect(intensity.version).toBe(1);
    expect(time.version).toBe(1);
    // Nothing else is written.
    expect(positions[3]).toBe(0);
  });

  it("accumulates distance per wheel and spends the puff of a wheel in the air", () => {
    const { vehicle, spray } = sprayHarness();
    const wheel = makeWheel({ dS: 0.05, speed: 30 });
    vehicle.controller.wheels = [wheel];
    spray.update(0.01);
    spray.update(0.01);
    expect(attribute(spray.geo, "position").version).toBe(0);
    spray.update(0.01);
    expect(attribute(spray.geo, "position").version).toBe(1);
    // Airborne: the tracker is reset, and the next step is measured from zero.
    wheel.dS = 0.2;
    wheel.downforce = 0;
    spray.update(0.01);
    expect(attribute(spray.geo, "position").version).toBe(1);
    wheel.dS = 0.1;
    wheel.downforce = 1;
    spray.update(0.01);
    expect(attribute(spray.geo, "position").version).toBe(2);
  });

  it("does nothing below a crawl, and only advances time while disabled", () => {
    const { material, vehicle, spray } = sprayHarness();
    const wheel = makeWheel({ dS: 1, speed: 30 });
    vehicle.controller.wheels = [wheel];
    vehicle.speedLerp = 0.005;
    spray.update(0.5);
    expect(material.userData.appTime.value).toBeCloseTo(0.5, 10);
    expect(attribute(spray.geo, "position").version).toBe(0);
    expect(attribute(spray.geo, "time").version).toBe(0);
    spray.setEnabled(false);
    expect(spray.points.visible).toBe(false);
    vehicle.speedLerp = 1;
    spray.update(0.25);
    expect(material.userData.appTime.value).toBeCloseTo(0.75, 10);
    expect(attribute(spray.geo, "position").version).toBe(0);
    expect(attribute(spray.geo, "time").version).toBe(1);
  });

  it("wraps the ring buffer after a thousand puffs and clears it on reset", () => {
    const { vehicle, spray } = sprayHarness();
    const wheel = makeWheel({ dS: 1, speed: 30 });
    vehicle.controller.wheels = [wheel];
    const positions = attribute(spray.geo, "position").array as Float32Array;
    for (let i = 0; i < 1001; i++) {
      wheel.worldPos.x = i;
      spray.update(0.01);
    }
    // The 1001st puff overwrote the first slot.
    expect(positions[0]).toBe(1000);
    expect(positions[3]).toBe(1);
    spray.reset();
    expect(Array.from(positions).every((v) => v === 0)).toBe(true);
    wheel.worldPos.x = 7;
    spray.update(0.01);
    expect(positions[0]).toBe(7);
  });

  it("takes the wheels of a new vehicle model", () => {
    const { vehicle, spray } = sprayHarness();
    const first = makeWheel({ dS: 1, speed: 30, worldPos: new Vector3(1, 0, 0) });
    const second = makeWheel({ dS: 1, speed: 30, worldPos: new Vector3(2, 0, 0) });
    vehicle.controller.wheels = [first];
    spray.init();
    vehicle.controller.wheels = [second];
    vehicle.fireModelChanged();
    spray.update(0.01);
    const positions = attribute(spray.geo, "position").array as Float32Array;
    expect(positions[0]).toBe(2);
    // Without an explicit init the wheels are picked up on the first update.
    const lazy = sprayHarness();
    lazy.vehicle.controller.wheels = [makeWheel({ dS: 1, speed: 30, worldPos: new Vector3(3, 0, 0) })];
    lazy.spray.update(0.01);
    expect((attribute(lazy.spray.geo, "position").array as Float32Array)[0]).toBe(3);
  });

  it("follows the graphics setting and the live style colour", () => {
    const { material, graphics, live, spray } = sprayHarness();
    expect(spray.points.visible).toBe(true);
    graphics.set(false);
    expect(spray.points.visible).toBe(false);
    // The live style store is subscribed to as soon as the scene settings
    // hand it over, and again whenever a new one is set.
    expect(material.color.getHex()).toBe(0x222222);
    live.set({ time: "evening", weather: "clear" });
    expect(material.color.getHex()).toBe(0x111111);
  });

  it("unsubscribes on destroy, except from the live style it already follows", () => {
    const { material, vehicle, graphics, settings, live, spray } = sprayHarness();
    const parent = new Mesh();
    parent.add(spray.points);
    expect(vehicle.listenerCount).toBe(1);
    expect(graphics.listenerCount).toBe(1);
    expect(settings.listenerCount).toBe(1);
    spray.destroy();
    expect(spray.points.parent).toBeNull();
    expect(vehicle.listenerCount).toBe(0);
    expect(graphics.listenerCount).toBe(0);
    expect(settings.listenerCount).toBe(0);
    // The original's anonymous live-style listener is never removed.
    live.set({ time: "evening", weather: "clear" });
    expect(material.color.getHex()).toBe(0x111111);
  });
});
