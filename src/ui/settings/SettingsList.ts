import { ConfigType } from "../../config/ConfigMeta";
import { touchscreen } from "../../config/LiveState";
import type { SettingsStore } from "../../config/SettingsStore";
import { isRowMeta } from "../../config/settingsMeta";
import type { SettingsMeta, SettingsRowMeta, SettingsSectionMeta } from "../../config/settingsMeta";
import { el, text, toNumber } from "./dom";
import type { Destroyable } from "./dom";

/**
 * The settings list (`is`, `nodes/3.da2ad8c8.js:12128-12232`) and its three
 * row kinds: the boolean box (`Nn`, 10960-11001), the enum arrows (`xn`,
 * 11002-11118) and the slider (`Rn`, 11172-11424).
 *
 * A list renders one section header per section of the metadata, each with a
 * "reset" that puts the section's keys back to their defaults, followed by one
 * row per key. A flat metadata (`oneSection`, the Touch group) renders the rows
 * alone. A row is greyed out (`setting-disabled`) while a key named in another
 * row's `overrides` is on, or a key named in another row's `enables` is off;
 * the flat layout only honours `overrides`. On a touchscreen the rows and
 * sections flagged `hideForTouchscreen` are not rendered at all.
 */

/** A settings group seen through the rows: string keys, whatever values the group stores. */
export type AnySettingsStore = SettingsStore<Record<string, unknown>>;

export interface SettingsRow extends Destroyable {
  readonly element: HTMLDivElement;
  setDisabled(disabled: boolean): void;
}

export interface SettingsList extends Destroyable {
  readonly root: HTMLDivElement;
}

interface RowShell {
  row: HTMLDivElement;
  label: HTMLDivElement;
  element: HTMLDivElement;
}

function createRowShell(meta: SettingsRowMeta, isDisabled: () => boolean): RowShell {
  const row = el("div", "setting-row");
  const label = el("div", meta.desc ? "setting-label setting-help" : "setting-label", meta.readable);
  label.title = meta.desc ?? "";
  const element = el("div", "setting-element");
  row.append(label, element);
  row.classList.toggle("setting-disabled", isDisabled());
  return { row, label, element };
}

/** `div.setting-row` > label + `div.setting-element` > `div.bool-box` > `div.bool-fill`. */
export function createBooleanRow(
  parent: HTMLElement,
  store: AnySettingsStore,
  key: string,
  meta: SettingsRowMeta,
  isDisabled: () => boolean,
): SettingsRow {
  const { row, element } = createRowShell(meta, isDisabled);
  const box = el("div", "bool-box");
  const fill = el("div", "bool-fill");
  box.appendChild(fill);
  element.appendChild(box);
  parent.appendChild(row);

  let value = store.get(key);
  const listener = (next: unknown): void => {
    value = next;
    fill.classList.toggle("bool-filled", !!value);
  };
  store.addListener(key, listener);
  box.addEventListener("click", () => store.set(key, !value));
  fill.classList.toggle("bool-filled", !!value);

  return {
    element: row,
    setDisabled: (disabled) => row.classList.toggle("setting-disabled", disabled),
    destroy: () => {
      store.removeListener(key, listener);
      row.remove();
    },
  };
}

/** `div.setting-row` > label + `div.setting-element` > `div.enum-container` > arrows + `labels[value]`. */
export function createEnumRow(
  parent: HTMLElement,
  store: AnySettingsStore,
  key: string,
  meta: SettingsRowMeta,
  isDisabled: () => boolean,
): SettingsRow {
  const { row, element } = createRowShell(meta, isDisabled);
  const labels = meta.labels ?? [];
  const wraparound = meta.wraparound ?? true;
  const container = el("div", "enum-container");
  const arrows = el("div", "enum-arrows");
  const left = el("div", "enum-arrow", "◂");
  left.style.textAlign = "left";
  const right = el("div", "enum-arrow", "▸");
  right.style.textAlign = "right";
  arrows.append(left, right);
  const valueText = text("");
  container.append(arrows, valueText);
  element.appendChild(container);
  parent.appendChild(row);

  let value = store.get(key) as number;
  const refresh = (): void => {
    left.style.opacity = !wraparound && value == 0 ? "0" : "1";
    right.style.opacity = !wraparound && value == labels.length - 1 ? "0" : "1";
    valueText.data = labels[value] + "";
  };
  const listener = (next: unknown): void => {
    value = next as number;
    refresh();
  };
  store.addListener(key, listener);
  left.addEventListener("click", () => {
    if (wraparound) store.set(key, value - 1 < 0 ? labels.length - 1 : value - 1);
    else if (value > 0) store.set(key, value - 1);
  });
  right.addEventListener("click", () => {
    if (wraparound) store.set(key, (value + 1) % labels.length);
    else if (value < labels.length - 1) store.set(key, value + 1);
  });
  refresh();

  return {
    element: row,
    setDisabled: (disabled) => row.classList.toggle("setting-disabled", disabled),
    destroy: () => {
      store.removeListener(key, listener);
      row.remove();
    },
  };
}

