import { ConfigType } from "../config/ConfigMeta";
import { gameplaySettings } from "../config/ControlSettings";
import { flagSettings } from "../config/FlagSettings";
import { SettingsStore } from "../config/SettingsStore";
import { VEHICLE_CONFIG_META, vehicleSettings } from "../config/VehicleSettings";
import type { VehicleSettings } from "../config/VehicleSettings";
import {
  ROAD_STYLE_LABELS,
  SCENE_LABELS,
  driftmasSettings,
  isDriftmasUnlocked,
  isValidWorldCode,
  parseWorldHash,
  randomSeed,
  worldCode,
  worldHistoryStartNode,
  worldSettings,
} from "../config/WorldSettings";
import { getLiveStyleValue, liveStyle, onLiveStyleKey, setStyleValue } from "../environment/StyleSettings";
import type { StyleKey } from "../environment/StyleSettings";
import "./configPanel.css";

/**
 * The game side of the config panel: what the panel needs from the running
 * game. The original's component reaches for module-level singletons
 * (`Ee.vehicleIndex`, `fi`, `Ks`, `Le.lockKeys`, `pe.lockMouse`); this
 * interface names the same things.
 */
export interface ConfigPanelHost {
  /** `Ee.vehicleIndex`: where the vehicle is on the road. */
  vehicleIndex(): number;
  /** `fi.value < 1`: a world is still being built. */
  isLoading(): boolean;
  /** `Ks.value`: the device has a touch screen. */
  isTouchCapable(): boolean;
  /** `Le.lockKeys("config")` / `Le.unlockKeys("config")`: a text field has focus. */
  lockKeys(): void;
  unlockKeys(): void;
  /** `pe.lockMouse()` / `pe.unlockMouse(reset)`: the pointer is over the panel. */
  lockMouse(): void;
  unlockMouse(reset: boolean): void;
  /**
   * The GENERATE handler's game half: remember where the vehicle is in the
   * world being left (`Ad()`), write the World store (`Ve.setMany`) and free
   * the mouse (`pe.unlockMouse(true)`).
   */
  generate(next: { scene: number; seed: string; startNode: number; roadStyle: number }): void;
  /**
   * `s[9]` (`O`): the panel was opened (`Dt`) or closed (`vt` / `Lt`). The
   * touch controls stay up but stop taking input while the panel is open
   * (`enabled: !s[9] && !s[1]`, nodes/3.da2ad8c8.js:19432).
   */
  onOpenChange(open: boolean): void;
}

const BASE = import.meta.env.BASE_URL;

/** `Pf`: the three tab headers. */
const TAB_LABELS = [" WORLD ", " STYLE ", " VEHICLE "] as const;
/** `Oo`: the panel fades in and out with the in-game UI. */
const FADE_MS = 100;
/** The intro hint gives up after ten seconds (`setTimeout(…, 1e4)`). */
const HINT_MS = 10000;

function div(className: string): HTMLDivElement {
  const element = document.createElement("div");
  element.className = className;
  return element;
}

function text(value: string): Text {
  return document.createTextNode(value);
}

/** The icons are site-root paths in the original's metadata. */
function assetUrl(path: string): string {
  return `${BASE}${path.replace(/^\//, "")}`;
}

function arrow(alignment: "left" | "right", glyph: string): HTMLDivElement {
  const element = div("wld-option-arrow");
  element.style.textAlign = alignment;
  element.textContent = glyph;
  return element;
}

interface TabHeader {
  root: HTMLDivElement;
  label: HTMLDivElement;
  dashes: [HTMLSpanElement, HTMLSpanElement];
  pip: HTMLDivElement;
}

interface StyleOptionView {
  key: string;
  tile: HTMLDivElement;
  icon: HTMLImageElement;
}

interface StyleGroupView {
  key: StyleKey;
  options: StyleOptionView[];
}

interface EnumOptionView {
  index: number;
  tile: HTMLDivElement;
  icon: HTMLImageElement | null;
}

