import "./settings.css";

import { audioSettings } from "../../config/AudioSettings";
import { gameplaySettings, mouseSettings } from "../../config/ControlSettings";
import { debugLog } from "../../config/DebugLog";
import { flagSettings } from "../../config/FlagSettings";
import { graphicsSettings } from "../../config/GraphicsSettings";
import { loadingFlag, promptFlags, settingsOpen, splashVisible, touchscreen } from "../../config/LiveState";
import { profileSettings } from "../../config/ProfileSettings";
import { AUDIO_META, GAMEPLAY_META, GRAPHICS_META } from "../../config/settingsMeta";
import { TOUCH_META, touchSettings } from "../../config/TouchSettings";
import type { InputManager } from "../../input/InputManager";
import type { VehicleInputManager } from "../../input/VehicleInputManager";
import { AudioControl } from "./AudioControl";
import { ControlsTab } from "./ControlsTab";
import { assetUrl, el, fade, text } from "./dom";
import type { Destroyable, Fade } from "./dom";
import { HwaPrompt } from "./HwaPrompt";
import { ProfileTab } from "./ProfileTab";
import { createSettingsList } from "./SettingsList";
import type { AnySettingsStore } from "./SettingsList";

/**
 * The settings menu — the recovered `zu` (`nodes/3.da2ad8c8.js:15633-15860`):
 * the shell with its six tabs (`lo`, 14644-14914) and the bar with the volume
 * control, the store links and the settings icon (`ro`, 15324-15419).
 *
 * The component is mounted for the whole session. The shell exists only while
 * the menu is open; the bar exists while the UI is shown and no world is
 * being built; the low-framerate prompt hangs off the bar. Opening the menu
 * marks `hasSeenSettings` and hides that prompt; the menu then opens on the
 * GRAPHICS tab if the prompt was showing, and on GAMEPLAY if the prompt
 * itself was clicked.
 *
 * In the original the DOM input managers are singletons that exist before the
 * game; here the game hands its own over once it is created, which is before
 * any part of the menu can be reached.
 */

export interface SettingsMenuOptions {
  /** `dt` (`nodes/3.da2ad8c8.js:20582`): the HOME tab shows the splash again. */
  onShowSplash: (event: MouseEvent) => void;
  /** `rt` → `Je.unlock()`: the hardware-acceleration prompt's Dismiss. */
  onDismissHwa: () => void;
  /** The vehicle's road node, for the profile tab's save. */
  vehicleIndex: () => number;
}

/** A node with Svelte's `fade` transition: it appears from opacity 0 and is removed after its outro. */
class Fading {
  private readonly transition: Fade;
  private leaving = false;
  private removed = false;

  constructor(
    readonly node: HTMLElement,
    duration: number,
    private readonly onRemoved: () => void,
  ) {
    this.transition = fade(node, duration);
    this.transition.intro();
  }

  /** The node is wanted again while its outro is still running. */
  keep(): void {
    if (!this.leaving) return;
    this.leaving = false;
    this.transition.intro();
  }

  /** The outro; `onRemoved` runs when it has finished. */
  leave(): void {
    if (this.leaving || this.removed) return;
    this.leaving = true;
    void this.transition.outro().then(() => {
      if (!this.leaving) return;
      this.removed = true;
      this.onRemoved();
    });
  }

  /** Remove at once, without the outro. */
  remove(): void {
    if (this.removed) return;
    this.removed = true;
    this.transition.stop();
    this.onRemoved();
  }
}

const TAB_LABELS = ["HOME", "GAMEPLAY", "GRAPHICS", "CONTROLS", "AUDIO", "PROFILE"] as const;

/** Recovered `lo`: the shell. */
class SettingsShell implements Destroyable {
  readonly root: HTMLDivElement;
  private readonly header: HTMLDivElement;
  private readonly body: HTMLDivElement;
  private readonly content: HTMLDivElement;
  private readonly footer: HTMLDivElement;
  private readonly headers: HTMLDivElement[] = [];
  private parts: Destroyable[] = [];
  private controls: ControlsTab | null = null;

