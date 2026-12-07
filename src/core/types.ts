import type { RngState } from "./rng/rng";

export type DistrictId = string;

export interface District {
  id: DistrictId;
  name: string;
  x: number; // map position, 0..1
  y: number;
  neighbors: DistrictId[];
  /** Cell polygon in unit coordinates (Voronoi cell, or the circle for the centre); the source of `neighbors`. */
  cell: [number, number][];
  /** 1 to 3 traits, strongest first. Weights are whole percents and add up to 100. */
  traits: TraitShare[];
  /** Set only on the city centre: its `cell` is a circle of this radius (unit coordinates) around (x, y). */
  circle?: number;
}

export interface TraitShare {
  trait: DistrictTrait;
  /** Whole percent of the district this trait makes up. */
  weight: number;
}

export type DistrictTrait =
  | "core" // the city centre only; no effects
  | "black-market"
  | "data-hub"
  | "clinic"
  | "arms-depot"
  | "slums"
  | "plaza" // corporate buildings
  | "highrise" // wealthy elites
  | "industrial"
  | "docks" // ports and freight
  | "neon-strip" // nightlife
  | "old-quarter" // heritage lanes and martial schools
  | "civic" // police, courts, tax
  | "campus"; // students

/** A generated city: just its seed and districts. Same seed + options => identical world. */
export interface World {
  seed: string;
  districts: Record<DistrictId, District>;
}

// ---- The game on top of the world: gangs, assets, influence.

export type GangId = string;
export type AssetId = string;
export type AssetKind = "building" | "official";

/** One of the 20 to 30 buildings or 3 to 5 officials in a district. A district's assets always add up to 1,000 points. */
export interface Asset {
  id: AssetId;
  district: DistrictId;
  kind: AssetKind;
  name: string;
  points: number;
  /** The gang that holds it, or null for the street. */
  holder: GangId | null;
  /** Members stationed on it (only while a gang holds it). */
  garrison: number;
  /** A gang's headquarters building (worth 200 points). */
  hq: boolean;
  /** Supplies a few recruits a day while held. */
  recruiter: boolean;
  /** A police station: it adds to the SHPD's presence in its district, unless a gang holds it (see `RULES.heat`). */
  precinct: boolean;
  /** Officials only: the office (`name` is "<title> <person>"). */
  title?: string;
  /** Officials only: credits the current holder paid for it. A rival must offer more to sway it. */
  loyalty: number;
}

export type MercId = string;
export interface MercStats {
  /** Power: strength in attacks, coups and community work. */
  pow: number;
  /** Charisma: the offer of a bribe, and the odds of a threat. */
  cha: number;
  /** Intelligence: reads weak points; strength bonus, cheaper bribes. */
  int: number;
  /** Technical: sabotages a target's garrison before an assault. */
  tec: number;
  /** Stealth: fewer injuries. */
  ste: number;
}

/** A mercenary: hired for one day at a time by sealed bid, never recruited. */
export interface Merc {
  id: MercId;
  name: string;
  /** A line of flavour, shown beside the stats. */
  description: string;
  stats: MercStats;
  /** The gang that won the bid and has the merc on the current day; null while on the market. */
  employer: GangId | null;
  /** First day the merc can work again (1 = never hurt). */
  injuredUntil: number;
}

export type MercOrder = "community" | "attack" | "coup" | "threaten" | "bribe";

export interface Gang {
  id: GangId;
  name: string;
  /** Canon leader's name (empty when none is set). Display only. */
  leader: string;
  /** Faction hue. Black / gold / red is reserved for the neutral UI. */
  color: string;
  /** 0..1: how readily the AI attacks. */
  aggression: number;
  /** 0.5 (poor, many members) to 1.5 (rich, few members). */
  wealth: number;
  /** Headquarters district. */
  hq: DistrictId;
  credits: number;
  /** Members not stationed anywhere. */
  free: number;
  /** Fractional recruits carried over to the next day. */
  carry: number;
  /** Members hired today, free from tomorrow. */
  pendingHire: number;
  /** Upgrade licences held: upgrade id to the day its next fee falls due. */
  licenses: Record<UpgradeId, number>;
  alive: boolean;
  eliminatedOnDay: number | null;
}

