import type { MercStats } from "../types";

/**
 * The mercenary pool. Each game draws `RULES.mercCount` of these at random (seeded), like gangs.
 * Edit freely: add, remove or retune. Stats run 1 to 10 (see `MercStats` for what each does).
 * Each has a short `description` shown in the mercenary list. Keep at least `RULES.mercCount` entries and unique names.
 */
export const MERC_TEMPLATES: readonly { name: string; description: string; stats: MercStats }[] = [
  {
    name: "Ghost_exe",
    description: "A ghost in the machines.",
    stats: { pow: 1, cha: 1, int: 8, tec: 9, ste: 8 },
  },
  {
    name: "Nova",
    description: "Veteran sniper. Not that kind of veteran, not that kind of sniper.",
    stats: { pow: 8, cha: 1, int: 5, tec: 3, ste: 10 },
  },
  {
    name: "Sawtooth",
    description: "They say his teeth moves when he talks.",
    stats: { pow: 15, cha: 3, int: 3, tec: 3, ste: 3 },
  },
  {
    name: "Kiwi Wannabe",
    description: "They had a word for this kind of kid back in the day: LARP.",
    stats: { pow: 1, cha: 3, int: 8, tec: 10, ste: 4 },
  },
  {
    name: "Old Man Qiu",
    description: "The retirement life is for him: smokes, beers, and shooting gangbangers.",
    stats: { pow: 7, cha: 5, int: 9, tec: 5, ste: 1 },
  },
  {
    name: "Tao the Bulldozer",
    description: "An ex-Vantablack enforcer. Maybe he still is.",
    stats: { pow: 12, cha: 1, int: 7, tec: 6, ste: 1 },
  },
  {
    name: "Qua Loa",
    description: "Silk-voiced negotiator who is just likely to talk you out of wars as in to them.",
    stats: { pow: 2, cha: 11, int: 5, tec: 2, ste: 6 },
  },
  {
    name: "Loosewire",
    description: "WHY ARE YOU LOOKG AT ME FUNNY?",
    stats: { pow: 12, cha: 1, int: 1, tec: 12, ste: 1 },
  },
  {
    name: "Sister Mercy",
    description: "Do you think it's cruel to put down an animal with a broken limb? What about two? Three?",
    stats: { pow: 4, cha: 7, int: 9, tec: 3, ste: 4 },
  },
  {
    name: "One-Eyed Kryztof",
    description: "Always has an eye on you.",
    stats: { pow: 7, cha: 2, int: 6, tec: 7, ste: 5 },
  },
  {
    name: "Night Heron",
    description: "Takes a lot of work for such a beauty to remain anonymous.",
    stats: { pow: 5, cha: 7, int: 5, tec: 1, ste: 9 },
  },
  {
    name: "Iron Lung Fang",
    description: "On the high seas he hunted whales. Now, he hunts easier targets.",
    stats: { pow: 12, cha: 4, int: 5, tec: 3, ste: 2 },
  },
  {
    name: "Anima-Shion",
    description: "...",
    stats: { pow: 1, cha: 1, int: 10, tec: 20, ste: 1 },
  },
  {
    name: "Captive Sun",
    description: "A merc with rare courtesy to look you in the eyes before zeroing you.",
    stats: { pow: 6, cha: 5, int: 6, tec: 6, ste: 5 },
  },
  {
    name: "Naginata",
    description: "His body is a weapon, and so is his sword.",
    stats: { pow: 10, cha: 2, int: 3, tec: 4, ste: 8 },
  },
  {
    name: "Long Dong Long",
    description: "You too can be like him, minus the looks, and impressive cock.",
    stats: { pow: 8, cha: 8, int: 5, tec: 4, ste: 2 },
  },
  {
    name: "UP-DAWG",
    description: "There's no law against a rogue AI trapped inside a robotic canine doing merc work. Is there?",
    stats: { pow: 1, cha: 7, int: 5, tec: 4, ste: 8 },
  },
];
