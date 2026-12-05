import { Rng } from "../rng/rng";
import type { District, DistrictTrait, Faction, GameState, Merc } from "../types";
import { relKey } from "../sim/relations";
import { cellAdjacency, selectLinks, voronoiCells, type Pt } from "./voronoi";
import { DISTRICT_PREFIX, DISTRICT_SUFFIX, FACTION_TEMPLATES, MERC_HANDLES, MERC_TRAITS } from "./names";

/** Shortest border (as a fraction of one grid cell) that counts as a connection. */
const MIN_BORDER = 0.15;

export interface WorldOptions {
  districtCount?: number;
  factionCount?: number;
  mercCount?: number;
}

/** Same seed + options => identical world. Each subsystem uses its own forked stream. */
export function generateWorld(seed: string, opts: WorldOptions = {}): GameState {
  const { districtCount = 16, factionCount = 4, mercCount = 8 } = opts;
  const root = Rng.fromSeed(seed);

  const factions = genFactions(root.fork("factions"), factionCount);
  const districts = genDistricts(root.fork("districts"), districtCount);
  assignStartingTurf(root.fork("turf"), districts, factions);
  const relations = genRelations(root.fork("relations"), factions);
  const mercs = genMercs(root.fork("mercs"), mercCount);

  return {
    seed,
    turn: 0,
    rng: root.fork("sim").state(),
    districts: Object.fromEntries(districts.map((d) => [d.id, d])),
    factions: Object.fromEntries(factions.map((f) => [f.id, f])),
    relations,
    mercs: Object.fromEntries(mercs.map((m) => [m.id, m])),
    log: [{ turn: 0, text: `The city wakes. Seed "${seed}".` }],
  };
}

function genFactions(rng: Rng, count: number): Faction[] {
  return rng
    .shuffle(FACTION_TEMPLATES)
    .slice(0, count)
    .map((t, i) => ({
      id: `f${i}`,
      name: t.name,
      color: t.color,
      ethos: t.ethos,
      aggression: Math.round(rng.next() * 100) / 100,
      credits: rng.int(200, 500),
      isPlayer: i === 0,
    }));
}

function genDistricts(rng: Rng, count: number): District[] {
  // Jittered grid placement, then connect each district to its nearest neighbours.
  const cols = Math.ceil(Math.sqrt(count));
  const usedNames = new Set<string>();
  const traits: { item: DistrictTrait; weight: number }[] = [
    { item: "none", weight: 6 },
    { item: "black-market", weight: 1 },
    { item: "data-hub", weight: 1 },
    { item: "clinic", weight: 1 },
    { item: "arms-depot", weight: 1 },
    { item: "slums", weight: 2 },
  ];

  const ds: District[] = [];
  for (let i = 0; i < count; i++) {
    let name: string;
    do name = `${rng.pick(DISTRICT_PREFIX)} ${rng.pick(DISTRICT_SUFFIX)}`;
    while (usedNames.has(name));
    usedNames.add(name);
    const cx = (i % cols) + 0.5,
      cy = Math.floor(i / cols) + 0.5;
    ds.push({
      id: `d${i}`,
      name,
      x: (cx + (rng.next() - 0.5) * 0.6) / cols,
      y: (cy + (rng.next() - 0.5) * 0.6) / cols,
      neighbors: [],
      cell: [],
      owner: null,
      influence: {},
      income: rng.int(5, 20),
      trait: rng.weighted(traits),
    });
  }

  // Districts are the Voronoi cells of their centres; neighbours are cells sharing a real border.
  const sites: Pt[] = ds.map((d) => [d.x, d.y]);
  const cells = voronoiCells(sites);
  ds.forEach((d, i) => (d.cell = cells[i]!));
  for (const { a, b } of selectLinks(ds.length, cellAdjacency(sites, cells), MIN_BORDER / cols)) {
    ds[a]!.neighbors.push(ds[b]!.id);
    ds[b]!.neighbors.push(ds[a]!.id);
  }
  for (const d of ds) d.neighbors.sort();
  return ds;
}

function assignStartingTurf(rng: Rng, ds: District[], fs: Faction[]) {
  const homes = rng.shuffle(ds).slice(0, fs.length);
  homes.forEach((d, i) => {
    const f = fs[i]!;
    d.owner = f.id;
    d.influence[f.id] = 80;
  });
}

function genRelations(rng: Rng, fs: Faction[]): Record<string, number> {
  const rel: Record<string, number> = {};
  for (let i = 0; i < fs.length; i++)
    for (let j = i + 1; j < fs.length; j++) {
      const a = fs[i]!,
        b = fs[j]!;
      const base = a.ethos === b.ethos ? 20 : 0;
      rel[relKey(a.id, b.id)] = base + rng.int(-40, 40);
    }
  return rel;
}

function genMercs(rng: Rng, count: number): Merc[] {
  const handles = rng.shuffle(MERC_HANDLES);
  return Array.from({ length: count }, (_, i) => {
    const rarity = rng.weighted([
      { item: "common" as const, weight: 7 },
      { item: "rare" as const, weight: 2.5 },
      { item: "legendary" as const, weight: 0.5 },
    ]);
    const bonus = { common: 0, rare: 2, legendary: 4 }[rarity];
    return {
      id: `m${i}`,
      handle: handles[i % handles.length]!,
      rarity,
      stats: { combat: rng.int(1, 6) + bonus, tech: rng.int(1, 6) + bonus, cunning: rng.int(1, 6) + bonus },
      traits: rng.shuffle(MERC_TRAITS).slice(0, rarity === "legendary" ? 3 : rarity === "rare" ? 2 : 1),
      employer: null,
      loyalty: 50,
      fee: 20 + bonus * 15 + rng.int(0, 10),
      location: null,
    };
  });
}
