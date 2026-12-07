import { Rng } from "../rng/rng";
import type { Asset, District, DistrictId, GameState, Gang, GangId, Merc } from "../types";
import { generateWorld, type WorldOptions } from "../world/generate";
import { CORE_OFFICIALS, RULES } from "./constants";
import {
  BUILDING_ADJECTIVES,
  CORPORATIONS,
  GANG_TEMPLATES,
  OFFICIAL_TITLES,
  buildingTypesFor,
  personName,
} from "./names";
import { MERC_TEMPLATES } from "./mercs";
import { bribePrice, ceilSafe, computeControl, coreDistrictId, districtIds, hopsFrom } from "./rules";

export interface GameOptions extends WorldOptions {
  /** 4 to 6 by default (seeded); at most the number of gang templates. */
  gangCount?: number;
}

/** The core: no buildings, only the city's ten officials (see `CORE_OFFICIALS`), all on the street. */
function genCoreAssets(rng: Rng, district: District, used: Set<string>): Asset[] {
  const corps = rng.shuffle(CORPORATIONS);
  let next = 0;
  return CORE_OFFICIALS.map((o, i) => {
    const title = o.corporation ? `${corps[next++]!} CEO` : o.title;
    const person = personName(rng, used);
    used.add(person);
    return {
      id: `${district.id}-a${String(i).padStart(2, "0")}`,
      district: district.id,
      kind: "official" as const,
      name: `${title} ${person}`,
      title,
      points: o.points,
      holder: null,
      garrison: 0,
      hq: false,
      recruiter: false,
      precinct: false,
      loyalty: 0,
    };
  });
}

/** The mercenary pool: `RULES.mercCount` mercs drawn at random from `MERC_TEMPLATES`. */
function genMercs(rng: Rng): Record<string, Merc> {
  const out: Record<string, Merc> = {};
  rng
    .shuffle(MERC_TEMPLATES)
    .slice(0, RULES.mercCount)
    .forEach((t, i) => {
      out[`m${i}`] = {
        id: `m${i}`,
        name: t.name,
        description: t.description,
        stats: { ...t.stats },
        employer: null,
        injuredUntil: 1,
      };
    });
  return out;
}

function genDistrictAssets(rng: Rng, district: District, hqGang: Gang | null, used: Set<string>): Asset[] {
  const buildings = rng.int(RULES.buildingsMin, RULES.buildingsMax) - (hqGang ? 1 : 0);
  const officials = rng.int(RULES.officialsMin, RULES.officialsMax);
  const landmarks = rng.int(RULES.landmarksMin, RULES.landmarksMax);
  const types = buildingTypesFor(district.traits);

  // A few large landmarks hold most of the points; the rest are small. Officials sit in between.
  interface Spec {
    kind: "building" | "official";
    weight: number;
    name: string;
    title?: string;
    recruiter: boolean;
    precinct: boolean;
  }
  const specs: Spec[] = [];
  for (let i = 0; i < buildings; i++) {
    const t = rng.weighted(types);
    specs.push({
      kind: "building",
      weight: i < landmarks ? 6 + rng.next() * 4 : 0.5 + rng.next() * 1.5,
      name: `${rng.pick(BUILDING_ADJECTIVES)} ${t.name}`,
      recruiter: t.recruiter === true,
      precinct: t.precinct === true,
    });
  }
  for (let i = 0; i < officials; i++)
    specs.push({
      kind: "official",
      weight: 1.5 + rng.next() * 1.5,
      name: "",
      title: rng.pick(OFFICIAL_TITLES),
      recruiter: false,
      precinct: false,
    });
  for (const sp of specs)
    if (sp.title) {
      const person = personName(rng, used);
      used.add(person);
      sp.name = `${sp.title} ${person}`;
    }

  const pool = RULES.poolPoints - (hqGang ? RULES.hqPoints : 0);
  const totalWeight = specs.reduce((s, x) => s + x.weight, 0);
  const pts = specs.map((s) => Math.max(RULES.minAssetPoints, Math.floor((s.weight / totalWeight) * pool)));
  // Fix rounding so the district adds up to exactly 1,000.
  let diff = pool - pts.reduce((a, b) => a + b, 0);
  for (let k = 0; diff !== 0; k++) {
    const j = k % pts.length;
    if (diff > 0) {
      pts[j]!++;
      diff--;
    } else if (pts[j]! > RULES.minAssetPoints) {
      pts[j]!--;
      diff++;
    }
  }

  const out: Asset[] = specs.map((s, i) => ({
    id: "",
    district: district.id,
    kind: s.kind,
    name: s.name,
    ...(s.title ? { title: s.title } : {}),
    points: pts[i]!,
    holder: null,
    garrison: 0,
    hq: false,
    recruiter: s.recruiter,
    precinct: s.precinct,
    loyalty: 0,
  }));
  if (hqGang)
    out.push({
      id: "",
      district: district.id,
      kind: "building",
      name: `${hqGang.name} HQ`,
      points: RULES.hqPoints,
      holder: hqGang.id,
      garrison: 0,
      hq: true,
      recruiter: false,
      precinct: false,
      loyalty: 0,
    });
  out.forEach((a, i) => (a.id = `${district.id}-a${String(i).padStart(2, "0")}`));
  return out;
}

