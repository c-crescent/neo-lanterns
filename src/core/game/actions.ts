import { clone } from "../clone";
import type { AssetId, GameState, GangId, QueuedAction, WarBotId } from "../types";
import { RULES } from "./constants";
import { endDay } from "./resolve";
import { upgradeDef } from "./upgrades";
import {
  activeTruce,
  botCap,
  botsOf,
  botsOn,
  licenceBlock,
  licencePrice,
  isCeo,
  loanTerms,
  lockdownOf,
  makeContext,
  mercAvailable,
  mercBribeNeed,
  mercBribeOffer,
  mercFloor,
  minBribe,
  minCommit,
  reservation,
  threatenCost,
  truceBetween,
} from "./rules";
import { heatIn, payoffMax, payoffPrice, payoffRoom, settlePrice } from "./shpd";

/** Orders aimed at someone else's (or the street's) asset: refused while the SHPD has the district sealed. */
const aimed: ReadonlySet<string> = new Set(["community", "attack", "coup", "threaten", "bribe"]);

function lockdownRefusal(s: GameState, lock: { district: string; until: number }): string {
  return `The SHPD has ${s.world.districts[lock.district]?.name ?? lock.district} locked down until day ${lock.until}`;
}

/** What the player can do. Everything else (AI gangs, resolution) happens inside `end-turn`. */
export type Action =
  | { type: "choose-gang"; gang: GangId }
  | { type: "queue"; action: QueuedAction }
  | { type: "cancel"; index: number }
  | { type: "end-turn" };

export class InvalidActionError extends Error {}

export { reservation };