/**
 * `div.setting-row` > label + `div.setting-element` > `div.slider-cont` >
 * `input.slider-val` + `div.slider-track` > left / handle / right.
 *
 * The number field shows the store's value; a drag on the track (or a touch
 * drag, along the screen's long axis on a touch device) writes the rounded
 * value straight to the store. The field is only committed on `change`, and an
 * invalid entry is replaced by the current value clamped to the row's range.
 */
export function createRangeRow(
  parent: HTMLElement,
  store: AnySettingsStore,
  key: string,
  meta: SettingsRowMeta,
  isDisabled: () => boolean,
): SettingsRow {
  const { row, element } = createRowShell(meta, isDisabled);
  const min = meta.min ?? 0;
  const max = meta.max ?? 100;
  const precision = meta.precision ?? 1;
  const span = max - min;

  const cont = el("div", "slider-cont");
  const input = el("input", "slider-val");
  input.type = "number";
  const track = el("div", "slider-track");
  const left = el("div", "slider-left");
  const handle = el("div", "slider-handle");
  const right = el("div", "slider-right");
  track.append(left, handle, right);
  cont.append(input, track);
  element.appendChild(cont);
  parent.appendChild(row);

  // `v = a[r]; v.toFixed && (v = v.toFixed(g))`, then `Ys(o, s[3])`: the field
  // is mounted with the value formatted to the row's precision. The store's
  // immediate callback then compares numerically (`Yo(o.value) !== D[3]`), so
  // that text stays until the value really changes; a later store change shows
  // the raw value instead.
  let value = store.get(key) as number | string | null;
  if (typeof value === "number") value = value.toFixed(precision);
  let touch = touchscreen.value;

  const refresh = (): void => {
    const pct = Math.max(Math.min(100, (((value as number) - min) / span) * 100), 0);
    input.disabled = touch;
    for (const part of [track, left, handle, right]) part.classList.toggle("touch-track", touch);
    left.style.flexBasis = pct + "%";
    left.style.marginRight = pct == 0 ? "0" : "4px";
    right.style.flexBasis = 100 - pct + "%";
    right.style.marginLeft = pct == 100 ? "0" : "4px";
    if (toNumber(input.value) !== value) input.value = value == null ? "" : String(value);
  };

  const onValue = (next: unknown): void => {
    value = next as number | string | null;
    refresh();
  };
  const onTouchscreen = (next: boolean): void => {
    touch = next;
    refresh();
  };
  // Mount first, then listen (`m()` before `ot`): the field already holds
  // "0.0" when the immediate callback arrives with `0`.
  refresh();
  store.addListener(key, onValue);
  touchscreen.addListener(onTouchscreen);

  const onInput = (): void => {
    value = toNumber(input.value);
    refresh();
  };
  const onChange = (event: Event): void => {
    const target = event.target as HTMLInputElement;
    let next: number | string = target.value;
    next = Math.round(Number(next) * 10 ** precision) / 10 ** precision;
    next = Math.min(Math.max(min, next), max);
    next = String(next);
    next = Number.parseFloat(next.replace(",", "."));
    if (store.validate(key, next)) store.set(key, next);
    else target.value = String(Math.min(Math.max(min, value as number), max));
  };

  // The drag: the track's box is measured when the drag starts, and the
  // handle's 10 px width is taken off the travel.
  let originX = 0;
  let travelX = 0;
  let originY = 0;
  let travelY = 0;
  const dragTo = (point: { clientX: number; clientY: number }): void => {
    const ratio =
      !touch || window.innerWidth > window.innerHeight
        ? Math.max(Math.min(1, (point.clientX - originX) / travelX), 0)
        : Math.max(Math.min(1, (point.clientY - originY) / travelY), 0);
    let next = ratio * span + min;
    next = Math.round(next * 10 ** precision) / 10 ** precision;
    store.set(key, next);
  };
  const measure = (): void => {
    const rect = track.getBoundingClientRect();
    originX = rect.left;
    travelX = rect.width - 10;
    originY = rect.top;
    travelY = rect.height - 10;
  };
  const onMouseMove = (event: MouseEvent): void => dragTo(event);
  const onMouseUp = (): void => {
    window.removeEventListener("mousemove", onMouseMove);
  };
  const onMouseDown = (event: MouseEvent): void => {
    measure();
    dragTo(event);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp, { once: true });
  };
  const onTouchEnd = (): void => {
    window.removeEventListener("touchmove", onTouchMove);
    window.removeEventListener("touchend", onTouchEnd);
  };
  const onTouchMove = (event: TouchEvent): void => {
    const first = event.changedTouches[0];
    if (!first) return;
    event.preventDefault();
    event.stopPropagation();
    dragTo({ clientX: first.clientX, clientY: first.clientY });
  };
  const onTouchStart = (event: TouchEvent): void => {
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd);
    measure();
    onTouchMove(event);
  };
  input.addEventListener("input", onInput);
  input.addEventListener("change", onChange);
  track.addEventListener("mousedown", onMouseDown);
  track.addEventListener("touchstart", onTouchStart);
  track.addEventListener("touchmove", onTouchMove);
  window.addEventListener("touchend", onTouchEnd);

  return {
    element: row,
    setDisabled: (disabled) => row.classList.toggle("setting-disabled", disabled),
    destroy: () => {
      store.removeListener(key, onValue);
      touchscreen.removeListener(onTouchscreen);
      input.removeEventListener("input", onInput);
      input.removeEventListener("change", onChange);
      track.removeEventListener("mousedown", onMouseDown);
      track.removeEventListener("touchstart", onTouchStart);
      track.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      row.remove();
    },
  };
}

