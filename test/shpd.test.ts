import { describe, expect, it } from "vitest";
import {
  HEAT_TIERS,
  RULES,
  SHPD_NAME,
  SHPD_SHORT,
  TRAIT_INCOME,
  TRAIT_POLICING,
  cooled,
  endDay,
  generateGame,
  heatGain,
  heatMultiplier,
  heatTier,
  heatTotal,
  mercQuiet,
  nextTier,
  policingOf,
  precinctHolders,
  rawTier,
  settleHeat,
  step,
  threatenCost,
  type QueuedAction,
  type GameState,
  type Planner,
} from "../src/core";

const idle: Planner = () => [];
const started = (seed = "heat-1"): GameState => step(generateGame(seed), { type: "choose-gang", gang: "g0" });

describe("heat and the SHPD: state (phase 0, no behaviour yet)", () => {
  it("starts every gang with no heat and the SHPD with empty paperwork", () => {
    for (const seed of ["heat-1", "heat-2", "heat-3"]) {
      const s = generateGame(seed);
      expect(Object.keys(s.heat).sort()).toEqual(Object.keys(s.gangs).sort());
      for (const g of Object.keys(s.gangs)) expect(s.heat[g]).toEqual({});
      expect(s.shpd).toEqual({ warrants: [], escalation: {}, lockdowns: [], tiers: {}, nextWarrant: 1 });
    }
  });

  it("keeps the SHPD out of every gang table", () => {
    const s = generateGame("heat-1");
    const ids = Object.keys(s.gangs);
    expect(ids.some((g) => g.toLowerCase().includes("shpd") || s.gangs[g]!.name === SHPD_NAME)).toBe(false);
    expect(Object.keys(s.relations).sort()).toEqual(ids.sort());
    expect(Object.values(s.assets).every((a) => a.holder === null || ids.includes(a.holder))).toBe(true);
    expect(SHPD_SHORT).toBe("SHPD");
  });

  it("is plain JSON and replays identically", () => {
    const s = generateGame("heat-1");
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
    expect(generateGame("heat-1")).toEqual(s);
  });

  it("flags only police stations as precincts, and they are all buildings", () => {
    let precincts = 0;
    for (const seed of ["heat-1", "heat-2", "heat-3", "heat-4", "heat-5"]) {
      for (const a of Object.values(generateGame(seed).assets)) {
        if (!a.precinct) continue;
        precincts++;
        expect(a.kind).toBe("building");
        expect(a.name.endsWith("Police Station")).toBe(true);
      }
    }
    expect(precincts).toBeGreaterThan(0);
    // and every police station is flagged
    for (const a of Object.values(generateGame("heat-1").assets))
      if (a.name.endsWith("Police Station")) expect(a.precinct).toBe(true);
  });

  it("stays cold on a quiet day with nothing to cool", () => {
    const s = endDay(started(), idle);
    expect(s.heat).toEqual(generateGame("heat-1").heat);
    expect(s.shpd.warrants).toEqual([]);
    for (const g of Object.keys(s.gangs)) expect(s.shpd.tiers[g]).toBe("quiet");
  });
});

describe("heat constants", () => {
  it("has a policing weight for every trait, all positive", () => {
    expect(Object.keys(TRAIT_POLICING).sort()).toEqual(Object.keys(TRAIT_INCOME).sort());
    for (const v of Object.values(TRAIT_POLICING)) expect(v).toBeGreaterThan(0);
  });

  it("has ascending tiers inside the cap, and a hysteresis smaller than the first tier", () => {
    const t = RULES.heat.tiers;
    expect(t.watched).toBeLessThan(t.hunted);
    expect(t.hunted).toBeLessThan(t.crackdown);
    expect(t.crackdown).toBeLessThan(t.lockdown);
    expect(t.lockdown).toBeLessThanOrEqual(RULES.heat.max);
    expect(RULES.heat.tierHysteresis).toBeLessThan(t.watched);
  });

  it("has sane rates", () => {
    const h = RULES.heat;
    expect(h.arrestRate).toBeGreaterThan(0);
    expect(h.arrestRate).toBeLessThanOrEqual(1);
    expect(h.decayShare).toBeLessThan(1);
    expect(h.compromisedPrecinct).toBeLessThan(1);
    expect(h.lockdown.resetHeat).toBeLessThan(h.tiers.lockdown);
    expect(h.raidBase.hunted).toBeLessThan(h.raidBase.crackdown);
    expect(h.raidBase.crackdown).toBeLessThan(h.raidBase.lockdown);
  });
});

// ---- phase 1: heat gains, cooling and tiers

const mult = (s: GameState, district: string, gang: string) =>
  heatMultiplier(s.world.districts[district]!, precinctHolders(s.assets)[district] ?? [], gang);
const rivalBuilding = (s: GameState) =>
  Object.values(s.assets).find((a) => a.kind === "building" && a.holder && a.holder !== "g0" && !a.hq)!;
