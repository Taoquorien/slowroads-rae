import {
  debugCell,
  debugDetail,
  debugDrawCalls,
  debugFps,
  debugGeometries,
  debugHash,
  debugHead,
  debugJobs,
  debugPos,
  debugPriorityJobs,
  debugScene,
  debugSimSpeed,
  debugTail,
  debugTile,
  debugTriangles,
  debugVehicle,
  debugVehicleIndex,
  debugViewDistance,
} from "../config/DebugStores";
import type { ScalarStore } from "../core/TinyStore";

/**
 * The text panel of the debug overlay (`ju`; `nodes/3.da2ad8c8.js:15876-16620`).
 *
 * It is created while `showDebug` is on and is the first child of the UI layer
 * (`{#if N}`, 20177, 20315-20325). Every readout is a `debug-row` of a
 * `debug-label` and a `debug-val`; the section titles (`midline`,
 * `performance`, `queue`, `scene`, `vehicle`) are `debug-section` boxes that
 * the style sheet prints in capitals. The two sections after `queue` list the
 * entries of two objects that the game never fills.
 */

function div(className: string): HTMLDivElement {
  const element = document.createElement("div");
  element.className = className;
  return element;
}

/** Svelte's `set_data`: the text node is written only when its string changes. */
function setText(node: Text, value: string): void {
  if (node.data !== value) node.data = value;
}

interface Row {
  root: HTMLDivElement;
  label: Text;
  value: Text;
}

export class DebugPanel {
  /** `.debug-cont`: the panel's own box. */
  readonly root: HTMLDivElement;
  private readonly unsubscribes: Array<() => void> = [];
  private readonly sceneRows: Row[] = [];
  private readonly vehicleRows: Row[] = [];

  constructor() {
    const root = div("debug-cont");
    this.root = root;
    this.addRow("hash", debugHash);
    this.addRow("pos", debugPos);
    this.addRow("tile", debugTile);
    this.addRow("cell", debugCell);
    this.addSection("midline");
    this.addRow("vehicle index", debugVehicleIndex);
    this.addRow("head", debugHead);
    this.addRow("tail", debugTail);
    this.addSection("performance");
    this.addRow("view dist", debugViewDistance);
    this.addRow("detail", debugDetail);
    // `ee(s[9]), ee("x")`: the factor and the unit are two text nodes.
    this.addRow("sim speed", debugSimSpeed, "x");
    this.addRow("fps", debugFps);
    this.addRow("draw calls", debugDrawCalls);
    this.addRow("triangles", debugTriangles);
    this.addRow("geometries", debugGeometries);
    this.addSection("queue");
    this.addRow("jobs", debugJobs);
    this.addRow("priority jobs", debugPriorityJobs);
    this.addSection("scene");
    const vehicleSection = this.addSection("vehicle");
    const hint = div("debug-row debug-label");
    hint.style.cssText = "font-style: italic; margin-top: 1rem;";
    hint.textContent = "Press F4 to hide this panel";
    root.appendChild(hint);
    // `{#each Object.entries(s[16])}` and `{#each Object.entries(s[17])}`.
    this.follow(debugScene, this.sceneRows, vehicleSection, (value) => String(value));
    this.follow(debugVehicle, this.vehicleRows, hint, (value) => (typeof value === "number" ? value.toFixed(2) : String(value)));
  }

  /** Removes the panel and its subscriptions; the stores keep their values. */
  destroy(): void {
    for (const unsubscribe of this.unsubscribes) unsubscribe();
    this.unsubscribes.length = 0;
    this.root.remove();
  }

  private createRow(): Row {
    const root = div("debug-row");
    const label = div("debug-label");
    const value = div("debug-val");
    const labelText = document.createTextNode("");
    const valueText = document.createTextNode("");
    label.appendChild(labelText);
    value.appendChild(valueText);
    root.append(label, value);
    return { root, label: labelText, value: valueText };
  }

  private addRow<T>(label: string, store: ScalarStore<T>, suffix = ""): void {
    const row = this.createRow();
    row.label.data = label;
    this.root.appendChild(row.root);
    const listener = (value: T): void => setText(row.value, String(value) + suffix);
    store.addListener(listener);
    this.unsubscribes.push(() => store.removeListener(listener));
  }

  private addSection(title: string): HTMLDivElement {
    const section = div("debug-section");
    section.textContent = title;
    this.root.appendChild(section);
    return section;
  }

  /** Keeps one row per entry of the store's object, in front of `before`. */
  private follow(
    store: ScalarStore<Record<string, unknown>>,
    rows: Row[],
    before: HTMLElement,
    format: (value: unknown) => string,
  ): void {
    const listener = (source: Record<string, unknown>): void => {
      const entries = Object.entries(source);
      let index = 0;
      for (const [key, value] of entries) {
        let row = rows[index];
        if (!row) {
          row = this.createRow();
          rows.push(row);
          this.root.insertBefore(row.root, before);
        }
        setText(row.label, key);
        setText(row.value, format(value));
        index++;
      }
      for (; index < rows.length; index++) rows[index]?.root.remove();
      rows.length = entries.length;
    };
    store.addListener(listener);
    this.unsubscribes.push(() => store.removeListener(listener));
  }
}
