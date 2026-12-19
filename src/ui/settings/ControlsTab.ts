import {
  GAMEPAD_MAPPING_DEFAULTS,
  GamepadBindingType,
  KEY_MAPPING_DEFAULTS,
  MOUSE_MAPPING_DEFAULTS,
  gamepadSettings,
  keySettings,
  mouseSettings,
} from "../../config/ControlSettings";
import type { GamepadAction, GamepadBinding, MouseAction } from "../../config/ControlSettings";
import { GAMEPAD_META, KEYBOARD_META, KEY_LABELS, MOUSE_META } from "../../config/settingsMeta";
import type { InputManager } from "../../input/InputManager";
import type { VehicleInputManager } from "../../input/VehicleInputManager";
import { el, text } from "./dom";
import type { Destroyable } from "./dom";
import { createSettingsList } from "./SettingsList";
import type { AnySettingsStore } from "./SettingsList";

/**
 * The CONTROLS tab (`Eu` / `Pu`, `nodes/3.da2ad8c8.js:14969-15301`): the
 * Keyboard, Mouse and Controller sub-tabs, each a settings list followed by
 * the action mapping (`lu` 12539-12763, `ku` 14312-14640, `uu` 12802-13402).
 *
 * A mapping list has a "Mapping" header whose "reset" needs a second click
 * ("confirm") and one row per action. Clicking a row listens for the next
 * input; the same input already bound to another action is unbound first.
 */

/** The mapping list's header: "Mapping" on the left, reset / confirm on the right. */
function appendMappingHeader(parent: HTMLElement, onReset: () => void): HTMLDivElement {
  const header = el("div", "setting-section-header");
  const reset = el("div", "setting-section-header-reset", "reset");
  reset.addEventListener("click", onReset);
  header.append(text("Mapping\r\n"), reset);
  parent.appendChild(header);
  return reset;
}

/** `div.setting-row` > label + `div.setting-element` (click) > `div.map-element`. */
function createMappingRow(action: string, onClick: () => void): { row: HTMLDivElement; map: HTMLDivElement } {
  const row = el("div", "setting-row");
  row.appendChild(el("div", "setting-label", KEY_LABELS[action] ?? action));
  const element = el("div", "setting-element");
  const map = el("div", "map-element");
  element.appendChild(map);
  element.addEventListener("click", onClick);
  row.appendChild(element);
  return { row, map };
}

/** The "+" that unbinds an action; it is drawn rotated, as a cross. */
function createDeleteButton(onDelete: () => void): HTMLDivElement {
  const button = el("div", "map-element-delete", "+");
  button.addEventListener("click", (event) => {
    onDelete();
    event.stopPropagation();
  });
  return button;
}

