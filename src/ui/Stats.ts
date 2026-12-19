/**
 * The debug overlay: the `stats.js` revision 16 widget (`Ls`, exported as
 * `qd`; `nodes/3.da2ad8c8.js:1159-1262`).
 *
 * The game creates one, appends its `dom` to the end of the document body
 * (6491-6494), hides it unless `showDebug` is on (6495-6497) and ticks it once
 * per frame while it is on (6690). `begin` is never called by the game, so the
 * MS panel shows the time between two ticks. A click on the box switches to
 * the next panel: FPS, MS and, where `performance.memory` exists, MB.
 */

/** Chrome's non-standard heap reading; the MB panel exists only where it does. */
interface PerformanceMemory {
  usedJSHeapSize: number;
  jsHeapSizeLimit: number;
}

function performanceMemory(): PerformanceMemory | undefined {
  return (performance as Performance & { memory?: PerformanceMemory }).memory;
}

export class StatsPanel {
  /** The panel's canvas, 80 × 48 CSS pixels. */
  readonly dom: HTMLCanvasElement;
  private readonly name: string;
  private readonly fg: string;
  private readonly bg: string;
  private readonly context: CanvasRenderingContext2D;
  private min = Infinity;
  private max = 0;
  /** The device pixel ratio the canvas was sized with. */
  private readonly ratio = Math.round(window.devicePixelRatio || 1);
  private readonly width = 80 * this.ratio;
  private readonly height = 48 * this.ratio;
  private readonly textX = 3 * this.ratio;
  private readonly textY = 2 * this.ratio;
  private readonly graphX = 3 * this.ratio;
  private readonly graphY = 15 * this.ratio;
  private readonly graphWidth = 74 * this.ratio;
  private readonly graphHeight = 30 * this.ratio;

  constructor(name: string, fg: string, bg: string) {
    this.name = name;
    this.fg = fg;
    this.bg = bg;
    const canvas = document.createElement("canvas");
    canvas.width = this.width;
    canvas.height = this.height;
    canvas.style.cssText = "width:80px;height:48px";
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Stats: no 2D canvas context");
    this.context = context;
    context.font = `bold ${9 * this.ratio}px Helvetica,Arial,sans-serif`;
    context.textBaseline = "top";
    context.fillStyle = bg;
    context.fillRect(0, 0, this.width, this.height);
    context.fillStyle = fg;
    context.fillText(name, this.textX, this.textY);
    context.fillRect(this.graphX, this.graphY, this.graphWidth, this.graphHeight);
    context.fillStyle = bg;
    context.globalAlpha = 0.9;
    context.fillRect(this.graphX, this.graphY, this.graphWidth, this.graphHeight);
    this.dom = canvas;
  }

  update(value: number, maxValue: number): void {
    const { context, ratio, width, graphX, graphY, graphWidth, graphHeight } = this;
    this.min = Math.min(this.min, value);
    this.max = Math.max(this.max, value);
    context.fillStyle = this.bg;
    context.globalAlpha = 1;
    context.fillRect(0, 0, width, graphY);
    context.fillStyle = this.fg;
    context.fillText(
      `${Math.round(value)} ${this.name} (${Math.round(this.min)}-${Math.round(this.max)})`,
      this.textX,
      this.textY,
    );
    // The graph scrolls one pixel to the left; the new column is drawn at the
    // right edge, and the bar's height is the value's share of `maxValue`.
    context.drawImage(this.dom, graphX + ratio, graphY, graphWidth - ratio, graphHeight, graphX, graphY, graphWidth - ratio, graphHeight);
    context.fillRect(graphX + graphWidth - ratio, graphY, ratio, graphHeight);
    context.fillStyle = this.bg;
    context.globalAlpha = 0.9;
    context.fillRect(graphX + graphWidth - ratio, graphY, ratio, Math.round((1 - value / maxValue) * graphHeight));
  }
}

export class Stats {
  static readonly REVISION = 16;
  /** The container: a fixed box at the top left; a click switches the panel. */
  readonly dom: HTMLDivElement;
  private mode = 0;
  private beginTime = performance.now();
  private fpsTime = this.beginTime;
  private frames = 0;
  private readonly fpsPanel: StatsPanel;
  private readonly msPanel: StatsPanel;
  private readonly mbPanel: StatsPanel | null;

  constructor() {
    const dom = document.createElement("div");
    dom.style.cssText = "position:fixed;top:0;left:0;cursor:pointer;opacity:0.9;z-index:10000";
    dom.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        this.showPanel(++this.mode % dom.children.length);
      },
      false,
    );
    this.dom = dom;
    this.fpsPanel = this.addPanel(new StatsPanel("FPS", "#0ff", "#002"));
    this.msPanel = this.addPanel(new StatsPanel("MS", "#0f0", "#020"));
    this.mbPanel = performanceMemory() ? this.addPanel(new StatsPanel("MB", "#f08", "#201")) : null;
    this.showPanel(0);
  }

  addPanel<T extends StatsPanel>(panel: T): T {
    this.dom.appendChild(panel.dom);
    return panel;
  }

  showPanel(id: number): void {
    for (let i = 0; i < this.dom.children.length; i++) {
      (this.dom.children[i] as HTMLElement).style.display = i === id ? "block" : "none";
    }
    this.mode = id;
  }

  begin(): void {
    this.beginTime = performance.now();
  }

  end(): number {
    this.frames++;
    const time = performance.now();
    this.msPanel.update(time - this.beginTime, 200);
    if (time >= this.fpsTime + 1000) {
      this.fpsPanel.update((this.frames * 1000) / (time - this.fpsTime), 100);
      this.fpsTime = time;
      this.frames = 0;
      const memory = performanceMemory();
      if (this.mbPanel && memory) {
        this.mbPanel.update(memory.usedJSHeapSize / 1048576, memory.jsHeapSizeLimit / 1048576);
      }
    }
    return time;
  }

  update(): void {
    this.beginTime = this.end();
  }
}
