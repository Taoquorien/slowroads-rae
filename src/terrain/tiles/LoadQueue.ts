/**
 * Load queue — the recovered job scheduler `bd` (`Ya` / `V`,
 * `DevMidlineGenerator.7013ef99.js:4581-4779`).
 *
 * The original streams every generated asset (terrain tiles, chunks, road
 * mesh, walls, signs) through one queue with three lanes:
 *
 * - `urgent`: blocking jobs that must finish before the scene is shown;
 * - `priority`: blocking jobs that must finish before the load screen ends;
 * - `queue`: background jobs, FIFO, run within a per-frame time budget.
 *
 * A job's `load()` returns `true` when it is finished (it is then removed),
 * `false` while it still has work (it stays at the head of its lane and is
 * called again), or `null` to yield to the back of the background queue.
 * `updateInitialise` drains the blocking lanes; `updateLive` then streams the
 * background lane. The scene stays in its load update until the background
 * lane has been empty once (`noneQueued`); only then does it set `distribute`
 * and start generating.
 */
import { debugLog } from "../../config/DebugLog";

export type JobLoad = () => boolean | null;

interface Job {
  load: JobLoad;
  /** Midline index by which the job should have finished. */
  deadline: number;
  label: string;
  stage: string;
  /** Recovered `didPrint`: the job's deadline warning has been logged. */
  didPrint?: boolean;
}

const SMOOTHING = 0.033;
const SMOOTHING_KEEP = 1 - SMOOTHING;

export class LoadQueue {
  private readonly urgent: Job[] = [];
  private readonly priority: Job[] = [];
  private readonly queue: Job[] = [];
  /**
   * The background lane has been empty at least once since the last job was
   * added. The scene's load update waits for this before it goes live.
   */
  noneQueued = true;
  /** When true, jobs past their deadline may overrun the normal budget. */
  distribute = false;
  private smoothDT = 16;
  private smoothMaxTime = 3;
  private maxMaxTime = 6;
  private maxUrgent = 0;
  private maxPriority = 0;
  /** `startTime` / `curTime`: the millisecond clock of the current lane slice. */
  private startTime = 0;
  private curTime = 0;
  /** Recovered `resetTime`: the ticker time the queue was last reset at ("LoadQueue: Initialised in …"). */
  private resetTime = 0;
  /** Recovered `backedUp`: the background lane has been logged as backed up. */
  private backedUp = false;
  /** A job asked for the current frame's lane slice to end after it returned (`yieldFrame`). */
  private frameYield = false;
  /**
   * Recovered `v.tail.i`: the midline tail a job added without a deadline
   * defaults to. The active world points this at its road's tail.
   */
  midlineTail: () => number = () => 0;
  /** Fraction of the blocking work finished so far (`zi`, for the load screen). */
  latestProg = 0;
  /** `Ws`: the stage of the first blocking job still to run. */
  stage = "";
  hasInit = false;

  /** `Ei.priority.length`: the debug panel's `priority jobs`. */
  get priorityLength(): number {
    return this.priority.length;
  }

  /** `Ei.queue.length`: the debug panel's `jobs`. */
  get queueLength(): number {
    return this.queue.length;
  }

  get pending(): number {
    return this.urgent.length + this.priority.length + this.queue.length;
  }

  clear(): void {
    this.urgent.length = 0;
    this.priority.length = 0;
    this.queue.length = 0;
    this.noneQueued = true;
  }

  /**
   * Recovered `reset()`: a new load starts. `appTime` is the ticker's
   * `appTime` (`mt.appTime`); the "Initialised in" log measures from it.
   */
  reset(appTime = 0): void {
    this.resetTime = appTime;
    this.clear();
    this.hasInit = false;
    this.backedUp = false;
    this.latestProg = 0;
    this.stage = "";
    this.maxUrgent = 0;
    this.maxPriority = 0;
  }

  /** Recovered `addJob(load, deadline, label, stage, blocking, urgent)`; the deadline defaults to `v.tail.i`. */
  addJob(load: JobLoad, deadline = this.midlineTail(), label = "", stage = "", blocking = false, urgent = false): void {
    const job: Job = { load, deadline, label, stage };
    if (blocking) {
      if (urgent) {
        this.urgent.push(job);
        this.maxUrgent = Math.max(this.urgent.length, this.maxUrgent);
      } else {
        this.priority.push(job);
        this.maxPriority = Math.max(this.priority.length, this.maxPriority);
      }
    } else {
      this.queue.push(job);
    }
    this.noneQueued = false;
    if (this.hasInit) {
      if (this.queue.length > 30) {
        if (!this.backedUp) {
          debugLog.add("LOAD: Queue is backed up: " + this.queue.length);
          this.backedUp = true;
        }
      } else if (this.backedUp && this.queue.length < 21) {
        debugLog.add("LOAD: Queue clearing: " + this.queue.length);
        this.backedUp = false;
      }
    }
  }

