import { beforeEach, describe, expect, it } from "vitest";
import { PromptDirector } from "../src/app/PromptDirector";
import type { PromptVehicleState } from "../src/app/PromptDirector";
import { flagSettings } from "../src/config/FlagSettings";
import { Prompt } from "../src/ui/Prompts";
import type { Prompts } from "../src/ui/Prompts";

/**
 * The prompt state machine of the recovered game controller
 * (`nodes/3.da2ad8c8.js:996-1049`): the "return to the road" hint appears
 * three seconds after the car has left the carriageway, and only until the
 * player has used the reset key once. The flag is set by the `Reset` signal
 * branch alone, so the placement at load and the autodriver's own resets must
 * not set it (the application wires `onReset()` to that branch).
 */

class PromptStub {
  value = Prompt.None;
  shown: { state: Prompt; ms: number } | null = null;

  set(state: Prompt): void {
    this.value = state;
  }

  show(state: Prompt, ms: number): void {
    this.set(state);
    this.shown = { state, ms };
  }
}

const state = (over: Partial<PromptVehicleState> = {}): PromptVehicleState => ({
  onRoad: true,
  inAutodrive: false,
  pitch: 0,
  speed: 0,
  hasBoost: false,
  ...over,
});

const offRoad = state({ onRoad: false });

function make(): { director: PromptDirector; prompts: PromptStub } {
  const prompts = new PromptStub();
  return { director: new PromptDirector(prompts as unknown as Prompts), prompts };
}

beforeEach(() => {
  flagSettings.set("hasUsedReset", false, true, true);
  flagSettings.set("hasUsedBoost", false, true, true);
  // A profile that has seen the controls intro, so no intro prompt is pending.
  localStorage.setItem("skip-controls", "false");
});

describe("return-to-road prompt", () => {
  it("appears after three seconds off the road", () => {
    const { director, prompts } = make();
    expect(prompts.value).toBe(Prompt.None);
    // The first update starts the timer, so four one-second updates are
    // exactly three seconds off the road.
    for (let i = 0; i < 4; i++) director.update(1, offRoad);
    expect(prompts.value).toBe(Prompt.None);
    director.update(0.1, offRoad);
    expect(prompts.value).toBe(Prompt.Reset);
  });

  it("is cleared once the car is back on the road", () => {
    const { director, prompts } = make();
    for (let i = 0; i < 5; i++) director.update(1, offRoad);
    expect(prompts.value).toBe(Prompt.Reset);
    director.update(0.1, state());
    expect(prompts.value).toBe(Prompt.None);
  });

  it("starts its three seconds again when the car gets back on the road first", () => {
    const { director, prompts } = make();
    director.update(1, offRoad);
    director.update(1, offRoad);
    director.update(0.1, state());
    director.update(1, offRoad);
    director.update(1.5, offRoad);
    expect(prompts.value).toBe(Prompt.None);
    director.update(1.6, offRoad);
    expect(prompts.value).toBe(Prompt.Reset);
  });

  it("is not shown again once the player has used the reset key", () => {
    const { director, prompts } = make();
    director.update(1, offRoad);
    director.onReset();
    expect(flagSettings.get("hasUsedReset")).toBe(true);
    for (let i = 0; i < 10; i++) director.update(1, offRoad);
    expect(prompts.value).toBe(Prompt.None);
  });

  it("is cleared by the player's reset", () => {
    const { director, prompts } = make();
    for (let i = 0; i < 5; i++) director.update(1, offRoad);
    expect(prompts.value).toBe(Prompt.Reset);
    director.onReset();
    expect(prompts.value).toBe(Prompt.None);
  });
});

describe("boost prompt", () => {
  it("is shown on a climb at speed and cleared by the first boost", () => {
    const { director, prompts } = make();
    director.update(0.1, state({ pitch: 0.2, speed: 10 }));
    expect(prompts.shown).toEqual({ state: Prompt.Boost, ms: 3000 });
    expect(prompts.value).toBe(Prompt.Boost);
    director.update(0.1, state({ pitch: 0.2, speed: 10, hasBoost: true }));
    expect(flagSettings.get("hasUsedBoost")).toBe(true);
    expect(prompts.value).toBe(Prompt.None);
  });

  it("is not shown in autodrive", () => {
    const { director, prompts } = make();
    director.update(0.1, state({ pitch: 0.2, speed: 10, inAutodrive: true }));
    expect(prompts.value).toBe(Prompt.None);
    expect(prompts.shown).toBeNull();
  });
});
