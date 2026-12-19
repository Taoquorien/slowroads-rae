import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Prompt, Prompts } from "../src/ui/Prompts";
import { touchscreen } from "../src/config/LiveState";

/**
 * The prompt block of the recovered Svelte component (`nodes/3.da2ad8c8.js`
 * `:16870-17238`): one block per prompt, cross-faded over 500 ms, and nothing
 * left in the column once a block has faded out. A block that is replaced and
 * cleared again within its fade must still be removed: one left behind keeps
 * its place in the column and pushes the next prompt down.
 *
 * The tests run under Node, so the DOM is a small stand-in with the members
 * `Prompts` uses.
 */

class StubElement {
  className = "";
  innerHTML = "";
  parent: StubElement | null = null;
  readonly children: StubElement[] = [];
  readonly classes = new Set<string>();
  readonly classList = {
    add: (name: string): void => void this.classes.add(name),
    remove: (name: string): void => void this.classes.delete(name),
  };

  constructor(readonly tag: string) {}

  appendChild(child: StubElement): StubElement {
    child.parent = this;
    this.children.push(child);
    return child;
  }

  remove(): void {
    const index = this.parent?.children.indexOf(this) ?? -1;
    if (index >= 0) this.parent?.children.splice(index, 1);
    this.parent = null;
  }
}

const globals = globalThis as unknown as {
  document?: unknown;
  window?: unknown;
  requestAnimationFrame?: unknown;
};

let parent: StubElement;
let prompts: Prompts;

/** The blocks currently in the prompt column. */
const blocks = (): StubElement[] => prompts.root.children as unknown as StubElement[];

beforeEach(() => {
  vi.useFakeTimers();
  globals.document = { createElement: (tag: string) => new StubElement(tag) };
  globals.window = globalThis;
  globals.requestAnimationFrame = (callback: () => void) => {
    callback();
    return 0;
  };
  touchscreen.set(false);
  parent = new StubElement("div");
  prompts = new Prompts(parent as unknown as HTMLElement);
});

afterEach(() => {
  prompts.destroy();
  touchscreen.set(false);
  vi.useRealTimers();
  delete globals.document;
  delete globals.window;
  delete globals.requestAnimationFrame;
});

describe("prompt block", () => {
  it("draws one faded-in block per prompt", () => {
    expect(parent.children).toEqual([prompts.root]);
    expect(blocks()).toHaveLength(0);

    prompts.set(Prompt.Reset);
    expect(blocks()).toHaveLength(1);
    expect(blocks()[0]!.innerHTML).toContain("Return to the road");
    expect(blocks()[0]!.classes.has("prompt-visible")).toBe(true);

    prompts.set(Prompt.None);
    expect(blocks()[0]!.classes.has("prompt-visible")).toBe(false);
    vi.advanceTimersByTime(500);
    expect(blocks()).toHaveLength(0);
  });

  it("leaves no block behind when a prompt is replaced and cleared within its fade", () => {
    prompts.set(Prompt.Intro);
    prompts.set(Prompt.Reset);
    prompts.set(Prompt.None);
    vi.advanceTimersByTime(500);
    expect(blocks()).toHaveLength(0);
  });

  it("keeps the next prompt in the first place when prompts change quickly", () => {
    prompts.set(Prompt.Intro);
    prompts.set(Prompt.Reset);
    prompts.set(Prompt.None);
    prompts.set(Prompt.Reset);
    vi.advanceTimersByTime(600);
    expect(blocks()).toHaveLength(1);
    expect(blocks()[0]!.innerHTML).toContain("Return to the road");
    expect(blocks()[0]!.classes.has("prompt-visible")).toBe(true);
  });

  it("does not fade in a block that has already been replaced", () => {
    let pending: (() => void) | null = null;
    globals.requestAnimationFrame = (callback: () => void) => {
      pending = callback;
      return 0;
    };
    prompts.set(Prompt.Reset);
    prompts.set(Prompt.None);
    (pending as (() => void) | null)?.();
    expect(blocks()[0]!.classes.has("prompt-visible")).toBe(false);
  });

  it("clears a timed prompt unless another has taken its place", () => {
    prompts.show(Prompt.Boost, 3000);
    expect(prompts.value).toBe(Prompt.Boost);
    vi.advanceTimersByTime(3000);
    expect(prompts.value).toBe(Prompt.None);
    vi.advanceTimersByTime(500);
    expect(blocks()).toHaveLength(0);

    prompts.show(Prompt.Boost, 3000);
    prompts.set(Prompt.Reset);
    vi.advanceTimersByTime(3000);
    expect(prompts.value).toBe(Prompt.Reset);
    vi.advanceTimersByTime(500);
    expect(blocks()).toHaveLength(1);
    expect(blocks()[0]!.innerHTML).toContain("Return to the road");
  });

  it("does not draw the key prompts while the on-screen controls are in use", () => {
    touchscreen.set(true);
    prompts.set(Prompt.Reset);
    expect(blocks()).toHaveLength(0);

    prompts.set(Prompt.UTurn);
    expect(blocks()).toHaveLength(1);
    expect(blocks()[0]!.innerHTML).toContain("ico_uturn.svg");

    // The icons are not wrapped in that condition: they are left as they are.
    touchscreen.set(false);
    expect(blocks()).toHaveLength(1);

    prompts.set(Prompt.Reset);
    expect(blocks()).toHaveLength(2);
    vi.advanceTimersByTime(500);
    expect(blocks()).toHaveLength(1);
    expect(blocks()[0]!.innerHTML).toContain("Return to the road");
  });

  it("detaches on destroy", () => {
    touchscreen.set(true);
    prompts.set(Prompt.Reset);
    prompts.destroy();
    expect(parent.children).toHaveLength(0);
    // The store no longer reaches the block, so the key prompt is not drawn.
    touchscreen.set(false);
    expect(blocks()).toHaveLength(0);
  });
});
