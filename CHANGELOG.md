# Neo Lanterns Changelog

All notable changes to this project are documented here.
Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- New map UI (the old one was removed): circuit-board district backgrounds in black / gold / red, one pattern accent and a seal per trait. All colours are `--nl-*` tokens in `src/ui/theme.css`.
- Three district traits: `plaza` (corporate), `highrise` (wealthy elites) and `industrial`. They have no gameplay effect yet.
- A circular city centre district (`d0`, `District.circle`) in the middle of every map. It is never a starting home, and its trait table (`CENTER_TRAITS` in `generate.ts`) is ready to be weighted.

### Removed

- All game logic except map generation, to be rebuilt from scratch: the tick and simulation, actions, factions and relations, mercenaries, the event log, and saves/replay (`RULES_VERSION`). Districts no longer carry `owner`, `influence` or `income`. `generateWorld` now returns `{ seed, districts }`, so worlds for a given seed differ from before.

### Changed

- Default map size is 20 districts, including the centre (was 16). The layout now fills an odd grid with the 8 slots around the centre always used, so the other districts vary in size.
- The golden snapshot is updated for the new generation.

## [0.1.0-alpha] - 2026-12-05

First alpha. Territory simulation core with a minimal map UI.

### Added

- Seeded RNG with per-subsystem forks; every run is reproducible from its seed.
- World generation with a Voronoi district map; neighbours are cells sharing a border (rules v2).
- Basic tick: income, AI expansion, district ownership, diplomatic drift.
- Push-influence player action.
- Action log with replayable, versioned saves (`seed + options + action log`, `RULES_VERSION` 2).
- React UI with a city map view.
- Determinism test suite, ESLint/TypeScript checks and a CI workflow.

### Not yet implemented

Raid/defend/negotiate actions, mercenary contracts and missions, event deck, win/lose conditions. See `docs/GDD.md`.
