/**
 * The two small observable stores the original keeps its live UI state in.
 *
 * - `ScalarStore` is `oc` / `fe` (`conifers.26f84295.js:24795-24836`): one
 *   value; a listener is called as soon as it is added and with the new value
 *   on every change; setting the value it already holds does nothing.
 * - `TinyStore` is `yd` / `Sd` (`DevMidlineGenerator.7013ef99.js:4780-4835`):
 *   an object of keys. A key's listeners get the value, "any" listeners get
 *   the key, unknown keys and unchanged values are ignored, and a truthy third
 *   argument to `addListener` suppresses the immediate call.
 *
 * Neither has the validating store's rules or copy-on-read: the settings
 * groups live in `SettingsStore`.
 */

/** Recovered `oc`. */
export class ScalarStore<T> {
  value: T;
  private readonly default: T;
  private readonly storageKey: string | null;
  private readonly listeners: Array<(value: T) => void> = [];

  constructor(value: T, storageKey: string | null = null) {
    this.value = value;
    this.default = value;
    this.storageKey = storageKey;
    if (storageKey && localStorage.getItem(storageKey)) {
      try {
        const stored: unknown = JSON.parse(localStorage.getItem(storageKey) as string);
        if (typeof stored === "object" && stored !== null) this.value = { ...(value as object), ...stored } as T;
      } catch {
        console.warn("Failed to load saved value for ", storageKey);
      }
    }
  }

  /** `reset()`: back to the value the store was created with. */
  reset(): void {
    this.set(JSON.parse(JSON.stringify(this.default)) as T);
  }

  set(value: T): void {
    if (this.value === value) return;
    this.value = value;
    for (const listener of this.listeners) listener(value);
    if (this.storageKey) localStorage.setItem(this.storageKey, JSON.stringify(this.value));
  }

  /** The listener is called at once with the current value. */
  addListener(listener: (value: T) => void): void {
    if (typeof listener !== "function" || this.listeners.includes(listener)) return;
    this.listeners.push(listener);
    listener(this.value);
  }

  removeListener(listener: (value: T) => void): void {
    const index = this.listeners.indexOf(listener);
    if (index >= 0) this.listeners.splice(index, 1);
  }
}

/** Recovered `yd`. */
export class TinyStore<T extends object> {
  readonly value: T;
  private readonly default: T;
  private readonly storageKey: string | null;
  private readonly listeners: Record<string, Array<(value: never) => void>> = { any: [] };

  constructor(defaults: T, storageKey: string | null = null) {
    this.default = JSON.parse(JSON.stringify(defaults)) as T;
    this.value = JSON.parse(JSON.stringify(defaults)) as T;
    this.storageKey = storageKey;
    if (storageKey && localStorage.getItem(storageKey)) {
      try {
        const stored = JSON.parse(localStorage.getItem(storageKey) as string) as Record<string, unknown>;
        for (const key of Object.keys(defaults)) {
          if (key in stored) (this.value as Record<string, unknown>)[key] = stored[key];
        }
      } catch {
        console.warn("Failed to load saved value for ", storageKey);
      }
    }
  }

  get<K extends keyof T>(key: K): T[K] {
    return this.value[key];
  }

  reset(): void {
    this.setMany(this.default);
  }

  setMany(values: Partial<T>): void {
    const keys = Object.keys(values) as (keyof T)[];
    for (const key of keys) this.set(key, values[key] as T[keyof T], true);
    for (const key of keys) this.onChanged(key, this.value[key]);
  }

  set<K extends keyof T>(key: K, value: T[K], silent = false): void {
    if (!(key in this.value) || this.value[key] === value) return;
    this.value[key] = value;
    if (!silent) this.onChanged(key, value);
    if (this.storageKey) localStorage.setItem(this.storageKey, JSON.stringify(this.value));
  }

  /** Key listeners get the value, "any" listeners get the key. */
  onChanged<K extends keyof T>(key: K, value: T[K]): void {
    for (const listener of this.listeners[key as string] ?? []) (listener as (value: T[K]) => void)(value);
    for (const listener of this.listeners.any ?? []) (listener as (key: K) => void)(key);
  }

  addListener(key: "any", listener: (key: keyof T) => void, suppressImmediate?: boolean): void;
  addListener<K extends keyof T>(key: K, listener: (value: T[K]) => void, suppressImmediate?: boolean): void;
  addListener(key: keyof T | "any", listener: (value: never) => void, suppressImmediate = false): void {
    if (typeof listener !== "function") return;
    const name = key as string;
    let list = this.listeners[name];
    if (!list) {
      list = [];
      this.listeners[name] = list;
    }
    list.push(listener);
    if (suppressImmediate) return;
    if (key === "any") (listener as (store: TinyStore<T>) => void)(this);
    else (listener as (value: T[keyof T]) => void)(this.value[key]);
  }

  removeListener(key: keyof T | "any", listener: (value: never) => void): void {
    const list = this.listeners[key as string];
    if (!list) return;
    const index = list.indexOf(listener);
    if (index >= 0) list.splice(index, 1);
  }
}
