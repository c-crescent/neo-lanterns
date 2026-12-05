import { Rng } from "../rng/rng";
import type { District, DistrictTrait, World } from "../types";
import {
  carveHole,
  cellAdjacency,
  circlePolygon,
  selectLinks,
  voronoiCells,
  type CellAdjacency,
  type Pt,
} from "./voronoi";
import { DISTRICT_PREFIX, DISTRICT_SUFFIX } from "./names";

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

const TRAITS: { item: DistrictTrait; weight: number }[] = [
  { item: "none", weight: 6 },
  { item: "black-market", weight: 1 },
  { item: "data-hub", weight: 1 },
  { item: "clinic", weight: 1 },
  { item: "arms-depot", weight: 1 },
  { item: "slums", weight: 2 },
  { item: "plaza", weight: 1 },
  { item: "highrise", weight: 1 },
  { item: "industrial", weight: 2 },
];

/** Fewest districts a map can have: the centre plus the 8 slots around it. */
const MIN_DISTRICTS = 9;
export const CENTER_NAME = "The Core";
/**
 * Trait table for the city centre. Only `none` for now; edit the weights here to give the centre
 * its own traits. It draws from its own forked stream, so changing this never shifts other districts.
 */
const CENTER_TRAITS: { item: DistrictTrait; weight: number }[] = [{ item: "none", weight: 1 }];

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

  const usedNames = new Set<string>([CENTER_NAME]);
  const others: District[] = slots.map((slot, i) => {
    let name: string;
    do name = `${rng.pick(DISTRICT_PREFIX)} ${rng.pick(DISTRICT_SUFFIX)}`;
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
      trait: rng.weighted(TRAITS),
    };
  });

  const centerRng = rng.fork("center");
  const radius = 0.4 / g; // < half the distance to the nearest ring site, even at maximum jitter
  const center: District = {
    id: "d0",
    name: CENTER_NAME,
    x: 0.5,
    y: 0.5,
    neighbors: [],
    cell: circlePolygon(0.5, 0.5, radius),
    trait: centerRng.weighted(CENTER_TRAITS),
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

  const ds = [center, ...others];
  for (const { a, b } of selectLinks(ds.length, adj, MIN_BORDER / g)) {
    ds[a]!.neighbors.push(ds[b]!.id);
    ds[b]!.neighbors.push(ds[a]!.id);
  }
  for (const d of ds) d.neighbors.sort();
  return ds;
}
