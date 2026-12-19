/**
 * Frame ticker — the recovered `Wg` (`conifers.26f84295.js:25789-26083`).
 *
 * The original updates once per animation frame with a *smoothed* frame
 * delta, not a fixed step:
 *
 * - `dT = time - pTime`; a frame longer than `qr` (0.1 s) is clamped to
 *   0.1 s, or to the previous `smoothDT` on the first frame after a resume
 *   (`wasPaused2`);
 * - `smoothDT = smoothDT * 0.95 + dT * 0.05`, starting from 1/60;
 * - the page controller's `rawUpdate` ignores the raw delta and calls
 *   `update(Je.smoothDT)` (`nodes/3.da2ad8c8.js:6689`);
 * - the vehicle sub-steps physics in 10 ms slices inside its own update
 *   (`Oi.updateLive`, `DevMidlineGenerator.7013ef99.js:6584-6593`), so every
 *   other system sees the whole smoothed frame delta.
 *
 * The ticker starts paused. It also owns:
 *
 * - the pause state every listener is told about (`addStateListener`);
 * - a 33 ms timer for the HUD and a second one for slow upkeep
 *   (`addSlowListener`, `addVerySlowListener`); the original starts the
 *   second with the first one's interval, so both run every 33 ms;
 * - window blur / focus: the game pauses when the window loses focus if the
 *   Gameplay setting `pauseOnUnfocus` is on, and resumes on focus only when
 *   it was running before;
 * - `blurred`, which follows `document.visibilityState`;
 * - the lock (`lock()` / `unlock()`) a prompt can put on the ticker.
 *
 * The original's debug keys (step, speed factor) are left out: they are
 * registered on a second input manager that is never initialised, so they
 * cannot fire (`conifers.26f84295.js:25387, 25849-25852`).
 */
import { debugLog } from "../config/DebugLog";

export type UpdateFn = (dt: number, appTime: number) => void;
/** The render pass runs on the same frame as the update and gets the same `smoothDT`. */
export type RenderFn = (appTime: number, dt: number) => void;
/** Slow listeners get the wall-clock time since the previous slow tick. */
export type SlowFn = (dt: number, appTime: number) => void;

/** Recovered `qr`: the longest frame delta the ticker passes on. */
const MAX_FRAME_DT = 0.1;
/** Recovered `slowInterval`; `verySlowInterval` (330) is defined but never used. */
const SLOW_INTERVAL = 33;

export class GameLoop {
  private readonly startTime = performance.now() / 1000;
  private time = this.startTime;
  private pTime = this.startTime;
  private appTime = 0;
  private dT = 0;
  private smoothDT = 1 / 60;
  /** Recovered `wasPaused2`: the first frame after a resume. */
  private resumed = true;
  private raf = 0;
  /** Recovered `paused`, which starts `true`. */
  private running = false;
  /** Recovered `locked`: `resume()` does nothing while a prompt holds the lock. */
  private locked = false;
  /** Recovered `wasPaused`: whether the ticker ran before the window lost focus. */
  private wasRunning = false;
  /** Recovered `blurred`. */
  private blurred = false;
  private slowTimer = 0;
  private verySlowTimer = 0;
  private pSlowTime = 0;
  private pVerySlowTime = 0;
  private initialised = false;
  private destroyed = false;
  // Frame-rate sampling (`initSample` and the `sampling` branch of `tick`).
  private hasSampled = false;
  private sampling = false;
  private sampleStartTime = 0;
  private readonly sampleInterval = 1;
  private sampleCount = 0;
  private sampleAttempts = 0;
  /** `nominalFrameRate`: read by the debug single-step only. */
  nominalFrameRate: number;
  private framerateSamples: Record<number, number> = {};
  /** Recovered `stateListeners`: notified whenever the ticker pauses or resumes. */
  private readonly stateListeners: Array<(paused: boolean) => void> = [];
  /** `listeners`: every-frame listeners besides the game's own update. */
  private readonly frameListeners: UpdateFn[] = [];
  private readonly slowListeners: SlowFn[] = [];
  private readonly verySlowListeners: SlowFn[] = [];
  private readonly blurListeners: Array<(blurred: boolean) => void> = [];