/** Recovered `lu`: the keyboard action mapping. */
function createKeyboardMapping(parent: HTMLElement, input: InputManager): Destroyable {
  const root = el("div", "settings-list");
  root.style.paddingTop = "1rem";
  parent.appendChild(root);

  let mapping = keySettings.get("mapping");
  let listening: string | null = null;
  let confirm = false;
  let rows: HTMLDivElement[] = [];

  const render = (): void => {
    for (const row of rows) row.remove();
    rows = [];
    reset.textContent = confirm ? "confirm" : "reset";
    for (const [action, code] of Object.entries(mapping)) {
      const mapped = !!code;
      const { row, map } = createMappingRow(action, () => toggleListening(action));
      if (action === listening) map.classList.add("map-element-mapping");
      if (mapped && listening !== action) map.appendChild(createDeleteButton(() => unbind(action)));
      if (mapped || listening === action) {
        map.appendChild(text(listening === action ? "Press a key" : code.replace("Key", "")));
      }
      root.appendChild(row);
      rows.push(row);
    }
  };

  /** `l(p)`: the next key press, captured once. */
  const onKeyDown = (event: KeyboardEvent): void => {
    if (listening === null) return;
    const next = { ...keySettings.get("mapping") } as Record<string, string | null>;
    for (const action in next) {
      if (next[action] === event.code) next[action] = null;
    }
    next[listening] = event.code;
    listening = null;
    keySettings.set("mapping", next as typeof mapping);
    input.unlockKeys("keymap");
    render();
  };

  /** `a(p)`: listening is exclusive; clicking the listening row again cancels it. */
  const toggleListening = (action: string): void => {
    if (listening === action) {
      listening = null;
      window.removeEventListener("keydown", onKeyDown);
      input.unlockKeys("keymap");
      render();
      return;
    }
    if (listening === null) {
      window.addEventListener("keydown", onKeyDown, { once: true });
      input.lockKeys("keymap");
    }
    listening = action;
    render();
  };

  /** `r(p)`. */
  const unbind = (action: string): void => {
    keySettings.set("mapping", { ...keySettings.get("mapping"), [action]: null } as typeof mapping);
  };

  const reset = appendMappingHeader(root, () => {
    if (confirm) {
      keySettings.set("mapping", { ...KEY_MAPPING_DEFAULTS });
      confirm = false;
    } else {
      confirm = true;
    }
    render();
  });

  const onMapping = (next: typeof mapping): void => {
    mapping = next;
    render();
  };
  keySettings.addListener("mapping", onMapping);
  render();

  return {
    destroy: () => {
      keySettings.removeListener("mapping", onMapping);
      window.removeEventListener("keydown", onKeyDown);
      input.unlockKeys("keymap");
      root.remove();
    },
  };
}

/** `so(s)`: the name of a mouse button. */
function mouseButtonName(button: number | null): string | null {
  if (button === null) return null;
  if (button == 0) return "Left click";
  if (button == 1) return "Middle click";
  if (button == 2) return "Right click";
  return "Button " + button;
}

/** Recovered `ku`: the mouse action mapping. */
function createMouseMapping(parent: HTMLElement): Destroyable {
  const root = el("div", "settings-list");
  root.style.paddingTop = "1rem";
  parent.appendChild(root);

  let mapping = mouseSettings.get("mapping");
  let listening: string | null = null;
  let confirm = false;
  /** `a`: a press landed on a row while another row was listening. */
  let pressedWhileListening = false;
  let rows: HTMLDivElement[] = [];

  const render = (): void => {
    for (const row of rows) row.remove();
    rows = [];
    reset.textContent = confirm ? "confirm" : "reset";
    for (const [action, button] of Object.entries(mapping)) {
      const { row, map } = createMappingRow(action, () => toggleListening(action));
      map.addEventListener("mousedown", () => {
        pressedWhileListening = listening !== null;
      });
      if (action === listening) map.classList.add("map-element-mapping");
      if (button !== null && listening !== action) map.appendChild(createDeleteButton(() => unbind(action)));
      if (button !== null || listening === action) {
        map.appendChild(text(listening === action ? "Click a mouse button" : (mouseButtonName(button) ?? "")));
      }
      root.appendChild(row);
      rows.push(row);
    }
  };

  /** `l(y)`: the next mouse press, captured once. */
  const onWindowMouseDown = (event: MouseEvent): void => {
    if (listening === null) return;
    const next = { ...mouseSettings.get("mapping") } as Record<string, number | null>;
    for (const action in next) {
      if (next[action] === event.button) next[action] = null;
    }
    next[listening] = event.button;
    listening = null;
    mouseSettings.set("mapping", next as typeof mapping);
    event.preventDefault();
    event.stopPropagation();
    render();
  };

  /** `o(y)`: a press that started on a row while listening is not a click. */
  const toggleListening = (action: string): void => {
    if (pressedWhileListening) return;
    if (listening === action) {
      listening = null;
      window.removeEventListener("mousedown", onWindowMouseDown);
      render();
      return;
    }
    if (listening === null) window.addEventListener("mousedown", onWindowMouseDown, { once: true });
    listening = action;
    render();
  };

  /** `n(y)`. */
  const unbind = (action: string): void => {
    mouseSettings.set("mapping", { ...mouseSettings.get("mapping"), [action]: null } as typeof mapping);
  };

  const reset = appendMappingHeader(root, () => {
    if (confirm) {
      mouseSettings.set("mapping", { ...MOUSE_MAPPING_DEFAULTS });
      confirm = false;
    } else {
      confirm = true;
    }
    render();
  });

  const onMapping = (next: typeof mapping): void => {
    mapping = next;
    render();
  };
  mouseSettings.addListener("mapping", onMapping);
  render();

  return {
    destroy: () => {
      mouseSettings.removeListener("mapping", onMapping);
      window.removeEventListener("mousedown", onWindowMouseDown);
      root.remove();
    },
  };
}