/** Why an action is not allowed right now, or null if it is. */
export function validate(s: GameState, act: Action): string | null {
  if (s.status.kind === "over") return "The game is over";
  if (act.type === "choose-gang") {
    if (s.status.kind !== "picking") return "A gang is already chosen";
    return s.gangs[act.gang] ? null : "No such gang";
  }
  if (s.status.kind !== "playing" || !s.player) return "Choose a gang first";
  const me = s.gangs[s.player]!;
  if (act.type === "end-turn") return null;
  if (act.type === "cancel") return s.queue[act.index] ? null : "Nothing to cancel";

  const q = act.action;
  if (q.kind === "hire") {
    if (!Number.isInteger(q.members) || q.members < 1) return "Hire at least 1 member";
    return me.credits >= q.members * RULES.hireCost ? null : "Not enough ¥$";
  }
  if (q.kind === "bid") {
    const m = s.mercs[q.merc];
    if (!m) return "No such merc";
    if (s.queue.some((x) => x.kind === "bid" && x.merc === q.merc)) return "Already bid on that merc";
    if (!mercAvailable(m, s.day + 1)) return `${m.name} is laid up until day ${m.injuredUntil}`;
    if (!Number.isInteger(q.credits) || q.credits < 1) return "Bid at least ¥$1";
    if (q.credits < mercFloor(m.stats)) return `${m.name} will not work for less than ¥$${mercFloor(m.stats)}`;
    return q.credits <= me.credits ? null : "Not enough ¥$";
  }
  if (q.kind === "truce") {
    const other = s.gangs[q.with];
    if (!other || other.id === me.id) return "No such gang";
    if (!other.alive) return "That gang is gone";
    if (truceBetween(s.truces, me.id, other.id)) return "You already have a truce";
    if (s.queue.some((x) => x.kind === "truce" && x.with === q.with)) return "Already proposed";
    const until = s.refusedUntil[other.id]?.[me.id] ?? 0;
    return s.day < until ? `${other.name} will not talk until day ${until}` : null;
  }
  if (q.kind === "borrow") {
    const lender = s.gangs[q.from];
    if (!lender || lender.id === me.id) return "No such gang";
    if (!lender.alive) return "That gang is gone";
    const truce = activeTruce(s.truces, me.id, lender.id, s.day);
    if (!truce || truce.until <= s.day) return "You need a truce that lasts past today";
    if (s.queue.some((x) => x.kind === "borrow" && x.from === q.from)) return "Already asked that gang";
    if (!Number.isInteger(q.members) || q.members < 1) return "Borrow at least 1 member";
    const terms = loanTerms(s, lender.id, me.id);
    if (q.members > terms.max) return `${lender.name} will lend at most ${terms.max}`;
    if (q.credits !== q.members * terms.perMember) return `The deposit is ¥$${q.members * terms.perMember}`;
    return q.credits <= me.credits ? null : "Not enough ¥$";
  }
  if (q.kind === "return" || q.kind === "forfeit") {
    const loan = s.loans.find((l) => l.id === q.loan);
    if (!loan || loan.borrower !== me.id) return "No such loan";
    return s.queue.some((x) => (x.kind === "return" || x.kind === "forfeit") && x.loan === q.loan)
      ? "Already decided"
      : null;
  }
  if (q.kind === "settle") {
    const w = s.shpd.warrants.find((x) => x.id === q.warrant);
    if (!w || w.gang !== me.id) return "No such warrant";
    if (s.queue.some((x) => x.kind === "settle" && x.warrant === q.warrant)) return "Already queued";
    if (s.queue.some((x) => x.kind === "payoff" && x.district === s.assets[w.asset]!.district))
      return "You are already paying off that district";
    const price = settlePrice(w.strength);
    if (q.credits !== price) return `Settling costs ¥$${price}`;
    return q.credits <= me.credits ? null : "Not enough ¥$";
  }
  if (q.kind === "payoff") {
    if (!s.world.districts[q.district]) return "No such district";
    const h = heatIn(s.heat, me.id, q.district);
    if (h <= 0) return "No heat there";
    if (s.queue.some((x) => x.kind === "payoff" && x.district === q.district)) return "Already queued";
    const settling = s.queue.some(
      (x) =>
        x.kind === "settle" &&
        s.assets[s.shpd.warrants.find((w) => w.id === x.warrant)?.asset ?? ""]?.district === q.district,
    );
    if (settling) return "Settling a warrant there already cools it";
    if (!Number.isInteger(q.heat) || q.heat < 1) return "Buy off at least 1 heat";
    if (q.heat > payoffMax(h)) return `Only ${payoffMax(h)} heat there`;
    const room = payoffRoom(s.queue);
    if (q.heat > room)
      return room > 0 ? `You can buy off ${room} more heat today` : `You can buy off at most ${RULES.heat.payoff.dailyCap} heat a day`;
    const price = payoffPrice(h, q.heat);
    if (q.credits !== price) return `That costs ¥$${price}`;
    return q.credits <= me.credits ? null : "Not enough ¥$";
  }
  if (q.kind === "deploy") return validateDeploy(s, me.id, q);
  if (q.kind === "license") {
    const def = upgradeDef(q.upgrade);
    const block = licenceBlock(me, def);
    if (block) return block;
    if (s.queue.some((x) => x.kind === "license" && x.upgrade === q.upgrade)) return "Already queued";
    const price = licencePrice(s.assets, me.id, def!);
    if (q.credits !== price) return `The licence costs ¥$${price}`;
    return q.credits <= me.credits ? null : "Not enough ¥$";
  }
  if (q.kind === "build-bot") return validateBuild(s, me.id, q);
  if (q.kind === "refit-bot") return validateRefit(s, me.id, q);
  if (q.kind === "move-bot") return validateMove(s, me.id, q);
  const asset = s.assets[q.asset];
  if (!asset) return "No such asset";
  if (s.queue.some((x) => x.kind === q.kind && "asset" in x && x.asset === q.asset)) return "Already queued";
  if (aimed.has(q.kind)) {
    const lock = lockdownOf(s, me.id, asset.district);
    if (lock) return lockdownRefusal(s, lock);
  }
  if (q.kind === "withdraw") {
    if (isCeo(asset)) return "You cannot walk away from a CEO";
    if (asset.holder !== me.id) return "You do not hold that";
    return botsAfter(s, asset.id) > 0 ? "Move the bots out first" : null;
  }
  if (q.kind === "ceo-loan") {
    if (!isCeo(asset)) return "Only a CEO can lend";
    if (asset.holder !== me.id) return "You do not hold that";
    if (s.ceoLoans.some((l) => l.asset === asset.id)) return "Pay back the last loan first";
    return null;
  }
  if (q.kind === "ceo-repay") {
    const debt = s.ceoLoans.find((l) => l.asset === asset.id && l.borrower === me.id);
    if (!debt) return "You owe that CEO nothing";
    if (q.credits !== debt.owed) return `The debt is ¥$${debt.owed}`;
    return q.credits <= me.credits ? null : "Not enough ¥$";
  }
  if (q.kind === "bribe") {
    if (asset.kind !== "official") return "Bribe works on officials";
    if (asset.holder === me.id) return "You already hold that";
    if (asset.holder !== null && !s.gangs[asset.holder]!.alive) return "That gang is gone";
    if (!Number.isInteger(q.credits) || q.credits < 1) return "Offer at least ¥$1";
    if (q.credits > me.credits) return "Not enough ¥$";
    const need = minBribe(makeContext(s), asset, me.id);
    return q.credits >= need ? null : `Needs an offer of at least ¥$${need}`;
  }
  if (!Number.isInteger(q.members) || q.members < 1) return "Commit at least 1 member";
  if (q.kind === "reduce") {
    if (asset.holder !== me.id) return "You do not hold that";
    if (q.members > asset.garrison - 1) return "A garrison keeps at least 1 member";
    return botsAfter(s, asset.id) * RULES.botPilots <= gangersAfter(s, asset.id) - q.members
      ? null
      : "Its bots need their pilots: move them out first";
  }
  if (q.members > me.free) return "Not enough free members";
  if ((q.kind === "community" || q.kind === "attack" || q.kind === "coup") && q.bots?.length) {
    const bad = validateBots(s, me.id, q.bots, q.members);
    if (bad) return bad;
  }
  switch (q.kind) {
    case "community": {
      if (asset.kind !== "building") return "Community works on buildings";
      if (asset.holder !== null) return "Only street assets can be taken this way";
      const need = minCommit(makeContext(s), me.id, asset);
      return q.members >= need ? null : `Needs at least ${need} members here`;
    }
    case "attack":
      if (asset.kind !== "building") return "Use a coup on officials";
      if (asset.holder === null || asset.holder === me.id) return "Attack a rival's asset";
      return s.gangs[asset.holder]!.alive ? null : "That gang is gone";
    case "coup":
      if (asset.kind !== "official") return "A coup targets officials";
      if (asset.holder === me.id) return "You already hold that";
      return asset.holder === null || s.gangs[asset.holder]!.alive ? null : "That gang is gone";
    case "threaten": {
      if (asset.kind !== "official") return "Threats target officials";
      if (asset.holder === null || asset.holder === me.id) return "Threaten an official a rival holds";
      if (!s.gangs[asset.holder]!.alive) return "That gang is gone";
      const cost = threatenCost(asset);
      return q.members === cost ? null : `A threat takes exactly ${cost} members`;
    }
    case "reinforce":
      return asset.holder === me.id ? null : "You do not hold that";
  }
}

