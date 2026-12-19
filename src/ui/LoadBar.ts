/**
 * The loading screen — the recovered `yv` / `Wo`
 * (`nodes/3.da2ad8c8.js:19224-19272, 20081-20148`).
 *
 * The page shows it while the scene's blocking jobs run: "LOADING", a hairline
 * progress bar, and the stage of the job that is currently running. The
 * original renders it in place of the HUD until the load-progress store
 * reaches 1, then fades it out over 300 ms after a 100 ms delay.
 *
 * It is opaque (`load-bar-init`) only for the very first load: the page's
 * `loading` state starts true and is only ever set false, the first time the
 * progress reaches 1, so every later rebuild shows the translucent bar over
 * the scene that is being replaced.
 */

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  return element;
}

/** Recovered outro: `Bl(e, fade, { delay: 100, duration: 300 })`. */
const FADE_MS = 300;
const FADE_DELAY_MS = 100;

export class LoadBar {
  readonly root: HTMLDivElement;
  private readonly fill: HTMLDivElement;
  private readonly stage: HTMLDivElement;
  private removeTimer: number | null = null;

  constructor(private readonly parent: HTMLElement) {
    this.root = el("div", "load-bar load-bar-init");
    const main = el("div", "load-bar-main");
    const label = el("div", "load-bar-prog");
    label.textContent = "LOADING";
    const bar = el("div", "load-bar-bar");
    this.fill = el("div", "load-bar-bar-fill");
    bar.appendChild(this.fill);
    this.stage = el("div", "load-bar-stage");
    main.append(label, bar, this.stage);
    this.root.appendChild(main);
    parent.appendChild(this.root);
  }

  /** `ct` (`nodes/3.da2ad8c8.js:20500-20502`): the fraction of the blocking work that is done. */
  setProgress(progress: number): void {
    this.fill.style.width = `${progress * 100}%`;
  }

  /** `ze`: the stage label of the job that is running. */
  setStage(stage: string): void {
    if (this.stage.textContent !== stage) this.stage.textContent = stage;
  }

  /** The load-progress store reached 1: the block is replaced by the HUD. */
  hide(): void {
    // `J = false`: the bar is translucent from here on.
    this.root.classList.remove("load-bar-init");
    this.root.style.opacity = "0";
    this.removeTimer = window.setTimeout(() => {
      this.removeTimer = null;
      this.root.remove();
    }, FADE_DELAY_MS + FADE_MS);
  }

  /** A failed start, or a world being rebuilt, brings the bar back at zero. */
  reset(): void {
    if (this.removeTimer !== null) {
      window.clearTimeout(this.removeTimer);
      this.removeTimer = null;
    }
    if (!this.root.isConnected) this.parent.appendChild(this.root);
    this.root.style.opacity = "";
    this.setProgress(0);
    this.setStage("");
  }
}
