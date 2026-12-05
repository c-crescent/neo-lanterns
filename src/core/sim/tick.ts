import { clone } from "../clone";
import { Rng } from "../rng/rng";
import type { GameState } from "../types";
import { getRelation, isHostile, shiftRelation } from "./relations";

const OWN_THRESHOLD = 50;

/**
 * Advance one turn. Pure: returns a new state, input untouched.
 * Determinism rules: iterate in sorted-id order, use only `rng`.
 */
export function tick(prev: GameState): GameState {
  const s: GameState = clone(prev);
  const rng = new Rng(s.rng);
  s.turn += 1;

  const districtIds = Object.keys(s.districts).sort();
  const factionIds = Object.keys(s.factions).sort();

  // 1. Income
  for (const id of districtIds) {
    const d = s.districts[id]!;
    if (d.owner) s.factions[d.owner]!.credits += d.income;
  }

  // 2. AI expansion: each AI faction pushes influence into one adjacent district.
  for (const fid of factionIds) {
    const f = s.factions[fid]!;
    if (f.isPlayer) continue;
    const frontier = districtIds
      .filter((id) => s.districts[id]!.owner === fid)
      .flatMap((id) => s.districts[id]!.neighbors)
      .filter((nid) => {
        const owner = s.districts[nid]!.owner;
        return owner !== fid && (owner === null || rng.chance(f.aggression) || isHostile(s, fid, owner));
      })
      .sort();
    if (frontier.length === 0) continue;
    const target = s.districts[rng.pick(frontier)]!;
    const push = rng.int(5, 15) + Math.round(f.aggression * 10);
    target.influence[fid] = Math.min(100, (target.influence[fid] ?? 0) + push);
    if (target.owner && target.owner !== fid) {
      target.influence[target.owner] = Math.max(0, (target.influence[target.owner] ?? 0) - Math.floor(push / 2));
      shiftRelation(s, fid, target.owner, -rng.int(2, 6));
    }
  }

  // 3. Resolve ownership
  for (const id of districtIds) {
    const d = s.districts[id]!;
    let best: string | null = null,
      bestVal = OWN_THRESHOLD;
    for (const fid of factionIds) {
      const v = d.influence[fid] ?? 0;
      if (v > bestVal) {
        best = fid;
        bestVal = v;
      }
    }
    if (best && best !== d.owner) {
      const prevOwner = d.owner;
      d.owner = best;
      s.log.push({
        turn: s.turn,
        text: `${s.factions[best]!.name} seized ${d.name}${prevOwner ? ` from ${s.factions[prevOwner]!.name}` : ""}.`,
      });
      if (prevOwner) shiftRelation(s, best, prevOwner, -15);
    }
  }

  // 4. Diplomatic drift: relations slowly decay toward 0, with small random events.
  for (let i = 0; i < factionIds.length; i++)
    for (let j = i + 1; j < factionIds.length; j++) {
      const a = factionIds[i]!,
        b = factionIds[j]!;
      const r = getRelation(s, a, b);
      shiftRelation(s, a, b, -Math.sign(r));
      if (rng.chance(0.05)) shiftRelation(s, a, b, rng.int(-10, 10));
    }

  s.rng = rng.state();
  return s;
}
