import type { Gang } from "../types";
import { RULES } from "./constants";

/**
 * The upgrade catalog. Each upgrade is licensed from one corporation (all seven are in every game, see
 * `CORPORATIONS`): a one-time price, then a weekly fee. Edit freely; prices are placeholders for the balance harness.
 * Tiers in a category line need the tier below them (`requires`).
 */
export type UpgradeCategory = "weapons" | "armour" | "cyberware" | "war-bots" | "grenades" | "vehicles";

/** Bonuses an upgrade adds. They sum across a gang's licences and are capped (see `RULES.modCaps`). */
export interface Mods {
  /** Extra strength for members and bots committed to attacks, coups and community work (0.1 = +10%). */
  strength: number;
  /** Extra defence on every asset the gang holds. */
  defence: number;
  /** Share cut from the casualty rate of the gang's own members. */
  casualty: number;
  /** Share cut from the distance penalty (the part of the multiplier above 1). */
  distance: number;
  /** Share off the price of a bribe. */
  bribe: number;
  /** Extra daily recruits. */
  recruits: number;
  /** Added chance for a threat. */
  threat: number;
  /** Garrison members knocked out before an assault. */
  knock: number;
}

export const NO_MODS: Readonly<Mods> = {
  strength: 0,
  defence: 0,
  casualty: 0,
  distance: 0,
  bribe: 0,
  recruits: 0,
  threat: 0,
  knock: 0,
};

export interface UpgradeDef {
  id: string;
  name: string;
  category: UpgradeCategory;
  /** The corporation that licenses it. */
  corp: string;
  tier: 1 | 2 | 3;
  requires?: string;
  /** One-time licence price. */
  price: number;
  /** Paid every `RULES.licenceFeeInterval` days; if it cannot be paid the licence lapses. */
  fee: number;
  /** Passive bonuses (not for bot models and modules). */
  mods?: Partial<Mods>;
  /** A war-bot model: this licence lets the gang build it. */
  model?: {
    /** Strength in members. */
    strength: number;
    /** Credits to build one. */
    cost: number;
    /** Credits a day to keep one. */
    upkeep: number;
  };
  /** A bot module: licensed once, then installed on bots one by one. */
  module?: {
    /** Bot strength added (0.2 = +20%). */
    strength: number;
    /** Share cut from the chance this bot is destroyed. */
    survive: number;
    /** Credits per bot to install. */
    cost: number;
  };
}

const up = (d: UpgradeDef): UpgradeDef => d;

