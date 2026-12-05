import { describe, expect, it } from "vitest";
import {
  InvalidActionError,
  Rng,
  SaveError,
  createSave,
  generateWorld,
  migrateSave,
  playerFactionId,
  replay,
  step,
  tick,
  type Action,
  type GameState,
} from "../src/core";

const run = (seed: string, turns: number) => {
  let s = generateWorld(seed);
  for (let i = 0; i < turns; i++) s = tick(s);
  return s;
};

/** Stable FNV-1a hash of a state, for golden snapshots. */
const fingerprint = (s: GameState) => {
  const str = JSON.stringify(s);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16);
};

describe("rng", () => {
  it("same seed, same sequence", () => {
    const a = Rng.fromSeed("x"),
      b = Rng.fromSeed("x");
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next());
  });

  it("forks are independent of later parent usage", () => {
    const a = Rng.fromSeed("x").fork("mercs").next();
    const p = Rng.fromSeed("x");
    const b = p.fork("mercs").next();
    p.next();
    expect(a).toBe(b);
  });

  it("resumes from saved state", () => {
    const a = Rng.fromSeed("y");
    a.next();
    a.next();
    const b = new Rng(a.state());
    expect(b.next()).toBe(a.next());
  });
});

describe("simulation", () => {
  it("same seed produces identical worlds and histories", () => {
    expect(run("night-city-42", 50)).toEqual(run("night-city-42", 50));
  });

  it("different seeds diverge", () => {
    expect(generateWorld("a")).not.toEqual(generateWorld("b"));
  });

  it("tick does not mutate its input", () => {
    const s = generateWorld("pure");
    const snapshot = structuredClone(s);
    tick(s);
    expect(s).toEqual(snapshot);
  });

  // Golden snapshot: fails if worldgen or rules change output for a known seed.
  // That is expected when rules change on purpose: update the snapshot and bump RULES_VERSION.
  it("matches golden fingerprint", () => {
    expect(fingerprint(run("golden", 30))).toMatchInlineSnapshot(`"bdf96f68"`);
  });
});

describe("actions and saves", () => {
  const seed = "action-test";
  const homeOf = (s: GameState) => Object.values(s.districts).find((d) => d.owner === playerFactionId(s))!;

  it("replaying the action log reproduces the game", () => {
    const s0 = generateWorld(seed);
    const actions: Action[] = [
      { type: "push-influence", district: homeOf(s0).neighbors[0]! },
      { type: "end-turn" },
      { type: "end-turn" },
    ];
    const live = actions.reduce(step, s0);
    expect(replay(seed, actions)).toEqual(live);
  });

  it("rejects illegal actions", () => {
    const s0 = generateWorld(seed);
    const far = Object.values(s0.districts).find(
      (d) =>
        d.owner !== playerFactionId(s0) && !d.neighbors.some((n) => s0.districts[n]!.owner === playerFactionId(s0)),
    )!;
    expect(() => step(s0, { type: "push-influence", district: far.id })).toThrow(InvalidActionError);
  });

  it("save round-trips through JSON and migration", () => {
    const actions: Action[] = [{ type: "end-turn" }, { type: "end-turn" }];
    const loaded = migrateSave(JSON.parse(JSON.stringify(createSave(seed, {}, actions))));
    expect(replay(loaded.seed, loaded.actions, loaded.options)).toEqual(replay(seed, actions));
  });

  it("rejects unknown save versions", () => {
    expect(() => migrateSave({ version: 99 })).toThrow(SaveError);
    expect(() => migrateSave("junk")).toThrow(SaveError);
  });
});

describe("map geometry", () => {
  const seeds = ["night-city-42", "golden", "a", "b", "geo-1", "geo-2", "geo-3"];

  it.each(seeds)("neighbours are symmetric and connected (%s)", (seed) => {
    const s = generateWorld(seed);
    const ids = Object.keys(s.districts);
    for (const id of ids) for (const n of s.districts[id]!.neighbors) expect(s.districts[n]!.neighbors).toContain(id);
    const seen = new Set([ids[0]!]);
    const queue = [ids[0]!];
    while (queue.length) {
      for (const n of s.districts[queue.shift()!]!.neighbors) {
        if (!seen.has(n)) {
          seen.add(n);
          queue.push(n);
        }
      }
    }
    expect(seen.size).toBe(ids.length);
  });

  it.each(seeds)("every neighbour pair shares a drawn border (%s)", (seed) => {
    const s = generateWorld(seed);
    for (const d of Object.values(s.districts)) {
      expect(d.cell.length).toBeGreaterThanOrEqual(3);
      for (const n of d.neighbors) {
        const shared = s.districts[n]!.cell.filter((p) =>
          d.cell.some((q) => Math.abs(p[0] - q[0]) < 1e-9 && Math.abs(p[1] - q[1]) < 1e-9),
        );
        expect(shared.length, `${d.id}-${n}`).toBeGreaterThanOrEqual(2);
      }
    }
  });
});
