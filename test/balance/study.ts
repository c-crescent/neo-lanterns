/**
 * `npm run study -- <seed-prefix> <games> <out.json>`: plays bot-only games and writes one row
 * per game with each gang's aggression, wealth, orders by kind and result. `aggregate.ts` reads the files.
 */
import { writeFileSync } from "node:fs";
import { RULES, UPGRADES, controlledBy, incomeFor, planGang, salaryFor, totalMembers, type Planner } from "../../src/core";
import { playBotGame } from "./harness";

declare const process: { argv: string[]; env: Record<string, string | undefined> };

// NL_RULES='{"aiUpgradeFrom":9999}' patches RULES for a sweep (the game reads them live).
if (process.env.NL_RULES) Object.assign(RULES, JSON.parse(process.env.NL_RULES));
// NL_HEAT='{"gain":{"attack":3},"lockdown":{"enabled":false}}' merges into RULES.heat, one nested level at a time (the sweep never touches src/core).
if (process.env.NL_HEAT) {
  const merge = (to: Record<string, unknown>, from: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(from))
      if (v && typeof v === "object" && !Array.isArray(v) && to[k] && typeof to[k] === "object") merge(to[k] as Record<string, unknown>, v as Record<string, unknown>);
      else to[k] = v;
  };
  merge(RULES.heat as unknown as Record<string, unknown>, JSON.parse(process.env.NL_HEAT));
}
// NL_UPG='{"price":0.5,"fee":0.5,"bot":1,"mod":1}' scales the catalog's licence prices, fees, bot build costs and module costs.
if (process.env.NL_UPG) {
  const k = { price: 1, fee: 1, bot: 1, mod: 1, ...JSON.parse(process.env.NL_UPG) } as Record<string, number>;
  for (const u of UPGRADES as unknown as { price: number; fee: number; model?: { cost: number }; module?: { cost: number } }[]) {
    u.price = Math.round(u.price * k.price!);
    u.fee = Math.round(u.fee * k.fee!);
    if (u.model) u.model.cost = Math.round(u.model.cost * k.bot!);
    if (u.module) u.module.cost = Math.round(u.module.cost * k.mod!);
  }
}

const [prefix = "st", count = "20", out = "study.json"] = process.argv.slice(2);
const rows = [];
for (let i = 0; i < Number(count); i++) {
  const seed = `${prefix}-${i}`;
  const perGang: Record<string, Record<string, number>> = {};
  /** gang -> day -> [districts held, credits, members, bots], taken as the day begins. */
  const snaps: Record<string, Record<number, number[]>> = {};
  /** gang -> [day, districts, credits, members, income, payroll] on the last day it planned. */
  const last: Record<string, number[]> = {};
  const counting: Planner = (s, g, ctx, rng) => {
    if (s.day % 20 === 0)
      ((snaps[g.id] ??= {})[s.day] = [
        controlledBy(s.control, g.id).length,
        Math.round(g.credits),
        totalMembers(s.assets, g),
        Object.values(s.warbots).filter((b) => b.owner === g.id).length,
      ]);
    const plan = planGang(s, g, ctx, rng);
    const m = totalMembers(s.assets, g);
    last[g.id] = [s.day, controlledBy(s.control, g.id).length, Math.round(g.credits), m, Math.round(incomeFor(s, g.id)), salaryFor(m)];
    const c = (perGang[g.id] ??= {});
    for (const a of plan) c[a.kind] = (c[a.kind] ?? 0) + 1;
    return plan;
  };
  const r = playBotGame(seed, counting);
  rows.push({
    seed,
    days: r.days,
    winner: r.winner,
    path: r.path,
    gangs: Object.values(r.final.gangs).map((g) => ({
      id: g.id,
      aggression: g.aggression,
      wealth: g.wealth,
      alive: g.alive,
      died: g.eliminatedOnDay,
      licences: Object.keys(g.licenses).length,
      orders: perGang[g.id] ?? {},
      snaps: snaps[g.id] ?? {},
      last: last[g.id] ?? [],
    })),
  });
}
writeFileSync(out, JSON.stringify(rows));
