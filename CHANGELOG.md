# Neo Lanterns Changelog

All notable changes to this project are documented here.
Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.4.23-alpha] - 2026-12-06

### Changed

- Personalised mercs to be more unique.

## [0.4.2-alpha] - 2026-12-06

### Added

- Savings interest: every day each gang earns 5% on the credits it holds after salaries, counting only the part above 50,000 ¥$ and up to 150,000 ¥$ (so nothing below the floor, at most 5,000 a day). The header's Net / day includes it, and its tooltip explains it.
- Balance harness: `npm run balance -- [games] [seed-prefix]` plays bot-only games and reports endings, win rates and timing by aggression and wealth, and which orders the bots used. `npm run integrity` replays every bot plan through the player validator and checks state invariants. Both live in `test/balance/`.

### Changed

- AI gangs now use every system: truces, member loans (borrow and return or forfeit), CEO loans and repayments, mercenary bids and jobs (including threats), threats, garrison trimming and withdrawals.
- Cautious gangs save about 90,000 ¥$, keep heavy garrisons, buy officials only near their foothold, stall with truces, wait for a great advantage before attacking (the bar falls from about day 55 to 85) and go to war once their bank is full from day 80. Aggressive gangs spend nearly everything, strike early, then tire from about day 30 to 80. Any gang near winning the core is ganged up on. All the numbers are in `constants.ts`.
- Trimmed redundant tests.

## [0.4.1-alpha] - 2026-12-06

### Added

- CEO loans: a CEO you hold lends 250 ¥$ per point of the seat. Interest of 5% falls due every 7 days (what you cannot pay is added to the debt), and no new loan from that CEO until the old one is repaid in full. Each held CEO can carry its own loan.
- Mercenary pool: `src/core/game/mercs.ts` lists named mercs with set stats and a description (shown in the mercenary panel). Each game draws 8 at random.
- Split action buttons: rows with several actions roll them into one button with a dropdown.

### Changed

- The currency is now Yuan Dollar, written ¥$.
- You can no longer walk away from a CEO.
- Action buttons sit on the right of their rows; hint text beside buttons became tooltips; assets sorted by gang list street assets last.

## [0.4.0-alpha] - 2026-12-06

### Added

- Negotiations: a Negotiate button in the Regard section opens a panel where you pick any number of rivals and propose a truce or a loan of members. Proposals are queued and answered at the end of the day.
- Truce: a week without attacks, with a chance from their regard for you and your share of the city. A refusal closes the door for 3 days. Keeping the truce raises regard on both sides; breaking it costs the victim's regard heavily. AI gangs honour truces but may betray one, more likely the more aggressive they are and the less they like you.
- Borrow: under a truce a gang lends members for the rest of it for a deposit. A friendlier lender lends more and asks less. Return them (or keep them, losing the deposit) when you like; at the end of the truce they go back automatically, and a shortfall loses the deposit.

## [0.3.5-alpha] - 2026-12-06

### Changed

- Gang and corporation names replaced with new ones. The gang list has 12 entries with 12 hues, and each gang has its own map seal character.

## [0.3.4-alpha] - 2026-12-06

### Changed

- Gang headquarters may now spawn in neighbouring districts.
- Day, credits, crew (idle / whole) and net per day moved from the left column into the header. Hover the net for the take and the crew pay.
- The left column now starts with every rival's regard for you, and "Hold on the city" is pinned to its bottom.

### Added

- Reputation: every gang starts with a regard of 20 to 30 for each other gang (`GameState.relations`). A gang's regard for you drops when you attack, stage a coup against, threaten or outbid for an asset it holds. Your left column lists every rival's regard. Negotiations to raise it come next.

## [0.3.3-alpha] - 2026-12-06

### Changed

- The header no longer shows the district and gang count. The seed and the new game button moved into a cog menu next to the log button.
- The mercenaries panel button now reads "Hire" instead of "Open".
- A fresh page load now starts from a random seed instead of the fixed `neo-lanterns`. Leaving the seed field blank in the cog menu also picks a random one.

## [0.3.2-alpha] - 2026-12-05

### Changed

- The asset list's filter and sort now persist when you switch district. The filter lists every gang (also those with no influence there), and eliminated gangs are crossed out and disabled.
- The influence ranking lists every gang, including 0%, with eliminated gangs struck through and listed last.
- Win paths: the core path is now the core plus 5 other districts (6 in all), and the sweep path is 11 districts outside the core. They were 40% and 65% of the map. See `coreOthers` and `sweepDistricts` in `constants.ts`.

## [0.3.1-alpha] - 2026-12-05

### Changed

- The side columns fill the window height, and the district's asset list takes all the space left under the filter bar and scrolls inside it.

## [0.3.0-alpha] - 2026-12-05

### Changed

- Recruit orders stack into one queue entry.
- The merc bids live in their own scrollable panel (opened from the left column); Today's moves and the district's asset list scroll, and the asset list has a filter (by holder) and a sort (biggest first, by gang).
- The event log moved to a header icon that opens it as a panel.
- Number fields have themed steppers instead of the browser spinner.

### Added