/** Recovered `is`. */
export function createSettingsList(
  parent: HTMLElement,
  store: AnySettingsStore,
  meta: SettingsMeta | SettingsSectionMeta,
): SettingsList {
  const root = el("div", "settings-list");
  parent.appendChild(root);

  let overrides: readonly string[] = [];
  let enables: readonly string[] = [];
  let rows: Array<{ row: SettingsRow; isDisabled: () => boolean }> = [];
  const listeners: Array<{ key: string; listener: (value: unknown) => void }> = [];
  const sections = meta as Record<string, Record<string, SettingsRowMeta | true>>;

  const applyDisabled = (): void => {
    for (const entry of rows) entry.row.setDisabled(entry.isDisabled());
  };

  // Every row whose metadata names `overrides` / `enables` decides, from its
  // own value, which other rows are greyed out.
  for (const section in sections) {
    for (const key in sections[section]) {
      const rowMeta = sections[section][key];
      if (!isRowMeta(rowMeta)) continue;
      if (rowMeta.overrides) {
        const listener = (value: unknown): void => {
          overrides = value ? (rowMeta.overrides as readonly string[]) : [];
          applyDisabled();
        };
        listeners.push({ key, listener });
        store.addListener(key, listener);
      }
      if (rowMeta.enables) {
        const listener = (value: unknown): void => {
          enables = value ? [] : (rowMeta.enables as readonly string[]);
          applyDisabled();
        };
        listeners.push({ key, listener });
        store.addListener(key, listener);
      }
    }
  }

  /** Recovered `resetSection(h)`: `store.set(key)` with no value is the default. */
  const resetSection = (section: string): void => {
    if (!(section in sections)) {
      console.warn("Cannot reset unknown section to default: " + section);
      return;
    }
    for (const key in sections[section]) {
      if (key != "hideForTouchscreen") store.set(key, undefined);
    }
  };

  const addRow = (key: string, rowMeta: SettingsRowMeta, isDisabled: () => boolean): void => {
    let row: SettingsRow | null = null;
    if (rowMeta.type === ConfigType.Boolean) row = createBooleanRow(root, store, key, rowMeta, isDisabled);
    else if (rowMeta.type === ConfigType.Enum) row = createEnumRow(root, store, key, rowMeta, isDisabled);
    else if (rowMeta.type === ConfigType.Range) row = createRangeRow(root, store, key, rowMeta, isDisabled);
    if (row) rows.push({ row, isDisabled });
  };

  const build = (): void => {
    for (const entry of rows) entry.row.destroy();
    rows = [];
    const touch = touchscreen.value;
    if ((meta as SettingsSectionMeta).oneSection) {
      for (const [key, rowMeta] of Object.entries(meta)) {
        if (!isRowMeta(rowMeta) || (touch && rowMeta.hideForTouchscreen)) continue;
        addRow(key, rowMeta, () => overrides.includes(key));
      }
      return;
    }
    for (const [section, entries] of Object.entries(meta as SettingsMeta)) {
      if (touch && entries.hideForTouchscreen) continue;
      const header = el("div", "setting-section-header");
      const reset = el("div", "setting-section-header-reset", "reset");
      reset.addEventListener("click", () => resetSection(section));
      header.append(text(section), reset);
      root.appendChild(header);
      for (const [key, rowMeta] of Object.entries(entries)) {
        if (!isRowMeta(rowMeta) || (touch && rowMeta.hideForTouchscreen)) continue;
        addRow(key, rowMeta, () => overrides.includes(key) || enables.includes(key));
      }
    }
  };

  // The subscription runs at once, which builds the list for the current
  // touchscreen state; switching the mode rebuilds it.
  const onTouchscreen = (): void => build();
  touchscreen.addListener(onTouchscreen);

  return {
    root,
    destroy: () => {
      touchscreen.removeListener(onTouchscreen);
      for (const { key, listener } of listeners) store.removeListener(key, listener);
      for (const entry of rows) entry.row.destroy();
      rows = [];
      root.remove();
    },
  };
}
