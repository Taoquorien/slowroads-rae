/**
 * Small DOM helpers shared by the settings components.
 *
 * The original's settings UI is a set of Svelte components
 * (`nodes/3.da2ad8c8.js:10960-15839`); the reconstruction builds the same
 * elements by hand, so every component here creates its nodes in the order the
 * compiled `c()` / `m()` functions do and removes them in `destroy()`.
 */

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

export function text(data: string): Text {
  return document.createTextNode(data);
}

/** A component that owns DOM and listeners. */
export interface Destroyable {
  destroy(): void;
}

const BASE = import.meta.env.BASE_URL;

/** `"/img/ico_settings.svg"` and the other root-relative asset paths of the page. */
export function assetUrl(path: string): string {
  return `${BASE}${path}`;
}

export interface Fade {
  /** Svelte `transition: fade` intro: opacity 0 → 1, linear, over `duration` ms. */
  intro(): void;
  /** The outro, 1 → 0; the node is removed when it resolves. */
  outro(): Promise<void>;
  /** Stop a running animation (the node is being removed at once). */
  stop(): void;
}

/**
 * The `fade` transition (`Tt` in the compiled code, `{ duration: 100 }` on the
 * settings shell and `{ delay: 0, duration: 500 }` on the low-framerate prompt):
 * a linear opacity ramp driven by `requestAnimationFrame`.
 */
export function fade(element: HTMLElement, duration: number): Fade {
  let raf = 0;
  const run = (from: number, to: number): Promise<void> =>
    new Promise((resolve) => {
      cancelAnimationFrame(raf);
      const start = performance.now();
      const frame = (now: number): void => {
        const t = Math.min(1, Math.max(0, (now - start) / duration));
        element.style.opacity = String(from + (to - from) * t);
        if (t < 1) raf = requestAnimationFrame(frame);
        else resolve();
      };
      element.style.opacity = String(from);
      raf = requestAnimationFrame(frame);
    });
  return {
    intro: () => {
      void run(0, 1);
    },
    outro: () => run(1, 0),
    stop: () => cancelAnimationFrame(raf),
  };
}

/** Svelte's `to_number`: an empty field is `null`, anything else is `+value`. */
export function toNumber(value: string): number | null {
  return value === "" ? null : Number(value);
}
