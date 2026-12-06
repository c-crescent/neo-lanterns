import {
  endDay,
  generateGame,
  planGang,
  type GameState,
  type Planner,
  type QueuedAction,
  type WinPath,
} from "../../src/core";

/** Every order kind a bot can issue: a run that never uses one has a system the bots ignore. */
export const ORDER_KINDS: QueuedAction["kind"][] = [
  "community",
  "attack",
  "coup",
  "threaten",
  "reinforce",
  "reduce",
  "withdraw",
  "bribe",
  "hire",
  "bid",
  "deploy",
  "truce",
  "borrow",
  "return",
  "forfeit",
  "ceo-loan",
  "ceo-repay",
  "license",
  "build-bot",
  "refit-bot",
  "move-bot",
];

export interface BotGame {
  seed: string;
  days: number;
  winner: string | null;
  path: WinPath | "player-eliminated" | "unfinished";
  /** Aggression and wealth of the winner. */
  winnerAggression: number | null;
  winnerWealth: number | null;
  /** Orders planned, by kind, over the whole game. */
  orders: Record<string, number>;
  /** Log lines that show a system actually paid off (see `OUTCOMES`). */
  outcomes: Record<string, number>;
  final: GameState;
}

/** Log patterns that prove an order resolved, not just that it was planned. */
export const OUTCOMES: Record<string, RegExp> = {
  "truce agreed": /agreed to a truce/,
  "truce refused": /turned down a truce/,
  "truce broken": /broke its truce/,
  "truce ran out": /ran its course/,
  "member loan": / lent .* members/,
  "loan returned": /returned \d+ members/,
  "loan forfeited": /kept \d+ of .* members and lost the deposit/,
  "ceo loan": / lent .* ¥\$/,
  "ceo repaid": /paid back/,
  "ceo interest": /interest to/,
  desertion: /could not pay its crew/,
  withdrawal: /pulled out of/,
  "licence bought": / licensed .* from /,
  "licence lapsed": /licence lapsed/,
  "bot fielded": /fielded a /,
  "bots lost with asset": /war bot\(s\) were lost with/,
  "bots scrapped": /war bots: \d+ were scrapped|nowhere to go home/,
};

/** Play one game with every gang driven by the AI. `planner` can be swapped to test another bot. */
export function playBotGame(
  seed: string,
  planner: Planner = planGang,
  options?: Parameters<typeof generateGame>[1],
): BotGame {
  const orders: Record<string, number> = {};
  const counting: Planner = (s, g, ctx, rng) => {
    const plan = planner(s, g, ctx, rng);
    for (const a of plan) orders[a.kind] = (orders[a.kind] ?? 0) + 1;
    return plan;
  };
  let s: GameState = { ...generateGame(seed, options), status: { kind: "playing" } }; // player stays null: all bots
  const outcomes: Record<string, number> = {};
  while (s.status.kind === "playing") {
    const day = s.day;
    s = endDay(s, counting);
    // the core keeps only the latest log lines, so count each day's before they scroll away
    for (const e of s.log)
      if (e.day === day)
        for (const [k, re] of Object.entries(OUTCOMES)) if (re.test(e.text)) outcomes[k] = (outcomes[k] ?? 0) + 1;
  }
  const win = s.status.kind === "over" ? s.status : null;
  const w = win?.winner ? s.gangs[win.winner]! : null;
  return {
    seed,
    days: s.day,
    winner: win?.winner ?? null,
    path: win?.path ?? "unfinished",
    winnerAggression: w?.aggression ?? null,
    winnerWealth: w?.wealth ?? null,
    orders,
    outcomes,
    final: s,
  };
}

const sum = (rows: Record<string, number>[]) => {
  const t: Record<string, number> = {};
  for (const r of rows) for (const [k, v] of Object.entries(r)) t[k] = (t[k] ?? 0) + v;
  return t;
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** From this day a game counts as late. */
export const LATE_DAY = 80;

export interface BalanceReport {
  games: number;
  paths: Record<string, number>;
  meanDays: number;
  /** Win rate of gangs in each aggression third, per gang that played (so 1/gangs is even). */
  winByAggression: Record<"cautious" | "balanced" | "aggressive", { wins: number; seats: number }>;
  winByWealth: Record<"poor" | "middling" | "rich", { wins: number; seats: number }>;
  /** Games won by each aggression third before day `LATE_DAY` and from it on, and their mean ending day. */
  winTiming: Record<"cautious" | "balanced" | "aggressive", { early: number; late: number; meanDay: number }>;
  orders: Record<string, number>;
  unusedOrders: string[];
  outcomes: Record<string, number>;
}

export function runBalance(seeds: string[], planner: Planner = planGang): BalanceReport {
  const games = seeds.map((seed) => playBotGame(seed, planner));
  const bucket = <T extends string>(v: number, lo: number, hi: number, names: [T, T, T]) =>
    v < lo ? names[0] : v < hi ? names[1] : names[2];
  const winByAggression = {
    cautious: { wins: 0, seats: 0 },
    balanced: { wins: 0, seats: 0 },
    aggressive: { wins: 0, seats: 0 },
  };
  const winByWealth = { poor: { wins: 0, seats: 0 }, middling: { wins: 0, seats: 0 }, rich: { wins: 0, seats: 0 } };
  for (const g of games) {
    for (const gang of Object.values(g.final.gangs)) {
      const a = bucket(gang.aggression, 0.37, 0.63, ["cautious", "balanced", "aggressive"]);
      const w = bucket(gang.wealth, 0.83, 1.17, ["poor", "middling", "rich"]);
      winByAggression[a].seats++;
      winByWealth[w].seats++;
      if (gang.id === g.winner) {
        winByAggression[a].wins++;
        winByWealth[w].wins++;
      }
    }
  }
  const winTiming = {
    cautious: { early: 0, late: 0, meanDay: 0 },
    balanced: { early: 0, late: 0, meanDay: 0 },
    aggressive: { early: 0, late: 0, meanDay: 0 },
  };
  for (const g of games) {
    if (!g.winner) continue;
    const t = winTiming[bucket(g.winnerAggression!, 0.37, 0.63, ["cautious", "balanced", "aggressive"])];
    t[g.days < LATE_DAY ? "early" : "late"]++;
    t.meanDay += g.days;
  }
  for (const t of Object.values(winTiming)) t.meanDay = t.early + t.late ? t.meanDay / (t.early + t.late) : 0;
  const paths: Record<string, number> = {};
  for (const g of games) paths[g.path] = (paths[g.path] ?? 0) + 1;
  const orders = sum(games.map((g) => g.orders));
  return {
    games: games.length,
    paths,
    meanDays: mean(games.map((g) => g.days)),
    winByAggression,
    winByWealth,
    winTiming,
    orders,
    unusedOrders: ORDER_KINDS.filter((k) => !orders[k]),
    outcomes: sum(games.map((g) => g.outcomes)),
  };
}