interface VehicleGroupView {
  key: keyof VehicleSettings;
  disabledForBike: boolean;
  group: HTMLDivElement;
  options: EnumOptionView[];
}

/**
 * The config panel: the WORLD, STYLE and VEHICLE tabs along the bottom of the
 * screen.
 *
 * Evidence (`nodes/3.da2ad8c8.js`):
 * - `Nf` (10611-10863): the state, the draft world and its handlers;
 * - `Pf` (10331-10610): the tab row and the body;
 * - `Tf` / `Da` / `La` / `Ca` (9888-10331): the WORLD tab;
 * - `mf` / `df` / `nf` / `pa` (8847-9197): the STYLE tab;
 * - `Mf` / `bf` / `_f` / `ya` / `Cf` / `wf` (9197-9834): the VEHICLE tab;
 * - `Sv` / `Oo` / `Vo` (19297-19399) and `wv` (19093-19238): the panel only
 *   exists while the in-game UI does, fades over 100 ms, and is accompanied
 *   by a full-screen `#config-close` layer while it is open.
 *
 * Styles: `assets/3.988f5726.css:947-1375` (`configPanel.css`).
 */
export class ConfigPanel {
  /** `g`: the panel is open. */
  private open = false;
  /** `w`: the labels stay visible until the panel has been opened once. */
  private hint = true;
  /** `y`: the pointer is over the panel or its hover strip. */
  private hovered = false;
  /** `D` (`Ks.value`). */
  private touchCapable!: boolean;
  /** `L`: the open tab. */
  private tab = 0;
  /** `T`, `E`, `W`, `Z`: the world GENERATE would build. */
  private scene!: number;
  private roadStyle!: number;
  private seed!: string;
  private startNode!: number;
  /** `X`: the last seed that passed validation. */
  private lastValidSeed!: string;
  /** `U`: the seed field holds something the World store rejects. */
  private seedInvalid = false;
  /** `O`: the start node the code box shows; -1 for none. */
  private shownStartNode!: number;
  /** `G`: the code in the CODE box. */
  private code!: string;
  /** `se`, `oe`, `re`: the typed code, whether it is malformed, and whether it differs from `G`. */
  private typedCode = "";
  private typedInvalid = false;
  private typedChanged = false;
  /** `be`: recompute `G` from the vehicle's position the next time the panel opens. */
  private refreshCodeOnOpen = false;
  /** `we`: the code was copied. */
  private copied = false;
  /** `u` (`si`): the Gameplay `touchscreen` setting. */
  private touchscreen!: boolean;

  private wrapper: HTMLDivElement | null = null;
  private closeLayer: HTMLDivElement | null = null;
  private mounted = false;
  private hintTimer: number | null = null;
  private main!: HTMLDivElement;
  private mouseover: HTMLDivElement | null = null;
  private header!: HTMLDivElement;
  private body!: HTMLDivElement;
  private tabs: TabHeader[] = [];
  private worldTab!: HTMLDivElement;
  private styleTab!: HTMLDivElement;
  private vehicleTab!: HTMLDivElement;
  private locationTile!: HTMLDivElement;
  private locationText!: Text;
  private styleTile!: HTMLDivElement;
  private styleText!: Text;
  private seedOption!: HTMLDivElement;
  private seedInput!: HTMLInputElement;
  private seedWarnText!: Text;
  private hashBox!: HTMLDivElement;
  private hashContent: Node[] = [];
  /** The CODE box's nodes are in the document (they are left out on touch devices). */
  private hashVisible = false;
  private hashInput: HTMLInputElement | null = null;
  private renderedCode: string | null = null;
  private copiedLabel: HTMLDivElement | null = null;
  private generateButton!: HTMLDivElement;
  private styleGroups: StyleGroupView[] = [];
  private vehicleGroups: VehicleGroupView[] = [];
  private readonly unbind: (() => void)[] = [];

