/**
 * Version comparison recovered from the original
 * (`DevMidlineGenerator.7013ef99.js:5196-5245`).
 */

/** `Ii` (`DevMidlineGenerator.7013ef99.js:5238-5245`). */
export function parseIntSafe(value: string | undefined): number {
  if (!value) return 0;
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** `qo` (`DevMidlineGenerator.7013ef99.js:5196-5218`): the comparable parts of a version string. */
export function versionKey(version: string): number {
  let core = version;
  let suffix: string | null = null;
  if (version.indexOf("-") > 0) {
    const parts = version.split("-");
    core = parts[0] ?? version;
    suffix = parts[1] ?? null;
  }
  const numbers = core.split(".");
  let release = 10;
  let releaseVersion = 10;
  if (suffix) {
    const parts = suffix.split(".");
    const kind = parts[0];
    release = kind === "alpha" ? 0 : kind === "beta" ? 1 : 2;
    releaseVersion = parseIntSafe(parts[1]);
  }
  return (
    parseIntSafe(numbers[0]) * 1e5 +
    parseIntSafe(numbers[1]) * 1e4 +
    parseIntSafe(numbers[2]) * 1e3 +
    release * 10 +
    releaseVersion
  );
}

/** `Ds` (`DevMidlineGenerator.7013ef99.js:5219-5236`): 1 when `a` is newer than `b`. */
export function compareVersions(a: string, b: string): number {
  if (a === b) return 0;
  if (!b) return 1;
  return versionKey(a) > versionKey(b) ? 1 : -1;
}
