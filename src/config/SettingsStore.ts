/**
 * Observable, optionally persisted settings store.
 *
 * Evidence: class `nr` in `conifers.26f84295.js:24613-24687`, the validating
 * store behind every settings group in the original (`new Ve("World", Nd,
 * validate, sanitise)`, `new nr("Mouse", cn, validate, sanitise)`), and the
 * settings manager that loads and saves them (`SettingsManager.a31845d6.js:
 * 34549-34712`).
 *
 * - `load(values, resetToDefaults = true, notify = false)`: every default is
 *   restored first (keys the group does not define are left alone), then each
 *   supplied key — including ones the group does not define — is validated
 *   and, when valid, sanitised; nothing is notified unless asked;
 * - `set(key, value, silent = false, force = false)`: a null value means the
 *   default, an invalid or unchanged value is ignored unless forced, the
 *   stored value is the sanitised one, and only a non-silent set notifies;
 * - `setMany(values)`: writes silently, then notifies each key's listeners and
 *   the "any" listeners once;
 * - `addListener(key, listener, suppressImmediate = false)` calls back at once
 *   unless told not to. The original's own call sites pass `true` for the
 *   listeners that must not run at registration (`mode`, `viewDistance`,
 *   `detail`, `controllerIndex`, `restart`, `driveLane`, `roadWidth`,
 *   `fullscreen`, `liveSettings` "any").
 *
 * The original does not persist from the store: the settings manager listens
 * for "any" and writes `localStorage["settings_" + name]`. Here the store
 * writes that key itself whenever its "any" listeners run, which is the same
 * thing for every group that has a storage key.
 */

type AnyListener<T extends object> = (value: T) => void;
type KeyListener<T extends object, K extends keyof T> = (value: T[K]) => void;

/**
 * The optional third and fourth arguments of the original's validating store
 * (`new Ve("World", Nd, validate, sanitise)`,
 * `DevMidlineGenerator.7013ef99.js:5508-5525`): a value is validated as given
 * and then sanitised before it is stored.
 */
export interface StoreRules<T extends object> {
  validate?: <K extends keyof T>(key: K, value: T[K]) => boolean;
  sanitise?: <K extends keyof T>(key: K, value: T[K]) => T[K];
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Recovered `getStoredSettings(name)` (`SettingsManager.a31845d6.js:34686-
 * 34700`): the saved group, or an empty object; an unparsable entry is dropped.
 */
export function readStoredSettings(storageKey: string): Record<string, unknown> {
  const raw = localStorage.getItem(storageKey);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch (error) {
    console.error("Failed to load settings for ", storageKey);
    console.error(" - Using default values instead");
    console.error(error);
    localStorage.removeItem(storageKey);
    return {};
  }
}

export class SettingsStore<T extends object> {
  private readonly value: T;
  private readonly defaults: T;
  private readonly listeners = new Map<keyof T | "any", ((value: never) => void)[]>();

  constructor(
    defaults: T,
    private readonly storageKey: string | null = null,
    private readonly rules: StoreRules<T> = {},
  ) {
    this.defaults = clone(defaults);
    this.value = clone(defaults);
    // The original's constructor is `this.load({})`; the saved group is loaded
    // by the settings manager straight after. Here the saved group is read in
    // the constructor with the same validate-then-sanitise pass.
    if (storageKey) this.load(readStoredSettings(storageKey), false, false);
  }

  get<K extends keyof T>(key: K): T[K] {
    return this.value[key];
  }

  /** Recovered `getCopy()`. */
  getCopy(): T {
    return { ...this.value };
  }

  /** Recovered `_sanitise(key, value)`. */
  sanitise<K extends keyof T>(key: K, value: T[K]): T[K] {
    return this.rules.sanitise ? this.rules.sanitise(key, value) : value;
  }

  /** Recovered `_validate(key, value)`. */
  validate<K extends keyof T>(key: K, value: T[K]): boolean {
    return this.rules.validate ? this.rules.validate(key, value) : true;
  }

  /**
   * Recovered `load(values, resetToDefaults = true, notify = false)`. A key
   * the group does not define is kept when it validates, and survives later
   * loads (`hasSeenSteam2` is written into the Flags group this way).
   */
  load(values: object, resetToDefaults = true, notify = false): void {
    if (resetToDefaults) {
      for (const key of Object.keys(this.defaults) as (keyof T)[]) this.value[key] = clone(this.defaults[key]);
    }
    for (const name of Object.keys(values)) {
      const key = name as keyof T;
      const raw = (values as Record<string, unknown>)[name] as T[keyof T];
      if (!this.validate(key, raw)) continue;
      (this.value as Record<string, unknown>)[name] = this.sanitise(key, raw);
    }
    if (notify) this.updateAll();
  }

