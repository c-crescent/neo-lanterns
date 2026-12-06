import { describe, expect, it } from "vitest";
import { playBotGame, runBalance } from "./harness";

describe("bot harness", () => {
  it("replays a bot-only game identically and finishes it", () => {
    const a = playBotGame("bots-1");
    expect(playBotGame("bots-1").final).toEqual(a.final);
    expect(a.path).not.toBe("unfinished");
  });

  it("makes the bots use the main systems (rare orders are checked by `npm run balance`)", () => {
    const r = runBalance(Array.from({ length: 6 }, (_, i) => `use-${i}`));
    const rare = ["withdraw", "reduce", "forfeit", "borrow", "return", "move-bot", "refit-bot"];
    expect(r.unusedOrders.filter((k) => !rare.includes(k))).toEqual([]);
    expect(r.outcomes["truce agreed"]).toBeGreaterThan(0);
  });
});
