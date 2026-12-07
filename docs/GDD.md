# Neo Lanterns: game design outline

Single-player cyberpunk gang war on a city map. Every run comes from a seed. Turn-based: one turn is one day.

Items marked **(default)** are my assumptions, not yet confirmed. All numbers are placeholders to be tuned with a balance simulation.

## Pillars

1. **Territory:** districts form a graph. Each district is a set of buildings and officials; gangs fight to take them over, and whoever holds enough of a district's influence controls it and collects its income.
2. **Gangs:** 4 to 6 rival gangs per game, each with its own aggression, colour, money and manpower. The player picks one; the rest are AI.
3. **Seeds:** the seed decides the map, every district's buildings, the gangs and their starting positions. Players can share seeds.

4. **Heat:** loud violence draws the **Shanghai Police Department (SHPD)**, an independent faction that is not a gang. It warns a day ahead, then raids (see Heat and the SHPD).

(Factions-as-reputation-matrix and mercenaries from the first outline are parked until the territory system works.)

## Territory system (first system)

### Districts hold assets

- Every district always holds exactly **1,000 points of influence**.
- Those points sit in **assets**: **20 to 30 buildings** plus a handful of **officials** (about 3 to 5 **(default)**). Each asset is worth some points, and the values add up to exactly 1,000.
- Values are **uneven**: a few large landmarks hold most of the points, the rest are small. Traits bias which kinds of buildings appear (data centres in data hubs, factories in industrial districts, and so on).
- Each asset has **one holder**: a gang, or the **street**. Assets are never split.
- A gang's **influence** in a district is the sum of the points of the assets it holds. The street's influence is the rest.
- **Held assets pay a little income:** each asset a gang holds pays **1 credit per point per day** **(default)**, even if the gang does not control the district.
- **Officials give abilities:** each official a gang holds makes that gang's actions in the official's district cost **10% fewer members** **(default)**, stacking up to 50%. Specific official types and their own abilities (a police chief, a councillor, an inspector) are to be defined later.
- **The HQ building is special** **(default)**: it is worth 200 points, it supplies **about 1 extra recruit a day**, and its garrison counts **double** when defending.

### Traits

Every district has **1 to 3 traits** (45% / 35% / 20%), each with a **weight** in whole percents adding up to 100 (splits like 70/30, 50/30/20). The city centre has only the **core** trait, which no other district can roll and which has no effects (income 1, recruit weight 1, generic buildings only).

A district's income multiplier and recruit weight are the **weighted average** of its traits. Its buildings are drawn from the generic pool plus each trait's buildings, which weigh `2 x share x number of traits`. The map tile and label show the strongest trait; the district panel lists all of them.

Traits are balanced as a set: each is worth about the same in ¥$ a day (`2000 x income + 180 x recruit weight`, 2,200 to 2,550), so high income trades against recruiting. `slums` and `industrial` are twice as likely to roll as the rest. **Every seed uses all 13 spawnable traits at least once:** after rolling, each missing trait replaces the most common trait in a district that lacks it (weights stay). Maps too small to hold all 13 trait slots may miss some.

| Trait | Income | Recruit weight | Members/day |
|---|---|---|---|
| core (centre only) | 1.0 | 1 | 0.30 |
| slums | 0.85 | 3 | 0.90 |
| campus | 0.9 | 2.5 | 0.75 |
| industrial | 1.0 | 2 | 0.60 |
| old quarter | 1.0 | 1.5 | 0.45 |
| arms depot | 1.1 | 1.5 | 0.45 |
| black market | 1.15 | 1.2 | 0.36 |
| clinic | 1.1 | 1 | 0.30 |
| docks | 1.15 | 1 | 0.30 |
| data hub | 1.1 | 0.8 | 0.24 |
| neon strip | 1.2 | 0.8 | 0.24 |
| plaza | 1.2 | 0.5 | 0.15 |
| civic | 1.15 | 0.5 | 0.15 |
| highrise | 1.25 | 0.3 | 0.09 |

### Control

- A gang **takes control at 600 points (60%) or more** and **keeps it until it falls below 500 (50%)**. Control is recalculated every day.
- Because the street starts with 500 to 700 points in neutral districts, no gang can control a neutral district at the start.

### Members and money

All credit amounts are 100× the original numbers, to show inflation; the balance is unchanged.

Gangs have two resources:

- **Gang members** are what is _spent_ to take assets. Members are either **free** (available) or **stationed** on an asset as its **garrison**.
- **¥$** pay **salaries**, **upgrade** licences and fees, and war bots (see Upgrades). ¥$ are never spent on attacks and other member orders.

**Salaries:** every day each member costs **¥$25** **(default)**, free or stationed. ¥$ are whole numbers.

