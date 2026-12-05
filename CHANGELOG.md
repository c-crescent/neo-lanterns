# Neo Lanterns Changelog

All notable changes to this project are documented here.
Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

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
