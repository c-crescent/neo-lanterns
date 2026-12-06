import { Rng } from "../rng/rng";
import type { District, DistrictTrait, TraitShare, World } from "../types";
import {
  carveHole,
  cellAdjacency,
  circlePolygon,
  selectLinks,
  voronoiCells,
  type CellAdjacency,
  type Pt,
} from "./voronoi";
import { DISTRICT_PREFIX, DISTRICT_SINGLE, DISTRICT_SUFFIX, SINGLE_WORD_CHANCE } from "./names";

/** Shortest border (as a fraction of one grid cell) that counts as a connection. */
const MIN_BORDER = 0.15;

export interface WorldOptions {
  /** Total districts, including the circular city centre. */
  districtCount?: number;
}

/** Same seed + options => identical world. Each subsystem uses its own forked stream. */
export function generateWorld(seed: string, opts: WorldOptions = {}): World {
  const { districtCount = 20 } = opts;
  const root = Rng.fromSeed(seed);
  const districts = genDistricts(root.fork("districts"), districtCount);
  return { seed, districts: Object.fromEntries(districts.map((d) => [d.id, d])) };
}

/** Traits a district can roll. `core` is not here: only the city centre has it. */
const TRAITS: { item: DistrictTrait; weight: number }[] = [
  { item: "black-market", weight: 1 },
  { item: "data-hub", weight: 1 },
  { item: "clinic", weight: 1 },
  { item: "arms-depot", weight: 1 },
  { item: "slums", weight: 2 },
  { item: "plaza", weight: 1 },
  { item: "highrise", weight: 1 },
  { item: "industrial", weight: 2 },
  { item: "docks", weight: 1 },
  { item: "neon-strip", weight: 1 },
  { item: "old-quarter", weight: 1 },
  { item: "civic", weight: 1 },
  { item: "campus", weight: 1 },
];

/** How many traits a district has. */
const TRAIT_COUNTS: { item: 1 | 2 | 3; weight: number }[] = [
  { item: 1, weight: 45 },
  { item: 2, weight: 35 },
  { item: 3, weight: 20 },
];

/** Weight splits (whole percents, strongest first) for each trait count. */
const TRAIT_SPLITS: Record<1 | 2 | 3, { item: number[]; weight: number }[]> = {
  1: [{ item: [100], weight: 1 }],
  2: [
    { item: [70, 30], weight: 1 },
    { item: [60, 40], weight: 1 },
    { item: [50, 50], weight: 1 },
  ],
  3: [
    { item: [50, 30, 20], weight: 1 },
    { item: [40, 30, 30], weight: 1 },
    { item: [60, 25, 15], weight: 1 },
  ],
};

/** 1 to 3 distinct traits with percent weights adding up to 100. */
function genTraits(rng: Rng): TraitShare[] {
  const count = rng.weighted(TRAIT_COUNTS);
  const split = rng.weighted(TRAIT_SPLITS[count]);
  const pool = TRAITS.slice();
  return split.map((weight) => {
    const trait = rng.weighted(pool);
    pool.splice(
      pool.findIndex((p) => p.item === trait),
      1,
    );
    return { trait, weight };
  });
}

/**
 * Makes sure every spawnable trait appears in at least one district. Each missing trait takes the place of
 * a trait that appears most often, in a district that doesn't already have it; the weight stays. If the map
 * is too small to hold every trait (fewer than 13 trait slots), some stay missing.
 */
function ensureAllTraits(districts: District[], rng: Rng): void {
  const count = new Map<DistrictTrait, number>(TRAITS.map((t) => [t.item, 0]));
  for (const d of districts) for (const t of d.traits) count.set(t.trait, count.get(t.trait)! + 1);
  for (const { item: missing } of TRAITS) {
    if (count.get(missing)! > 0) continue;
    const slots: { share: TraitShare; n: number }[] = [];
    for (const d of districts) {
      if (d.traits.some((t) => t.trait === missing)) continue;
      for (const share of d.traits) if (count.get(share.trait)! > 1) slots.push({ share, n: count.get(share.trait)! });
    }
    if (slots.length === 0) continue;
    const top = Math.max(...slots.map((c) => c.n));
    const { share } = rng.pick(slots.filter((c) => c.n === top));
    count.set(share.trait, count.get(share.trait)! - 1);
    share.trait = missing;
    count.set(missing, 1);
  }
}