const withHeat = (s: GameState, rows: Record<string, number>): GameState => ({ ...s, heat: { ...s.heat, g0: rows } });
/** The first district id that is not `not`. */
const otherDistrict = (s: GameState, not: string) => Object.keys(s.world.districts).sort().find((d) => d !== not)!;
const queue = (s: GameState, action: QueuedAction) => step(s, { type: "queue", action });

describe("heat gained", () => {
  it("charges an attack in the target's district, with the casualties, times its policing", () => {
    const s0 = started("heat-atk");
    const target = rivalBuilding(s0);
    const s = { ...s0, assets: { ...s0.assets, [target.id]: { ...target, garrison: 0 } } };
    const after = endDay(queue(s, { kind: "attack", asset: target.id, members: 1 }), idle);
    const m = mult(s, target.district, "g0");
    // the lone attacker always loses at least 1 member and nobody defends
    const want = Math.round((heatGain(RULES.heat.gain.attack, m) + heatGain(RULES.heat.gain.perCasualty, m)) * 100) / 100;
    expect(after.heat.g0![target.district]).toBeCloseTo(want, 2);
    expect(Object.keys(after.heat.g0!)).toEqual([target.district]);
    // the victim is not blamed
    expect(after.heat[target.holder!]).toEqual({});
  });

  it("charges threats, coups and bribes aimed at held officials, but not bribes of street officials", () => {
    const s0 = started("heat-off");
    const official = Object.values(s0.assets).find((a) => a.kind === "official" && a.holder && a.holder !== "g0")!;
    const s: GameState = { ...s0, gangs: { ...s0.gangs, g0: { ...s0.gangs.g0!, free: 500, credits: 1e7 } } };
    const run = (a: QueuedAction) => endDay(queue(s, a), idle).heat.g0![official.district] ?? 0;
    const m = mult(s, official.district, "g0");
    expect(run({ kind: "threaten", asset: official.id, members: threatenCost(official) })).toBeCloseTo(
      heatGain(RULES.heat.gain.threaten, m),
      2,
    );
    expect(run({ kind: "bribe", asset: official.id, credits: 1e6 })).toBeCloseTo(heatGain(RULES.heat.gain.bribe, m), 2);
    expect(run({ kind: "coup", asset: official.id, members: 5 })).toBeGreaterThanOrEqual(heatGain(RULES.heat.gain.coup, m));
    const street = Object.values(s.assets).find((a) => a.holder === null && a.kind === "official")!;
    expect(endDay(queue(s, { kind: "bribe", asset: street.id, credits: 1e6 }), idle).heat.g0).toEqual({});
  });

  it("charges a street takeover only a little, and does not count it as loud", () => {
    const s0 = started("heat-street");
    const b = Object.values(s0.assets).find((a) => a.kind === "building" && a.holder === null)!;
    const other = otherDistrict(s0, b.district);
    const s = withHeat({ ...s0, gangs: { ...s0.gangs, g0: { ...s0.gangs.g0!, free: 500 } } }, { [other]: 10 });
    const after = endDay(queue(s, { kind: "community", asset: b.id, members: 20 }), idle);
    expect(after.heat.g0![b.district]).toBeCloseTo(heatGain(RULES.heat.gain.community, mult(s, b.district, "g0")), 2);
    expect(after.heat.g0![other]).toBe(cooled(10, true)); // a quiet day: the bonus applies
  });

  it("is quieter for a stealthy merc and never goes below zero", () => {
    expect(mercQuiet(0)).toBe(0);
    expect(heatGain(6, 1, mercQuiet(5))).toBeCloseTo(6 * (1 - 5 * RULES.heat.mercStealth), 2);
    expect(mercQuiet(100)).toBeLessThan(1);
    expect(heatGain(0, 1.4)).toBe(0);
  });
});

describe("policing", () => {
  it("watches civic districts more than slums, and adds presence for each unheld police station", () => {
    const civic = { traits: [{ trait: "civic" as const, weight: 100 }] };
    const slums = { traits: [{ trait: "slums" as const, weight: 100 }] };
    expect(policingOf(civic)).toBeGreaterThan(policingOf(slums));
    expect(policingOf(civic, [null, null])).toBeCloseTo(policingOf(civic) + 2 * RULES.heat.precinctPresence, 2);
    expect(policingOf(civic, ["g1"])).toBe(policingOf(civic)); // a held station adds no presence
  });

  it("halves a gang's heat in a district where it holds a police station", () => {
    const civic = { traits: [{ trait: "civic" as const, weight: 100 }] };
    const full = heatMultiplier(civic, [null], "g0");
    const held = heatMultiplier(civic, ["g0"], "g0");
    expect(held).toBeCloseTo(policingOf(civic, ["g0"]) * RULES.heat.compromisedPrecinct, 2);
    expect(held).toBeLessThan(full);
    expect(heatMultiplier(civic, ["g1"], "g0")).toBe(policingOf(civic, ["g1"])); // someone else's station does not help
  });
});