/**
 * A new game: the world, 4 to 6 gangs with unique non-core headquarters, every district's
 * assets, and the starting influence. The player has not picked a gang yet (status "picking").
 * Same seed + options => identical game.
 */
export function generateGame(seed: string, opts: GameOptions = {}): GameState {
  const world = generateWorld(seed, opts);
  const root = Rng.fromSeed(seed);
  const ids = districtIds(world);
  const core = coreDistrictId(world);

  // ---- gangs and their headquarters
  const gRng = root.fork("gangs");
  const count = Math.min(GANG_TEMPLATES.length, opts.gangCount ?? gRng.int(RULES.gangsMin, RULES.gangsMax));
  const templates = gRng.shuffle(GANG_TEMPLATES).slice(0, count);
  const pool = ids.filter((d) => d !== core);
  // HQs may sit in neighbouring districts.
  const hqs: DistrictId[] = gRng.shuffle(pool).slice(0, count);
  const gangs: Record<GangId, Gang> = {};
  templates.forEach((t, i) => {
    const wealth = RULES.wealthMin + gRng.next() * (RULES.wealthMax - RULES.wealthMin);
    gangs[`g${i}`] = {
      id: `g${i}`,
      name: t.name,
      leader: t.leader,
      color: t.color,
      aggression: RULES.aggressionMin + gRng.next() * (RULES.aggressionMax - RULES.aggressionMin),
      wealth,
      hq: hqs[i]!,
      // Money and manpower trade off: rich gangs have few members, poor gangs many.
      credits: Math.round(RULES.baseCredits * wealth),
      free: Math.round(RULES.baseMembers / wealth),
      carry: 0,
      pendingHire: 0,
      licenses: {},
      alive: true,
      eliminatedOnDay: null,
    };
  });
  const gl = Object.keys(gangs).sort();
  const relRng = root.fork("relations");
  const relations: Record<GangId, Record<GangId, number>> = {};
  for (const a of gl) {
    relations[a] = {};
    for (const b of gl) if (a !== b) relations[a]![b] = relRng.int(RULES.relationStartMin, RULES.relationStartMax);
  }

  // ---- assets
  const aRng = root.fork("assets");
  const assets: Record<string, Asset> = {};
  const byDistrict: Record<DistrictId, Asset[]> = {};
  const usedNames = new Set<string>(); // no two officials share a name
  for (const d of ids) {
    const hq = gl.map((g) => gangs[g]!).find((g) => g.hq === d) ?? null;
    byDistrict[d] =
      d === core
        ? genCoreAssets(aRng.fork(d), world.districts[d]!, usedNames)
        : genDistrictAssets(aRng.fork(d), world.districts[d]!, hq, usedNames);
    for (const a of byDistrict[d]!) assets[a.id] = a;
  }

  // ---- starting influence
  const sRng = root.fork("start");
  const cRng = root.fork("ceos");
  const hops = Object.fromEntries(gl.map((g) => [g, hopsFrom(world, [gangs[g]!.hq])]));
  for (const d of ids) {
    const owner = gl.find((g) => gangs[g]!.hq === d);
    const list = byDistrict[d]!;
    if (d === core) {
      // Each gang is friendly with one random CEO (never shared) and starts holding that seat.
      const ceos = byDistrict[d]!.filter((a) => a.title?.endsWith(" CEO"));
      const friends = cRng.shuffle(ceos);
      gl.forEach((g, i) => (friends[i]!.holder = g));
      continue; // the rest of the core starts on the street
    }
    if (owner) {
      // The HQ building plus the biggest other buildings, up to about 700 points.
      let sum = RULES.hqPoints;
      const rest = list
        .filter((a) => a.kind === "building" && !a.hq)
        .sort((x, y) => y.points - x.points || (x.id < y.id ? -1 : 1));
      for (const a of rest) {
        if (sum >= RULES.hqStartTotal) break;
        a.holder = owner;
        sum += a.points;
      }
      continue;
    }
    // Neutral district: the street keeps 50% to 70%; the rest goes to gangs, favouring those whose HQ is close.
    const street = RULES.streetMin + sRng.next() * (RULES.streetMax - RULES.streetMin);
    const weights = gl.map((g) => {
      const h = hops[g]![d]! + 1;
      return (1 / (h * h)) * (0.5 + sRng.next());
    });
    const wsum = weights.reduce((a, b) => a + b, 0);
    const deficit = weights.map((w) => (1 - street) * RULES.poolPoints * (w / wsum));
    let allowance = (1 - street) * RULES.poolPoints; // the street never drops below its share
    for (const a of sRng.shuffle(list)) {
      let best = 0;
      for (let i = 1; i < gl.length; i++) if (deficit[i]! > deficit[best]!) best = i;
      if (deficit[best]! >= a.points / 2 && a.points <= allowance) {
        allowance -= a.points;
        a.holder = gl[best]!;
        deficit[best]! -= a.points;
      }
    }
  }

  // Officials a gang starts with were bought at the going price.
  for (const id of Object.keys(assets).sort()) {
    const a = assets[id]!;
    if (a.kind === "official" && a.holder) a.loyalty = bribePrice({ core }, a);
  }

  // ---- starting garrisons: HQ first, then its district, then nearest. What a gang can't garrison goes back to the street.
  for (const g of gl) {
    const gang = gangs[g]!;
    const mine = Object.values(assets)
      .filter((a) => a.holder === g)
      .sort(
        (a, b) =>
          Number(b.hq) - Number(a.hq) ||
          Number(a.district !== gang.hq) - Number(b.district !== gang.hq) ||
          hops[g]![a.district]! - hops[g]![b.district]! ||
          b.points - a.points ||
          (a.id < b.id ? -1 : 1),
      );
    // Garrisons use at most 60% of the starting members, so every gang can act on day 1.
    // Assets beyond that budget are still held, just without a garrison.
    let budget = Math.floor(gang.free * RULES.startGarrisonShare);
    for (const a of mine) {
      const put = Math.min(budget, ceilSafe(RULES.startGarrisonRate * a.points));
      a.garrison = put;
      budget -= put;
      gang.free -= put;
    }
  }

  return {
    seed,
    world,
    day: 1,
    assets,
    mercs: genMercs(root.fork("mercs")),
    warbots: {},
    nextWarBot: 1,
    gangs,
    relations,
    truces: [],
    loans: [],
    ceoLoans: [],
    refusedUntil: {},
    control: computeControl({}, assets, gangs, world),
    heat: Object.fromEntries(gl.map((g) => [g, {}])),
    shpd: { warrants: [], escalation: {}, lockdowns: [], tiers: {}, nextWarrant: 1 },
    player: null,
    queue: [],
    rng: root.fork("sim").state(),
    log: [{ day: 1, text: `The city wakes. ${gl.length} gangs are fighting over it.` }],
    status: { kind: "picking" },
  };
}
