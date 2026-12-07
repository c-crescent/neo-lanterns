import { clone } from "../clone";
import { Rng } from "../rng/rng";
import type { AssetId, GameState, GangId, Loan, Merc, MercId, QueuedAction, Truce, WarBot, WarBotId } from "../types";
import { planGang } from "./ai";
import { RULES } from "./constants";
import { personName } from "./names";
import {
  coolDistrict,
  heatGain,
  heatMultiplier,
  heatTier,
  heatTotal,
  mercQuiet,
  policingOf,
  precinctHolders,
  raidStrength,
  settleHeat,
  tierRank,
  warrantCount,
  warrantTargets,
} from "./shpd";
import { upgradeDef } from "./upgrades";
import {
  activeTruce,
  assetIds,
  botCap,
  botLossChance,
  botsOf,
  botsOn,
  botsPower,
  botUpkeep,
  licenceBlock,
  licenceFee,
  casualties,
  ceoLoanFor,
  ceilSafe,
  computeControl,
  controlledBy,
  coreDistrictId,
  defenceOf,
  districtIds,
  gangIds,
  incomeFor,
  interestFor,
  makeContext,
  pointsHeld,
  assetsByDistrict,
  bribePrice,
  recruitsFor,
  reservation,
  salaryFor,
  strengthPerMember,
  communityPrice,
  mercBribeNeed,
  mercBribeOffer,
  mercFloor,
  mercAvailable,
  mercIds,
  mercInjuryChance,
  mercStrength,
  threatenChance,
  truceBetween,
  truceChance,
  minBribe,
  totalMembers,
  winThresholds,
} from "./rules";

