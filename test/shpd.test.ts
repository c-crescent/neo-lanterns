import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  HEAT_TIERS,
  RULES,
  SHPD_NAME,
  SHPD_SHORT,
  TRAIT_INCOME,
  TRAIT_POLICING,
  Rng,
  payoffMax,
  payoffPrice,
  payoffRoom,
  casualties,
  cooled,
  defenceOf,
  endDay,
  makeContext,
  planGang,
  raidStrength,
  settlePrice,
  validate,
  warrantCount,
  warrantTargets,
  generateGame,
  heatGain,
  heatMultiplier,
  heatTier,
  heatTotal,
  incomeFor,
  lockdownOf,
  lockedFor,
  mercQuiet,
  nextTier,
  policingOf,
  precinctHolders,
  rawTier,
  recruitsFor,
  settleHeat,
  step,
  threatenCost,
  type QueuedAction,
  type GameState,
  type Planner,
} from "../src/core";

// the suite plays from day 1, so the SHPD is on from the start here; "the SHPD starts late" below turns the delay back on
const DEFAULT_START = RULES.heat.startDay;
const DEFAULT_LOCKDOWN = RULES.heat.lockdown.enabled;
(RULES.heat as { startDay: number }).startDay = 1;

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

// ---- phase 2: warrants, raids, settling

const mine = (s: GameState, gang = "g0") =>
  Object.values(s.assets).find((a) => a.holder === gang && a.kind === "building" && !a.hq)!;
/** A state where `gang` holds `asset` with `garrison` members and a warrant of `strength` stands against it. */
function raided(seed: string, strength: number, garrison = 10, gang = "g0") {
  const s0 = started(seed);
  const a = mine(s0, gang);
  const s: GameState = {
    ...s0,
    assets: { ...s0.assets, [a.id]: { ...a, garrison } },
    gangs: { ...s0.gangs, [gang]: { ...s0.gangs[gang]!, free: 200, credits: 1e6 } },
    heat: { ...s0.heat, [gang]: { [a.district]: 30 } },
    shpd: { ...s0.shpd, warrants: [{ id: "w1", gang, asset: a.id, strength, issuedDay: s0.day - 1 }], nextWarrant: 2 },
  };
  return { s, a };
}

describe("warrant maths", () => {
  it("issues warrants by tier", () => {
    expect(warrantCount("quiet", 0)).toBe(0);
    expect(warrantCount("watched", 0)).toBe(0);
    expect(warrantCount("hunted", 0.1)).toBe(1);
    expect(warrantCount("hunted", 0.9)).toBe(0);
    expect(warrantCount("crackdown", 0.99)).toBe(1);
    expect(warrantCount("lockdown", 0.99)).toBe(2);
  });

  it("scales raid strength with tier, heat, policing and escalation, with a floor", () => {
    const base = raidStrength("hunted", 60, 1, 10, false);
    expect(base).toBeCloseTo(RULES.heat.raidBase.hunted * 0.6, 2);
    expect(raidStrength("crackdown", 60, 1, 10, false)).toBeGreaterThan(base);
    expect(raidStrength("hunted", 60, 1.5, 10, false)).toBeGreaterThan(base);
    expect(raidStrength("hunted", 60, 1, 10, true)).toBeCloseTo(base * RULES.heat.escalationMultiplier, 1);
    expect(raidStrength("hunted", 1, 0.6, 400, false)).toBeCloseTo(400 * RULES.heat.raidMinPerPoint, 2);
  });

  it("prices settling by raid strength", () => {
    expect(settlePrice(10)).toBe(10 * RULES.heat.settle.perStrength);
    expect(settlePrice(10.01)).toBe(Math.ceil(10.01 * RULES.heat.settle.perStrength));
  });

  it("names buildings in the hottest district first, never officials, never an HQ below Crackdown", () => {
    const s = started("heat-targets");
    const hq = Object.values(s.assets).find((a) => a.hq && a.holder === "g0")!;
    const rows = { [hq.district]: 50, elsewhere: 10 };
    for (let i = 0; i < 25; i++) {
      const picks = warrantTargets(s.assets, rows, "g0", "hunted", 3, Rng.fromSeed(`t${i}`));
      expect(picks.length).toBeGreaterThan(0);
      for (const a of picks) {
        expect(a.district).toBe(hq.district);
        expect(a.kind).toBe("building");
        expect(a.hq).toBe(false);
        expect(a.holder).toBe("g0");
      }
      expect(new Set(picks.map((a) => a.id)).size).toBe(picks.length);
    }
    const all = new Set<string>();
    for (let i = 0; i < 60; i++)
      for (const a of warrantTargets(s.assets, rows, "g0", "crackdown", 8, Rng.fromSeed(`c${i}`))) all.add(a.id);
    expect(all.has(hq.id)).toBe(true);
  });

  it("skips assets already under a warrant, and returns nothing for a gang with no heat", () => {
    const s = started("heat-taken");
    const a = mine(s);
    const rows = { [a.district]: 40 };
    const first = warrantTargets(s.assets, rows, "g0", "hunted", 1, Rng.fromSeed("x"));
    const again = warrantTargets(s.assets, rows, "g0", "hunted", 1, Rng.fromSeed("x"), new Set(first.map((f) => f.id)));
    expect(again.every((b) => b.id !== first[0]!.id)).toBe(true);
    expect(warrantTargets(s.assets, {}, "g0", "crackdown", 3, Rng.fromSeed("x"))).toEqual([]);
  });
});

