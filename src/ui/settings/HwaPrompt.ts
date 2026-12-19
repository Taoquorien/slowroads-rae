import { el } from "./dom";

/**
 * The "Low Performance Detected" prompt (`No` / `mv`,
 * `nodes/3.da2ad8c8.js:18696-18785`).
 *
 * The game's hardware-acceleration check shows it over everything when the
 * first frames take too long, and locks the ticker until Dismiss is clicked.
 * It sits beside the game container in the document body, like the splash.
 */
export class HwaPrompt {
  private readonly root: HTMLDivElement;

  constructor(parent: HTMLElement, onDismiss: () => void) {
    this.root = el("div", "hwa-container");
    const main = el("div", "hwa-main");
    main.appendChild(el("div", "hwa-title", "Low Performance Detected"));
    const body = el("div", "hwa-body");
    // The original sets this fixed markup with `innerHTML`; it contains no
    // user input.
    body.innerHTML =
      'Make sure you have <span style="font-weight: 600">hardware acceleration</span> enabled in your browser and OS settings, then restart your browser.';
    main.appendChild(body);
    const dismiss = el("div", "hwa-dismiss", "Dismiss");
    dismiss.addEventListener("click", onDismiss);
    main.appendChild(dismiss);
    this.root.appendChild(main);
    parent.appendChild(this.root);
  }

  destroy(): void {
    this.root.remove();
  }
}