// ---- war bots

/** Bots (by id) already spoken for in today's queue: sent on an order, moved or refitted. */
function busyBots(s: GameState): Set<WarBotId> {
  const busy = new Set<WarBotId>();
  for (const x of s.queue) {
    if ((x.kind === "community" || x.kind === "attack" || x.kind === "coup") && x.bots) x.bots.forEach((b) => busy.add(b));
    if (x.kind === "move-bot") busy.add(x.bot);
  }
  return busy;
}

/** Bots that will be on an asset once today's queued builds, moves and sorties are done. */
function botsAfter(s: GameState, asset: AssetId): number {
  const busy = busyBots(s);
  let n = botsOn(s.warbots, asset).filter((b) => !busy.has(b.id)).length;
  for (const x of s.queue) {
    if (x.kind === "build-bot" && x.asset === asset) n++;
    if (x.kind === "move-bot" && x.to === asset) n++;
  }
  return n;
}

/** Members that will be stationed on an asset after today's queued reductions. */
function gangersAfter(s: GameState, asset: AssetId): number {
  let n = s.assets[asset]!.garrison;
  for (const x of s.queue) if (x.kind === "reduce" && x.asset === asset) n -= x.members;
  return n;
}

/** Bots sent along on an order: owned, stationed, not already busy, and one pilot each among the members committed. */
function validateBots(s: GameState, me: GangId, bots: readonly WarBotId[], members: number): string | null {
  if (new Set(bots).size !== bots.length) return "A bot can go only once";
  if (bots.length * RULES.botPilots > members) return `Each bot needs ${RULES.botPilots} member(s) to pilot it`;
  const busy = busyBots(s);
  for (const id of bots) {
    const b = s.warbots[id];
    if (!b || b.owner !== me || b.asset === null) return "No such bot";
    if (busy.has(id)) return "That bot already has orders today";
  }
  return null;
}

function validateBuild(s: GameState, me: GangId, q: Extract<QueuedAction, { kind: "build-bot" }>): string | null {
  const gang = s.gangs[me]!;
  const model = upgradeDef(q.model)?.model;
  if (!model) return "That is not a bot model";
  if (gang.licenses[q.model] === undefined) return "License that model first";
  const asset = s.assets[q.asset];
  if (!asset || asset.holder !== me) return "You do not hold that";
  if (asset.garrison < 1) return "A bot needs a ganger on the asset";
  const queued = s.queue.filter((x) => x.kind === "build-bot").length;
  if (queued >= RULES.botBatchMax) return `You can order ${RULES.botBatchMax} bots a day`;
  if (botsOf(s.warbots, me).length + queued >= botCap(s.control, me)) return "You are at your bot limit: hold more districts";
  if ((botsAfter(s, asset.id) + 1) * RULES.botPilots > gangersAfter(s, asset.id)) return "That garrison has no pilot for another bot";
  if (q.credits !== model.cost) return `The bot costs ¥$${model.cost}`;
  return q.credits <= gang.credits ? null : "Not enough ¥$";
}