  /** Recovered `updateAll()`: every key's listeners, then the "any" listeners. */
  updateAll(): void {
    for (const key of Object.keys(this.value) as (keyof T)[]) this.onChanged(key, false);
    this.onAnyChanged();
  }

  /** Recovered `allChanged()`. */
  allChanged(): void {
    this.updateAll();
  }

  /** Recovered `setMany(values)`. */
  setMany(values: Partial<T>): void {
    const keys = Object.keys(values) as (keyof T)[];
    for (const key of keys) this.set(key, values[key] as T[keyof T], true);
    for (const key of keys) this.onChanged(key, false);
    this.onAnyChanged();
  }

  /**
   * Recovered `set(key, value, silent = false, force = false)`. The gamepad
   * mapping passes `force` when an axis binding only changes its mode.
   */
  set<K extends keyof T>(key: K, value: T[K] | null | undefined, silent = false, force = false): void {
    // `t == null && e in this._defaults && (t = this._defaults[e])`
    const raw = ((value === null || value === undefined) && key in this.defaults ? this.defaults[key] : value) as T[K];
    if (!this.validate(key, raw)) return;
    // The comparison is against the value as given, before it is sanitised.
    if (this.value[key] === raw && !force) return;
    this.value[key] = this.sanitise(key, raw);
    if (!silent) this.onChanged(key);
  }

  /**
   * Recovered `remove(key, silent = true)`: the key is dropped and, only when
   * `silent` is false, its listeners and the "any" listeners run (the key's
   * listeners get `undefined`).
   */
  remove<K extends keyof T>(key: K, silent = true): void {
    delete (this.value as Record<string, unknown>)[key as string];
    if (!silent) this.onChanged(key);
  }

  /**
   * Write the group to `localStorage` now. The original's settings manager
   * does this from its "any" listener, and calls it by hand after a silent
   * `set` (`saveCurrentProgress`, `SettingsManager.a31845d6.js:34644-34648`).
   */
  persist(): void {
    this.write();
  }

  /** Recovered `resetToDefault()`: the defaults, with every listener notified. */
  reset(): void {
    this.load({}, true, true);
  }

  addListener(key: "any", listener: AnyListener<T>, suppressImmediate?: boolean): void;
  addListener<K extends keyof T>(key: K, listener: KeyListener<T, K>, suppressImmediate?: boolean): void;
  addListener(key: keyof T | "any", listener: (value: never) => void, suppressImmediate = false): void {
    let list = this.listeners.get(key);
    if (!list) {
      list = [];
      this.listeners.set(key, list);
    }
    list.push(listener);
    if (suppressImmediate) return;
    if (key === "any") (listener as unknown as AnyListener<T>)(this.value);
    else (listener as unknown as KeyListener<T, keyof T>)(this.value[key]);
  }

  removeListener(key: "any", listener: AnyListener<T>): void;
  removeListener<K extends keyof T>(key: K, listener: KeyListener<T, K>): void;
  removeListener(key: keyof T | "any", listener: (value: never) => void): void {
    const list = this.listeners.get(key);
    if (!list) return;
    const index = list.indexOf(listener);
    if (index >= 0) list.splice(index, 1);
  }

  /**
   * Recovered `onChanged(key, value, notifyAny = true)`: the key's listeners
   * get the value; the "any" listeners follow unless `notifyAny` is false.
   */
  onChanged<K extends keyof T>(key: K, notifyAny = true): void {
    for (const listener of this.listeners.get(key) ?? []) {
      (listener as unknown as KeyListener<T, keyof T>)(this.value[key]);
    }
    if (notifyAny) this.onAnyChanged();
  }

  /** Recovered `onAnyChanged()`: the "any" listeners get the whole group. */
  onAnyChanged(): void {
    for (const listener of this.listeners.get("any") ?? []) {
      (listener as unknown as AnyListener<T>)(this.value);
    }
    this.write();
  }

  /** Recovered `destroy()`. */
  destroy(): void {
    this.listeners.clear();
  }

  private write(): void {
    if (!this.storageKey) return;
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.value));
    } catch {
      // Storage is unavailable (private mode, quota): the value still lives in memory.
    }
  }
}