  constructor(
    private readonly parent: HTMLElement,
    private readonly host: ConfigPanelHost,
    /**
     * The node the panel is inserted before: the original mounts `Sv` before
     * the touch controls and the HUD (`wv`, nodes/3.da2ad8c8.js:19109-19116),
     * and same z-index elements later in the document win the pointer.
     */
    private readonly before?: () => Node | null,
  ) {
    this.resetState();
  }

  /**
   * The component's initial state (`Nf`): `w`, `L`, `T`, `E`, `W`, `X`, `Z`,
   * `O` and `G` all start from the live world and the vehicle's position. The
   * original's component is created afresh with the in-game UI, so a draft, a
   * typed code or a "copied" label never survive a pause.
   */
  private resetState(): void {
    this.open = false;
    this.hint = true;
    this.hovered = false;
    this.touchCapable = this.host.isTouchCapable();
    this.touchscreen = gameplaySettings.get("touchscreen");
    this.tab = 0;
    this.scene = worldSettings.get("scene");
    this.roadStyle = worldSettings.get("roadStyle");
    this.seed = worldSettings.get("seed");
    this.lastValidSeed = this.seed;
    this.seedInvalid = false;
    this.startNode = worldSettings.get("startNode");
    this.shownStartNode = this.startNode === 0 ? -1 : this.startNode;
    this.code = worldCode(this.scene, this.roadStyle, this.seed, this.host.vehicleIndex());
    this.typedCode = "";
    this.typedInvalid = false;
    this.typedChanged = false;
    this.refreshCodeOnOpen = false;
    this.copied = false;
  }

  get isOpen(): boolean {
    return this.open;
  }

  /**
   * The page mounts the panel with the in-game UI (`G >= 1`, the UI shown,
   * the game running, the settings closed) and unmounts it with the load
   * queue's reset, which loses the draft exactly like the original's
   * component does.
   */
  setMounted(mounted: boolean): void {
    if (mounted === this.mounted) return;
    this.mounted = mounted;
    if (mounted) {
      const wrapper = div("conf-fade config-panel");
      wrapper.style.opacity = "0";
      this.wrapper = wrapper;
      this.build(wrapper);
      const before = this.before?.() ?? null;
      if (before && before.parentNode === this.parent) this.parent.insertBefore(wrapper, before);
      else this.parent.appendChild(wrapper);
      this.update();
      requestAnimationFrame(() => {
        wrapper.style.opacity = "1";
      });
      return;
    }
    const wrapper = this.wrapper;
    this.wrapper = null;
    this.teardown();
    if (wrapper) {
      wrapper.style.opacity = "0";
      window.setTimeout(() => wrapper.remove(), FADE_MS);
    }
  }

  /** Close the panel (`vt` / `Lt`, and GENERATE's `v()`). */
  close(): void {
    if (!this.open) return;
    this.setOpen(false);
    this.update();
  }

  /** `t(9, O)`: the open state changed; the game hears about it. */
  private setOpen(open: boolean): void {
    if (this.open === open) return;
    this.open = open;
    this.host.onOpenChange(open);
  }

  // ---------------------------------------------------------------- build

  private build(wrapper: HTMLDivElement): void {
    this.resetState();
    this.main = div("conf-main");
    this.header = div("conf-header");
    this.body = div("conf-body");
    this.buildTabs();
    this.buildWorldTab();
    this.buildStyleTab();
    this.buildVehicleTab();
    this.main.append(this.header, this.body);
    this.main.addEventListener("mouseenter", this.onPointerEnter);
    this.main.addEventListener("mouseleave", this.onPointerLeave);
    wrapper.appendChild(this.main);
    this.showTab();

    // `ot(() => …)`: the listeners the component adds for its lifetime.
    this.listen(worldSettings, "any", this.onWorldChanged);
    this.listen(gameplaySettings, "touchscreen", this.onTouchscreenChanged);
    for (const meta of liveStyle.meta) {
      this.unbind.push(onLiveStyleKey(meta.key, () => this.renderStyle()));
    }
    for (const key of Object.keys(VEHICLE_CONFIG_META) as (keyof VehicleSettings)[]) {
      this.listen(vehicleSettings, key, () => this.renderVehicle());
    }
    // `Bi.push(…)` on the unlock (13881-13885): the TYPE row gains the drift
    // tile, so the tab is rebuilt with the extended option list.
    this.listen(driftmasSettings, "unlocked", () => this.rebuildVehicleTab());
    this.hintTimer = window.setTimeout(() => {
      this.hintTimer = null;
      if (flagSettings.get("hasSeenConfig")) {
        this.hint = false;
        this.render();
      }
    }, HINT_MS);
  }

