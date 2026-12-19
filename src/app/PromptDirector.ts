import { flagSettings } from "../config/FlagSettings";
import { Prompt } from "../ui/Prompts";
import type { Prompts } from "../ui/Prompts";
import type { RoadProgressPrompt } from "../road/RoadPath";

/**
 * The prompt state machine of the original's game controller
 * (`nodes/3.da2ad8c8.js:893-1159`, class `Bd`): when each prompt appears and
 * disappears. The view is `Prompts`; the wrong-way and reversing detection
 * lives in `RoadPath.advanceVehicleNode` (the recovered `updateProgress`) and
 * reaches this class as a `RoadProgressPrompt`.
 */

/** The vehicle state the prompts read (recovered `H`). */
export interface PromptVehicleState {
  onRoad: boolean;
  inAutodrive: boolean;
  /** Body pitch in radians (`H.pitch`). */
  pitch: number;
  /** Speed in m/s (`H.speed`). */
  speed: number;
  /** Boost is being applied (`H.hasBoost`). */
  hasBoost: boolean;
}

/**
 * Recovered `qs`: the intro prompt's own key. The reset and boost flags are
 * part of the Flags settings group (`tt.hasUsedReset`, `tt.hasUsedBoost`), so
 * they are read from the store and follow a profile load.
 */
const FLAG_KEYS = {
  skipControls: "skip-controls",
} as const;

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

function writeFlag(key: string): void {
  try {
    localStorage.setItem(key, "false");
  } catch {
    // Storage is unavailable (private mode, sandboxed frame): the flag then
    // only lives for this page's lifetime.
  }
}

export class PromptDirector {
  /** Recovered `Je.appTime`. */
  private time = 0;
  /** Recovered `qs`: the intro prompt has been shown. */
  private introShown: boolean;
  private readonly reset = { timerStarted: false, didPrompt: false, startTime: 0 };
  private readonly boost = { didPrompt: false };

  constructor(private readonly prompts: Prompts) {
    // Recovered: `qs = !!localStorage.getItem("skip-controls")`, then the key
    // is written back as the string `false`, so the intro prompt only appears
    // on a profile's first load.
    this.introShown = readFlag(FLAG_KEYS.skipControls);
    writeFlag(FLAG_KEYS.skipControls);
    // Recovered `new Ko(qs ? Te.None : Te.Intro)`: on a profile's first load
    // the intro is the prompt from the start, so it is already fully faded in
    // when the scene is first drawn.
    if (!this.introShown) this.prompts.set(Prompt.Intro);
  }

  /** Recovered load-progress listener: the intro prompt's 7 s run starts when the scene is drawn. */
  onLoaded(): void {
    if (this.introShown) return;
    this.introShown = true;
    this.prompts.show(Prompt.Intro, 7000);
  }

  /** Recovered `pe.signal.Reset` branch of `updateLive`. */
  onReset(): void {
    flagSettings.set("hasUsedReset", true);
    if (this.prompts.value === Prompt.Reset) this.prompts.set(Prompt.None);
    this.reset.timerStarted = false;
    this.reset.didPrompt = false;
  }

  /** The prompt request of the recovered `updateProgress`. */
  onProgress(prompt: RoadProgressPrompt): void {
    if (prompt === "uturn") this.prompts.set(Prompt.UTurn);
    else if (prompt === "onward") this.prompts.set(Prompt.Onward);
    else if (prompt === "clear" && (this.prompts.value === Prompt.UTurn || this.prompts.value === Prompt.Onward)) {
      this.prompts.set(Prompt.None);
    }
  }

  /** Recovered `updateLive` prompt branches and `updateUI`'s boost flag. */
  update(dt: number, vehicle: PromptVehicleState): void {
    this.time += dt;

    if (!flagSettings.get("hasUsedReset") && !vehicle.onRoad) {
      if (!this.reset.timerStarted) {
        this.reset.timerStarted = true;
        this.reset.startTime = this.time;
      } else if (!this.reset.didPrompt && this.time - this.reset.startTime > 3) {
        this.reset.didPrompt = true;
        this.prompts.set(Prompt.Reset);
      }
    } else if (this.reset.timerStarted) {
      this.reset.timerStarted = false;
      this.reset.didPrompt = false;
    }

    if (this.prompts.value === Prompt.None) {
      if (
        !vehicle.inAutodrive &&
        !flagSettings.get("hasUsedBoost") &&
        vehicle.pitch > 0.12 &&
        vehicle.onRoad &&
        vehicle.speed > 5 &&
        !this.boost.didPrompt
      ) {
        this.boost.didPrompt = true;
        this.prompts.show(Prompt.Boost, 3000);
      }
    } else if (this.prompts.value === Prompt.Reset && vehicle.onRoad) {
      this.prompts.set(Prompt.None);
    }

    if (!flagSettings.get("hasUsedBoost") && vehicle.hasBoost) {
      flagSettings.set("hasUsedBoost", true);
      if (this.prompts.value === Prompt.Boost) this.prompts.set(Prompt.None);
    }
  }
}
