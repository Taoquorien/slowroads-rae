/**
 * The prompt shown in the upper middle of the screen: the controls intro, the
 * "return to the road" hint, the boost hint, and the wrong-way / reversing
 * hints.
 *
 * Recovered from `nodes/3.da2ad8c8.js:877-889` (the prompt enum `Te`, the
 * store `$e` and the 7 s intro timer) and `:16984-17310` (the markup of each
 * prompt and the 500 ms fade). The key prompts are only drawn while the
 * on-screen controls are off (`:16912`, `si` being the `touchscreen` store set
 * at `:20465`). The styles are the original's
 * `.prompt-*` rules (`assets/3.988f5726.css:2011-2080`).
 */

import { touchscreen } from "../config/LiveState";

/** Recovered `Te`: the prompt the HUD is showing. */
export enum Prompt {
  None = 0,
  Intro = 1,
  Reset = 2,
  Boost = 3,
  UTurn = 4,
  Onward = 5,
}

const BASE = import.meta.env.BASE_URL;

const key = (label: string, style = ""): string =>
  `<div class="prompt-indicator prompt-key"${style ? ` style="${style}"` : ""}>${label}</div>`;
const label = (text: string): string => `<div class="prompt-label">${text}</div>`;
const icon = (name: string): string =>
  `<div class="prompt-indicator prompt-icon"><img class="prompt-icon-img" alt="" src="${BASE}img/${name}.svg"></div>`;

/** Recovered `_o`: WASD drive, F autodrive, Q/E change scene. */
const INTRO = `<div class="prompt-intro">
  <div class="prompt-intro-group">
    <div class="prompt-intro-key-group" style="margin-top: -5.5rem; margin-bottom: 0.2rem">${key("W")}</div>
    <div class="prompt-intro-key-group" style="gap: 0.2rem">${key("A")}${key("S")}${key("D")}</div>
    ${label("Drive")}
  </div>
  <div class="prompt-intro-group">${key("F")}${label("Autodrive")}</div>
  <div class="prompt-intro-group">
    <div class="prompt-intro-key-group">${key("Q")}${key("E")}</div>
    ${label("Change scene")}
  </div>
</div>`;

/** Recovered `bo`, `wo`, `yo`, `So`. */
const FRAGMENTS: Record<Exclude<Prompt, Prompt.None>, string> = {
  [Prompt.Intro]: INTRO,
  [Prompt.Reset]: `${key("R")}${label("Return to the road")}`,
  [Prompt.Boost]: `${key("Shift", "max-width: 100%")}${label("Hold to boost")}`,
  [Prompt.UTurn]: `${icon("ico_uturn")}${label("Turn back")}`,
  [Prompt.Onward]: `${icon("ico_onwards")}${label("Ever onward")}`,
};

/** Recovered fade duration of the prompt block. */
const FADE_MS = 500;

export class Prompts {
  readonly root: HTMLDivElement;
  private state = Prompt.None;
  private content: HTMLDivElement | null = null;
  /** The `show()` timers and the timers that remove a block after its fade. */
  private readonly timers = new Set<number>();
  /** The on-screen controls are in use (`si`). */
  private touch = false;
  private readonly onTouchscreen = (value: boolean): void => {
    this.touch = value;
    // The original's `{#if !$touchscreen}` wraps the key prompts alone, so
    // switching the on-screen controls on or off redraws only those; the
    // wrong-way and reversing icons are left as they are.
    if (this.state !== Prompt.None && this.state !== Prompt.UTurn && this.state !== Prompt.Onward) this.render();
  };

  constructor(parent: HTMLElement) {
    this.root = document.createElement("div");
    this.root.className = "prompt-main";
    parent.appendChild(this.root);
    touchscreen.addListener(this.onTouchscreen);
  }

  get value(): Prompt {
    return this.state;
  }

  /** Recovered `$e.set()`. */
  set(state: Prompt): void {
    if (state === this.state) return;
    this.state = state;
    this.render();
  }

  /**
   * Recovered `Sn(s, e)`: show `state`, then clear it after `durationMs`
   * unless another prompt has taken its place.
   */
  show(state: Prompt, durationMs: number): void {
    this.set(state);
    const timer = window.setTimeout(() => {
      this.timers.delete(timer);
      if (this.state === state) this.set(Prompt.None);
    }, durationMs);
    this.timers.add(timer);
  }

  destroy(): void {
    for (const timer of this.timers) window.clearTimeout(timer);
    this.timers.clear();
    touchscreen.removeListener(this.onTouchscreen);
    this.root.remove();
  }

  private render(): void {
    const previous = this.content;
    if (previous) {
      previous.classList.remove("prompt-visible");
      // Every block is removed by its own timer, which a later render must not
      // cancel: a block left behind keeps its place in the column and pushes
      // the next prompt down (the intro left the "return to the road" hint
      // 124px too low).
      const timer = window.setTimeout(() => {
        this.timers.delete(timer);
        previous.remove();
      }, FADE_MS);
      this.timers.add(timer);
      this.content = null;
    }
    // Recovered `d[1] == !1` (`nodes/3.da2ad8c8.js:16912`): while the on-screen
    // controls are in use the key prompts (intro, reset, boost) are not drawn;
    // the wrong-way and reversing icons are.
    if (this.state === Prompt.None) return;
    if (this.touch && this.state !== Prompt.UTurn && this.state !== Prompt.Onward) return;
    const next = document.createElement("div");
    next.className = "prompt-content";
    next.innerHTML = FRAGMENTS[this.state];
    this.root.appendChild(next);
    this.content = next;
    // Fade in from the next frame so the opacity transition runs, unless
    // another prompt has already taken its place.
    requestAnimationFrame(() => {
      if (this.content === next) next.classList.add("prompt-visible");
    });
  }
}