export type UpgradeId = string;
export type WarBotId = string;

/** A war bot: bought with credits, garrisoned on an asset next to at least one ganger, or sent along with members. */
export interface WarBot {
  id: WarBotId;
  owner: GangId;
  /** The model's upgrade id. */
  model: UpgradeId;
  /** Installed modules (at most `RULES.botSlots`). */
  modules: UpgradeId[];
  /** The asset it is stationed on. Null only inside a day's resolution, while it is out on an order. */
  asset: AssetId | null;
}

/** What a gang can queue for the day. `members` is the strength committed (hire: members to buy). */
export type QueuedAction =
  | { kind: "community" | "attack" | "coup"; asset: AssetId; members: number; bots?: WarBotId[] }
  | { kind: "threaten" | "reinforce"; asset: AssetId; members: number }
  /** Buy a licence for an upgrade. `credits` is the price (see `licencePrice`), reserved now; it takes effect tomorrow. */
  | { kind: "license"; upgrade: UpgradeId; credits: number }
  /** Build a war bot into the garrison of an asset you hold. `credits` is the model's cost; the bot arrives tomorrow. */
  | { kind: "build-bot"; model: UpgradeId; asset: AssetId; credits: number }
  /** Install a licensed module on a bot. `credits` is the module's cost. */
  | { kind: "refit-bot"; bot: WarBotId; module: UpgradeId; credits: number }
  /** Move a bot to another asset you hold. */
  | { kind: "move-bot"; bot: WarBotId; to: AssetId }
  /** Pay the SHPD to drop one of your warrants. `credits` is the price (see `settlePrice`), reserved now. */
  | { kind: "settle"; warrant: WarrantId; credits: number }
  /** Pay the SHPD to take `heat` points off your heat in a district (see `payoffPrice`); the credits are reserved now. */
  | { kind: "payoff"; district: DistrictId; heat: number; credits: number }
  /** Officials only: `credits` is the offer. The highest offer wins; a held official needs more than its loyalty. */
  | { kind: "bribe"; asset: AssetId; credits: number }
  /** Sealed bid for a merc's service tomorrow. The credits are reserved; the highest bid wins, the rest are refunded. */
  | { kind: "bid"; merc: MercId; credits: number }
  /** Send a hired merc, alone, on one order (no members or credits needed). */
  | { kind: "deploy"; merc: MercId; order: MercOrder; asset: AssetId }
  /** Take members off a garrison (at least 1 stays); they rejoin the free pool at the start of the day. */
  | { kind: "reduce"; asset: AssetId; members: number }
  | { kind: "withdraw"; asset: AssetId }
  /** Ask a CEO you hold for a loan from their corporation. The sum is fixed by `ceoLoanFor`; it arrives today. */
  | { kind: "ceo-loan"; asset: AssetId }
  /** Pay a CEO loan back in full. `credits` is the whole debt, reserved now. */
  | { kind: "ceo-repay"; asset: AssetId; credits: number }
  | { kind: "hire"; members: number }
  /** Ask a gang for a truce. Reserves nothing; the answer comes at the end of the day. */
  | { kind: "truce"; with: GangId }
  /** Borrow members from a gang you are truced with. `credits` is the deposit, reserved now (see `loanTerms`). */
  | { kind: "borrow"; from: GangId; members: number; credits: number }
  /** Give a loan's members back early: deposit refunded, the lender thinks better of you. */
  | { kind: "return"; loan: LoanId }
  /** Keep a loan's members: the lender keeps the deposit and thinks worse of you. */
  | { kind: "forfeit"; loan: LoanId };

/**
 * A truce: neither gang attacks the other on days `from` to `until` (inclusive). Targeting the partner
 * breaks it. `a` asked, `b` agreed.
 */
export interface Truce {
  a: GangId;
  b: GangId;
  from: number;
  until: number;
}

export type LoanId = string;