/** The tooltips of the axis-range toggle, by binding direction and mode. */
const AXIS_TITLES_POSITIVE = [
  "Axis range begins at 0 and ends at 1",
  "Axis range begins at -1 and ends at 1",
  "Axis range begins at -1 and ends at 0",
];
const AXIS_TITLES_NEGATIVE = [
  "Axis range begins at 0 and ends at -1",
  "Axis range begins at 1 and ends at -1",
  "Axis range begins at 1 and ends at 0",
];

/** `L(O)`: the name of a gamepad binding. */
function describeBinding(binding: GamepadBinding): string {
  if (binding.type === GamepadBindingType.Axis) {
    return "Axis " + binding.index + (binding.sign! < 0 ? " [-]" : " [+]");
  }
  return "Button " + binding.index;
}

interface GamepadSnapshot {
  axes: number[];
  buttons: Array<{ pressed: boolean; value: number }>;
}

/**
 * Recovered `uu`: the gamepad action mapping.
 *
 * It polls `navigator.getGamepads()` every 25 ms. The first time any pad
 * shows up, the pad at the stored controller index is used, or else the first
 * connected one (unless the player has chosen an index before). While a row
 * listens, an axis that has moved more than 0.15 from where it was when the
 * row was clicked is bound in the direction it moved (as a full -1..1 range
 * when it was resting beyond ±0.5), otherwise a button whose pressed state or
 * value changed. While nothing listens, each row's bar shows the live value of
 * its binding.
 */
