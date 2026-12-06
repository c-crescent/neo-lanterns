/** `npm run aggregate -- file.json...`: prints win rates by aggression and timing, and whether each system pays. */
import { readFileSync } from "node:fs";

declare const process: { argv: string[] };

interface Row {
  seed: string;
  days: number;
  winner: string | null;
  path: string;
  gangs: { id: string; aggression: number; wealth: number; alive: boolean; died: number | null; licences: number; orders: Record<string, number>; snaps: Record<string, number[]>; last: number[] }[];
}
const rows: Row[] = process.argv.slice(2).flatMap((f) => JSON.parse(readFileSync(f, "utf8")) as Row[]);
const LATE = 80;
const tier = (a: number) => (a < 0.37 ? "cautious" : a < 0.63 ? "balanced" : "aggressive");
const T = ["cautious", "balanced", "aggressive"] as const;
const pct = (x: number, n: number) => (n ? `${((100 * x) / n).toFixed(1)}%` : "-");

const seats = { cautious: 0, balanced: 0, aggressive: 0 };
const early = { cautious: 0, balanced: 0, aggressive: 0 };
const late = { cautious: 0, balanced: 0, aggressive: 0 };
let earlyGames = 0;
let lateGames = 0;
const days: Record<string, number[]> = { cautious: [], balanced: [], aggressive: [] };
for (const r of rows) {
  for (const g of r.gangs) seats[tier(g.aggression)]++;
  const w = r.gangs.find((g) => g.id === r.winner);
  if (!w) continue;
  const t = tier(w.aggression);
  days[t]!.push(r.days);
  if (r.days < LATE) {
    early[t]++;
    earlyGames++;
  } else {
    late[t]++;
    lateGames++;
  }
}
console.log(`${rows.length} games; early(<${LATE}) ${earlyGames}, late ${lateGames}; mean day ${(rows.reduce((n, r) => n + r.days, 0) / rows.length).toFixed(1)}`);
console.log("per-seat win rate, by tier:        overall   early     late      mean win day");
for (const t of T) {
  const m = days[t]!.length ? (days[t]!.reduce((a, b) => a + b, 0) / days[t]!.length).toFixed(0) : "-";
  console.log(`  ${t.padEnd(11)} seats ${String(seats[t]).padEnd(5)}`, pct(early[t] + late[t], seats[t]).padEnd(9), pct(early[t], seats[t]).padEnd(9), pct(late[t], seats[t]).padEnd(9), m);
}
const byWealth: Record<string, { w: number; s: number }> = { poor: { w: 0, s: 0 }, middling: { w: 0, s: 0 }, rich: { w: 0, s: 0 } };
for (const r of rows)
  for (const g of r.gangs) {
    const k = g.wealth < 0.83 ? "poor" : g.wealth < 1.17 ? "middling" : "rich";
    byWealth[k]!.s++;
    if (g.id === r.winner) byWealth[k]!.w++;
  }
console.log("win rate by wealth:", Object.entries(byWealth).map(([k, v]) => `${k} ${pct(v.w, v.s)}`).join("  "));
console.log("endings:", rows.reduce<Record<string, number>>((m, r) => ((m[r.path] = (m[r.path] ?? 0) + 1), m), {}));

