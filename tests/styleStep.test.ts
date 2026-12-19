import { beforeEach, describe, expect, it } from "vitest";
import { SceneId } from "../src/config/WorldSettings";
import type { TimeId, WeatherId } from "../src/environment/PresetData";
import type { SeasonId } from "../src/environment/Seasons";
import {
  DRIFTMAS_SEASON_KEYS,
  SEASON_KEYS,
  TIME_KEYS,
  WEATHER_KEYS,
  driftmasStyleSettings,
  offworldStyleSettings,
  setLiveStyle,
  stepLiveStyle,
  styleSettings,
} from "../src/environment/StyleSettings";
import { OFFWORLD_LOCATIONS, OFFWORLD_TIMES } from "../src/world/offworld/styleTable";

/** The order `nextStyle()` walks: weather, then time, then season. */
function order(seasons: readonly string[]): string[] {
  const out: string[] = [];
  for (const season of seasons) {
    for (const time of TIME_KEYS) {
      for (const weather of WEATHER_KEYS) out.push(`${season}/${time}/${weather}`);
    }
  }
  return out;
}

function write(store: typeof styleSettings, combo: string): void {
  const [season, time, weather] = combo.split("/") as [SeasonId, TimeId, WeatherId];
  store.setMany({ season, time, weather });
}

function read(store: typeof styleSettings): string {
  return `${store.get("season")}/${store.get("time")}/${store.get("weather")}`;
}

describe("scene style stepping", () => {
  beforeEach(() => {
    setLiveStyle(SceneId.Hills);
    styleSettings.setMany({ season: "summer", time: "day", weather: "clear" });
  });

  it("walks the Hills styles in the original's order, forwards and backwards", () => {
    const all = order(SEASON_KEYS);
    expect(all).toHaveLength(32);
    for (let i = 0; i < all.length; i++) {
      write(styleSettings, all[i]!);
      stepLiveStyle(1);
      expect(read(styleSettings)).toBe(all[(i + 1) % all.length]);
      stepLiveStyle(-1);
      expect(read(styleSettings)).toBe(all[i]);
      stepLiveStyle(-1);
      expect(read(styleSettings)).toBe(all[(i + all.length - 1) % all.length]);
    }
  });

  it("keeps the Driftmas season and wraps within it", () => {
    setLiveStyle(SceneId.Driftmas);
    const all = order(DRIFTMAS_SEASON_KEYS);
    expect(all).toHaveLength(8);
    for (let i = 0; i < all.length; i++) {
      write(driftmasStyleSettings, all[i]!);
      stepLiveStyle(1);
      expect(read(driftmasStyleSettings)).toBe(all[(i + 1) % all.length]);
    }
    expect(driftmasStyleSettings.get("season")).toBe("winter");
  });

  it("steps the Off-World time, then the location", () => {
    offworldStyleSettings.setMany({ location: "mars", time: "day" });
    setLiveStyle(SceneId.OffWorld);
    const readOffWorld = (): string => `${offworldStyleSettings.get("location")}/${offworldStyleSettings.get("time")}`;
    stepLiveStyle(1);
    expect(readOffWorld()).toBe("mars/night");
    stepLiveStyle(1);
    expect(readOffWorld()).toBe("moon/day");
    stepLiveStyle(1);
    expect(readOffWorld()).toBe("moon/night");
    stepLiveStyle(1);
    expect(readOffWorld()).toBe("venus/day");
    stepLiveStyle(1);
    expect(readOffWorld()).toBe("venus/night");
    stepLiveStyle(1);
    expect(readOffWorld()).toBe("mars/day");
  });

  it("steps the Off-World style back the way it steps forward", () => {
    offworldStyleSettings.setMany({ location: "mars", time: "day" });
    setLiveStyle(SceneId.OffWorld);
    const readOffWorld = (): string => `${offworldStyleSettings.get("location")}/${offworldStyleSettings.get("time")}`;
    // The scene's `styleHistory` entry is never read back by `prevStyle`.
    stepLiveStyle(-1);
    expect(readOffWorld()).toBe("venus/night");
    stepLiveStyle(-1);
    expect(readOffWorld()).toBe("venus/day");
    stepLiveStyle(-1);
    expect(readOffWorld()).toBe("moon/night");
    stepLiveStyle(-1);
    expect(readOffWorld()).toBe("moon/day");
    stepLiveStyle(-1);
    expect(readOffWorld()).toBe("mars/night");
    stepLiveStyle(-1);
    expect(readOffWorld()).toBe("mars/day");
    expect(OFFWORLD_LOCATIONS).toEqual(["mars", "moon", "venus"]);
    expect(OFFWORLD_TIMES).toEqual(["day", "night"]);
  });

  it("writes the scene's block to the saved settings when the scene is built", () => {
    localStorage.removeItem("settings_Scene");
    setLiveStyle(SceneId.OffWorld);
    const saved = JSON.parse(localStorage.getItem("settings_Scene") ?? "{}") as {
      scene: number;
      savedConfigs: Record<string, unknown>;
    };
    // The Scene store's own scene value stays Hills whatever share code is open.
    expect(saved.scene).toBe(0);
    expect(saved.savedConfigs).toEqual({
      Hills: { preset: 0 },
      OffWorld: { location: offworldStyleSettings.get("location"), time: offworldStyleSettings.get("time"), preset: 0 },
      Woods: { preset: 0 },
    });
  });
});
