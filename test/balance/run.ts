/** Balance run: `npm run balance -- [games] [seed-prefix]`. Prints how the AI-only games play out. */
import { runBalance } from "./harness";

declare const process: { argv: string[] };

const n = Number(process.argv[2] ?? 40);
const prefix = process.argv[3] ?? "bal";
const r = runBalance(Array.from({ length: n }, (_, i) => `${prefix}-${i}`));
const pct = (x: { wins: number; seats: number }) =>
  `${x.wins}/${x.seats} (${((100 * x.wins) / Math.max(1, x.seats)).toFixed(0)}%)`;
console.log(`${r.games} games, mean ${r.meanDays.toFixed(1)} days`);
console.log("endings:", r.paths);
console.log(
  "win rate by aggression:",
  Object.fromEntries(Object.entries(r.winByAggression).map(([k, v]) => [k, pct(v)])),
);
console.log("win timing (early < day 80 / late):", r.winTiming);
console.log("win rate by wealth:", Object.fromEntries(Object.entries(r.winByWealth).map(([k, v]) => [k, pct(v)])));
console.log("orders planned:", r.orders);
console.log("resolved:", r.outcomes);
if (r.unusedOrders.length) console.log("NEVER USED:", r.unusedOrders.join(", "));