**Savings interest:** every **day** **(default)** each gang earns **5%** **(default)** on the ¥$ it holds after that day's salaries, but only on the part **above ¥$50,000** **(default)** and up to **¥$150,000** **(default)**: at most ¥$5,000 a day, and nothing at all below the floor. It rewards gangs that bank money instead of spending it all. (The payout interval is a setting: it can be set to a week.)

**Unpaid salaries:** when ¥$ run out, members **desert** in proportion to the shortfall. **Free members leave first.** If that is not enough, garrisons leave: smallest assets first (seeded tie-break), and an asset that loses any garrison member reverts to the street, with its remaining members returning to the free pool **(default)**.

**Recruiting:**

- **Hire with ¥$:** **¥$600 per member** **(default, balance-tested)**, queued like an action; the recruits are free from the next day. At ¥$1,000, poor gangs (many members, little money) won far more often than rich ones; at 600 the two are about even.
- **Controlled districts supply recruits:** each controlled district adds members per day from its traits, as a weight against a base of 0.3 members a day, blended by trait share (see Traits below). Fractions carry over to the next day. (All recruit rates were cut by 70% after balance testing: at the old rates members piled up faster than salaries could be paid.)
- **Certain buildings supply recruits:** some building types (bars, gyms and the like **(default)**, to be defined) generate members each day while you hold them, about 0.15 a day each **(default)**.

### Gangs and the start

- Each new game generates **4 to 6 gangs** (seeded). Each gets a **unique headquarters district, never the core** (HQs may be in neighbouring districts).
- **Money and manpower trade off.** Each gang has a seeded **wealth** from 0.5 to 1.5 **(default)**. It starts with `40,000 × wealth` ¥$ and `60 ÷ wealth` members: from ¥$60,000 and 40 members (rich, few) to ¥$20,000 and 120 members (poor, many).
- **HQ district:** the **HQ building is worth exactly 200 points** and the gang holds it. The gang also holds **other buildings in the district that bring its total to about 70% (700 points)**, i.e. about 500 points of other buildings **(default: the 700 includes the HQ)**. Because assets are whole, the total is reached as closely as the asset values allow, and never below 600. The rest is street.
- **Neutral districts:** the street holds **50% to 70%** (random per district). The remaining 30% to 50% is distributed across the gangs, **weighted by how close the district is to each gang's HQ** (closer means a bigger share), with some randomness. No gang starts above 50% in a neutral district.
- **Starting garrisons:** every asset a gang starts with is garrisoned from its members, HQ first, with **0.03 members per point, rounded up** **(default)**. An asset the gang cannot garrison starts as street. **Every gang always starts controlling its HQ:** the HQ building is garrisoned first, then the other buildings in the HQ district, so the gang always starts with at least 600 points there **(default)**.
- After generation the player **picks which gang to play**.
- Each gang has its own **aggression** level (0 to 1) that differentiates how the AI plays. The exact behaviour is **to be defined later**; the field exists from the start.
- Each gang has its own **faction hue**. Black / gold / red is reserved for the neutral UI and never used for a gang. Proposed palette: `#3ad6ff` (cyan), `#b26bff` (violet), `#c6ff3a` (lime), `#ff3ad0` (magenta), `#4a7bff` (blue), `#3affb4` (mint).

### Actions

A gang commits **free members** to its actions and can queue as many as it has members for. Every action that takes an asset has a **strength**: the number of members committed, adjusted for distance and officials (see below).

| Action          | Target                                   | Effect                                                                         |
| --------------- | ---------------------------------------- | ------------------------------------------------------------------------------ |
| Bribe           | Any **official** you do not hold         | Offer **¥$**; the highest offer wins (see Officials)                           |
| Threaten        | An official **a rival holds**            | Costs members; may turn it to the street (see Officials)                       |
| Coup            | Any **official** you do not hold         | **You choose the strength**; like an attack (see Officials)                    |
| Build community | A street-held **building** **(default)** | Commit at least the asset's price in members; the strongest gang takes it      |
| Attack          | Any **building** held by a rival         | **You choose the strength.** It wins only if it beats the garrison (see below) |
| Reinforce       | An asset **you hold**                    | Add free members to its garrison, raising its defence                          |
| Withdraw        | An asset **you hold** **(default)**      | It reverts to the street and its garrison returns to your free pool            |
| Hire            | **Members** (not an asset) **(default)** | Spend ¥$ to add free members, available the next day                           |
| License         | An **upgrade** (not an asset)            | Pay its price in ¥$; it works from tomorrow (see Upgrades)                     |
| Build bot       | An asset **you hold**                    | Pay ¥$ for a war bot in its garrison; it arrives tomorrow (see Upgrades)       |
| Refit bot       | A **bot** you own                        | Pay ¥$ to install a licensed module on it                                      |
| Move bot        | A **bot** you own                        | Station it on another asset you hold                                           |
| Settle warrant  | An SHPD **warrant** against you          | Pay ¥$ to drop the raid (see Heat and the SHPD)                                |
| Pay off         | A **district** where you have heat       | Pay ¥$ to take whole points of heat off it (see Heat and the SHPD)             |

