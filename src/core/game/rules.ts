import type { Asset, District, DistrictId, DistrictTrait, GameState, Gang, GangId, Lockdown, Merc, MercStats, QueuedAction, Truce, UpgradeId, WarBot, World } from "../types";
import { RULES, TRAIT_INCOME, TRAIT_RECRUIT } from "./constants";
import { modsFor, upgradeDef, type Mods, type UpgradeDef } from "./upgrades";

/** Math.ceil that ignores float noise like 6.000000000000001. */
export const ceilSafe = (x: number) => Math.ceil(x - 1e-9);

export const districtIds = (world: World) => Object.keys(world.districts).sort();
export const assetIds = (assets: Record<string, Asset>) => Object.keys(assets).sort();
export const gangIds = (gangs: Record<string, Gang>) => Object.keys(gangs).sort();

export function coreDistrictId(world: World): DistrictId {
  const id = districtIds(world).find((d) => world.districts[d]!.circle !== undefined);
  if (!id) throw new Error("world has no city centre");
  return id;
}

export function assetsByDistrict(assets: Record<string, Asset>): Record<DistrictId, Asset[]> {
  const out: Record<DistrictId, Asset[]> = {};
  for (const id of assetIds(assets)) (out[assets[id]!.district] ??= []).push(assets[id]!);
  return out;
}

export const pointsHeld = (list: readonly Asset[] | undefined, gang: GangId): number =>
  (list ?? []).reduce((s, a) => s + (a.holder === gang ? a.points : 0), 0);

/** Breadth-first hops from a set of districts; unreachable districts are Infinity. */
export function hopsFrom(world: World, sources: readonly DistrictId[]): Record<DistrictId, number> {
  const dist: Record<DistrictId, number> = {};
  for (const d of districtIds(world)) dist[d] = Infinity;
  const queue = [...sources];
  for (const s of sources) dist[s] = 0;
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i]!;
    for (const n of world.districts[c]!.neighbors)
      if (dist[n]! > dist[c]! + 1) {
        dist[n] = dist[c]! + 1;
        queue.push(n);
      }
  }
  return dist;
}

/**
 * Control with hysteresis: a gang takes a district at 600 points and keeps it until it falls below 500.
 * Only one gang can hold 600 of 1,000, so there is never a tie.
 */
export function computeControl(
  prev: Record<DistrictId, GangId | null>,
  assets: Record<string, Asset>,
  gangs: Record<string, Gang>,
  world: World,
): Record<DistrictId, GangId | null> {
  const by = assetsByDistrict(assets);
  const out: Record<DistrictId, GangId | null> = {};
  for (const d of districtIds(world)) {
    const cur = prev[d] ?? null;
    if (cur && gangs[cur]?.alive && pointsHeld(by[d], cur) >= RULES.controlHold) {
      out[d] = cur;
      continue;
    }
    out[d] = null;
    for (const g of gangIds(gangs))
      if (gangs[g]!.alive && pointsHeld(by[d], g) >= RULES.controlTake) {
        out[d] = g;
        break;
      }
  }
  return out;
}

export const controlledBy = (control: Record<DistrictId, GangId | null>, gang: GangId): DistrictId[] =>
  Object.keys(control)
    .sort()
    .filter((d) => control[d] === gang);

export function totalMembers(assets: Record<string, Asset>, gang: Gang): number {
  let n = gang.free;
  for (const id of assetIds(assets)) if (assets[id]!.holder === gang.id) n += assets[id]!.garrison;
  return n;
}

/** Savings interest on a purse held after salaries: only the part above the floor, up to the cap. */
export function interestFor(credits: number): number {
  const base = Math.max(0, Math.min(credits, RULES.savingsCap) - RULES.savingsFloor);
  return Math.round(base * RULES.savingsInterest * 100) / 100;
}

/** Whole credits: members x salary per member, rounded up. */
export const salaryFor = (members: number) => ceilSafe(members * RULES.salaryPerMember);

/** A district's value from a per-trait table: the average of its traits, weighted by their shares. */
export function blendTraits(district: Pick<District, "traits">, table: Record<DistrictTrait, number>): number {
  let sum = 0;
  for (const { trait, weight } of district.traits) sum += table[trait] * weight;
  return sum / 100;
}

