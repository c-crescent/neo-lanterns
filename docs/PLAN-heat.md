# Plan: Heat and the Shanghai Police Department (SHPD)

Status: **draft, revision 2. Nothing is implemented.** Decisions 1 to 3 and the reputation-menu row are confirmed by the user (see section 17); the other **(decision)** items keep my recommendation as the default until you say otherwise. Every number is a placeholder for `constants.ts` and the balance harness, in line with the GDD's convention.

## 1. Goal and design intent

Loud violence should have a cost beyond members and ¥$. Today the only brake on a strong gang is salaries, and the AI's late game (day 80 "mobilise and strike whatever the odds") has nothing pushing back. Heat adds a third pressure:

- Every gang accumulates **heat** for noisy activity: attacks, coups, threats, bribes of held officials, bodies, bots in a firefight.
- The **SHPD**, an independent, non-gang actor, answers heat with **warrants**, then **raids** on the hottest gang's assets, and in extreme cases a **lockdown** of a district.
- Heat is something the player can **see, predict and manage**: it decays, it can be bought down, and a raid is **announced a day ahead** so there is always a counter-move.

Design constraints I am holding myself to:

1. The SHPD is **not a gang**. It never appears in `state.gangs`, `relations`, `truces`, `control`, win checks or elimination. It holds no assets. Nothing that loops over gangs may accidentally include it.
2. It reuses existing combat maths (`defenceOf`, `casualties`, bots, armour) so garrisons, armour and war bots matter against police too.
3. Fully deterministic. A new `rng.fork("shpd")` is the only new randomness. `fork` is label-derived, so existing streams don't move.
4. Pure core, plain JSON state, sorted-id iteration, every tunable in `constants.ts`, GDD updated first (the project convention).
5. The AI uses heat through the same rules and the same visible information a player gets. Aggression and patience decide how much heat it tolerates.
6. Officials (Police Commissioner and others) are **out of scope**, but the design leaves one clean hook for them (section 11).

## 2. Concepts

### 2.1 Heat

- Stored per gang **and per district**: `heat[gang][district]`. A gang's **total heat** is the sum over its districts, capped at 100. The per-district split decides **where** the SHPD acts; the total decides **how hard**.
- **Confirmed: per district per gang.** It gives raids a geography ("they come where you were loud"), rewards spreading operations, and explains the map overlay.
- Heat is a number with two decimals (rounded like ¥$), never negative.

### 2.2 Heat tiers

| Tier | Total heat | What it means |
|---|---|---|
| Quiet | 0 to 24 | Nothing happens |
| Watched | 25 to 49 | Soft pressure only (recruits harassed in hot districts) |
| Hunted | 50 to 74 | The SHPD may issue warrants (a raid next day), about every other day |
| Crackdown | 75 to 99 | A warrant almost every day, with larger raid forces |
| Lockdown | 100 | The hottest district is sealed for a few days (see 5.4) |

Tier thresholds use hysteresis like district control (enter at the threshold, leave 5 below) so a gang does not flicker between tiers. **(decision)** Whether to bother; it is cheap and reads better in the UI.

### 2.3 SHPD presence

Policing differs by district. `policing(district)` is a multiplier on heat gained there and on raid strength there:

- Blended from the district's traits via the existing `blendTraits` with a new `TRAIT_POLICING` table (default 1.0): civic 1.5, plaza 1.3, highrise 1.4, data hub 1.2, neon strip 1.2, core 1.5, old quarter 1.0, campus 1.0, clinic 1.0, arms depot 0.9, industrial 0.8, docks 0.8, black market 0.7, slums 0.6.
- A **precinct bonus**: each `Police Station` building (civic trait, `names.ts`) in the district adds +0.25 presence, **unless a gang holds it**, in which case that gang's heat in the district is gained at ×0.5 (a compromised precinct). This gives the existing civic buildings a real reason to be fought over without touching officials. Implemented as a `precinct` flag on the building type, like `recruiter`.

## 3. Heat gains