/** A loan from a CEO's corporation. Interest is due every week; the debt must be repaid in full. One per CEO. */
export interface CeoLoan {
  /** The CEO the loan came from. */
  asset: AssetId;
  borrower: GangId;
  /** What is owed now (unpaid interest is added to it). */
  owed: number;
  /** Day the next interest payment falls due. */
  nextDue: number;
}

/** Members on loan to a gang for the length of a truce. The deposit is held until they are returned. */
export interface Loan {
  id: LoanId;
  lender: GangId;
  borrower: GangId;
  members: number;
  deposit: number;
  /** Day the loan ends: the last day of its truce. */
  until: number;
}

/** How hard the SHPD is leaning on a gang, from its total heat. See `heatTier` in `shpd.ts`. */
export type HeatTier = "quiet" | "watched" | "hunted" | "crackdown" | "lockdown";

/** A raid the SHPD has announced: it is carried out tomorrow, with the strength fixed now. Public. */
export interface Warrant {
  id: WarrantId;
  gang: GangId;
  /** A building the gang held when the warrant was issued. */
  asset: AssetId;
  /** The raid's strength, fixed when the warrant is issued. */
  strength: number;
  issuedDay: number;
}

export type WarrantId = string;

/** A district sealed against a gang: no income, no recruits and no orders from or into it, until `until`. */
export interface Lockdown {
  district: DistrictId;
  gang: GangId;
  /** Last day of the lockdown (inclusive). */
  until: number;
}

/**
 * The Shanghai Police Department. It is not a gang: it is never in `gangs`, `relations`, `truces` or `control`,
 * holds no assets, and has no members or credits. This is only its paperwork.
 */
export interface Shpd {
  /** Warrants issued today, carried out tomorrow. */
  warrants: Warrant[];
  /** Gangs that beat a raid: until the given day, the SHPD's next raids on them hit harder. */
  escalation: Record<GangId, { until: number }>;
  lockdowns: Lockdown[];
  /** Each living gang's tier, remembered so tier changes can have hysteresis. Missing means Quiet. */
  tiers: Record<GangId, HeatTier>;
  /** Next warrant number, so ids never repeat. */
  nextWarrant: number;
}

export interface GameEvent {
  day: number;
  text: string;
  gang?: GangId;
}

export type WinPath = "core" | "sweep" | "last-standing" | "day-limit";

export type GameStatus =
  | { kind: "picking" } // gangs are generated, the player has not chosen one yet
  | { kind: "playing" }
  | { kind: "over"; winner: GangId | null; path: WinPath | "player-eliminated" };

export interface GameState {
  seed: string;
  world: World;
  /** Current day, starting at 1. */
  day: number;
  assets: Record<AssetId, Asset>;
  mercs: Record<MercId, Merc>;
  warbots: Record<WarBotId, WarBot>;
  /** Next war bot number, so ids never repeat. */
  nextWarBot: number;
  gangs: Record<GangId, Gang>;
  /** `relations[a][b]`: how gang `a` regards gang `b`, 0 to 100. Not mirrored. It drops when `b` targets `a`'s assets. */
  relations: Record<GangId, Record<GangId, number>>;
  /** Truces in force or about to start. */
  truces: Truce[];
  loans: Loan[];
  /** Loans from CEOs' corporations, at most one per CEO. */
  ceoLoans: CeoLoan[];
  /** `refusedUntil[target][asker]`: the first day `asker` may propose a truce to `target` again. */
  refusedUntil: Record<GangId, Record<GangId, number>>;
  /** The gang that controls each district, or null. */
  control: Record<DistrictId, GangId | null>;
  /** `heat[gang][district]`: how much the SHPD has noticed that gang there. Sparse: a missing district is 0. */
  heat: Record<GangId, Record<DistrictId, number>>;
  /** The police: warrants, escalation and lockdowns. */
  shpd: Shpd;
  player: GangId | null;
  /** The player's queued actions for today. Their members and credits are already reserved. */
  queue: QueuedAction[];
  rng: RngState;
  log: GameEvent[];
  status: GameStatus;
}
