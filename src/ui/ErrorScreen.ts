import { crashState, touchscreen } from "../config/LiveState";
import { profileManager } from "../config/ProfileManager";
import { el, text } from "./settings/dom";

/**
 * The error screen — the recovered `pv` (`nodes/3.da2ad8c8.js:18823-18970`).
 *
 * The game's `onCrash` fills the crash store; the page shows this over
 * everything. It names the step that failed and its message, offers a reload
 * and a link to a different seed, and carries the debug log (which a
 * touchscreen does not show) with a button that copies it.
 */
export class ErrorScreen {
  readonly root: HTMLDivElement;

  constructor(parent: HTMLElement) {
    const info = crashState.value;
    const touch = touchscreen.value;
    const root = el("div", "error");
    root.classList.toggle("error-touch", touch);
    root.appendChild(el("div", "error-title", "Error"));

    const display = el("div", "error-display");
    display.append(
      el("div", "error-type", info ? info.type + "" : ""),
      el("div", "error-msg", info ? info.msg + "" : ""),
    );
    root.appendChild(display);

    const watdo = el("div", "error-watdo");
    // The original's fixed text, whitespace and all.
    watdo.appendChild(
      text(
        `Sorry, something went wrong - please try reloading.

                    `,
      ),
    );
    const reload = el("div", "ui-btn ui-btn-active error-reload", "Reload");
    reload.addEventListener("click", () => location.reload());
    const seed = el("a", "ui-link", "click here");
    seed.href = "#";
    seed.addEventListener("click", () => {
      profileManager.forceNewSeed();
      location.reload();
    });
    watdo.append(reload, text("If this keeps happening, "), seed, text(" to try a different seed."));
    root.appendChild(watdo);

    const log = el("div", "error-log");
    if (!touch) {
      const content = el("pre");
      content.id = "error-log-content";
      content.textContent = info ? info.log + "" : "";
      log.appendChild(content);
    }
    const copy = el("div", "error-log-copy", "COPY LOG");
    copy.addEventListener("click", () => {
      const content = document.getElementById("error-log-content");
      if (content) void navigator.clipboard.writeText("```\n" + content.innerHTML + "\n```");
    });
    log.appendChild(copy);
    root.appendChild(log);

    this.root = root;
    parent.appendChild(root);
  }

  destroy(): void {
    this.root.remove();
  }
}

/**
 * The notice shown when the page runs inside another page's frame — the
 * recovered `bv` (`nodes/3.da2ad8c8.js:19058-19140`).
 */
export function createEmbedNotice(): HTMLDivElement {
  const notice = el("div", "ui-mb");
  const title = el("span", undefined, "UNLICENSED EMBED");
  title.style.fontSize = "1.25rem";
  const link = el("a", "ui-mb-a", "slowroads.io");
  link.href = "https://slowroads.io";
  notice.append(title, text(" "), el("br"), text("Play the original ad-free on "), link);
  return notice;
}
