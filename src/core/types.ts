export type DistrictId = string;

export interface District {
  id: DistrictId;
  name: string;
  x: number; // map position, 0..1
  y: number;
  neighbors: DistrictId[];
  /** Cell polygon in unit coordinates (Voronoi cell, or the circle for the centre); the source of `neighbors`. */
  cell: [number, number][];
  trait: DistrictTrait;
  /** Set only on the city centre: its `cell` is a circle of this radius (unit coordinates) around (x, y). */
  circle?: number;
}

export type DistrictTrait =
  | "none"
  | "black-market"
  | "data-hub"
  | "clinic"
  | "arms-depot"
  | "slums"
  | "plaza" // corporate buildings
  | "highrise" // wealthy elites
  | "industrial";

/** A generated city: just its seed and districts. Same seed + options => identical world. */
export interface World {
  seed: string;
  districts: Record<DistrictId, District>;
}