  constructor(parent: HTMLElement, before: Node | null, private readonly menu: SettingsMenu) {
    this.root = el("div");
    this.root.id = "ui-settings";
    this.header = el("div");
    this.header.id = "ui-settings-header";
    TAB_LABELS.forEach((label, index) => {
      const button = el("div", "settings-header", label);
      if (index === 0) button.style.flexBasis = "20%";
      if (index === TAB_LABELS.length - 1) {
        button.style.flexBasis = "20%";
        button.style.textAlign = "right";
      }
      button.addEventListener("click", (event) => menu.onHeader(index, event));
      this.header.appendChild(button);
      this.headers.push(button);
    });

    this.body = el("div");
    this.body.id = "ui-settings-body";
    this.content = el("div");
    this.content.id = "ui-settings-body-content";
    this.body.appendChild(this.content);

    this.footer = el("div");
    this.footer.id = "ui-settings-footer";
    const copy = el("div", "ui-btn ui-btn-active", "COPY DEBUG LOG");
    copy.style.background = "none";
    copy.style.borderColor = "var(--sr-primary-50)";
    copy.style.color = "var(--sr-primary)";
    copy.style.lineHeight = "1rem";
    copy.style.fontSize = "0.8rem";
    copy.addEventListener("click", () => menu.copyDebugLog());
    const close = el("div", "ui-btn ui-btn-active", "CLOSE");
    close.style.lineHeight = "1rem";
    close.style.fontSize = "0.8rem";
    close.addEventListener("click", () => settingsOpen.set(false));
    this.footer.append(copy, close);

    this.root.append(this.header, this.body, this.footer);
    this.root.addEventListener("mouseenter", () => menu.onShellPointer(true));
    this.root.addEventListener("mouseleave", () => menu.onShellPointer(false));
    this.body.addEventListener("scrollend", () => menu.onBodyScroll(this.body.scrollTop));
    parent.insertBefore(this.root, before);
    // `M(K)`: the body is bound and its last scroll position restored.
    this.body.scrollTop = menu.scrollTop;
    this.setTab(menu.tab);
    this.setSplashVisible(splashVisible.value);
  }

  setTab(index: number): void {
    for (const part of this.parts) part.destroy();
    this.parts = [];
    this.controls = null;
    this.headers.forEach((header, position) => header.classList.toggle("settings-selected", position - 1 === index));
    const built = this.menu.buildTab(index, this.content);
    this.parts = built.parts;
    this.controls = built.controls;
  }

  setSubTab(index: number): void {
    this.controls?.setSubTab(index);
  }

  /** While the splash is up the three parts of the shell are hidden, not removed. */
  setSplashVisible(visible: boolean): void {
    this.header.classList.toggle("ui-settings-hidden", visible);
    this.body.classList.toggle("ui-settings-hidden", visible);
    this.footer.classList.toggle("ui-settings-hidden", visible);
  }

  destroy(): void {
    for (const part of this.parts) part.destroy();
    this.parts = [];
    this.root.remove();
  }
}

/** Recovered `no`: the itch.io link, shown to players who have used the Steam link. */
function createItchLink(menu: SettingsMenu): HTMLAnchorElement {
  const link = el("a");
  link.id = "ui-settings-steam";
  link.style.marginRight = "1rem";
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.href = "https://topographinteractive.itch.io/slow-roads";
  link.setAttribute("alt", "");
  if (!menu.itchSeen) link.appendChild(text("WEB EDITION"));
  const icon = el("img");
  icon.id = "ui-settings-steam-icon";
  icon.src = assetUrl("img/icon_itch_white.svg");
  icon.alt = "";
  link.appendChild(icon);
  link.addEventListener("mouseenter", () => menu.setItchSeen(false));
  link.addEventListener("mouseleave", () => menu.setItchSeen(flagSettings.get("hasSeenItch")));
  link.addEventListener("mouseup", () => flagSettings.set("hasSeenItch", true));
  return link;
}

/** Recovered `ro`: the bar and the prompt in front of it. */
class SettingsBar implements Destroyable {
  readonly root: HTMLDivElement;
  private readonly audio: AudioControl;
  private readonly icon: HTMLImageElement;
  private links: HTMLElement[] = [];
  private prompt: Fading | null = null;

