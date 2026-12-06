import type { Rng } from "../rng/rng";
import type { Asset, GameState, Gang, QueuedAction } from "../types";
import { RULES } from "./constants";
import {
  activeTruce,
  assetIds,
  assetsByDistrict,
  ceilSafe,
  defenceOf,
  distanceMultiplierFor,
  bribePrice,
  communityPrice,
  mercAvailable,
  mercBribeNeed,
  mercBribeOffer,
  mercFloor,
  mercIds,
  mercStrength,
  minBribe,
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

  // Truces: it leaves a truced gang's assets alone, unless today it decides to strike.
  const spared = new Set<string>();
  for (const t of s.truces) {
    const other = t.a === g.id ? t.b : t.b === g.id ? t.a : null;
    if (!other || !s.gangs[other]!.alive || !activeTruce(s.truces, g.id, other, s.day)) continue;
    const dislike = 1 - (s.relations[g.id]?.[other] ?? 0) / RULES.relationMax;
    if (rng.next() >= g.aggression * RULES.aiBetrayRate * dislike) spared.add(other);
  }
  const sparedAsset = (a: Asset) => a.holder !== null && spared.has(a.holder);

  const reserve = salaryFor(totalMembers(s.assets, g)) * RULES.aiHireReserveDays + 6000;
  let spare = g.credits - reserve; // credits above the cushion: for a merc, then hiring, then bribes

  // bid on the strongest merc it can afford, more boldly the more aggressive it is
  if (spare > 0 && rng.next() < 0.5 + g.aggression * 0.4) {
    const pick = mercIds(s.mercs)
      .map((id) => s.mercs[id]!)
      .filter((m) => mercAvailable(m, s.day + 1))
      .sort((a, b) => mercStrength(b.stats) - mercStrength(a.stats) || (a.id < b.id ? -1 : 1))[0];
    if (pick) {
      const bid = Math.round(mercFloor(pick.stats) * (1 + 0.6 * rng.next() * (0.5 + g.aggression)));
      if (bid <= spare) {
        out.push({ kind: "bid", merc: pick.id, credits: bid });
        spare -= bid;
      }
    }
  }

  // hire
  if (spare > 0 && free < 25) {
    const n = Math.min(25, Math.floor(spare / RULES.hireCost));
    if (n > 0) {
      out.push({ kind: "hire", members: n });
      spare -= n * RULES.hireCost;
    }
  }

  // mercs: send today's hire on the most valuable job it can pull off, then bid for tomorrow
  const mercJobs = (): QueuedAction[] => {
    const jobs: QueuedAction[] = [];
    for (const id of mercIds(s.mercs)) {
      const m = s.mercs[id]!;
      if (m.employer !== g.id) continue;
      const power = mercStrength(m.stats);
      let best: { value: number; act: QueuedAction } | null = null;
      for (const a of all) {
        if (a.holder === g.id || (a.holder !== null && !s.gangs[a.holder]!.alive) || sparedAsset(a)) continue;
        const take = (value: number, act: QueuedAction) => {
          if (!best || value > best.value) best = { value, act };
        };
        const taken = jobs.some((j) => j.kind === "deploy" && j.asset === a.id);
        if (taken) continue;
        if (a.kind === "official") {
          if (mercBribeOffer(m.stats) >= mercBribeNeed(minBribe(ctx, a), m.stats))
            take(a.points * 1.2, { kind: "deploy", merc: id, order: "bribe", asset: a.id });
          const tec = m.stats.tec * RULES.mercTecKill;
          if (power > defenceOf({ ...a, garrison: Math.max(0, a.garrison - tec) }) * 1.15)
            take(a.points, { kind: "deploy", merc: id, order: "coup", asset: a.id });
        } else if (a.holder === null && power > communityPrice(a) * 1.1) {
          take(a.points * 0.9, { kind: "deploy", merc: id, order: "community", asset: a.id });
        } else if (a.holder !== null) {
          const tec = m.stats.tec * RULES.mercTecKill;
          if (power > defenceOf({ ...a, garrison: Math.max(0, a.garrison - tec) }) * 1.15)
            take(a.points * 1.3, { kind: "deploy", merc: id, order: "attack", asset: a.id });
        }
      }
      if (best) jobs.push((best as { act: QueuedAction }).act);
    }
    return jobs;
  };
  out.push(...mercJobs());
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
          !sparedAsset(a) &&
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
        out.push({ kind: t.a.kind === "official" ? "coup" : "attack", asset: t.a.id, members: t.raw });
        free -= t.raw;
        done++;
      }
    }
  }

  // street officials: bribed with spare credits, best value first, favouring districts it already has a foothold in
  const footing = (a: Asset) => {
    const near = 1 + 2 * Math.min(1, pointsHeld(by[a.district], g.id) / 600);
    return near * (s.control[a.district] === g.id ? 0.7 : 1) * (0.85 + rng.next() * 0.3);
  };
  const officials = all
    .filter((a) => a.holder === null && a.kind === "official")
    .map((a) => ({ a, price: bribePrice(ctx, a) }))
    .map((c) => ({ ...c, util: (c.a.points * footing(c.a)) / c.price }))
    .sort((x, y) => y.util - x.util || (x.a.id < y.a.id ? -1 : 1));
  for (const c of officials) {
    if (c.price > spare) continue;
    out.push({ kind: "bribe", asset: c.a.id, credits: c.price });
    spare -= c.price;
  }

  // street buildings, best value per member first
  const budget = Math.floor(free * (1 - g.aggression * 0.4 * 0.6));
  const street = all
    .filter((a) => a.holder === null && a.kind === "building")
    .map((a: Asset) => {
      const raw = minCommit(ctx, g.id, a);
      return { a, raw, util: (a.points * footing(a)) / raw };
    })
    .sort((x, y) => y.util - x.util || (x.a.id < y.a.id ? -1 : 1));
  let spent = 0;
  for (const c of street) {
    if (spent + c.raw > budget) continue;
    out.push({ kind: "community", asset: c.a.id, members: c.raw });
    spent += c.raw;
  }
  return out;
}
