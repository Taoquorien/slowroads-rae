import { describe, expect, it, vi } from "vitest";
import { MeshLambertMaterial } from "three";
import { CycleFloat } from "../src/core/Random";
import { TreeDistribution } from "../src/terrain/TreeDistribution";
import { DevChunk } from "../src/terrain/tiles/DevChunk";
import { BushInstance, BushManager, GrassManager } from "../src/terrain/vegetation/SpriteManager";

function addGrass(manager: GrassManager, i: number, retire: number): void {
  manager.addGrass(i * 2, 1, i * 3, 0, 1, 0, 0.5, 1.2, 0.4, 0.8, retire);
}

function addBush(manager: BushManager, i: number, retire: number, variant = 0): void {
  manager.addBush(i * 2, 1, i * 3, 0, 1, 0, 0.5, 1.2, 0.4, retire, variant);
}

describe("TreeDistribution", () => {
  it("decodes the arrangement index as position row, orientation row, unused axis", () => {
    const trees = new TreeDistribution("a", 1);
    expect(trees.getArrangement(0).t[0]).toEqual([5.28, 8.81]);
    expect(trees.getArrangement(0).p[0]).toEqual([0.97, 1.21]);
    // 6 = second orientation row of the first position row.
    expect(trees.getArrangement(6).t[0]).toEqual([5.28, 8.81]);
    expect(trees.getArrangement(6).p[0]).toEqual([1.91, 1.11]);
    // 24 = first orientation row of the second position row.
    expect(trees.getArrangement(24).t[0]).toEqual([4.81, 3.69]);
    expect(trees.getArrangement(24).p[0]).toEqual([0.97, 1.21]);
    // 191 = the last of the 8 x 4 x 6 entries.
    expect(trees.getArrangement(191).t[0]).toEqual([7.25, 6.91]);
    expect(trees.getArrangement(191).p[0]).toEqual([3.26, 1.16]);
  });

  it("draws the imposter LOD bucket only for clumps of more than one tree", () => {
    const trees = new TreeDistribution("a", 1);
    const reference = new CycleFloat("a");
    expect(trees.nextImposterLod(1)).toBe(0);
    expect(trees.nextImposterLod(2)).toBe(reference.next() > 1 / (2 * 0.8) ? 1 : 0);
    expect(trees.nextImposterLod(3)).toBe(reference.next() > 1 / (3 * 0.8) ? 1 : 0);
    expect(trees.nextImposterLod(1)).toBe(0);
  });
});

describe("DevChunk sprite streams", () => {
  it("rebuilds the streams for the terrain's vertex spacing", () => {
    DevChunk.reset(2.5);
    expect(DevChunk.randStep).toBe(2.5);
    const posRand = new CycleFloat("slowroads", 101, 2.5, 1.25);
    const grassScaleRand = new CycleFloat("slowroads", 101, 0.4, -0.8);
    const scaleRand = new CycleFloat("slowroads", 101, 0.9, -0.3);
    expect(DevChunk.posRand.next()).toBe(posRand.next());
    expect(DevChunk.grassScaleRand.next()).toBe(grassScaleRand.next());
    expect(DevChunk.scaleRand.next()).toBe(scaleRand.next());
    // `a_3(seed, count, range, offset)` precomputes `rand * range - offset`,
    // so the grass scale stream holds 101 values in [0.8, 1.2).
    for (let i = 0; i < 101; i++) {
      const value = DevChunk.grassScaleRand.next();
      expect(value).toBeGreaterThanOrEqual(0.8);
      expect(value).toBeLessThan(1.2);
    }
  });
});

describe("GrassManager", () => {
  it("fills one instance, finalises it and cycles to the next", () => {
    const manager = new GrassManager({ vehicleIndex: 0 }, new MeshLambertMaterial(), 3, "grass");
    manager.init(4);
    expect(manager.instances).toHaveLength(3);
    const first = manager.curInstance;
    expect(first.curIndex).toBe(0);

    addGrass(manager, 0, 0);
    addGrass(manager, 1, 0);
    addGrass(manager, 2, 0);
    expect(first.isFull).toBe(false);
    addGrass(manager, 3, 0);

    // Full: the instance is finalised and moved to the back of the queue.
    expect(first.isFull).toBe(true);
    expect(first.mesh.count).toBe(4);
    expect(manager.instances[2]).toBe(first);
    expect(manager.curInstance).not.toBe(first);

    // The next instance takes its own origin from its first sprite.
    addGrass(manager, 4, 0);
    expect(manager.curInstance.ox).toBe(8);
    expect(manager.curInstance.oz).toBe(12);
    expect(manager.curInstance.curIndex).toBe(1);
    manager.update();
    expect(manager.curInstance.mesh.count).toBe(1);
    const position = manager.curInstance.mesh.instanceMatrix.array;
    // The instance is positioned at its origin (8, 1, 12), so the sprite's own
    // matrix carries only its height.
    expect(position[12]).toBe(0);
    expect(position[13]).toBe(1);
    expect(position[14]).toBe(0);
  });

  it("adds a fresh instance when the next one still belongs to a live chunk", () => {
    const road = { vehicleIndex: 10 };
    const manager = new GrassManager(road, new MeshLambertMaterial(), 3, "grass");
    manager.init(2);
    const [a, b, c] = manager.instances;
    addGrass(manager, 0, 15);
    addGrass(manager, 1, 15);
    expect(manager.instances).toEqual([b, c, a]);
    addGrass(manager, 2, 15);
    addGrass(manager, 3, 15);
    expect(manager.instances).toEqual([c, a, b]);
    // `a` retires at vehicle index 15, which has not been reached yet, so a
    // fourth instance is created rather than reusing it.
    addGrass(manager, 4, 15);
    addGrass(manager, 5, 15);
    expect(manager.instances).toHaveLength(4);
    expect(manager.instances[1]).toBe(a);
    expect(manager.instances[0]).not.toBe(a);
    expect(manager.instances[0]?.retireIndex).toBe(10);
  });

  it("reads the retire index from the road when an instance is reset", () => {
    const road = { vehicleIndex: 3 };
    const manager = new GrassManager(road, new MeshLambertMaterial(), 1, "grass");
    manager.init(1);
    addGrass(manager, 0, 0);
    road.vehicleIndex = 9;
    addGrass(manager, 1, 0);
    expect(manager.instances[0]?.retireIndex).toBe(9);
  });
});

describe("BushManager", () => {
  it("queues bushes until the embedded model has loaded, then adds them", async () => {
    const manager = new BushManager({ vehicleIndex: 0 }, new MeshLambertMaterial(), 3, "bush");
    manager.init(8);
    addBush(manager, 0, 0, 1);
    // The prototype geometry is still loading, so nothing has been drawn.
    expect(manager.curInstance.mesh).toBeUndefined();
    expect(manager.curInstance.curIndex).toBe(0);

    await vi.waitFor(() => expect(BushInstance.protoGeo).toBeTruthy());
    addBush(manager, 1, 0, 2);

    // The next call flushes the queued bush: both are on the instance now.
    expect(manager.curInstance.curIndex).toBe(2);
    const geometry = manager.curInstance.mesh.geometry;
    const variant = geometry.getAttribute("variant");
    const normal = geometry.getAttribute("groundNormal");
    const shadow = geometry.getAttribute("shadow");
    expect(variant.getX(0)).toBe(1);
    expect(variant.getX(1)).toBe(2);
    expect(normal.getY(0)).toBe(1);
    expect(shadow.getX(1)).toBeCloseTo(0.4, 6);
    manager.update();
    expect(manager.curInstance.mesh.count).toBe(2);
  });
});
