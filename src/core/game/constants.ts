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
  // mercenaries
  mercCount: 8,
  /** Strength per POW point: a POW 8 merc fights like 80 members. */
  mercStrengthPerPow: 10,
  /** Per INT point: +3% strength, and a 3% cheaper bribe. */
  mercIntBonus: 0.03,
  /** Credits a merc's CHA is worth as a bribe offer, per point. */
  mercBribePerCha: 4000,
  /** Per CHA point: added chance for a threat. */
  mercThreatenPerCha: 0.04,
  /** Members of a garrison knocked out per TEC point before an assault. */
  mercTecKill: 2,
  /** Injury chance: base minus a STE discount, for a failed and for a successful task. */
  mercInjuryFail: 0.6,
  mercInjuryFailSte: 0.05,
  mercInjuryWin: 0.2,
  mercInjuryWinSte: 0.02,
  mercInjuryDays: 3,
  /** Lowest bid: per POW point, and per point of every other stat. */
  mercFloorPow: 1500,
  mercFloorOther: 250,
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
  /** Core path: the core plus this many other districts. */
  coreOthers: 5,
  /** Sweep path: this many districts outside the core. */
  sweepDistricts: 11,
  dayLimit: 200,
  // reputation
  /** Each gang starts with a regard for every other gang, drawn from this range. */
  relationStartMin: 20,
  relationStartMax: 30,
  relationMax: 100,
  /** Regard lost by the gang whose asset was targeted, per order aimed at it (a merc's job counts for its employer). */
  relationPenalty: { attack: 5, coup: 5, threaten: 3, bribe: 2 },
  // negotiation
  truceDays: 7,
  /** Days a gang that refused a truce will not hear the asker. */
  truceCooldownDays: 3,
  /** Truce chance: base + regardWeight x regard (0..1) + shareWeight x your share of the city's points, clamped. */
  truceBase: 0.05,
  truceRegardWeight: 0.6,
  truceShareWeight: 0.8,
  truceMinChance: 0.05,
  truceMaxChance: 0.95,
  /** Regard both gangs gain when a truce runs its course. */
  truceKeptBonus: 15,
  /** Regard the victim loses for the gang that breaks a truce (instead of the usual penalty). */
  truceBreakPenalty: 30,
  /** A lender spares this share of its free members at regard 0 and at regard 100. */
  loanShareLow: 0.1,
  loanShareHigh: 0.5,
  /** Deposit per member, in hire costs, at regard 0 and at regard 100. */
  loanDepositLow: 3,
  loanDepositHigh: 1,
  loanReturnBonus: 8,
  loanDefaultPenalty: 15,
  /** AI: daily chance (x aggression x how little it likes them) that a truced gang strikes. */
  aiBetrayRate: 0.1,
  // CEO loans
  /** A CEO lends this many credits per point of the seat (an 80-point CEO lends 20,000). */
  ceoLoanPerPoint: 250,
  /** Share of what is owed that comes due as interest. */
  ceoLoanInterest: 0.05,
  /** Days between interest payments. */
  ceoLoanInterval: 7,
  // savings
  /** Every `savingsInterval` days a gang earns this share of the credits it still holds after salaries... */
  savingsInterest: 0.05,
  /** ...on at most this many credits, so hoarding pays but cannot run away. Stays below the CEO loan rate: no free money. */
  savingsCap: 150_000,
  savingsInterval: 1,
  /** Only credits above this earn interest, so a thin purse earns nothing. */
  savingsFloor: 50_000,
  // AI
  aiHireReserveDays: 4,
  /** Cautious gangs keep a cushion this many times bigger (x patience) until they have a great advantage. */
  aiHoard: 3,
  /** The savings a gang with patience 0.9 (the most cautious) keeps to earn interest; scales down to nothing at patience 0.5. */
  /** A gang with a full bank fights with this drive (0..1)... */
  aiFlushFrom: 80,
  aiFlushDrive: 0.9,
  /** ...and keeps this share of the bank earning interest, spending the rest. */
  aiFlushKeep: 0.6,
  aiSavingsTarget: 90_000,
  /** Power (members + credits in hires) a gang needs over the strongest rival to strike: 1 + patience x this. */
  aiAdvantageGate: 1.2,
  /** Daily chance (x patience) to ask a gang for a truce, to stall for time. */
  aiTruceAsk: 0.5,
  /** Garrison posture per point of an asset: base + patience x this. */
  /** War weariness: from this day, over this many days, a gang's appetite falls by up to `aiWeariness`. */
  aiWearyFrom: 30,
  aiWearyDays: 50,
  aiWeariness: 1,
  /** From this day, over this many days, a patient gang's advantage gate falls to 1 (it strikes as soon as it leads). */
  aiRipeFrom: 55,
  aiRipeDays: 30,
  /** A gang holding the core and within this many districts of the core win is ganged up on, its assets worth this much more as targets. */
  aiRunawayGap: 4,
  aiRunawayFocus: 3,
  /** A hothead's advantage gate rises by up to this (x aggression) as weariness sets in. */
  aiFatigue: 0.3,
  /** Points a patient gang wants in a district (x patience) before it buys officials there. */
  aiFootholdPoints: 150,
  /** How much of its garrison posture a weary hothead drops (x aggression x weariness). */
  aiLax: 0.9,
  aiPosture: 0.3,
  // upgrades (the catalog is in upgrades.ts)
  /** Days between licence fees. A fee that cannot be paid lapses the licence. */
  licenceFeeInterval: 7,
  /** Holding a corporation's CEO seat takes this share off its licence prices and fees (it does not stack). */
  ceoLicenceDiscount: 0.25,
  /** Ceiling for each summed bonus. */
  modCaps: { strength: 0.5, defence: 0.5, casualty: 0.5, distance: 0.5, bribe: 0.3, recruits: 0.5, threat: 0.3, knock: 15 },
  // war bots
  /** A gang may own this many bots per district it controls. The cap blocks new builds; it never scraps a bot. */
  botsPerDistrict: 3,
  /** Bots one gang may order per day. */
  botBatchMax: 3,
  /** Members that must be committed per bot sent on an order, and the most bots on a garrison per member stationed there. */
  botPilots: 1,
  /** Module slots per bot. */
  botSlots: 2,
  // AI upgrades
  /** From this day an AI gang spends spare credits on licences and bots. */
  aiUpgradeFrom: 8,
  /** The share of spare credits it may spend on upgrades a day: base, plus this x patience. */
  aiUpgradeShare: 0.25,
  aiUpgradePatience: 0.35,
  /** A patient gang also spends this share (x patience) of the credits it holds above a few days' pay on upgrades each day. */
  aiUpgradeStash: 0.6,
  /** A gang keeps this many days of its daily deficit (pay and fees above income) in reserve, x patience. */
  aiDeficitDays: 20,
  /** From the ripening day, a gang whose credits cover fewer than this many days of its deficit stops waiting and strikes. */
  aiDesperateDays: 30,
  /** Weekly fees may take at most this share of a week's income. */
  aiFeeShare: 0.4,
  // AI late game: patient gangs (patience above 0.5) mobilise
  /** From this day a patient gang mobilises: it strikes, and spends and fights with everything it saved up. */
  aiMobiliseFrom: 80,
  /** Mobilised, it may bid on this many mercs a day, buy this many licences a day and hire this many times as many members. */
  aiMobiliseMercs: 3,
  aiMobiliseLicences: 3,
  aiMobiliseHire: 2,
  /** Mobilised, it keeps this share of its garrison posture, freeing the rest to fight. */
  aiMobilisePosture: 0.4,
  logLimit: 200,
  // heat and the SHPD (docs/GDD.md, "Heat and the SHPD"). Nothing reads these yet: phase 0.
  heat: {
    /** The SHPD notices nothing before this day: no heat is gained, so no warrants, raids or lockdowns. */
    startDay: 20,
    /** A gang's total heat (the sum over its districts) is capped here. */
    max: 100,
    /** Total heat at which each tier starts. A gang drops back a tier only `tierHysteresis` below its threshold. */
    tiers: { watched: 25, hunted: 50, crackdown: 75, lockdown: 100 },
    tierHysteresis: 5,
    /** Base heat gained in the target's district, before policing and mercs' stealth. */
    gain: {
      attack: 3,
      coup: 4,
      threaten: 1.5,
      /** Only a bribe aimed at a held official. */
      bribe: 1,
      community: 0.5,
      /** Per member lost in a fight, both sides, charged to the aggressor. */
      perCasualty: 0.125,
      /** Per war bot sent or defending in a fight. */
      perBot: 0.5,
      /** Per member knocked out by grenades or a merc's TEC before an assault. */
      perKnock: 0.1,
      /** A raid repelled by the garrison. */
      copFight: 2.5,
    },
    /** A merc job is quieter by this much per STE point. */
    mercStealth: 0.08,
    /** Daily cooling per district: a flat amount plus this share of what is left. */
    decayFlat: 1,
    decayShare: 0.04,
    /** Extra cooling for a gang that ordered no attack, coup, threat or bribe of a held official that day. */
    quietBonus: 2,
    // policing: a district's presence blends `TRAIT_POLICING`, plus this per police station nobody holds
    precinctPresence: 0.25,
    /** Heat gained in a district is multiplied by this while the gang holds one of its police stations. */
    compromisedPrecinct: 0.5,
    // payoff and settling a warrant
    payoff: { perPoint: 200, scale: 50, dailyCap: 25 },
    settle: { perStrength: 150, relief: 5 },
    // warrants and raids
    /** Warrants a day by tier: the chance of one at Hunted, then whole numbers. */
    warrants: { hunted: 0.5, crackdown: 1, lockdown: 2 },
    /** Raid strength before heat share, policing and escalation. */
    raidBase: { hunted: 30, crackdown: 60, lockdown: 90 },
    /** A warrant is never weaker than this share of the target's points. */
    raidMinPerPoint: 0.05,
    /** The SHPD leaves a gang's HQ alone below this tier. */
    hqFromTier: "crackdown",
    /** Share of the garrison jailed in a successful raid, and the fine per point of the asset. */
    arrestRate: 0.5,
    finePerPoint: 20,
    /** Heat taken off the district after a successful raid. */
    raidRelief: 20,
    /** After a raid is repelled the next raids on that gang are stronger by this much for this many days. */
    escalationMultiplier: 1.5,
    escalationDays: 3,
    /** Watched and above: recruits fall this much in a district where the gang's heat is at least the Watched threshold. */
    harassment: 0.15,
    lockdown: {
      /**
       * Off switch. SHIPPED OFF: balance runs showed lockdown lifts aggressive gangs late and hurts cautious ones,
       * so it broke the intended early-aggressive / late-cautious curve. The rules and UI stay; to be rethought.
       */
      enabled: false,
      days: 3,
      /** The district's heat after the lockdown ends. */
      resetHeat: 60,
    },
    // AI: a gang tolerates this much total heat, base + aggression x this. Above it, and not striking, it lies
    // low (no attacks, coups or threats). Once it is this far over, it pays the SHPD to bring the total down to
    // `aiPayoffTarget` x its tolerance.
    aiTolerance: 40,
    aiToleranceAggression: 40,
    aiPayoffMargin: 10,
    aiPayoffTarget: 0.8,
  },
} as const;

