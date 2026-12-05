import type { Action } from "./sim/actions";
import type { WorldOptions } from "./world/generate";

/**
 * Saves store inputs, not state: seed + options + action log.
 * Loading = replay. Tiny, shareable, and doubles as a replay/desync check.
 *
 * Bump SAVE_VERSION when the format changes and add a migration step below.
 * Note: a change to game rules also changes what a replay produces. When rules change in a
 * way that breaks old runs, bump RULES_VERSION. Old saves then either migrate or are rejected.
 */
export const SAVE_VERSION = 1;
export const RULES_VERSION = 2; // v2: neighbours from Voronoi borders

export interface SaveV1 {
  version: 1;
  rules: number;
  seed: string;
  options: WorldOptions;
  actions: Action[];
}

export type Save = SaveV1;

export class SaveError extends Error {}

export function createSave(seed: string, options: WorldOptions, actions: Action[]): Save {
  return { version: SAVE_VERSION, rules: RULES_VERSION, seed, options, actions };
}

/** Parse and migrate any known save version to the current one. */
export function migrateSave(raw: unknown): Save {
  if (typeof raw !== "object" || raw === null || !("version" in raw)) throw new SaveError("not a save file");
  const save = raw as { version: number } & Record<string, unknown>;

  // Chain migrations here as the format evolves, e.g.:
  // if (save.version === 1) save = migrateV1toV2(save);

  if (save.version !== SAVE_VERSION) throw new SaveError(`unsupported save version ${save.version}`);
  const s = save as unknown as Save;
  if (s.rules !== RULES_VERSION) throw new SaveError(`save made with rules v${s.rules}, game is v${RULES_VERSION}`);
  if (typeof s.seed !== "string" || !Array.isArray(s.actions)) throw new SaveError("corrupt save");
  return s;
}
