import { clone } from "../clone";
import type { GameState, GangId, QueuedAction } from "../types";
import { RULES } from "./constants";
import { endDay } from "./resolve";
import { makeContext, minCommit, reservation } from "./rules";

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
    return me.credits >= q.members * RULES.hireCost ? null : "Not enough credits";
  }
  const asset = s.assets[q.asset];
  if (!asset) return "No such asset";
  if (s.queue.some((x) => x.kind === q.kind && "asset" in x && x.asset === q.asset)) return "Already queued";
  if (q.kind === "withdraw") return asset.holder === me.id ? null : "You do not hold that";
  if (!Number.isInteger(q.members) || q.members < 1) return "Commit at least 1 member";
  if (q.kind === "reduce") {
    if (asset.holder !== me.id) return "You do not hold that";
    return q.members <= asset.garrison - 1 ? null : "A garrison keeps at least 1 member";
  }
  if (q.members > me.free) return "Not enough free members";
  switch (q.kind) {
    case "bribe":
    case "community": {
      if (asset.holder !== null) return "Only street assets can be taken this way";
      if ((q.kind === "bribe") !== (asset.kind === "official"))
        return q.kind === "bribe" ? "Bribe works on officials" : "Community works on buildings";
      const need = minCommit(makeContext(s), me.id, q.kind, asset);
      return q.members >= need ? null : `Needs at least ${need} members here`;
    }
    case "attack":
      if (asset.holder === null || asset.holder === me.id) return "Attack a rival's asset";
      return s.gangs[asset.holder]!.alive ? null : "That gang is gone";
    case "reinforce":
      return asset.holder === me.id ? null : "You do not hold that";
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
      s.queue.push(act.action);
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
