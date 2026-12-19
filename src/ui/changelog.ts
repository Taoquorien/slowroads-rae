import { compareVersions } from "../config/Version";
import { CHANGELOG } from "./changelogData";
import type { ChangelogEntry } from "./changelogData";

/** `n` (`nodes/3.da2ad8c8.js:8140-8145`): at most this many quick changes are listed. */
const MAX_QUICK_CHANGES = 12;

/**
 * `Ri` (`Td`, `DevMidlineGenerator.7013ef99.js:5370`): the version in storage
 * is older than the current one.
 */
export function isNewVersion(stored: string | null, current: string): boolean {
  return stored !== null && compareVersions(current, stored) > 0;
}

/**
 * `n` (`nodes/3.da2ad8c8.js:8139-8145`): the quick changes of the versions
 * newer than the stored one, newest first.
 *
 * `Xs` is `Jp` (`DevMidlineGenerator.7013ef99.js:5247`), the stored version or
 * the current one when there is none, so nothing is listed on a first visit.
 * The list stops at the first version that is not newer. A version contributes
 * when the stored version is in the same minor series, which the original tests
 * by the third character (`Xs[2] == Jt[2]`, "4" against "4" in "2.4.2"), or
 * when its own fifth character is a zero (`E.version[4] == 0`, a patch of 0),
 * which lets 2.4.0, 2.3.0, 2.2.0, 2.1.0 and 2.0.0 contribute from any series.
 */
export function quickChangesSince(
  stored: string | null,
  current: string,
  entries: ChangelogEntry[] = CHANGELOG,
): string[] {
  const shown = stored ?? current;
  const sameMinor = isNewVersion(stored, current) && shown[2] === current[2];
  const changes: string[] = [];
  for (const entry of entries) {
    if (compareVersions(entry.version, shown) <= 0) break;
    if (entry.quickChanges && (entry.version[4] === "0" || sameMinor)) {
      changes.push(...entry.quickChanges);
    }
  }
  return changes.length > MAX_QUICK_CHANGES ? changes.slice(0, MAX_QUICK_CHANGES) : changes;
}