  private teardown(): void {
    if (this.hintTimer !== null) window.clearTimeout(this.hintTimer);
    this.hintTimer = null;
    for (const remove of this.unbind.splice(0)) remove();
    this.closeLayer?.remove();
    this.closeLayer = null;
    this.mouseover = null;
    this.hashInput = null;
    this.hashContent = [];
    this.hashVisible = false;
    this.renderedCode = null;
    this.copiedLabel = null;
    this.tabs = [];
    this.styleGroups = [];
    this.vehicleGroups = [];
    this.setOpen(false);
    this.hovered = false;
  }

  /**
   * `store.addListener(key, listener)`: called at once, as the original's
   * stores do by default, and forgotten when the panel unmounts.
   */
  private listen<T extends object>(store: SettingsStore<T>, key: keyof T | "any", listener: (value: never) => void): void {
    const add = store.addListener as (key: keyof T | "any", listener: (value: never) => void) => void;
    const remove = store.removeListener as (key: keyof T | "any", listener: (value: never) => void) => void;
    add.call(store, key, listener);
    this.unbind.push(() => remove.call(store, key, listener));
  }

  private buildTabs(): void {
    this.tabs = TAB_LABELS.map((label, index) => {
      const root = div("conf-tab-header");
      const labelElement = div("conf-tab-header-label");
      const left = document.createElement("span");
      left.textContent = "-";
      const right = document.createElement("span");
      right.textContent = "-";
      labelElement.append(left, text(label), right);
      const pip = div("conf-tab-pip");
      root.append(labelElement, pip);
      root.addEventListener("mousedown", () => this.selectTab(index));
      this.header.appendChild(root);
      return { root, label: labelElement, dashes: [left, right] as [HTMLSpanElement, HTMLSpanElement], pip };
    });
  }

