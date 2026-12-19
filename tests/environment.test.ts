import { describe, expect, it } from "vitest";
import { getEnvironmentPreset, resolveTime, resolveWeather } from "../src/environment/Presets";
import { resolveSeason, SEASONS } from "../src/environment/Seasons";

describe("environment presets", () => {
  it("resolves the recovered time and weather identifiers", () => {
    expect(resolveTime("morning")).toBe("morning");
    expect(resolveTime("night")).toBe("night");
    expect(resolveTime("dusk")).toBe("day");
    expect(resolveWeather("overcast")).toBe("overcast");
    expect(resolveWeather(undefined)).toBe("clear");
  });

  it("keeps every time preset internally consistent", () => {
    for (const time of ["morning", "day", "evening", "night"] as const) {
      const preset = getEnvironmentPreset("summer", time, "clear");
      expect(preset.time).toBe(time);
      // Recovered fog factors are fractions of the view distance.
      expect(preset.viewDistance * preset.fogFarFactor).toBeGreaterThan(
        preset.viewDistance * preset.fogNearFactor,
      );
      expect(preset.sunIntensity).toBeGreaterThan(0);
      expect(preset.ambientIntensity).toBeGreaterThan(0);
      // The recovered sun sits directly above the car.
      expect(preset.sunOffset[1]).toBeGreaterThan(0);
      const length = Math.hypot(...preset.sunOffset);
      expect(length).toBeGreaterThan(0);
    }
  });

  it("overcast lowers the sun and flattens the light", () => {
    const clear = getEnvironmentPreset("summer", "day", "clear");
    const overcast = getEnvironmentPreset("summer", "day", "overcast");
    expect(overcast.sunIntensity).toBeLessThan(clear.sunIntensity);
    expect(overcast.ambientIntensity).toBeLessThan(clear.ambientIntensity);
    expect(overcast.fogNearFactor).toBeLessThan(clear.fogNearFactor);
  });

  it("night is the darkest preset", () => {
    const presets = (["morning", "day", "evening", "night"] as const).map((time) => getEnvironmentPreset("summer", time, "clear"));
    const night = presets[3];
    expect(night).toBeDefined();
    if (!night) return;
    for (const preset of presets.slice(0, 3)) {
      expect(night.sunIntensity).toBeLessThan(preset.sunIntensity);
    }
  });
});

describe("season palettes", () => {
  it("resolves the four seasons with summer as default", () => {
    expect(resolveSeason("winter")).toBe("winter");
    expect(resolveSeason("monsoon")).toBe("summer");
    expect(Object.keys(SEASONS)).toEqual(["spring", "summer", "autumn", "winter"]);
  });

  it("gives winter the lowest snow line", () => {
    expect(SEASONS.winter.snowStart).toBeLessThan(SEASONS.summer.snowStart);
    expect(SEASONS.winter.snowStart).toBeLessThan(SEASONS.spring.snowStart);
    expect(SEASONS.winter.snowStart).toBeLessThan(SEASONS.autumn.snowStart);
  });

  it("gives each season distinct grass and canopy colours", () => {
    expect(new Set(Object.values(SEASONS).map((palette) => palette.grass)).size).toBe(4);
    expect(new Set(Object.values(SEASONS).map((palette) => palette.broadleaf)).size).toBe(4);
  });
});
