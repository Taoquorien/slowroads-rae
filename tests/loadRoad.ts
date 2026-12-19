import type { RoadPath } from "../src/road/RoadPath";

/**
 * The original generates the midline in a stepwise `load()` job driven by the
 * load queue (`DA.load`, `DevMidlineGenerator.7013ef99.js:22535-22576`). The
 * tests build the same road synchronously by driving that job to completion.
 */
export function loaded<T extends RoadPath>(road: T): T {
  let guard = 0;
  while (!road.load()) {
    if (++guard > 200000) throw new Error("Road load did not finish");
  }
  return road;
}