interface Queued {
  gang: GangId;
  action: QueuedAction;
  /** For attacks: who held the asset when the day began. */
  target: GangId | null;
  /** Set when a hired merc does this job alone: it replaces the members or credits of the order. */
  merc?: Merc;
  /** War bots sent along (out of their garrisons for the day). */
  bots?: WarBot[];
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Resolve one day. Pure: returns a new state. Order, as in the GDD:
 * garrison actions, street takeovers, attacks, control, income and recruits, salaries and desertion,
 * eliminations, then the win check.
 */
/** Plans an AI gang's day. Tests inject a no-op to isolate a scenario. */
export type Planner = typeof planGang;

export function endDay(prev: GameState, planner: Planner = planGang): GameState {
  const s = clone(prev);
  const rng = new Rng(s.rng);
  const orderRng = rng.fork("order");
  const aiRng = rng.fork("ai");
  const threatRng = rng.fork("threaten");
  const coupRng = rng.fork("coup");
  const mercRng = rng.fork("mercs");
  const diplomacyRng = rng.fork("diplomacy");
  const botRng = rng.fork("bots");
  const shpdRng = rng.fork("shpd");
  const ctx = makeContext(s); // start-of-day distances and officials: the cost shown when queuing is the cost paid
  const say = (text: string, gang?: GangId) => s.log.push({ day: s.day, text, ...(gang ? { gang } : {}) });
  const name = (g: GangId) => s.gangs[g]!.name;
  const districtOf = (a: AssetId) => s.world.districts[s.assets[a]!.district]!.name;
  const controlBefore = { ...s.control };
  // heat: gains are collected while the day resolves (policing as it stood at dawn) and settled in step 7b
  const precincts = precinctHolders(s.assets);
  const heatLedger: Record<GangId, Record<string, number>> = {};
  const loud = new Set<GangId>(); // gangs that ordered an attack, coup, threat or a bribe aimed at a held official
  const warm = (gang: GangId, district: string, base: number, merc?: Merc) => {
    if (base <= 0 || s.day < RULES.heat.startDay) return;
    const d = s.world.districts[district]!;
    const gain = heatGain(base, heatMultiplier(d, precincts[district] ?? [], gang), merc ? mercQuiet(merc.stats.ste) : 0);
    const row = (heatLedger[gang] ??= {});
    row[district] = (row[district] ?? 0) + gain;
  };

  // ---- 1. everyone queues; reserved members and credits come out of the pools now
  const alive = gangIds(s.gangs).filter((g) => s.gangs[g]!.alive);
  const queued: Queued[] = [];
  const bids: { gang: GangId; merc: MercId; credits: number }[] = [];
  const diplomacy: { gang: GangId; action: QueuedAction }[] = [];
  const sent = new Set<MercId>(); // mercs working today
  const won = new Set<MercId>(); // ...and the ones whose job succeeded
  const holderAtStart = (a: AssetId) => s.assets[a]?.holder ?? null;
  const homes: Record<WarBotId, AssetId> = {};
  const deployed: WarBotId[] = [];
  /** Bots an order takes along leave their garrisons for the day; one pilot each from the members committed. */
  const deploy = (g: GangId, action: QueuedAction): WarBot[] => {
    if (!(action.kind === "community" || action.kind === "attack" || action.kind === "coup") || !action.bots) return [];
    const out: WarBot[] = [];
    for (const id of action.bots) {
      const b = s.warbots[id];
      if (!b || b.owner !== g || b.asset === null || (out.length + 1) * RULES.botPilots > action.members) continue;
      homes[id] = b.asset;
      b.asset = null;
      out.push(b);
      deployed.push(id);
    }
    return out;
  };
  for (const g of alive) {
    let plan: QueuedAction[];
    if (g === s.player) {
      plan = s.queue; // already reserved when the player queued it
    } else {
      plan = planner(s, s.gangs[g]!, ctx, aiRng.fork(g));
      for (const a of plan) {
        const r = reservation(a);
        s.gangs[g]!.free -= r.members;
        s.gangs[g]!.credits -= r.credits;
      }
    }
    for (const action of plan) {
      if (
        action.kind === "truce" ||
        action.kind === "borrow" ||
        action.kind === "return" ||
        action.kind === "forfeit" ||
        action.kind === "ceo-loan" ||
        action.kind === "ceo-repay"
      ) {
        diplomacy.push({ gang: g, action });
      } else if (action.kind === "bid") {
        bids.push({ gang: g, merc: action.merc, credits: action.credits });
      } else if (action.kind === "deploy") {
        const m = s.mercs[action.merc];
        if (!m || m.employer !== g || sent.has(m.id)) continue;
        sent.add(m.id);
        const job: QueuedAction =
          action.order === "bribe"
            ? { kind: "bribe", asset: action.asset, credits: 0 }
            : { kind: action.order, asset: action.asset, members: 0 };
        queued.push({ gang: g, action: job, target: holderAtStart(action.asset), merc: m });
      } else {
        const bots = deploy(g, action);
        queued.push({
          gang: g,
          action,
          target: "asset" in action ? holderAtStart(action.asset) : null,
          ...(bots.length ? { bots } : {}),
        });
      }
    }
  }
  s.queue = [];
  const order = orderRng.shuffle(alive);
  const refund = (q: Queued, members = reservation(q.action).members) => {
    s.gangs[q.gang]!.free += members;
  };
  const refundCredits = (q: Queued) => {
    s.gangs[q.gang]!.credits += reservation(q.action).credits;
  };
  /** `gang` aimed an order at an asset `victim` holds: the victim thinks less of them. */
  const breaches: { truce: Truce; breaker: GangId }[] = [];
  const bumpRegard = (from: GangId, about: GangId, delta: number) => {
    const row = s.relations[from]!;
    row[about] = Math.min(RULES.relationMax, Math.max(0, (row[about] ?? 0) + delta));
  };
  const offend = (gang: GangId, victim: GangId | null, kind: keyof typeof RULES.relationPenalty) => {
    if (victim === null || victim === gang) return;
    const truce = activeTruce(s.truces, gang, victim, s.day);
    if (truce) {
      s.truces = s.truces.filter((t) => t !== truce);
      breaches.push({ truce, breaker: gang });
      say(`${name(gang)} broke its truce with ${name(victim)}.`, gang);
    }
    bumpRegard(victim, gang, -(truce ? RULES.truceBreakPenalty : RULES.relationPenalty[kind]));
  };
  /** An asset changes hands or is given up: the bots stationed there are lost with it. */
  const scrapBotsOn = (assetId: AssetId) => {
    const lost = botsOn(s.warbots, assetId);
    for (const b of lost) delete s.warbots[b.id];
    if (lost.length)
      say(`${lost.length} war bot(s) were lost with ${s.assets[assetId]!.name} in ${districtOf(assetId)}.`, lost[0]!.owner);
  };
  const dropHolder = (asset: (typeof s.assets)[string]) => {
    if (asset.holder) s.gangs[asset.holder]!.free += asset.garrison; // the old holder's crew goes home
    scrapBotsOn(asset.id);
    asset.holder = null;
    asset.garrison = 0;
  };
  /** Each bot in a fight is destroyed with a chance set by the loss rate and its modules. Returns the survivors. */
  const rollLosses = (bots: readonly WarBot[], rate: number): WarBot[] => {
    const out: WarBot[] = [];
    for (const b of bots) {
      if (!s.warbots[b.id]) continue;
      if (botRng.next() < botLossChance(b, s.gangs[b.owner]!, rate)) delete s.warbots[b.id];
      else out.push(b);
    }
    return out;
  };
  /** Survivors of a won order garrison the new asset, one per pilot among the members left. The rest go home later. */
  const station = (bots: readonly WarBot[], asset: (typeof s.assets)[string], members: number) => {
    for (const b of bots.slice(0, Math.floor(members / RULES.botPilots))) b.asset = asset.id;
  };
  const deliveries: { gang: GangId; model: string; asset: AssetId; credits: number }[] = [];

  // ---- 2. garrison actions (reinforce, withdraw, hire) go first, in the day's random gang order
  for (const g of order)
    for (const q of queued.filter((x) => x.gang === g)) {
      const a = q.action;
      if (a.kind === "reinforce") {
        const asset = s.assets[a.asset]!;
        if (asset.holder === g) asset.garrison += a.members;
        else refund(q);
      } else if (a.kind === "reduce") {
        const asset = s.assets[a.asset]!;
        if (asset.holder === g) {
          const out = Math.min(a.members, asset.garrison - 1);
          if (out > 0) {
            asset.garrison -= out;
            s.gangs[g]!.free += out;
          }
        }
      } else if (a.kind === "withdraw") {
        const asset = s.assets[a.asset]!;
        if (asset.holder === g) {
          s.gangs[g]!.free += asset.garrison;
          scrapBotsOn(asset.id);
          asset.holder = null;
          asset.garrison = 0;
          say(`${name(g)} pulled out of ${asset.name} in ${districtOf(asset.id)}.`, g);
        }
      } else if (a.kind === "hire") s.gangs[g]!.pendingHire += a.members;
      else if (a.kind === "settle") {
        // the money is gone either way; a warrant that no longer exists gives it back
        const w = s.shpd.warrants.find((x) => x.id === a.warrant && x.gang === g);
        if (w) {
          s.shpd.warrants = s.shpd.warrants.filter((x) => x !== w);
          coolDistrict(s.heat, g, s.assets[w.asset]!.district, RULES.heat.settle.relief);
          say(`${name(g)} settled the SHPD warrant for ${s.assets[w.asset]!.name} in ${districtOf(w.asset)}.`, g);
        } else s.gangs[g]!.credits += a.credits;
      } else if (a.kind === "license") {
        const def = upgradeDef(a.upgrade);
        if (def && licenceBlock(s.gangs[g]!, def) === null) {
          s.gangs[g]!.licenses[def.id] = s.day + RULES.licenceFeeInterval;
          say(`${name(g)} licensed ${def.name} from ${def.corp}.`, g);
        } else s.gangs[g]!.credits += a.credits;
      } else if (a.kind === "refit-bot") {
        const bot = s.warbots[a.bot];
        const mod = upgradeDef(a.module)?.module;
        if (
          bot &&
          bot.owner === g &&
          mod &&
          s.gangs[g]!.licenses[a.module] !== undefined &&
          bot.modules.length < RULES.botSlots &&
          !bot.modules.includes(a.module)
        )
          bot.modules.push(a.module);
        else s.gangs[g]!.credits += a.credits;
      } else if (a.kind === "move-bot") {
        const bot = s.warbots[a.bot];
        const to = s.assets[a.to];
        if (
          bot &&
          bot.owner === g &&
          bot.asset !== null &&
          to?.holder === g &&
          to.garrison >= 1 &&
          (botsOn(s.warbots, to.id).length + 1) * RULES.botPilots <= to.garrison
        )
          bot.asset = to.id;
      } else if (a.kind === "build-bot") deliveries.push({ gang: g, model: a.model, asset: a.asset, credits: a.credits });
    }

  // ---- 2b. the SHPD carries out the warrants it announced yesterday, against whatever defence stands now
  for (const w of s.shpd.warrants) {
    const asset = s.assets[w.asset];
    const gang = s.gangs[w.gang];
    if (!asset || !gang?.alive || asset.holder !== w.gang || asset.kind !== "building") continue; // it lapsed
    const bots = botsOn(s.warbots, asset.id);
    const D = defenceOf(asset, botsPower(bots, gang), ctx.mods[w.gang]?.defence ?? 0);
    const where = `${asset.name} in ${districtOf(asset.id)}`;
    if (w.strength > D) {
      const jailed = Math.min(asset.garrison, ceilSafe(RULES.heat.arrestRate * asset.garrison));
      gang.free += asset.garrison - jailed;
      scrapBotsOn(asset.id);
      const fine = Math.min(gang.credits, asset.points * RULES.heat.finePerPoint);
      gang.credits = round2(gang.credits - fine);
      asset.holder = null;
      asset.garrison = 0;
      coolDistrict(s.heat, w.gang, asset.district, RULES.heat.raidRelief);
      say(
        `The SHPD raided ${where}: ${name(w.gang)} lost it, ${jailed} jailed, fined ¥$${fine}.`,
        w.gang,
      );
    } else {
      const r = w.strength / (w.strength + D);
      const rate =
        Math.max(RULES.defenderLossFloor, RULES.defenderLossCeil * r) * (1 - (ctx.mods[w.gang]?.casualty ?? 0));
      asset.garrison -= casualties(rate, asset.garrison);
      rollLosses(bots, rate);
      loud.add(w.gang);
      warm(w.gang, asset.district, RULES.heat.gain.copFight);
      s.shpd.escalation[w.gang] = { until: s.day + RULES.heat.escalationDays - 1 };
      say(`${name(w.gang)} beat back the SHPD raid on ${where}. The police will be back harder.`, w.gang);
    }
  }
  s.shpd.warrants = [];

  // ---- 3. street takeovers: the strongest committed gang gets the asset
  const byAsset = (kinds: string[]) => {
    const m: Record<AssetId, Queued[]> = {};
    for (const g of order)
      for (const q of queued.filter((x) => x.gang === g))
        if (kinds.includes(q.action.kind)) (m[(q.action as { asset: AssetId }).asset] ??= []).push(q);
    return m;
  };
  // bribes: credits, highest offer wins; a held official needs more than its loyalty
  const bribeQs = byAsset(["bribe"]);
  for (const id of Object.keys(bribeQs).sort()) {
    const asset = s.assets[id]!;
    const base = minBribe(ctx, asset);
    const needOf = (q: Queued) => (q.merc ? mercBribeNeed(base, q.merc.stats) : minBribe(ctx, asset, q.gang));
    const offer = (q: Queued) => (q.merc ? mercBribeOffer(q.merc.stats) : (q.action as { credits: number }).credits);
    const qs = bribeQs[id]!.filter((q) => {
      const ok =
        asset.holder !== q.gang && (asset.holder === null || s.gangs[asset.holder]!.alive) && offer(q) >= needOf(q);
      if (!ok) refundCredits(q);
      else {
        offend(q.gang, asset.holder, "bribe");
        if (asset.holder !== null) {
          loud.add(q.gang);
          warm(q.gang, asset.district, RULES.heat.gain.bribe, q.merc);
        }
      }
      return ok;
    });
    if (!qs.length) continue;
    const top = Math.max(...qs.map(offer));
    const winners = qs.filter((q) => offer(q) === top);
    qs.forEach((q) => {
      if (!(winners.length === 1 && winners[0] === q)) refundCredits(q);
    });
    if (winners.length !== 1) {
      say(`Rival bribes for ${asset.name} in ${districtOf(id)} cancelled each other out.`);
      continue;
    }
    const w = winners[0]!;
    const from = asset.holder;
    dropHolder(asset);
    asset.holder = w.gang;
    asset.loyalty = top;
    if (w.merc) won.add(w.merc.id);
    say(
      from
        ? `${name(w.gang)} outbid ${name(from)} for ${asset.name} in ${districtOf(id)}.`
        : `${name(w.gang)} bribed ${asset.name} in ${districtOf(id)}.`,
      w.gang,
    );
  }

  // community: members, strongest gang takes a street building
  const streetQs = byAsset(["community"]);
  for (const id of Object.keys(streetQs).sort()) {
    const asset = s.assets[id]!;
    const qs = streetQs[id]!;
    if (asset.holder !== null || asset.kind !== "building") {
      qs.forEach((q) => refund(q));
      continue;
    }
    const price = communityPrice(asset);
    for (const q of qs) warm(q.gang, asset.district, RULES.heat.gain.community, q.merc);
    const power = qs.map((q) =>
      q.merc
        ? mercStrength(q.merc.stats)
        : ((q.action as { members: number }).members + botsPower(q.bots ?? [], s.gangs[q.gang]!)) *
          strengthPerMember(ctx, q.gang, asset.district),
    );
    const max = Math.max(...power);
    const winners = qs.filter((_, i) => power[i] === max);
    if (qs.length === 1) {
      const q = qs[0]!;
      const m = (q.action as { members: number }).members;
      if (max + 1e-9 >= price) {
        asset.holder = q.gang;
        asset.garrison = m;
        station(q.bots ?? [], asset, m);
        if (q.merc) won.add(q.merc.id);
      } else refund(q, m);
      continue;
    }
    // Contested by several gangs: casualties on every side, fewer than in an attack.
    const unique = winners.length === 1;
    const others = power.reduce((x, y) => x + y, 0) - (unique ? max : 0);
    const r = unique ? max / (max + others) : 0.5;
    qs.forEach((q, i) => {
      const m = (q.action as { members: number }).members;
      const winner = unique && power[i] === max;
      const rate =
        (winner
          ? Math.max(RULES.streetLossFloor, RULES.streetLossCeil * (1 - r))
          : Math.max(RULES.streetLossFloor, RULES.streetLossCeil * r)) *
        (1 - (ctx.mods[q.gang]?.casualty ?? 0));
      const left = m - casualties(rate, m);
      warm(q.gang, asset.district, RULES.heat.gain.perCasualty * (m - left), q.merc);
      const botsLeft = rollLosses(q.bots ?? [], rate);
      if (winner && max + 1e-9 >= price) {
        asset.holder = q.gang;
        asset.garrison = left;
        station(botsLeft, asset, left);
        if (q.merc) won.add(q.merc.id);
      } else refund(q, left);
    });
    if (unique && max + 1e-9 >= price)
      say(
        `${name(winners[0]!.gang)} beat ${qs.length - 1} rival(s) to ${asset.name} in ${districtOf(id)}.`,
        winners[0]!.gang,
      );
    else say(`${asset.name} in ${districtOf(id)} stayed on the street after a standoff.`);
  }

  // ---- 3b. threats: every member is lost if it fails, none if it works
  const threatQs = byAsset(["threaten"]);
  for (const id of Object.keys(threatQs).sort()) {
    const asset = s.assets[id]!;
    for (const q of threatQs[id]!) {
      const holder = asset.holder;
      if (holder === null || holder !== q.target || holder === q.gang || !s.gangs[holder]!.alive) {
        refund(q);
        continue;
      }
      offend(q.gang, holder, "threaten");
      loud.add(q.gang);
      warm(q.gang, asset.district, RULES.heat.gain.threaten, q.merc);
      const chance = Math.min(
        RULES.threatenMaxChance,
        threatenChance(s.assets, q.gang, asset.district, q.merc ? 0 : (ctx.mods[q.gang]?.threat ?? 0)) +
          (q.merc ? q.merc.stats.cha * RULES.mercThreatenPerCha : 0),
      );
      if (threatRng.next() < chance) {
        refund(q);
        if (q.merc) won.add(q.merc.id);
        dropHolder(asset);
        say(`${name(q.gang)} frightened ${asset.name} in ${districtOf(id)} out of ${name(holder)}'s pocket.`, q.gang);
      } else
        say(`${name(q.gang)}'s threat to ${asset.name} in ${districtOf(id)} fell flat; the crew was lost.`, q.gang);
    }
  }

  // ---- 4. attacks on buildings and coups on officials, pooled per asset
  const attackQs = byAsset(["attack", "coup"]);
  for (const id of Object.keys(attackQs).sort()) {
    const asset = s.assets[id]!;
    const defender = asset.holder;
    const qs = attackQs[id]!.filter((q) => {
      const ok =
        defender === q.target &&
        defender !== q.gang &&
        (defender === null || s.gangs[defender]!.alive) &&
        (q.action.kind === "coup") === (asset.kind === "official");
      if (!ok) refund(q);
      else {
        offend(q.gang, defender, q.action.kind === "coup" ? "coup" : "attack");
        loud.add(q.gang);
        warm(q.gang, asset.district, q.action.kind === "coup" ? RULES.heat.gain.coup : RULES.heat.gain.attack, q.merc);
      }
      return ok;
    });
    if (!qs.length) continue;
    const coup = asset.kind === "official";
    const verb = coup ? "coup against" : "attack on";
    // Technical mercs sabotage the garrison before the fight; the members knocked out are gone.
    // Grenades do the same for every gang that licensed them. A garrison with bots keeps its last ganger.
    const sabotage = qs.reduce(
      (n, q) => n + (q.merc ? q.merc.stats.tec * RULES.mercTecKill : (ctx.mods[q.gang]?.knock ?? 0)),
      0,
    );
    const dBots = defender ? botsOn(s.warbots, id) : [];
    const garrisonBefore = asset.garrison;
    if (sabotage > 0) asset.garrison = Math.max(dBots.length ? 1 : 0, asset.garrison - sabotage);
    const knocked = garrisonBefore - asset.garrison;
    const defGang = defender ? s.gangs[defender]! : null;
    const D = defenceOf(asset, defGang ? botsPower(dBots, defGang) : 0, defender ? (ctx.mods[defender]?.defence ?? 0) : 0);
    const members = qs.map((q) => (q.action as { members: number }).members);
    const A = qs.reduce(
      (sum, q, i) =>
        sum +
        (q.merc
          ? mercStrength(q.merc.stats)
          : (members[i]! + botsPower(q.bots ?? [], s.gangs[q.gang]!)) * strengthPerMember(ctx, q.gang, asset.district)),
      0,
    );
    const r = A + D > 0 ? A / (A + D) : 0.5;
    const attackerRate = Math.max(RULES.attackerLossFloor, RULES.attackerLossCeil * (1 - r));
    const defenderRate =
      Math.max(RULES.defenderLossFloor, RULES.defenderLossCeil * r) * (1 - (defender ? (ctx.mods[defender]?.casualty ?? 0) : 0));
    const rateOf = (q: Queued) => attackerRate * (1 - (ctx.mods[q.gang]?.casualty ?? 0));
    const survivors = members.map((m, i) => m - casualties(rateOf(qs[i]!), m));
    const botSurvivors = qs.map((q) => rollLosses(q.bots ?? [], rateOf(q)));
    const defenderLeft = asset.garrison - casualties(defenderRate, asset.garrison);
    const where = `${asset.name} in ${districtOf(id)}`;
    {
      // bodies and wreckage draw the police: casualties split by crew size, bots and knock-outs split evenly
      const lost = members.reduce((n, m, i) => n + m - survivors[i]!, 0) + (asset.garrison - defenderLeft);
      const weights = members.map((m) => Math.max(1, m));
      const wsum = weights.reduce((a, b) => a + b, 0);
      const botsIn = qs.reduce((n, q) => n + (q.bots?.length ?? 0), 0) + dBots.length;
      qs.forEach((q, i) =>
        warm(
          q.gang,
          asset.district,
          RULES.heat.gain.perCasualty * lost * (weights[i]! / wsum) +
            (RULES.heat.gain.perBot * botsIn + RULES.heat.gain.perKnock * knocked) / qs.length,
          q.merc,
        ),
      );
    }
    if (A <= D) {
      qs.forEach((q, i) => refund(q, survivors[i]));
      asset.garrison = defenderLeft;
      rollLosses(dBots, defenderRate); // the defenders' bots fight too
      say(
        `${qs.map((q) => name(q.gang)).join(" and ")} failed in the ${verb} ${where}${defender ? ` held by ${name(defender)}` : ""}.`,
        defender ?? undefined,
      );
    } else if (qs.length === 1) {
      if (defender) s.gangs[defender]!.free += defenderLeft;
      scrapBotsOn(id); // the defenders' bots have nowhere to retreat to
      asset.holder = qs[0]!.gang;
      asset.garrison = survivors[0]!;
      station(botSurvivors[0]!, asset, survivors[0]!);
      if (qs[0]!.merc) won.add(qs[0]!.merc.id);
      if (coup) {
        const old = asset.name;
        const person = personName(coupRng, new Set([old.slice((asset.title ?? "").length + 1)]));
        asset.name = `${asset.title} ${person}`;
        asset.loyalty = bribePrice(ctx, asset);
        say(`${name(qs[0]!.gang)} toppled ${old} and installed ${asset.name} in ${districtOf(id)}.`, qs[0]!.gang);
      } else say(`${name(qs[0]!.gang)} took ${where} from ${name(defender!)}.`, qs[0]!.gang);
    } else {
      if (defender) s.gangs[defender]!.free += defenderLeft;
      qs.forEach((q, i) => refund(q, survivors[i]));
      scrapBotsOn(id);
      asset.holder = null;
      asset.garrison = 0;
      say(`${where} was fought over by ${qs.length} gangs and fell to the street.`);
    }
  }

  // Bots that went out and were not stationed anywhere go home: their garrison if still held, else the HQ building.
  for (const id of deployed) {
    const b = s.warbots[id];
    if (!b || b.asset !== null) continue;
    const fits = (aid: AssetId | undefined) => {
      const a = aid ? s.assets[aid] : undefined;
      return a && a.holder === b.owner && a.garrison >= 1 ? a.id : null;
    };
    const hq = assetIds(s.assets).find((aid) => s.assets[aid]!.hq && s.assets[aid]!.holder === b.owner);
    const dest = fits(homes[id]) ?? fits(hq);
    if (dest) b.asset = dest;
    else {
      Reflect.deleteProperty(s.warbots, id);
      say(`A war bot of ${name(b.owner)} had nowhere to go home to and was scrapped.`, b.owner);
    }
  }

  // ---- 4b. mercs: injuries, then the day's contracts end and sealed bids decide tomorrow's
  for (const id of mercIds(s.mercs)) {
    const m = s.mercs[id]!;
    if (sent.has(id)) {
      const ok = won.has(id);
      if (mercRng.next() < mercInjuryChance(m.stats, ok)) {
        m.injuredUntil = s.day + 1 + RULES.mercInjuryDays;
        say(`${m.name} was hurt on the job and is laid up until day ${m.injuredUntil}.`, m.employer ?? undefined);
      }
    }
    m.employer = null;
  }
  for (const id of mercIds(s.mercs)) {
    const m = s.mercs[id]!;
    const valid = bids.filter(
      (b) => b.merc === id && s.gangs[b.gang]!.alive && b.credits >= mercFloor(m.stats) && mercAvailable(m, s.day + 1),
    );
    for (const b of bids) if (b.merc === id && !valid.includes(b)) s.gangs[b.gang]!.credits += b.credits;
    if (!valid.length) continue;
    const top = Math.max(...valid.map((b) => b.credits));
    const best = valid.filter((b) => b.credits === top);
    for (const b of valid) if (!(best.length === 1 && best[0] === b)) s.gangs[b.gang]!.credits += b.credits;
    if (best.length === 1) {
      m.employer = best[0]!.gang;
      say(`${name(m.employer)} signed ${m.name} for tomorrow.`, m.employer);
    }
  }

  // ---- 4c. diplomacy: loans and truces that end, returns, new loans, then truce proposals
  const giveBack = (loan: Loan): number => {
    const b = s.gangs[loan.borrower]!;
    let need = loan.members;
    const fromFree = Math.min(need, b.free);
    b.free -= fromFree;
    need -= fromFree;
    const held = assetIds(s.assets)
      .map((id) => s.assets[id]!)
      .filter((a) => a.holder === b.id)
      .sort((x, y) => x.points - y.points || (x.id < y.id ? -1 : 1));
    for (const a of held) {
      if (need <= 0) break;
      const take = Math.min(need, a.garrison - 1); // a garrison keeps one member while there is another way
      if (take > 0) {
        a.garrison -= take;
        need -= take;
      }
    }
    for (const a of held) {
      if (need <= 0) break;
      if (a.garrison <= 0 || a.holder !== b.id) continue;
      const take = Math.min(need, a.garrison);
      need -= take;
      b.free += a.garrison - take; // the rest of that garrison goes back to the pool
      scrapBotsOn(a.id);
      a.holder = null;
      a.garrison = 0;
    }
    s.gangs[loan.lender]!.free += loan.members - need;
    return loan.members - need;
  };
  type Ending = "return" | "forfeit" | "borrower-broke" | "lender-broke";
  const settle = (loan: Loan, how: Ending) => {
    s.loans = s.loans.filter((l) => l !== loan);
    const lender = s.gangs[loan.lender]!;
    const borrower = s.gangs[loan.borrower]!;
    const pair = `${lender.name} and ${borrower.name}`;
    if (how === "forfeit") {
      lender.credits += loan.deposit;
      bumpRegard(loan.lender, loan.borrower, -RULES.loanDefaultPenalty);
      say(`${borrower.name} kept ${loan.members} of ${lender.name}'s members and lost the deposit.`, loan.borrower);
      return;
    }
    const returned = giveBack(loan);
    if (how === "lender-broke") {
      borrower.credits += loan.deposit;
      say(`${pair} ended their loan: ${returned} members went home and the deposit was refunded.`, loan.borrower);
    } else if (how === "borrower-broke" || returned < loan.members) {
      lender.credits += loan.deposit;
      if (how === "return") bumpRegard(loan.lender, loan.borrower, -RULES.loanDefaultPenalty);
      say(
        `${borrower.name} gave back ${returned} of ${loan.members} members and lost the deposit to ${lender.name}.`,
        loan.borrower,
      );
    } else {
      borrower.credits += loan.deposit;
      bumpRegard(loan.lender, loan.borrower, RULES.loanReturnBonus);
      say(
        `${borrower.name} returned ${loan.members} members to ${lender.name} and got the deposit back.`,
        loan.borrower,
      );
    }
  };
  const loanOf = (id: string) => s.loans.find((l) => l.id === id);
  for (const g of order)
    for (const d of diplomacy.filter((x) => x.gang === g)) {
      const a = d.action;
      if (a.kind !== "return" && a.kind !== "forfeit") continue;
      const loan = loanOf(a.loan);
      if (loan && loan.borrower === g) settle(loan, a.kind);
    }
  // a broken truce ends its loans
  for (const loan of [...s.loans]) {
    if (truceBetween(s.truces, loan.lender, loan.borrower)) continue;
    const breach = breaches.find(
      (b) => [b.truce.a, b.truce.b].includes(loan.lender) && [b.truce.a, b.truce.b].includes(loan.borrower),
    );
    settle(loan, breach?.breaker === loan.borrower ? "borrower-broke" : "lender-broke");
  }
  // a truce that ran its course
  for (const t of [...s.truces]) {
    if (t.until !== s.day) continue;
    for (const loan of s.loans.filter((l) => truceBetween([t], l.lender, l.borrower))) settle(loan, "return");
    s.truces = s.truces.filter((x) => x !== t);
    bumpRegard(t.a, t.b, RULES.truceKeptBonus);
    bumpRegard(t.b, t.a, RULES.truceKeptBonus);
    say(`The truce between ${name(t.a)} and ${name(t.b)} ran its course.`, t.a);
  }
  for (const g of order)
    for (const d of diplomacy.filter((x) => x.gang === g)) {
      const a = d.action;
      if (a.kind !== "borrow") continue;
      const lender = s.gangs[a.from]!;
      const truce = activeTruce(s.truces, g, a.from, s.day);
      if (!truce || truce.until <= s.day || !lender.alive || lender.free < a.members) {
        s.gangs[g]!.credits += a.credits;
        say(`${lender.name} would not lend ${name(g)} ${a.members} members.`, g);
        continue;
      }
      lender.free -= a.members;
      s.gangs[g]!.free += a.members;
      s.loans.push({
        id: `${a.from}>${g}@${s.day}`,
        lender: a.from,
        borrower: g,
        members: a.members,
        deposit: a.credits,
        until: truce.until,
      });
      say(`${lender.name} lent ${name(g)} ${a.members} members until day ${truce.until}.`, g);
    }
  // CEO loans: repayments first (a CEO can be repaid and asked again the same day only on a later day)
  for (const g of order)
    for (const d of diplomacy.filter((x) => x.gang === g)) {
      const a = d.action;
      if (a.kind !== "ceo-repay") continue;
      const debt = s.ceoLoans.find((l) => l.asset === a.asset && l.borrower === g);
      if (!debt) {
        s.gangs[g]!.credits += a.credits;
        continue;
      }
      s.ceoLoans = s.ceoLoans.filter((l) => l !== debt);
      say(`${name(g)} paid back ¥$${a.credits} to ${s.assets[a.asset]!.title}.`, g);
    }
  for (const g of order)
    for (const d of diplomacy.filter((x) => x.gang === g)) {
      const a = d.action;
      if (a.kind !== "ceo-loan") continue;
      const ceo = s.assets[a.asset]!;
      if (ceo.holder !== g || s.ceoLoans.some((l) => l.asset === ceo.id)) continue;
      const sum = ceoLoanFor(ceo);
      s.gangs[g]!.credits = round2(s.gangs[g]!.credits + sum);
      s.ceoLoans.push({ asset: ceo.id, borrower: g, owed: sum, nextDue: s.day + RULES.ceoLoanInterval });
      say(`${ceo.title} lent ${name(g)} ¥$${sum}.`, g);
    }
  for (const g of order)
    for (const d of diplomacy.filter((x) => x.gang === g)) {
      const a = d.action;
      if (a.kind !== "truce") continue;
      const target = s.gangs[a.with]!;
      if (!target.alive || truceBetween(s.truces, g, a.with)) continue;
      if (diplomacyRng.next() < truceChance(s, g, a.with)) {
        s.truces.push({ a: g, b: a.with, from: s.day + 1, until: s.day + RULES.truceDays });
        say(`${target.name} agreed to a truce with ${name(g)} for ${RULES.truceDays} days.`, g);
      } else {
        (s.refusedUntil[a.with] ??= {})[g] = s.day + 1 + RULES.truceCooldownDays;
        say(`${target.name} turned down a truce with ${name(g)}.`, g);
      }
    }

  // ---- 5. control, then income and recruits
  s.control = computeControl(s.control, s.assets, s.gangs, s.world);
  for (const g of alive) {
    const gang = s.gangs[g]!;
    gang.credits = round2(gang.credits + incomeFor(s, g));
    gang.free += gang.pendingHire;
    gang.pendingHire = 0;
    gang.carry += recruitsFor(s, g);
    const whole = Math.floor(gang.carry);
    gang.carry -= whole;
    gang.free += whole;
  }

  // weekly interest on CEO loans: what the stash cannot cover is added to the debt
  for (const loan of s.ceoLoans) {
    if (loan.nextDue > s.day || !s.gangs[loan.borrower]!.alive) continue;
    const gang = s.gangs[loan.borrower]!;
    const interest = round2(loan.owed * RULES.ceoLoanInterest);
    const paid = Math.min(interest, gang.credits);
    gang.credits = round2(gang.credits - paid);
    loan.owed = round2(loan.owed + interest - paid);
    loan.nextDue = s.day + RULES.ceoLoanInterval;
    say(
      paid < interest
        ? `${gang.name} could only pay ${paid} of ${interest} interest to ${s.assets[loan.asset]!.title}; the rest was added to the debt.`
        : `${gang.name} paid ${interest} interest to ${s.assets[loan.asset]!.title}.`,
      loan.borrower,
    );
  }

  // ---- 6. salaries; when credits run out members desert, free ones first, then whole garrisons (smallest assets first)
  // Bots cost upkeep, paid before wages. A gang that cannot pay it scraps its cheapest bots until it can.
  for (const g of alive) {
    const gang = s.gangs[g]!;
    const mine = botsOf(s.warbots, g).sort(
      (x, y) =>
        (upgradeDef(x.model)?.model?.upkeep ?? 0) - (upgradeDef(y.model)?.model?.upkeep ?? 0) || (x.id < y.id ? -1 : 1),
    );
    let upkeep = botUpkeep(mine);
    let scrapped = 0;
    while (upkeep > gang.credits && mine.length) {
      const b = mine.shift()!;
      upkeep -= upgradeDef(b.model)?.model?.upkeep ?? 0;
      Reflect.deleteProperty(s.warbots, b.id);
      scrapped++;
    }
    gang.credits = round2(gang.credits - upkeep);
    if (scrapped) say(`${name(g)} could not keep up its war bots: ${scrapped} were scrapped.`, g);
  }
  for (const g of alive) {
    const gang = s.gangs[g]!;
    const salary = salaryFor(totalMembers(s.assets, gang));
    if (gang.credits >= salary) {
      gang.credits = round2(gang.credits - salary);
      continue;
    }
    let need = ceilSafe((salary - gang.credits) / RULES.salaryPerMember);
    const quitting = need;
    gang.credits = 0;
    const fromFree = Math.min(need, gang.free);
    gang.free -= fromFree;
    need -= fromFree;
    const held = assetIds(s.assets)
      .map((id) => s.assets[id]!)
      .filter((a) => a.holder === g)
      .sort((x, y) => x.points - y.points || (x.id < y.id ? -1 : 1));
    for (const a of held) {
      if (need <= 0) break;
      const leaves = Math.min(need, a.garrison);
      need -= leaves;
      gang.free += a.garrison - leaves; // the rest of that garrison goes back to the pool
      scrapBotsOn(a.id);
      a.holder = null;
      a.garrison = 0;
    }
    say(`${name(g)} could not pay its crew: ${quitting - Math.max(0, need)} members deserted.`, g);
  }

  // ---- 6a. licence fees: a fee that cannot be paid lapses the licence (bots already built stay, their modules go dark)
  for (const g of alive) {
    const gang = s.gangs[g]!;
    for (const id of Object.keys(gang.licenses).sort()) {
      if (gang.licenses[id]! > s.day) continue;
      const def = upgradeDef(id)!;
      const fee = licenceFee(s.assets, g, def);
      if (gang.credits >= fee) {
        gang.credits = round2(gang.credits - fee);
        gang.licenses[id] = s.day + RULES.licenceFeeInterval;
      } else {
        Reflect.deleteProperty(gang.licenses, id);
        say(`${gang.name} could not pay ${def.corp} ¥$${fee}: the ${def.name} licence lapsed.`, g);
      }
    }
  }

  // ---- 6b. savings interest, on each pay day: on whatever is left after salaries
  if (s.day % RULES.savingsInterval === 0) {
    for (const g of alive) {
      const gang = s.gangs[g]!;
      const interest = interestFor(gang.credits);
      if (interest <= 0) continue;
      gang.credits = round2(gang.credits + interest);
      say(`${gang.name} earned ¥$${interest} in interest on its savings.`, g);
    }
  }

  // ---- 6c. bots ordered today arrive, if their garrison still has a ganger and the gang is under its cap
  s.control = computeControl(s.control, s.assets, s.gangs, s.world);
  for (const g of order)
    for (const d of deliveries.filter((x) => x.gang === g)) {
      const gang = s.gangs[g]!;
      const asset = s.assets[d.asset]!;
      if (
        gang.alive &&
        asset.holder === g &&
        asset.garrison >= 1 &&
        (botsOn(s.warbots, asset.id).length + 1) * RULES.botPilots <= asset.garrison &&
        botsOf(s.warbots, g).length < botCap(s.control, g) &&
        gang.licenses[d.model] !== undefined
      ) {
        const id = `wb${s.nextWarBot++}`;
        s.warbots[id] = { id, owner: g, model: d.model, modules: [], asset: asset.id };
        say(`${name(g)} fielded a ${upgradeDef(d.model)!.name} at ${asset.name} in ${districtOf(asset.id)}.`, g);
      } else gang.credits = round2(gang.credits + d.credits);
    }

  // ---- 7. control again, then eliminations: a gang that controls no district is out for good
  s.control = computeControl(s.control, s.assets, s.gangs, s.world);
  for (const g of alive) {
    const gang = s.gangs[g]!;
    if (controlledBy(s.control, g).length > 0) continue;
    gang.alive = false;
    gang.eliminatedOnDay = s.day;
    gang.free = 0;
    gang.pendingHire = 0;
    gang.licenses = {};
    for (const id of assetIds(s.assets))
      if (s.assets[id]!.holder === g) Object.assign(s.assets[id]!, { holder: null, garrison: 0 });
    for (const b of botsOf(s.warbots, g)) Reflect.deleteProperty(s.warbots, b.id);
    for (const id of mercIds(s.mercs)) if (s.mercs[id]!.employer === g) s.mercs[id]!.employer = null;
    for (const loan of s.loans.filter((l) => l.borrower === g || l.lender === g))
      s.gangs[loan.borrower === g ? loan.lender : loan.borrower]!.credits += loan.deposit; // a dead gang's crew is gone
    s.loans = s.loans.filter((l) => l.borrower !== g && l.lender !== g);
    s.truces = s.truces.filter((t) => t.a !== g && t.b !== g);
    s.ceoLoans = s.ceoLoans.filter((l) => l.borrower !== g);
    say(`${gang.name} is finished: it controls no district.`, g);
  }
  s.control = computeControl(s.control, s.assets, s.gangs, s.world);
  for (const d of districtIds(s.world)) {
    const was = controlBefore[d] ?? null;
    const now = s.control[d] ?? null;
    if (was !== now && now) say(`${name(now)} took control of ${s.world.districts[d]!.name}.`, now);
    else if (was !== now && was && s.gangs[was]!.alive)
      say(`${name(was)} lost control of ${s.world.districts[d]!.name}.`, was);
  }

  // ---- 7b. heat: lockdowns that ran their course end, yesterday's heat cools, then today's gains are added; tiers follow
  for (const l of s.shpd.lockdowns.filter((x) => x.until <= s.day)) {
    const h = s.heat[l.gang]?.[l.district];
    if (h !== undefined && h > RULES.heat.lockdown.resetHeat) s.heat[l.gang]![l.district] = RULES.heat.lockdown.resetHeat;
    if (s.gangs[l.gang]?.alive)
      say(`The SHPD lifted the lockdown of ${s.world.districts[l.district]!.name} against ${name(l.gang)}.`, l.gang);
  }
  s.shpd.lockdowns = s.shpd.lockdowns.filter((x) => x.until > s.day);
  for (const g of gangIds(s.gangs)) {
    const gang = s.gangs[g]!;
    if (!gang.alive) {
      delete s.heat[g];
      delete s.shpd.tiers[g];
      s.shpd.lockdowns = s.shpd.lockdowns.filter((l) => l.gang !== g);
      continue;
    }
    // payoffs come off first; heat that is already gone (a raid's relief) is not charged for
    for (const q of queued) {
      if (q.gang !== g || q.action.kind !== "payoff") continue;
      const p = q.action;
      const removed = Math.min(p.heat, s.heat[g]?.[p.district] ?? 0);
      coolDistrict(s.heat, g, p.district, removed);
      gang.credits = round2(gang.credits + p.credits - (p.credits * removed) / p.heat);
      if (g === s.player && removed > 0)
        say(`You paid the SHPD off in ${s.world.districts[p.district]!.name}: ${round2(removed)} heat gone.`, g);
    }
    s.heat[g] = settleHeat(s.heat[g], heatLedger[g] ?? {}, !loud.has(g));
    const was = s.shpd.tiers[g] ?? "quiet";
    const now = heatTier(heatTotal(s.heat[g]), was);
    s.shpd.tiers[g] = now;
    if (now !== was && tierRank(now) > tierRank(was))
      say(`The SHPD is on ${name(g)}: ${now} (heat ${heatTotal(s.heat[g])}).`, g);
  }
  for (const g of gangIds(s.gangs)) {
    const esc = s.shpd.escalation[g];
    if (esc && (esc.until < s.day || !s.gangs[g]!.alive)) delete s.shpd.escalation[g];
  }

  // ---- 7b2. lockdown: a gang at the top tier has its hottest district sealed from tomorrow, for a few days
  if (RULES.heat.lockdown.enabled)
    for (const g of gangIds(s.gangs)) {
      if (!s.gangs[g]!.alive || s.shpd.tiers[g] !== "lockdown" || s.shpd.lockdowns.some((l) => l.gang === g)) continue;
      const rows = s.heat[g] ?? {};
      const hottest = Object.keys(rows).sort((a, b) => rows[b]! - rows[a]! || (a < b ? -1 : 1))[0];
      if (!hottest) continue;
      s.shpd.lockdowns.push({ district: hottest, gang: g, until: s.day + RULES.heat.lockdown.days });
      say(
        `The SHPD has locked down ${s.world.districts[hottest]!.name} against ${name(g)} until day ${s.day + RULES.heat.lockdown.days}: no income, no recruits, no orders into it.`,
        g,
      );
    }

  // ---- 7c. warrants: gangs at Hunted or above are named buildings in their hottest districts; the raid comes tomorrow
  const holders = precinctHolders(s.assets);
  const named = new Set<AssetId>();
  for (const g of gangIds(s.gangs)) {
    if (!s.gangs[g]!.alive) continue;
    const tier = s.shpd.tiers[g] ?? "quiet";
    const gRng = shpdRng.fork(g);
    const count = warrantCount(tier, gRng.next());
    if (count === 0) continue;
    const total = heatTotal(s.heat[g]);
    const escalated = (s.shpd.escalation[g]?.until ?? -1) >= s.day;
    for (const asset of warrantTargets(s.assets, s.heat[g], g, tier, count, gRng, named)) {
      named.add(asset.id);
      const policing = policingOf(s.world.districts[asset.district]!, holders[asset.district] ?? []);
      const strength = raidStrength(tier, total, policing, asset.points, escalated);
      s.shpd.warrants.push({ id: `w${s.shpd.nextWarrant++}`, gang: g, asset: asset.id, strength, issuedDay: s.day });
      say(`The SHPD has a warrant for ${asset.name} in ${districtOf(asset.id)} (${name(g)}): raid strength ${strength}.`, g);
    }
  }

  // ---- 8. win and loss
  const survivors = gangIds(s.gangs).filter((g) => s.gangs[g]!.alive);
  const count = (g: GangId) => controlledBy(s.control, g).length;
  const points = (g: GangId) => {
    const by = assetsByDistrict(s.assets);
    return Object.values(by).reduce((sum, list) => sum + pointsHeld(list, g), 0);
  };
  const best = (gs: GangId[]) =>
    gs.slice().sort((a, b) => count(b) - count(a) || points(b) - points(a) || (a < b ? -1 : 1))[0]!;
  const core = coreDistrictId(s.world);
  const need = winThresholds(districtIds(s.world).length);
  const winners = survivors.filter(
    (g) => (s.control[core] === g && count(g) >= need.core) || count(g) - (s.control[core] === g ? 1 : 0) >= need.sweep,
  );
  if (s.player && !s.gangs[s.player]!.alive) {
    s.status = { kind: "over", winner: null, path: "player-eliminated" };
    say("You are out. The game is over.");
  } else if (winners.length) {
    const w = best(winners);
    s.status = { kind: "over", winner: w, path: s.control[core] === w && count(w) >= need.core ? "core" : "sweep" };
  } else if (survivors.length === 1) {
    s.status = { kind: "over", winner: survivors[0]!, path: "last-standing" };
  } else if (s.day >= RULES.dayLimit) {
    s.status = { kind: "over", winner: best(survivors), path: "day-limit" };
  }
  if (s.status.kind === "over") {
    const w = s.status.winner;
    say(w ? `${name(w)} wins (${s.status.path}).` : "The game is over.", w ?? undefined);
  } else s.day += 1;

  rng.next();
  s.rng = rng.state();
  s.log = s.log.slice(-RULES.logLimit);
  return s;
}
