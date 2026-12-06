import { clone } from "../clone";
import type { GameState, GangId, QueuedAction } from "../types";
import { RULES } from "./constants";
import { endDay } from "./resolve";
import {
  activeTruce,
  isCeo,
  loanTerms,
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
  if (q.kind === "deploy") return validateDeploy(s, me.id, q);
  const asset = s.assets[q.asset];
  if (!asset) return "No such asset";
  if (s.queue.some((x) => x.kind === q.kind && "asset" in x && x.asset === q.asset)) return "Already queued";
  if (q.kind === "withdraw") {
    if (isCeo(asset)) return "You cannot walk away from a CEO";
    return asset.holder === me.id ? null : "You do not hold that";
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
    const need = minBribe(makeContext(s), asset);
    return q.credits >= need ? null : `Needs an offer of at least ¥$${need}`;
  }
  if (!Number.isInteger(q.members) || q.members < 1) return "Commit at least 1 member";
  if (q.kind === "reduce") {
    if (asset.holder !== me.id) return "You do not hold that";
    return q.members <= asset.garrison - 1 ? null : "A garrison keeps at least 1 member";
  }
  if (q.members > me.free) return "Not enough free members";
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

/** Why a merc cannot be sent on this order, or null. The merc works alone: no members or credits are needed. */
function validateDeploy(s: GameState, me: GangId, q: Extract<QueuedAction, { kind: "deploy" }>): string | null {
  const m = s.mercs[q.merc];
  if (!m) return "No such merc";
  if (m.employer !== me) return "That merc does not work for you today";
  if (s.queue.some((x) => x.kind === "deploy" && (x.merc === q.merc || x.asset === q.asset)))
    return "That merc, or that target, already has a job today";
  const asset = s.assets[q.asset];
  if (!asset) return "No such asset";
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
