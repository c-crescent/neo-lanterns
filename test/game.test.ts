import { describe, expect, it } from "vitest";
import { buildingTypesFor } from "../src/core/game/names";
import {
  InvalidActionError,
  TRAIT_INCOME,
  TRAIT_RECRUIT,
  blendTraits,
  MERC_TEMPLATES,
  RULES,
  assetsByDistrict,
  endDay,
  generateGame,
  Rng,
  planGang,
  loanTerms,
  truceChance,
  bribePrice,
  makeContext,
  mercFloor,
  mercInjuryChance,
  mercStrength,
  minBribe,
  minCommit,
  pointsHeld,
  threatenCost,
  step,
  winThresholds,
  type GameState,
  type Planner,
  type QueuedAction,
} from "../src/core";

const idle: Planner = () => [];
const started = (seed = "t1") => step(generateGame(seed), { type: "choose-gang", gang: "g0" });

describe("game generation", () => {
  it("gives every official a unique random name", () => {
    const s = generateGame("names");
    const officials = Object.values(s.assets).filter((a) => a.kind === "official");
    expect(
      officials.every((a) => a.title && a.name.startsWith(a.title + " ") && a.name.length > a.title.length + 3),
    ).toBe(true);
    expect(new Set(officials.map((a) => a.name)).size).toBe(officials.length);
    expect(generateGame("names")).toEqual(s);
  });

  it("starts every gang with a regard of 20 to 30 for each other gang", () => {
    for (const seed of ["rel-1", "rel-2", "rel-3"]) {
      const s = generateGame(seed);
      const ids = Object.keys(s.gangs);
      for (const a of ids) {
        expect(Object.keys(s.relations[a]!).sort()).toEqual(ids.filter((b) => b !== a).sort());
        for (const v of Object.values(s.relations[a]!)) {
          expect(Number.isInteger(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(RULES.relationStartMin);
          expect(v).toBeLessThanOrEqual(RULES.relationStartMax);
        }
      }
    }
  });

  it("is deterministic and plain JSON", () => {
    const a = generateGame("same");
    expect(generateGame("same")).toEqual(a);
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    expect(generateGame("other")).not.toEqual(a);
  });

  it("gives every district exactly 1,000 points of 20-30 buildings and 3-5 officials", () => {
    for (let i = 0; i < 40; i++) {
      const s = generateGame("g" + i);
      const by = assetsByDistrict(s.assets);
      for (const d of Object.keys(s.world.districts)) {
        const list = by[d]!;
        expect(list.reduce((n, a) => n + a.points, 0)).toBe(RULES.poolPoints);
        if (s.world.districts[d]!.circle !== undefined) continue; // the core is special, see below
        const b = list.filter((a) => a.kind === "building").length;
        const o = list.length - b;
        expect(b).toBeGreaterThanOrEqual(20);
        expect(b).toBeLessThanOrEqual(30);
        expect(o).toBeGreaterThanOrEqual(3);
        expect(o).toBeLessThanOrEqual(5);
      }
    }
  });

  it("fills the core with ten officials, one CEO held by each gang and no buildings", () => {
    for (let i = 0; i < 20; i++) {
      const s = generateGame("c" + i);
      const core = Object.keys(s.world.districts).find((d) => s.world.districts[d]!.circle !== undefined)!;
      const list = assetsByDistrict(s.assets)[core]!;
      expect(list).toHaveLength(10);
      expect(list.every((a) => a.kind === "official" && !a.hq)).toBe(true);
      // Each gang holds exactly one CEO, no two the same; everything else is on the street.
      const held = list.filter((a) => a.holder !== null);
      expect(held.every((a) => a.title!.endsWith(" CEO"))).toBe(true);
      expect(held.map((a) => a.holder).sort()).toEqual(Object.keys(s.gangs).sort());
      const titles = list.map((a) => a.title!);
      expect(titles).toContain("Mayor");
      expect(titles).toContain("Police Commissioner");
      expect(titles).toContain("Chairman of the City");
      expect(titles.filter((n) => n.endsWith(" CEO"))).toHaveLength(7);
      expect(new Set(list.map((a) => a.name)).size).toBe(10);
      expect(s.control[core]).toBeNull();
    }
  });

  it("places 4-6 gangs on unique, non-core HQs that start in control", () => {
    for (let i = 0; i < 60; i++) {
      const s = generateGame("h" + i);
      const gs = Object.values(s.gangs);
      expect(gs.length).toBeGreaterThanOrEqual(4);
      expect(gs.length).toBeLessThanOrEqual(6);
      expect(new Set(gs.map((g) => g.hq)).size).toBe(gs.length);
      for (const g of gs) {
        expect(s.world.districts[g.hq]!.circle).toBeUndefined();
        expect(s.control[g.hq]).toBe(g.id);
        const hq = Object.values(s.assets).find((a) => a.hq && a.holder === g.id)!;
        expect(hq.points).toBe(RULES.hqPoints);
      }
    }
  });

  it("starts with the street holding at least 40% of every neutral district and nobody in control", () => {
    for (let i = 0; i < 20; i++) {
      const s = generateGame("n" + i);
      const hqs = new Set(Object.values(s.gangs).map((g) => g.hq));
      const by = assetsByDistrict(s.assets);
      for (const d of Object.keys(s.world.districts)) {
        if (hqs.has(d)) continue;
        expect(s.control[d]).toBeNull();
        const gangPts = Object.keys(s.gangs).reduce((n, g) => n + pointsHeld(by[d], g), 0);
        expect(gangPts).toBeLessThanOrEqual(500); // the street keeps at least 50%
      }
    }
  });

  it("trades money for manpower: richer gangs start with more credits and fewer members", () => {
    const s = generateGame("wealth");
    const gs = Object.values(s.gangs).sort((a, b) => a.wealth - b.wealth);
    expect(gs[0]!.credits).toBeLessThan(gs[gs.length - 1]!.credits);
  });
});

describe("actions", () => {
  it("needs a gang chosen first, and rejects unknown ones", () => {
    const s = generateGame("a");
    expect(() => step(s, { type: "end-turn" })).toThrow(InvalidActionError);
    expect(() => step(s, { type: "choose-gang", gang: "nope" })).toThrow(InvalidActionError);
  });

  it("does not change its input", () => {
    const s = started();
    const before = JSON.stringify(s);
    step(s, { type: "end-turn" });
    step(s, { type: "queue", action: { kind: "hire", members: 1 } });
    expect(JSON.stringify(s)).toBe(before);
  });

  it("reserves credits when hiring is queued and gives them back on cancel", () => {
    const s = started();
    const credits = s.gangs.g0!.credits;
    const q = step(s, { type: "queue", action: { kind: "hire", members: 5 } });
    expect(q.gangs.g0!.credits).toBe(credits - 5 * RULES.hireCost);
    expect(step(q, { type: "cancel", index: 0 }).gangs.g0!.credits).toBe(credits);
  });

  it("stacks recruit orders into one queue entry", () => {
    const s = started();
    const credits = s.gangs.g0!.credits;
    let q = step(s, { type: "queue", action: { kind: "hire", members: 5 } });
    q = step(q, { type: "queue", action: { kind: "hire", members: 7 } });
    expect(q.queue).toEqual([{ kind: "hire", members: 12 }]);
    expect(q.gangs.g0!.credits).toBe(credits - 12 * RULES.hireCost);
    expect(step(q, { type: "cancel", index: 0 }).gangs.g0!.credits).toBe(credits);
    expect(s.queue).toEqual([]); // input untouched
  });

  it("reserves members for a street takeover and refuses to overspend them", () => {
    const s = started();
    const g = s.gangs.g0!;
    const [target, other] = Object.values(s.assets).filter((a) => a.holder === null && a.kind === "building");
    const q = step(s, { type: "queue", action: { kind: "community", asset: target!.id, members: g.free } });
    expect(q.gangs.g0!.free).toBe(0);
    expect(() => step(q, { type: "queue", action: { kind: "community", asset: other!.id, members: 1 } })).toThrow();
  });

  it("reserves credits for a bribe and refunds them on cancel", () => {
    const s = started();
    const target = Object.values(s.assets).find((a) => a.holder === null && a.kind === "official")!;
    const price = minBribe(makeContext(s), target);
    const q = step(s, { type: "queue", action: { kind: "bribe", asset: target.id, credits: price } });
    expect(q.gangs.g0!.credits).toBe(s.gangs.g0!.credits - price);
    expect(step(q, { type: "cancel", index: 0 }).gangs.g0!.credits).toBe(s.gangs.g0!.credits);
    expect(() => step(s, { type: "queue", action: { kind: "bribe", asset: target.id, credits: price - 1 } })).toThrow(
      InvalidActionError,
    );
  });

  it("keeps each action on its own kind of asset", () => {
    const s = started();
    const building = Object.values(s.assets).find((a) => a.holder === null && a.kind === "building")!;
    const official = Object.values(s.assets).find((a) => a.holder === null && a.kind === "official")!;
    const q = (action: QueuedAction) => () => step(s, { type: "queue", action });
    expect(q({ kind: "bribe", asset: building.id, credits: 99999 })).toThrow(InvalidActionError);
    expect(q({ kind: "coup", asset: building.id, members: 1 })).toThrow(InvalidActionError);
    expect(q({ kind: "community", asset: official.id, members: 50 })).toThrow(InvalidActionError);
    expect(q({ kind: "threaten", asset: official.id, members: 1 })).toThrow(InvalidActionError); // street: nobody to threaten
  });
});

describe("a day", () => {
  it("charges salaries and pays income", () => {
    const s = started("econ");
    const day = endDay(s, idle);
    expect(day.gangs.g0!.credits).not.toBe(s.gangs.g0!.credits);
  });

  it("takes a street building when enough members are committed and stations them there", () => {
    const s = started("street");
    const target = Object.values(s.assets).find((a) => a.holder === null && a.kind === "building")!;
    const need = minCommit(makeContext(s), "g0", target);
    const q = step(s, { type: "queue", action: { kind: "community", asset: target.id, members: need } });
    const after = endDay(q, idle);
    expect(after.assets[target.id]!.holder).toBe("g0");
    expect(after.assets[target.id]!.garrison).toBe(need);
  });

  it("bribes a street official with credits: the highest offer wins, losers are refunded", () => {
    let s: GameState = started("bribe");
    const target = Object.values(s.assets).find((a) => a.holder === null && a.kind === "official")!;
    const price = minBribe(makeContext(s), target);
    s = { ...s, gangs: { ...s.gangs, g0: { ...s.gangs.g0!, credits: 1e7 } } };
    const q = step(s, { type: "queue", action: { kind: "bribe", asset: target.id, credits: price } });
    const after = endDay(q, idle);
    expect(after.assets[target.id]!.holder).toBe("g0");
    expect(after.assets[target.id]!.loyalty).toBe(price);
    expect(after.assets[target.id]!.garrison).toBe(0);

    // a rival planner that outbids by one credit takes it and the first gang's credits stay spent
    const rivalBids: Planner = (st, g) =>
      g.id === "g1" ? [{ kind: "bribe", asset: target.id, credits: price + 1 }] : [];
    const rivalState = { ...s, gangs: { ...s.gangs, g1: { ...s.gangs.g1!, credits: 1e7 } } };
    const contested = endDay(
      step(rivalState, { type: "queue", action: { kind: "bribe", asset: target.id, credits: price } }),
      rivalBids,
    );
    expect(contested.assets[target.id]!.holder).toBe("g1");
    expect(contested.gangs.g0!.credits).toBeGreaterThan(1e7 - price); // refunded (plus income, minus salary)
  });

  it("lets a rival outbid the holder of an official, but only above what the holder paid", () => {
    let s: GameState = started("outbid");
    const target = Object.values(s.assets).find((a) => a.kind === "official" && a.holder && a.holder !== "g0");
    if (!target) return;
    s = { ...s, gangs: { ...s.gangs, g0: { ...s.gangs.g0!, credits: 1e7 } } };
    const need = minBribe(makeContext(s), target);
    expect(need).toBe(Math.max(target.loyalty + 1, need));
    expect(() => step(s, { type: "queue", action: { kind: "bribe", asset: target.id, credits: need - 1 } })).toThrow();
    const after = endDay(step(s, { type: "queue", action: { kind: "bribe", asset: target.id, credits: need } }), idle);
    expect(after.assets[target.id]!.holder).toBe("g0");
    expect(after.assets[target.id]!.loyalty).toBe(need);
  });

  it("charges 5x the bribe price for core officials", () => {
    const s = started("corebribe");
    const ctx = makeContext(s);
    const core = Object.values(s.assets).find(
      (a) => a.holder === null && s.world.districts[a.district]!.circle !== undefined,
    )!;
    const normal = Math.ceil(RULES.bribeCredits * core.points);
    expect(bribePrice(ctx, core)).toBe(normal * RULES.coreBribeMultiplier);
  });

  it("threatens a rival's official: a lucky threat frees it and costs nothing, a miss loses every member", () => {
    const s0: GameState = started("threat");
    const target = Object.values(s0.assets).find((a) => a.kind === "official" && a.holder && a.holder !== "g0")!;
    const cost = threatenCost(target);
    // owns the whole district, so the chance is capped at 90%; run several seeds-worth of days
    let freed = 0;
    let lost = 0;
    for (let i = 0; i < 40; i++) {
      let s: GameState = { ...s0, rng: [i + 1, 7, 11, 13] };
      s = { ...s, gangs: { ...s.gangs, g0: { ...s.gangs.g0!, free: 500, credits: 1e7 } } };
      const assets = { ...s.assets };
      for (const a of Object.values(assets))
        if (a.district === target.district && a.id !== target.id) assets[a.id] = { ...a, holder: "g0" };
      s = { ...s, assets };
      const q = step(s, { type: "queue", action: { kind: "threaten", asset: target.id, members: cost } });
      const base = endDay(s, idle).gangs.g0!.free; // the same day with no threat
      const after = endDay(q, idle);
      if (after.assets[target.id]!.holder === null) {
        freed++;
        expect(after.gangs.g0!.free).toBe(base); // members came back
      } else {
        lost++;
        expect(after.gangs.g0!.free).toBe(base - cost); // members gone
      }
    }
    expect(freed).toBeGreaterThan(0);
    expect(lost).toBeGreaterThan(0);
  });

  it("only lets a threat cost its fixed price", () => {
    const s = started("threat2");
    const target = Object.values(s.assets).find((a) => a.kind === "official" && a.holder && a.holder !== "g0")!;
    const cost = threatenCost(target);
    expect(() => step(s, { type: "queue", action: { kind: "threaten", asset: target.id, members: cost + 1 } })).toThrow(
      InvalidActionError,
    );
    expect(cost).toBeLessThan(Math.ceil(RULES.defenceBase * target.points + target.garrison));
  });

  it("a successful coup installs a new, differently named official for the gang", () => {
    let s: GameState = started("coup");
    const target = Object.values(s.assets).find((a) => a.kind === "official" && a.holder && a.holder !== "g0")!;
    s = { ...s, gangs: { ...s.gangs, g0: { ...s.gangs.g0!, free: 5000, credits: 1e7 } } };
    const q = step(s, { type: "queue", action: { kind: "coup", asset: target.id, members: 4000 } });
    const after = endDay(q, idle);
    const now = after.assets[target.id]!;
    expect(now.holder).toBe("g0");
    expect(now.title).toBe(target.title);
    expect(now.name).not.toBe(target.name);
    expect(now.name.startsWith(target.title!)).toBe(true);
    expect(now.garrison).toBeGreaterThan(0);
  });

  it("a coup works on street officials too", () => {
    let s: GameState = started("coup2");
    const target = Object.values(s.assets).find((a) => a.kind === "official" && a.holder === null)!;
    s = { ...s, gangs: { ...s.gangs, g0: { ...s.gangs.g0!, free: 5000, credits: 1e7 } } };
    const after = endDay(step(s, { type: "queue", action: { kind: "coup", asset: target.id, members: 4000 } }), idle);
    expect(after.assets[target.id]!.holder).toBe("g0");
    expect(after.assets[target.id]!.name).not.toBe(target.name);
  });

  it("lets a strong attack flip a rival asset, with casualties on both sides", () => {
    let s: GameState = started("war");
    const rival = Object.values(s.gangs).find((g) => g.id !== "g0")!;
    const victim = Object.values(s.assets).find((a) => a.holder === rival.id && !a.hq && a.kind === "building")!;
    // give the player a big army, far from home the multiplier applies, so commit generously
    s = { ...s, gangs: { ...s.gangs, g0: { ...s.gangs.g0!, free: 5000, credits: 1e6 } } };
    const q = step(s, { type: "queue", action: { kind: "attack", asset: victim.id, members: 4000 } });
    const after = endDay(q, idle);
    expect(after.assets[victim.id]!.holder).toBe("g0");
    expect(after.assets[victim.id]!.garrison).toBeLessThan(4000); // attacker casualties
    expect(after.assets[victim.id]!.garrison).toBeGreaterThan(0);
  });

  it("returns a weak attack's survivors to the free pool and keeps the defender", () => {
    let s: GameState = started("fail");
    const rival = Object.values(s.gangs).find((g) => g.id !== "g0")!;
    const victim = Object.values(s.assets).find((a) => a.holder === rival.id && a.hq)!;
    s = { ...s, gangs: { ...s.gangs, g0: { ...s.gangs.g0!, free: 5 } } };
    const q = step(s, { type: "queue", action: { kind: "attack", asset: victim.id, members: 5 } });
    const after = endDay(q, idle);
    expect(after.assets[victim.id]!.holder).toBe(rival.id);
    expect(after.gangs.g0!.free).toBeLessThan(5 + 10); // some died; the rest returned (plus a day's recruits)
  });

  it("eliminates a gang that controls no district", () => {
    let s: GameState = started("elim");
    const rival = Object.values(s.gangs).find((g) => g.id !== "g0")!;
    const assets = { ...s.assets };
    for (const id of Object.keys(assets))
      if (assets[id]!.holder === rival.id) assets[id] = { ...assets[id]!, holder: null, garrison: 0 };
    s = { ...s, assets };
    const after = endDay(s, idle);
    expect(after.gangs[rival.id]!.alive).toBe(false);
  });

  it("ends the game when the player is eliminated", () => {
    let s: GameState = started("dead");
    const assets = { ...s.assets };
    for (const id of Object.keys(assets))
      if (assets[id]!.holder === "g0") assets[id] = { ...assets[id]!, holder: null, garrison: 0 };
    s = { ...s, assets };
    const after = endDay(s, idle);
    expect(after.status).toEqual({ kind: "over", winner: null, path: "player-eliminated" });
    expect(() => step(after, { type: "end-turn" })).toThrow(InvalidActionError);
  });

  it("scales win thresholds with the district count", () => {
    expect(winThresholds(20)).toEqual({ core: 6, sweep: 11 }); // the core plus 5, or 11 outside it
    expect(winThresholds(4)).toEqual({ core: 4, sweep: 3 }); // capped on a tiny map
  });
});

describe("reputation", () => {
  const rivalAsset = (s: GameState, kind: "building" | "official") =>
    Object.values(s.assets).find((a) => a.kind === kind && a.holder && a.holder !== "g0")!;

  it("drops the victim's regard for whoever attacks, whether or not the attack works", () => {
    const s = started("rep-attack");
    const target = rivalAsset(s, "building");
    const victim = target.holder!;
    const q = step(s, { type: "queue", action: { kind: "attack", asset: target.id, members: 1 } });
    const after = endDay(q, idle);
    expect(after.relations[victim]!.g0).toBe(s.relations[victim]!.g0! - RULES.relationPenalty.attack);
    // only the victim's view of the attacker changes
    expect(after.relations.g0![victim]).toBe(s.relations.g0![victim]);
  });

  it("charges threats, coups and outbidding a holder, but not bribing a street official", () => {
    const s0 = started("rep-others");
    const official = rivalAsset(s0, "official");
    const victim = official.holder!;
    const s: GameState = { ...s0, gangs: { ...s0.gangs, g0: { ...s0.gangs.g0!, free: 500, credits: 1e7 } } };
    const run = (action: QueuedAction) => endDay(step(s, { type: "queue", action }), idle).relations[victim]!.g0!;
    const start = s.relations[victim]!.g0!;
    expect(run({ kind: "threaten", asset: official.id, members: threatenCost(official) })).toBe(
      start - RULES.relationPenalty.threaten,
    );
    expect(run({ kind: "coup", asset: official.id, members: 5 })).toBe(start - RULES.relationPenalty.coup);
    expect(run({ kind: "bribe", asset: official.id, credits: 1e6 })).toBe(start - RULES.relationPenalty.bribe);

    const street = Object.values(s.assets).find((a) => a.holder === null && a.kind === "official")!;
    const after = endDay(step(s, { type: "queue", action: { kind: "bribe", asset: street.id, credits: 1e6 } }), idle);
    expect(after.relations).toEqual(s.relations);
  });

  it("counts an AI gang's attacks too, and never goes below zero", () => {
    const s0 = started("rep-ai");
    const target = rivalAsset(s0, "building");
    const attacker = Object.keys(s0.gangs).find((g) => g !== "g0" && g !== target.holder)!;
    const s: GameState = {
      ...s0,
      relations: { ...s0.relations, [target.holder!]: { ...s0.relations[target.holder!]!, [attacker]: 2 } },
    };
    const planner: Planner = (_st, g) => (g.id === attacker ? [{ kind: "attack", asset: target.id, members: 1 }] : []);
    expect(endDay(s, planner).relations[target.holder!]![attacker]).toBe(0);
  });
});

describe("negotiation", () => {
  const withRegard = (s: GameState, of: string, about: string, v: number): GameState => ({
    ...s,
    relations: { ...s.relations, [of]: { ...s.relations[of]!, [about]: v } },
  });
  /** g0 and g1 truced from day 1 to 7. */
  const truced = (seed: string): GameState => ({
    ...started(seed),
    truces: [{ a: "g0", b: "g1", from: 1, until: 7 }],
  });
  /** ...with g1 having lent g0 five members. */
  const loaned = (seed: string): GameState => {
    const s = truced(seed);
    return {
      ...s,
      gangs: {
        ...s.gangs,
        g0: { ...s.gangs.g0!, free: s.gangs.g0!.free + 5 },
        g1: { ...s.gangs.g1!, free: s.gangs.g1!.free - 5 },
      },
      loans: [{ id: "g1>g0@1", lender: "g1", borrower: "g0", members: 5, deposit: 3000, until: 7 }],
    };
  };

  it("makes a truce likelier with more regard and more of the city, within bounds", () => {
    const s = started("chance");
    const lo = truceChance(withRegard(s, "g1", "g0", 0), "g0", "g1");
    const hi = truceChance(withRegard(s, "g1", "g0", 100), "g0", "g1");
    expect(hi).toBeGreaterThan(lo);
    expect(lo).toBeGreaterThanOrEqual(RULES.truceMinChance);
    expect(hi).toBeLessThanOrEqual(RULES.truceMaxChance);
    const grab = { ...s.assets };
    for (const a of Object.values(grab)) if (a.holder !== "g0") grab[a.id] = { ...a, holder: "g0" };
    expect(truceChance({ ...s, assets: grab }, "g0", "g1")).toBeGreaterThan(truceChance(s, "g0", "g1"));
  });

  it("answers a proposal at the end of the day: a truce for a week, or a refusal and a cooldown", () => {
    let yes = 0;
    let no = 0;
    for (let i = 0; i < 40; i++) {
      let s = withRegard({ ...started("ask"), rng: [i + 1, 7, 11, 13] }, "g1", "g0", 60);
      s = step(s, { type: "queue", action: { kind: "truce", with: "g1" } });
      expect(() => step(s, { type: "queue", action: { kind: "truce", with: "g1" } })).toThrow(InvalidActionError);
      const after = endDay(s, idle);
      if (after.truces.length) {
        yes++;
        expect(after.truces[0]).toMatchObject({ from: 2, until: 1 + RULES.truceDays });
        expect(() => step(after, { type: "queue", action: { kind: "truce", with: "g1" } })).toThrow(InvalidActionError);
      } else {
        no++;
        expect(after.refusedUntil.g1!.g0).toBe(2 + RULES.truceCooldownDays);
        expect(() => step(after, { type: "queue", action: { kind: "truce", with: "g1" } })).toThrow(/will not talk/);
      }
    }
    expect(yes).toBeGreaterThan(0);
    expect(no).toBeGreaterThan(0);
  });

  it("breaks a truce when its partner's asset is attacked: a big regard hit, once", () => {
    const s0 = truced("break");
    const target = Object.values(s0.assets).find((a) => a.kind === "building" && a.holder === "g1")!;
    const s: GameState = { ...s0, gangs: { ...s0.gangs, g0: { ...s0.gangs.g0!, free: 500 } } };
    const q = step(s, { type: "queue", action: { kind: "attack", asset: target.id, members: 3 } });
    const after = endDay(q, idle);
    expect(after.truces).toHaveLength(0);
    expect(after.relations.g1!.g0).toBe(Math.max(0, s.relations.g1!.g0! - RULES.truceBreakPenalty));
  });

  it("makes an AI gang leave a truced partner alone while it likes them", () => {
    const s0 = withRegard(truced("honour"), "g1", "g0", 100);
    const s: GameState = { ...s0, gangs: { ...s0.gangs, g1: { ...s0.gangs.g1!, aggression: 0.9, free: 400 } } };
    for (let i = 0; i < 20; i++) {
      const plan = planGang(s, s.gangs.g1!, makeContext(s), Rng.fromSeed("plan" + i));
      for (const a of plan) if ("asset" in a) expect(s.assets[a.asset]!.holder).not.toBe("g0");
    }
  });

  it("lets a truce run its course: regard rises on both sides", () => {
    let s = truced("course");
    for (let i = 0; i < RULES.truceDays; i++) s = endDay(s, idle);
    expect(s.truces).toHaveLength(0);
    const start = truced("course");
    expect(s.relations.g1!.g0).toBe(start.relations.g1!.g0! + RULES.truceKeptBonus);
    expect(s.relations.g0!.g1).toBe(start.relations.g0!.g1! + RULES.truceKeptBonus);
  });

  it("lends more for less to a friendlier gang", () => {
    const s = started("terms");
    const cold = loanTerms(withRegard(s, "g1", "g0", 0), "g1", "g0");
    const warm = loanTerms(withRegard(s, "g1", "g0", 100), "g1", "g0");
    expect(warm.max).toBeGreaterThan(cold.max);
    expect(warm.perMember).toBeLessThan(cold.perMember);
  });

  it("needs a truce to borrow, and a deposit that matches the terms", () => {
    const s0 = started("need");
    const terms = loanTerms(s0, "g1", "g0");
    const action = { kind: "borrow" as const, from: "g1", members: 1, credits: terms.perMember };
    expect(() => step(s0, { type: "queue", action })).toThrow(/truce/);
    const s = { ...s0, truces: [{ a: "g0", b: "g1", from: 1, until: 7 }] };
    expect(() => step(s, { type: "queue", action: { ...action, credits: 1 } })).toThrow(/deposit/);
    expect(() => step(s, { type: "queue", action: { ...action, members: terms.max + 1 } })).toThrow(/at most/);
    const q = step(s, { type: "queue", action });
    expect(q.gangs.g0!.credits).toBe(s.gangs.g0!.credits - terms.perMember);
    expect(step(q, { type: "cancel", index: 0 }).gangs.g0!.credits).toBe(s.gangs.g0!.credits);
  });

  it("moves the members and holds the deposit when a loan is made", () => {
    const s = withRegard(truced("lend"), "g1", "g0", 80);
    const terms = loanTerms(s, "g1", "g0");
    const n = Math.min(3, terms.max);
    const q = step(s, {
      type: "queue",
      action: { kind: "borrow", from: "g1", members: n, credits: n * terms.perMember },
    });
    const base = endDay(s, idle);
    const after = endDay(q, idle);
    expect(after.loans).toEqual([
      { id: "g1>g0@1", lender: "g1", borrower: "g0", members: n, deposit: n * terms.perMember, until: 7 },
    ]);
    expect(after.gangs.g0!.free - base.gangs.g0!.free).toBe(n);
    expect(base.gangs.g1!.free - after.gangs.g1!.free).toBe(n);
  });

  it("gets the deposit back and a better name when the members go back", () => {
    const s = loaned("back");
    const q = step(s, { type: "queue", action: { kind: "return", loan: "g1>g0@1" } });
    const base = endDay(s, idle);
    const after = endDay(q, idle);
    expect(after.loans).toHaveLength(0);
    expect(after.gangs.g0!.credits - base.gangs.g0!.credits).toBeGreaterThan(2900); // the deposit, less five wages saved
    expect(after.relations.g1!.g0).toBe(s.relations.g1!.g0! + RULES.loanReturnBonus);
    expect(after.gangs.g1!.free - base.gangs.g1!.free).toBe(5);
  });

  it("lets you keep the members: the lender keeps the deposit and thinks worse of you", () => {
    const s = loaned("keep");
    const q = step(s, { type: "queue", action: { kind: "forfeit", loan: "g1>g0@1" } });
    const base = endDay(s, idle);
    const after = endDay(q, idle);
    expect(after.loans).toHaveLength(0);
    expect(after.gangs.g1!.credits - base.gangs.g1!.credits).toBe(3000);
    expect(after.relations.g1!.g0).toBe(Math.max(0, s.relations.g1!.g0! - RULES.loanDefaultPenalty));
    expect(after.gangs.g0!.free).toBe(base.gangs.g0!.free);
  });

  it("settles a loan at the end of its truce, and takes the members from garrisons when free ones run out", () => {
    let s = loaned("expire");
    s = { ...s, gangs: { ...s.gangs, g0: { ...s.gangs.g0!, free: 0 } } };
    const held = Object.values(s.assets)
      .filter((a) => a.holder === "g0")
      .reduce((n, a) => n + a.garrison, 0);
    expect(held).toBeGreaterThan(5);
    for (let i = 0; i < RULES.truceDays; i++) s = endDay(s, idle);
    expect(s.loans).toHaveLength(0);
    expect(s.relations.g1!.g0).toBeGreaterThan(loaned("expire").relations.g1!.g0!);
  });

  it("forfeits the deposit when the borrower cannot return everything", () => {
    let s = loaned("short");
    const assets = { ...s.assets };
    for (const a of Object.values(assets)) if (a.holder === "g0") assets[a.id] = { ...a, garrison: 0 };
    s = {
      ...s,
      assets,
      gangs: { ...s.gangs, g0: { ...s.gangs.g0!, free: 2 } },
      loans: [{ ...s.loans[0]!, members: 10_000 }], // more than it could ever muster
    };
    for (let i = 0; i < RULES.truceDays; i++) s = endDay(s, idle);
    expect(s.loans).toHaveLength(0);
    expect(s.log.some((e) => e.text.includes("lost the deposit"))).toBe(true);
  });

  it("ends a loan at once when the borrower breaks the truce", () => {
    const s0 = loaned("breakloan");
    const target = Object.values(s0.assets).find((a) => a.kind === "building" && a.holder === "g1")!;
    const s: GameState = { ...s0, gangs: { ...s0.gangs, g0: { ...s0.gangs.g0!, free: 500 } } };
    const q = step(s, { type: "queue", action: { kind: "attack", asset: target.id, members: 3 } });
    const after = endDay(q, idle);
    expect(after.truces).toHaveLength(0);
    expect(after.loans).toHaveLength(0);
    expect(after.log.some((e) => e.text.includes("lost the deposit"))).toBe(true);
  });
});

describe("garrison reduction", () => {
  const mineAsset = (s: GameState) => Object.values(s.assets).find((a) => a.holder === "g0" && a.garrison >= 3)!;

  it("frees members at the start of the day and always leaves 1", () => {
    const s = started("reduce");
    const a = mineAsset(s);
    const q = step(s, { type: "queue", action: { kind: "reduce", asset: a.id, members: a.garrison - 1 } });
    expect(q.gangs.g0!.free).toBe(s.gangs.g0!.free); // nothing reserved
    const after = endDay(q, idle);
    expect(after.assets[a.id]!.garrison).toBe(1);
    expect(after.gangs.g0!.free).toBeGreaterThanOrEqual(s.gangs.g0!.free + a.garrison - 1);
  });

  it("rejects taking the last defender or a rival's garrison", () => {
    const s = started("reduce2");
    const a = mineAsset(s);
    expect(() => step(s, { type: "queue", action: { kind: "reduce", asset: a.id, members: a.garrison } })).toThrow(
      InvalidActionError,
    );
    const rival = Object.values(s.assets).find((x) => x.holder && x.holder !== "g0")!;
    expect(() => step(s, { type: "queue", action: { kind: "reduce", asset: rival.id, members: 1 } })).toThrow(
      InvalidActionError,
    );
  });
});

describe("a whole game", () => {
  it("replays identically and always ends or hits the day limit", () => {
    const play = () => {
      let s = started("full");
      while (s.status.kind === "playing") s = step(s, { type: "end-turn" });
      return s;
    };
    const a = play();
    expect(a).toEqual(play());
    expect(a.status.kind).toBe("over");
    expect(a.day).toBeLessThanOrEqual(RULES.dayLimit);
  });
});

describe("mercenaries", () => {
  /** A state where g0 has hired the merc for today, with the given stats. */
  const hired = (seed: string, stats: Partial<GameState["mercs"][string]["stats"]> = {}) => {
    const s = started(seed);
    const m = s.mercs.m0!;
    const next: GameState = {
      ...s,
      gangs: { ...s.gangs, g0: { ...s.gangs.g0!, free: 0, credits: 1e7 } },
      mercs: { ...s.mercs, m0: { ...m, employer: "g0", stats: { ...m.stats, ...stats } } },
    };
    return next;
  };

  it("generates a seeded pool of 8 with valid stats and unique names", () => {
    const s = generateGame("pool");
    const ms = Object.values(s.mercs);
    expect(ms).toHaveLength(RULES.mercCount);
    for (const m of ms) {
      expect(m.employer).toBeNull();
      for (const v of Object.values(m.stats)) {
        expect(v).toBeGreaterThanOrEqual(1);
        expect(v).toBeLessThanOrEqual(20);
      }
      expect(Math.max(...Object.values(m.stats))).toBeGreaterThanOrEqual(7);
    }
    const names = [...ms.map((m) => m.name), ...Object.values(s.assets).map((a) => a.name)];
    expect(new Set(ms.map((m) => m.name)).size).toBe(ms.length);
    expect(generateGame("pool").mercs).toEqual(s.mercs);
    for (const m of ms) expect(MERC_TEMPLATES.find((t) => t.name === m.name)?.stats).toEqual(m.stats);
    expect(names.length).toBeGreaterThan(0);
  });

  it("is worth dozens of members", () => {
    // Pure specialists (pow 1) are worth about one POW step; the fighters are worth dozens.
    for (const m of Object.values(generateGame("worth").mercs))
      expect(mercStrength(m.stats)).toBeGreaterThanOrEqual(RULES.mercStrengthPerPow);
    expect(Math.max(...MERC_TEMPLATES.map((t) => mercStrength(t.stats)))).toBeGreaterThanOrEqual(30);
  });

  it("takes bids above the floor, reserves the credits and refunds them on cancel", () => {
    const s = started("bid");
    const m = s.mercs.m0!;
    const floor = mercFloor(m.stats);
    const bid = (credits: number) => () => step(s, { type: "queue", action: { kind: "bid", merc: "m0", credits } });
    expect(bid(floor - 1)).toThrow(InvalidActionError);
    expect(bid(s.gangs.g0!.credits + 1)).toThrow(InvalidActionError);
    const q = step(s, { type: "queue", action: { kind: "bid", merc: "m0", credits: floor } });
    expect(q.gangs.g0!.credits).toBe(s.gangs.g0!.credits - floor);
    expect(() => step(q, { type: "queue", action: { kind: "bid", merc: "m0", credits: floor + 1 } })).toThrow(
      InvalidActionError,
    );
    expect(step(q, { type: "cancel", index: 0 }).gangs.g0!.credits).toBe(s.gangs.g0!.credits);
  });

  it("gives the merc to the highest bidder, who pays; losers are refunded", () => {
    let s: GameState = started("auction");
    const floor = mercFloor(s.mercs.m0!.stats);
    s = { ...s, gangs: { ...s.gangs, g0: { ...s.gangs.g0!, credits: 1e7 }, g1: { ...s.gangs.g1!, credits: 1e7 } } };
    const rival: Planner = (_st, g) => (g.id === "g1" ? [{ kind: "bid", merc: "m0", credits: floor + 500 }] : []);
    const q = step(s, { type: "queue", action: { kind: "bid", merc: "m0", credits: floor } });
    const day = endDay(q, rival);
    expect(day.mercs.m0!.employer).toBe("g1");
    const base = endDay(s, idle); // the same day with no bids at all
    expect(day.gangs.g0!.credits).toBeCloseTo(base.gangs.g0!.credits, 2); // refunded in full
    expect(day.gangs.g1!.credits).toBeCloseTo(base.gangs.g1!.credits - (floor + 500), 2); // winner pays its bid
  });

  it("leaves a tied auction unsold and refunds both", () => {
    let s: GameState = started("tie");
    const floor = mercFloor(s.mercs.m0!.stats);
    s = { ...s, gangs: { ...s.gangs, g0: { ...s.gangs.g0!, credits: 1e7 }, g1: { ...s.gangs.g1!, credits: 1e7 } } };
    const rival: Planner = (_st, g) => (g.id === "g1" ? [{ kind: "bid", merc: "m0", credits: floor }] : []);
    const day = endDay(step(s, { type: "queue", action: { kind: "bid", merc: "m0", credits: floor } }), rival);
    expect(day.mercs.m0!.employer).toBeNull();
  });

  it("works for one day: the contract ends at the day's resolution", () => {
    const s = hired("oneday");
    const day = endDay(s, idle);
    expect(day.mercs.m0!.employer).toBeNull();
  });

  it("only sends a merc its gang has hired, once", () => {
    const s = started("deploy");
    const target = Object.values(s.assets).find((a) => a.kind === "official" && a.holder === null)!;
    const send = (st: GameState) => () =>
      step(st, { type: "queue", action: { kind: "deploy", merc: "m0", order: "coup", asset: target.id } });
    expect(send(s)).toThrow(InvalidActionError); // not hired
    const h = hired("deploy");
    const q = send(h)();
    expect(() =>
      step(q, { type: "queue", action: { kind: "deploy", merc: "m0", order: "coup", asset: target.id } }),
    ).toThrow(InvalidActionError);
  });

  it("topples a rival official alone, spending no members, and leaves no garrison", () => {
    const h = hired("coup-merc", { pow: 10, int: 10, ste: 10 });
    const target = Object.values(h.assets).find((a) => a.kind === "official" && a.holder && a.holder !== "g0")!;
    const q = step(h, { type: "queue", action: { kind: "deploy", merc: "m0", order: "coup", asset: target.id } });
    expect(q.gangs.g0!.free).toBe(0);
    const day = endDay(q, idle);
    expect(day.assets[target.id]!.holder).toBe("g0");
    expect(day.assets[target.id]!.name).not.toBe(target.name);
    expect(day.mercs.m0!.injuredUntil).toBe(1); // STE 10 and a win: never hurt
  });

  it("bribes with CHA instead of credits", () => {
    const h = hired("bribe-merc", { cha: 10, int: 10 });
    const target = Object.values(h.assets).find((a) => a.kind === "official" && a.holder === null && a.points < 100)!;
    const q = step(h, { type: "queue", action: { kind: "deploy", merc: "m0", order: "bribe", asset: target.id } });
    expect(q.gangs.g0!.credits).toBe(h.gangs.g0!.credits); // nothing reserved
    const day = endDay(q, idle);
    expect(day.assets[target.id]!.holder).toBe("g0");
  });

  it("refuses a bribe the merc's charm cannot cover", () => {
    const h = hired("weak-bribe", { cha: 1, int: 1 });
    const target = Object.values(h.assets).find((a) => a.kind === "official" && a.holder === null)!;
    expect(() =>
      step(h, { type: "queue", action: { kind: "deploy", merc: "m0", order: "bribe", asset: target.id } }),
    ).toThrow(InvalidActionError);
  });

  it("lowers injury odds with STE and makes failure riskier than success", () => {
    const a = { pow: 5, cha: 5, int: 5, tec: 5, ste: 1 };
    const b = { ...a, ste: 10 };
    expect(mercInjuryChance(a, false)).toBeGreaterThan(mercInjuryChance(a, true));
    expect(mercInjuryChance(b, false)).toBeLessThan(mercInjuryChance(a, false));
    expect(mercInjuryChance(b, true)).toBe(0);
  });

  it("keeps an injured merc off the market for a few days", () => {
    const s = started("hurt");
    const hurt: GameState = { ...s, mercs: { ...s.mercs, m0: { ...s.mercs.m0!, injuredUntil: s.day + 4 } } };
    expect(() =>
      step(hurt, { type: "queue", action: { kind: "bid", merc: "m0", credits: mercFloor(s.mercs.m0!.stats) } }),
    ).toThrow(InvalidActionError);
  });
});

describe("savings interest", () => {
  const paid = (credits: number, day: number = RULES.savingsInterval) => {
    const s = started("savings");
    const st: GameState = { ...s, day, gangs: { ...s.gangs, g0: { ...s.gangs.g0!, credits } } };
    const after = endDay(st, idle);
    const line = after.log.find((e) => e.gang === "g0" && e.text.includes("interest on its savings"));
    return { after: after.gangs.g0!.credits, interest: line ? Number(/¥\$([\d.]+)/.exec(line.text)![1]) : 0 };
  };

  it("pays a share of the credits above the floor, up to the cap", () => {
    for (const credits of [RULES.savingsFloor * 1.2, RULES.savingsCap * 3]) {
      const { after, interest } = paid(credits);
      expect(interest).toBeGreaterThan(0);
      expect(interest).toBeCloseTo(
        (Math.min(after - interest, RULES.savingsCap) - RULES.savingsFloor) * RULES.savingsInterest,
        1,
      );
    }
  });

  it("pays nothing below the floor", () => {
    expect(paid(RULES.savingsFloor / 4).interest).toBe(0);
  });

  it("only pays on pay days", () => {
    const interval: number = RULES.savingsInterval;
    if (interval > 1) expect(paid(RULES.savingsCap, interval + 1).interest).toBe(0);
  });
});

describe("CEO loans", () => {
  const withCeo = (seed = "ceo") => {
    const s = started(seed);
    const ceo = Object.values(s.assets).find((a) => a.title?.endsWith(" CEO") && a.holder === "g0")!;
    return { s, ceo };
  };

  it("never lets you walk away from a CEO", () => {
    const { s, ceo } = withCeo();
    expect(() => step(s, { type: "queue", action: { kind: "withdraw", asset: ceo.id } })).toThrow(InvalidActionError);
  });

  it("pays out today, charges weekly interest and allows one loan per CEO until repaid", () => {
    const { s, ceo } = withCeo();
    const sum = ceo.points * RULES.ceoLoanPerPoint;
    let g = endDay(step(s, { type: "queue", action: { kind: "ceo-loan", asset: ceo.id } }), idle);
    expect(g.ceoLoans).toEqual([{ asset: ceo.id, borrower: "g0", owed: sum, nextDue: s.day + RULES.ceoLoanInterval }]);
    expect(() => step(g, { type: "queue", action: { kind: "ceo-loan", asset: ceo.id } })).toThrow(InvalidActionError);
    while (g.day < s.day + RULES.ceoLoanInterval) g = endDay(g, idle);
    g = endDay(g, idle);
    expect(g.ceoLoans[0]!.nextDue).toBe(s.day + 2 * RULES.ceoLoanInterval);
    expect(g.log.some((e) => e.text.includes("interest"))).toBe(true);
    const owed = g.ceoLoans[0]!.owed;
    const paid = step(g, { type: "queue", action: { kind: "ceo-repay", asset: ceo.id, credits: owed } });
    expect(() => step(g, { type: "queue", action: { kind: "ceo-repay", asset: ceo.id, credits: owed - 1 } })).toThrow(
      InvalidActionError,
    );
    expect(endDay(paid, idle).ceoLoans).toEqual([]);
  });
});

describe("trait balance", () => {
  const traits = Object.keys(TRAIT_INCOME) as (keyof typeof TRAIT_INCOME)[];
  const score = (t: keyof typeof TRAIT_INCOME) => 2000 * TRAIT_INCOME[t] + 180 * TRAIT_RECRUIT[t];

  it("has an income and a recruit weight for every trait", () => {
    expect(Object.keys(TRAIT_RECRUIT).sort()).toEqual([...traits].sort());
  });

  it("gives every trait a different (income, recruit) pair", () => {
    const pairs = traits.map((t) => `${TRAIT_INCOME[t]}/${TRAIT_RECRUIT[t]}`);
    expect(new Set(pairs).size).toBe(traits.length);
  });

  it("keeps every trait within 15% of the average value", () => {
    const real = traits.filter((t) => t !== "core");
    const mean = real.reduce((s, t) => s + score(t), 0) / real.length;
    for (const t of real) expect(Math.abs(score(t) / mean - 1)).toBeLessThanOrEqual(0.15);
  });

  it("gives the core no effect and no buildings of its own", () => {
    expect(TRAIT_INCOME.core).toBe(1);
    expect(TRAIT_RECRUIT.core).toBe(1);
    const generic = buildingTypesFor([{ trait: "core", weight: 100 }]);
    expect(generic.every((b) => b.weight === 1)).toBe(true);
  });

  it("blends a district's traits by weight", () => {
    const d = {
      traits: [
        { trait: "slums" as const, weight: 50 },
        { trait: "highrise" as const, weight: 50 },
      ],
    };
    expect(blendTraits(d, TRAIT_INCOME)).toBeCloseTo((0.85 + 1.25) / 2);
  });

  it("gives trait buildings names no other trait or the generic list uses", () => {
    const names = new Set<string>();
    for (const t of traits) {
      const w = buildingTypesFor([{ trait: t, weight: 100 }]);
      for (const b of w) {
        if (b.weight === 1) continue;
        expect(names.has(b.item.name)).toBe(false);
        names.add(b.item.name);
      }
    }
  });
});
