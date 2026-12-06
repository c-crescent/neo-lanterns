import type { MercStats } from "../types";

/**
 * The mercenary pool. Each game draws `RULES.mercCount` of these at random (seeded), like gangs.
 * Edit freely: add, remove or retune. Stats run 1 to 10 (see `MercStats` for what each does).
 * Each has a short `description` shown in the mercenary list. Keep at least `RULES.mercCount` entries and unique names.
 */
export const MERC_TEMPLATES: readonly { name: string; description: string; stats: MercStats }[] = [
  {
    name: "Ghost_exe",
    description: "A rogue combat AI wired into a rented chassis. Never tires, never negotiates.",
    stats: { pow: 9, cha: 3, int: 4, tec: 3, ste: 5 },
  },
  {
    name: "Nova",
    description: "Former corporate courier who learned every back alley by running from the people she robbed.",
    stats: { pow: 4, cha: 3, int: 6, tec: 5, ste: 10 },
  },
  {
    name: "Sawtooth",
    description: "Smiles with chrome teeth and sells you your own contract before you finish reading it.",
    stats: { pow: 3, cha: 10, int: 6, tec: 2, ste: 4 },
  },
  {
    name: "Kiwi Wannabe",
    description: "Netrunner kid with a stolen deck and a reputation for cracking systems out of boredom.",
    stats: { pow: 3, cha: 2, int: 8, tec: 10, ste: 6 },
  },
  {
    name: "Old Man Qiu",
    description: "Retired fixer. Remembers every grudge in the city and which of them still pay.",
    stats: { pow: 6, cha: 5, int: 9, tec: 4, ste: 5 },
  },
  {
    name: "Tao the Bulldozer",
    description: "Dock-yard enforcer with hydraulic arms. Subtle is not a word he knows.",
    stats: { pow: 10, cha: 2, int: 2, tec: 3, ste: 2 },
  },
  {
    name: "Qua Loa",
    description: "Silk-voiced negotiator who has talked three gangs out of wars, and two into them.",
    stats: { pow: 5, cha: 8, int: 5, tec: 3, ste: 7 },
  },
  {
    name: "Loosewire",
    description: "Twitchy tech with half his nerves replaced. His gadgets work. Mostly.",
    stats: { pow: 4, cha: 3, int: 7, tec: 9, ste: 5 },
  },
  {
    name: "Sister Mercy",
    description: "Ex-clinic nun turned bodyguard. Heals the ones she likes and breaks the rest.",
    stats: { pow: 7, cha: 7, int: 4, tec: 2, ste: 4 },
  },
  {
    name: "One-Eyed Kryztof",
    description: "Smuggler with a prosthetic eye that sees through walls, and a debt to everyone.",
    stats: { pow: 3, cha: 6, int: 8, tec: 7, ste: 5 },
  },
  {
    name: "Night Heron",
    description: "Rooftop assassin. You will not see her, only the empty room afterwards.",
    stats: { pow: 5, cha: 2, int: 5, tec: 4, ste: 9 },
  },
  {
    name: "Iron Lung Fang",
    description: "Pit fighter with reinforced ribs and a cough that scares people more than his fists.",
    stats: { pow: 8, cha: 4, int: 3, tec: 5, ste: 3 },
  },
  {
    name: "Anima-Shion",
    description: "A synthetic strategist who plays the city like a board and the gangs like pieces.",
    stats: { pow: 3, cha: 5, int: 10, tec: 8, ste: 6 },
  },
  {
    name: "Captive Sun",
    description: "Charismatic cult defector. Crowds follow him; nobody is sure he wants them to.",
    stats: { pow: 7, cha: 9, int: 3, tec: 2, ste: 2 },
  },
  {
    name: "Naginata",
    description: "Blade-armed saboteur who cuts power lines and alarms before the first shot is fired.",
    stats: { pow: 4, cha: 4, int: 6, tec: 10, ste: 4 },
  },
  {
    name: "Min Jin-Min",
    description: "Disciplined ex-military operator. Takes the job, does the job, vanishes.",
    stats: { pow: 8, cha: 3, int: 6, tec: 4, ste: 7 },
  },
];
