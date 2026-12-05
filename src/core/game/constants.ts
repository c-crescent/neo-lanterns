import type { DistrictTrait } from "../types";

/** Every tunable number of the territory rules. Balance-tested; see docs/GDD.md. */
export const RULES = {
  // districts
  poolPoints: 1000,
  buildingsMin: 20,
  buildingsMax: 30,
  officialsMin: 3,
  officialsMax: 5,
  landmarksMin: 3,
  landmarksMax: 5,
  minAssetPoints: 5,
  // control
  controlTake: 600,
  controlHold: 500,
  // gangs
  gangsMin: 4,
  gangsMax: 6,
  wealthMin: 0.5,
  wealthMax: 1.5,
  baseCredits: 40_000,
  baseMembers: 60,
  aggressionMin: 0.1,
  aggressionMax: 0.9,
  hqPoints: 200,
  hqStartTotal: 700,
  streetMin: 0.5,
  streetMax: 0.7,
  startGarrisonRate: 0.03,
  /** At most this share of a gang's starting members goes into garrisons. */
  startGarrisonShare: 0.6,
  // economy
  salaryPerMember: 25,
  hireCost: 600,
  incomePerDistrict: 2000,
  incomePerPoint: 1,
  recruitBase: 0.3,
  recruiterYield: 0.15,
  hqRecruit: 0.9,
  // actions
  /** Credits per point to bribe an official. */
  bribeCredits: 24,
  /** Core officials cost this many times the normal bribe. */
  coreBribeMultiplier: 5,
  communityRate: 0.03,
  /** A threat costs this many members per point (all lost if it fails, none if it works). */
  threatenRate: 0.02,
  /** A threat's chance is the gang's share of the district's points, up to this. */
  threatenMaxChance: 0.9,
  /** Hops from the nearest controlled district: 0, 1, 2, 3 or more. */
  distanceMultiplier: [1, 1.33, 2, 4],
  officialBoost: 0.1,
  officialBoostCap: 0.5,
  // combat
  defenceBase: 0.04,
  hqDefenceMultiplier: 2,
  attackerLossFloor: 0.07,
  attackerLossCeil: 0.6,
  defenderLossFloor: 0.05,
  defenderLossCeil: 0.5,
  streetLossFloor: 0.02,
  streetLossCeil: 0.25,
  // winning
  coreFraction: 0.4,
  sweepFraction: 0.65,
  dayLimit: 200,
  // AI
  aiHireReserveDays: 4,
  logLimit: 200,
} as const;

/**
 * The core has no buildings: exactly these ten officials, worth 1,000 points together. `corporation`
 * entries are the seven CEOs (each gets a corporation name from `CORPORATIONS`).
 */
export const CORE_OFFICIALS: readonly { title: string; points: number; corporation?: true }[] = [
  { title: "Chairman of the City", points: 200 },
  { title: "Mayor", points: 130 },
  { title: "Police Commissioner", points: 110 },
  ...Array.from({ length: 7 }, () => ({ title: "CEO", points: 80, corporation: true as const })),
];

/** Income multiplier per controlled district. */
export const TRAIT_INCOME: Record<DistrictTrait, number> = {
  none: 1,
  clinic: 0.9,
  slums: 0.6,
  "black-market": 1.2,
  "data-hub": 1.2,
  "arms-depot": 1,
  plaza: 1.3,
  highrise: 1.5,
  industrial: 1.2,
};

/** Recruit weight per controlled district, against RULES.recruitBase members a day. */
export const TRAIT_RECRUIT: Record<DistrictTrait, number> = {
  slums: 3,
  industrial: 2,
  "black-market": 2,
  "arms-depot": 1.5,
  none: 1,
  clinic: 1,
  plaza: 0.5,
  "data-hub": 0.5,
  highrise: 0.3,
};
