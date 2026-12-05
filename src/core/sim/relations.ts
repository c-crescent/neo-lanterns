import type { FactionId, GameState } from "../types";

export const relKey = (a: FactionId, b: FactionId) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function getRelation(s: GameState, a: FactionId, b: FactionId): number {
  return a === b ? 100 : (s.relations[relKey(a, b)] ?? 0);
}

export function shiftRelation(s: GameState, a: FactionId, b: FactionId, delta: number) {
  if (a === b) return;
  const k = relKey(a, b);
  s.relations[k] = Math.max(-100, Math.min(100, (s.relations[k] ?? 0) + delta));
}

export const isHostile = (s: GameState, a: FactionId, b: FactionId) => getRelation(s, a, b) < -25;