  private buildWorldTab(): void {
    const root = div("wld-main");
    const options = div("wld-options");

    // LOCATION
    const location = div("wld-option");
    const locationLabel = div("wld-option-label");
    locationLabel.textContent = "LOCATION";
    this.locationTile = div("wld-option-tile");
    const locationArrows = div("wld-option-arrows");
    const locationPrev = arrow("left", "◂");
    const locationNext = arrow("right", "▸");
    locationPrev.addEventListener("click", () => this.stepScene(-1));
    locationNext.addEventListener("click", () => this.stepScene(1));
    locationArrows.append(locationPrev, locationNext);
    this.locationText = text("");
    this.locationTile.append(locationArrows, this.locationText);
    location.append(locationLabel, this.locationTile);

    // ROAD STYLE
    const style = div("wld-option");
    const styleLabel = div("wld-option-label");
    styleLabel.textContent = "ROAD STYLE";
    this.styleTile = div("wld-option-tile");
    const styleArrows = div("wld-option-arrows");
    const stylePrev = arrow("left", "◂");
    const styleNext = arrow("right", "▸");
    stylePrev.addEventListener("click", () => this.stepRoadStyle(-1));
    styleNext.addEventListener("click", () => this.stepRoadStyle(1));
    styleArrows.append(stylePrev, styleNext);
    this.styleText = text("");
    this.styleTile.append(styleArrows, this.styleText);
    style.append(styleLabel, this.styleTile);

    // SEED (`Da`, only without touch input)
    this.seedOption = div("wld-option");
    const seedLabel = div("wld-option-label");
    const randomise = document.createElement("span");
    randomise.className = "wld-option-label-btn";
    randomise.textContent = "randomise";
    randomise.addEventListener("click", () => this.randomise());
    seedLabel.append(text("SEED"), randomise);
    this.seedInput = document.createElement("input");
    this.seedInput.type = "text";
    this.seedInput.maxLength = 16;
    // The original's `onkeydown="return /[a-z]|[0-9]/i.test(event.key)"`: a
    // key that is neither a letter nor a digit is refused. A listener does
    // what that inline handler does, and a strict Content-Security-Policy
    // allows it.
    this.seedInput.addEventListener("keydown", (event) => {
      if (!/[a-z]|[0-9]/i.test(event.key)) event.preventDefault();
    });
    this.seedInput.className = "wld-option-tile wld-option-seed";
    this.seedInput.addEventListener("input", () => this.setSeed(this.seedInput.value));
    this.seedInput.addEventListener("focus", () => this.host.lockKeys());
    this.seedInput.addEventListener("blur", () => this.host.unlockKeys());
    const seedWarn = div("seed-warn");
    this.seedWarnText = text("");
    seedWarn.appendChild(this.seedWarnText);
    this.seedOption.append(seedLabel, this.seedInput, seedWarn);

    options.append(location, style, this.seedOption);

    // CODE and GENERATE
    const generate = div("wld-generate");
    this.hashBox = div("wld-hash-box");
    const codeLabel = text("CODE:\r\n                       ");
    const hashInput = document.createElement("input");
    hashInput.type = "text";
    hashInput.maxLength = 26;
    hashInput.className = "wld-hash";
    hashInput.addEventListener("keydown", (event) => {
      if (event.code === "Enter" || event.code === "NumpadEnter") this.generate();
    });
    hashInput.addEventListener("input", () => this.onCodeInput(hashInput.value));
    hashInput.addEventListener("focus", () => this.host.lockKeys());
    hashInput.addEventListener("blur", () => this.host.unlockKeys());
    const copy = div("wld-hash-copy");
    copy.textContent = "COPY";
    copy.addEventListener("click", () => this.copy());
    this.hashInput = hashInput;
    this.hashContent = [codeLabel, hashInput, text(""), copy, text("")];
    this.generateButton = div("ui-btn");
    this.generateButton.textContent = "GENERATE";
    this.generateButton.addEventListener("click", () => this.generate());
    generate.append(this.hashBox, this.generateButton);

    root.append(options, generate);
    this.worldTab = root;
  }

  private buildStyleTab(): void {
    const root = div("style-main");
    // `zs.addListener("metaConfig", …)`: the rows of the running scene.
    this.styleGroups = liveStyle.meta.map((meta) => {
      const group = div("style-group");
      const subtitle = div("style-subtitle");
      subtitle.textContent = meta.readable;
      // `pa` / `hf` (`nodes/3.da2ad8c8.js:8968-8994, 9025-9106`): only a
      // Selection row has a control; any other type is named in plain text.
      if (meta.type !== ConfigType.Selection) {
        const unknown = document.createElement("div");
        unknown.textContent = "Unrecognised type " + meta.type;
        group.append(subtitle, unknown);
        root.appendChild(group);
        return { key: meta.key, options: [] as StyleOptionView[] };
      }
      const selection = div("style-selection");
      const options = meta.options.map((option): StyleOptionView => {
        const tile = div("style-selection-option");
        const icon = document.createElement("img");
        icon.className = "option-icon";
        icon.src = assetUrl(option.icon);
        icon.alt = "";
        tile.append(icon, text(" "));
        tile.addEventListener("mousedown", () => setStyleValue(meta.key, option.key));
        selection.appendChild(tile);
        return { key: option.key, tile, icon };
      });
      group.append(subtitle, selection);
      root.appendChild(group);
      return { key: meta.key, options };
    });
    this.styleTab = root;
  }

