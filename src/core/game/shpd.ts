import type { Rng } from "../rng/rng";
import type { Asset, AssetId, District, DistrictId, GameState, GangId, HeatTier } from "../types";
import { RULES, TRAIT_POLICING } from "./constants";
import { assetIds, blendTraits } from "./rules";

/** The Shanghai Police Department's rules: heat, tiers and policing. Pure; `resolve.ts` calls these. */

export const HEAT_TIERS: readonly HeatTier[] = ["quiet", "watched", "hunted", "crackdown", "lockdown"];
export const tierRank = (t: HeatTier): number => HEAT_TIERS.indexOf(t);

const round2 = (x: number) => Math.round(x * 100) / 100;

/** Total heat at which a tier starts (Quiet starts at 0). */
export const tierThreshold = (t: HeatTier): number => (t === "quiet" ? 0 : RULES.heat.tiers[t]);

/** A gang's heat in one district (0 when it has none there). */
export const heatIn = (heat: GameState["heat"], gang: GangId, district: DistrictId): number =>
  heat[gang]?.[district] ?? 0;

/** A gang's total heat: the sum over its districts, capped. */
export function heatTotal(rows: Record<DistrictId, number> | undefined): number {
  let sum = 0;
  for (const d of Object.keys(rows ?? {}).sort()) sum += rows![d]!;
  return Math.min(RULES.heat.max, round2(sum));
}

/** The tier a total falls in, ignoring where the gang was before. */
export function rawTier(total: number): HeatTier {
  let t: HeatTier = "quiet";
  for (const c of HEAT_TIERS) if (total >= tierThreshold(c)) t = c;
  return t;
}

/**
 * A gang's tier. It rises as soon as the total reaches a threshold but falls only once the total
 * is `RULES.heat.tierHysteresis` below the threshold of the tier it holds, one tier at a time.
 */
export function heatTier(total: number, prev: HeatTier = "quiet"): HeatTier {
  const raw = rawTier(total);
  let t = tierRank(prev) > tierRank(raw) ? prev : raw;
  while (tierRank(t) > tierRank(raw) && total < tierThreshold(t) - RULES.heat.tierHysteresis) t = HEAT_TIERS[tierRank(t) - 1]!;
  return t;
}

/** The next tier up and the heat still needed to reach it, or null at the top. */
export function nextTier(total: number, tier: HeatTier): { tier: HeatTier; need: number } | null {
  const next = HEAT_TIERS[tierRank(tier) + 1];
  return next ? { tier: next, need: Math.max(0, round2(tierThreshold(next) - total)) } : null;
}

/** Who holds each district's police stations (null = nobody), in sorted asset order. */
export function precinctHolders(assets: Record<string, Asset>): Record<DistrictId, (GangId | null)[]> {
  const out: Record<DistrictId, (GangId | null)[]> = {};
  for (const id of assetIds(assets)) {
    const a = assets[id]!;
    if (a.precinct) (out[a.district] ??= []).push(a.holder);
  }
  return out;
}

/** How closely the SHPD watches a district: its traits, plus presence for each police station nobody holds. */
export function policingOf(district: Pick<District, "traits">, holders: readonly (GangId | null)[] = []): number {
  return round2(blendTraits(district, TRAIT_POLICING) + RULES.heat.precinctPresence * holders.filter((h) => h === null).length);
}

/** What heat in a district is multiplied by for a gang: the policing there, halved while the gang holds a police station. */
export function heatMultiplier(district: Pick<District, "traits">, holders: readonly (GangId | null)[], gang: GangId): number {
  return policingOf(district, holders) * (holders.includes(gang) ? RULES.heat.compromisedPrecinct : 1);
}

/** Heat from one event: its base, times the district multiplier, quieter by a merc's stealth. */
export const heatGain = (base: number, multiplier: number, stealth = 0): number =>
  round2(base * multiplier * (1 - stealth));

/** A merc's STE as a fraction of heat removed from its jobs. */
export const mercQuiet = (ste: number): number => Math.min(0.9, ste * RULES.heat.mercStealth);

/** One day's cooling of a district's heat. */
export const cooled = (heat: number, quiet: boolean): number =>
  Math.max(0, round2(heat - RULES.heat.decayFlat - RULES.heat.decayShare * heat - (quiet ? RULES.heat.quietBonus : 0)));

/**
 * Cool a gang's heat and then add the day's gains (district id -> heat), never letting the total pass the cap.
 * Returns the new rows; districts at zero are dropped.
 */