All gains are computed in one pure helper `heatGain(...)` in `rules.ts` (unit-testable, used by the engine and the AI's estimates). Gain is applied in the **district of the target asset**, multiplied by `policing(district)`.

| Source | Base heat | Notes |
|---|---|---|
| Attack on a building | 6 | Counts whether or not it succeeds, like the regard penalty |
| Coup | 8 | |
| Threaten | 3 | |
| Bribe of a **held** official | 2 | Bribing a street official is free |
| Community (street takeover) | 1 | Quiet work |
| Casualties in a fight | 0.25 per member lost, both sides | Bodies draw attention; charged to the **aggressor** |
| Bots in a fight | 1 per bot sent or defending | Gunfire and wreckage |
| Grenade knock-out | 0.2 per member knocked out | |
| Merc job | the job's heat, ×(1 − 8% × STE) | Charged to the employer; stealth mercs are quieter |
| Cop fight (a raid repelled) | 5 | See 5.3 |

Not heat sources: reinforcing, hiring, licensing, building bots, diplomacy, truce-protected actions (those already break the truce), the street fighting itself.

Optional passive heat **(decision, default off)**: holding black-market or docks districts adds a small daily heat. Off by default because the user described heat as response to *activity*.

Pooled attacks charge every attacking gang its own share of the attack heat, and the casualties heat is split in proportion to members committed.

## 4. Heat loss

- **Natural cooling:** each day heat falls by `1 + 4% of the current value` per district (so big fires burn down faster), halved again to a floor of 0.
- **Quiet day bonus:** a gang that queued no attack, coup, threat or bribe of a held official gets an extra −2 a day. This rewards "laying low" and gives patient AI gangs a lever.
- **Payoff action** (new, see 6): buy heat down with ¥$.
- **Raid relief:** after a successful raid the SHPD considers the case closed and the gang's heat in that district drops by 20 (stops death spirals).
- **Elimination:** heat vanishes with the gang.

## 5. The SHPD's response

### 5.1 State

```ts
interface Shpd {
  /** Warrants announced today, executed tomorrow. Public. */
  warrants: Warrant[];
  /** Per gang: days left on an escalation (see 5.3), and days left on a district lockdown. */
  escalation: Record<GangId, { until: number }>;
  lockdowns: { district: DistrictId; gang: GangId; until: number }[];
  /** Next warrant number, so ids never repeat. */
  nextWarrant: number;
}
interface Warrant { id: string; gang: GangId; asset: AssetId; strength: number; issuedDay: number; }
```

On `GameState`: `heat: Record<GangId, Record<DistrictId, number>>` and `shpd: Shpd`. The SHPD has **no members, no ¥$, no holdings**. It is a rules engine with a log voice ("SHPD", styled neutral, never a gang colour).

### 5.2 Issuing warrants (end of day, new step 7b)

For each living gang in sorted-id order whose tier is Hunted or higher:

1. **How many:** Hunted 50% chance of one warrant, Crackdown one, Lockdown two (`rng.fork("shpd")`). At most one warrant per asset; none for an asset that already has one.
2. **Which asset:** among the gang's **buildings** (officials are immune for now) in its **hottest district**, weighted by `points × (1 + heat share) / (1 + garrison)`: big, thinly defended, hot assets first. HQ is excluded below Crackdown (the SHPD goes for the periphery first).
3. **Strength:** `raidStrength = tierBase × (heat/100) × policing(district) × escalation multiplier`, and never less than the asset's points × 0.05 so a warrant is never a joke. The value is **fixed when issued** and published, so the player can plan against a known number.
4. Logged and shown: "SHPD has issued a warrant for the Container Terminal in Port Kessa (raid strength 38)."

### 5.3 Executing raids (new step 2b, day after issue)

Runs **after garrison actions (reinforce, withdraw, move bot) and before street takeovers and attacks**, so the player's counter-moves count and a seized asset flows into the rest of the day cleanly.

- If the asset is no longer held by the warrant's gang (withdrawn, lost), the warrant lapses quietly.
- Defence `D = defenceOf(asset, botsPower, armour)` using the same function as combat, doubled for an HQ.
- **`S > D` (seizure):** the asset reverts to the street, the garrison is **arrested**: `arrestRate` (50%) of it is lost (jail), the rest returns to the free pool; bots on it are confiscated (existing `scrapBotsOn`); a **fine** of `points × 20` ¥$ is taken (not below 0, it can wipe out only what the gang has). Heat in that district −20 (raid relief).
- **`S <= D` (repelled):** the garrison takes casualties at the defender rate `max(5%, 50% × S/(S+D))` (existing formula, bots roll losses too). Heat **rises** by 5 (cop fight) and the SHPD **escalates** against that gang for 3 days: the next warrants get ×1.5 strength. Fighting the police is possible and sometimes right, but it spirals.
- Everything uses the existing casualty and bot-loss helpers and `botRng`, so no new combat code beyond arrest and fine.

### 5.4 Lockdown (heat 100)

**Confirmed: lockdown ships in the first release** (`RULES.heat.lockdown.enabled` stays as a switch for balance runs, default **on**). The hottest district is **sealed for 3 days**: the gang gets no income and no recruits from it, and the gang cannot queue community or attack orders **from** or **into** it (members can still be reinforced). Two warrants are issued. When the lockdown ends, that district's heat resets to 60. It is the most disruptive tier, so it gets its own phase (14, phase 4) and its own balance pass, but it is part of the first release.

### 5.5 Soft effects (Watched and above)

- Watched: in districts where the gang's heat is ≥ 25, recruit yield −15% (harassment).
- Hunted and up: bribe cost of **held** officials in hot districts +10% (informants). **(decision)** Probably too fiddly; recommend shipping only the recruit penalty first.

## 6. New player actions

| Action | Target | Effect |
|---|---|---|
| **Payoff** | a district where you have heat | Pay ¥$ to lower that district's heat. Price per heat point `200 × (1 + heat/50)`, so a cold district is cheap and a hot one expensive. At most 25 heat a day per gang. Reserved when queued like a bribe. Works from tomorrow's heat (applied in the same step as decay, so it can't pre-empt today's raids) |
| **Settle warrant** | one of your warrants | Pay `warrant strength × 150` ¥$ to cancel it: the raid never happens, heat in that district −5. Does not stack with payoff in the same district on the same day |

Both are `QueuedAction` variants, validated in `actions.ts`, charged through `reservation()` and refunded on cancel, exactly like `bribe`.

Optional later: **Tip-off** (¥$ to add heat to a *rival's* district anonymously, no regard penalty). A great dirty trick for the cyberpunk theme, but it opens an abuse path for the AI and the player. Recommend a separate follow-up.

Existing actions the player already has that interact: **Reinforce** (beat the raid), **Withdraw** (walk away from a doomed asset: no fine, no arrests), **Move bot** (stack bots on the warrant's target). The one-day warning is what makes these meaningful.

## 7. Resolution order (updated GDD "The day")

1. Queue (as now; includes payoff and settle warrant)
2. Garrison actions (as now)
   - **2b. SHPD executes yesterday's warrants** (new)
3. Street takeovers
4. Attacks and coups
   - heat from steps 3 and 4 and from mercs is accumulated in a ledger as events are resolved
5. Control, income, recruits (lockdown and harassment penalties applied here)
6. Bot upkeep, salaries, fees, interest
7. Control again, eliminations
   - **7b. Heat is settled:** ledger applied, payoffs and decay applied, tier changes logged, new warrants issued (new)
8. Win check

Putting the issuing step after eliminations means dead gangs never receive warrants and heat is never touched for them.

## 8. AI behaviour

The AI sees the same information as the player (own heat, rival tiers and public warrants, never rival exact heat).

- **Heat budget** per gang: `tolerance = 40 + 40 × aggression` (hotheads run hotter than patient gangs). Below tolerance the gang plays as it does today.
- Above tolerance: it **stops optional noisy attacks** (a targeting penalty on attacks and coups that scales with how far over it is) unless it is striking (the existing `strike` or `runaway` flags override: a desperate or winning gang accepts the heat).
- It **pays off** when above tolerance and it has a spare-¥$ margin, using the same budget logic as upgrades so it does not wreck its reserves.
- It **answers a warrant**: if the raid strength is below its defence margin it ignores it; otherwise it reinforces, moves bots there, or (if the asset is cheap and the raid would win) withdraws. Settles the warrant if flush.
- **Patient gangs lay low** on purpose before the late-game mobilisation, and the late game now has a cost the patient AI weighs in. I'd keep `aiLate` mobilisation but have heat decide *when* it pauses.
- All new AI decisions use `aiRng.fork(g)`. No new consumption of the AI's existing stream order beyond what already exists, to keep seeded replays comparable.

Because AI gangs also draw raids, expect the overall tempo of AI wars to slow. That is a **balance change**, flagged in section 13.

## 9. UI

- **Header:** a heat pill for the player (tier colour, exact number, tooltip with per-district breakdown and next tier). SHPD gets a neutral badge and a small blue-white shield/siren icon; never a gang hue (gold/black/red are reserved for the neutral UI).
- **Map:** a heat overlay toggle shows per-district heat for the player's gang (a flickering red-blue edge on hot districts). Districts under warrant show a warrant marker. Lockdown districts are visibly sealed.
- **District panel:** a "Policing" row (presence value and precincts) and, for the player, "Heat here". The warrant target asset row is tagged **WARRANT: raid strength S vs your defence D** with a red/green hint, and the action buttons (Reinforce, Withdraw, Settle) sit right there.
- **Reputation menu ("Regard for you", `StatusPanel` in `src/ui/panels.tsx`), confirmed:** the SHPD is shown as **its own block, visibly separate from the gangs**, because it is not a gang and cannot be negotiated with.
  - **Layout:** the section keeps its gang list exactly as today (Dot, name, regard, now with tier tags). Below it, after a divider, sits a distinct **SHPD card** with its own sub-heading ("Shanghai Police Department") and a neutral siren badge, a different background and a thin blue-white border so it cannot be read as another gang row. Never a gang hue (gold/black/red stay reserved for the neutral UI).
  - **Card contents, top to bottom:**
    1. **Selected district:** the name of the district currently selected on the map and **your heat there** (exact number, tier colour, a small bar toward the next tier), for example `Port Kessa · 41 (Watched)`. Also shown for that district: its policing multiplier and whether it has a precinct. If no district is selected the line reads "Select a district to see your heat there".
    2. **Overall:** your total heat across the city and its tier, for example `Hunted · 62`.
    3. **Markers:** 🚨 and the raid strength when you have a warrant outstanding (naming the target asset), 🔒 and days left during a lockdown.
    4. **Payoff:** a number field and a "Pay off" button for the selected district, showing the price (`payoffPrice`), the daily cap left and the heat it would remove. Disabled with a reason when no district is selected or it has no heat.
  - **Tooltip on the card:** the per-district breakdown of all your heat (district, heat, policing multiplier), today's decay, and the next tier threshold.
  - **Wiring:** `App.tsx` already holds `selected`; it passes it to `StatusPanel` as a new `selected` prop (it only goes to `DistrictPanel` and the map today). Selecting a district updates the card at once with no game action.
  - **Rival tiers, tier only (confirmed):** each rival's row shows a small tier tag after the regard number (`Watched`, `Hunted`...), no exact figure. Quiet shows nothing.
  - The negotiation panel's rival list is unchanged: the SHPD cannot be negotiated with, only paid.
- **Log:** SHPD messages in a neutral colour. Tooltips on every icon, per the project's existing UI style.
- **Day summary toast** (if one exists): "SHPD raided X" and "Warrant issued for Y".

## 10. Files to change

| File | Change |
|---|---|
| `docs/GDD.md` | New "Heat and the SHPD" section, pillars line, roadmap entry, day order, "What the player can see" (written first, as per project habit) |
| `src/core/types.ts` | `heat`, `shpd` on `GameState`; `Warrant`, `Shpd`, `Lockdown`; `payoff` and `settle` in `QueuedAction`; `precinct` on `Asset` |
| `src/core/game/constants.ts` | `RULES.heat` block (gains, decay, tiers, payoff, raid, escalation, lockdown flag) and `TRAIT_POLICING`; AI constants |
| `src/core/game/names.ts` | `precinct: true` on Police Station |
| `src/core/game/generate.ts` | Initial `heat` (all zero) and `shpd`; copy `precinct` flag onto assets. No RNG calls |
| `src/core/game/rules.ts` | `heatTier`, `heatTotal`, `policing`, `heatGain`, `heatDecay`, `payoffPrice`, `warrantStrength`, `raidOutcome` helpers; extend `reservation()` |
| `src/core/game/resolve.ts` | Ledger and `bump` closure beside `offend`; step 2b (execute warrants); step 7b (apply heat, decay, issue warrants); lockdown effects in step 5; elimination cleanup |
| `src/core/game/actions.ts` | Validation for `payoff` and `settle` |
| `src/core/game/ai.ts` | Heat budget, payoff, warrant response, attack target weighting |
| `src/core/index.ts` | Export new module if I put the SHPD helpers in a new `src/core/game/shpd.ts` (recommended, to keep `resolve.ts` from growing further: it is already 867 lines) |
| `src/ui/panels.tsx` | Separate SHPD card and rival tier tags in "Regard for you" (takes a new `selected` prop from `App.tsx`), Payoff control, warrant tag on asset rows |
| `src/ui/*` (other) | Header pill, map overlay, district panel |
| `test/*` | See section 12 |
| `test/balance/*` | Heat metrics in the harness (see 13) |

Recommended: put the pure SHPD maths (`heatGain`, tiers, warrant selection, raid resolution) in a new `src/core/game/shpd.ts` and keep only the glue in `resolve.ts`.

## 11. Hook for officials (later, not built now)

All heat and raid maths read a single function, `heatModifiers(state, gang, district): { gain: number; decay: number; raidStrength: number; payoffCost: number }`, which returns neutral values today. When officials get abilities, the Police Commissioner (and the Mayor, a councillor, a precinct chief) just change what this returns. No other code needs to change. The compromised-precinct rule above is the only gang-visible modifier shipped now.

## 12. Tests

New tests in `test/game.test.ts` (pass the `idle` planner to isolate scenarios) and a new `test/shpd.test.ts`:

- Heat is gained per source with the right amount, policing multiplier, STE reduction for mercs, pooled-attack split.
- Heat is never negative, never above 100 total, decays correctly, quiet-day bonus only when quiet, payoff price and daily cap.
- Tier transitions with hysteresis.
- Warrants: issued only at Hunted+, never for officials, never twice for one asset, never for dead or truced-away... (truces don't protect against the SHPD), HQ excluded below Crackdown, strength published equals strength used.
- Raid resolution: seizure (street, arrests, fine, bots confiscated, heat relief), repelled (casualties, +5 heat, escalation), lapsed warrant (asset gone), reinforce and settle counter-moves, withdraw counter-move.
- Lockdown (if enabled): income and recruits stop, orders refused, heat reset.
- Elimination clears heat and warrants.
- **Determinism:** same seed gives identical heat and warrants; `rng.fork("shpd")` does not change any pre-existing stream (regression: a game with heat disabled by constants matches today's outcome).
- State is plain JSON (round-trip), SHPD is never in `gangs`/`relations`.
- `test/determinism.test.ts` stays green (no world-generation change). Game-level golden values in `game.test.ts` that depend on AI behaviour will change on purpose and be updated.
- `npm run integrity` extended with heat invariants (no negative heat, warrants point at held buildings, no SHPD-held assets).

## 13. Balance: plan only, no sweeps without your approval

Per `CLAUDE.md` I will **not** run any `npm run study` batch until you review this. The proposed study, for your sign-off:

1. **Baseline:** current behaviour, 200 seeds × all 4 to 6 gang sizes (the harness's standard set), recorded before any change.
2. **Heat on, AI heat-blind:** shows how hard raids hit the existing AI. Expected: win-rate shifts toward patient and wealthy gangs; length of games rises.
3. **Heat on, AI heat-aware:** the shipped configuration. Targets (placeholder): median heat tier of an average gang stays Watched, 20 to 40% of gangs see a raid per game, seizures per game about 3 to 8, win-rate spread between aggression bands no worse than baseline, average game length within 15% of baseline.
4. **Knob sweeps (one at a time):** gain scale (×0.5, ×1, ×1.5), decay, raid strength base.

Estimated cost: about 200 games per configuration, 4 configurations, about 15 more for knob sweeps, run with `taskset -c 0-3` and at most 4 workers. I will report estimated wall-clock time once I time one game, and wait for your go-ahead before launching.

## 14. Phasing

1. **Phase 0, docs and types:** GDD section, types, constants, empty state. Tests for state shape. *No behaviour change; determinism untouched.*
   - **Done.** GDD section, state types (`Warrant`, `Lockdown`, `Shpd`, `HeatTier`, `GameState.heat`/`shpd`, `Asset.precinct`), `RULES.heat`, `TRAIT_POLICING`, `SHPD_NAME`/`SHPD_SHORT`, precinct flag on Police Stations, `test/shpd.test.ts`. The `payoff` and `settle` `QueuedAction` variants are **deferred to phases 2 and 3**: adding them now would force dead branches in every exhaustive switch (`reservation`, `validate`, the UI's `describe`). `heatTier` and the other helpers arrive with phase 1 in `src/core/game/shpd.ts`.
2. **Phase 1, heat only:** gains, decay, tiers, UI pill and overlay, AI ignores heat. Gives a visible number with no consequences yet, easy to review and tune.
   - **Done (0.7.0 Alpha).** `src/core/game/shpd.ts` (tiers with hysteresis, policing, gains, cooling, cap), the ledger and step 7b in `resolve.ts`, `Shpd.tiers`, header pill, SHPD card and rival tier tags in the reputation menu, policing and heat on the district panel, map heat overlay with a toggle, tests. The AI ignores heat, so game outcomes are unchanged. Not yet in: payoff control, warrant markers (phase 2 and 3). Observed while testing: AI gangs reach Watched and Hunted within the first week, so phase 2 raids will land early; worth tuning gains or raid strength before enabling them.
3. **Phase 2, warrants and raids:** SHPD warrants, raids, settle warrant, UI warning, AI answers warrants.
   - **Done.** `warrantCount`, `raidStrength`, `warrantTargets`, `settlePrice`, `coolDistrict` in `shpd.ts`; step 2b (raids) and 7c (warrants) and the `settle` action in `resolve.ts`/`actions.ts`; escalation with expiry; the AI's warrant answer; warrant banners on asset rows, a warrant list with Settle buttons in the SHPD card, a 🚨 in the header and on the map; tests (raids, counters, settling, issuing, AI, replay); integrity invariants. Balance is deliberately left to the end (the user's call).
4. **Phase 3, payoff and AI heat budget:** player payoff, AI tolerance and lay-low logic.
   - **Done (0.9.0 Alpha).** `payoff` action (`payoffPrice`, `payoffMax`, `payoffRoom`), validation (cap, one per district, no stacking with settle), end-of-day application with refund of unused heat, the AI's tolerance (lie low above it) and payoff, the Payoff control in the SHPD card, tests. `npm run integrity` found one real bug on the way (an AI gang settling a warrant and paying off the same district); fixed with a regression test.
5. **Phase 4, soft effects and lockdown:** recruit harassment, lockdown flag. **Done:** harassment (−15% recruits at district heat ≥ 25), lockdown (sealed 3 days from the next day, no income or recruits, no orders into it, not a distance base, heat reset to 60 on expiry), AI avoids sealed districts, UI banner, 🔒 on map and header.
6. **Phase 5, balance** (after your sign-off), then the precinct mechanic if not already included.

Each phase is independently shippable, passes `npm test`, `npm run typecheck`, `npm run lint`, and gets a version bump and commit in the repo's existing style ("0.7.0 Alpha: heat" and so on).

## 15. Risks

- **Tempo collapse:** raids on every AI could stall the game. Mitigation: raid relief, the one-raid-per-district-per-day cap, tunable constants, and phasing.
- **Death spiral for weak gangs:** a poor gang loses assets, so loses income, so cannot pay off. Mitigation: raid relief, the fine's cap, and payoff being cheap at low heat.
- **Snowball for strong gangs:** strong garrisons repel raids cheaply. Mitigation: the cop-fight heat and escalation make repelling costly.
- **AI complexity:** `ai.ts` is already 468 lines. Keep heat logic in `shpd.ts` helpers.
- **UI crowding:** the header and district panel are already dense. The overlay is opt-in.
- **Determinism:** adding a `precinct` flag changes the asset shape; fine because it is deterministic and carries no RNG.

## 16. Open questions for you

1. ~~Per-district heat or one number per gang?~~ **Per district per gang (confirmed).**
2. Should the SHPD ever **attack gangs outside raids**, such as patrols killing free members? I recommend no.
3. Should officials, especially the Police Commissioner, be raided or arrested? I assume no until the official-ability work.
4. ~~Lockdown in the first release?~~ **Yes (confirmed).**
5. ~~Exact rival heat visible or only tiers?~~ **Tier only (confirmed).**
6. Is the **tip-off** action wanted, as a later follow-up?
7. Version bump: 0.7.0 Alpha for phase 1 or 2?
8. Anything about the SHPD's name, voice or look you want fixed now (for example the "Shanghai Police Department" long name in logs, "SHPD" on badges)?

## 17. Decisions so far

| # | Decision | Effect on this plan |
|---|---|---|
| 1 | Heat is per district per gang | Section 2.1 fixed; no fallback needed |
| 2 | Lockdown is implemented in the first release | Section 5.4; the `enabled` switch stays for balance runs, default on |
| 3 | Rivals' heat is shown as a tier only | Section 9: tier tag on each rival's row; exact heat for the player only |
| 4 | The SHPD's heat is shown in the reputation menu, as a separate block that shows your heat in the currently selected district | Section 9: distinct SHPD card under the gang list, selected-district heat first, then overall, markers and Payoff |

Defaults I will use for the rest unless you say otherwise: the SHPD never attacks outside raids; officials are immune; no tip-off in this release; version 0.7.0 Alpha for the first heat phase; the long name "Shanghai Police Department" in log lines and "SHPD" on badges.

## 18. Balance result (phase 5)

Target: aggressive gangs win early and fade after day 80; cautious gangs the opposite (heat off is the reference: aggressive 16.1% early / 4.3% late, cautious 4.1% / 13.8%, 400 games).

Shipped: heat starts on day 20 (`startDay`), all heat gains halved, **lockdown off**. 400 games: cautious 4.1 / 14.1, balanced 10.0 / 12.0, aggressive 14.7 / 4.9 (win rate per seat, early / late). Every figure is within about 1.5 points of heat off.

What mattered: full gains cut aggressive early wins and raised cautious eliminations (28% vs 17%); lockdown lifted aggressive late wins and hurt cautious; raid strength, AI tolerance and the harassment penalty moved little. Starting heat later helped aggressive early wins (day 40 best) but day 20 was chosen as the baseline.

**To rethink:** lockdown (see GDD). Study tooling: `NL_HEAT='{"gain":{"attack":3}}'` merges overrides into `RULES.heat` for `npm run study`.