- Mercenaries: a seeded pool of 8 (`GameState.mercs`) with POW / CHA / INT / TEC / STE. Hired by sealed bid for the next day only (highest bid wins and pays, losers refunded, floor price from stats); a hired merc does one job alone (community, attack, coup, threaten, or a bribe paid by its CHA), may be injured for 3 days, and is never recruited. New actions `bid` and `deploy`; a Mercenaries panel in the UI. AI gangs bid and send mercs too. All tunables are `merc*` in `constants.ts`.

## [0.2.4-alpha] - 2026-12-05

### Changed

- UI look: thicker borders and rounded corners (`--nl-border`, `--nl-radius`), brighter gold, Rajdhani bundled via `@fontsource/rajdhani`, capitalised buttons with a semi-transparent background, and End day moved to the far right of the header.
- A district's influence is shown as a percentage, and the holders are listed as coloured rows with bars.
- Order hints (strength, minimum offer, threat chance) are tooltips instead of text under the buttons.

## [0.2.3-alpha] - 2026-12-05

### Changed

- UI wording is in-world: "Hire" is now **Recruit** ("Recruit for 6,000", "Recruits join tomorrow."), orders are "moves", crew instead of members, "Pay off", "Lean on", "Win over", "Walk away", "Word on the street" and so on. Rules and core names are unchanged.

## [0.2.2-alpha] - 2026-12-05

### Changed

- Officials have three orders: **bribe** (now credits, 24 per point, 5× in the core; highest offer wins, and a held official needs more than its `loyalty`), **threaten** (members, lost on failure; chance is the gang's share of the district) and **coup** (members, like an attack; installs a new, differently named official). Buildings keep community and attack. `bribeRate` is replaced by `bribeCredits`.
- Every official gets a random name at game start (`"<title> <person>"`, unique). `Asset` gains `title` and `loyalty`.
- The AI bribes street officials with spare credits and coups rival officials like it attacks buildings; it does not threaten yet.
- Inflation: every credit amount is 100× (starting credits, income, salary, hire cost). Balance is unchanged.

### Added

- Special core rules: the core has no buildings, only 10 officials worth 1,000 points (Chairman of the City 200, Mayor 130, Police Commissioner 110, seven corporate CEOs at 80 each; `CORE_OFFICIALS` in `constants.ts`). Each gang starts holding one random CEO (never shared); the rest start on the street. Core officials cost 5× to bribe (`coreBribeMultiplier`).

## [0.2.1-alpha] - 2026-12-05

### Changed

- The seal at the centre of a district on the map now shows the controlling gang's Chinese character (in its colour) instead of the trait glyph. Uncontrolled districts have no seal.

## [0.2.0-alpha] - 2026-12-05

### Added

- Territory game: 4-6 gangs with unique non-core HQs, 20-30 buildings and 3-5 officials per district (1,000 points each), control at 600 / hold at 500, members as the action currency, credits for salaries and hiring, bribe / community / attack / reinforce / withdraw orders, casualties, desertion, elimination, and the core / sweep win paths (40% / 65%). AI gangs differ by aggression. The rules are in `src/core/game/`; tunables are in `constants.ts`.
- Reduce order: take members off a garrison (at least 1 stays); they rejoin the free pool at the start of the day.
- UI for it: gang pick screen, End day, map tinted by controller with HQ stars, your status, victory progress, hiring and order queue on the left, the selected district's assets and event log on the right.
- New map UI (the old one was removed): circuit-board district backgrounds in black / gold / red, one pattern accent and a seal per trait. All colours are `--nl-*` tokens in `src/ui/theme.css`.
- Three district traits: `plaza` (corporate), `highrise` (wealthy elites) and `industrial`. They have no gameplay effect yet.
- A circular city centre district (`d0`, `District.circle`) in the middle of every map. It is never a starting home, and its trait table (`CENTER_TRAITS` in `generate.ts`) is ready to be weighted.

### Removed

- All game logic except map generation, to be rebuilt from scratch: the tick and simulation, actions, factions and relations, mercenaries, the event log, and saves/replay (`RULES_VERSION`). Districts no longer carry `owner`, `influence` or `income`. `generateWorld` now returns `{ seed, districts }`, so worlds for a given seed differ from before.

### Changed

- Default map size is 20 districts, including the centre (was 16). The layout now fills an odd grid with the 8 slots around the centre always used, so the other districts vary in size.
- The golden snapshot is updated for the new generation.

## [0.1.0-alpha] - 2026-12-05

First alpha. Territory simulation core with a minimal map UI.

### Added

- Seeded RNG with per-subsystem forks; every run is reproducible from its seed.
- World generation with a Voronoi district map; neighbours are cells sharing a border (rules v2).
- Basic tick: income, AI expansion, district ownership, diplomatic drift.
- Push-influence player action.
- Action log with replayable, versioned saves (`seed + options + action log`, `RULES_VERSION` 2).
- React UI with a city map view.
- Determinism test suite, ESLint/TypeScript checks and a CI workflow.

### Not yet implemented

Raid/defend/negotiate actions, mercenary contracts and missions, event deck, win/lose conditions. See `docs/GDD.md`.