  private buildVehicleTab(): void {
    const root = div("config-main");
    this.vehicleGroups = Object.entries(VEHICLE_CONFIG_META).map(([name, meta]) => {
      // `et[s[3]]` / `Ye.set(key, index)`: every row is a Vehicle store key.
      const key = name as keyof VehicleSettings;
      const group = div("config-group");
      const title = div("config-group-title");
      title.textContent = meta.label ?? meta.readable;
      group.appendChild(title);
      const options: EnumOptionView[] = [];
      if (meta.type === ConfigType.Enum && meta.options) {
        const container = div("enum-container");
        meta.options.forEach((option, index) => {
          const tile = div("enum-option");
          let icon: HTMLImageElement | null = null;
          if (option.icon) {
            icon = document.createElement("img");
            icon.className = "enum-option-icon";
            icon.src = assetUrl(option.icon);
            icon.alt = "";
            tile.appendChild(icon);
          } else {
            tile.appendChild(text(option.label ?? option.readable ?? ""));
          }
          tile.appendChild(text(" "));
          tile.addEventListener("click", () => vehicleSettings.set(key, index as never));
          container.appendChild(tile);
          options.push({ index, tile, icon });
        });
        group.appendChild(container);
      }
      root.appendChild(group);
      return { key, disabledForBike: !!meta.disabledForBike, group, options };
    });
    this.vehicleTab = root;
  }

  /** The TYPE row's option list grew (the drift unlock): rebuild the tab in place. */
  private rebuildVehicleTab(): void {
    this.vehicleTab.remove();
    this.buildVehicleTab();
    if (this.tab === 2 && this.open) this.showTab();
  }

  private showTab(): void {
    const content = this.tab === 0 ? this.worldTab : this.tab === 1 ? this.styleTab : this.vehicleTab;
    this.body.replaceChildren(content);
    this.renderStyle();
    this.renderVehicle();
  }

  // -------------------------------------------------------------- state

  /** `s.$$.update`: the state the panel derives from `g`. */
  private update(): void {
    if (!this.open) {
      // `g || K()` and the drafts falling back to the live world.
      this.host.unlockKeys();
      this.seed = worldSettings.get("seed");
      this.scene = worldSettings.get("scene");
      this.roadStyle = worldSettings.get("roadStyle");
      this.seedInvalid = false;
      this.refreshCodeOnOpen = true;
    } else if (this.refreshCodeOnOpen) {
      this.code = worldCode(this.scene, this.roadStyle, this.seed, this.host.vehicleIndex());
      this.typedInvalid = false;
      this.typedChanged = false;
      this.refreshCodeOnOpen = false;
    }
    this.syncCloseLayer();
    this.render();
  }

  /** `$(ye)`: a tab header was pressed. */
  private selectTab(index: number): void {
    flagSettings.set("hasSeenConfig", true);
    if (index === this.tab && this.open) {
      this.close();
      return;
    }
    this.hint = false;
    this.setOpen(true);
    this.tab = index;
    this.showTab();
    this.update();
  }

  /** `z()`: the start node the history remembers, and the code that goes with it. */
  private resolveDraft(): void {
    const remembered = worldHistoryStartNode(this.scene, this.roadStyle, this.seed);
    if (remembered !== undefined) {
      this.startNode = remembered;
      this.shownStartNode = remembered;
    } else {
      this.startNode = 0;
      this.shownStartNode = -1;
    }
    this.code = worldCode(this.scene, this.roadStyle, this.seed, this.shownStartNode);
    this.typedInvalid = false;
    this.typedChanged = false;
    this.copied = false;
    this.render();
  }

  /** `A(ye)`: HILLS and OFF-WORLD unless Driftmas has been unlocked. */
  private stepScene(step: number): void {
    if (!isDriftmasUnlocked()) {
      if (this.scene + step > 1) this.scene = -1;
      else if (this.scene + step < 0) this.scene = 2;
    }
    this.scene = worldSettings.sanitise("scene", this.scene + step);
    this.resolveDraft();
  }

  /** `x(ye)`. */
  private stepRoadStyle(step: number): void {
    this.roadStyle = worldSettings.sanitise("roadStyle", this.roadStyle + step);
    this.resolveDraft();
  }

  /** `V()`. */
  private randomise(): void {
    this.seed = randomSeed();
    this.lastValidSeed = this.seed;
    this.seedInvalid = false;
    this.resolveDraft();
  }

