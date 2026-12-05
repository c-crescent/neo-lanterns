import type { DistrictTrait } from "../types";

// Original name tables for gangs, buildings and officials.
// Colours avoid the neutral UI's black / gold / red.
export const GANG_TEMPLATES = [
  { name: "Halcyon Dynamics", color: "#3ad6ff" },
  { name: "The Gutter Saints", color: "#ff3ad0" },
  { name: "Order of the Lattice", color: "#c6ff3a" },
  { name: "Null Choir", color: "#b26bff" },
  { name: "Tidewater Syndicate", color: "#4a7bff" },
  { name: "Jade Ledger", color: "#3affb4" },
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
  none: [],
  "black-market": [{ name: "Night Market" }, { name: "Smuggler's Dock" }, { name: "Fixer's Den" }],
  "data-hub": [{ name: "Server Farm" }, { name: "Net Cafe" }, { name: "Cable Exchange" }],
  clinic: [{ name: "Ripperdoc Clinic" }, { name: "Pharmacy" }, { name: "Blood Bank" }],
  "arms-depot": [{ name: "Armoury" }, { name: "Firing Range" }, { name: "Munitions Store" }],
  slums: [{ name: "Shanty Block" }, { name: "Fight Pit", recruiter: true }, { name: "Scrap Heap" }],
  plaza: [{ name: "Corporate Office" }, { name: "Trade Hall" }, { name: "Atrium" }],
  highrise: [{ name: "Penthouse Tower" }, { name: "Sky Lounge" }, { name: "Private Club" }],
  industrial: [{ name: "Factory" }, { name: "Power Plant" }, { name: "Gym", recruiter: true }],
};

/** Trait buildings are twice as likely as generic ones. */
export function buildingTypesFor(trait: DistrictTrait): { item: BuildingType; weight: number }[] {
  return [...GENERIC.map((item) => ({ item, weight: 1 })), ...BY_TRAIT[trait].map((item) => ({ item, weight: 2 }))];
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
