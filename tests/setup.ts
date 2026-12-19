/**
 * Node has no DOM `ProgressEvent`, and three's `FileLoader` builds one when it
 * reports the progress of a fetch. The bush sprite model is an embedded OBJ
 * that loads through `FileLoader`, so without this shim the loader's promise
 * rejects unhandled under the Node test environment. Browsers are unaffected.
 */
if (typeof globalThis.ProgressEvent === "undefined") {
  class NodeProgressEvent extends Event {
    readonly lengthComputable: boolean;
    readonly loaded: number;
    readonly total: number;
    constructor(type: string, init: { lengthComputable?: boolean; loaded?: number; total?: number } = {}) {
      super(type);
      this.lengthComputable = init.lengthComputable ?? false;
      this.loaded = init.loaded ?? 0;
      this.total = init.total ?? 0;
    }
  }
  (globalThis as unknown as { ProgressEvent: unknown }).ProgressEvent = NodeProgressEvent;
}

/**
 * Node has no Web Storage, and the settings stores read and write
 * `localStorage` as soon as their modules load. This in-memory stand-in lets
 * the store-backed modules be imported under the Node test environment.
 */
if (typeof globalThis.localStorage === "undefined") {
  const data = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, String(value));
    },
  };
}
