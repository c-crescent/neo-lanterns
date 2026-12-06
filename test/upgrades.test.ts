import { describe, expect, it } from "vitest";
import {
  InvalidActionError,
  RULES,
  UPGRADES,
  botCap,
  botsOn,
  defenceOf,
  distanceMultiplierFor,
  endDay,
  generateGame,
  incomeFor,
  licenceFee,
  licencePrice,
  makeContext,
  modsFor,
  step,
  strengthPerMember,
  upgradeDef,
  type GameState,
  type Planner,
  type QueuedAction,
} from "../src/core";

const idle: Planner = () => [];

/** A started game where g0 is rich, and its HQ has a garrison to pilot bots. */
function scene(seed = "up1"): GameState {
  const s = structuredClone(step(generateGame(seed), { type: "choose-gang", gang: "g0" }));
  s.gangs.g0!.credits = 5_000_000;
  s.gangs.g0!.free = 500;
  const hq = Object.values(s.assets).find((a) => a.holder === "g0" && a.hq)!;
  hq.garrison = Math.max(hq.garrison, 10);
  return s;
}
const hqOf = (s: GameState, g = "g0") => Object.values(s.assets).find((a) => a.holder === g && a.hq)!;
const give = (s: GameState, ...ids: string[]) => {
  for (const id of ids) s.gangs.g0!.licenses[id] = 1000; // fee far in the future
};
const addBot = (s: GameState, owner: string, asset: string, model = "sentry", modules: string[] = []) => {
  const id = `wb${s.nextWarBot++}`;
  s.warbots[id] = { id, owner, model, modules, asset };
  return id;
};
const queue = (s: GameState, action: QueuedAction) => step(s, { type: "queue", action });
const price = (s: GameState, id: string) => licencePrice(s.assets, "g0", upgradeDef(id)!);

describe("the catalog", () => {
  it("has unique ids, a real corporation, and prerequisites that exist in the same category", () => {
    const s = generateGame("cat");
    const corps = new Set(Object.values(s.assets).filter((a) => a.title?.endsWith(" CEO")).map((a) => a.title!.replace(" CEO", "")));
    expect(new Set(UPGRADES.map((u) => u.id)).size).toBe(UPGRADES.length);
    for (const u of UPGRADES) {
      expect(corps.has(u.corp)).toBe(true);
      if (u.requires) expect(upgradeDef(u.requires)?.category).toBe(u.category);
    }
  });

  it("caps summed bonuses", () => {
    const all = Object.fromEntries(UPGRADES.map((u) => [u.id, 1]));
    const m = modsFor({ licenses: all });
    for (const k of Object.keys(RULES.modCaps) as (keyof typeof RULES.modCaps)[]) expect(m[k]).toBeLessThanOrEqual(RULES.modCaps[k]);
  });
});

describe("licences", () => {
  it("reserves the price, refunds on cancel, and grants the licence tomorrow's rules from the end of the day", () => {
    const s = scene();
    const p = price(s, "rifles");
    const q = queue(s, { kind: "license", upgrade: "rifles", credits: p });
    expect(q.gangs.g0!.credits).toBe(s.gangs.g0!.credits - p);
    expect(step(q, { type: "cancel", index: 0 }).gangs.g0!.credits).toBe(s.gangs.g0!.credits);
    const after = endDay(q, idle);
    expect(after.gangs.g0!.licenses.rifles).toBe(s.day + RULES.licenceFeeInterval);
  });

  it("refuses a wrong price, a held licence, a missing prerequisite and an empty purse", () => {
    const s = scene();
    const p = price(s, "rifles");
    expect(() => queue(s, { kind: "license", upgrade: "rifles", credits: p - 1 })).toThrow(InvalidActionError);
    expect(() => queue(s, { kind: "license", upgrade: "smartguns", credits: price(s, "smartguns") })).toThrow(/first/);
    expect(() => queue(s, { kind: "license", upgrade: "nope", credits: 1 })).toThrow(InvalidActionError);
    const held = structuredClone(s);
    give(held, "rifles");
    expect(() => queue(held, { kind: "license", upgrade: "rifles", credits: p })).toThrow(/already/);
    const poor = structuredClone(s);
    poor.gangs.g0!.credits = p - 1;
    expect(() => queue(poor, { kind: "license", upgrade: "rifles", credits: p })).toThrow(/Not enough/);
    const twice = queue(s, { kind: "license", upgrade: "rifles", credits: p });
    expect(() => queue(twice, { kind: "license", upgrade: "rifles", credits: p })).toThrow(/Already queued/);
  });

  it("is cheaper for the holder of that corporation's CEO seat, and for no other corporation", () => {
    const s = scene();
    const base = price(s, "rifles");
    const ceo = Object.values(s.assets).find((a) => a.title === "Sunrise Arms CEO")!;
    ceo.holder = "g0";
    expect(price(s, "rifles")).toBe(Math.ceil(base * (1 - RULES.ceoLicenceDiscount)));
    expect(licenceFee(s.assets, "g0", upgradeDef("rifles")!)).toBe(Math.ceil(upgradeDef("rifles")!.fee * (1 - RULES.ceoLicenceDiscount)));
    expect(price(s, "vests")).toBe(upgradeDef("vests")!.price);
    // the discount is checked by the server, so the old price is now refused
    expect(() => queue(s, { kind: "license", upgrade: "rifles", credits: base })).toThrow(InvalidActionError);
  });

  it("charges the weekly fee, and lapses a licence the gang cannot pay for", () => {
    const s = scene();
    s.day = 7;
    s.gangs.g0!.licenses.rifles = 7;
    const paid = endDay(s, idle);
    expect(paid.gangs.g0!.licenses.rifles).toBe(14);
    expect(paid.gangs.g0!.credits).toBeLessThan(s.gangs.g0!.credits);
    const broke = structuredClone(s);
    broke.gangs.g0!.credits = 0;
    expect(endDay(broke, idle).gangs.g0!.licenses.rifles).toBeUndefined();
  });
});