/** The lockdown sealing `district` against `gang` today, if there is one. The SHPD's seal lasts through its `until` day. */
export const lockdownOf = (
  state: Pick<GameState, "shpd" | "day">,
  gang: GangId,
  district: DistrictId,
): Lockdown | undefined =>
  state.shpd.lockdowns.find((l) => l.gang === gang && l.district === district && l.until >= state.day);

export const lockedFor = (state: Pick<GameState, "shpd" | "day">, gang: GangId, district: DistrictId): boolean =>
  lockdownOf(state, gang, district) !== undefined;

export function incomeFor(state: Pick<GameState, "assets" | "control" | "world" | "shpd" | "day">, gang: GangId): number {
  let inc = 0;
  // a sealed district pays nothing: no district take and no income from the assets held in it
  for (const d of controlledBy(state.control, gang))
    if (!lockedFor(state, gang, d)) inc += RULES.incomePerDistrict * blendTraits(state.world.districts[d]!, TRAIT_INCOME);
  for (const id of assetIds(state.assets)) {
    const a = state.assets[id]!;
    if (a.holder === gang && !lockedFor(state, gang, a.district)) inc += RULES.incomePerPoint * a.points;
  }
  return inc;
}

/**
 * Recruits a day. Nothing comes from a sealed district. Where the gang's heat has reached the Watched
 * threshold the police harass the recruiters and a share of them is lost.
 */
export function recruitsFor(
  state: Pick<GameState, "assets" | "control" | "world" | "gangs" | "heat" | "shpd" | "day">,
  gang: GangId,
): number {
  const share = (d: DistrictId): number =>
    lockedFor(state, gang, d)
      ? 0
      : (state.heat[gang]?.[d] ?? 0) >= RULES.heat.tiers.watched
        ? 1 - RULES.heat.harassment
        : 1;
  let r = 0;
  for (const d of controlledBy(state.control, gang))
    r += RULES.recruitBase * blendTraits(state.world.districts[d]!, TRAIT_RECRUIT) * share(d);
  for (const id of assetIds(state.assets)) {
    const a = state.assets[id]!;
    if (a.holder !== gang) continue;
    if (a.recruiter) r += RULES.recruiterYield * share(a.district);
    if (a.hq) r += RULES.hqRecruit * share(a.district);
  }
  return r * (1 + modsFor(state.gangs[gang]!).recruits);
}

/**
 * Win thresholds: `core` is the districts to hold in all, the core included (the core plus 5 others);
 * `sweep` is the districts to hold outside the core. Both are capped on tiny maps.
 */
export function winThresholds(districtCount: number): { core: number; sweep: number } {
  const others = Math.max(0, districtCount - 1);
  return {
    core: 1 + Math.min(RULES.coreOthers, others),
    sweep: Math.min(RULES.sweepDistricts, others),
  };
}

/**
 * Start-of-day numbers that actions are priced against, so the cost you see when queuing is the cost you pay.
 */
export interface DayContext {
  /** Hops from each gang's nearest controlled district; null if it controls nothing. */
  hops: Record<GangId, Record<DistrictId, number> | null>;
  /** Officials each gang holds in each district. */
  officials: Record<GangId, Record<DistrictId, number>>;
  /** The city centre, whose officials cost more to bribe. */
  core: DistrictId;
  /** Each gang's upgrade bonuses. */
  mods: Record<GangId, Mods>;
}

export function makeContext(state: Pick<GameState, "assets" | "control" | "world" | "gangs" | "shpd" | "day">): DayContext {
  const hops: DayContext["hops"] = {};
  const officials: DayContext["officials"] = {};
  const mods: DayContext["mods"] = {};
  for (const g of gangIds(state.gangs)) {
    mods[g] = modsFor(state.gangs[g]!);
    // a district sealed by the SHPD is no base to work from: distances are measured from the others
    const src = controlledBy(state.control, g).filter((d) => !lockedFor(state, g, d));
    hops[g] = src.length ? hopsFrom(state.world, src) : null;
    officials[g] = {};
  }
  for (const id of assetIds(state.assets)) {
    const a = state.assets[id]!;
    if (a.kind === "official" && a.holder)
      officials[a.holder]![a.district] = (officials[a.holder]![a.district] ?? 0) + 1;
  }
  return { hops, officials, core: coreDistrictId(state.world), mods };
}

