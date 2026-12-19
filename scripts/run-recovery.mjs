#!/usr/bin/env node
// Phase 2: run the three bundle-recovery experiments with the local Wakaru CLI.
// Recovered output is treated as untrusted data and is never executed.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(process.env.SLOWROADS_ORIGINALS || "../slowroads-rae-originals", "reverse-engineering");
const BUNDLES = path.join(ROOT, "original/bundles-link");
const OUT = path.join(ROOT, "recovered");
// The Wakaru CLI is not a dependency of this project: set WAKARU_BIN to its
// executable, or have `wakaru` on the PATH (for example through `npx wakaru`).
const WAKARU = process.env.WAKARU_BIN || "wakaru";

const experiments = [
  { id: "structural-standard", unpack: "strict", level: "standard", provenance: true },
  { id: "heuristic-standard", unpack: "auto", level: "standard", provenance: false },
  { id: "structural-aggressive", unpack: "strict", level: "aggressive", provenance: false },
];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (p.endsWith(".js")) out.push(p);
  }
  return out;
}

const files = walk(BUNDLES).sort();
const version = spawnSync(WAKARU, ["--version"], { encoding: "utf8" }).stdout?.trim();
const summary = { wakaru: version, startedAt: new Date().toISOString(), experiments: [] };

for (const exp of experiments) {
  const expRoot = path.join(OUT, exp.id);
  fs.mkdirSync(expRoot, { recursive: true });
  const report = { experiment: exp, files: [], totals: { files: 0, modules: 0, decompiled: 0, failed: 0, warnings: 0, bytes: 0 } };
  for (const file of files) {
    const rel = path.relative(BUNDLES, file).replace(/\.js$/, "");
    const outDir = path.join(expRoot, rel);
    fs.mkdirSync(outDir, { recursive: true });
    const args = [file, `--unpack=${exp.unpack}`, "--level", exp.level, "-o", outDir, "--force", "--json"];
    if (exp.provenance) args.push("--provenance");
    const run = spawnSync(WAKARU, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const entry = {
      file: path.relative(BUNDLES, file),
      status: run.status,
      stderr: (run.stderr || "").slice(0, 2000),
    };
    try {
      const json = JSON.parse((run.stdout || "").trim().split("\n").pop());
      entry.formats = json.detected_formats;
      entry.safety = json.safety;
      entry.modules = json.total ?? json.modules?.length ?? 0;
      entry.decompiled = (json.modules || []).filter((m) => m.status === "decompiled").length;
      entry.failed = json.failed ?? 0;
      entry.warnings = json.warnings?.length ?? 0;
      entry.warningText = (json.warnings || []).slice(0, 10);
      entry.moduleFiles = (json.modules || []).map((m) => m.filename);
    } catch (e) {
      entry.parseError = String(e);
      entry.stdout = (run.stdout || "").slice(0, 2000);
    }
    let bytes = 0;
    for (const f of walk(outDir)) bytes += fs.statSync(f).size;
    entry.outputBytes = bytes;
    report.files.push(entry);
    report.totals.files++;
    report.totals.modules += entry.modules || 0;
    report.totals.decompiled += entry.decompiled || 0;
    report.totals.failed += entry.failed || 0;
    report.totals.warnings += entry.warnings || 0;
    report.totals.bytes += bytes;
  }
  fs.writeFileSync(path.join(expRoot, "recovery-report.json"), JSON.stringify(report, null, 2));
  summary.experiments.push({ id: exp.id, ...report.totals, failedFiles: report.files.filter((f) => f.status !== 0).length });
}

summary.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(OUT, "recovery-summary.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
