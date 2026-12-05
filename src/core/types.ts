import type { RngState } from "./rng/rng";

export type FactionId = string;
export type DistrictId = string;
export type MercId = string;

export interface District {
  id: DistrictId;
  name: string;
  x: number; // map position, 0..1
  y: number;
  neighbors: DistrictId[];
  /** Voronoi cell polygon in unit coordinates; the source of `neighbors`. */
  cell: [number, number][];
  owner: FactionId | null;
  /** Influence per faction, 0..100. Owner = highest influence above threshold. */
  influence: Record<FactionId, number>;
  income: number;
  trait: DistrictTrait;
}

export type DistrictTrait = "none" | "black-market" | "data-hub" | "clinic" | "arms-depot" | "slums";

export interface Faction {
  id: FactionId;
  name: string;
  color: string;
  ethos: "corporate" | "street" | "zealot" | "syndicate";
  aggression: number; // 0..1
  credits: number;
  isPlayer: boolean;
}

export interface Merc {
  id: MercId;
  handle: string;
  rarity: "common" | "rare" | "legendary";
  stats: { combat: number; tech: number; cunning: number };
  traits: string[];
  employer: FactionId | null;
  loyalty: number; // 0..100
  fee: number;
  location: DistrictId | null;
}

export interface GameEvent {
  turn: number;
  text: string;
}

export interface GameState {
  seed: string;
  turn: number;
  rng: RngState; // sim stream state, so saves resume deterministically
  districts: Record<DistrictId, District>;
  factions: Record<FactionId, Faction>;
  /** Symmetric reputation matrix, -100..100. Key: "a|b" with a<b. */
  relations: Record<string, number>;
  mercs: Record<MercId, Merc>;
  log: GameEvent[];
}
