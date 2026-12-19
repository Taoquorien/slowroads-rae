import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { RoadNode } from "../src/road/RoadNode";
import { TerrainCell } from "../src/terrain/tiles/TerrainCell";
import { TerrainChunk, completeHeightLookup } from "../src/terrain/tiles/TerrainChunk";
import type { TerrainConfig } from "../src/terrain/tiles/TerrainShared";

/** A straight chain of nodes 10 m apart; `n` is the lateral normal of the direction of travel. */
function chain(axis: "x" | "z", offset: number): RoadNode[] {
  const nodes: RoadNode[] = [];
  for (let k = -2; k <= 2; k++) {
    const position = axis === "x" ? new Vector3(k * 10, 0, offset) : new Vector3(offset, 0, k * 10);
    const normal = axis === "x" ? { x: 0, z: 1 } : { x: -1, z: 0 };
    nodes.push(new RoadNode(true, k + 3, position, normal));
  }
  for (let k = 0; k < nodes.length; k++) {
    nodes[k]!.next = nodes[k + 1] ?? null;
    nodes[k]!.prev = nodes[k - 1] ?? null;
    nodes[k]!.nextFine = nodes[k + 1] ?? null;
    nodes[k]!.prevFine = nodes[k - 1] ?? null;
  }
  return nodes;
}

describe("TerrainChunk.getCompleteHeight", () => {
  // The probe sits beside three separate road lines: 3.5 m, 3 m and 2.5 m away.
  // `closestNode` is on the farthest line and the two `closeNodes` are ordered
  // so that the first one already beats `closestNode`.
  const probe = { x: 0, z: 0.5 };
  const far = chain("x", 4);
  const mid = chain("z", -3);
  const near = chain("x", -2);
  const cell = new TerrainCell();
  cell.closestNode = far[1]!;
  cell.closeNodes = [mid[1]!, near[1]!];
  const cfg = {
    cellRes: 5,
    getRoadBlendedHeight: (_h: number, m: { d: number }) => m.d,
  } as unknown as TerrainConfig;

  it("keeps the nearest of closestNode and every closeNodes entry (fine lookup)", () => {
    const d = TerrainChunk.getCompleteHeight(cfg, cell, 0, 0, probe.x, probe.z, true, true);
    expect(d).toBeCloseTo(2.5, 9);
    expect(completeHeightLookup.m.d).toBeCloseTo(2.5, 9);
    // `n` is the start of the winning segment, so it must belong to the near line.
    expect(near.includes(completeHeightLookup.m.n)).toBe(true);
  });

  it("keeps the nearest of closestNode and every closeNodes entry (coarse lookup)", () => {
    const d = TerrainChunk.getCompleteHeight(cfg, cell, 0, 0, probe.x, probe.z, true, false);
    expect(d).toBeCloseTo(2.5, 9);
    expect(completeHeightLookup.m.d).toBeCloseTo(2.5, 9);
    // `n` is the start of the winning segment, so it must belong to the near line.
    expect(near.includes(completeHeightLookup.m.n)).toBe(true);
  });

  it("falls back to closestNode when no closeNodes entry is nearer", () => {
    const only = new TerrainCell();
    only.closestNode = far[1]!;
    only.closeNodes = [mid[1]!];
    expect(TerrainChunk.getCompleteHeight(cfg, only, 0, 0, probe.x, probe.z, true, true)).toBeCloseTo(3, 9);
  });
});