Community, attack and coup orders can also take **war bots** along (see Upgrades).

- **Price (bribe and community):** the **minimum members** needed to take a street asset, proportional to its points with a different rate per action **(default)**: bribe 0.04 members per point, community 0.03, rounded up. A 150-point landmark costs 6 members to bribe and 5 to build into. **Core officials cost 5× the bribe price** **(default)**: the 200-point Chairman takes 40 members. Committing more than the price makes you stronger against rivals going for the same asset, and the extra members stay as the garrison.
- **Strength:** a gang's committed members, divided by the **distance multiplier** and by the **official discount** **(default)**.
  - **Distance:** graph hops from the gang's nearest controlled district: ×1 in a controlled district, ×1.33 at 1 hop, ×2 at 2, ×4 at 3 or more. A gang that controls nothing uses ×4 everywhere. Distance uses control as of the **start** of the day.
  - **Officials:** each official a gang holds in the target's district makes its strength 10% higher (before dividing), up to 50%.
- **Defence:** a held asset's defence is its **base strength plus its garrison plus the strength of the war bots stationed there**, times the holder's armour bonus (see Upgrades), doubled for an HQ building. The **base strength is a defender's advantage that every held asset has: 0.04 × its points** **(default)** (a 150-point landmark has 6), whether or not anyone is stationed on it. Reinforcing raises the garrison with no cap, the limit being your free members and your salary bill **(default)**.

### Officials

Every official has a random name at game start ("Mayor Kessa Vance"; no two share a name) and answers to three orders instead of the building orders:

- **Bribe (¥$):** the price is **¥$24 per point** **(default)**, **5× in the core**. On a street official the highest offer wins; on a rival-held one you must offer more than its **loyalty** (what the holder paid, which starts at the price for the officials a gang begins with). The winner pays its offer and that becomes the new loyalty; losing offers are refunded; equal top offers cancel out. Distance and official boosts do not apply. The old holder's garrison goes home.
- **Threaten (members):** only on a rival-held official. It costs a fixed **0.02 members per point** **(default)**, less than a coup. The chance is **your share of the district's points** (held ÷ 1,000, at most 90%). On success the official goes to the street and you lose nothing; on failure **every member committed is lost**.
- **Coup (members):** works like an attack (your strength against its garrison plus base defence; same casualties), on rival-held or street officials. On success a **new official with the same title and a different name** is installed, friendly to you, with your survivors as its garrison. If several gangs coup together and win, the seat falls to the street and the old official stays.

Buildings keep community (street) and attack (rival-held).

### Mercenaries

Eight **mercs** exist per game, drawn at random (seeded) from a fixed pool of named mercs with set stats (`src/core/game/mercs.ts`, edit to taste). They cannot be recruited, only **hired with ¥$**, and each is worth dozens of members.

- **Stats (2 to 10, POW at least 3):** each merc is strong in one stat (7 to 10) and middling in the rest.
  - **POW:** fights like **10 members per point** (a POW 8 merc is 80 members) in attacks, coups and community work. Distance and official boosts do not apply.
  - **CHA:** worth **¥$4,000 per point** as a bribe offer, and **+4% per point** to a threat's chance (still capped at 90%).
  - **INT:** **+3% strength** and a **3% cheaper bribe** per point.
  - **TEC:** before an assault, knocks **2 members per point** out of the target's garrison (they are lost).
  - **STE:** fewer injuries.
