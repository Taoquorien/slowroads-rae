import { CHANGELOG } from "./changelogData";
import type { ChangelogEntry } from "./changelogData";

export interface ChangelogOptions {
  /** `Ri` (`Td`): the stored version is older than the current one. */
  newVersion: boolean;
  /** `onShowChangelog` (`T`): the panel was closed from inside. */
  onClose: () => void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  return element;
}

/**
 * One version of the changelog — the recovered `Oh` (`nodes/3.da2ad8c8.js:6966-7048`).
 * The version number links to that version's deployment when it has a
 * permalink (`Pl` is the constant `false`, so the link is always made).
 */
function changelogBlock(entry: ChangelogEntry, isNew: boolean): HTMLDivElement {
  const block = el("div", isNew ? "changelog new-version" : "changelog");
  const title = el("div", "changelog-title");
  const number = el("div", "changelog-version-number");
  if (isNew) number.classList.add("changelog-version-new");
  if (entry.permalink) {
    const link = el("a", "changelog-version-number-link");
    link.href = entry.permalink;
    link.textContent = entry.version;
    number.appendChild(link);
  } else {
    number.textContent = entry.version;
  }
  title.appendChild(number);
  const date = el("div", "changelog-date");
  date.textContent = entry.date;
  title.appendChild(date);
  block.appendChild(title);

  const list = el("div", "changelog-list");
  for (const change of entry.changes) {
    const item = el("div", "changelog-list-item");
    const dot = el("span", "list-dot");
    dot.textContent = "-";
    const text = el("span");
    text.textContent = change;
    item.append(dot, document.createTextNode(" "), text, document.createTextNode(" "));
    list.appendChild(item);
  }
  block.appendChild(list);
  return block;
}

/**
 * The changelog panel — the recovered `Pn` (`nodes/3.da2ad8c8.js:7049-7166`).
 *
 * It sits off the right edge of the splash (`translateX(100%)`) and slides in
 * when the version number or "See full details" is clicked. "Close" and a
 * mousedown anywhere outside the panel close it again; the full-screen
 * catcher only exists while the panel is shown.
 */
export class ChangelogPanel {
  private shown = false;
  private readonly root: HTMLDivElement;
  private readonly anchor: Comment;
  private outside: HTMLDivElement | null = null;

  constructor(parent: HTMLElement, before: Node | null, private readonly options: ChangelogOptions) {
    const root = (this.root = el("div"));
    root.id = "splash-changelog";
    root.style.transform = "translateX(100%)";
    const scrollable = el("div", "changelog-scrollable");
    CHANGELOG.forEach((entry, index) => {
      scrollable.appendChild(changelogBlock(entry, options.newVersion && index === 0));
    });
    root.appendChild(scrollable);
    const close = el("div", "changelog-close");
    close.textContent = "Close";
    close.addEventListener("click", this.close);
    root.appendChild(close);
    this.anchor = document.createComment("");
    parent.insertBefore(root, before);
    parent.insertBefore(document.createTextNode(" "), before);
    parent.insertBefore(this.anchor, before);
  }

  get isShown(): boolean {
    return this.shown;
  }

  /** `D` / `L` (`nodes/3.da2ad8c8.js:8175-8176`): the version number and "See full details" toggle. */
  toggle(): void {
    this.setShown(!this.shown);
  }

  setShown(shown: boolean): void {
    if (shown === this.shown) return;
    this.shown = shown;
    this.root.style.transform = `translateX(${shown ? 0 : 100}%)`;
    if (shown) {
      const outside = el("div", "splash-changelog-close");
      outside.addEventListener("mousedown", this.close);
      this.root.parentNode?.insertBefore(outside, this.anchor);
      this.outside = outside;
    } else {
      this.outside?.remove();
      this.outside = null;
    }
  }

  /** `a` (`nodes/3.da2ad8c8.js:7147-7149`): the panel closes itself and tells the splash. */
  private readonly close = (): void => {
    this.setShown(false);
    this.options.onClose();
  };
}
