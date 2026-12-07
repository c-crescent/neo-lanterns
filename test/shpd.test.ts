import { describe, expect, it } from "vitest";
import {
  RULES,
  SHPD_NAME,
  SHPD_SHORT,
  TRAIT_INCOME,
  TRAIT_POLICING,
  endDay,
  generateGame,
  step,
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
      expect(s.shpd).toEqual({ warrants: [], escalation: {}, lockdowns: [], nextWarrant: 1 });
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

  it("leaves heat and the SHPD alone for now when a day passes", () => {
    const s = endDay(started(), idle);
    expect(s.heat).toEqual(generateGame("heat-1").heat);
    expect(s.shpd).toEqual({ warrants: [], escalation: {}, lockdowns: [], nextWarrant: 1 });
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
