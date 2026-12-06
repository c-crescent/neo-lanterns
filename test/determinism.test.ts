import { describe, expect, it } from "vitest";
import { Rng, generateWorld, type World } from "../src/core";

/** Stable FNV-1a hash of a world, for golden snapshots. */
const fingerprint = (w: World) => {
  const str = JSON.stringify(w);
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
    const a = Rng.fromSeed("x").fork("districts").next();
    const p = Rng.fromSeed("x");
    const b = p.fork("districts").next();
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

describe("world generation", () => {
  it("same seed produces identical worlds", () => {
    expect(generateWorld("night-city-42")).toEqual(generateWorld("night-city-42"));
  });

  it("different seeds diverge", () => {
    expect(generateWorld("a")).not.toEqual(generateWorld("b"));
  });

  it("a world is plain JSON", () => {
    const w = generateWorld("json");
    expect(JSON.parse(JSON.stringify(w))).toEqual(w);
  });

  // Golden snapshot: fails if worldgen changes output for a known seed.
  // That is expected when generation changes on purpose: update the snapshot.
  it("matches golden fingerprint", () => {
    expect(fingerprint(generateWorld("golden"))).toMatchInlineSnapshot(`"3c90336a"`);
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

describe("city centre", () => {
  const area = (poly: [number, number][]) =>
    Math.abs(
      poly.reduce((a, p, i) => a + p[0] * poly[(i + 1) % poly.length]![1] - poly[(i + 1) % poly.length]![0] * p[1], 0),
    ) / 2;
  const seeds = ["night-city-42", "golden", "a", "b", "geo-1", "geo-2", "geo-3"];

  it("has 20 districts by default, the first being a circle in the middle", () => {
    const s = generateWorld("x");
    expect(Object.keys(s.districts)).toHaveLength(20);
    const c = s.districts["d0"]!;
    expect(c.circle).toBeGreaterThan(0.05);
    expect([c.x, c.y]).toEqual([0.5, 0.5]);
    expect(Object.values(s.districts).filter((d) => d.circle !== undefined)).toHaveLength(1);
  });

  it.each(seeds)("districts tile the map exactly, with no gaps or overlaps (%s)", (seed) => {
    const s = generateWorld(seed);
    const total = Object.values(s.districts).reduce((a, d) => a + area(d.cell), 0);
    expect(total).toBeCloseTo(1, 9);
    const c = s.districts["d0"]!;
    expect(area(c.cell)).toBeGreaterThan(Math.PI * c.circle! ** 2 * 0.97); // 32-gon is close to the true circle
    expect(c.neighbors.length).toBeGreaterThanOrEqual(3);
  });

  it("every cell is cut by the circle at most once, for 60 seeds", () => {
    // carveHole assumes a single crossing per cell; this proves worldgen never breaks that.
    for (let i = 0; i < 60; i++) {
      const s = generateWorld(`carve-${i}`);
      const c = s.districts["d0"]!;
      for (const d of Object.values(s.districts)) {
        if (d === c) continue;
        const poly = d.cell;
        // a cell that was cut has several vertices on the circle; they must be one contiguous run
        const onCircle = poly.map((p) => {
          const dx = p[0] - 0.5;
          const dy = p[1] - 0.5;
          return dx * dx + dy * dy < c.circle! ** 2 * 1.0001;
        });
        let runs = 0;
        for (let k = 0; k < poly.length; k++) if (onCircle[k] && !onCircle[(k + poly.length - 1) % poly.length]) runs++;
        expect(runs, `${s.seed} ${d.id}`).toBeLessThanOrEqual(1);
        expect(area(d.cell), `${s.seed} ${d.id}`).toBeGreaterThan(0.001);
      }
    }
  });

  it.each([9, 12, 25, 30, 40])("works for other district counts (%i)", (n) => {
    const s = generateWorld("count", { districtCount: n });
    expect(Object.keys(s.districts)).toHaveLength(Math.max(9, n));
    expect(Object.values(s.districts).reduce((a, d) => a + area(d.cell), 0)).toBeCloseTo(1, 9);
    expect(s.districts["d0"]!.neighbors.length).toBeGreaterThanOrEqual(3);
  });
});

describe("district traits", () => {
  const seeds = ["night-city-42", "golden", "a", "b", "geo-1", "geo-2", "geo-3"];

  it.each(seeds)("every district has 1 to 3 distinct traits adding up to 100 (%s)", (seed) => {
    for (const d of Object.values(generateWorld(seed).districts)) {
      const names = d.traits.map((t) => t.trait);
      expect(names.length).toBeGreaterThanOrEqual(1);
      expect(names.length).toBeLessThanOrEqual(3);
      expect(new Set(names).size).toBe(names.length);
      expect(d.traits.reduce((s, t) => s + t.weight, 0)).toBe(100);
      const w = d.traits.map((t) => t.weight);
      expect(w).toEqual([...w].sort((a, b) => b - a));
    }
  });

  it.each(seeds)("only the core has the core trait, and it has only that (%s)", (seed) => {
    for (const d of Object.values(generateWorld(seed).districts)) {
      const isCore = d.circle !== undefined;
      expect(d.traits.some((t) => t.trait === "core")).toBe(isCore);
      if (isCore) expect(d.traits).toEqual([{ trait: "core", weight: 100 }]);
    }
  });

  it.each([...seeds, ...Array.from({ length: 40 }, (_, i) => `traits-${i}`)])(
    "every spawnable trait appears in at least one district (%s)",
    (seed) => {
      for (const districtCount of [20, 30]) {
        const seen = new Set<string>();
        for (const d of Object.values(generateWorld(seed, { districtCount }).districts))
          for (const t of d.traits) seen.add(t.trait);
        seen.delete("core");
        expect(seen.size).toBe(13);
      }
    },
  );
});
