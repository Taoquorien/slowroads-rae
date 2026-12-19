import { describe, expect, it } from "vitest";
import { Alea } from "../src/core/Random";

describe("Alea", () => {
  it("repeats for the same seed", () => {
    const a = new Alea("slow-roads");
    const b = new Alea("slow-roads");
    for (let i = 0; i < 64; i++) expect(a.next()).toBe(b.next());
  });

  it("produces values in [0, 1)", () => {
    const rng = new Alea("a");
    for (let i = 0; i < 2000; i++) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("separates seeds", () => {
    const a = new Alea("a");
    const b = new Alea("b");
    expect(a.next()).not.toBe(b.next());
  });
});
