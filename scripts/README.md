# Scripts

Drivers used to study the original and to compare it with the reconstruction.
They are development tools, not part of the game. Run them from the repository
root.

## What they need

- **A Chrome driver.** `playwright-core` is not a dependency of this project.
  Set `PLAYWRIGHT_CORE` to its package directory, or install it in the project.
  The drivers launch the installed Google Chrome.
- **The original's files**, for the analysis drivers and for every `orig` run.
  They are not in this repository; set `SLOWROADS_ORIGINALS` to the directory
  that holds `reverse-engineering/` and the other archive folders (default:
  `../slowroads-rae-originals`).
- **A running build.** The comparison drivers take `<orig|port>` as their first
  argument and open http://127.0.0.1:8791 (the original's offline copy) or
  http://127.0.0.1:5173 (this project's dev server).

## Analysis of the original

| Script | What it does |
| --- | --- |
| `probe-live.mjs` | opens the live site in an already-running Chrome (CDP) and records what it loads |
| `fetch-sourcemaps.mjs` | captures the live bundles and probes for source maps |
| `run-recovery.mjs` | runs the Wakaru bundle-recovery experiments (`WAKARU_BIN`, or `wakaru` on the PATH) |
| `inventory-recovered.mjs` | inventories the recovered modules: imports, exports, classes, functions |
| `extract-scene-config.mjs` | converts the literal parts of the recovered scene configuration to JSON |
| `capture-original-offline.mjs` | captures reference frames from the offline copy of the original |
| `probe-original-uniforms.mjs` | reads the shader uniform values the original uploads at run time |

## Comparison with the reconstruction

| Script | What it does |
| --- | --- |
| `validate-reconstruction.mjs` | drives the reconstruction and records evidence |
| `validate-matched-captures.mjs` | matched captures of both builds for a scenario |
| `validate-drive-speed.mjs` | HUD speed and distance while `W` is held, then coasting |
| `validate-drive-styles.mjs` | drive curve towards the top-speed cap on any share code |

`probe-live.mjs`, `capture-original-offline.mjs` and `validate-reconstruction.mjs`
write their output to `validation/`, which is not tracked.