/** Each committed member counts for this much strength in a district: official boost over distance multiplier. */
export function strengthPerMember(ctx: DayContext, gang: GangId, district: DistrictId): number {
  const boost = 1 + Math.min(RULES.officialBoostCap, RULES.officialBoost * (ctx.officials[gang]?.[district] ?? 0));
  return (boost * (1 + (ctx.mods[gang]?.strength ?? 0))) / distanceMultiplierFor(ctx, gang, district);
}

/** Strength needed to build community in a street building: proportional to its points. */
export const communityPrice = (asset: Asset): number => ceilSafe(RULES.communityRate * asset.points);

/** Fewest members that take a street building from where this gang stands. */
export function minCommit(ctx: DayContext, gang: GangId, asset: Asset): number {
  return ceilSafe(communityPrice(asset) / strengthPerMember(ctx, gang, asset.district));
}

/** Credits to bribe a street official (core officials cost more). */
export function bribePrice(ctx: Pick<DayContext, "core">, asset: Asset): number {
  const mult = asset.district === ctx.core ? RULES.coreBribeMultiplier : 1;
  return ceilSafe(RULES.bribeCredits * mult * asset.points);
}

/** What a gang pays for a bribe on a street official: the price, less its cyberware discount. */
export function bribeCostFor(ctx: Pick<DayContext, "core" | "mods">, asset: Asset, gang: GangId): number {
  return ceilSafe(bribePrice(ctx, asset) * (1 - (ctx.mods?.[gang]?.bribe ?? 0)));
}

/** Smallest bribe that works: the price on the street, more than the holder paid on a held official. */
export function minBribe(ctx: Pick<DayContext, "core"> & Partial<Pick<DayContext, "mods">>, asset: Asset, gang?: GangId): number {
  const price = gang && ctx.mods ? bribeCostFor({ core: ctx.core, mods: ctx.mods }, asset, gang) : bribePrice(ctx, asset);
  return asset.holder === null ? price : Math.max(price, asset.loyalty + 1);
}

/** Members a threat costs (lost if it fails). */
export const threatenCost = (asset: Asset): number => Math.max(1, ceilSafe(RULES.threatenRate * asset.points));

/** Chance a threat works: the gang's share of the district's points, capped. */
export function threatenChance(assets: Record<string, Asset>, gang: GangId, district: DistrictId, bonus = 0): number {
  const pts = pointsHeld(assetsByDistrict(assets)[district], gang);
  return Math.min(RULES.threatenMaxChance, pts / RULES.poolPoints + bonus);
}

/**
 * What an attacker has to beat: base strength plus garrison plus the strength of the bots stationed there,
 * times the holder's armour bonus, doubled for an HQ building.
 */
export function defenceOf(asset: Asset, botPower = 0, armour = 0): number {
  return (
    (asset.garrison + RULES.defenceBase * asset.points + botPower) *
    (1 + armour) *
    (asset.hq ? RULES.hqDefenceMultiplier : 1)
  );
}

/** Members lost for a loss rate, rounded up, at least 1 when anyone is involved. */
export function casualties(rate: number, members: number): number {
  return members > 0 ? Math.min(members, Math.max(1, ceilSafe(rate * members))) : 0;
}

/** The distance multiplier alone (1 in your own districts, up to 4 far away). */
export function distanceMultiplierFor(ctx: DayContext, gang: GangId, district: DistrictId): number {
  const h = ctx.hops[gang]?.[district];
  const base =
    h === undefined || h === Infinity ? RULES.distanceMultiplier[3]! : RULES.distanceMultiplier[Math.min(h, 3)]!;
  return 1 + (base - 1) * (1 - (ctx.mods?.[gang]?.distance ?? 0)); // vehicles shorten the trip, never below 1
}

// ---- upgrades and war bots

/** Whether `gang` holds a CEO seat of this corporation (its licences are cheaper). */
export function holdsCeoOf(assets: Record<string, Asset>, gang: GangId, corp: string): boolean {
  return assetIds(assets).some((id) => {
    const a = assets[id]!;
    return a.holder === gang && isCeo(a) && a.title === `${corp} CEO`;
  });
}

const discounted = (assets: Record<string, Asset>, gang: GangId, def: UpgradeDef, amount: number): number =>
  ceilSafe(amount * (holdsCeoOf(assets, gang, def.corp) ? 1 - RULES.ceoLicenceDiscount : 1));