export const UPGRADES: readonly UpgradeDef[] = [
  // weapons: stronger attacks
  up({ id: "rifles", name: "Pulse Rifles", category: "weapons", corp: "Sunrise Arms", tier: 1, price: 20_000, fee: 2_000, mods: { strength: 0.06 } }),
  up({ id: "smartguns", name: "Smartguns", category: "weapons", corp: "Sunrise Arms", tier: 2, requires: "rifles", price: 60_000, fee: 5_000, mods: { strength: 0.08 } }),
  up({ id: "railguns", name: "Railguns", category: "weapons", corp: "Sunrise Arms", tier: 3, requires: "smartguns", price: 150_000, fee: 12_000, mods: { strength: 0.1 } }),
  // armour: tougher holds, fewer losses
  up({ id: "vests", name: "Weave Vests", category: "armour", corp: "Vantablack", tier: 1, price: 20_000, fee: 2_000, mods: { defence: 0.06, casualty: 0.05 } }),
  up({ id: "plates", name: "Ceramic Plate", category: "armour", corp: "Vantablack", tier: 2, requires: "vests", price: 60_000, fee: 5_000, mods: { defence: 0.08, casualty: 0.07 } }),
  up({ id: "exo", name: "Exo Frames", category: "armour", corp: "Vantablack", tier: 3, requires: "plates", price: 150_000, fee: 12_000, mods: { defence: 0.1, casualty: 0.08 } }),
  // cyberware: the human edge
  up({ id: "tongue", name: "Silver Tongue Implants", category: "cyberware", corp: "Kairo Prosthetics", tier: 1, price: 20_000, fee: 2_000, mods: { bribe: 0.08 } }),
  up({ id: "hype", name: "Neural Hype", category: "cyberware", corp: "Kairo Prosthetics", tier: 2, requires: "tongue", price: 60_000, fee: 5_000, mods: { recruits: 0.1 } }),
  up({ id: "menace", name: "Menace Chrome", category: "cyberware", corp: "Kairo Prosthetics", tier: 3, requires: "hype", price: 150_000, fee: 12_000, mods: { threat: 0.1, bribe: 0.05 } }),
  // grenades: a garrison thinned before the assault
  up({ id: "frag", name: "Frag Grenades", category: "grenades", corp: "OpChem", tier: 1, price: 20_000, fee: 2_000, mods: { knock: 2 } }),
  up({ id: "flash", name: "Flashbang Gel", category: "grenades", corp: "OpChem", tier: 2, requires: "frag", price: 60_000, fee: 5_000, mods: { knock: 3 } }),
  up({ id: "nano", name: "Nanite Bombs", category: "grenades", corp: "OpChem", tier: 3, requires: "flash", price: 150_000, fee: 12_000, mods: { knock: 5 } }),
  // vehicles: reach
  up({ id: "bikes", name: "Assault Bikes", category: "vehicles", corp: "Yokohama Helix", tier: 1, price: 20_000, fee: 2_000, mods: { distance: 0.1 } }),
  up({ id: "vans", name: "Armoured Vans", category: "vehicles", corp: "Yokohama Helix", tier: 2, requires: "bikes", price: 60_000, fee: 5_000, mods: { distance: 0.12 } }),
  up({ id: "gunships", name: "Gunships", category: "vehicles", corp: "Yokohama Helix", tier: 3, requires: "vans", price: 150_000, fee: 12_000, mods: { distance: 0.15 } }),
  // war bots: models (need a pilot) and the modules that refit them one by one
  up({ id: "sentry", name: "Sentry Bot", category: "war-bots", corp: "Wu Aerospace", tier: 1, price: 30_000, fee: 3_000, model: { strength: 8, cost: 4_000, upkeep: 30 } }),
  up({ id: "walker", name: "Walker Bot", category: "war-bots", corp: "Wu Aerospace", tier: 2, requires: "sentry", price: 80_000, fee: 7_000, model: { strength: 20, cost: 9_000, upkeep: 60 } }),
  up({ id: "heavy", name: "Heavy Bot", category: "war-bots", corp: "Wu Aerospace", tier: 3, requires: "walker", price: 160_000, fee: 14_000, model: { strength: 45, cost: 18_000, upkeep: 110 } }),
  up({ id: "plating", name: "Reactive Plating", category: "war-bots", corp: "Kestrel", tier: 1, price: 15_000, fee: 1_500, module: { strength: 0, survive: 0.4, cost: 1_500 } }),
  up({ id: "targeting", name: "Targeting Suite", category: "war-bots", corp: "Kestrel", tier: 1, price: 20_000, fee: 2_000, module: { strength: 0.2, survive: 0, cost: 2_500 } }),
  up({ id: "overdrive", name: "Overdrive Servos", category: "war-bots", corp: "Kestrel", tier: 2, requires: "targeting", price: 50_000, fee: 4_500, module: { strength: 0.3, survive: 0.1, cost: 4_000 } }),
];

const BY_ID: Record<string, UpgradeDef> = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));

export const upgradeDef = (id: string): UpgradeDef | undefined => BY_ID[id];
export const upgradeIds = (): string[] => UPGRADES.map((u) => u.id);

/** Licences a gang holds, in sorted order. */
export const licenceIds = (gang: Pick<Gang, "licenses">): string[] => Object.keys(gang.licenses).sort();

/** Sum a gang's passive bonuses, each capped. Pure; bot models and modules add nothing here. */
export function modsFor(gang: Pick<Gang, "licenses">): Mods {
  const m: Mods = { ...NO_MODS };
  for (const id of licenceIds(gang)) {
    const def = BY_ID[id];
    if (!def?.mods) continue;
    for (const k of Object.keys(def.mods) as (keyof Mods)[]) m[k] += def.mods[k] ?? 0;
  }
  for (const k of Object.keys(RULES.modCaps) as (keyof typeof RULES.modCaps)[]) m[k] = Math.min(m[k], RULES.modCaps[k]);
  return m;
}
