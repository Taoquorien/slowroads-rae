import { describe, expect, it } from "vitest";
import { HeightField, HILLS_HEIGHTMAP, smootherLerp } from "../src/terrain/HeightField";

describe("HeightField", () => {
  it("uses the recovered tile layout", () => {
    const field = new HeightField();
    expect(field.tileSize).toBe(3000);
    expect(field.config.depth).toBe(4);
    expect(field.config.layerResolutions).toEqual([3, 21, 17, 31]);
    expect(field.config.offset).toBe(HILLS_HEIGHTMAP.offset);
  });

  it("is deterministic for the same seed", () => {
    const a = new HeightField();
    const b = new HeightField();
    const samples: Array<[number, number]> = [[0, 0], [123.5, -800], [2999, 2999], [9500, -4200]];
    for (const [x, z] of samples) {
      expect(a.getXZ(x, z)).toBe(b.getXZ(x, z));
    }
  });

  it("produces finite heights and continuous neighbours", () => {
    const field = new HeightField();
    for (let i = 0; i < 200; i++) {
      const x = (i - 100) * 13.7;
      const z = Math.sin(i) * 900;
      const h = field.getXZ(x, z);
      expect(Number.isFinite(h)).toBe(true);
      expect(Math.abs(h)).toBeLessThan(1000);
      expect(Math.abs(field.getXZ(x + 0.5, z) - h)).toBeLessThan(25);
    }
  });

  it("is continuous across tile seams", () => {
    const field = new HeightField();
    for (const z of [17, 777, -1204]) {
      const left = field.getXZ(2999.9, z);
      const right = field.getXZ(3000.1, z);
      expect(Math.abs(left - right)).toBeLessThan(35);
    }
  });

  it("matches the recovered smootherLerp endpoints", () => {
    expect(smootherLerp(0)).toBeCloseTo(1, 6);
    expect(smootherLerp(1)).toBeCloseTo(0, 6);
  });
});