  /** `N(ye)`: the seed field changed. */
  private setSeed(value: string): void {
    const seed = worldSettings.sanitise("seed", value);
    if (!isDriftmasUnlocked() && seed.toLowerCase() === "unlockdriftmas") {
      driftmasSettings.set("unlocked", true);
      console.log("Enabling driftmas scene and vehicle");
      return;
    }
    if (!worldSettings.validate("seed", seed)) {
      this.seedInvalid = true;
      this.seed = this.lastValidSeed;
      this.resolveDraft();
      return;
    }
    this.seedInvalid = false;
    this.seed = seed;
    this.lastValidSeed = seed;
    this.resolveDraft();
  }

  /** `he(text)`: a typed code replaces the draft. */
  private applyCode(value: string): void {
    const parsed = parseWorldHash(value);
    if (!parsed) {
      this.typedInvalid = true;
      return;
    }
    this.scene = parsed.scene;
    this.roadStyle = parsed.roadStyle;
    this.seed = parsed.seed;
    this.startNode = parsed.startNode;
  }

  /** `Q(ye)`: the CODE box changed. */
  private onCodeInput(value: string): void {
    this.typedInvalid = !isValidWorldCode(value);
    if (!this.typedInvalid) {
      this.applyCode(value);
      this.typedCode = value;
      this.typedChanged = this.typedCode !== this.code;
    }
    this.render();
  }

  /** `le()`. */
  private copy(): void {
    if (!this.code) return;
    void navigator.clipboard?.writeText(this.code).catch(() => undefined);
    this.copied = true;
    this.render();
  }

  /** `ce()`. */
  private generate(): void {
    if (this.seedInvalid || this.host.isLoading()) return;
    // The original reads the draft after closing but before the reset that
    // follows in the next flush, so the values are taken first.
    const next = {
      scene: this.scene,
      seed: this.seed,
      startNode: this.startNode,
      roadStyle: this.roadStyle,
    };
    this.setOpen(false);
    this.host.generate(next);
    this.update();
  }

  private readonly onWorldChanged = (): void => {
    this.seed = worldSettings.get("seed");
    this.seedInvalid = false;
    if (this.mounted) this.render();
  };

  private readonly onTouchscreenChanged = (touchscreen: boolean): void => {
    this.touchscreen = touchscreen;
    if (this.mounted) this.render();
  };

  private readonly onPointerEnter = (): void => {
    this.hovered = true;
    this.host.lockMouse();
    this.render();
  };

  private readonly onPointerLeave = (): void => {
    this.hovered = false;
    this.host.unlockMouse(false);
    this.render();
  };

  private syncCloseLayer(): void {
    if (this.open && !this.closeLayer) {
      this.closeLayer = document.createElement("div");
      this.closeLayer.id = "config-close";
      this.closeLayer.addEventListener("click", () => this.close());
      this.wrapper?.insertAdjacentElement("afterend", this.closeLayer);
    } else if (!this.open && this.closeLayer) {
      this.closeLayer.remove();
      this.closeLayer = null;
    }
  }

  // ------------------------------------------------------------- render

