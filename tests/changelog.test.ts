import { describe, expect, it } from "vitest";
import { compareVersions, versionKey } from "../src/config/Version";
import { isNewVersion, quickChangesSince } from "../src/ui/changelog";
import { CHANGELOG } from "../src/ui/changelogData";
import type { ChangelogEntry } from "../src/ui/changelogData";

/**
 * The splash's version logic, recovered from `DevMidlineGenerator.7013ef99.js`
 * (`qo`, `Ds`, `Td`) and `nodes/3.da2ad8c8.js:8139-8145` (`n`).
 */

const CURRENT = "2.4.2";

function entry(version: string, quickChanges: string[]): ChangelogEntry {
  return { version, date: "", permalink: "", quickChanges, changes: [] };
}

describe("version comparison", () => {
  it("orders versions by major, minor, patch and release", () => {
    expect(compareVersions("2.4.2", "2.4.1")).toBe(1);
    expect(compareVersions("2.4.1", "2.4.2")).toBe(-1);
    expect(compareVersions("2.4.2", "2.4.2")).toBe(0);
    expect(compareVersions("2.10.0", "2.9.9")).toBe(1);
    expect(compareVersions("3.0.0", "2.9.9")).toBe(1);
    expect(compareVersions("2.4.2", "")).toBe(1);
  });

  it("weighs the parts as the original does, so a part above 9 overflows", () => {
    // The original's key is major * 1e5 + minor * 1e4 + patch * 1e3, so a
    // minor of 99 (990,000) outweighs a major step, and 2.99.99 reads as newer
    // than 3.0.0.  The port keeps that arithmetic.
    expect(versionKey("2.99.99")).toBeGreaterThan(versionKey("3.0.0"));
    expect(compareVersions("3.0.0", "2.99.99")).toBe(-1);
  });

  it("sorts a release above its pre-releases", () => {
    expect(versionKey("2.4.2")).toBeGreaterThan(versionKey("2.4.2-beta.3"));
    expect(versionKey("2.4.2-beta.3")).toBeGreaterThan(versionKey("2.4.2-beta.2"));
    expect(versionKey("2.4.2-beta.2")).toBeGreaterThan(versionKey("2.4.2-alpha.9"));
  });

  it("treats a missing stored version as current", () => {
    expect(isNewVersion(null, CURRENT)).toBe(false);
    expect(isNewVersion(CURRENT, CURRENT)).toBe(false);
    expect(isNewVersion("2.4.1", CURRENT)).toBe(true);
    expect(isNewVersion("2.5.0", CURRENT)).toBe(false);
  });
});

describe("quick changes", () => {
  const entries = [
    entry("2.4.2", ["d", "e"]),
    entry("2.4.1", ["c"]),
    entry("2.4.0", ["b"]),
    entry("2.3.3", ["a"]),
  ];

  it("lists nothing on a first visit", () => {
    expect(quickChangesSince(null, CURRENT, entries)).toEqual([]);
  });

  it("lists nothing when the stored version is current or newer", () => {
    expect(quickChangesSince(CURRENT, CURRENT, entries)).toEqual([]);
    expect(quickChangesSince("2.5.0", CURRENT, entries)).toEqual([]);
  });

  it("lists the newer versions of the same minor series, newest first", () => {
    expect(quickChangesSince("2.4.0", CURRENT, entries)).toEqual(["d", "e", "c"]);
  });

  it("lists only the patch-zero versions across a minor series", () => {
    // The original tests the series by the third character (`Xs[2] == Jt[2]`:
    // "3" against "4") and lets a version with a zero as its fifth character
    // (a patch of 0) contribute whatever the series.
    expect(quickChangesSince("2.3.3", CURRENT, entries)).toEqual(["b"]);
    // 2.3.3 is newer than the stored 2.3.0, but it is in another series and its
    // patch is not 0, so it is not listed either.
    expect(quickChangesSince("2.3.0", CURRENT, entries)).toEqual(["b"]);
  });

  it("stops at the first version that is not newer", () => {
    const unordered = [entry("2.4.2", ["d"]), entry("2.3.0", ["c"]), entry("2.4.1", ["b"])];
    expect(quickChangesSince("2.3.5", CURRENT, unordered)).toEqual([]);
  });

  it("lists at most twelve changes", () => {
    const many = [
      entry("2.4.2", ["1", "2", "3", "4", "5", "6", "7", "8"]),
      entry("2.4.1", ["9", "10", "11", "12", "13"]),
    ];
    expect(quickChangesSince("2.4.0", CURRENT, many)).toEqual([
      "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12",
    ]);
  });

  it("uses the recovered list by default", () => {
    expect(quickChangesSince(null, CURRENT)).toEqual([]);
    expect(quickChangesSince("2.4.1", CURRENT)).toEqual(CHANGELOG[0]?.quickChanges);
    const acrossSeries = quickChangesSince("2.3.3", CURRENT);
    expect(acrossSeries).toEqual(CHANGELOG.find((item) => item.version === "2.4.0")?.quickChanges);
    expect(acrossSeries.length).toBeGreaterThan(0);
  });
});
