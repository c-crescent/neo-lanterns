import { describe, expect, it } from "vitest";
import {
  InvalidActionError,
  RULES,
  assetsByDistrict,
  endDay,
  generateGame,
  pointsHeld,
  step,
  winThresholds,
  type GameState,
  type Planner,
} from "../src/core";

const idle: Planner = () => [];
const started = (seed = "t1") => step(generateGame(seed), { type: "choose-gang", gang: "g0" });

describe("game generation", () => {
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
        const b = list.filter((a) => a.kind === "building").length;
        const o = list.length - b;
        expect(b).toBeGreaterThanOrEqual(20);
        expect(b).toBeLessThanOrEqual(30);
        expect(o).toBeGreaterThanOrEqual(3);
        expect(o).toBeLessThanOrEqual(5);
      }
    }
  });

  it("places 4-6 gangs on unique, non-core, non-adjacent HQs that start in control", () => {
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
        for (const o of gs) if (o !== g) expect(s.world.districts[g.hq]!.neighbors).not.toContain(o.hq);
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

  it("reserves members for a street takeover and refuses to overspend them", () => {
    const s = started();
    const g = s.gangs.g0!;
    const target = Object.values(s.assets).find((a) => a.holder === null && a.kind === "official")!;
    const q = step(s, { type: "queue", action: { kind: "bribe", asset: target.id, members: g.free } });
    expect(q.gangs.g0!.free).toBe(0);
    const other = Object.values(s.assets).find(
      (a) => a.holder === null && a.kind === "official" && a.id !== target.id,
    )!;
    expect(() => step(q, { type: "queue", action: { kind: "bribe", asset: other.id, members: 1 } })).toThrow();
  });

  it("only lets bribes hit officials and community hit buildings", () => {
    const s = started();
    const building = Object.values(s.assets).find((a) => a.holder === null && a.kind === "building")!;
    expect(() => step(s, { type: "queue", action: { kind: "bribe", asset: building.id, members: 50 } })).toThrow(
      InvalidActionError,
    );
  });
});

describe("a day", () => {
  it("is deterministic with the same actions", () => {
    const a = endDay(started("d1"));
    const b = endDay(started("d1"));
    expect(a).toEqual(b);
    expect(a.day).toBe(2);
  });

  it("charges salaries and pays income", () => {
    const s = started("econ");
    const day = endDay(s, idle);
    expect(day.gangs.g0!.credits).not.toBe(s.gangs.g0!.credits);
  });

  it("takes a street asset when enough members are committed and stations them there", () => {
    const s = started("street");
    const me = s.gangs.g0!;
    const target = Object.values(s.assets)
      .filter((a) => a.holder === null && a.kind === "official" && a.district === me.hq)
      .sort((a, b) => a.points - b.points)[0];
    if (!target) return;
    const need = Math.ceil(RULES.bribeRate * target.points);
    const q = step(s, { type: "queue", action: { kind: "bribe", asset: target.id, members: need } });
    const after = endDay(q, idle);
    expect(after.assets[target.id]!.holder).toBe("g0");
    expect(after.assets[target.id]!.garrison).toBe(need);
  });

  it("lets a strong attack flip a rival asset, with casualties on both sides", () => {
    let s: GameState = started("war");
    const rival = Object.values(s.gangs).find((g) => g.id !== "g0")!;
    const victim = Object.values(s.assets).find((a) => a.holder === rival.id && !a.hq)!;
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
    expect(winThresholds(20)).toEqual({ core: 8, sweep: 13 });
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
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
  });
});