function createGamepadMapping(parent: HTMLElement, inputs: VehicleInputManager): Destroyable {
  const root = el("div", "settings-list");
  root.style.paddingTop = "1rem";
  parent.appendChild(root);

  let pad: Gamepad | null = null;
  let listening: string | null = null;
  let snapshot: GamepadSnapshot = { axes: [], buttons: [] };
  let values: Record<string, number> = {};
  let mapping = gamepadSettings.get("mapping");
  let controllerIndex = gamepadSettings.get("controllerIndex");
  let found = false;
  let confirm = false;
  let body: HTMLElement[] = [];
  let bars: Array<{ action: string; bar: HTMLDivElement }> = [];

  const render = (): void => {
    for (const node of body) node.remove();
    body = [];
    bars = [];
    reset.textContent = confirm ? "confirm" : "reset";
    if (!pad) {
      const notice = el("div");
      notice.style.fontWeight = "600";
      notice.style.textAlign = "center";
      notice.style.fontStyle = "italic";
      notice.append(text("Controller "), text(String(controllerIndex + 1)), text(" not detected"));
      root.appendChild(notice);
      body.push(notice);
      return;
    }
    for (const [action, binding] of Object.entries(mapping)) {
      const { row, map } = createMappingRow(action, () => toggleListening(action));
      if (action === listening) map.classList.add("map-element-mapping");
      if (binding && listening !== action) {
        map.appendChild(createDeleteButton(() => unbind(action)));
        if (binding.type === GamepadBindingType.Axis) {
          const titles = binding.sign! < 0 ? AXIS_TITLES_NEGATIVE : AXIS_TITLES_POSITIVE;
          const title = titles[binding.mode ?? 0] ?? "";
          const toggle = el("div", "axis-mode-toggle", title);
          toggle.title = title;
          toggle.addEventListener("click", (event) => {
            cycleAxisMode(binding);
            event.stopPropagation();
          });
          map.appendChild(toggle);
        }
      }
      if (binding || listening === action) {
        map.appendChild(text(listening === action ? "Press an input" : binding ? describeBinding(binding) : ""));
      }
      const bar = el("div", "gamepad-value");
      bar.style.width = ((binding ? values[action] : null) ?? 0) * 100 + "%";
      map.appendChild(bar);
      bars.push({ action, bar });
      root.appendChild(row);
      body.push(row);
    }
  };

  /** `o(O)`: the snapshot is where the sticks and buttons were when listening began. */
  const toggleListening = (action: string): void => {
    if (listening === action) {
      listening = null;
      render();
      return;
    }
    listening = action;
    snapshot = pad
      ? { axes: [...pad.axes], buttons: pad.buttons.map((button) => ({ pressed: button.pressed, value: button.value })) }
      : { axes: [], buttons: [] };
    render();
  };

  /** `n(O)`. */
  const unbind = (action: string): void => {
    gamepadSettings.set("mapping", { ...gamepadSettings.get("mapping"), [action]: null } as typeof mapping);
  };

  /** `T(O)`: 0 → 1 → 2 → 0; the binding object is changed in place and the store forced to notify. */
  const cycleAxisMode = (binding: GamepadBinding): void => {
    binding.mode = binding.mode ? (binding.mode + 1) % 3 : 1;
    gamepadSettings.set("mapping", mapping, false, true);
  };

  const bind = (binding: GamepadBinding): void => {
    const action = listening;
    listening = null;
    gamepadSettings.set("mapping", { ...gamepadSettings.get("mapping"), [action as GamepadAction]: binding });
    render();
  };

  /** `w()`, every 25 ms. */
  const poll = (): void => {
    const pads: Array<Gamepad | null> = typeof navigator.getGamepads === "function" ? Array.from(navigator.getGamepads()) : [];
    if (!found && pads.length) {
      if (pads[controllerIndex]) {
        found = true;
      } else {
        for (let index = 0; index < pads.length; index++) {
          if (pads[index]) {
            found = true;
            if (!gamepadSettings.get("controllerIndexWasSet")) gamepadSettings.set("controllerIndex", index);
            break;
          }
        }
      }
    }
    const next = pads[gamepadSettings.get("controllerIndex")] ?? null;
    const presenceChanged = (next === null) !== (pad === null);
    pad = next;
    if (!pad) {
      if (listening !== null || presenceChanged) {
        listening = null;
        render();
      }
      return;
    }
    if (presenceChanged) render();

    if (listening) {
      for (let index = 0; index < pad.axes.length; index++) {
        const delta = snapshot.axes[index]! - pad.axes[index]!;
        if (delta > 0.15) {
          bind({
            type: GamepadBindingType.Axis,
            index,
            sign: -1,
            max: 1,
            mode: snapshot.axes[index]! > 0.5 ? 2 : 0,
          });
          break;
        } else if (delta < -0.15) {
          bind({
            type: GamepadBindingType.Axis,
            index,
            sign: 1,
            max: 1,
            mode: snapshot.axes[index]! < -0.5 ? 2 : 0,
          });
          break;
        }
      }
      if (listening) {
        for (let index = 0; index < pad.buttons.length; index++) {
          const before = snapshot.buttons[index];
          const now = pad.buttons[index];
          if (!before || !now) continue;
          if (before.pressed != now.pressed || Math.abs(before.value - now.value) > 0.2) {
            bind({ type: GamepadBindingType.Button, index });
            break;
          }
        }
      }
      return;
    }

    const live: Record<string, number> = {};
    for (const action in mapping) {
      const binding = mapping[action as GamepadAction];
      if (!binding) {
        live[action] = 0;
      } else if (binding.type === GamepadBindingType.Axis) {
        let value = pad.axes[binding.index]!;
        if ((binding.sign ?? 1) < 0) {
          if (binding.mode == 2) value = 1 - Math.max(0, value);
          else if (binding.mode == 1) value = 1 - (value + 1) / 2;
          else value = Math.min(1, Math.max(0, -value));
        } else if (binding.mode == 2) {
          value = Math.max(0, -value);
        } else if (binding.mode == 1) {
          value = (value + 1) / 2;
        } else {
          value = Math.max(0, Math.min(1, value));
        }
        live[action] = value;
      } else if (binding.type === GamepadBindingType.Button) {
        live[action] = pad.buttons[binding.index]!.value;
      }
    }
    values = live;
    for (const { action, bar } of bars) {
      const binding = mapping[action as GamepadAction];
      bar.style.width = ((binding ? values[action] : null) ?? 0) * 100 + "%";
    }
  };

  const reset = appendMappingHeader(root, () => {
    if (confirm) {
      gamepadSettings.set("mapping", { ...GAMEPAD_MAPPING_DEFAULTS });
      confirm = false;
    } else {
      confirm = true;
    }
    render();
  });

  const onMapping = (next: typeof mapping): void => {
    mapping = next;
    render();
  };
  const onControllerIndex = (next: number): void => {
    controllerIndex = next;
    render();
  };
  gamepadSettings.addListener("mapping", onMapping);
  gamepadSettings.addListener("controllerIndex", onControllerIndex);
  inputs.lockGamepad();
  const timer = window.setInterval(poll, 25);
  render();

  return {
    destroy: () => {
      window.clearInterval(timer);
      gamepadSettings.removeListener("mapping", onMapping);
      gamepadSettings.removeListener("controllerIndex", onControllerIndex);
      inputs.unlockGamepad();
      root.remove();
    },
  };
}