- **Hiring:** sealed bids. Each day you may bid on any merc who will be fit tomorrow (including one working today). The bid must be at least the merc's **floor** (`1,500 × POW + 250 × (CHA + INT + TEC + STE)` ¥$) and is reserved when queued. The **highest bid wins** the merc's service for the next day and pays it; **losing bids are refunded**; equal top bids sell to nobody.
- **Working:** a hired merc does **one job alone** on that day: community, attack, coup, threaten or bribe. No members or ¥$ are needed, even for a bribe (the merc's CHA is the offer). The merc never garrisons: a won asset starts with an empty garrison. At the end of the day the contract ends and the merc is back on the market.
- **Injury:** after a job a merc may be hurt, more likely when it failed (60% on a failure, 20% on a win, minus 5% / 2% per STE point). An injured merc is out for **3 days** and is never lost for good.
- **AI:** AI gangs bid on the strongest merc when they have spare ¥$ (bolder the more aggressive they are) and send the merc on the most valuable job it can win.

### Upgrades

Gangs spend ¥$ on **permanent upgrades**, each **licensed from a corporation**. Upgrades are per gang, never lost to a rival, and visible to everyone. The catalog is `src/core/game/upgrades.ts` (edit to taste); every number below is a placeholder to be tuned by the balance harness.

**Licences.**
- An upgrade has a **price** (paid when queued, reserved like a bribe) and a **weekly fee**, first due **7 days** after the licence is bought, then every 7 days. A fee the gang cannot pay **lapses the licence**: it must be bought again. A lapsed licence stops its bonuses, and a bot module whose licence lapsed goes dark (the bot stays).
- A licence starts working **tomorrow**. Lines have three tiers; **a tier needs the tier below it** from the same line.
- **Corporations.** Each upgrade belongs to one of the seven corporations of the core's CEOs. **Every upgrade is open to every gang at list price.** Holding a corporation's **CEO seat takes 25% off** its licence prices and fees (it does not stack, and losing the seat ends the discount from the next charge, never the licence).
- Bonuses of all licences **add up**, each total capped: strength +50%, defence +50%, casualties −50%, distance penalty −50%, bribe −30%, recruits +50%, threats +30%, grenades 15 members.

| Line (corporation) | Tiers (price ¥$7k / 20k / 50k, fee 600 / 1.5k / 3.5k, except the two bot lines) | Effect |
|---|---|---|
| Weapons (Sunrise Arms) | Pulse Rifles, Smartguns, Railguns | +6% / +8% / +10% strength of members and bots committed to attacks, coups and community work |
| Armour (Vantablack) | Weave Vests, Ceramic Plate, Exo Frames | +6/8/10% defence on every asset held, and −5/7/8% casualty rate of your own members |
| Cyberware (Kairo Prosthetics) | Silver Tongue, Neural Hype, Menace Chrome | −8% bribe cost; +10% daily recruits; +10% threat chance and a further −5% bribe cost |
| Grenades (OpChem) | Frag, Flashbang Gel, Nanite Bombs | Knock 2 / 3 / 5 members out of a garrison before every assault, like a merc's TEC |
| Vehicles (Yokohama Helix) | Assault Bikes, Armoured Vans, Gunships | Cut the distance penalty by 10 / 12 / 15% (the part of the multiplier above ×1, so it never goes below ×1) |
| War bots (Wu Aerospace) | Sentry, Walker, Heavy Bot | Models (price ¥$10k / 28k / 56k, fee 900 / 2.1k / 4.2k): see War bots |
| Bot modules (Kestrel) | Reactive Plating, Targeting Suite, Overdrive Servos | Modules (price ¥$5k / 7k / 17k, fee 450 / 600 / 1.35k): see War bots |

**War bots** are real units, bought with ¥$, mass produced, and refitted one by one.
- **Models.** A model licence lets the gang build it. Sentry: strength 8, ¥$2,400 to build, ¥$30 a day. Walker: 20, ¥$5,400, ¥$60 (tier 2). Heavy: 45, ¥$10,800, ¥$110 (tier 3). Strength is in members. Bots pay **upkeep** instead of salary and do not recruit.
- **Building.** *Build bot* names an asset you hold that has **at least one ganger**. The bot is stationed in that garrison and **arrives tomorrow**, if its garrison still has a ganger and the gang is under its cap; otherwise the ¥$ come back. A gang may order **3 bots a day**. Gangs build independently: one gang's order never blocks another's.
- **Cap.** A gang may own **3 bots per district it controls**. The cap only **blocks new builds**; it never scraps a bot, so losing a district cannot wipe out an army.
- **Always on an asset.** There is no pool of idle bots: a bot is stationed on an asset or out on an order. A garrison can hold **at most 1 bot per ganger** stationed there (**1 pilot per bot**), and a garrison with bots keeps at least one ganger: *Pull back* cannot take the pilots away, and *Walk away* is refused while bots stand there. *Move bot* stations a bot on another asset you hold, if that garrison has a ganger to spare for it.
- **Modules.** A module is licensed once, then **installed per bot** (**2 slots** per bot, each module once, ¥$ per install). Reactive Plating: −40% chance of being destroyed, ¥$1,500. Targeting Suite: +20% bot strength, ¥$2,500. Overdrive Servos (needs Targeting Suite): +30% strength and −10% chance of being destroyed, ¥$4,000.
- **Sent with gangers.** Community, attack and coup orders can list bots. A bot **cannot act alone**: each needs **1 member of the order's crew to pilot it** (merc deployments stay merc-only). The bot's strength joins the order's committed strength before distance and officials are applied, so vehicles help bots too. A bot that leaves is gone from its garrison for the day, so it no longer defends it.
- **Losses.** Each bot in a fight is destroyed on its own roll with a chance equal to the order's loss rate, reduced by its modules (rolled from `rng.fork("bots")`). Survivors of a **won** order garrison the new asset (one per surviving pilot); the rest, and the survivors of a lost or contested order, **go home**: their old garrison if still held, else the HQ building, else they are scrapped. A bot stationed on a defending asset takes the defender's casualty rate when the attack fails, and **every bot on an asset is destroyed when the asset changes hands** or is given up (captured, fallen to the street, bribed away, deserted).
- **Upkeep.** Paid before salaries. A gang that cannot pay scraps its cheapest bots until it can. An eliminated gang's bots and licences vanish.

**AI.** From day 8 an AI gang buys at most **one licence a day**. Its upgrade budget is the larger of a share of its spare ¥$ (25% plus 35% × patience, where patience is 1 − aggression) and 60% × patience of the ¥$ it holds above a lean hiring reserve. Aggressive gangs favour weapons, grenades and vehicles, patient ones armour and cyberware, and every gang keeps wanting bot models and modules. Weekly fees may take at most 40% of a week's surplus (income and savings interest, less salaries and bot upkeep). It builds its best model into its HQ and biggest garrisons, fits one module a day, and sends bots with attacks and coups, using the fewest members that still win. Its estimate of a target's defence counts the target's bots and armour.

**AI money.** Bots count when a gang compares its strength with its rivals'. A gang that pays out more than it takes in each day keeps a reserve of 20 days of that gap × patience. From the ripening day, a patient gang (patience above 0.5) whose ¥$ cover fewer than 30 days of the gap stops waiting and strikes.

**AI late game.** From day 80 a patient gang (patience above 0.5) **mobilises**: it strikes whatever the odds, bids on up to 3 mercs and buys up to 3 licences a day, hires up to twice as many members, and keeps only 40% of its usual garrison posture so the rest can fight.

### Reputation

- Every gang holds a **regard** for every other gang, from 0 to 100. It is directional: `relations[a][b]` is how `a` sees `b`. At the start each is drawn from **20 to 30** **(default)**.
- Regard falls when a gang **targets an asset another gang holds**. The holder's regard for the aggressor drops by **5 for an attack, 5 for a coup, 3 for a threat and 2 for a bribe aimed at a held official** **(default)**. It counts whether or not the order succeeds, a merc's job counts against its employer, and every gang in a pooled attack is charged. Taking street assets costs nothing.
- Regard never goes below 0 or above 100. Negotiations raise it (see below).
- The player sees how every living rival regards them. The AI uses regard only to decide whether to break a truce.

### Negotiation

The player opens the panel from the Regard section, picks any number of rivals and queues proposals. They sit in today's moves (cancellable) and are answered **at the end of the day**. Only the player proposes for now; AI gangs make no truces among themselves.

- **Truce.** The chance is `5% + 60% × their regard for you (0 to 1) + 80% × your share of all points in the city`, clamped to 5%-95% **(default)**. On success the truce runs **7 days starting tomorrow**: neither gang should attack the other. A refusal shuts that gang's door for **3 days**. Only one truce per pair. When a truce runs its course, regard rises by **15 on both sides**.
- **Breaking a truce.** Any attack, coup, threat or bribe aimed at a held asset of the partner while the truce is in force breaks it. The order still resolves, and the victim's regard for the breaker drops by **30** instead of the usual penalty. The AI honours truces, but each day a truced AI gang may strike: chance `0.1 × aggression × (1 − its regard for you)`.
- **Borrow.** Under a truce that lasts past today, a gang lends members from its free pool for the rest of the truce. The lender spares **10% of its free members at regard 0 up to 50% at regard 100** and asks a deposit of **3 hire costs per member at regard 0 down to 1 at regard 100**. The deposit is reserved when you queue the request. The members join your free pool at once; you pay their wages, and the lender stops paying them.
- **Settling.** When the truce ends the borrower returns the same number of members (free ones first, then garrisons, smallest assets first). Success: deposit back and the lender's regard **+8**. If you cannot return them all, you return what you can, **lose the deposit** and the lender's regard falls by **15**. You may also **return early** (same reward) or **keep them** (the lender keeps the deposit, regard −15).
- **Broken truce.** A loan ends at once: the members go back; if the borrower broke the truce the lender keeps the deposit, if the lender broke it the deposit is refunded. A gang that is eliminated ends its loans and truces: the survivor keeps or recovers the deposit.

### Heat and the SHPD

*Status: heat gains, cooling, tiers, warrants, raids, settling a warrant, the AI's answer to warrants, payoff, the AI's heat budget, lockdown and the Watched recruit penalty are implemented (phases 1 to 4). Balance is still to do. The full plan is `docs/PLAN-heat.md`; numbers live in `RULES.heat` and `TRAIT_POLICING`.*

The **Shanghai Police Department (SHPD)** is an independent faction, **not a gang**: it has no members or ¥$, holds no assets, never appears in `gangs`, `relations`, `truces` or `control`, and cannot win, lose or be negotiated with. It answers **heat**.

**Heat.** Every gang has heat **per district** (`heat[gang][district]`, never below 0). A gang's **total heat** is the sum over its districts, capped at 100.

| Tier | Total heat | Effect |
|---|---|---|
| Quiet | 0 to 24 | none |
| Watched | 25 to 49 | recruits fall 15% in districts where the gang's heat is at least 25 |
| Hunted | 50 to 74 | warrants, a 50% chance of one a day |
| Crackdown | 75 to 99 | one warrant a day, stronger raids, HQ buildings may be raided |
| Lockdown | 100 | the hottest district is sealed for 3 days, two warrants a day |

A gang enters a tier at its threshold and leaves it only 5 points below, so it does not flicker.

**Heat gained**, in the district of the target asset, times that district's **policing** (blended from `TRAIT_POLICING` by trait share, plus 0.25 for each police station nobody holds). While a gang holds a district's police station its heat there is gained at ×0.5.

| Source | Heat |
|---|---|
| Attack on a building | 6 |
| Coup | 8 |
| Threat | 3 |
| Bribe of a **held** official | 2 |
| Community (street takeover) | 1 |
| Each member lost in a fight (both sides), charged to the aggressor | 0.25 |
| Each war bot sent or defending in a fight | 1 |
| Each member knocked out by grenades or a merc's TEC | 0.2 |
| A raid repelled by the garrison | 5 |

It counts whether or not the order succeeds, a merc's job counts for its employer (quieter by 8% per STE point), and pooled attackers each pay for their own part. Bribing a street official, reinforcing, hiring, licensing, building bots and diplomacy cost no heat.

**Late start.** The SHPD notices nothing before day 20 (`RULES.heat.startDay`): no heat is gained, so no warrants, raids or lockdowns. Without this delay heat took the early edge away from aggressive gangs (first balance study, 200 games per setting: aggressive early win rate 10.7% with heat from day 1, 10.4% from day 20, 16.2% from day 40, 15.3% with no heat; day 20 is the current setting and is the baseline for further tuning).

**Watched penalty.** Where your heat in a district is 25 or more, recruits from it (district, recruiter buildings and HQ) fall by 15%.

**Heat lost.** Each day every district's heat falls by 1 plus 4% of what is left. A gang that ordered no attack, coup, threat or bribe of a held official gets 2 more off each district. A **payoff** or a settled warrant lowers it further; a successful raid takes 20 off its district.

**Warrants.** At the end of each day, for each living gang at Hunted or above, the SHPD may issue warrants (chance or count by tier), each against one **building** (never an official) the gang holds in its **hottest district**, at most one warrant per asset. It prefers large, thinly held, hot assets. HQ buildings are spared below Crackdown. The raid's **strength is fixed when the warrant is issued** and is public: `raid base for the tier x heat/100 x the district's policing x escalation`, at least 5% of the target's points.

**Raids.** Next day, after every gang's garrison actions (so reinforcing, withdrawing and moving bots count) and before street takeovers, each warrant is carried out against the asset's defence (base, garrison, bots, armour, doubled for an HQ).
- A warrant whose asset has left its gang's hands lapses.
- **Raid wins:** the asset reverts to the street, **half the garrison is jailed** (lost) and the rest return to the free pool, its bots are confiscated, the gang pays a **fine of ¥$20 per point** (up to what it holds), and the gang's heat in that district falls by 20.
- **Raid fails:** the garrison and bots take the usual defender casualties, heat in the district **rises by 5**, and for **3 days** the SHPD's raids on that gang are **1.5x** stronger.

**Counters.** Settle a warrant (¥$150 per point of strength, rounded up; it never happens and the district cools by 5). Pay off a district: buy whole points of heat off one district for `¥$200 x (1 + the district's heat / 50)` each, at most 25 heat a day across all districts and one payoff per district a day; the price is reserved when queued, the heat comes off at the end of the day before cooling, and any part that is no longer there (a raid's relief took it) is refunded. A payoff and a settled warrant in the same district do not stack. Reinforce, withdraw or move bots in before the raid.

**Lockdown (shipped OFF, to be rethought).** Balance runs showed lockdown lifts aggressive gangs late and hurts cautious ones, breaking the intended curve (aggressive wins early and fades after day 80; cautious the opposite). `RULES.heat.lockdown.enabled` is `false`; the rules, UI and tests stay in place. Ideas to try: a shorter seal, a lower reset heat, or a seal that does not cut recruits. What follows describes the rules when it is on.

**Lockdown.** At total heat 100 the hottest district is sealed for 3 days: the gang gets no income and no recruits from it, it is not a base for distance, and it may not queue community, attack, coup, threat or bribe orders (or merc jobs) into it. It starts the day after the tier is reached. Reinforcing, withdrawing and bots still work. When it ends the district's heat is 60. (`RULES.heat.lockdown.enabled` is a switch for balance runs.)

**AI.** Gangs see the same information a player does. **Implemented:** for each warrant against it an AI gang reinforces the asset if that costs at most 35% of its free members, else settles the warrant if it can spare the ¥$, else reinforces anyway if that would hold, else (for a non-HQ building without bots) walks away. It does not trim the garrison of an asset under warrant. A gang also tolerates total heat of 40 + 40 x aggression. Over that, and not striking (or ganging up on a runaway, or mobilised), it **lies low**: no attacks, coups or threats, and its mercs take only street jobs, so its heat cools faster. Defence, hiring and street work go on. Once it is 10 over its tolerance it **pays the SHPD** off, hottest districts first, up to 25 heat, aiming for 80% of its tolerance, if it can spare the ¥$ (never in a district whose warrant it is settling that day).

**Later.** Officials (the Police Commissioner and others) will change heat and raids through one function, `heatModifiers`. They are immune to raids until then.

### Combat

Every asset a gang holds has a defence (base strength plus garrison), and an attack is a strength contest against it. All attacks on one asset are pooled and resolved together **(default)**:

1. Add up the **total attacking strength** `A` of every gang attacking the asset, and compare it to the defender's strength `D`.
2. **`A` is not more than `D`:** the attack **fails**. The asset stays with its holder.
3. **`A` beats `D` and exactly one gang attacked:** that gang **takes the asset**. Its surviving committed members become the new garrison, and the defender's survivors return to the defender's free pool.
4. **`A` beats `D` and several gangs attacked:** the asset is **contested** and **returns to the street**. Every side's survivors return to their free pools.
5. **Casualties on both sides, always:** whoever wins, both sides lose members, and the **loser loses more, the winner less, depending on the gap in strength** **(default formula)**. With `r = A ÷ (A + D)`, the attackers lose `max(7%, 60% × (1 − r))` of their committed members and the defender loses `max(5%, 50% × r)` of its garrison (members only, not the base strength), rounded up. Even a crushing victory costs the attacker at least 7% and the defender at least 5% (at least 1 member each). With several attackers, every attacker loses at that same rate. Attackers lose slightly more than defenders, to offset how cheap attacking was in testing **(default numbers)**.

**War bots in a fight:** a bot sent on an order adds its strength to the attacker's `A` (so distance and officials apply to it like members), and a bot stationed on the asset adds its strength to `D`. Armour and other upgrades change the rates and strengths as described under Upgrades. Bots are not rounded up like members: each bot is destroyed on its own roll (see Upgrades).

A **street asset** that several gangs go for is a strength contest between the gangs: the **highest strength wins** it. A tie leaves it as street. A lone gang with enough members simply takes it, with no casualties.

**A contested street takeover has casualties too, but fewer than an attack** **(default formula)**: the winner is one side (strength `W`) and all the other gangs together are the other (strength `L`). With `r = W ÷ (W + L)`, the winner loses `max(2%, 25% × (1 − r))` of its committed members and every other gang loses `max(2%, 25% × r)` of theirs, rounded up (at least 1). That is half the rate and a lower floor than an attack. In a tie, every gang loses at the `r = 0.5` rate (12.5%). The survivors of the losers return to their free pools; the winner's survivors become the garrison.

### The day

1. **Queue:** the player queues any number of actions, choosing the strength of each. **Members (or ¥$ for hiring) are reserved when queued**; cancelling or reordering is free and refunds them. Then the player presses **End Turn**.
2. AI gangs queue their actions (each on its own seeded random stream).
3. **Garrison actions resolve first:** every gang's Reinforce, Withdraw, Hire, License, Refit bot and Move bot, in the **seeded random gang order for the day**. Then **the SHPD carries out yesterday's warrants** (a settled warrant is already gone by then). Bots sent on an order leave their garrisons now. Licences bought today work from tomorrow's orders, and Build bot orders wait for step 8b.
4. **Street takeovers** (bribe and build community): each asset goes to the strongest committed gang.
5. **Attacks** are resolved asset by asset, as above. An attack on an asset that is no longer held by the rival it was aimed at (it was withdrawn, for example) fails and refunds. Afterwards the bots that went out and were not stationed on a won asset go home.
6. **Control** is recalculated.
7. **Income:** each controlled district pays its controller **¥$2,000** a day **(default)**, times the district's blended trait multiplier (see Traits), plus the small income from every asset held (see above). Recruits from districts, buildings and the HQ arrive.
8. **Bot upkeep**, then **salaries**, are paid; any shortfall causes **desertion** (a gang that cannot pay upkeep scraps bots first, cheapest first). Then **licence fees** that fall due are paid or the licence lapses, and **savings interest** is earned.
8b. **Bots ordered today arrive**, if their garrison still has a ganger and the gang is under its cap; otherwise the ¥$ are refunded.
7b. **Heat is settled:** yesterday's heat cools, the day's gains are added, and tiers are updated, then **the SHPD issues tomorrow's warrants** (a gang at Lockdown has its hottest district sealed from tomorrow; lockdowns that ran out are lifted at the top of this step). Runs after eliminations, so a finished gang's heat is cleared.
9. Win and loss are checked, then the day advances.

There are **no passive takeovers** in this version: assets change hands only through actions.

### What the player can see

**Ownership only:** you can see who holds every asset and who controls every district, and the **garrison on each asset, bots included** **(default)**, since an attack has to beat it. You can also see every rival's **licences** and **bots** (model and modules), but not whether a bot is out on an order until the day resolves. You cannot see rivals' free members or ¥$. You see your own heat in every district and, for rivals, only their **tier**. Warrants are public.

### Winning and losing

A gang wins by either:

- **Core path:** control the core AND **5 other districts** (6 in all) **(default)**, or
- **Sweep path:** control **11 districts outside the core** **(default)**, core not needed.

The thresholds are fixed numbers, capped on tiny maps. Rivals can win too, which is a loss for the player. A gang is **eliminated** when it **controls no district** (checked at the end of each day); if that is the player, the player loses. Elimination is permanent. The gang's remaining assets revert to the street and its members disband **(default)**. **Last gang standing wins:** if only one gang is left, it wins. **Day limit (for testing): 200 days.** If nobody has won by then, the gang controlling the most districts wins, then the one holding the most points **(default tie-break)**. If several gangs meet a win condition on the same day, the one controlling more districts wins, then the one holding more points.

### The core

The core has **no buildings**. Its assets are **10 officials** worth 1,000 points: the **Chairman of the City** (200), the **Mayor** (130), the **Police Commissioner** (110) and **7 corporate CEOs** (80 each; corporations are seeded). At the start each gang is **friendly with one random CEO** (seeded, never shared) and holds that seat with a normal garrison; the other officials start on the street, so no gang is near controlling the core and, for now, only take **bribes**, at the normal price and strength rules, so no community action or HQ ever applies there. Control still needs 600 points. **CEOs** can never be walked away from. Instead, a gang holding a CEO can ask their corporation for a **loan** of ¥$250 per point (20,000 for an 80-point CEO), paid out the same day. Interest of 5% of the debt falls due every 7 days; what the stash cannot cover is added to the debt. No further loan is possible from that CEO until the debt is repaid **in full** (one order, the whole sum reserved). Each held CEO can carry its own loan. The debt stays with the gang even if it loses the seat, and ends when the gang is eliminated. Further core rules (abilities, income) are to be added later.

## Roadmap

- [x] Seeded RNG and district map generation (20 districts, circular core, 13 traits plus the core)
- [x] Map UI: circuit-board backgrounds, seals, layout (header, map, two columns)
- [ ] District assets: buildings and officials summing to 1,000 points
- [ ] Gangs: generation, unique non-core HQs, wealth, starting members and ¥$, starting influence and garrisons, player pick
- [ ] Territory rules: control with hysteresis, strength and distance, garrisons, combat and casualties
- [ ] Actions and the daily loop: queue, resolution order, income, recruiting, salaries and desertion
- [ ] Win and loss conditions
- [ ] Gang AI, with per-gang aggression
- [ ] Territory UI: gang pick screen, action queue, End Turn, ownership on the map, district asset list
- [x] Upgrades: corporate licences, war bots with modules, upgrade AI, Licences & bots panel (prices, fees and AI spending still to be tuned)
- [ ] Heat and the SHPD (`docs/PLAN-heat.md`): [x] phase 0 state and constants; [x] heat gains, decay, tiers and display (phase 1); [x] warrants, raids, settling and the AI's answer (phase 2); [x] payoff and the AI's heat budget (phase 3); [x] lockdown and the Watched recruit penalty (phase 4); [ ] balance
- [ ] Trait effects, events, saves and replay