function validateRefit(s: GameState, me: GangId, q: Extract<QueuedAction, { kind: "refit-bot" }>): string | null {
  const gang = s.gangs[me]!;
  const bot = s.warbots[q.bot];
  if (!bot || bot.owner !== me) return "No such bot";
  const mod = upgradeDef(q.module)?.module;
  if (!mod) return "That is not a bot module";
  if (gang.licenses[q.module] === undefined) return "License that module first";
  const queued = s.queue.filter((x) => x.kind === "refit-bot" && x.bot === q.bot);
  if (bot.modules.includes(q.module) || queued.some((x) => x.kind === "refit-bot" && x.module === q.module))
    return "That bot already has it";
  if (bot.modules.length + queued.length >= RULES.botSlots) return "That bot has no free slot";
  if (q.credits !== mod.cost) return `The module costs ¥$${mod.cost}`;
  return q.credits <= gang.credits ? null : "Not enough ¥$";
}

function validateMove(s: GameState, me: GangId, q: Extract<QueuedAction, { kind: "move-bot" }>): string | null {
  const bot = s.warbots[q.bot];
  if (!bot || bot.owner !== me || bot.asset === null) return "No such bot";
  if (busyBots(s).has(q.bot)) return "That bot already has orders today";
  const to = s.assets[q.to];
  if (!to || to.holder !== me) return "You do not hold that";
  if (to.id === bot.asset) return "It is already there";
  if (to.garrison < 1) return "A bot needs a ganger on the asset";
  return (botsAfter(s, to.id) + 1) * RULES.botPilots <= gangersAfter(s, to.id) ? null : "That garrison has no pilot for another bot";
}

/** Why a merc cannot be sent on this order, or null. The merc works alone: no members or credits are needed. */
function validateDeploy(s: GameState, me: GangId, q: Extract<QueuedAction, { kind: "deploy" }>): string | null {
  const m = s.mercs[q.merc];
  if (!m) return "No such merc";
  if (m.employer !== me) return "That merc does not work for you today";
  if (s.queue.some((x) => x.kind === "deploy" && (x.merc === q.merc || x.asset === q.asset)))
    return "That merc, or that target, already has a job today";
  const asset = s.assets[q.asset];
  if (!asset) return "No such asset";
  const lock = lockdownOf(s, me, asset.district);
  if (lock) return lockdownRefusal(s, lock);
  const holderAlive = asset.holder === null || s.gangs[asset.holder]!.alive;
  if (!holderAlive) return "That gang is gone";
  if (asset.holder === me) return "You already hold that";
  const official = asset.kind === "official";
  switch (q.order) {
    case "community":
      return !official && asset.holder === null ? null : "Community works on street buildings";
    case "attack":
      return !official && asset.holder !== null ? null : "Attack a rival's building";
    case "coup":
      return official ? null : "A coup targets officials";
    case "threaten":
      return official && asset.holder !== null ? null : "Threaten an official a rival holds";
    case "bribe": {
      if (!official) return "Bribe works on officials";
      const need = mercBribeNeed(minBribe(makeContext(s), asset), m.stats);
      return mercBribeOffer(m.stats) >= need ? null : `${m.name} cannot charm that one (needs ¥$${need}' worth)`;
    }
  }
}

/** Pure: returns the new state and leaves `prev` alone. Throws InvalidActionError for an illegal action. */
export function step(prev: GameState, act: Action): GameState {
  const err = validate(prev, act);
  if (err) throw new InvalidActionError(err);
  if (act.type === "end-turn") return endDay(prev);
  const s = clone(prev);
  switch (act.type) {
    case "choose-gang":
      s.player = act.gang;
      s.status = { kind: "playing" };
      s.log.push({ day: s.day, text: `You lead ${s.gangs[act.gang]!.name}.`, gang: act.gang });
      break;
    case "queue": {
      const me = s.gangs[s.player!]!;
      const r = reservation(act.action);
      me.free -= r.members;
      me.credits -= r.credits;
      // Recruits stack: one entry with the total, so one cancel undoes them all.
      const open = act.action.kind === "hire" ? s.queue.find((x) => x.kind === "hire") : undefined;
      if (open && open.kind === "hire" && act.action.kind === "hire") open.members += act.action.members;
      else s.queue.push(act.action);
      break;
    }
    case "cancel": {
      const me = s.gangs[s.player!]!;
      const r = reservation(s.queue[act.index]!);
      me.free += r.members;
      me.credits += r.credits;
      s.queue.splice(act.index, 1);
      break;
    }
  }
  return s;
}
