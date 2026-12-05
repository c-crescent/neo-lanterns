import type { Rng } from "../rng/rng";
import type { Asset, GameState, Gang, QueuedAction } from "../types";
import { RULES } from "./constants";
import {
  assetIds,
  assetsByDistrict,
  ceilSafe,
  defenceOf,
  distanceMultiplierFor,
  minCommit,
  pointsHeld,
  salaryFor,
  strengthPerMember,
  totalMembers,
  type DayContext,
} from "./rules";

/**
 * A simple AI gang. Every day it hires if it is cash-rich, reinforces its big assets, attacks
 * (more often and harder the higher its aggression) and takes street assets near what it already holds.
 * It only looks at what any player could see. `rng` is the gang's own stream.
 */
export function planGang(s: GameState, g: Gang, ctx: DayContext, rng: Rng): QueuedAction[] {
  const out: QueuedAction[] = [];
  const by = assetsByDistrict(s.assets);
  const all = assetIds(s.assets).map((id) => s.assets[id]!);
  let free = g.free;

  // hire
  const reserve = salaryFor(totalMembers(s.assets, g)) * RULES.aiHireReserveDays + 60;
  if (g.credits > reserve && free < 25) {
    const n = Math.min(25, Math.floor((g.credits - reserve) / RULES.hireCost));
    if (n > 0) out.push({ kind: "hire", members: n });
  }

  // reinforce big assets (and the HQ) up to a posture; cautious gangs fortify more
  const posture = 0.04 + (1 - g.aggression) * 0.05;
  const mine = all.filter((a) => a.holder === g.id).sort((x, y) => y.points - x.points || (x.id < y.id ? -1 : 1));
  for (const a of mine) {
    if (free < 8) break;
    const want = ceilSafe(posture * a.points * (a.hq ? 1.3 : 1));
    if (a.garrison < want && a.points >= 100) {
      const add = Math.min(want - a.garrison, Math.floor(free * 0.3));
      if (add > 0) {
        out.push({ kind: "reinforce", asset: a.id, members: add });
        free -= add;
      }
    }
  }

  // attacks: the weakest-defended valuable assets within reach
  if (rng.next() < g.aggression * 0.9) {
    const margin = 1.15 + (1 - g.aggression) * 0.3;
    const targets = all
      .filter(
        (a) =>
          a.holder !== null &&
          a.holder !== g.id &&
          s.gangs[a.holder]!.alive &&
          distanceMultiplierFor(ctx, g.id, a.district) <= 2,
      )
      .map((a) => {
        const raw = ceilSafe((defenceOf(a) * margin + 1) / strengthPerMember(ctx, g.id, a.district));
        return { a, raw, util: a.points / raw };
      })
      .sort((x, y) => y.util - x.util || (x.a.id < y.a.id ? -1 : 1));
    let done = 0;
    for (const t of targets) {
      if (done >= Math.ceil(g.aggression * 3)) break;
      if (t.raw <= free && t.raw <= free * 0.7 + 1) {
        out.push({ kind: "attack", asset: t.a.id, members: t.raw });
        free -= t.raw;
        done++;
      }
    }
  }

  // street takeovers, best value per member first, favouring districts it already has a foothold in
  const budget = Math.floor(free * (1 - g.aggression * 0.4 * 0.6));
  const street = all
    .filter((a) => a.holder === null)
    .map((a: Asset) => {
      const kind: "bribe" | "community" = a.kind === "official" ? "bribe" : "community";
      const raw = minCommit(ctx, g.id, kind, a);
      const near = 1 + 2 * Math.min(1, pointsHeld(by[a.district], g.id) / 600);
      const pull = s.control[a.district] === g.id ? 0.7 : 1;
      return { a, kind, raw, util: ((a.points * near * pull) / raw) * (0.85 + rng.next() * 0.3) };
    })
    .sort((x, y) => y.util - x.util || (x.a.id < y.a.id ? -1 : 1));
  let spent = 0;
  for (const c of street) {
    if (spent + c.raw > budget) continue;
    out.push({ kind: c.kind, asset: c.a.id, members: c.raw });
    spent += c.raw;
  }
  return out;
}