/** What a gang pays today to license an upgrade. */
export const licencePrice = (assets: Record<string, Asset>, gang: GangId, def: UpgradeDef): number =>
  discounted(assets, gang, def, def.price);

/** What a gang pays each week to keep a licence. */
export const licenceFee = (assets: Record<string, Asset>, gang: GangId, def: UpgradeDef): number =>
  discounted(assets, gang, def, def.fee);

/** Why a gang cannot license an upgrade (ignoring credits), or null. `pending` are upgrades already queued today. */
export function licenceBlock(gang: Pick<Gang, "licenses">, def: UpgradeDef | undefined): string | null {
  if (!def) return "No such upgrade";
  if (gang.licenses[def.id] !== undefined) return "You already hold that licence";
  if (def.requires && gang.licenses[def.requires] === undefined)
    return `Needs ${upgradeDef(def.requires)?.name ?? def.requires} first`;
  return null;
}

export const botIds = (bots: Record<string, WarBot>) => Object.keys(bots).sort();

/** A gang's bots, sorted by id. */
export const botsOf = (bots: Record<string, WarBot>, gang: GangId): WarBot[] =>
  botIds(bots)
    .map((id) => bots[id]!)
    .filter((b) => b.owner === gang);

/** Bots stationed on an asset, sorted by id. */
export const botsOn = (bots: Record<string, WarBot>, asset: string): WarBot[] =>
  botIds(bots)
    .map((id) => bots[id]!)
    .filter((b) => b.asset === asset);

/** Installed modules count only while their licence is held. */
const activeModules = (bot: WarBot, gang: Pick<Gang, "licenses">): UpgradeDef[] =>
  bot.modules.filter((m) => gang.licenses[m] !== undefined).map((m) => upgradeDef(m)!);

/** A bot's strength, in members: its model plus the bonus of its modules. */
export function botPower(bot: WarBot, gang: Pick<Gang, "licenses">): number {
  const model = upgradeDef(bot.model)?.model;
  if (!model) return 0;
  return model.strength * (1 + activeModules(bot, gang).reduce((s, m) => s + (m.module?.strength ?? 0), 0));
}

/** Chance this bot is destroyed in a fight with loss rate `rate`: modules cut it. */
export function botLossChance(bot: WarBot, gang: Pick<Gang, "licenses">, rate: number): number {
  const cut = activeModules(bot, gang).reduce((s, m) => s + (m.module?.survive ?? 0), 0);
  return Math.max(0, Math.min(1, rate * (1 - Math.min(0.9, cut))));
}

/** The total strength of some bots. */
export const botsPower = (bots: readonly WarBot[], gang: Pick<Gang, "licenses">): number =>
  bots.reduce((s, b) => s + botPower(b, gang), 0);

/** The most bots a gang can own: per district it controls. It only blocks new builds. */
export const botCap = (control: Record<DistrictId, GangId | null>, gang: GangId): number =>
  RULES.botsPerDistrict * controlledBy(control, gang).length;

/** What a gang's bots cost to keep each day. */
export const botUpkeep = (bots: readonly WarBot[]): number =>
  bots.reduce((s, b) => s + (upgradeDef(b.model)?.model?.upkeep ?? 0), 0);

/** The upgrade ids a gang could license right now (not held, prerequisite met). */
export const licensable = (gang: Pick<Gang, "licenses">, ids: readonly UpgradeId[]): UpgradeId[] =>
  ids.filter((id) => licenceBlock(gang, upgradeDef(id)) === null);

// ---- mercenaries

/** A merc's strength in an attack, coup or community job: POW, with a little extra from INT. Distance does not matter. */
export const mercStrength = (st: MercStats): number =>
  RULES.mercStrengthPerPow * st.pow * (1 + RULES.mercIntBonus * st.int);

/** What a merc's charm is worth as a bribe offer. */
export const mercBribeOffer = (st: MercStats): number => st.cha * RULES.mercBribePerCha;

/** A bribe's price as seen by a merc: INT finds the cheap way in. */
export const mercBribeNeed = (need: number, st: MercStats): number =>
  ceilSafe(need * (1 - RULES.mercIntBonus * st.int));