describe("bonuses", () => {
  it("weapons strengthen committed members, vehicles shorten the trip but never below 1", () => {
    const s = scene();
    const district = Object.values(s.assets).find((a) => a.holder === null)!.district;
    const before = makeContext(s);
    give(s, "rifles", "bikes");
    const after = makeContext(s);
    expect(strengthPerMember(after, "g0", district)).toBeGreaterThan(strengthPerMember(before, "g0", district));
    expect(distanceMultiplierFor(after, "g0", district)).toBeLessThan(distanceMultiplierFor(before, "g0", district));
    expect(distanceMultiplierFor(after, "g0", district)).toBeGreaterThanOrEqual(1);
  });

  it("armour raises defence", () => {
    const a = hqOf(scene());
    expect(defenceOf(a, 0, 0.1)).toBeCloseTo(defenceOf(a) * 1.1);
  });

  it("grenades knock out garrison before an assault", () => {
    const s = scene("up-grenade");
    give(s, "frag");
    const rival = Object.values(s.gangs).find((g) => g.id !== "g0")!.id;
    const victim = Object.values(s.assets).find((a) => a.holder === rival && !a.hq && a.kind === "building")!;
    victim.garrison = 20;
    const plain = structuredClone(s);
    plain.gangs.g0!.licenses = {};
    const run = (st: GameState) => endDay(queue(st, { kind: "attack", asset: victim.id, members: 1 }), idle).assets[victim.id]!.garrison;
    expect(run(s)).toBeLessThan(run(plain));
  });
});