  /**
   * Ends the current frame's lane slice after the running job returns.
   *
   * The original has no such call: there the slice ends when the frame budget
   * runs out, so how many steps the job behind the terrain's init gets in that
   * same frame depends on how long the init took. The terrain pins that
   * boundary (see `TileTerrain.init`) so the order-dependent generation
   * streams are consumed in the same order on every load.
   */
  yieldFrame(): void {
    this.frameYield = true;
  }

  /**
   * Recovered `updateInitialise(frameMs, appTime)`: drain the blocking lanes
   * within `frameMs` milliseconds. Returns true once both are empty (the scene
   * is ready); the original swaps its own `update` to `updateLive` there.
   */
  updateInitialise(frameMs: number, appTime = 0): boolean {
    const maxTime = frameMs > 17 ? 17 : frameMs;
    this.maxMaxTime = maxTime * 2;
    this.curTime = 0;
    this.frameYield = false;
    if (this.urgent.length) {
      this.startTime = Date.now();
      do {
        if (this.urgent[0]!.load()) this.urgent.shift();
      } while (this.urgent.length && !this.frameYield && Date.now() - this.startTime < maxTime);
      if (this.urgent.length) this.stage = this.urgent[0]!.stage;
    } else if (this.priority.length) {
      this.startTime = Date.now();
      do {
        if (this.priority[0]!.load()) this.priority.shift();
      } while (this.priority.length && !this.frameYield && Date.now() - this.startTime < maxTime);
      this.stage = this.priority.length ? this.priority[0]!.stage : "Rendering";
    } else {
      debugLog.add("LoadQueue: Initialised in " + (appTime - this.resetTime).toFixed(3));
      this.hasInit = true;
      this.latestProg = 1;
      return true;
    }
    this.maxUrgent = Math.max(this.urgent.length, this.maxUrgent);
    this.maxPriority = Math.max(this.priority.length, this.maxPriority);
    if (this.maxUrgent + this.maxPriority > 0) {
      this.latestProg = Math.max(
        this.latestProg,
        1 - (this.urgent.length + this.priority.length) / (this.maxUrgent + this.maxPriority),
      );
    }
    return false;
  }

  /** Recovered `updateLive(dtMs, vehicleIndex)`. */
  updateLive(dtMs: number, vehicleIndex: number): void {
    if (this.noneQueued) return;
    this.smoothDT = dtMs * SMOOTHING + this.smoothDT * SMOOTHING_KEEP;
    if (this.smoothDT > 100) this.smoothDT = 100;
    let maxTime: number;
    if (this.distribute) {
      const n = this.queue.length;
      maxTime = n < 2 ? this.smoothDT / 5 : n < 4 ? this.smoothDT / 4 : n < 7 ? this.smoothDT / 3 : n < 18 ? this.smoothDT / 2 : n < 30 ? this.smoothDT * 0.75 : this.smoothDT;
    } else {
      maxTime = this.smoothDT / 2;
      // The original assigns `smoothMaxTime` directly here, so the budget of
      // the first frames is not held back by the initial 3 ms.
      this.smoothMaxTime = maxTime;
    }
    if (maxTime < 1) maxTime = 1;
    this.smoothMaxTime = maxTime * SMOOTHING + this.smoothMaxTime * SMOOTHING_KEEP;
    this.maxMaxTime = this.smoothMaxTime * 2;
    this.curTime = 0;

    if (this.urgent.length) {
      this.startTime = Date.now();
      do {
        if (this.urgent[0]!.load()) this.urgent.shift();
      } while (this.urgent.length && Date.now() - this.startTime < this.smoothMaxTime);
    } else if (this.priority.length) {
      this.startTime = Date.now();
      do {
        if (this.priority[0]!.load()) this.priority.shift();
      } while (this.priority.length && Date.now() - this.startTime < this.smoothMaxTime);
    } else if (this.queue.length) {
      this.startTime = Date.now();
      let testTimer = 0;
      do {
        const head = this.queue[0]!;
        if (
          this.distribute &&
          head.deadline <= vehicleIndex &&
          this.curTime < this.maxMaxTime &&
          !head.didPrint
        ) {
          head.didPrint = true;
          debugLog.add("LOAD QUEUE: Job exceeded deadline: " + head.label + ", " + head.deadline + " @ " + vehicleIndex);
        }
        const result = head.load();
        if (result === true) {
          if (this.curTime > this.maxMaxTime) {
            console.warn("LOAD QUEUE: Overran with process", head.label, "by", this.curTime - this.maxMaxTime, testTimer);
          }
          testTimer = 0;
          this.queue.shift();
        } else if (result === null) {
          this.queue.push(this.queue.shift()!);
        }
        testTimer++;
        this.curTime = Date.now() - this.startTime;
      } while (
        this.queue.length &&
        (this.curTime < this.smoothMaxTime ||
          (this.distribute && this.queue[0]!.deadline <= vehicleIndex && this.curTime < this.maxMaxTime))
      );
    } else {
      this.noneQueued = true;
    }
  }
}
