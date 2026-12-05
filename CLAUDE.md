# Neo Lanterns

Single-player cyberpunk gang-war simulation in the browser. Focus: territory control, faction relations, mercenaries. Every run comes from a seed and can be replayed exactly.

## Layout

- `src/core`: all game rules. Pure TypeScript, no DOM, no I/O (enforced by `tsconfig.core.json`, which has no DOM types, and by ESLint rules).
- `src/ui`: React UI. It only renders state and sends `Action`s to `step()`.
- Saves store `seed + options + action log`; loading replays them (`src/core/save.ts`). Bump `RULES_VERSION` and the golden snapshot in the tests when a rule change alters replays on purpose.

## Determinism rules (do not break)

- Never use `Math.random()`, `Date.now()` or anything else that differs between runs in `src/core`. All randomness goes through `Rng`.
- Give each subsystem its own `rng.fork("label")` so one system's random calls can't change another's results.
- Loop over records in sorted-id order (`Object.keys(...).sort()`).
- `tick(state)` is pure: it returns a new state and leaves its input alone. RNG state lives in `GameState.rng`, so saves are plain JSON.
- `test/determinism.test.ts` must stay green.

## Commands

`npm install` · `npm run dev` · `npm test` · `npm run typecheck` · `npm run lint`
