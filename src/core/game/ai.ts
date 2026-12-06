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
  gangIds,
  influenceShare,
  isCeo,
  loanTerms,
  threatenChance,
  threatenCost,
  truceBetween,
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
  controlledBy,
  districtIds,
  winThresholds,
  salaryFor,
  strengthPerMember,
  totalMembers,
  type DayContext,
} from "./rules";

/**
 * An AI gang that uses every system, so it can drive balance runs. Every day it: proposes truces and borrows
 * members from partners, takes CEO loans and repays them, bids for and sends mercs (including threats),
 * hires, reinforces or trims garrisons, drops assets that cost more than they earn, attacks and threatens
 * rivals (more often and harder the higher its aggression) and takes street assets near what it holds.
 * It only looks at what any player could see. `rng` is the gang's own stream.
 */
export function planGang(s: GameState, g: Gang, ctx: DayContext, rng: Rng): QueuedAction[] {
  const out: QueuedAction[] = [];
  const by = assetsByDistrict(s.assets);
  const all = assetIds(s.assets).map((id) => s.assets[id]!);
  let free = g.free;

  const patience = 1 - g.aggression;
  // War weariness: a hothead's appetite fades after the opening weeks; a patient gang's advantage gate relaxes as time passes
  const weary = Math.max(0, Math.min(1, (s.day - RULES.aiWearyFrom) / RULES.aiWearyDays));
  const aggr = g.aggression * (1 - RULES.aiWeariness * weary);
  const others = gangIds(s.gangs).filter((id) => id !== g.id && s.gangs[id]!.alive);
  // Power: members plus the hires its credits could buy. A great advantage over the strongest rival is
  // what a patient gang waits for; a hothead does not wait.
  const power = (x: Gang) => totalMembers(s.assets, x) + x.credits / RULES.hireCost;
  const ratio = power(g) / Math.max(1, ...others.map((o) => power(s.gangs[o]!)));
  // patient gangs ripen late (the gate falls); hotheads tire (it rises)
  const ripe = Math.max(0, Math.min(1, (s.day - RULES.aiRipeFrom) / RULES.aiRipeDays));
  const gate = 1 + patience * RULES.aiAdvantageGate * (1 - ripe) + g.aggression * RULES.aiFatigue * weary;
  // The most patient gangs bank a savings target that earns interest. Once the bank is full they stop waiting:
  // they go to war like hotheads, living off the excess and keeping the rest earning.
  const bank = RULES.aiSavingsTarget * Math.max(0, (patience - 0.5) / 0.4);
  const flush = bank > 0 && g.credits >= bank && s.day >= RULES.aiFlushFrom;
  const strike = ratio >= gate || flush;

  // A gang about to take the city is everyone's problem: they stop sparing it and pile on
  const need = winThresholds(districtIds(s.world).length).core;
  const runaway = others.find(
    (o) => s.control[ctx.core] === o && controlledBy(s.control, o).length >= need - RULES.aiRunawayGap,
  );

  const driven = strike || runaway !== undefined;
  const drive = flush ? Math.max(aggr, RULES.aiFlushDrive) : driven ? Math.max(aggr, 0.7) : aggr; // a gang that sees its chance fights like a hothead

  // Truces: it leaves a truced gang's assets alone, unless today it decides to strike.
  const spared = new Set<string>();
  for (const t of s.truces) {
    const other = t.a === g.id ? t.b : t.b === g.id ? t.a : null;
    if (!other || !s.gangs[other]!.alive || !activeTruce(s.truces, g.id, other, s.day)) continue;
    const dislike = 1 - (s.relations[g.id]?.[other] ?? 0) / RULES.relationMax;
    if (other !== runaway && !strike && rng.next() >= aggr * RULES.aiBetrayRate * dislike) spared.add(other);
  }
  const sparedAsset = (a: Asset) => a.holder !== null && spared.has(a.holder);
  /** Assets that already have an order today: nothing else is aimed at them. */
  const targeted = new Set<string>();

  // ask for truces: the cautious ask often, to stall until they are ready, and everyone asks whoever is running away with the city
  const myShare = influenceShare(s.assets, g.id);
  let asks = strike ? 0 : 1 + Math.floor(patience * 2);
  for (const o of others) {
    if (asks <= 0) break;
    if (o === runaway) continue;
    if (truceBetween(s.truces, g.id, o) || s.day < (s.refusedUntil[o]?.[g.id] ?? 0)) continue;
    const want = patience * RULES.aiTruceAsk * 0.4 + (influenceShare(s.assets, o) > myShare ? 0.1 : 0);
    if (rng.next() < want) {
      out.push({ kind: "truce", with: o });
      spared.add(o);
      asks--;
    }
  }

  // a patient gang hoards a deep cushion until it can strike; a hothead spends nearly everything
  const cushion = strike ? 1 : 1 + patience * RULES.aiHoard - aggr * 1;
  const lean = salaryFor(totalMembers(s.assets, g)) * RULES.aiHireReserveDays + 6000;
  // the most patient gangs bank a savings target that earns interest, until they are ready to strike
  const savings = flush ? bank * RULES.aiFlushKeep : strike ? 0 : bank;
  const hoard = salaryFor(totalMembers(s.assets, g)) * RULES.aiHireReserveDays * cushion + 6000;
  const reserve = Math.max(hoard, savings);
  let spare = g.credits - reserve; // credits above the cushion: for a merc, then hiring, then bribes

  // bid on the strongest merc it can afford, more boldly the more aggressive it is
  if (spare > 0 && rng.next() < 0.5 + aggr * 0.4) {
    const pick = mercIds(s.mercs)
      .map((id) => s.mercs[id]!)
      .filter((m) => mercAvailable(m, s.day + 1))
      .sort((a, b) => mercStrength(b.stats) - mercStrength(a.stats) || (a.id < b.id ? -1 : 1))[0];
    if (pick) {
      const bid = Math.round(mercFloor(pick.stats) * (1 + 0.6 * rng.next() * (0.5 + aggr)));
      if (bid <= spare) {
        out.push({ kind: "bid", merc: pick.id, credits: bid });
        spare -= bid;
      }
    }
  }

  // CEO loans: pay one back once the stash is comfortable, or take one when it is thin
  const debts = s.ceoLoans.filter((l) => l.borrower === g.id);
  for (const d of debts) {
    if (spare >= d.owed + 5000) {
      out.push({ kind: "ceo-repay", asset: d.asset, credits: d.owed });
      spare -= d.owed;
    }
  }
  if (s.day >= 2 && g.credits < hoard * 1.5 + (aggr > 0.5 ? 20000 : 0)) {
    const ceo = all.find((a) => a.holder === g.id && isCeo(a) && !s.ceoLoans.some((l) => l.asset === a.id));
    if (ceo) out.push({ kind: "ceo-loan", asset: ceo.id });
  }

  // borrow members from a truced partner when running short; the deposit comes back with them
  if (free < 20 && spare > 0) {
    for (const o of others) {
      const truce = activeTruce(s.truces, g.id, o, s.day);
      if (!truce || truce.until <= s.day || s.loans.some((l) => l.borrower === g.id && l.lender === o)) continue;
      const terms = loanTerms(s, o, g.id);
      const n = Math.min(terms.max, 25, Math.floor(spare / terms.perMember));
      if (n < 3) continue;
      out.push({ kind: "borrow", from: o, members: n, credits: n * terms.perMember });
      spare -= n * terms.perMember;
      break;
    }
  }

  // hire
  const hireCap = Math.round(25 + drive * 40);
  if (spare > 0 && free < hireCap) {
    const n = Math.min(hireCap, Math.floor(spare / RULES.hireCost));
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
        if (targeted.has(a.id)) continue;
        if (a.kind === "official") {
          const odds = Math.min(
            RULES.threatenMaxChance,
            threatenChance(s.assets, g.id, a.district) + m.stats.cha * RULES.mercThreatenPerCha,
          );
          if (a.holder !== null && odds >= 0.5)
            take(a.points * odds, { kind: "deploy", merc: id, order: "threaten", asset: a.id });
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
      if (best) {
        const act = (best as { act: QueuedAction }).act;
        jobs.push(act);
        if (act.kind === "deploy") targeted.add(act.asset);
      }
    }
    return jobs;
  };
  out.push(...mercJobs());
  // reinforce big assets (and the HQ) up to a posture; cautious gangs fortify more
  // a bored hothead lets its garrisons thin out
  const posture = (0.04 + patience * RULES.aiPosture) * (1 - RULES.aiLax * g.aggression * weary);
  const mine = all.filter((a) => a.holder === g.id).sort((x, y) => y.points - x.points || (x.id < y.id ? -1 : 1));
  for (const a of mine) {
    const want = ceilSafe(posture * a.points * (a.hq ? 1.3 : 1));
    // a garrison far above its posture goes back to work; a tiny asset that eats a crew is dropped
    // (a gang about to strike frees crews from its garrisons to do it with)
    const slack = driven ? 0.8 : 1.5;
    if (free < (driven ? 60 : 10) && a.garrison > (driven ? want * 1.2 : want * 2.5) + 3 && !a.hq) {
      out.push({ kind: "reduce", asset: a.id, members: a.garrison - Math.ceil(want * slack) });
      continue;
    }
    if (!a.hq && !isCeo(a) && a.points < 12 && a.garrison >= 4 && a.points / a.garrison < 2) {
      out.push({ kind: "withdraw", asset: a.id });
      continue;
    }
    if (free < 8) continue;
    if (a.garrison < want && a.points >= 100 - patience * 40) {
      const add = Math.min(want - a.garrison, Math.floor(free * 0.3));
      if (add > 0) {
        out.push({ kind: "reinforce", asset: a.id, members: add });
        free -= add;
      }
    }
  }

  // threats: cheap, and free when they land, against officials in districts where it already has weight
  if (rng.next() < 0.3 + aggr * 0.5) {
    const threats = all
      .filter((a) => a.kind === "official" && a.holder !== null && a.holder !== g.id && s.gangs[a.holder]!.alive)
      .filter((a) => !sparedAsset(a) && !targeted.has(a.id))
      .map((a) => ({ a, cost: threatenCost(a), odds: threatenChance(s.assets, g.id, a.district) }))
      .filter((t) => t.odds >= 0.25 && t.cost <= free * 0.3)
      .sort((x, y) => (y.odds * y.a.points) / y.cost - (x.odds * x.a.points) / x.cost || (x.a.id < y.a.id ? -1 : 1));
    for (const t of threats.slice(0, 1 + Math.floor(aggr * 2))) {
      out.push({ kind: "threaten", asset: t.a.id, members: t.cost });
      targeted.add(t.a.id);
      free -= t.cost;
    }
  }

  // attacks: the weakest-defended valuable assets within reach
  if (rng.next() < (driven ? drive : aggr * (aggr > 0.5 ? 1 : 0.3)) * 0.9) {
    const margin = driven ? 1.1 : 1.05 + patience * 0.4;
    const targets = all
      .filter(
        (a) =>
          a.holder !== null &&
          a.holder !== g.id &&
          s.gangs[a.holder]!.alive &&
          !sparedAsset(a) &&
          !targeted.has(a.id) &&
          (strike || aggr > 0.5 || runaway === undefined || a.holder === runaway) &&
          distanceMultiplierFor(ctx, g.id, a.district) <= 2,
      )
      .map((a) => {
        const raw = ceilSafe((defenceOf(a) * margin + 1) / strengthPerMember(ctx, g.id, a.district));
        return { a, raw, util: (a.points / raw) * (a.holder === runaway ? RULES.aiRunawayFocus : 1) };
      })
      .sort((x, y) => y.util - x.util || (x.a.id < y.a.id ? -1 : 1));
    let done = 0;
    for (const t of targets) {
      if (done >= Math.ceil(drive * 5)) break;
      if (t.raw <= free && t.raw <= free * 0.7 + 1) {
        out.push({ kind: t.a.kind === "official" ? "coup" : "attack", asset: t.a.id, members: t.raw });
        targeted.add(t.a.id);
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
    .filter(
      (a) =>
        a.kind === "official" &&
        !targeted.has(a.id) &&
        (a.holder === null ||
          // a gang ready to take the city buys the core's held seats too, for more than their holder paid
          (driven && a.district === ctx.core && a.holder !== g.id && s.gangs[a.holder]!.alive && !sparedAsset(a))),
    )
    // a patient gang leaves the core's expensive seats until it is ready to take the city
    .filter((a) => a.district !== ctx.core || patience <= 0.5 || strike || ripe >= 0.5)
    // a patient gang only buys where it already has a foothold, and saves the rest of its money
    .filter((a) => driven || patience <= 0.5 || pointsHeld(by[a.district], g.id) >= RULES.aiFootholdPoints * patience)
    .map((a) => ({ a, price: minBribe(ctx, a) }))
    .map((c) => ({ ...c, util: (c.a.points * footing(c.a)) / c.price }))
    .sort((x, y) => y.util - x.util || (x.a.id < y.a.id ? -1 : 1));
  for (const c of officials) {
    if (c.price > spare + (reserve - lean)) continue; // the hoard guards hiring, not expansion
    out.push({ kind: "bribe", asset: c.a.id, credits: c.price });
    targeted.add(c.a.id);
    spare -= c.price;
  }

  // street buildings, best value per member first
  const budget = Math.floor(free * (1 - aggr * 0.4 * 0.6));
  const street = all
    .filter((a) => a.holder === null && a.kind === "building" && !targeted.has(a.id))
    .map((a: Asset) => {
      const raw = minCommit(ctx, g.id, a);
      return { a, raw, util: (a.points * footing(a)) / raw };
    })
    .sort((x, y) => y.util - x.util || (x.a.id < y.a.id ? -1 : 1));
  let spent = 0;
  for (const c of street) {
    if (spent + c.raw > budget) continue;
    out.push({ kind: "community", asset: c.a.id, members: c.raw });
    targeted.add(c.a.id);
    spent += c.raw;
  }

  // loans it holds: send the members home when they sit idle, or keep them (and the shame) when the crew is
  // out on the streets and the truce is nearly over
  for (const l of s.loans.filter((x) => x.borrower === g.id)) {
    if (free >= l.members) {
      out.push({ kind: "return", loan: l.id });
      free -= l.members;
    } else if (aggr >= 0.5 && free < l.members * 0.5 && l.until - s.day <= 2) out.push({ kind: "forfeit", loan: l.id });
  }
  return out;
}
