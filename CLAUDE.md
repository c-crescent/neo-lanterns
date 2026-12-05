# Neo Lanterns

Single-player cyberpunk gang-war simulation in the browser. Focus: territory control, faction relations, mercenaries. Every run comes from a seed and can be replayed exactly.

## Layout

- `src/core`: all game rules. Pure TypeScript, no DOM, no I/O (enforced by `tsconfig.core.json`, which has no DOM types, and by ESLint rules).
- `src/ui`: React UI. It only renders core state.
- The core currently only generates the city (`generateWorld(seed, options)` -> `{ seed, districts }`). Game rules, saves and the simulation were removed to be rebuilt. Update the golden snapshot in the tests when generation changes on purpose.

## Determinism rules (do not break)

- Never use `Math.random()`, `Date.now()` or anything else that differs between runs in `src/core`. All randomness goes through `Rng`.
- Give each subsystem its own `rng.fork("label")` so one system's random calls can't change another's results.
- Loop over records in sorted-id order (`Object.keys(...).sort()`).
- Core functions are pure: they return new state and leave their input alone. State is plain JSON (tested for the world).
- `test/determinism.test.ts` must stay green.

## Commands

`npm install` · `npm run dev` · `npm test` · `npm run typecheck` · `npm run lint`