  constructor(
    private readonly parent: HTMLElement,
    before: Node | null,
    private readonly menu: SettingsMenu,
    inputs: VehicleInputManager,
  ) {
    this.root = el("div");
    this.root.id = "ui-settings-bar";
    this.root.addEventListener("mouseenter", () => inputs.lockMouse());
    this.root.addEventListener("mouseleave", () => inputs.unlockMouse(false));
    this.audio = new AudioControl(this.root, inputs, (focused) => menu.setAudioFocus(focused));
    this.icon = el("img", "ui-settings-bar-icon");
    this.icon.src = assetUrl("img/ico_settings.svg");
    this.icon.addEventListener("click", () => menu.toggleSettings());
    this.root.appendChild(this.icon);
    parent.insertBefore(this.root, before);
    this.renderLinks();
    this.renderPrompt();
  }

  /** `oo`: the store links, hidden while the volume slider is open or on a touchscreen. */
  renderLinks(): void {
    for (const node of this.links) node.remove();
    this.links = [];
    if (this.menu.audioFocus || touchscreen.value) return;
    const nodes: HTMLElement[] = [];
    if (this.menu.frequent && this.menu.steamSeen) nodes.push(createItchLink(this.menu));
    const steam = el("a");
    steam.id = "ui-settings-steam";
    steam.target = "_blank";
    steam.rel = "noopener noreferrer";
    steam.href = "https://store.steampowered.com/app/3431300/Slow_Roads/";
    steam.setAttribute("alt", "");
    if (!this.menu.steamSeen) steam.appendChild(text("STEAM VERSION"));
    const icon = el("img");
    icon.id = "ui-settings-steam-icon";
    icon.src = assetUrl("img/icon_steam_white.svg");
    icon.alt = "";
    steam.appendChild(icon);
    steam.addEventListener("mouseup", () => flagSettings.set("hasSeenSteam2", true));
    nodes.push(steam);
    for (const node of nodes) this.root.insertBefore(node, this.audio.root);
    this.links = nodes;
  }

  /** `ao`: the "Low framerate?" note, a sibling in front of the bar. */
  renderPrompt(): void {
    const show = this.menu.showPrompt;
    this.icon.classList.toggle("ui-settings-bar-icon-prompt", show);
    if (show && !this.prompt) {
      const node = el("div", "ui-settings-bar-prompt");
      // The original's fixed markup; it contains no user input.
      node.innerHTML =
        '<span style="font-weight: 600">Low framerate?</span> <br/> <span style="font-size: 0.9rem">Adjust graphics settings here</span>';
      node.addEventListener("click", () => this.menu.dismissPrompt());
      this.parent.insertBefore(node, this.root);
      this.prompt = new Fading(node, 500, () => {
        this.prompt = null;
        node.remove();
      });
    } else if (!show && this.prompt) {
      const prompt = this.prompt;
      this.prompt = null;
      prompt.leave();
    }
  }

  destroy(): void {
    this.prompt?.remove();
    this.prompt = null;
    this.audio.destroy();
    this.root.remove();
  }
}

export class SettingsMenu implements Destroyable {
  private input: InputManager | null = null;
  private inputs: VehicleInputManager | null = null;
  private shell: { view: SettingsShell; fading: Fading } | null = null;
  private bar: { view: SettingsBar; fading: Fading } | null = null;
  private hwa: HwaPrompt | null = null;
  /** The node the bar and the shell are inserted in front of (the HUD). */
  private before: (() => Node | null) | null = null;

  /** `o`: the low-framerate prompt is showing. */
  showPrompt: boolean;
  /** `D`: the volume slider is open. */
  audioFocus = false;
  /** `A`, `E`. */
  itchSeen = false;
  steamSeen = false;
  /** `p`: the shell body's last scroll position. */
  scrollTop = 0;
  /** `w`: the open tab. */
  tab = 0;
  /** `y`: the CONTROLS sub-tab. */
  private subTab: number;
  /** `T`: a returning player; evaluated once, when the menu is created. */
  readonly frequent: boolean;

