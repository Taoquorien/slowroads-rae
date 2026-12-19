# Documentation

How the reconstruction is put together, and how each subsystem behaves. The
reference notes cite the original's files by name and line; those files are
not in this repository.

## Project

| Doc | Subject |
| --- | --- |
| [architecture](architecture.md) | module layout, composition, state, UI, build and test |

## Reference — reconstructed subsystems

| Doc | Subject |
| --- | --- |
| [terrain](reference/terrain.md) | height field, fields and vegetation |
| [road-generation](reference/road-generation.md) | road generation and roadside objects |
| [streaming](reference/streaming.md) | streaming and the load scheduler |
| [vehicle](reference/vehicle.md) | vehicle, input and camera |
| [driftmas](reference/driftmas.md) | the Driftmas scene |
| [offworld](reference/offworld.md) | the Off-World scene |

## Other files

| File | Subject |
| --- | --- |
| [assets-manifest.sha256](assets-manifest.sha256) | the 264 asset files the game loads from `public/`, with their hashes |