/** Fewest districts a map can have: the centre plus the 8 slots around it. */
const MIN_DISTRICTS = 9;
export const CENTER_NAME = "The Core";
/** The city centre always has the `core` trait, which has no effects. */
const CENTER_TRAITS: TraitShare[] = [{ trait: "core", weight: 100 }];

interface Slot {
  col: number;
  row: number;
}

function genDistricts(rng: Rng, count: number): District[] {
  // `count` includes the circular city centre. The others sit on an odd g x g grid whose middle slot is
  // the centre; its 8 neighbours are always used (and jitter less), so the circle always has room.
  const total = Math.max(MIN_DISTRICTS, count);
  let g = 3;
  while (g * g < total) g += 2;
  const mid = (g - 1) / 2;
  const all: Slot[] = [];
  for (let row = 0; row < g; row++)
    for (let col = 0; col < g; col++) if (col !== mid || row !== mid) all.push({ col, row });
  const isRing = (t: Slot) => Math.abs(t.col - mid) <= 1 && Math.abs(t.row - mid) <= 1;
  const ring = all.filter(isRing);
  const outer = rng.fork("layout").shuffle(all.filter((t) => !isRing(t)));
  const slots = [...ring, ...outer.slice(0, total - 1 - ring.length)].sort((p, q) => p.row - q.row || p.col - q.col);

  const traitRng = rng.fork("traits");
  const nameRng = rng.fork("names");
  const usedNames = new Set<string>([CENTER_NAME]);
  const others: District[] = slots.map((slot, i) => {
    let name: string;
    do
      name =
        nameRng.next() < SINGLE_WORD_CHANCE
          ? nameRng.pick(DISTRICT_SINGLE)
          : `${nameRng.pick(DISTRICT_PREFIX)} ${nameRng.pick(DISTRICT_SUFFIX)}`;
    while (usedNames.has(name));
    usedNames.add(name);
    const jitter = isRing(slot) ? 0.3 : 0.6;
    return {
      id: `d${i + 1}`,
      name,
      x: (slot.col + 0.5 + (rng.next() - 0.5) * jitter) / g,
      y: (slot.row + 0.5 + (rng.next() - 0.5) * jitter) / g,
      neighbors: [],
      cell: [],
      traits: genTraits(traitRng),
    };
  });

  const radius = 0.4 / g; // < half the distance to the nearest ring site, even at maximum jitter
  const center: District = {
    id: "d0",
    name: CENTER_NAME,
    x: 0.5,
    y: 0.5,
    neighbors: [],
    cell: circlePolygon(0.5, 0.5, radius),
    traits: CENTER_TRAITS.map((t) => ({ ...t })),
    circle: radius,
  };

  // The other districts are the Voronoi cells of their centres with the circle cut out of them.
  // Neighbours are cells sharing a real border; the circle borders every cell it was cut from.
  const sites: Pt[] = others.map((d) => [d.x, d.y]);
  const carved = voronoiCells(sites).map((c) => carveHole(c, center.cell as Pt[]));
  others.forEach((d, i) => (d.cell = carved[i]!.poly));
  const adj: CellAdjacency[] = cellAdjacency(
    sites,
    carved.map((c) => c.poly),
  ).map((e) => ({ a: e.a + 1, b: e.b + 1, len2: e.len2 }));
  carved.forEach((c, i) => {
    if (!c.chord) return;
    const dx = c.chord[0][0] - c.chord[1][0];
    const dy = c.chord[0][1] - c.chord[1][1];
    adj.push({ a: 0, b: i + 1, len2: dx * dx + dy * dy });
  });

  ensureAllTraits(others, traitRng);

  const ds = [center, ...others];
  for (const { a, b } of selectLinks(ds.length, adj, MIN_BORDER / g)) {
    ds[a]!.neighbors.push(ds[b]!.id);
    ds[b]!.neighbors.push(ds[a]!.id);
  }
  for (const d of ds) d.neighbors.sort();
  return ds;
}