  constructor(
    private readonly parent: HTMLElement,
    private readonly options: SettingsMenuOptions,
  ) {
    // `pe.hasGamepadInput` is false before the game has run.
    this.subTab = mouseSettings.get("useMouse") ? 1 : 0;
    this.showPrompt = promptFlags.get("fps");
    this.frequent = profileSettings.get("totalVisits") > 10;

    settingsOpen.addListener(this.onOpen);
    splashVisible.addListener(this.onSplash);
    touchscreen.addListener(this.onTouchscreen);
    loadingFlag.addListener(this.sync);
    gameplaySettings.addListener("hideUI", this.sync);
    flagSettings.addListener("any", this.onFlags);
    if (!flagSettings.get("hasSeenSettings")) promptFlags.addListener("fps", this.onFpsPrompt);
    promptFlags.addListener("hwa", this.onHwaPrompt);
    this.sync();
  }

  /** The node the bar and the shell are inserted in front of: the game's HUD. */
  setBefore(before: () => Node | null): void {
    this.before = before;
  }

  /** The game's input managers; the menu's parts use them once the game exists. */
  bindInput(input: InputManager, inputs: VehicleInputManager): void {
    this.input = input;
    this.inputs = inputs;
    this.sync();
  }

  /** `Q()`: the settings icon. */
  toggleSettings(): void {
    settingsOpen.set(!settingsOpen.value);
  }

  /** `se()`: the low-framerate prompt is dismissed, and the menu will open on GAMEPLAY. */
  dismissPrompt(): void {
    this.showPrompt = false;
    this.tab = 0;
    this.sync();
  }

  setAudioFocus(focused: boolean): void {
    this.audioFocus = focused;
    this.bar?.view.renderLinks();
  }

  setItchSeen(seen: boolean): void {
    if (seen === this.itchSeen) return;
    this.itchSeen = seen;
    this.bar?.view.renderLinks();
  }

  /** `W(K)`: HOME shows the splash; the others select their tab. */
  onHeader(index: number, event: MouseEvent): void {
    if (index === 0) this.options.onShowSplash(event);
    else this.setTab(index - 1);
  }

  onShellPointer(inside: boolean): void {
    if (inside) {
      this.inputs?.lockMouse();
      this.input?.lockScroll("settings");
    } else {
      this.inputs?.unlockMouse(false);
      this.input?.unlockScroll("settings");
    }
  }

  onBodyScroll(top: number): void {
    this.scrollTop = top;
  }

  /** `L`: the debug log is copied as a markdown code block. */
  copyDebugLog(): void {
    void navigator.clipboard.writeText("```\n" + debugLog.get() + "\n```");
    console.log("Copied log to clipboard - paste & send in discord!");
  }

  /** The tab's content: `Tu`, `Au`, `Eu`, `Mu`, `Iu` (`nodes/3.da2ad8c8.js:14915-15301`). */
  buildTab(index: number, content: HTMLElement): { parts: Destroyable[]; controls: ControlsTab | null } {
    if (index === 0) {
      return { parts: [createSettingsList(content, gameplaySettings as unknown as AnySettingsStore, GAMEPLAY_META)], controls: null };
    }
    if (index === 1) {
      // The blurb is part of this tab: it goes when the tab does.
      const blurb = el("div", "settings-blurb", "For good performance, ensure that your browser has hardware acceleration enabled");
      content.appendChild(blurb);
      return {
        parts: [
          { destroy: () => blurb.remove() },
          createSettingsList(content, graphicsSettings as unknown as AnySettingsStore, GRAPHICS_META),
        ],
        controls: null,
      };
    }
    if (index === 2) {
      if (touchscreen.value) {
        return { parts: [createSettingsList(content, touchSettings as unknown as AnySettingsStore, TOUCH_META)], controls: null };
      }
      const input = this.input;
      const inputs = this.inputs;
      if (!input || !inputs) return { parts: [], controls: null };
      const controls = new ControlsTab(content, input, inputs, this.subTab, (next) => {
        this.subTab = next;
        this.shell?.view.setSubTab(next);
      });
      return { parts: [controls], controls };
    }
    if (index === 3) {
      return { parts: [createSettingsList(content, audioSettings as unknown as AnySettingsStore, AUDIO_META)], controls: null };
    }
    const input = this.input;
    if (!input) return { parts: [], controls: null };
    return { parts: [new ProfileTab(content, input, this.options.vehicleIndex)], controls: null };
  }

