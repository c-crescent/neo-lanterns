import { clone } from "../clone";
import type { DistrictId, GameState } from "../types";
import { generateWorld, type WorldOptions } from "../world/generate";
import { tick } from "./tick";

/**
 * Every player input is an Action. The game is fully defined by
 * (seed, options, actions[]), which is what gets saved and replayed.
 */
export type Action = { type: "end-turn" } | { type: "push-influence"; district: DistrictId };

export const PUSH_COST = 20;
export const PUSH_AMOUNT = 15;

export class InvalidActionError extends Error {}

export function playerFactionId(s: GameState): string {
  const id = Object.keys(s.factions)
    .sort()
    .find((fid) => s.factions[fid]!.isPlayer);
  if (!id) throw new Error("no player faction");
  return id;
}

/** Returns a reason the action is invalid, or null if it can be applied. */
export function validate(s: GameState, a: Action): string | null {
  switch (a.type) {
    case "end-turn":
      return null;
    case "push-influence": {
      const d = s.districts[a.district];
      if (!d) return "unknown district";
      const me = playerFactionId(s);
      if (s.factions[me]!.credits < PUSH_COST) return "not enough credits";
      const reachable = d.owner === me || d.neighbors.some((n) => s.districts[n]!.owner === me);
      return reachable ? null : "district not adjacent to your turf";
    }
  }
}

/** Pure: apply one action. Throws InvalidActionError on illegal input. */
export function step(prev: GameState, a: Action): GameState {
  const err = validate(prev, a);
  if (err) throw new InvalidActionError(err);
  if (a.type === "end-turn") return tick(prev);

  const s = clone(prev);
  const me = playerFactionId(s);
  const d = s.districts[a.district]!;
  s.factions[me]!.credits -= PUSH_COST;
  d.influence[me] = Math.min(100, (d.influence[me] ?? 0) + PUSH_AMOUNT);
  s.log.push({ turn: s.turn, text: `You push influence into ${d.name}.` });
  return s;
}

export function replay(seed: string, actions: readonly Action[], opts?: WorldOptions): GameState {
  return actions.reduce(step, generateWorld(seed, opts));
}