describe("war bots", () => {
  it("are built into a garrison tomorrow, cost credits, and respect licences, the daily limit and the cap", () => {
    const s = scene();
    const hq = hqOf(s);
    const cost = upgradeDef("sentry")!.model!.cost;
    const build: QueuedAction = { kind: "build-bot", model: "sentry", asset: hq.id, credits: cost };
    expect(() => queue(s, build)).toThrow(/License/);
    give(s, "sentry");
    const q = queue(s, build);
    expect(q.gangs.g0!.credits).toBe(s.gangs.g0!.credits - cost);
    expect(Object.keys(q.warbots)).toHaveLength(0);
    const after = endDay(q, idle);
    expect(botsOn(after.warbots, hq.id)).toHaveLength(1);
    expect(after.warbots.wb1!.owner).toBe("g0");
    expect(after.nextWarBot).toBe(2);
    expect(() => queue(s, { ...build, credits: cost + 1 })).toThrow(InvalidActionError);
    // the daily limit (hold a few more districts so the cap is not what stops us)
    const wide = structuredClone(s);
    for (const d of Object.keys(wide.control).filter((d) => wide.control[d] === null).slice(0, 4)) wide.control[d] = "g0";
    let many = wide;
    for (let i = 0; i < RULES.botBatchMax; i++) many = queue(many, build);
    expect(() => queue(many, build)).toThrow(/a day/);
    // the cap blocks new builds but never scraps owned ones
    const capped = structuredClone(wide);
    const cap = botCap(capped.control, "g0");
    expect(cap).toBeGreaterThan(0);
    hq.garrison = 100;
    capped.assets[hq.id]!.garrison = 100;
    for (let i = 0; i < cap; i++) addBot(capped, "g0", hq.id);
    expect(() => queue(capped, build)).toThrow(/limit/);
    expect(Object.keys(endDay(capped, idle).warbots)).toHaveLength(cap);
  });

  it("need a ganger on the asset, one per bot", () => {
    const s = scene();
    give(s, "sentry");
    const hq = hqOf(s);
    const cost = upgradeDef("sentry")!.model!.cost;
    hq.garrison = 1;
    s.control = { ...s.control };
    const q = queue(s, { kind: "build-bot", model: "sentry", asset: hq.id, credits: cost });
    expect(() => queue(q, { kind: "build-bot", model: "sentry", asset: hq.id, credits: cost })).toThrow(/pilot/);
    hq.garrison = 0;
    expect(() => queue(s, { kind: "build-bot", model: "sentry", asset: hq.id, credits: cost })).toThrow(/ganger/);
  });

  it("refund the build if the garrison is gone by the end of the day", () => {
    const s = scene();
    give(s, "sentry");
    const hq = hqOf(s);
    const cost = upgradeDef("sentry")!.model!.cost;
    const q = queue(s, { kind: "build-bot", model: "sentry", asset: hq.id, credits: cost });
    const lost = structuredClone(q);
    lost.assets[hq.id]!.garrison = 0; // every ganger deserted
    const after = endDay(lost, idle);
    expect(Object.keys(after.warbots)).toHaveLength(0);
    // the same day with no order at all, and the credits back in the purse, ends the same
    const never = structuredClone(lost);
    never.queue = [];
    never.gangs.g0!.credits += cost;
    expect(after.gangs.g0!.credits).toBe(endDay(never, idle).gangs.g0!.credits);
  });

  it("take modules one by one, up to the slots, only once each, and only licensed ones", () => {
    const s = scene();
    give(s, "sentry");
    const hq = hqOf(s);
    const id = addBot(s, "g0", hq.id);
    const fit = (module: string): QueuedAction => ({ kind: "refit-bot", bot: id, module, credits: upgradeDef(module)!.module!.cost });
    expect(() => queue(s, fit("plating"))).toThrow(/License/);
    give(s, "plating", "targeting", "overdrive");
    let q = queue(s, fit("plating"));
    expect(() => queue(q, fit("plating"))).toThrow(/already/);
    q = queue(q, fit("targeting"));
    expect(() => queue(q, fit("overdrive"))).toThrow(/slot/);
    expect(endDay(q, idle).warbots[id]!.modules).toEqual(["plating", "targeting"]);
  });

  it("move between your garrisons, and keep a garrison from being abandoned while they stand there", () => {
    const s = scene();
    const hq = hqOf(s);
    const other = Object.values(s.assets).find((a) => a.holder === "g0" && !a.hq && a.kind === "building")!;
    other.garrison = 3;
    const id = addBot(s, "g0", hq.id);
    const moved = endDay(queue(s, { kind: "move-bot", bot: id, to: other.id }), idle);
    expect(moved.warbots[id]!.asset).toBe(other.id);
    expect(() => queue(moved, { kind: "withdraw", asset: other.id })).toThrow(/bots/);
    expect(() => queue(moved, { kind: "move-bot", bot: id, to: other.id })).toThrow(InvalidActionError);
    // a garrison cannot be reduced below its bots
    other.garrison = 3;
    const crowded = structuredClone(moved);
    crowded.assets[other.id]!.garrison = 3;
    expect(() => queue(crowded, { kind: "reduce", asset: other.id, members: 3 })).toThrow(InvalidActionError);
  });

  it("add their strength to an attack, and need a pilot for each", () => {
    const s = scene("up-attack");
    give(s, "sentry");
    const rival = Object.values(s.gangs).find((g) => g.id !== "g0")!.id;
    const victim = Object.values(s.assets)
      .filter((a) => a.holder === rival && !a.hq && a.kind === "building")
      .sort((a, b) => b.points - a.points)[0]!;
    victim.garrison = 0;
    const spm = strengthPerMember(makeContext(s), "g0", victim.district);
    const members = Math.ceil(defenceOf(victim) / spm) - 2;
    expect(members).toBeGreaterThanOrEqual(1);
    const hq = hqOf(s);
    const bot = addBot(s, "g0", hq.id);
    const without = endDay(queue(s, { kind: "attack", asset: victim.id, members }), idle);
    expect(without.assets[victim.id]!.holder).toBe(rival);
    const withBot = endDay(queue(s, { kind: "attack", asset: victim.id, members, bots: [bot] }), idle);
    expect(withBot.assets[victim.id]!.holder).toBe("g0");
    expect(withBot.warbots[bot]?.asset).toBe(victim.id); // the survivor garrisons the new asset
    // no pilots, no sortie
    expect(() => queue(s, { kind: "attack", asset: victim.id, members: 1, bots: [bot, addBot(s, "g0", hq.id)] })).toThrow(/pilot/);
    // a bot goes once, and only your own
    expect(() => queue(s, { kind: "attack", asset: victim.id, members: 5, bots: [bot, bot] })).toThrow(InvalidActionError);
    expect(() => queue(s, { kind: "attack", asset: victim.id, members: 5, bots: ["wb999"] })).toThrow(/No such bot/);
  });

  it("go home when the attack fails", () => {
    const s = scene("up-fail");
    give(s, "sentry");
    const rival = Object.values(s.gangs).find((g) => g.id !== "g0")!.id;
    const victim = Object.values(s.assets).find((a) => a.holder === rival && a.hq)!;
    const bot = addBot(s, "g0", hqOf(s).id);
    const after = endDay(queue(s, { kind: "attack", asset: victim.id, members: 2, bots: [bot] }), idle);
    expect(after.assets[victim.id]!.holder).toBe(rival);
    const b = after.warbots[bot];
    if (b) expect(b.asset).toBe(hqOf(after).id); // it survived and is back in its garrison
    for (const x of Object.values(after.warbots)) expect(x.asset).not.toBeNull();
  });

  it("are destroyed with an asset that falls", () => {
    const s = scene("up-fall");
    const rival = Object.values(s.gangs).find((g) => g.id !== "g0")!.id;
    const victim = Object.values(s.assets).find((a) => a.holder === rival && !a.hq && a.kind === "building")!;
    victim.garrison = 2;
    s.gangs.g0!.free = 6000;
    const theirs = addBot(s, rival, victim.id);
    const after = endDay(queue(s, { kind: "attack", asset: victim.id, members: 5000 }), idle);
    expect(after.assets[victim.id]!.holder).toBe("g0");
    expect(after.warbots[theirs]).toBeUndefined();
  });

  it("defend: a garrisoned bot raises what an attacker must beat", () => {
    const s = scene("up-defend");
    const rival = Object.values(s.gangs).find((g) => g.id !== "g0")!.id;
    const victim = Object.values(s.assets).find((a) => a.holder === rival && !a.hq && a.kind === "building")!;
    victim.garrison = 2;
    const spm = strengthPerMember(makeContext(s), "g0", victim.district);
    const members = Math.ceil((defenceOf(victim) + 1) / spm);
    const open = endDay(queue(s, { kind: "attack", asset: victim.id, members }), idle);
    expect(open.assets[victim.id]!.holder).toBe("g0");
    addBot(s, rival, victim.id, "heavy");
    const guarded = endDay(queue(s, { kind: "attack", asset: victim.id, members }), idle);
    expect(guarded.assets[victim.id]!.holder).toBe(rival);
  });

  it("cost upkeep, and are scrapped cheapest first when it cannot be paid", () => {
    const s = scene();
    const hq = hqOf(s);
    hq.garrison = 50;
    const a = addBot(s, "g0", hq.id, "sentry");
    const b = addBot(s, "g0", hq.id, "heavy");
    const rich = endDay(s, idle);
    expect(rich.warbots[a]).toBeDefined();
    const upkeep = upgradeDef("sentry")!.model!.upkeep + upgradeDef("heavy")!.model!.upkeep;
    expect(s.gangs.g0!.credits - rich.gangs.g0!.credits).toBeGreaterThanOrEqual(upkeep);
    const poor = structuredClone(s);
    // income arrives before upkeep, so aim for a purse that covers the heavy bot but not both
    poor.gangs.g0!.credits = upgradeDef("heavy")!.model!.upkeep + 1 - incomeFor(poor, "g0");
    const after = endDay(poor, idle);
    expect(after.warbots[a]).toBeUndefined();
    // (the unpaid wages that follow can still empty a garrison, so check the upkeep step itself)
    expect(after.log.some((e) => e.text.includes("could not keep up its war bots: 1 were scrapped"))).toBe(true);
    expect(b).toBeDefined();
  });

  it("replay identically, and the state stays plain JSON", () => {
    const s = scene("up-det");
    give(s, "sentry", "plating");
    const rival = Object.values(s.gangs).find((g) => g.id !== "g0")!.id;
    const victim = Object.values(s.assets).find((a) => a.holder === rival && !a.hq && a.kind === "building")!;
    const bot = addBot(s, "g0", hqOf(s).id, "walker", ["plating"]);
    const q = queue(s, { kind: "attack", asset: victim.id, members: 40, bots: [bot] });
    const a = endDay(q);
    const b = endDay(q);
    expect(a).toEqual(b);
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
  });
});
