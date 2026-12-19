import "./splash.css";
import { ChangelogPanel } from "./ChangelogPanel";
import {
  SPLASH_ABOUT_HTML,
  SPLASH_ATTRIBUTIONS_HTML,
  SPLASH_BACKGROUND_HTML,
  SPLASH_CONTACT_HTML,
  SPLASH_FAQ,
  SPLASH_MAIN_BUTTONS_HTML,
  SPLASH_OLD_VERSION_HTML,
  SPLASH_ROADMAP_HTML,
  SPLASH_SMALLPRINT_HTML,
  SPLASH_STEAM_HTML,
  SPLASH_STEAM_PROMO_HTML,
  SPLASH_THANKS_HTML,
  SPLASH_VERSION,
} from "./splashContent";

const BASE = import.meta.env.BASE_URL;

/** `u` (`nodes/3.da2ad8c8.js:8150-8160`): the splash backgrounds. */
const BACKGROUNDS = [
  "autumn_01b",
  "autumn_02b",
  "autumn_03b",
  "autumn_04b",
  "autumn_05b",
  "autumn_06b",
  "autumn_07b",
  "autumn_08b",
  "autumn_09b",
].map((name) => `${BASE}img/${name}.webp`);

export interface SplashOptions {
  /** Recovered `toggleSplash` (`zt`): the "begin" button was pressed. */
  onBegin: () => void;
  /** Recovered `y`: a touch on "begin" switches the game to touchscreen mode. */
  onTouch: () => void;
  /** Recovered `qa` / `kd`: there is no `last-visit` in storage, so the background is fixed. */
  firstVisit: boolean;
  /** Recovered `Nr` (`$p`): the saved data was migrated from version 1. */
  migratedFromV1: boolean;
  /** Recovered `Id` (`_d`): the Steam promo window is open. */
  steamPromo: boolean;
  /** Recovered `si` (`sA`): the touch layout. */
  dynamic: boolean;
  /** Recovered `Ts` (`aA`): the scene is ready, so the button reads "continue". */
  continued: boolean;
  /** Recovered `webglError`. */
  webglError: boolean;
  /** Recovered `Ri` (`Td`): the version in storage is older than the current one. */
  newVersion: boolean;
  /** Recovered `ti`: a mobile user agent, where the changelog is not rendered. */
  mobile: boolean;
  /** Recovered `n`: the quick changes of the versions newer than the stored one. */
  quickChanges: string[];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  return element;
}