const SUB_TABS = ["Keyboard", "Mouse", "Controller"] as const;

/** Recovered `Pu` with `Uu` / `Ru` / `xu`. */
export class ControlsTab implements Destroyable {
  private readonly tabs: HTMLDivElement;
  private readonly tabButtons: HTMLDivElement[] = [];
  private content: Destroyable[] = [];

  constructor(
    parent: HTMLElement,
    private readonly input: InputManager,
    private readonly inputs: VehicleInputManager,
    private subTab: number,
    private readonly onSubTab: (index: number) => void,
  ) {
    this.tabs = el("div", "settings-tabs");
    SUB_TABS.forEach((label, index) => {
      const tab = el("div", "settings-tab", label);
      tab.addEventListener("click", () => this.onSubTab(index));
      this.tabs.appendChild(tab);
      this.tabButtons.push(tab);
    });
    parent.appendChild(this.tabs);
    this.render();
  }

  setSubTab(index: number): void {
    if (index === this.subTab) return;
    this.subTab = index;
    this.render();
  }

  private render(): void {
    this.tabButtons.forEach((tab, index) => tab.classList.toggle("tab-selected", index === this.subTab));
    for (const part of this.content) part.destroy();
    this.content = [];
    const parent = this.tabs.parentElement;
    if (!parent) return;
    if (this.subTab === 0) {
      this.content.push(createSettingsList(parent, keySettings as unknown as AnySettingsStore, KEYBOARD_META));
      this.content.push(createKeyboardMapping(parent, this.input));
    } else if (this.subTab === 1) {
      this.content.push(createSettingsList(parent, mouseSettings as unknown as AnySettingsStore, MOUSE_META));
      this.content.push(createMouseMapping(parent));
    } else {
      this.content.push(createSettingsList(parent, gamepadSettings as unknown as AnySettingsStore, GAMEPAD_META));
      this.content.push(createGamepadMapping(parent, this.inputs));
    }
  }

  destroy(): void {
    for (const part of this.content) part.destroy();
    this.content = [];
    this.tabs.remove();
  }
}