export function settleHeat(
  rows: Record<DistrictId, number> | undefined,
  gains: Record<DistrictId, number>,
  quiet: boolean,
): Record<DistrictId, number> {
  const out: Record<DistrictId, number> = {};
  for (const d of Object.keys(rows ?? {}).sort()) {
    const h = cooled(rows![d]!, quiet);
    if (h > 0) out[d] = h;
  }
  let room = RULES.heat.max - heatTotal(out);
  for (const d of Object.keys(gains).sort()) {
    const add = Math.min(room, gains[d]!);
    if (add <= 0) continue;
    out[d] = round2((out[d] ?? 0) + add);
    room = round2(room - add);
  }
  return out;
}

// ---- warrants and raids

/** What it costs to settle a warrant: ¥$ per point of raid strength, rounded up. */
export const settlePrice = (strength: number): number => Math.ceil(strength * RULES.heat.settle.perStrength - 1e-9);

/** How many warrants a gang at this tier gets today: `roll` (0..1) decides the Hunted gang's coin flip. */
export function warrantCount(tier: HeatTier, roll: number): number {
  if (tier === "hunted") return roll < RULES.heat.warrants.hunted ? 1 : 0;
  if (tier === "crackdown") return RULES.heat.warrants.crackdown;
  if (tier === "lockdown") return RULES.heat.warrants.lockdown;
  return 0;
}

/**
 * The strength of a raid, fixed when its warrant is issued: the tier's base, times the gang's total heat
 * (as a share of the cap) and the district's policing, stronger while the gang is escalated, and never
 * less than a share of the target's points.
 */
export function raidStrength(tier: HeatTier, total: number, policing: number, points: number, escalated: boolean): number {
  const base = tier === "hunted" || tier === "crackdown" || tier === "lockdown" ? RULES.heat.raidBase[tier] : 0;
  const s = base * (total / RULES.heat.max) * policing * (escalated ? RULES.heat.escalationMultiplier : 1);
  return round2(Math.max(s, RULES.heat.raidMinPerPoint * points));
}

/**
 * The buildings the SHPD names for a gang, `count` at most: from its hottest district first, then the next.
 * Large, thinly held assets in hot districts are likelier. Officials are immune, HQ buildings are spared
 * below Crackdown, and `taken` assets (already under a warrant) are skipped. `rng` is the gang's own stream.
 */
export function warrantTargets(
  assets: Record<string, Asset>,
  rows: Record<DistrictId, number> | undefined,
  gang: GangId,
  tier: HeatTier,
  count: number,
  rng: Rng,
  taken: ReadonlySet<AssetId> = new Set(),
): Asset[] {
  const heat = rows ?? {};
  const total = Math.max(1, heatTotal(heat));
  const hqOk = tierRank(tier) >= tierRank(RULES.heat.hqFromTier);
  const districts = Object.keys(heat)
    .filter((d) => heat[d]! > 0)
    .sort((a, b) => heat[b]! - heat[a]! || (a < b ? -1 : 1));
  const out: Asset[] = [];
  for (const d of districts) {
    const pool = assetIds(assets)
      .map((id) => assets[id]!)
      .filter((a) => a.district === d && a.holder === gang && a.kind === "building" && !taken.has(a.id) && (hqOk || !a.hq));
    while (out.length < count && pool.length) {
      const pick = rng.weighted(
        pool.map((a) => ({ item: a, weight: (a.points * (1 + heat[d]! / total)) / (1 + a.garrison) })),
      );
      out.push(pick);
      pool.splice(pool.indexOf(pick), 1);
    }
    if (out.length >= count) break;
  }
  return out;
}

/** Take heat off one district (a raid's relief, a settled warrant), dropping the row when it reaches zero. */
export function coolDistrict(heat: GameState["heat"], gang: GangId, district: DistrictId, by: number): void {
  const rows = heat[gang];
  if (!rows || rows[district] === undefined) return;
  const left = round2(rows[district]! - by);
  if (left > 0) rows[district] = left;
  else Reflect.deleteProperty(rows, district);
}

// ---- payoff

/** What it costs to take `amount` heat off a district that now holds `heat`: dearer the hotter it is. */
export const payoffPrice = (heat: number, amount: number): number =>
  Math.ceil(amount * RULES.heat.payoff.perPoint * (1 + heat / RULES.heat.payoff.scale) - 1e-9);

/** The most heat a gang may still buy off today, given what it has already queued. */
export const payoffRoom = (queue: readonly { kind: string; heat?: number }[]): number =>
  Math.max(0, RULES.heat.payoff.dailyCap - queue.reduce((n, q) => n + (q.kind === "payoff" ? (q.heat ?? 0) : 0), 0));

/** The most heat that can be bought off in a district holding `heat`: whole points, rounded up. */
export const payoffMax = (heat: number): number => Math.ceil(heat - 1e-9);