/** Lowest bid for a merc. */
export const mercFloor = (st: MercStats): number =>
  st.pow * RULES.mercFloorPow + (st.cha + st.int + st.tec + st.ste) * RULES.mercFloorOther;

/** Can the merc work on this day? */
export const mercAvailable = (m: Merc, day: number): boolean => m.injuredUntil <= day;

export const mercInjuryChance = (st: MercStats, success: boolean): number =>
  Math.max(
    0,
    success
      ? RULES.mercInjuryWin - RULES.mercInjuryWinSte * st.ste
      : RULES.mercInjuryFail - RULES.mercInjuryFailSte * st.ste,
  );

export const mercIds = (mercs: Record<string, Merc>) => Object.keys(mercs).sort();

// ---- negotiation

const lerp = (lo: number, hi: number, t: number) => lo + (hi - lo) * Math.max(0, Math.min(1, t));

/** The truce between two gangs (in force or about to start), if any. */
export const truceBetween = (truces: readonly Truce[], x: GangId, y: GangId): Truce | undefined =>
  truces.find((t) => (t.a === x && t.b === y) || (t.a === y && t.b === x));

/** The truce between two gangs if it is in force on `day`. */
export const activeTruce = (truces: readonly Truce[], x: GangId, y: GangId, day: number): Truce | undefined => {
  const t = truceBetween(truces, x, y);
  return t && t.from <= day && day <= t.until ? t : undefined;
};

/** A gang's share (0..1) of all the points in the city. */
export function influenceShare(assets: Record<string, Asset>, gang: GangId): number {
  let mine = 0;
  let all = 0;
  for (const id of assetIds(assets)) {
    all += assets[id]!.points;
    if (assets[id]!.holder === gang) mine += assets[id]!.points;
  }
  return all > 0 ? mine / all : 0;
}

/** Chance `target` agrees to a truce with `asker`: its regard for them, and how much of the city they hold. */
export function truceChance(s: Pick<GameState, "assets" | "relations">, asker: GangId, target: GangId): number {
  const regard = (s.relations[target]?.[asker] ?? 0) / RULES.relationMax;
  const p =
    RULES.truceBase + RULES.truceRegardWeight * regard + RULES.truceShareWeight * influenceShare(s.assets, asker);
  return Math.max(RULES.truceMinChance, Math.min(RULES.truceMaxChance, p));
}

/** What `lender` will lend `borrower`: the most members, and the deposit per member. Friendlier means more for less. */
export function loanTerms(
  s: Pick<GameState, "relations" | "gangs">,
  lender: GangId,
  borrower: GangId,
): { max: number; perMember: number } {
  const t = (s.relations[lender]?.[borrower] ?? 0) / RULES.relationMax;
  return {
    max: Math.floor(s.gangs[lender]!.free * lerp(RULES.loanShareLow, RULES.loanShareHigh, t)),
    perMember: ceilSafe(RULES.hireCost * lerp(RULES.loanDepositLow, RULES.loanDepositHigh, t)),
  };
}

/** Whether this asset is one of the core's corporate CEOs. */
export function isCeo(asset: Pick<Asset, "kind" | "title">): boolean {
  return asset.kind === "official" && !!asset.title?.endsWith(" CEO");
}

/** What a CEO's corporation lends. */
export function ceoLoanFor(asset: Pick<Asset, "points">): number {
  return asset.points * RULES.ceoLoanPerPoint;
}

/** Members and credits an action takes out of the pool the moment it is queued. */
export function reservation(a: QueuedAction): { members: number; credits: number } {
  switch (a.kind) {
    case "withdraw":
    case "reduce":
    case "truce":
    case "return":
    case "forfeit":
      return { members: 0, credits: 0 };
    case "borrow":
      return { members: 0, credits: a.credits };
    case "hire":
      return { members: 0, credits: a.members * RULES.hireCost };
    case "ceo-loan":
    case "move-bot":
      return { members: 0, credits: 0 };
    case "license":
    case "build-bot":
    case "refit-bot":
    case "settle":
    case "payoff":
      return { members: 0, credits: a.credits };
    case "ceo-repay":
    case "bribe":
    case "bid":
      return { members: 0, credits: a.credits };
    case "deploy":
      return { members: 0, credits: 0 };
    default:
      return { members: a.members, credits: 0 };
  }
}
