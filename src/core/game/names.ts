import type { DistrictTrait, TraitShare } from "../types";

// Original name tables for gangs, buildings and officials.
// Colours avoid the neutral UI's black / gold / red.
export const GANG_TEMPLATES = [
  { name: "14N", color: "#3ad6ff" },
  { name: "Golden Dragons", color: "#ff3ad0" },
  { name: "242", color: "#c6ff3a" },
  { name: "Tiandihui Society", color: "#b26bff" },
  { name: "Zhujiajiao", color: "#4a7bff" },
  { name: "K.I.A", color: "#3affb4" },
  { name: "Shanghai Collective", color: "#ff7ab8" }, // pink
  { name: "Qingbang", color: "#7a6bff" }, // indigo
  { name: "Snakehead", color: "#5cff7a" }, // light green
  { name: "Thuan Thien Boyz", color: "#8fd8ff" }, // sky
  { name: "Lotus Flowers", color: "#d9a8ff" }, // lavender
  { name: "Four Seas Gang", color: "#7affd9" }, // aqua
] as const;

export interface BuildingType {
  name: string;
  /** Supplies recruits while held. */
  recruiter?: boolean;
}

const GENERIC: BuildingType[] = [
  { name: "Noodle Stall" },
  { name: "Capsule Hotel" },
  { name: "Repair Shop" },
  { name: "Tenement" },
  { name: "Laundromat" },
  { name: "Pawn Shop" },
  { name: "Arcade" },
  { name: "Bar", recruiter: true },
  { name: "Storage Yard" },
  { name: "Relay Mast" },
];

const BY_TRAIT: Record<DistrictTrait, BuildingType[]> = {
  core: [],
  "black-market": [{ name: "Night Market" }, { name: "Contraband Locker" }, { name: "Fixer's Den" }, { name: "Courier Den", recruiter: true }],
  "data-hub": [{ name: "Server Farm" }, { name: "Net Cafe" }, { name: "Cable Exchange" }, { name: "Hacker Den", recruiter: true }],
  clinic: [{ name: "Ripperdoc Clinic" }, { name: "Pharmacy" }, { name: "Blood Bank" }],
  "arms-depot": [{ name: "Armoury" }, { name: "Firing Range" }, { name: "Munitions Store" }, { name: "Barracks", recruiter: true }],
  slums: [{ name: "Shanty Block" }, { name: "Fight Pit", recruiter: true }, { name: "Scrap Heap" }, { name: "Soup Kitchen", recruiter: true }],
  plaza: [{ name: "Corporate Office" }, { name: "Trade Hall" }, { name: "Atrium" }, { name: "Security Firm", recruiter: true }],
  highrise: [{ name: "Penthouse Tower" }, { name: "Sky Lounge" }, { name: "Private Club" }, { name: "Bodyguard Agency", recruiter: true }],
  industrial: [{ name: "Factory" }, { name: "Power Plant" }, { name: "Gym", recruiter: true }],
  docks: [{ name: "Container Terminal" }, { name: "Ferry Pier" }, { name: "Customs House" }],
  "neon-strip": [{ name: "Casino" }, { name: "Karaoke Lounge" }, { name: "Host Club", recruiter: true }],
  "old-quarter": [{ name: "Shrine" }, { name: "Tea House" }, { name: "Martial Hall", recruiter: true }],
  civic: [{ name: "Police Station" }, { name: "Courthouse" }, { name: "Tax Office" }],
  campus: [{ name: "Lecture Hall" }, { name: "Dorm Block", recruiter: true }, { name: "Library" }],
};

/**
 * Generic buildings weigh 1. A trait's buildings weigh 2 x its share x the number of traits, so a lone
 * trait gives 2 per building (as before) and a district split three ways still shows all its traits.
 */
export function buildingTypesFor(traits: readonly TraitShare[]): { item: BuildingType; weight: number }[] {
  const out = GENERIC.map((item) => ({ item, weight: 1 }));
  for (const { trait, weight } of traits)
    for (const item of BY_TRAIT[trait]) out.push({ item, weight: (2 * weight * traits.length) / 100 });
  return out;
}

export const BUILDING_ADJECTIVES = [
  "Neon",
  "Rust",
  "Chrome",
  "Ash",
  "Glass",
  "Static",
  "Iron",
  "Velvet",
  "Ember",
  "Signal",
];

export const FIRST_NAMES = [
  "Kessa",
  "Orin",
  "Mira",
  "Dax",
  "Juno",
  "Tavish",
  "Lena",
  "Ravi",
  "Sable",
  "Corin",
  "Ines",
  "Bram",
  "Yuki",
  "Odessa",
  "Teo",
  "Nadia",
  "Wren",
  "Hale",
  "Petra",
  "Soren",
  "Anika",
  "Lucan",
  "Mei",
  "Gideon",
  "Zara",
  "Emil",
  "Ilse",
  "Marek",
  "Thea",
  "Vik",
];

export const LAST_NAMES = [
  "Vance",
  "Tal",
  "Okafor",
  "Lindqvist",
  "Marlowe",
  "Sato",
  "Quill",
  "Brandt",
  "Reyes",
  "Volkov",
  "Adeyemi",
  "Castellan",
  "Frost",
  "Ng",
  "Halloran",
  "Ito",
  "Moreau",
  "Strand",
  "Pryce",
  "Danvers",
  "Kowal",
  "Iyer",
  "Rennick",
  "Sorrel",
  "Tanaka",
  "Voss",
  "Whitlock",
  "Yang",
  "Zeller",
  "Hartigan",
];

/** A random full name; avoids `avoid` when it can (a coup installs somebody different). */
export function personName(rng: { pick<T>(items: readonly T[]): T }, avoid: ReadonlySet<string> = new Set()): string {
  let name = "";
  for (let i = 0; i < 50; i++) {
    name = `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`;
    if (!avoid.has(name)) break;
  }
  return name;
}

export const OFFICIAL_TITLES = [
  "Councillor",
  "Police Chief",
  "Inspector",
  "Magistrate",
  "Port Warden",
  "Licensing Clerk",
  "Tax Assessor",
  "Fire Marshal",
];

/** Corporations whose CEOs sit in the core (seven are drawn per game). */
export const CORPORATIONS = [
  "OpChem",
  "Yokohama Helix",
  "Kairo Prosthetics",
  "Kestrel",
  "Vantablack",
  "Sunrise Arms",
  "Wu Aerospace",
];