// Does using a system pay? Win rate of gangs that used it (any order of the kind) against those that never did, per tier.
const systems: [string, (g: Row["gangs"][number]) => boolean][] = [
  ["licence", (g) => (g.orders.license ?? 0) > 0],
  ["war bots", (g) => (g.orders["build-bot"] ?? 0) > 0],
  ["mercs", (g) => (g.orders.bid ?? 0) > 0],
  ["truces", (g) => (g.orders.truce ?? 0) > 0],
  ["ceo loans", (g) => (g.orders["ceo-loan"] ?? 0) > 0],
  ["bribes", (g) => (g.orders.bribe ?? 0) > 20],
  ["threats", (g) => (g.orders.threaten ?? 0) > 5],
  ["attacks", (g) => (g.orders.attack ?? 0) > 10],
];
console.log("system use, win rate of seats that used it vs those that did not (per tier; ~20% is even)");
for (const [name, used] of systems) {
  const cells = T.map((t) => {
    let a = 0, aw = 0, b = 0, bw = 0;
    for (const r of rows)
      for (const g of r.gangs) {
        if (tier(g.aggression) !== t) continue;
        const won = g.id === r.winner ? 1 : 0;
        if (used(g)) {
          a++;
          aw += won;
        } else {
          b++;
          bw += won;
        }
      }
    return `${a < 15 || b < 15 ? "n/a" : `${pct(aw, a)} v ${pct(bw, b)}`} (${a})`.padEnd(26);
  });
  console.log(`  ${name.padEnd(10)} ${cells.join("")}`);
}

// Who is ahead when, and who gets knocked out: mean districts, credits and members at each checkpoint, and elimination.
console.log("by tier: districts / credits(k) / members / bots at day 20 40 60 80 (gangs still alive then)");
for (const t of T) {
  const line: string[] = [];
  for (const d of [20, 40, 60, 80]) {
    const xs = rows.flatMap((r) => r.gangs.filter((g) => tier(g.aggression) === t && g.snaps[d]).map((g) => g.snaps[d]!));
    const m = (i: number) => (xs.length ? xs.reduce((a, x) => a + x[i]!, 0) / xs.length : 0);
    line.push(`${m(0).toFixed(1)}/${(m(1) / 1000).toFixed(0)}/${m(2).toFixed(0)}/${m(3).toFixed(1)}`);
  }
  const mine = rows.flatMap((r) => r.gangs.filter((g) => tier(g.aggression) === t));
  const dead = mine.filter((g) => g.died !== null);
  const meanDeath = dead.length ? dead.reduce((a, g) => a + g.died!, 0) / dead.length : 0;
  console.log(`  ${t.padEnd(11)} ${line.join("   ")}   eliminated ${pct(dead.length, mine.length)} (mean day ${meanDeath.toFixed(0)})`);
}

// How much each tier engages with each system: share of seats that used it, and mean orders per seat.
console.log("engagement by tier: share of seats using / mean orders per seat");
for (const k of ["license", "build-bot", "refit-bot", "bid", "hire", "attack", "bribe", "threaten", "truce", "ceo-loan", "community"]) {
  const cells = T.map((t) => {
    const mine = rows.flatMap((r) => r.gangs.filter((g) => tier(g.aggression) === t));
    const used = mine.filter((g) => (g.orders[k] ?? 0) > 0).length;
    const total = mine.reduce((n, g) => n + (g.orders[k] ?? 0), 0);
    return `${pct(used, mine.length)}/${(total / Math.max(1, mine.length)).toFixed(1)}`.padEnd(14);
  });
  console.log(`  ${k.padEnd(10)} ${cells.join("")}`);
}

// How gangs die: on their last day, a conquered gang still has money; a collapsed one is broke with pay above income.
console.log("eliminated gangs, last day alive: mean districts / credits(k) / members / income / payroll, share broke (credits < 2 days' pay)");
for (const t of T) {
  const dead = rows.flatMap((r) => r.gangs.filter((g) => tier(g.aggression) === t && g.died !== null && g.last.length));
  const m = (i: number) => (dead.length ? dead.reduce((a, g) => a + g.last[i]!, 0) / dead.length : 0);
  const broke = dead.filter((g) => g.last[2]! < 2 * g.last[5]!).length;
  console.log(`  ${t.padEnd(11)} n=${String(dead.length).padEnd(4)} ${m(1).toFixed(1)} / ${(m(2) / 1000).toFixed(0)} / ${m(3).toFixed(0)} / ${m(4).toFixed(0)} / ${m(5).toFixed(0)}   broke ${pct(broke, dead.length)}`);
}