describe("heat cooling", () => {
  it("cools every district each day, faster on a quiet day, and drops cold districts", () => {
    expect(cooled(10, false)).toBeCloseTo(10 - RULES.heat.decayFlat - RULES.heat.decayShare * 10, 2);
    expect(cooled(10, true)).toBeCloseTo(cooled(10, false) - RULES.heat.quietBonus, 2);
    expect(cooled(0.5, true)).toBe(0);
    expect(settleHeat({ a: 0.5, b: 40 }, {}, true)).not.toHaveProperty("a");
  });

  it("cools yesterday's heat before adding today's, so new heat is not cooled at once", () => {
    expect(settleHeat({ a: 10 }, { a: 5 }, false).a).toBeCloseTo(cooled(10, false) + 5, 2);
  });

  it("caps a gang's total heat", () => {
    const rows = settleHeat({ a: 60, b: 30 }, { a: 50, c: 50 }, false);
    expect(heatTotal(rows)).toBeLessThanOrEqual(RULES.heat.max);
    expect(heatTotal({ a: 90, b: 90 })).toBe(RULES.heat.max);
    expect(Object.values(rows).every((v) => v >= 0)).toBe(true);
  });

  it("cools heat in a whole game day: an idle day takes the quiet bonus off", () => {
    const s0 = started("heat-cool");
    const s = withHeat(s0, { d00: 30, d01: 20 });
    const after = endDay(s, idle);
    expect(after.heat.g0).toEqual({ d00: cooled(30, true), d01: cooled(20, true) });
  });
});

describe("heat tiers", () => {
  it("starts each tier at its threshold", () => {
    const t = RULES.heat.tiers;
    expect(rawTier(0)).toBe("quiet");
    expect(rawTier(t.watched - 0.01)).toBe("quiet");
    expect(rawTier(t.watched)).toBe("watched");
    expect(rawTier(t.hunted)).toBe("hunted");
    expect(rawTier(t.crackdown)).toBe("crackdown");
    expect(rawTier(t.lockdown)).toBe("lockdown");
  });

  it("keeps a tier until the total is 5 below its threshold", () => {
    const t = RULES.heat.tiers;
    expect(heatTier(t.hunted - 1, "hunted")).toBe("hunted");
    expect(heatTier(t.hunted - RULES.heat.tierHysteresis, "hunted")).toBe("hunted");
    expect(heatTier(t.hunted - RULES.heat.tierHysteresis - 0.01, "hunted")).toBe("watched");
    expect(heatTier(t.hunted - 1, "quiet")).toBe("watched"); // rising is immediate
    expect(heatTier(0, "crackdown")).toBe("quiet"); // a big drop falls through every tier
  });

  it("names the next tier and what is missing", () => {
    expect(nextTier(30, "watched")).toEqual({ tier: "hunted", need: RULES.heat.tiers.hunted - 30 });
    expect(nextTier(100, "lockdown")).toBeNull();
    expect(HEAT_TIERS).toHaveLength(5);
  });

  it("records a rising tier in the state and the log, and every rival's tier is public state", () => {
    const s0 = started("heat-tier");
    const after = endDay(withHeat(s0, { d00: 70 }), idle); // cools to 70 - 1 - 2.8 - 2
    expect(after.shpd.tiers.g0).toBe("hunted");
    expect(after.log.some((l) => l.text.includes("SHPD") && l.gang === "g0")).toBe(true);
    // falling again is not announced
    const calmer = endDay({ ...after, heat: { ...after.heat, g0: { d00: 10 } } }, idle);
    expect(calmer.log.filter((l) => l.text.includes("SHPD") && l.day === after.day)).toHaveLength(0);
  });

  it("clears an eliminated gang's heat", () => {
    const s0 = started("heat-dead");
    const assets = { ...s0.assets };
    for (const id of Object.keys(assets))
      if (assets[id]!.holder === "g1") assets[id] = { ...assets[id]!, holder: null, garrison: 0 };
    const after = endDay(withHeat({ ...s0, assets, heat: { ...s0.heat, g1: { d00: 40 } } }, {}), idle);
    expect(after.gangs.g1!.alive).toBe(false);
    expect(after.heat.g1).toBeUndefined();
    expect(after.shpd.tiers.g1).toBeUndefined();
  });
});

describe("heat determinism", () => {
  it("replays a fought game identically, as plain JSON", () => {
    const play = () => {
      let s = started("heat-replay");
      for (let i = 0; i < 12; i++) s = endDay(s);
      return s;
    };
    const a = play();
    expect(play()).toEqual(a);
    expect(JSON.parse(JSON.stringify(a.heat))).toEqual(a.heat);
    expect(Object.values(a.heat).flatMap((r) => Object.values(r)).every((v) => v > 0)).toBe(true);
    expect(Object.values(a.heat).some((r) => Object.keys(r).length > 0)).toBe(true);
  });
});