/** A block whose content is one of the original's static markup strings. */
function markup(parent: HTMLElement, className: string, html: string, background?: string): HTMLDivElement {
  const element = el("div", className);
  if (background) element.style.background = background;
  // The original serves its images and the privacy page from the site root;
  // the reconstruction keeps them under the deployment base path.
  element.innerHTML = html
    .replace(/(src|href)="\/img\//g, `$1="${BASE}img/`)
    .replace('href="/privacy"', `href="${BASE}privacy"`);
  parent.appendChild(element);
  return element;
}

/**
 * One FAQ entry — the recovered `Bh` (`nodes/3.da2ad8c8.js:7182-7250`): the
 * question toggles the answer, and the marker is a dash while collapsed and a
 * rotated plus while expanded.
 */
function faqItem(question: string, answer: string): HTMLDivElement {
  const item = el("div", "faq-qa");
  const header = el("div", "faq-q");
  header.appendChild(document.createTextNode(question));
  const expand = el("div", "faq-expand");
  const marker = el("span");
  marker.textContent = "-";
  expand.appendChild(marker);
  header.appendChild(expand);
  item.appendChild(header);

  let expanded = false;
  let body: HTMLDivElement | null = null;
  header.addEventListener("mousedown", () => {
    expanded = !expanded;
    marker.textContent = expanded ? "+" : "-";
    marker.style.transform = expanded ? "rotate(45deg)" : "";
    if (expanded) {
      body = el("div", "faq-a");
      body.innerHTML = answer;
      item.appendChild(body);
    } else {
      body?.remove();
      body = null;
    }
  });
  return item;
}

/**
 * The splash screen — the recovered `ef` (`nodes/3.da2ad8c8.js:7669-8193`).
 *
 * It is the first thing the page shows: the logo, the "begin" button, the
 * small print, the links and the scrolling "about" section with the FAQ,
 * over a blurred autumn photograph. The game is only created once the splash
 * has been dismissed, and the settings menu's HOME tab brings it back.
 *
 * The version number in the small print opens the changelog, and the "new
 * version" box lists the quick changes after an update. Both are gated on
 * `!ti` (`nodes/3.da2ad8c8.js:7796-7800`), where `ti` is the mobile
 * user-agent test, so they are there on a desktop and absent on a phone.
 */
export class SplashScreen {
  private readonly root: HTMLDivElement;

  constructor(parent: HTMLElement, options: SplashOptions) {
    const root = (this.root = el("div"));
    root.id = "splash";
    const fixed = el("div");
    fixed.id = options.dynamic ? "splash-dynamic" : "splash-fixed";
    root.appendChild(fixed);

    const main = el("div");
    main.id = "splash-main";
    fixed.appendChild(main);

    const title = el("div");
    title.id = "splash-title";
    main.appendChild(title);
    const logo = el("img", "splash-logo");
    logo.src = `${BASE}img/logo-stacked-white.svg`;
    logo.alt = "";
    title.appendChild(logo);
    const subtitle = el("div", "splash-subtitle");
    subtitle.textContent = "endless driving zen";
    title.appendChild(subtitle);
    const begin = el("div");
    begin.id = "splash-begin";
    begin.textContent = options.continued ? "continue" : "begin";
    begin.addEventListener("touchstart", options.onTouch, { passive: true });
    begin.addEventListener("click", options.onBegin);
    title.appendChild(begin);
    if (options.webglError) {
      const error = el("div");
      error.id = "splash-error";
      error.textContent = "Failed to initialise - please ensure your system supports WebGL2";
      title.appendChild(error);
    }

    const smallprint = el("div", "splash-smallprint splash-lr");
    main.appendChild(smallprint);
    const version = el("span", "splash-smallprint-link");
    version.textContent = SPLASH_VERSION;
    smallprint.appendChild(version);
    smallprint.appendChild(document.createElement("br"));
    smallprint.appendChild(document.createTextNode("\r\n                This work is licensed under a "));
    const license = el("a", "splash-smallprint-link");
    license.rel = "license noopener noreferrer";
    license.href = "http://creativecommons.org/licenses/by-nc-nd/4.0/";
    license.target = "_blank";
    license.textContent = "CC BY-NC-ND 4.0 International License";
    smallprint.appendChild(license);

    // `o` with `D`, `L` and `T` (`nodes/3.da2ad8c8.js:8138, 8175-8177`): the
    // version number and "See full details" toggle the changelog, and the
    // panel tells the splash when it has closed itself.
    let showChangelog = false;
    let changelog: ChangelogPanel | null = null;
    const toggleChangelog = (): void => {
      showChangelog = !showChangelog;
      changelog?.setShown(showChangelog);
    };
    if (!options.mobile) {
      // `Yh` (`nodes/3.da2ad8c8.js:7424-7505`): the box after an update.
      if (options.newVersion) {
        const box = el("div", "splash-new-version");
        box.appendChild(document.createTextNode("New version - "));
        box.appendChild(document.createTextNode(SPLASH_VERSION));
        box.appendChild(document.createElement("hr"));
        for (const change of options.quickChanges) {
          const row = el("div", "splash-version-change");
          row.textContent = change;
          box.appendChild(row);
        }
        box.appendChild(document.createElement("hr"));
        const seeMore = el("div", "splash-version-see-more");
        seeMore.textContent = "See full details";
        seeMore.addEventListener("click", toggleChangelog);
        box.appendChild(seeMore);
        main.appendChild(box);
      }
      version.addEventListener("click", toggleChangelog);
    }
    if (!options.dynamic && options.steamPromo) markup(main, "splash-steam-promo", SPLASH_STEAM_PROMO_HTML);
    if (!options.mobile) {
      changelog = new ChangelogPanel(main, null, {
        newVersion: options.newVersion,
        onClose: () => {
          showChangelog = false;
        },
      });
    }
    if (options.migratedFromV1) markup(main, "splash-old", SPLASH_OLD_VERSION_HTML);
    markup(main, "splash-smallprint splash-ll", SPLASH_SMALLPRINT_HTML);
    markup(main, "splash-main-buttons", SPLASH_MAIN_BUTTONS_HTML);

    const about = el("div");
    about.id = "about";
    fixed.appendChild(about);
    markup(about, "splash-body-section", SPLASH_ABOUT_HTML, "var(--sr-black)");
    markup(about, "splash-body-section splash-steam-bg", SPLASH_STEAM_HTML);
    markup(about, "splash-body-section", SPLASH_BACKGROUND_HTML, "none");
    markup(about, "splash-body-section", SPLASH_ROADMAP_HTML, "var(--sr-black)");
    const faqSection = el("div", "splash-body-section");
    faqSection.style.background = "none";
    about.appendChild(faqSection);
    const faq = el("div", "splash-body-wrapper");
    faqSection.appendChild(faq);
    const faqHeader = el("div", "splash-body-header");
    faqHeader.textContent = "FAQ";
    faq.appendChild(faqHeader);
    for (const entry of SPLASH_FAQ) faq.appendChild(faqItem(entry.q, entry.a));
    markup(about, "splash-body-section", SPLASH_CONTACT_HTML, "var(--sr-black)");
    markup(about, "splash-body-section", SPLASH_ATTRIBUTIONS_HTML, "none");
    markup(about, "splash-body-section", SPLASH_THANKS_HTML, "var(--sr-black)");

    // `it = !s[5] && ha(s)`: the photograph is only there until the scene is
    // ready; afterwards the splash sits over the live game.
    if (!options.continued) {
      const overlay = el("div");
      overlay.id = "splash-bg-overlay";
      if (options.steamPromo) overlay.classList.add("splash-bg-overlay-corner");
      const background = el("div");
      background.id = "splash-bg";
      const index = options.firstVisit ? 8 : Math.floor(Math.random() * BACKGROUNDS.length);
      background.style.backgroundImage = `url(${BACKGROUNDS[index] ?? BACKGROUNDS[0]})`;
      fixed.append(overlay, document.createTextNode(" "), background);
    }

    // The original renders the splash as a sibling in front of `#main`.
    parent.insertBefore(root, parent.firstChild);
  }

  destroy(): void {
    this.root.remove();
  }
}