export const SHPD_NAME = "Shanghai Police Department";
export const SHPD_SHORT = "SHPD";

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

/**
 * Income multiplier per trait. A district blends its traits by weight. Traits are balanced as a set: each
 * is worth about the same in ¥$ a day (2000 x income + 180 x recruit weight, about 2200 to 2550), so
 * high income trades against recruiting. `core` is the plain baseline.
 */
export const TRAIT_INCOME: Record<DistrictTrait, number> = {
  core: 1,
  slums: 0.85,
  campus: 0.9,
  "old-quarter": 1,
  industrial: 1,
  clinic: 1.1,
  "data-hub": 1.1,
  "arms-depot": 1.1,
  docks: 1.15,
  "black-market": 1.15,
  civic: 1.15,
  plaza: 1.2,
  "neon-strip": 1.2,
  highrise: 1.25,
};

/** Recruit weight per trait, against RULES.recruitBase members a day. Blended by weight like income. */
export const TRAIT_RECRUIT: Record<DistrictTrait, number> = {
  core: 1,
  slums: 3,
  campus: 2.5,
  industrial: 2,
  "old-quarter": 1.5,
  "arms-depot": 1.5,
  "black-market": 1.2,
  clinic: 1,
  docks: 1,
  "data-hub": 0.8,
  "neon-strip": 0.8,
  plaza: 0.5,
  civic: 0.5,
  highrise: 0.3,
};

/**
 * How closely the SHPD watches each trait's districts, blended by weight like income. It multiplies heat gained
 * and raid strength there. Corporate and civic districts are watched; slums and black markets are not.
 */
export const TRAIT_POLICING: Record<DistrictTrait, number> = {
  core: 1.5,
  civic: 1.5,
  highrise: 1.4,
  plaza: 1.3,
  "data-hub": 1.2,
  "neon-strip": 1.2,
  "old-quarter": 1,
  campus: 1,
  clinic: 1,
  "arms-depot": 0.9,
  industrial: 0.8,
  docks: 0.8,
  "black-market": 0.7,
  slums: 0.6,
};