  constructor(
    private readonly update: UpdateFn,
    private readonly render: RenderFn,
    /** `ji.pauseOnUnfocus`, read when the window loses focus. */
    private readonly pauseOnUnfocus: () => boolean,
  ) {
    // `this.storedFPS = parseInt(localStorage.getItem("fps"))` — `NaN` when
    // nothing has been stored yet.
    try {
      this.nominalFrameRate = Number.parseInt(localStorage.getItem("fps") as string, 10);
    } catch {
      this.nominalFrameRate = Number.NaN;
    }
  }

  /** `Je.appTime`: seconds since the ticker was created. */
  get elapsed(): number {
    return this.appTime;
  }

  /** The ticker is not running: the game is paused. */
  get paused(): boolean {
    return !this.running;
  }

  /** `Je.blurred`: the page is not visible. */
  get isBlurred(): boolean {
    return this.blurred;
  }

  /**
   * `Je.speedFactor`: always 1 — the keys that change it are dead in the
   * original (see the class comment).
   */
  get speedFactor(): number {
    return 1;
  }

  /** `Je.toggle()`: pause and resume. */
  toggle(): void {
    if (this.running) this.stop();
    else this.start();
  }

  /** `Je.lock()`: pause, and stay paused until `unlock()`. */
  lock(): void {
    this.locked = true;
    this.stop();
  }

  /** `Je.unlock()`. */
  unlock(): void {
    this.locked = false;
    this.start();
  }

  /** Recovered `Je.addStateListener` / `updateStateListeners`. */
  addStateListener(listener: (paused: boolean) => void): void {
    if (!this.stateListeners.includes(listener)) this.stateListeners.push(listener);
  }

  removeStateListener(listener: (paused: boolean) => void): void {
    const index = this.stateListeners.indexOf(listener);
    if (index >= 0) this.stateListeners.splice(index, 1);
  }

  /** Recovered `addListener` / `removeListener` (26036-26045): the audio manager's fade-in. */
  addListener(listener: UpdateFn): void {
    if (!this.frameListeners.includes(listener)) this.frameListeners.push(listener);
  }

  removeListener(listener: UpdateFn): void {
    const index = this.frameListeners.indexOf(listener);
    if (index >= 0) this.frameListeners.splice(index, 1);
  }

  /** Recovered `addSlowListener` / `addVerySlowListener` / `addBlurListener`. */
  addSlowListener(listener: SlowFn): void {
    if (!this.slowListeners.includes(listener)) this.slowListeners.push(listener);
  }

  addVerySlowListener(listener: SlowFn): void {
    if (!this.verySlowListeners.includes(listener)) this.verySlowListeners.push(listener);
  }

  addBlurListener(listener: (blurred: boolean) => void): void {
    if (!this.blurListeners.includes(listener)) this.blurListeners.push(listener);
  }

  removeBlurListener(listener: (blurred: boolean) => void): void {
    const index = this.blurListeners.indexOf(listener);
    if (index >= 0) this.blurListeners.splice(index, 1);
  }

  /**
   * Recovered `initSample()` (25930-25948): the game queues it as the
   * "Ticket.initSample" job when a scene finishes loading. It samples the
   * frame rate for a second and stores the rounded result under
   * `localStorage["fps"]`; nothing else reads it.
   */
  initSample(): boolean {
    this.sampleAttempts++;
    if (this.sampleAttempts > 10) {
      debugLog.add("TICKER: Framerate too low to sample; defaulting to 60");
      this.sampling = false;
      this.nominalFrameRate = 60;
      this.sampleAttempts = 0;
      this.hasSampled = true;
      localStorage.setItem("fps", String(this.nominalFrameRate));
      return true;
    }
    debugLog.add("TICKER: Initialising framerate sample");
    this.sampling = true;
    this.sampleStartTime = this.appTime;
    this.framerateSamples = {};
    this.sampleCount++;
    return true;
  }

  /**
   * Recovered `init()`: the window handlers, then the first resume. The
   * game's listeners must be registered before this is called.
   */
  init(): void {
    if (this.initialised) return;
    this.initialised = true;
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("focus", this.onFocus);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    this.start();
  }

  /** Recovered `resume()`. */
  start(): void {
    if (this.locked || this.running || this.destroyed) return;
    this.running = true;
    this.resumed = true;
    for (const listener of this.stateListeners) listener(false);
    // `resume()` marks the first frame and ticks immediately.
    this.tick();
    this.slowTimer = window.setInterval(this.slowTick, SLOW_INTERVAL);
    this.verySlowTimer = window.setInterval(this.verySlowTick, SLOW_INTERVAL);
  }