  private setTab(index: number): void {
    this.tab = index;
    this.shell?.view.setTab(index);
  }

  /**
   * The shell and the bar are created and removed to follow the stores. Both
   * fade over 100 ms; the shell always sits in front of the bar.
   */
  private readonly sync = (): void => {
    const barWanted = !gameplaySettings.get("hideUI") && !loadingFlag.value;
    if (barWanted && !this.bar && this.inputs) {
      const view = new SettingsBar(this.parent, this.before?.() ?? null, this, this.inputs);
      const fading = new Fading(view.root, 100, () => view.destroy());
      this.bar = { view, fading };
    } else if (!barWanted && this.bar) {
      const { view, fading } = this.bar;
      this.bar = null;
      fading.leave();
      view.renderPrompt();
    } else if (this.bar) {
      this.bar.fading.keep();
    }

    if (settingsOpen.value && !this.shell) {
      const view = new SettingsShell(this.parent, this.bar?.view.root ?? this.before?.() ?? null, this);
      const fading = new Fading(view.root, 100, () => view.destroy());
      this.shell = { view, fading };
    } else if (!settingsOpen.value && this.shell) {
      const { view, fading } = this.shell;
      this.shell = null;
      fading.leave();
    } else if (this.shell) {
      this.shell.fading.keep();
    }

    this.bar?.view.renderPrompt();
  };

  /** Opening the menu marks the settings as seen and drops the prompt (`nodes/3.da2ad8c8.js:20617-20619`). */
  private readonly onOpen = (open: boolean): void => {
    if (open) {
      flagSettings.set("hasSeenSettings", true);
      this.showPrompt = false;
    }
    this.sync();
  };

  private readonly onSplash = (visible: boolean): void => {
    this.shell?.view.setSplashVisible(visible);
  };

  private readonly onTouchscreen = (): void => {
    this.bar?.view.renderLinks();
    // `Eu` is the Touch list or the input sub-tabs, whichever the mode asks for.
    if (this.shell && this.tab === 2) this.shell.view.setTab(2);
  };

  /** `x()`: `A` and `E` follow the Flags group. */
  private readonly onFlags = (): void => {
    this.itchSeen = flagSettings.get("hasSeenItch");
    this.steamSeen = !!flagSettings.get("hasSeenSteam2");
    this.bar?.view.renderLinks();
  };

  /** The game's 10 s check: the menu will open on GRAPHICS. */
  private readonly onFpsPrompt = (value: boolean): void => {
    if (!value || flagSettings.get("hasSeenSettings")) return;
    this.showPrompt = true;
    this.tab = 1;
    this.sync();
  };

  private readonly onHwaPrompt = (value: boolean): void => {
    if (!value || this.hwa) return;
    this.hwa = new HwaPrompt(document.body, () => this.dismissHwa());
  };

  /** `rt()`: Dismiss hides the prompt and unlocks the ticker. */
  private dismissHwa(): void {
    this.hwa?.destroy();
    this.hwa = null;
    this.options.onDismissHwa();
  }

  destroy(): void {
    settingsOpen.removeListener(this.onOpen);
    splashVisible.removeListener(this.onSplash);
    touchscreen.removeListener(this.onTouchscreen);
    loadingFlag.removeListener(this.sync);
    gameplaySettings.removeListener("hideUI", this.sync);
    flagSettings.removeListener("any", this.onFlags);
    promptFlags.removeListener("fps", this.onFpsPrompt);
    promptFlags.removeListener("hwa", this.onHwaPrompt);
    this.shell?.fading.remove();
    this.bar?.fading.remove();
    this.hwa?.destroy();
    this.shell = null;
    this.bar = null;
    this.hwa = null;
  }
}