describe("issuing warrants", () => {
  it("names a building in a Crackdown gang's hottest district and fixes the strength", () => {
    const s0 = started("heat-issue");
    const hq = Object.values(s0.assets).find((a) => a.hq && a.holder === "g0")!;
    const s = withHeat(s0, { [hq.district]: 90 });
    const after = endDay(s, idle);
    expect(after.shpd.tiers.g0).toBe("crackdown");
    const mineW = after.shpd.warrants.filter((w) => w.gang === "g0");
    expect(mineW).toHaveLength(1);
    const w = mineW[0]!;
    const a = after.assets[w.asset]!;
    expect(a.district).toBe(hq.district);
    expect(a.kind).toBe("building");
    expect(a.holder).toBe("g0");
    expect(w.issuedDay).toBe(s.day);
    const total = heatTotal(after.heat.g0);
    expect(w.strength).toBeCloseTo(
      raidStrength("crackdown", total, policingOf(after.world.districts[a.district]!, precinctHolders(after.assets)[a.district] ?? []), a.points, false),
      2,
    );
    expect(after.log.some((l) => l.text.includes("warrant") && l.gang === "g0")).toBe(true);
    expect(w.id).toBe("w1");
    expect(after.shpd.nextWarrant).toBe(2);
  });

  it("issues none to a Quiet or Watched gang, and some, not always, to a Hunted one", () => {
    const issued = (heat: number, seed: string) => {
      const s0 = started(seed);
      const hq = Object.values(s0.assets).find((a) => a.hq && a.holder === "g0")!;
      return endDay(withHeat(s0, { [hq.district]: heat }), idle).shpd.warrants.filter((w) => w.gang === "g0").length;
    };
    for (const seed of ["i1", "i2", "i3"]) {
      expect(issued(10, seed)).toBe(0);
      expect(issued(35, seed)).toBe(0);
    }
    const hunted = ["h1", "h2", "h3", "h4", "h5", "h6", "h7", "h8", "h9", "h10", "h11", "h12"].map((seed) => issued(70, seed));
    expect(hunted.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    expect(hunted.reduce((a, b) => a + b, 0)).toBeLessThan(hunted.length);
  });

  it("gives a warrant only to living gangs, and keeps ids unique across days", () => {
    const d0 = started("heat-ids");
    const hot = Object.keys(d0.world.districts).sort()[3]!;
    let s = d0;
    const seen = new Set<string>();
    for (let i = 0; i < 25; i++) {
      s = endDay(withHeat(s, { [hot]: 90 })); // topped up each day: the AI's lie-low and the halved gains would otherwise keep it cool
      for (const w of s.shpd.warrants) {
        expect(seen.has(w.id)).toBe(false);
        seen.add(w.id);
        expect(s.gangs[w.gang]!.alive).toBe(true);
        expect(s.assets[w.asset]!.kind).toBe("building");
        expect(s.assets[w.asset]!.holder).toBe(w.gang);
      }
      if (s.status.kind === "over") break;
    }
    expect(seen.size).toBeGreaterThan(0);
  });
});

describe("raids", () => {
  it("seizes an asset a raid beats: it goes to the street, half the garrison is jailed, a fine is paid", () => {
    const { s, a } = raided("raid-win", 1e6, 10);
    const after = endDay(s, idle);
    expect(after.assets[a.id]!.holder).toBeNull();
    expect(after.assets[a.id]!.garrison).toBe(0);
    const text = after.log.map((l) => l.text).join("\n");
    expect(text).toContain(`The SHPD raided ${a.name}`);
    expect(text).toContain("5 jailed");
    expect(text).toContain(`fined ¥$${a.points * RULES.heat.finePerPoint}`);
    // relief: 30 - 20, then a quiet day's cooling
    expect(after.heat.g0![a.district]).toBeCloseTo(cooled(30 - RULES.heat.raidRelief, true), 2);
    expect(after.shpd.warrants.filter((w) => w.id === "w1")).toEqual([]);
  });

  it("confiscates the bots on a seized asset", () => {
    const { s, a } = raided("raid-bots", 1e6, 10);
    const bots = { b1: { id: "b1", owner: "g0", model: "sentry", modules: [], asset: a.id } };
    const after = endDay({ ...s, warbots: bots, nextWarBot: 2 }, idle);
    expect(after.warbots.b1).toBeUndefined();
  });

  it("is beaten back by a strong garrison: casualties, more heat, and an escalation", () => {
    const { s, a } = raided("raid-hold", 0.1, 50);
    const after = endDay(s, idle);
    expect(after.assets[a.id]!.holder).toBe("g0");
    expect(after.assets[a.id]!.garrison).toBeLessThan(50);
    expect(after.assets[a.id]!.garrison).toBe(50 - casualties(RULES.defenderLossFloor, 50));
    const m = mult(s, a.district, "g0");
    expect(after.heat.g0![a.district]).toBeCloseTo(cooled(30, false) + heatGain(RULES.heat.gain.copFight, m), 2);
    expect(after.shpd.escalation.g0).toEqual({ until: s.day + RULES.heat.escalationDays - 1 });
    expect(after.log.some((l) => l.text.includes("beat back the SHPD"))).toBe(true);
  });

  it("lapses quietly if the gang no longer holds the asset", () => {
    const { s, a } = raided("raid-lapse", 1e6, 10);
    const gone: GameState = { ...s, assets: { ...s.assets, [a.id]: { ...s.assets[a.id]!, holder: "g1" } } };
    const after = endDay(gone, idle);
    expect(after.assets[a.id]!.holder).toBe("g1");
    expect(after.log.some((l) => l.text.includes("SHPD raided"))).toBe(false);
    expect(after.shpd.warrants.some((w) => w.id === "w1")).toBe(false);
  });

  it("takes defence into account: reinforcing before the raid can turn it away", () => {
    const { s, a } = raided("raid-reinforce", 0, 10);
    const D = defenceOf(s.assets[a.id]!);
    const strong: GameState = { ...s, shpd: { ...s.shpd, warrants: [{ ...s.shpd.warrants[0]!, strength: D + 5 }] } };
    expect(endDay(strong, idle).assets[a.id]!.holder).toBeNull();
    const held = endDay(queue(strong, { kind: "reinforce", asset: a.id, members: 20 }), idle);
    expect(held.assets[a.id]!.holder).toBe("g0");
  });

  it("lets a gang walk away first: no fine, no arrests", () => {
    const { s, a } = raided("raid-walk", 1e6, 10);
    const after = endDay(queue(s, { kind: "withdraw", asset: a.id }), idle);
    expect(after.assets[a.id]!.holder).toBeNull();
    expect(after.log.some((l) => l.text.includes("SHPD raided"))).toBe(false);
    expect(after.log.some((l) => l.text.includes("pulled out"))).toBe(true);
  });

  it("raids an HQ at double defence", () => {
    const s0 = started("raid-hq");
    const hq = Object.values(s0.assets).find((a) => a.hq && a.holder === "g0")!;
    const D = defenceOf(hq);
    const w = { id: "w1", gang: "g0", asset: hq.id, strength: D / 2 + 1, issuedDay: 0 };
    const s = { ...s0, shpd: { ...s0.shpd, warrants: [w] } };
    expect(D).toBeCloseTo((hq.garrison + RULES.defenceBase * hq.points) * RULES.hqDefenceMultiplier, 2);
    // a raid that would beat the base defence alone fails against the doubled HQ
    expect(endDay(s, idle).assets[hq.id]!.holder).toBe("g0");
  });
});

describe("settling a warrant", () => {
  it("pays the SHPD, drops the warrant, cools the district a little and leaves the asset alone", () => {
    const { s, a } = raided("settle-ok", 1e6, 10);
    const price = settlePrice(1e6);
    const poor: GameState = { ...s, gangs: { ...s.gangs, g0: { ...s.gangs.g0!, credits: price + 50_000 } } };
    const q = queue(poor, { kind: "settle", warrant: "w1", credits: price });
    expect(q.gangs.g0!.credits).toBe(50_000); // reserved now
    const after = endDay(q, idle);
    expect(after.assets[a.id]!.holder).toBe("g0");
    expect(after.log.some((l) => l.text.includes("settled the SHPD warrant"))).toBe(true);
    expect(after.heat.g0![a.district]).toBeCloseTo(cooled(30 - RULES.heat.settle.relief, true), 2);
    expect(after.shpd.warrants.some((w) => w.id === "w1")).toBe(false);
  });

  it("refunds on cancel", () => {
    const { s } = raided("settle-cancel", 20);
    const price = settlePrice(20);
    const q = queue(s, { kind: "settle", warrant: "w1", credits: price });
    expect(q.gangs.g0!.credits).toBe(s.gangs.g0!.credits - price);
    expect(step(q, { type: "cancel", index: 0 }).gangs.g0!.credits).toBe(s.gangs.g0!.credits);
  });

  it("refuses wrong, foreign, duplicate or unaffordable settlements", () => {
    const { s } = raided("settle-bad", 20);
    const price = settlePrice(20);
    const bad = (a: QueuedAction, st = s) => validate(st, { type: "queue", action: a });
    expect(bad({ kind: "settle", warrant: "nope", credits: price })).toBe("No such warrant");
    expect(bad({ kind: "settle", warrant: "w1", credits: price + 1 })).toContain("Settling costs");
    const other: GameState = {
      ...s,
      shpd: { ...s.shpd, warrants: [{ ...s.shpd.warrants[0]!, gang: "g1" }] },
    };
    expect(bad({ kind: "settle", warrant: "w1", credits: price }, other)).toBe("No such warrant");
    const broke: GameState = { ...s, gangs: { ...s.gangs, g0: { ...s.gangs.g0!, credits: price - 1 } } };
    expect(bad({ kind: "settle", warrant: "w1", credits: price }, broke)).toBe("Not enough ¥$");
    const q = queue(s, { kind: "settle", warrant: "w1", credits: price });
    expect(bad({ kind: "settle", warrant: "w1", credits: price }, q)).toBe("Already queued");
  });
});

describe("escalation", () => {
  it("expires after its days and is cleared for a finished gang", () => {
    const s0 = started("esc");
    const s = { ...s0, shpd: { ...s0.shpd, escalation: { g0: { until: s0.day - 1 }, g1: { until: s0.day + 5 } } } };
    const after = endDay(s, idle);
    expect(after.shpd.escalation.g0).toBeUndefined();
    expect(after.shpd.escalation.g1).toEqual({ until: s0.day + 5 });
  });

  it("makes the next warrants stronger while it lasts", () => {
    const s0 = started("esc-str");
    const hq = Object.values(s0.assets).find((a) => a.hq && a.holder === "g0")!;
    const base = withHeat(s0, { [hq.district]: 90 });
    const strong = { ...base, shpd: { ...base.shpd, escalation: { g0: { until: s0.day + 2 } } } };
    const w0 = endDay(base, idle).shpd.warrants.find((w) => w.gang === "g0")!;
    const w1 = endDay(strong, idle).shpd.warrants.find((w) => w.gang === "g0")!;
    expect(w1.asset).toBe(w0.asset);
    expect(w1.strength).toBeGreaterThan(w0.strength);
  });
});

describe("the AI answers warrants", () => {
  const plan = (s: GameState, gang = "g1") => planGang(s, s.gangs[gang]!, makeContext(s), Rng.fromSeed("ai-shpd"));
  const warranted = (seed: string, tweak: (s: GameState, a: ReturnType<typeof mine>) => GameState) => {
    const s0 = started(seed);
    const a = mine(s0, "g1");
    const w = { id: "w1", gang: "g1", asset: a.id, strength: 0, issuedDay: 0 };
    const s: GameState = { ...s0, shpd: { ...s0.shpd, warrants: [w], nextWarrant: 2 } };
    const D = defenceOf(a);
    const base = tweak({ ...s, shpd: { ...s.shpd, warrants: [{ ...w, strength: D * 1.3 }] } }, a);
    return { s: base, a };
  };

  it("holds an asset it can reinforce cheaply", () => {
    const { s, a } = warranted("ai-hold", (st) => ({ ...st, gangs: { ...st.gangs, g1: { ...st.gangs.g1!, free: 400 } } }));
    const out = plan(s);
    const r = out.find((x) => x.kind === "reinforce" && x.asset === a.id);
    expect(r).toBeDefined();
    const add = (r as { members: number }).members;
    const need = defenceOf({ ...s.assets[a.id]!, garrison: s.assets[a.id]!.garrison + add });
    expect(need).toBeGreaterThan(s.shpd.warrants[0]!.strength);
  });

  it("settles when it cannot reinforce but is rich", () => {
    const { s, a } = warranted("ai-settle", (st) => ({
      ...st,
      gangs: { ...st.gangs, g1: { ...st.gangs.g1!, free: 0, credits: 1e6 } },
    }));
    const out = plan(s);
    expect(out).toContainEqual({ kind: "settle", warrant: "w1", credits: settlePrice(s.shpd.warrants[0]!.strength) });
    expect(out.some((x) => x.kind === "withdraw" && x.asset === a.id)).toBe(false);
  });

  it("walks away from a doomed, cheap asset when it has neither members nor money", () => {
    const { s, a } = warranted("ai-walk", (st) => ({
      ...st,
      gangs: { ...st.gangs, g1: { ...st.gangs.g1!, free: 0, credits: 0 } },
    }));
    expect(plan(s).some((x) => x.kind === "withdraw" && x.asset === a.id)).toBe(true);
  });

  it("does not trim the garrison of an asset under warrant", () => {
    const { s, a } = warranted("ai-trim", (st, asset) => ({
      ...st,
      assets: { ...st.assets, [asset.id]: { ...asset, garrison: 400 } },
      gangs: { ...st.gangs, g1: { ...st.gangs.g1!, free: 0 } },
    }));
    const out = plan(s);
    expect(out.some((x) => x.kind === "reduce" && x.asset === a.id)).toBe(false);
  });

  it("ignores a warrant its asset already beats", () => {
    const { s, a } = warranted("ai-ignore", (st) => ({
      ...st,
      shpd: { ...st.shpd, warrants: [{ ...st.shpd.warrants[0]!, strength: 0.01 }] },
    }));
    const out = plan(s);
    expect(out.some((x) => x.kind === "settle")).toBe(false);
    expect(out.some((x) => x.kind === "withdraw" && x.asset === a.id)).toBe(false);
  });
});

describe("raids in whole games", () => {
  it("replays identically and keeps every warrant pointing at a held building", () => {
    const play = () => {
      let s = started("raid-replay");
      const seen: GameState["shpd"]["warrants"] = [];
      for (let i = 0; i < 40 && s.status.kind === "playing"; i++) {
        s = endDay(s);
        for (const w of s.shpd.warrants) {
          expect(s.assets[w.asset]!.holder).toBe(w.gang);
          expect(s.assets[w.asset]!.kind).toBe("building");
          expect(w.strength).toBeGreaterThan(0);
          seen.push(w);
        }
      }
      return { s, seen };
    };
    const a = play();
    const b = play();
    expect(b.s).toEqual(a.s);
    expect(JSON.parse(JSON.stringify(a.s.shpd))).toEqual(a.s.shpd);
    expect(a.seen.length).toBeGreaterThan(0);
  });
});

// ---- phase 3: payoff and the AI's heat budget

type Payoff = Extract<QueuedAction, { kind: "payoff" }>;
const dist = (s: GameState, i: number) => Object.keys(s.world.districts).sort()[i]!;
const hotState = (seed: string, rows: Record<number, number>, credits = 1e6) => {
  const s0 = started(seed);
  const heat: Record<string, number> = {};
  for (const [i, h] of Object.entries(rows)) heat[dist(s0, +i)] = h;
  const s: GameState = { ...s0, heat: { ...s0.heat, g0: heat }, gangs: { ...s0.gangs, g0: { ...s0.gangs.g0!, credits } } };
  return { s, d: (i: number) => dist(s0, i) };
};
const bad = (st: GameState, a: QueuedAction) => validate(st, { type: "queue", action: a });
const pay = (district: string, heat: number, at = 30): Payoff => ({ kind: "payoff", district, heat, credits: payoffPrice(at, heat) });

describe("payoff price", () => {
  it("costs more per point the hotter the district is", () => {
    expect(payoffPrice(0, 10)).toBe(10 * RULES.heat.payoff.perPoint);
    expect(payoffPrice(50, 10)).toBe(10 * RULES.heat.payoff.perPoint * 2);
    expect(payoffPrice(30, 5)).toBeGreaterThan(payoffPrice(10, 5));
  });

  it("rounds the most that can be bought up to a whole point, and tracks the daily cap", () => {
    expect(payoffMax(4.2)).toBe(5);
    expect(payoffMax(4)).toBe(4);
    expect(payoffRoom([])).toBe(RULES.heat.payoff.dailyCap);
    expect(payoffRoom([{ kind: "payoff", heat: 10 }, { kind: "hire" }])).toBe(RULES.heat.payoff.dailyCap - 10);
    expect(payoffRoom([{ kind: "payoff", heat: 99 }])).toBe(0);
  });
});

describe("paying off heat", () => {
  it("reserves the price, takes the heat off at the end of the day, and cools the rest as usual", () => {
    const { s, d } = hotState("pay-ok", { 0: 30 });
    const p = pay(d(0), 10);
    const q = queue(s, p);
    expect(q.gangs.g0!.credits).toBe(1e6 - p.credits);
    const after = endDay(q, idle);
    expect(after.heat.g0![d(0)]).toBeCloseTo(cooled(20, true), 2); // 30 - 10 bought off, then a quiet day's cooling
    expect(after.log.some((l) => l.text.includes("paid the SHPD off") && l.gang === "g0")).toBe(true);
  });

  it("refunds on cancel", () => {
    const { s, d } = hotState("pay-cancel", { 0: 30 });
    expect(step(queue(s, pay(d(0), 5)), { type: "cancel", index: 0 }).gangs.g0!.credits).toBe(1e6);
  });

  it("refunds the part that was not needed when the heat is already gone", () => {
    // a raid's relief takes 20 off the district before the payoff is applied: 22 heat -> 2 left to remove
    const { s, a } = raided("pay-refund", 1e6, 10);
    const hot: GameState = { ...s, heat: { g0: { [a.district]: 22 } } };
    const p = pay(a.district, 22, 22);
    const withPay = endDay(queue(hot, p), idle);
    const without = endDay(hot, idle);
    expect(without.gangs.g0!.credits - withPay.gangs.g0!.credits).toBeCloseTo((p.credits * 2) / 22, 0);
    expect(withPay.heat.g0![a.district] ?? 0).toBe(0);
  });

  it("refuses bad payoffs", () => {
    const { s, d } = hotState("pay-bad", { 0: 30, 1: 30, 2: 30 });
    expect(bad(s, pay("nowhere", 5))).toBe("No such district");
    expect(bad(s, pay(d(9), 5))).toBe("No heat there");
    expect(bad(s, pay(d(0), 0))).toBe("Buy off at least 1 heat");
    expect(bad(s, { ...pay(d(0), 5), heat: 2.5 })).toBe("Buy off at least 1 heat");
    expect(bad(s, pay(d(0), 31))).toBe("Only 30 heat there");
    expect(bad(s, { ...pay(d(0), 5), credits: 1 })).toContain("That costs");
    expect(bad({ ...s, gangs: { ...s.gangs, g0: { ...s.gangs.g0!, credits: 10 } } }, pay(d(0), 5))).toBe("Not enough ¥$");
    expect(bad(queue(s, pay(d(0), 5)), pay(d(0), 5))).toBe("Already queued");
  });

  it("caps a gang's daily payoff across districts", () => {
    const { s, d } = hotState("pay-cap", { 0: 40, 1: 40 });
    const cap = RULES.heat.payoff.dailyCap;
    const q = queue(s, pay(d(0), cap - 5, 40));
    expect(bad(q, pay(d(1), 6, 40))).toBe("You can buy off 5 more heat today");
    expect(bad(q, pay(d(1), 5, 40))).toBeNull();
    expect(payoffRoom(queue(q, pay(d(1), 5, 40)).queue)).toBe(0);
  });

  it("does not stack with settling a warrant in the same district", () => {
    const { s, a } = raided("pay-settle", 20);
    const p = pay(a.district, 5);
    const settle: QueuedAction = { kind: "settle", warrant: "w1", credits: settlePrice(20) };
    expect(bad(queue(s, settle), p)).toBe("Settling a warrant there already cools it");
    expect(bad(queue(s, p), settle)).toBe("You are already paying off that district");
  });

  it("lowers the tier a gang is in, which can head off warrants", () => {
    const { s, d } = hotState("pay-tier", { 0: 60, 1: 30 }); // 90 total: Crackdown
    const quiet = endDay(s, idle);
    expect(quiet.shpd.tiers.g0).toBe("crackdown");
    const paid = endDay(queue(s, pay(d(0), 25, 60)), idle);
    expect(heatTotal(paid.heat.g0)).toBeLessThan(heatTotal(quiet.heat.g0));
    expect(paid.shpd.tiers.g0).not.toBe("crackdown");
  });
});

describe("the AI and its heat budget", () => {
  const plan = (s: GameState, gang = "g1") => planGang(s, s.gangs[gang]!, makeContext(s), Rng.fromSeed("ai-heat"));
  const loud = (out: QueuedAction[]) =>
    out.filter((x) => x.kind === "attack" || x.kind === "coup" || x.kind === "threaten" || (x.kind === "deploy" && x.order !== "community"));
  /** A gang that is neither striking nor weary on day 1, with the given aggression and heat rows. */
  const ai = (seed: string, aggression: number, rows: Record<string, number>, patch: Partial<GameState["gangs"][string]> = {}) => {
    const s0 = started(seed);
    // the rivals are rich, so this gang is not the strongest and has no reason to strike
    const gangs = Object.fromEntries(
      Object.entries(s0.gangs).map(([id, g]) => [id, id === "g1" ? { ...g, aggression, free: 120, ...patch } : { ...g, credits: 1e7 }]),
    );
    return { ...s0, heat: { ...s0.heat, g1: rows }, gangs } as GameState;
  };
  const hqDistrict = (s: GameState) => Object.values(s.assets).find((a) => a.hq && a.holder === "g1")!.district;
  const tolerance = (aggression: number) => RULES.heat.aiTolerance + RULES.heat.aiToleranceAggression * aggression;
  const seeds = Array.from({ length: 16 }, (_, i) => `ai-${i}`);

  it("makes loud orders when it is cool, and none when it is over its tolerance", () => {
    let coolLoud = 0;
    for (const seed of seeds) {
      const cool = ai(seed, 0.6, {});
      coolLoud += loud(plan(cool)).length;
      const hot = ai(seed, 0.6, { [hqDistrict(cool)]: tolerance(0.6) + 5 });
      expect(loud(plan(hot))).toEqual([]);
    }
    expect(coolLoud).toBeGreaterThan(0); // the gate is what stops them, not a quiet gang
  });

  it("still does street work and hiring while lying low", () => {
    const cool = ai("ai-low", 0.6, {});
    const hot = ai("ai-low", 0.6, { [hqDistrict(cool)]: tolerance(0.6) + 5 });
    expect(plan(hot).some((x) => x.kind === "community" || x.kind === "hire")).toBe(true);
  });

  it("tolerates more the more aggressive it is", () => {
    expect(tolerance(0.9)).toBeGreaterThan(tolerance(0.1));
    // a heat that sends a cautious gang to ground does not stop a hothead
    let hotheadLoud = 0;
    for (const seed of seeds) {
      const base = ai(seed, 0.9, {});
      hotheadLoud += loud(plan(ai(seed, 0.9, { [hqDistrict(base)]: tolerance(0.1) + 5 }))).length;
    }
    expect(hotheadLoud).toBeGreaterThan(0);
  });

  it("pays the SHPD when well over its tolerance and able to spare the ¥$", () => {
    for (const seed of seeds.slice(0, 6)) {
      const base = ai(seed, 0.4, {}, { credits: 70_000 });
      const rows = { [hqDistrict(base)]: 50, [dist(base, 2)]: 30 };
      const s = { ...base, heat: { ...base.heat, g1: rows } };
      const out = plan(s);
      const pays = out.filter((x): x is Payoff => x.kind === "payoff");
      expect(pays.length).toBeGreaterThan(0);
      expect(pays.reduce((n, p) => n + p.heat, 0)).toBeLessThanOrEqual(RULES.heat.payoff.dailyCap);
      for (const p of pays) {
        expect(p.heat).toBeLessThanOrEqual(payoffMax(rows[p.district as keyof typeof rows]!));
        expect(p.credits).toBe(payoffPrice(rows[p.district as keyof typeof rows]!, p.heat));
      }
      expect(new Set(pays.map((p) => p.district)).size).toBe(pays.length);
      // the plan is legal for a player to queue, order by order
      let st: GameState = { ...s, player: "g1", status: { kind: "playing" }, queue: [] };
      for (const a of out) {
        expect(validate(st, { type: "queue", action: a })).toBeNull();
        st = step(st, { type: "queue", action: a });
      }
    }
  });

  it("never pays off a district whose warrant it is settling the same day", () => {
    const base = ai("ai-both", 0.4, {}, { credits: 300_000, free: 0 });
    const target = Object.values(base.assets).find((x) => x.holder === "g1" && x.kind === "building" && !x.hq)!;
    const s: GameState = {
      ...base,
      heat: { ...base.heat, g1: { [target.district]: 80 } },
      shpd: { ...base.shpd, warrants: [{ id: "w1", gang: "g1", asset: target.id, strength: 100, issuedDay: 0 }], nextWarrant: 2 },
    };
    const out = plan(s);
    expect(out.some((x) => x.kind === "settle")).toBe(true);
    expect(out.some((x) => x.kind === "payoff" && x.district === target.district)).toBe(false);
    let st: GameState = { ...s, player: "g1", status: { kind: "playing" }, queue: [] };
    for (const a of out) {
      expect(validate(st, { type: "queue", action: a })).toBeNull();
      st = step(st, { type: "queue", action: a });
    }
  });

  it("does not pay when it cannot spare the money, or is only a little over", () => {
    const base = ai("ai-poor", 0.4, {}, { credits: 0 });
    const hot = { ...base, heat: { ...base.heat, g1: { [hqDistrict(base)]: 70 } } };
    expect(plan(hot).some((x) => x.kind === "payoff")).toBe(false);
    const rich = ai("ai-slight", 0.4, {}, { credits: 70_000 });
    const slight = { ...rich, heat: { ...rich.heat, g1: { [hqDistrict(rich)]: tolerance(0.4) + 1 } } };
    expect(plan(slight).some((x) => x.kind === "payoff")).toBe(false);
  });
});

describe("heat in whole games with the AI's budget", () => {
  it("replays identically and never passes the cap", () => {
    const play = () => {
      let s = started("heat-budget");
      for (let i = 0; i < 50 && s.status.kind === "playing"; i++) {
        s = endDay(s);
        for (const g of Object.values(s.gangs)) if (g.alive) expect(heatTotal(s.heat[g.id])).toBeLessThanOrEqual(RULES.heat.max);
      }
      return s;
    };
    expect(play()).toEqual(play());
  });
});

// ---- phase 4: lockdown and the Watched recruit penalty

/** g0 at the top tier with one very hot district; returns the state and that district. */
function sealed(seed = "lock-1", enabled = true) {
  const { s, d } = hotState(seed, { 3: 130 });
  const hq = s.gangs.g0!.hq;
  return { s: { ...s, heat: { ...s.heat, g0: { [d(3)]: 130, [hq]: 0 } } }, d: d(3), hq, enabled };
}
const lockRow = (s: GameState, district: string, until = s.day + 2, gang = "g0"): GameState => ({
  ...s,
  shpd: { ...s.shpd, lockdowns: [{ district, gang, until }] },
});
const heldDistrict = (s: GameState, gang = "g0") => s.gangs[gang]!.hq;

describe("lockdown: sealing a district", () => {
  // shipped off (see RULES.heat.lockdown); the rules are still tested with it switched on
  beforeAll(() => {
    (RULES.heat.lockdown as { enabled: boolean }).enabled = true;
  });
  afterAll(() => {
    (RULES.heat.lockdown as { enabled: boolean }).enabled = DEFAULT_LOCKDOWN;
  });

  it("lockedFor holds through the last day and only for that gang and district", () => {
    const s = lockRow(started("lock-a"), "d1", 5);
    expect(lockdownOf(s, "g0", "d1")?.until).toBe(5);
    expect(lockedFor(s, "g1", "d1")).toBe(false);
    expect(lockedFor(s, "g0", "d2")).toBe(false);
    expect(lockedFor({ ...s, day: 5 }, "g0", "d1")).toBe(true);
    expect(lockedFor({ ...s, day: 6 }, "g0", "d1")).toBe(false);
  });

  it("zeroes income and recruits from the sealed district only", () => {
    const s0 = started("lock-b");
    const d = heldDistrict(s0);
    const s = lockRow(s0, d);
    expect(incomeFor(s, "g0")).toBeLessThan(incomeFor(s0, "g0"));
    expect(recruitsFor(s, "g0")).toBeLessThan(recruitsFor(s0, "g0"));
    expect(incomeFor(s, "g1")).toBe(incomeFor(s0, "g1"));
    expect(recruitsFor(s, "g1")).toBe(recruitsFor(s0, "g1"));
  });

  it("charges the harassment penalty from Watched upwards, not below", () => {
    const s0 = started("lock-c");
    const d = heldDistrict(s0);
    const at = (h: number): GameState => ({ ...s0, heat: { ...s0.heat, g0: { [d]: h } } });
    const base = recruitsFor(at(0), "g0");
    expect(recruitsFor(at(RULES.heat.tiers.watched - 1), "g0")).toBe(base);
    expect(recruitsFor(at(RULES.heat.tiers.watched), "g0")).toBeLessThan(base);
    expect(recruitsFor(at(RULES.heat.tiers.watched), "g0")).toBeGreaterThan(base * (1 - RULES.heat.harassment) - 1e-9);
  });

  it("starts at the top tier on the hottest district, from tomorrow, for the set days", () => {
    const { s, d } = sealed();
    const n = endDay(s, idle);
    expect(n.shpd.lockdowns).toEqual([{ district: d, gang: "g0", until: s.day + RULES.heat.lockdown.days }]);
    expect(n.log.some((e) => e.gang === "g0" && /locked down/.test(e.text))).toBe(true);
    expect(lockedFor(n, "g0", d)).toBe(true);
  });

  it("is not duplicated while it lasts, and lifts with the heat reset", () => {
    const { s, d } = sealed();
    let n = endDay(s, idle);
    const days = RULES.heat.lockdown.days;
    for (let i = 0; i < days; i++) {
      expect(n.shpd.lockdowns.filter((l) => l.gang === "g0")).toHaveLength(1);
      n = { ...n, heat: { ...n.heat, g0: { ...n.heat.g0, [d]: Math.max(n.heat.g0?.[d] ?? 0, 130) } } };
      n = endDay(n, idle);
    }
    // the heat was topped up each day, so a fresh lockdown may follow; either way the old one ended with the reset
    const lifted = n.log.filter((e) => /lifted the lockdown/.test(e.text));
    expect(lifted.length).toBeGreaterThan(0);
  });

  it("resets the district's heat to the cap when it lifts", () => {
    const s0 = started("lock-d");
    const d = heldDistrict(s0);
    const s = { ...lockRow(s0, d, s0.day), heat: { ...s0.heat, g0: { [d]: 95 } } };
    const n = endDay(s, idle);
    expect(n.shpd.lockdowns).toHaveLength(0);
    expect(n.heat.g0?.[d] ?? 0).toBeLessThanOrEqual(RULES.heat.lockdown.resetHeat);
  });

  it("does nothing when lockdowns are switched off", () => {
    const rules = RULES.heat.lockdown as { enabled: boolean };
    rules.enabled = false;
    try {
      const { s } = sealed();
      expect(endDay(s, idle).shpd.lockdowns).toHaveLength(0);
    } finally {
      rules.enabled = true;
    }
  });

  it("refuses orders into a sealed district, merc jobs too, but allows reinforcing and withdrawing", () => {
    const s0 = started("lock-e");
    const rival = rivalBuilding(s0);
    const s = lockRow(s0, rival.district, s0.day + 2);
    const why = bad(s, { kind: "attack", asset: rival.id, members: 5 });
    expect(why).toMatch(/locked down/);
    expect(bad(s, { kind: "threaten", asset: rival.id, members: 1 })).toMatch(/locked down/);
    expect(bad(s0, { kind: "attack", asset: rival.id, members: 5 })).toBeNull();
    const own = mine(s0);
    const sOwn = lockRow(s0, own.district, s0.day + 2);
    expect(bad(sOwn, { kind: "reinforce", asset: own.id, members: 1 })).toBeNull();
    expect(bad(sOwn, { kind: "withdraw", asset: own.id })).toBeNull();
    // other gangs are free to act there
    expect(lockedFor({ ...sOwn }, "g1", own.district)).toBe(false);
  });

  it("keeps a sealed district out of the distance sources", () => {
    const s0 = started("lock-f");
    const d = heldDistrict(s0);
    const before = makeContext(s0);
    const after = makeContext(lockRow(s0, d));
    expect(JSON.stringify(after)).not.toBe(JSON.stringify(before));
  });

  it("gives the AI no orders into a district sealed against it", () => {
    const s0 = started("lock-g");
    const g = "g1";
    const owned = new Set(Object.values(s0.assets).filter((a) => a.holder !== g).map((a) => a.district));
    const lockdowns = [...owned].map((district) => ({ district, gang: g, until: s0.day + 2 }));
    const s: GameState = { ...s0, shpd: { ...s0.shpd, lockdowns } };
    const aimedAt = (st: GameState) =>
      planGang(st, st.gangs[g]!, makeContext(st), Rng.fromSeed("ai-lock")).filter(
        (a) => "asset" in a && ["attack", "coup", "threaten", "community", "bribe"].includes(a.kind),
      );
    expect(aimedAt(s0).length).toBeGreaterThan(0); // the control: unsealed, it does aim orders
    const plan = aimedAt(s);
    for (const a of plan)
      if ("asset" in a && ["attack", "coup", "threaten", "community", "bribe"].includes(a.kind))
        expect(lockedFor(s, g, s.assets[a.asset]!.district)).toBe(false);
  });

  it("clears a gang's lockdowns when it is eliminated", () => {
    const s0 = started("lock-h");
    const s = lockRow(s0, heldDistrict(s0, "g1"), s0.day + 3, "g1");
    const dead: GameState = { ...s, gangs: { ...s.gangs, g1: { ...s.gangs.g1!, alive: false, eliminatedOnDay: 1 } } };
    expect(endDay(dead, idle).shpd.lockdowns.filter((l) => l.gang === "g1")).toHaveLength(0);
  });
});

describe("the SHPD starts late", () => {
  const attackDay = (startDay: number) => {
    const rules = RULES.heat as { startDay: number };
    const old = rules.startDay;
    rules.startDay = startDay;
    try {
      const s0 = started("late-1");
      const a = rivalBuilding(s0);
      const s = queue(
        { ...s0, gangs: { ...s0.gangs, g0: { ...s0.gangs.g0!, free: 200, credits: 1e6 } } },
        { kind: "attack", asset: a.id, members: 50 },
      );
      return heatTotal(endDay(s, idle).heat.g0);
    } finally {
      rules.startDay = old;
    }
  };
  it("gains no heat before the start day, and does from it", () => {
    expect(attackDay(5)).toBe(0);
    expect(attackDay(1)).toBeGreaterThan(0);
  });
  it("defaults to a day after the opening", () => {
    expect(DEFAULT_START).toBeGreaterThan(1);
  });
});

describe("shipped heat settings", () => {
  it("ships with lockdown off, to be rethought (balance runs showed it broke the aggressive-early curve)", () => {
    expect(DEFAULT_LOCKDOWN).toBe(false);
  });
});