  /** Recovered `pause()`. */
  stop(): void {
    if (!this.running) return;
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.clearInterval(this.slowTimer);
    window.clearInterval(this.verySlowTimer);
    for (const listener of this.stateListeners) listener(true);
  }

  /** Recovered `destroy()`. */
  destroy(): void {
    this.destroyed = true;
    this.stop();
    this.stateListeners.length = 0;
    this.frameListeners.length = 0;
    this.slowListeners.length = 0;
    this.verySlowListeners.length = 0;
    this.blurListeners.length = 0;
    if (this.initialised) {
      window.removeEventListener("blur", this.onBlur);
      window.removeEventListener("focus", this.onFocus);
      document.removeEventListener("visibilitychange", this.onVisibilityChange);
    }
    cancelAnimationFrame(this.raf);
  }

  private readonly onBlur = (): void => {
    this.wasRunning = this.running;
    if (this.pauseOnUnfocus()) this.stop();
  };

  private readonly onFocus = (): void => {
    if (!this.wasRunning) return;
    this.wasRunning = false;
    this.start();
  };

  private readonly onVisibilityChange = (): void => {
    this.blurred = document.visibilityState != "visible";
    for (const listener of this.blurListeners) listener(this.blurred);
  };

  private readonly tick = (): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.tick);
    this.time = performance.now() / 1000;
    this.appTime = this.time - this.startTime;
    this.dT = this.time - this.pTime;
    if (this.dT > MAX_FRAME_DT) this.dT = this.resumed ? this.smoothDT : MAX_FRAME_DT;
    if (this.resumed) {
      this.dT = this.smoothDT;
      this.resumed = false;
    }
    this.smoothDT = this.smoothDT * 0.95 + this.dT * 0.05;
    if (this.sampling) {
      if (this.dT >= MAX_FRAME_DT) {
        this.initSample();
      } else if (this.appTime - this.sampleStartTime > this.sampleInterval) {
        const entries = Object.entries(this.framerateSamples).sort((a, b) => b[1] - a[1]);
        this.nominalFrameRate = entries.length ? Number.parseInt(entries[0]![0], 10) : Number.NaN;
        const unstable =
          !this.nominalFrameRate ||
          (entries.length > 1 && entries[1]![1] > entries[0]![1] / 2 && Math.abs(entries[0]![1] - entries[1]![1]) > 5);
        if (unstable) {
          debugLog.add("TICKER: Unstable framerate " + entries[0] + ", " + entries[1]);
          this.initSample();
        } else {
          debugLog.add("Test frame rate " + this.nominalFrameRate);
          // The original starts a new sample below 30 fps and then still runs
          // the statements after the conditional, which end the sampling.
          if (this.nominalFrameRate < 30) this.initSample();
          else if (this.nominalFrameRate < 40) this.nominalFrameRate = 30;
          else if (this.nominalFrameRate < 63) this.nominalFrameRate = 60;
          else if (this.nominalFrameRate < 78) this.nominalFrameRate = 75;
          else if (this.nominalFrameRate < 128) this.nominalFrameRate = 120;
          else if (this.nominalFrameRate < 151) this.nominalFrameRate = 144;
          debugLog.add("TICKER: Using nominal frame rate " + this.nominalFrameRate);
          localStorage.setItem("fps", String(this.nominalFrameRate));
          this.hasSampled = true;
          this.sampling = false;
          this.sampleCount = 0;
        }
      } else {
        const rate = Math.round(Math.round(1 / this.dT) / 5) * 5;
        this.framerateSamples[rate] = (this.framerateSamples[rate] ?? 0) + 1;
      }
    } else if (!this.hasSampled) {
      this.nominalFrameRate = 1 / this.dT;
    }
    this.pTime = this.time;
    if (this.dT) {
      this.update(this.smoothDT, this.appTime);
      // `updateListeners()` hands out the raw frame delta.
      for (const listener of this.frameListeners) listener(this.dT, this.appTime);
      this.render(this.appTime, this.smoothDT);
    }
  };

  private readonly slowTick = (): void => {
    const now = Date.now() / 1000;
    const dt = now - this.pSlowTime;
    for (const listener of this.slowListeners) listener(dt, this.appTime);
    this.pSlowTime = now;
  };

  private readonly verySlowTick = (): void => {
    const now = Date.now() / 1000;
    const dt = now - this.pVerySlowTime;
    for (const listener of this.verySlowListeners) listener(dt, this.appTime);
    this.pVerySlowTime = now;
  };
}
