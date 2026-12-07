import type { Rng } from "../rng/rng";
import type { Asset, GameState, Gang, QueuedAction, WarBot, WarBotId } from "../types";
import { RULES } from "./constants";
import { UPGRADES, upgradeDef, type UpgradeCategory } from "./upgrades";
import {
  activeTruce,
  assetIds,
  botCap,
  botPower,
  botUpkeep,
  botsOf,
  botsOn,
  botsPower,
  incomeFor,
  interestFor,
  licenceBlock,
  licenceFee,
  licencePrice,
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
  lockedFor,
  winThresholds,
  salaryFor,
  strengthPerMember,
  totalMembers,
  type DayContext,
} from "./rules";
import { heatTotal, payoffMax, payoffPrice, settlePrice } from "./shpd";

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
  const power = (x: Gang) =>
    totalMembers(s.assets, x) + x.credits / RULES.hireCost + botsPower(botsOf(s.warbots, x.id), x); // bots are visible, and count
  const ratio = power(g) / Math.max(1, ...others.map((o) => power(s.gangs[o]!)));
  // patient gangs ripen late (the gate falls); hotheads tire (it rises)
  const ripe = Math.max(0, Math.min(1, (s.day - RULES.aiRipeFrom) / RULES.aiRipeDays));
  const gate = 1 + patience * RULES.aiAdvantageGate * (1 - ripe) + g.aggression * RULES.aiFatigue * weary;
  // The most patient gangs bank a savings target that earns interest. Once the bank is full they stop waiting:
  // they go to war like hotheads, living off the excess and keeping the rest earning.
  const bank = RULES.aiSavingsTarget * Math.max(0, (patience - 0.5) / 0.4);
  const flush = bank > 0 && g.credits >= bank && s.day >= RULES.aiFlushFrom;
  // What it pays out above what it takes in each day, and whether the money will soon run out: a gang
  // that waits to the end of its purse dies broke, so late in the game it goes to war instead.
  const payroll = salaryFor(totalMembers(s.assets, g)) + botUpkeep(botsOf(s.warbots, g.id));
  const feesPerDay =
    Object.keys(g.licenses).reduce((n, id) => n + licenceFee(s.assets, g.id, upgradeDef(id)!), 0) / RULES.licenceFeeInterval;
  const deficit = Math.max(0, payroll + feesPerDay - incomeFor(s, g.id));
  const desperate = patience > 0.5 && s.day >= RULES.aiRipeFrom && deficit > 0 && g.credits < deficit * RULES.aiDesperateDays;
  // Patient gangs wait, then mobilise everything at once in the late game.
  const mobilised = patience > 0.5 && s.day >= RULES.aiMobiliseFrom;
  const strike = ratio >= gate || flush || desperate || mobilised;

  // A gang about to take the city is everyone's problem: they stop sparing it and pile on
  const need = winThresholds(districtIds(s.world).length).core;
  const runaway = others.find(
    (o) => s.control[ctx.core] === o && controlledBy(s.control, o).length >= need - RULES.aiRunawayGap,
  );

  /** What an attacker must beat on `a`, as anyone can see it: garrison, bots stationed there and the holder's armour. */
  const guard = (a: Asset): number => {
    const holder = a.holder ? s.gangs[a.holder] : undefined;
    return defenceOf(
      a,
      holder ? botsPower(botsOn(s.warbots, a.id), holder) : 0,
      a.holder ? (ctx.mods[a.holder]?.defence ?? 0) : 0,
    );
  };
  const driven = strike || runaway !== undefined;
  const drive = mobilised ? Math.max(aggr, 0.7) : flush ? Math.max(aggr, RULES.aiFlushDrive) : driven ? Math.max(aggr, 0.7) : aggr; // a gang that sees its chance fights like a hothead

  // Heat: a gang tolerates more of the SHPD's attention the more aggressive it is. Over that, and not striking, it
  // lies low: no attacks, coups or threats today (street work and defence go on), so its heat cools faster.
  const tolerance = RULES.heat.aiTolerance + RULES.heat.aiToleranceAggression * g.aggression;
  const heatNow = heatTotal(s.heat[g.id]);
  const layLow = !driven && heatNow >= tolerance;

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
  // a district sealed against this gang takes no orders aimed into it (its own garrisons can still be changed)
  for (const a of all) if (a.holder !== g.id && lockedFor(s, g.id, a.district)) targeted.add(a.id);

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
  // A gang that pays out more than it takes in must keep enough to cover the gap for a while, or its crew walks.
  // Patient gangs plan for it; hotheads live fast.
  const reserve = Math.max(hoard, savings) + deficit * RULES.aiDeficitDays * patience;
  let spare = g.credits - reserve; // credits above the cushion: for a merc, then hiring, then bribes

  // The SHPD's warrants are public and fixed a day ahead. For each one against it, the gang holds the asset
  // if that is cheap in members, else pays to settle it, else holds it anyway if it can, else walks away.
  const warranted = new Set<string>();
  const settling = new Set<string>(); // districts where a warrant is being settled today
  for (const w of s.shpd.warrants) {
    const a = s.assets[w.asset];
    if (w.gang !== g.id || !a || a.holder !== g.id) continue;
    warranted.add(a.id);
    const botPow = botsPower(botsOn(s.warbots, a.id), g);
    const armour = ctx.mods[g.id]?.defence ?? 0;
    const holds = (garrison: number) => defenceOf({ ...a, garrison }, botPow, armour) > w.strength * 1.1;
    if (holds(a.garrison)) continue;
    let add = 0;
    while (add < free && !holds(a.garrison + add)) add++;
    const holdable = holds(a.garrison + add);
    const price = settlePrice(w.strength);
    if (holdable && add <= free * 0.35) {
      out.push({ kind: "reinforce", asset: a.id, members: add });
      free -= add;
    } else if (g.credits - price >= lean) {
      out.push({ kind: "settle", warrant: w.id, credits: price });
      settling.add(a.district); // settling already cools that district: no payoff there today
      spare -= price;
    } else if (holdable) {
      out.push({ kind: "reinforce", asset: a.id, members: add });
      free -= add;
    } else if (!a.hq && !botsOn(s.warbots, a.id).length) out.push({ kind: "withdraw", asset: a.id });
  }

  // Well over its tolerance, it pays the SHPD to bring the total down, hottest districts first, if it can spare the ¥$.
  if (layLow && heatNow >= tolerance + RULES.heat.aiPayoffMargin) {
    const rows = s.heat[g.id] ?? {};
    let want = Math.min(RULES.heat.payoff.dailyCap, Math.ceil(heatNow - tolerance * RULES.heat.aiPayoffTarget));
    for (const d of Object.keys(rows).sort((x, y) => rows[y]! - rows[x]! || (x < y ? -1 : 1))) {
      if (want <= 0) break;
      if (settling.has(d)) continue;
      let take = Math.min(want, payoffMax(rows[d]!));
      while (take > 0 && payoffPrice(rows[d]!, take) > spare) take--;
      if (take < 1) continue;
      const price = payoffPrice(rows[d]!, take);
      out.push({ kind: "payoff", district: d, heat: take, credits: price });
      spare -= price;
      want -= take;
    }
  }

  // bid on the strongest merc it can afford, more boldly the more aggressive it is (a mobilised gang bids on several)
  if (spare > 0 && (mobilised || rng.next() < 0.5 + aggr * 0.4)) {
    const picks = mercIds(s.mercs)
      .map((id) => s.mercs[id]!)
      .filter((m) => mercAvailable(m, s.day + 1))
      .sort((a, b) => mercStrength(b.stats) - mercStrength(a.stats) || (a.id < b.id ? -1 : 1))
      .slice(0, mobilised ? RULES.aiMobiliseMercs : 1);
    for (const pick of picks) {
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

  // upgrades: after the opening weeks, a share of the spare credits goes to licences, bots and their modules
  const myBots = botsOf(s.warbots, g.id);
  const plannedBuilds: Record<string, number> = {};
  let builds = 0;
  // Spare credits fund upgrades; so does a patient gang's idle stash above a few days' pay (that is what it hoards for).
  const stash = Math.max(0, g.credits - lean) * RULES.aiUpgradeStash * patience;
  const upgradeBudget = Math.max(spare > 0 ? spare * (RULES.aiUpgradeShare + RULES.aiUpgradePatience * patience) : 0, stash);
  if (s.day >= RULES.aiUpgradeFrom && upgradeBudget > 0) {
    let budget = upgradeBudget;
    // fees come out of what is left after the crew's pay and the bots' keep (plus the interest on savings), not out of gross income
    const surplus = incomeFor(s, g.id) + interestFor(g.credits) / RULES.savingsInterval - payroll;
    const weekly = Math.max(0, surplus) * RULES.licenceFeeInterval;
    let fees = 0;
    for (const id of Object.keys(g.licenses).sort()) fees += licenceFee(s.assets, g.id, upgradeDef(id)!);
    const hasModel = Object.keys(g.licenses).some((id) => upgradeDef(id)?.model);
    const want: Record<UpgradeCategory, number> = {
      weapons: 1 + aggr,
      grenades: 0.6 + 0.8 * aggr,
      vehicles: 0.7 + 0.5 * aggr,
      // bots are the big new system: a gang keeps wanting better models and modules
      "war-bots": 3 + aggr,
      armour: 1.3 - 0.8 * aggr,
      cyberware: 0.6 + 0.6 * patience,
    };
    // new licences, usually one a day: the best value that the fees leave room for
    const picks = UPGRADES.map((d) => ({ d, price: licencePrice(s.assets, g.id, d), fee: licenceFee(s.assets, g.id, d) }))
      .filter((c) => licenceBlock(g, c.d) === null && (!c.d.module || hasModel)) // a module is useless without a bot to fit it to
      .sort((x, y) => want[y.d.category] / y.price - want[x.d.category] / x.price || (x.d.id < y.d.id ? -1 : 1));
    let bought = 0;
    for (const pick of picks) {
      if (bought >= (mobilised ? RULES.aiMobiliseLicences : 1)) break;
      if (pick.price > budget || fees + pick.fee > weekly * RULES.aiFeeShare) continue;
      out.push({ kind: "license", upgrade: pick.d.id, credits: pick.price });
      budget -= pick.price;
      spare -= pick.price;
      fees += pick.fee;
      bought++;
    }
    // bots: the best model it holds, into its HQ and biggest garrisons, while under the cap
    const model = UPGRADES.filter((d) => d.model && g.licenses[d.id] !== undefined).sort(
      (x, y) => y.model!.strength - x.model!.strength,
    )[0];
    if (model) {
      const room = (a: Asset) => (botsOn(s.warbots, a.id).length + (plannedBuilds[a.id] ?? 0) + 1) * RULES.botPilots <= a.garrison;
      const homes = all
        .filter((a) => a.holder === g.id && a.garrison >= 1)
        .sort((x, y) => Number(y.hq) - Number(x.hq) || y.points - x.points || (x.id < y.id ? -1 : 1));
      const cap = botCap(s.control, g.id);
      const batch = Math.min(RULES.botBatchMax, 1 + Math.floor(drive * 2));
      while (builds < batch && myBots.length + builds < cap && model.model!.cost <= budget) {
        const home = homes.find(room);
        if (!home) break;
        out.push({ kind: "build-bot", model: model.id, asset: home.id, credits: model.model!.cost });
        plannedBuilds[home.id] = (plannedBuilds[home.id] ?? 0) + 1;
        builds++;
        budget -= model.model!.cost;
        spare -= model.model!.cost;
      }
    }
    // modules: one refit a day on the bot that has a free slot
    const fitted = new Set<WarBotId>();
    for (const bot of myBots) {
      if (fitted.size >= 1 || bot.modules.length >= RULES.botSlots) continue;
      const mod = UPGRADES.filter(
        (d) => d.module && g.licenses[d.id] !== undefined && !bot.modules.includes(d.id) && d.module.cost <= budget,
      ).sort((x, y) => y.module!.strength + y.module!.survive - (x.module!.strength + x.module!.survive))[0];
      if (!mod) continue;
      out.push({ kind: "refit-bot", bot: bot.id, module: mod.id, credits: mod.module!.cost });
      fitted.add(bot.id);
      budget -= mod.module!.cost;
      spare -= mod.module!.cost;
    }
  }

  // hire
  const hireCap = Math.round((25 + drive * 40) * (mobilised ? RULES.aiMobiliseHire : 1));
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
        if (layLow && a.holder !== null) continue; // a gang lying low sends its merc only after street assets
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
          if (power > guard({ ...a, garrison: Math.max(0, a.garrison - tec) }) * 1.15)
            take(a.points, { kind: "deploy", merc: id, order: "coup", asset: a.id });
        } else if (a.holder === null && power > communityPrice(a) * 1.1) {
          take(a.points * 0.9, { kind: "deploy", merc: id, order: "community", asset: a.id });
        } else if (a.holder !== null) {
          const tec = m.stats.tec * RULES.mercTecKill;
          if (power > guard({ ...a, garrison: Math.max(0, a.garrison - tec) }) * 1.15)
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
  const posture = (0.04 + patience * RULES.aiPosture) * (1 - RULES.aiLax * g.aggression * weary) * (mobilised ? RULES.aiMobilisePosture : 1);
  const mine = all.filter((a) => a.holder === g.id).sort((x, y) => y.points - x.points || (x.id < y.id ? -1 : 1));
  for (const a of mine) {
    if (warranted.has(a.id)) continue; // its garrison is already decided
    const want = ceilSafe(posture * a.points * (a.hq ? 1.3 : 1));
    // a garrison far above its posture goes back to work; a tiny asset that eats a crew is dropped
    // (a gang about to strike frees crews from its garrisons to do it with)
    const slack = driven ? 0.8 : 1.5;
    if (free < (driven ? 60 : 10) && a.garrison > (driven ? want * 1.2 : want * 2.5) + 3 && !a.hq) {
      const keep = Math.max(1, (botsOn(s.warbots, a.id).length + (plannedBuilds[a.id] ?? 0)) * RULES.botPilots);
      const out_ = Math.min(a.garrison - Math.ceil(want * slack), a.garrison - keep);
      if (out_ > 0) out.push({ kind: "reduce", asset: a.id, members: out_ });
      continue;
    }
    if (!a.hq && !isCeo(a) && !botsOn(s.warbots, a.id).length && !plannedBuilds[a.id] && a.points < 12 && a.garrison >= 4 && a.points / a.garrison < 2) {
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
  if (rng.next() < 0.3 + aggr * 0.5 && !layLow) {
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
  if (rng.next() < (driven ? drive : aggr * (aggr > 0.5 ? 1 : 0.3)) * 0.9 && !layLow) {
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
        const need = (guard(a) * margin + 1) / strengthPerMember(ctx, g.id, a.district); // in members
        const raw = ceilSafe(need);
        return { a, need, raw, util: (a.points / raw) * (a.holder === runaway ? RULES.aiRunawayFocus : 1) };
      })
      .sort((x, y) => y.util - x.util || (x.a.id < y.a.id ? -1 : 1));
    // Bots already on the field can go along: each one covers its strength in members, but needs a pilot.
    const field: WarBot[] = myBots
      .filter((b) => b.asset !== null)
      .sort((x, y) => botPower(y, g) - botPower(x, g) || (x.id < y.id ? -1 : 1));
    let done = 0;
    for (const t of targets) {
      if (done >= Math.ceil(drive * 5)) break;
      // the fewest members that win with the first n bots (n = 0 is the plain attack)
      let n = 0;
      let members = t.raw;
      let power = 0;
      for (let k = 1; k <= field.length; k++) {
        power += botPower(field[k - 1]!, g);
        const m = Math.max(k * RULES.botPilots, ceilSafe(t.need - power), 1);
        if (m < members) {
          members = m;
          n = k;
        }
      }
      if (members <= free && members <= free * 0.7 + 1) {
        const sent = field.splice(0, n).map((b) => b.id);
        out.push({
          kind: t.a.kind === "official" ? "coup" : "attack",
          asset: t.a.id,
          members,
          ...(sent.length ? { bots: sent } : {}),
        });
        targeted.add(t.a.id);
        free -= members;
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
    .map((a) => ({ a, price: minBribe(ctx, a, g.id) }))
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