  private render(): void {
    if (!this.mounted) return;
    const visible = this.hint || this.hovered || this.open || this.touchCapable;
    this.tabs.forEach((tab, index) => {
      const selected = this.tab === index && this.open;
      tab.root.classList.toggle("tab-selected", selected);
      tab.pip.classList.toggle("pip-selected", selected);
      for (const dash of tab.dashes) dash.classList.toggle("invisible", !selected);
      tab.label.style.opacity = visible ? "1" : "0";
    });
    this.main.classList.toggle("conf-main-active", this.open);
    this.header.classList.toggle("conf-header-visible", this.open);
    this.body.classList.toggle("conf-body-open", this.open);

    // `u == false`: the hover strip, the SEED field and the CODE box.
    if (!this.touchscreen && !this.mouseover) {
      this.mouseover = div("conf-mouseover");
      this.mouseover.addEventListener("mouseenter", this.onPointerEnter);
      this.mouseover.addEventListener("mouseleave", this.onPointerLeave);
      this.main.insertAdjacentElement("beforebegin", this.mouseover);
    } else if (this.touchscreen && this.mouseover) {
      this.mouseover.remove();
      this.mouseover = null;
    }
    this.seedOption.hidden = this.touchscreen;
    if (this.touchscreen && this.hashVisible) {
      for (const node of this.hashContent) node.parentNode?.removeChild(node);
      this.copiedLabel?.remove();
      this.copiedLabel = null;
      this.hashVisible = false;
    } else if (!this.touchscreen && !this.hashVisible) {
      this.hashBox.append(...this.hashContent);
      this.renderedCode = null;
      this.hashVisible = true;
    }

    const liveScene = worldSettings.get("scene");
    const liveStyle = worldSettings.get("roadStyle");
    const liveSeed = worldSettings.get("seed");
    const liveStart = worldSettings.get("startNode");

    const sceneLabel = SCENE_LABELS[this.scene] ?? "";
    if (this.locationText.data !== sceneLabel) this.locationText.data = sceneLabel;
    this.locationTile.classList.toggle("wld-option-tile-changed", this.scene !== liveScene);
    const styleLabel = ROAD_STYLE_LABELS[this.roadStyle] ?? "";
    if (this.styleText.data !== styleLabel) this.styleText.data = styleLabel;
    this.styleTile.classList.toggle("wld-option-tile-changed", this.roadStyle !== liveStyle);

    if (this.seedInput.value !== this.seed) this.seedInput.value = this.seed;
    this.seedInput.classList.toggle("wld-option-tile-changed", this.seed !== liveSeed && !this.seedInvalid);
    const warning = this.seedInvalid ? "Invalid seed" : "";
    if (this.seedWarnText.data !== warning) this.seedWarnText.data = warning;

    const hashInput = this.hashInput;
    if (hashInput) {
      if (this.renderedCode !== this.code) {
        this.renderedCode = this.code;
        hashInput.id = this.code;
        hashInput.setAttribute("key", this.code);
        if (hashInput.value !== this.code) hashInput.value = this.code;
      }
      hashInput.setAttribute("disable", String(this.touchscreen));
      hashInput.classList.toggle("wld-hash-invalid", this.typedInvalid);
      hashInput.classList.toggle("wld-hash-changed", this.typedChanged && !this.typedInvalid);
      if (this.copied && !this.copiedLabel) {
        // The last child of the box, after the COPY label (`La` / `Ca`).
        this.copiedLabel = div("wld-hash-copied");
        this.copiedLabel.textContent = "copied";
        this.hashBox.appendChild(this.copiedLabel);
      } else if (!this.copied && this.copiedLabel) {
        this.copiedLabel.remove();
        this.copiedLabel = null;
      }
    }

    const active =
      this.scene !== liveScene ||
      (this.seed !== liveSeed && !this.seedInvalid) ||
      this.roadStyle !== liveStyle ||
      this.startNode !== liveStart;
    this.generateButton.classList.toggle("ui-btn-active", active);
  }

  private renderStyle(): void {
    if (!this.mounted) return;
    for (const group of this.styleGroups) {
      const current = getLiveStyleValue(group.key);
      for (const option of group.options) {
        const selected = current === option.key;
        option.tile.classList.toggle("style-selection-option-selected", selected);
        option.icon.classList.toggle("option-icon-selected", selected);
      }
    }
  }

  private renderVehicle(): void {
    if (!this.mounted) return;
    for (const group of this.vehicleGroups) {
      const disabled = group.disabledForBike && vehicleSettings.get("type") === 2;
      group.group.classList.toggle("config-group-disabled", disabled);
      const current = vehicleSettings.get(group.key) as number;
      for (const option of group.options) {
        const selected = current === option.index && !disabled;
        option.tile.classList.toggle("selected", selected);
        option.icon?.classList.toggle("icon-selected", selected);
      }
    }
  }
}
