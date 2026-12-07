import { Fragment, useEffect, useRef, useState } from "react";
import {
  RULES,
  SHPD_NAME,
  SHPD_SHORT,
  heatIn,
  heatMultiplier,
  heatTotal,
  nextTier,
  policingOf,
  payoffMax,
  payoffPrice,
  payoffRoom,
  precinctHolders,
  settlePrice,
  tierRank,
  tierThreshold,
  assetIds,
  ceoLoanFor,
  isCeo,
  mercAvailable,
  mercBribeOffer,
  mercFloor,
  mercStrength,
  validate,
  type Merc,
  type MercOrder,
  controlledBy,
  coreDistrictId,
  defenceOf,
  UPGRADES,
  botCap,
  botPower,
  botUpkeep,
  botsOf,
  botsOn,
  botsPower,
  licenceFee,
  upgradeDef,
  distanceMultiplierFor,
  incomeFor,
  interestFor,
  makeContext,
  minBribe,
  minCommit,
  threatenChance,
  threatenCost,
  salaryFor,
  strengthPerMember,
  totalMembers,
  truceBetween,
  truceChance,
  loanTerms,
  lockdownOf,
  activeTruce,
  winThresholds,
  type Asset,
  type DayContext,
  type GameState,
  type HeatTier,
  type QueuedAction,
} from "../core";
import { TRAIT_LABEL } from "./map/art";
import { UpgradesPanel } from "./upgrades";

export type Dispatch = (action: Parameters<typeof import("../core").step>[1]) => void;

const n0 = (x: number) => Math.round(x).toLocaleString();
const n1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString();
/** Influence points of a district (1,000 in all) as a percentage. */
const pct = (points: number) => `${n1((points / RULES.poolPoints) * 100)}%`;

/** One thing a player can do from a list row. `input` says which field goes beside the button. */
interface ActionItem {
  key: string;
  label: string;
  title?: string;
  disabled?: boolean;
  input?: "members" | "offer" | "merc";
  inputLabel?: string;
  run: () => void;
}

/**
 * Split button: the main part runs the current action, the caret opens a menu of every action and picking
 * one makes it current. With a single action it is a plain button. Action buttons sit on the right.
 */
function ActionButton({
  actions,
  current,
  onPick,
}: {
  actions: ActionItem[];
  current: ActionItem;
  onPick: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <span className="split" ref={ref}>
      <button className="split-main" disabled={current.disabled} title={current.title} onClick={current.run}>
        {current.label}
      </button>
      {actions.length > 1 && (
        <>
          <button className="split-caret" aria-label="More actions" aria-expanded={open} onClick={() => setOpen(!open)}>
            <svg viewBox="0 0 10 6" width="10" height="6" aria-hidden="true">
              <path
                d={open ? "M1 5l4-4 4 4" : "M1 1l4 4 4-4"}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
          {open && (
            <ul className="split-menu">
              {actions.map((x) => (
                <li key={x.key}>
                  <button
                    className={x.key === current.key ? "on" : undefined}
                    disabled={x.disabled}
                    title={x.title}
                    onClick={() => {
                      onPick(x.key);
                      setOpen(false);
                    }}
                  >
                    {x.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </span>
  );
}

/** A whole-number field with themed steppers (the browser's own spinner ignores the theme). */
function NumberField({
  value,
  onChange,
  step = 1,
  label,
  title,
}: {
  value: number;
  onChange: (n: number) => void;
  step?: number;
  label: string;
  title?: string;
}) {
  const set = (n: number) => onChange(Math.max(1, Math.floor(n || 1)));
  return (
    <span className="num" title={title}>
      <input type="number" min={1} value={value} onChange={(e) => set(+e.target.value)} aria-label={label} />
      <span className="num-steps">
        <button type="button" tabIndex={-1} aria-label="More" onClick={() => set(value + step)}>
          <svg viewBox="0 0 10 6" width="10" height="6" aria-hidden="true">
            <path d="M1 5l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
        <button type="button" tabIndex={-1} aria-label="Less" onClick={() => set(value - step)}>
          <svg viewBox="0 0 10 6" width="10" height="6" aria-hidden="true">
            <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
      </span>
    </span>
  );
}

/** Crosses a name out (native <option>s cannot be styled, so combining strokes do it). */
const strike = (text: string) => [...text].map((c) => (c === " " ? c : `${c}\u0336`)).join("");

export function Dot({ color }: { color: string }) {
  return <span className="dot" style={{ background: color }} />;
}

const ORDER_LABEL: Record<MercOrder, string> = {
  bribe: "Pay off",
  coup: "Coup",
  threaten: "Lean on",
  attack: "Attack",
  community: "Win over",
};

const STAT_INFO: [keyof Merc["stats"], string, string][] = [
  ["pow", "POW", "Power: fights like 10 members per point in attacks, coups and community work."],
  ["cha", "CHA", "Charisma: worth ¥$4,000 per point as a bribe, and +4% per point on a threat."],
  ["int", "INT", "Intelligence: +3% strength and a 3% cheaper bribe per point."],
  ["tec", "TEC", "Technical: knocks 2 members per point out of a garrison before an assault."],
  ["ste", "STE", "Stealth: fewer injuries on the job."],
];

const botNote = (q: { bots?: string[] }) =>
  q.bots?.length ? ` + ${q.bots.length} bot${q.bots.length > 1 ? "s" : ""}` : "";

function describe(s: GameState, q: QueuedAction): string {
  if (q.kind === "hire") return `Recruit ${q.members} members`;
  if (q.kind === "bid") return `Bid ¥$${n0(q.credits)} for ${s.mercs[q.merc]!.name}`;
  if (q.kind === "deploy") {
    const a = s.assets[q.asset]!;
    return `${s.mercs[q.merc]!.name}: ${ORDER_LABEL[q.order].toLowerCase()} ${a.name}, ${s.world.districts[a.district]!.name}`;
  }
  if (q.kind === "truce") return `Propose a truce to ${s.gangs[q.with]!.name}`;
  if (q.kind === "borrow")
    return `Borrow ${q.members} members from ${s.gangs[q.from]!.name} (${n0(q.credits)} deposit)`;
  if (q.kind === "return" || q.kind === "forfeit") {
    const loan = s.loans.find((l) => l.id === q.loan);
    const from = loan ? s.gangs[loan.lender]!.name : "a gang";
    return q.kind === "return"
      ? `Send ${loan?.members ?? 0} borrowed members back to ${from}`
      : `Keep ${loan?.members ?? 0} members from ${from} and lose the deposit`;
  }
  if (q.kind === "license") return `License ${upgradeDef(q.upgrade)?.name ?? q.upgrade} (¥$${n0(q.credits)})`;
  if (q.kind === "refit-bot")
    return `Fit ${upgradeDef(q.module)?.name ?? q.module} to bot ${q.bot} (¥$${n0(q.credits)})`;
  if (q.kind === "move-bot") return `Move bot ${q.bot} to ${s.assets[q.to]!.name}`;
  if (q.kind === "payoff")
    return `Pay the SHPD off in ${s.world.districts[q.district]!.name}: ${q.heat} heat (¥$${n0(q.credits)})`;
  if (q.kind === "settle") {
    const w = s.shpd.warrants.find((x) => x.id === q.warrant);
    return `Settle the SHPD warrant for ${w ? s.assets[w.asset]!.name : "an asset"} (¥$${n0(q.credits)})`;
  }
  const a = s.assets[q.asset]!;
  const where = `${a.name}, ${s.world.districts[a.district]!.name}`;
  switch (q.kind) {
    case "build-bot":
      return `Build a ${upgradeDef(q.model)?.name ?? q.model} at ${where} (¥$${n0(q.credits)})`;
    case "ceo-loan":
      return `Ask ${a.title} for ¥$${n0(ceoLoanFor(a))}`;
    case "ceo-repay":
      return `Pay back ¥$${n0(q.credits)} to ${a.title}`;
    case "bribe":
      return `Pay off ${where} (¥$${n0(q.credits)})`;
    case "coup":
      return `Coup against ${where} (${q.members}${botNote(q)})`;
    case "threaten":
      return `Lean on ${where} (${q.members})`;
    case "community":
      return `Win over the locals at ${where} (${q.members}${botNote(q)})`;
    case "attack":
      return `Attack ${where} (${q.members}${botNote(q)})`;
    case "reduce":
      return `Pull ${q.members} back from ${where}`;
    case "reinforce":
      return `Send ${q.members} to hold ${where}`;
    case "withdraw":
      return `Walk away from ${where}`;
  }
}

/** Your gang's day, money, crew and net take: the header's at-a-glance readout. */
const TIER_NAME: Record<HeatTier, string> = {
  quiet: "Quiet",
  watched: "Watched",
  hunted: "Hunted",
  crackdown: "Crackdown",
  lockdown: "Lockdown",
};

/** A rival's tier, shown as a small tag. Quiet shows nothing. */
function TierTag({ tier }: { tier: HeatTier }) {
  if (tier === "quiet") return null;
  return (
    <span className={`tier-tag tier-${tier}`} title={`${SHPD_SHORT}: ${TIER_NAME[tier]}`}>
      {TIER_NAME[tier]}
    </span>
  );
}

/** Every district where `gang` has heat, hottest first, as tooltip lines. */
function heatTip(game: GameState, gang: string): string {
  const rows = game.heat[gang] ?? {};
  const total = heatTotal(rows);
  const tier = game.shpd.tiers[gang] ?? "quiet";
  const lines = Object.keys(rows)
    .filter((d) => rows[d]! > 0)
    .sort((a, b) => rows[b]! - rows[a]! || (a < b ? -1 : 1))
    .map((d) => {
      const dist = game.world.districts[d]!;
      return `${dist.name}: ${rows[d]} (policing ×${heatMultiplier(dist, precinctHolders(game.assets)[d] ?? [], gang).toFixed(2)})`;
    });
  const next = nextTier(total, tier);
  return [
    `${SHPD_SHORT} heat on you: ${total} / ${RULES.heat.max} (${TIER_NAME[tier]})`,
    ...(lines.length ? lines : ["No heat anywhere."]),
    next ? `${next.need} more for ${TIER_NAME[next.tier]}.` : "",
    `Cools ${RULES.heat.decayFlat} + ${RULES.heat.decayShare * 100}% a day in each district, ${RULES.heat.quietBonus} more on a day with no attack, coup, threat or bribe of a held official.`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** The police, set apart from the gangs: your heat in the selected district and overall. */
function ShpdCard({
  game,
  me,
  selected,
  dispatch,
}: {
  game: GameState;
  me: string;
  selected: string | null;
  dispatch: Dispatch;
}) {
  const warrants = game.shpd.warrants.filter((w) => w.gang === me);
  const [payHeat, setPayHeat] = useState(5);
  const total = heatTotal(game.heat[me]);
  const tier = game.shpd.tiers[me] ?? "quiet";
  const next = nextTier(total, tier);
  const d = selected ? game.world.districts[selected] : null;
  const here = d ? heatIn(game.heat, me, d.id) : 0;
  const holders = d ? (precinctHolders(game.assets)[d.id] ?? []) : [];
  const hereTier = d ? tierOfHeat(here) : "quiet";
  const lockHere = d ? lockdownOf(game, me, d.id) : undefined;
  const sealed = game.shpd.lockdowns.filter((l) => l.gang === me && l.until >= game.day);
  // buying heat off: whole points, as many as there are here and as many as the day's cap still allows
  const room = payoffRoom(game.queue);
  const most = d ? Math.min(payoffMax(here), room) : 0;
  const amount = Math.max(1, Math.min(payHeat, most));
  const payoff: QueuedAction | null = d ? { kind: "payoff", district: d.id, heat: amount, credits: payoffPrice(here, amount) } : null;
  const payWhy = !d
    ? "Select a district first."
    : here <= 0
      ? "No heat here."
      : validate(game, { type: "queue", action: payoff! });
  return (
    <div className="shpd-card" title={heatTip(game, me)}>
      <h3>
        <span className="shpd-badge" aria-hidden>
          ◈
        </span>
        {SHPD_NAME}
      </h3>
      {d ? (
        <>
          <div className="shpd-line">
            <span>{d.name}</span>
            <span className={`tier-${hereTier}`}>{here}</span>
          </div>
          <div className="heat-bar" aria-hidden>
            <i style={{ width: `${Math.min(100, (here / RULES.heat.max) * 100)}%` }} className={`bg-${hereTier}`} />
          </div>
          <small className="shpd-sub">
            Policing ×{heatMultiplier(d, holders, me).toFixed(2)}
            {holders.length > 0 && ` · ${holders.length} police station${holders.length > 1 ? "s" : ""}`}
            {holders.includes(me) && " (one is yours)"}
          </small>
          {lockHere ? (
            <small className="shpd-lock">
              🔒 Sealed until day {lockHere.until}: no income, no recruits, no new orders into it.
            </small>
          ) : (
            here >= RULES.heat.tiers.watched && (
              <small className="shpd-sub">Harassment: recruits −{RULES.heat.harassment * 100}% here.</small>
            )
          )}
        </>
      ) : (
        <p className="hint">Select a district to see your heat there.</p>
      )}
      <div className="shpd-line total">
        <span>All districts</span>
        <span className={`tier-${tier}`}>
          {TIER_NAME[tier]} · {total}
        </span>
      </div>
      {game.day < RULES.heat.startDay && (
        <small className="shpd-sub">The SHPD is not watching yet: heat starts on day {RULES.heat.startDay}.</small>
      )}
      <small className="shpd-sub">
        {next ? `${next.need} more for ${TIER_NAME[next.tier]}. ` : ""}
        {tierRank(tier) >= tierRank("hunted") ? "The SHPD is issuing warrants." : "Warrants start at Hunted."}
      </small>
      {sealed.map((l) => (
        <small key={l.district} className="shpd-lock">
          🔒 {game.world.districts[l.district]!.name} sealed until day {l.until}
        </small>
      ))}
      {d && here > 0 && (
        <div className="row payoff-row">
          <NumberField
            value={amount}
            onChange={setPayHeat}
            label="Heat to buy off"
            title={`Up to ${most} here today (${RULES.heat.payoff.dailyCap} a day in all). Hotter districts cost more per point.`}
          />
          <button
            disabled={payWhy !== null}
            title={payWhy ?? "Pay the SHPD to look the other way. The heat comes off at the end of the day."}
            onClick={() => dispatch({ type: "queue", action: payoff! })}
          >
            Pay off ¥${n0(payoff!.kind === "payoff" ? payoff!.credits : 0)}
          </button>
        </div>
      )}
      {warrants.map((w) => {
        const a = game.assets[w.asset]!;
        const guard = defenceOf(a, botsPower(botsOn(game.warbots, a.id), game.gangs[me]!), makeContext(game).mods[me]?.defence ?? 0);
        const settle: QueuedAction = { kind: "settle", warrant: w.id, credits: settlePrice(w.strength) };
        const settling = game.queue.some((q) => q.kind === "settle" && q.warrant === w.id);
        const why = settling ? "Settling" : validate(game, { type: "queue", action: settle });
        return (
          <div key={w.id} className={`warrant ${w.strength > guard ? "wins" : "fails"}`}>
            <span>
              🚨 {a.name}, {game.world.districts[a.district]!.name}: raid {n1(w.strength)} vs {n1(guard)}
            </span>
            <button
              disabled={why !== null}
              title={why ?? "Pay the SHPD to drop this raid."}
              onClick={() => dispatch({ type: "queue", action: settle })}
            >
              Settle ¥${n0(settle.credits)}
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** Which tier a single number of heat would be, for colouring (a district's heat is not a tier of its own). */
function tierOfHeat(h: number): HeatTier {
  let t: HeatTier = "quiet";
  for (const c of ["watched", "hunted", "crackdown", "lockdown"] as const) if (h >= tierThreshold(c)) t = c;
  return t;
}

export function HeaderStats({ game }: { game: GameState }) {
  const me = game.gangs[game.player!]!;
  const members =
    totalMembers(game.assets, me) +
    game.queue.reduce(
      (n, q) =>
        n + (q.kind === "hire" || q.kind === "reduce" || q.kind === "borrow" ? 0 : "members" in q ? q.members : 0),
      0,
    );
  const income = incomeFor(game, me.id);
  const salary = salaryFor(members + me.pendingHire);
  // interest is paid on what is left after the crew's pay, averaged over its payout interval
  const upkeep = botUpkeep(botsOf(game.warbots, me.id));
  const fees =
    Object.keys(me.licenses).reduce((n, id) => n + licenceFee(game.assets, me.id, upgradeDef(id)!), 0) /
    RULES.licenceFeeInterval;
  const left = me.credits + income - salary - upkeep;
  const interest = interestFor(left) / RULES.savingsInterval;
  const net = income - salary - upkeep - fees + interest;
  const broke = left < 0;
  const tip = `Take: +${n1(income)} / day\nCrew pay: −${n0(salary)} / day\n${upkeep > 0 ? `Bot upkeep: −${n0(upkeep)} / day\n` : ""}${fees > 0 ? `Licence fees: −${n1(fees)} / day (averaged)\n` : ""}Savings interest: +${n1(interest)} / day (${n0(RULES.savingsInterest * 100)}% of what you hold above ¥$${n0(RULES.savingsFloor)}, up to ¥$${n0(RULES.savingsCap)})${broke ? "\nThe stash won't cover the crew's pay: they'll walk." : ""}`;
  return (
    <dl className="header-stats">
      <div>
        <dt>Gang</dt>
        <dd>
          <Dot color={me.color} />
          {me.name}
        </dd>
      </div>
      <div>
        <dt>Day</dt>
        <dd>
          {game.day} / {RULES.dayLimit}
        </dd>
      </div>
      <div>
        <dt>¥$</dt>
        <dd>{n0(me.credits)}</dd>
      </div>
      <div>
        <dt>Crew</dt>
        <dd title="Idle / whole crew">
          {n0(me.free)} / {n0(members)}
        </dd>
      </div>
      <div title={heatTip(game, me.id)}>
        <dt>Heat</dt>
        <dd className={`tier-${game.shpd.tiers[me.id] ?? "quiet"}`}>
          {game.shpd.warrants.some((w) => w.gang === me.id) ? "🚨 " : ""}
          {game.shpd.lockdowns.some((l) => l.gang === me.id && l.until >= game.day) ? "🔒 " : ""}
          {heatTotal(game.heat[me.id])}
        </dd>
      </div>
      <div title={tip}>
        <dt>Net / day</dt>
        <dd className={net < 0 ? "neg" : ""}>
          {net >= 0 ? "+" : "−"}
          {n1(Math.abs(net))}
          {broke ? " ⚠" : ""}
        </dd>
      </div>
    </dl>
  );
}

/** Left column: your gang, how close you are to winning, recruiting, and today's queue. */
export function StatusPanel({
  game,
  dispatch,
  selected,
}: {
  game: GameState;
  dispatch: Dispatch;
  selected: string | null;
}) {
  const [hire, setHire] = useState(10);
  const [mercsOpen, setMercsOpen] = useState(false);
  const [talksOpen, setTalksOpen] = useState(false);
  const [upgradesOpen, setUpgradesOpen] = useState(false);
  const me = game.gangs[game.player!]!;
  const myBots = botsOf(game.warbots, me.id).length;
  const licences = Object.keys(me.licenses).length;
  const need = winThresholds(Object.keys(game.world.districts).length);
  const core = coreDistrictId(game.world);
  const held = controlledBy(game.control, me.id);
  const coreHeld = game.control[core] === me.id;
  const sweepHeld = held.length - (coreHeld ? 1 : 0);
  const mine = Object.values(game.mercs).filter((m) => m.employer === me.id).length;
  const bidsPlaced = game.queue.filter((q) => q.kind === "bid").length;

  return (
    <>
      <section>
        <h2>Regard for you</h2>
        <dl className="stats">
          {Object.keys(game.gangs)
            .sort()
            .filter((g) => g !== me.id && game.gangs[g]!.alive)
            .map((g) => (
              <Fragment key={g}>
                <dt>
                  <Dot color={game.gangs[g]!.color} />
                  <span title={leaderTip(game.gangs[g]!)}>{game.gangs[g]!.name}</span>
                </dt>
                <dd title={truceNote(game, me.id, g)}>
                  {truceBetween(game.truces, me.id, g) ? "🕊 " : ""}
                  {game.relations[g]![me.id]}
                  <TierTag tier={game.shpd.tiers[g] ?? "quiet"} />
                </dd>
              </Fragment>
            ))}
        </dl>
        <ShpdCard game={game} me={me.id} selected={selected} dispatch={dispatch} />
        <div className="row">
          <button
            title="Rivals think less of you each time you target their assets."
            onClick={() => setTalksOpen(true)}
          >
            Negotiate
          </button>
        </div>
      </section>
      {talksOpen && <NegotiationPanel game={game} dispatch={dispatch} onClose={() => setTalksOpen(false)} />}

      <section>
        <h2>Recruit</h2>
        <div className="row">
          <NumberField value={hire} onChange={setHire} label="Members to recruit" />
          <button
            title="Recruits join tomorrow."
            onClick={() => dispatch({ type: "queue", action: { kind: "hire", members: hire } })}
          >
            Recruit for ¥${n0(hire * RULES.hireCost)}
          </button>
        </div>
      </section>

      <section>
        <h2>Mercenaries</h2>
        <div className="row">
          <button title="Hire guns by sealed bid." onClick={() => setMercsOpen(true)}>
            Hire
          </button>
          {(mine > 0 || bidsPlaced > 0) && (
            <small>
              {mine > 0 ? `${mine} working for you today` : ""}
              {mine > 0 && bidsPlaced > 0 ? " · " : ""}
              {bidsPlaced > 0 ? `${bidsPlaced} bid${bidsPlaced > 1 ? "s" : ""} placed` : ""}
            </small>
          )}
        </div>
      </section>
      {mercsOpen && <MercPanel game={game} dispatch={dispatch} onClose={() => setMercsOpen(false)} />}

      <section>
        <h2>Upgrades</h2>
        <div className="row">
          <span>
            <small>
              {licences} licence{licences === 1 ? "" : "s"} · bots {myBots} / {botCap(game.control, me.id)}
            </small>
          </span>
          <button
            title="License weapons, armour, cyberware, bots and more from the corporations."
            onClick={() => setUpgradesOpen(true)}
          >
            Licences &amp; bots
          </button>
        </div>
      </section>
      {upgradesOpen && <UpgradesPanel game={game} dispatch={dispatch} onClose={() => setUpgradesOpen(false)} />}

      <section>
        <h2>Today&apos;s moves ({game.queue.length})</h2>
        {game.queue.length === 0 ? (
          <p className="hint">Nothing planned. Pick a district, line up your moves, then end the day.</p>
        ) : (
          <ul className="queue">
            {game.queue.map((q, i) => (
              <li key={i}>
                <span>{describe(game, q)}</span>
                <button onClick={() => dispatch({ type: "cancel", index: i })}>✕</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="pin-bottom">
        <h2>Hold on the city</h2>
        <small>
          Take the core and {need.core - 1} more districts ({held.length}
          {coreHeld ? "" : ", core not held"})
        </small>
        <div className={`bar${coreHeld && held.length >= need.core ? " done" : ""}`}>
          <i style={{ width: `${Math.min(100, (held.length / need.core) * 100)}%` }} />
        </div>
        <small>
          Or sweep {need.sweep} districts outside the core ({sweepHeld})
        </small>
        <div className={`bar${sweepHeld >= need.sweep ? " done" : ""}`}>
          <i style={{ width: `${Math.min(100, (sweepHeld / need.sweep) * 100)}%` }} />
        </div>
      </section>
    </>
  );
}

/** What the truce with a gang looks like today, for a tooltip or a row. */
function truceNote(game: GameState, me: string, other: string): string {
  const t = truceBetween(game.truces, me, other);
  if (t) return t.from > game.day ? `Truce starts day ${t.from}, ends day ${t.until}` : `Truce until day ${t.until}`;
  const until = game.refusedUntil[other]?.[me] ?? 0;
  return game.day < until ? `Will not talk until day ${until}` : "";
}

/** Choose gangs, then ask for a truce or a loan. Answers come at the end of the day. */
/** "Leader Name (Gang Name)", or just the gang name when no leader is set. */
function leaderLabel(g: { name: string; leader: string }): string {
  return g.leader ? `${g.leader} (${g.name})` : g.name;
}

/** Hover text for a gang name: its canon leader, when one is set. */
function leaderTip(g: { name: string; leader: string }): string | undefined {
  return g.leader ? leaderLabel(g) : undefined;
}

function NegotiationPanel({ game, dispatch, onClose }: { game: GameState; dispatch: Dispatch; onClose: () => void }) {
  const me = game.player!;
  const [picked, setPicked] = useState<string[]>([]);
  const [asks, setAsks] = useState<Record<string, number>>({});
  const rivals = Object.keys(game.gangs)
    .sort()
    .filter((g) => g !== me && game.gangs[g]!.alive);
  const chosen = rivals.filter((g) => picked.includes(g));
  const toggle = (g: string) => setPicked(picked.includes(g) ? picked.filter((x) => x !== g) : [...picked, g]);
  const canAsk = chosen.filter((g) => validate(game, { type: "queue", action: { kind: "truce", with: g } }) === null);
  const myLoans = game.loans.filter((l) => l.borrower === me);
  const decided = (id: string) =>
    game.queue.some((q) => (q.kind === "return" || q.kind === "forfeit") && q.loan === id);

  return (
    <div className="overlay" onClick={onClose}>
      <section className="talks-panel" onClick={(e) => e.stopPropagation()}>
        <div className="merc-head">
          <h2>Negotiations</h2>
          <button onClick={onClose}>Close</button>
        </div>
        <p className="hint">
          Pick the gangs to talk to. Proposals sit in today&apos;s moves and are answered when the day ends. Breaking a
          truce costs you dearly with the gang you wrong.
        </p>
        <ul className="mercs">
          {rivals.map((g) => {
            const gang = game.gangs[g]!;
            const note = truceNote(game, me, g);
            return (
              <li key={g} className="merc">
                <label className="asset-head">
                  <span className="asset-name">
                    <input type="checkbox" checked={picked.includes(g)} onChange={() => toggle(g)} />{" "}
                    <Dot color={gang.color} />
                    {leaderLabel(gang)}
                  </span>
                  <span className="asset-meta">
                    regard {game.relations[g]![me]} · truce chance {Math.round(truceChance(game, me, g) * 100)}%
                  </span>
                </label>
                {note && <div className="asset-meta">{note}</div>}
              </li>
            );
          })}
        </ul>

        <h2>Truce</h2>
        <p className="hint">
          Seven days with no attacks either way. The chance grows with their regard for you and your share of the city;
          it lifts regard on both sides if it holds. A refusal shuts that gang&apos;s door for {RULES.truceCooldownDays}{" "}
          days.
        </p>
        <button
          disabled={canAsk.length === 0}
          onClick={() => canAsk.forEach((g) => dispatch({ type: "queue", action: { kind: "truce", with: g } }))}
        >
          Propose a truce{canAsk.length > 0 ? ` to ${canAsk.length} gang${canAsk.length > 1 ? "s" : ""}` : ""}
        </button>

        <h2>Borrow members</h2>
        <p className="hint">
          Under a truce a gang lends members for the rest of it, for a deposit. You pay their wages. Send them back
          before the truce ends to get the deposit back and a better name; keep them, or fall short, and the lender
          keeps the deposit.
        </p>
        {chosen.length === 0 && <small>Pick a gang above.</small>}
        {chosen.map((g) => {
          const gang = game.gangs[g]!;
          const truce = activeTruce(game.truces, me, g, game.day);
          const ok = truce !== undefined && truce.until > game.day;
          if (!ok)
            return (
              <div key={g} className="row">
                <Dot color={gang.color} />
                <small>{gang.name}: needs a truce in force.</small>
              </div>
            );
          const terms = loanTerms(game, g, me);
          const n = Math.min(asks[g] ?? 1, Math.max(1, terms.max));
          const action: QueuedAction = { kind: "borrow", from: g, members: n, credits: n * terms.perMember };
          const why = validate(game, { type: "queue", action });
          return (
            <div key={g} className="row">
              <Dot color={gang.color} />
              <span>{leaderLabel(gang)}</span>
              <NumberField
                value={n}
                onChange={(v) => setAsks({ ...asks, [g]: v })}
                label={`Members from ${gang.name}`}
              />
              <button
                disabled={why !== null}
                title={why ?? undefined}
                onClick={() => dispatch({ type: "queue", action })}
              >
                Borrow for ¥${n0(action.credits)}
              </button>
              <small>
                up to {terms.max} · {n0(terms.perMember)} each
              </small>
            </div>
          );
        })}

        <h2>Loans you hold</h2>
        {myLoans.length === 0 ? (
          <small>None.</small>
        ) : (
          myLoans.map((l) => (
            <div key={l.id} className="row">
              <Dot color={game.gangs[l.lender]!.color} />
              <span>
                {l.members} from {game.gangs[l.lender]!.name} · due day {l.until} · deposit {n0(l.deposit)}
              </span>
              <LoanActions game={game} loan={l} dispatch={dispatch} disabled={decided(l.id)} />
            </div>
          ))
        )}
      </section>
    </div>
  );
}

/** Return or keep a borrowed crew, as one split button. */
function LoanActions({
  loan,
  dispatch,
  disabled,
}: {
  game: GameState;
  loan: GameState["loans"][number];
  dispatch: Dispatch;
  disabled: boolean;
}) {
  const [key, setKey] = useState("return");
  const actions: ActionItem[] = [
    {
      key: "return",
      label: "Return now",
      disabled,
      run: () => dispatch({ type: "queue", action: { kind: "return", loan: loan.id } }),
    },
    {
      key: "forfeit",
      label: "Keep them",
      title: "Keep the members; the lender keeps your deposit and thinks worse of you.",
      disabled,
      run: () => dispatch({ type: "queue", action: { kind: "forfeit", loan: loan.id } }),
    },
  ];
  const current = actions.find((x) => x.key === key)!;
  return <ActionButton actions={actions} current={current} onPick={setKey} />;
}

/** Every merc: stats, who has them today, and a sealed bid for tomorrow. */
function MercPanel({ game, dispatch, onClose }: { game: GameState; dispatch: Dispatch; onClose: () => void }) {
  const [bids, setBids] = useState<Record<string, number>>({});
  const me = game.player!;
  return (
    <div className="overlay" onClick={onClose}>
      <section className="merc-panel" onClick={(e) => e.stopPropagation()}>
        <div className="merc-head">
          <h2>Mercenaries</h2>
          <button onClick={onClose}>Close</button>
        </div>
        <p className="hint">
          Sealed bids: the highest takes a merc&apos;s services for tomorrow and pays it. Losing bids are refunded. Your
          credits: {n0(game.gangs[me]!.credits)}.
        </p>
        <ul className="mercs">
          {Object.keys(game.mercs)
            .sort()
            .map((id) => {
              const m = game.mercs[id]!;
              const floor = mercFloor(m.stats);
              const bid = game.queue.some((q) => q.kind === "bid" && q.merc === id);
              const open = mercAvailable(m, game.day + 1);
              const employer = m.employer ? game.gangs[m.employer]! : null;
              return (
                <li key={id} className="merc">
                  <div className="asset-head">
                    <span className="asset-name">{m.name}</span>
                    <span className="asset-meta">
                      {employer ? (
                        <>
                          <Dot color={employer.color} />
                          {m.employer === me ? "yours today" : `with ${employer.name} today`}
                        </>
                      ) : !mercAvailable(m, game.day) ? (
                        `laid up until day ${m.injuredUntil}`
                      ) : null}
                    </span>
                  </div>
                  <div className="asset-meta">{m.description}</div>
                  <div className="merc-stats">
                    {STAT_INFO.map(([k, label, tip]) => (
                      <span key={k} title={tip}>
                        {label} <b>{m.stats[k]}</b>
                      </span>
                    ))}
                  </div>
                  {open && !bid && (
                    <div className="row">
                      <NumberField
                        value={bids[id] ?? floor}
                        onChange={(n) => setBids({ ...bids, [id]: n })}
                        step={500}
                        label={`Bid for ${m.name}`}
                        title={`At least ¥$${n0(floor)}. Highest sealed bid gets ${m.name} tomorrow; losing bids are refunded.`}
                      />
                      <button
                        title={`At least ¥$${n0(floor)}. Highest sealed bid gets ${m.name} tomorrow; losing bids are refunded.`}
                        onClick={() =>
                          dispatch({ type: "queue", action: { kind: "bid", merc: id, credits: bids[id] ?? floor } })
                        }
                      >
                        Bid
                      </button>
                    </div>
                  )}
                  {bid && <div className="asset-meta">Bid placed</div>}
                  {!open && <div className="asset-meta">Out for the next few days</div>}
                </li>
              );
            })}
        </ul>
      </section>
    </div>
  );
}

function AssetRow({
  game,
  ctx,
  asset,
  dispatch,
}: {
  game: GameState;
  ctx: DayContext;
  asset: Asset;
  dispatch: Dispatch;
}) {
  const me = game.gangs[game.player!]!;
  const holder = asset.holder ? game.gangs[asset.holder]! : null;
  const mine = asset.holder === me.id;
  const debt = game.ceoLoans.find((l) => l.asset === asset.id && l.borrower === me.id);
  const rival = holder !== null && !mine;
  const street = holder === null;
  const official = asset.kind === "official";
  const spm = strengthPerMember(ctx, me.id, asset.district);
  const stationed = botsOn(game.warbots, asset.id);
  const guard = defenceOf(
    asset,
    holder ? botsPower(stationed, holder) : 0,
    holder ? (ctx.mods[holder.id]?.defence ?? 0) : 0,
  );
  const suggested = street
    ? official
      ? Math.ceil((guard * 1.2 + 1) / spm)
      : minCommit(ctx, me.id, asset)
    : rival
      ? Math.ceil((guard * 1.2 + 1) / spm)
      : 5;
  const [amount, setAmount] = useState<number | null>(null);
  const [offer, setOffer] = useState<number | null>(null);
  const value = amount ?? suggested;
  const minOffer = official && !mine ? minBribe(ctx, asset) : 0;
  const offerValue = offer ?? minOffer;
  const cost = threatenCost(asset);
  const chance = threatenChance(game.assets, me.id, asset.district);
  const queued = game.queue.some((q) => q.kind !== "build-bot" && "asset" in q && q.asset === asset.id);
  // bots standing in garrisons that have no orders today, strongest first
  const busyBots = new Set(
    game.queue.flatMap((q) => (q.kind === "move-bot" ? [q.bot] : "bots" in q && q.bots ? q.bots : [])),
  );
  const idleBots = botsOf(game.warbots, me.id)
    .filter((b) => b.asset !== null && !busyBots.has(b.id))
    .sort((x, y) => botPower(y, me) - botPower(x, me) || (x.id < y.id ? -1 : 1));
  const [botCount, setBotCount] = useState(0);
  const idleMercs = Object.keys(game.mercs)
    .sort()
    .map((k) => game.mercs[k]!)
    .filter((m) => m.employer === me.id && !game.queue.some((q) => q.kind === "deploy" && q.merc === m.id));
  const [mercPick, setMercPick] = useState<string | null>(null);
  const merc = idleMercs.find((m) => m.id === mercPick) ?? idleMercs[0];
  const maxBots = Math.min(idleBots.length, Math.floor(value / RULES.botPilots));
  const sending = Math.min(botCount, maxBots);
  const go = (k: "community" | "attack" | "coup" | "reinforce" | "reduce") => {
    const bots = idleBots.slice(0, sending).map((b) => b.id);
    dispatch({
      type: "queue",
      action:
        k === "reinforce" || k === "reduce"
          ? { kind: k, asset: asset.id, members: value }
          : { kind: k, asset: asset.id, members: value, ...(bots.length ? { bots } : {}) },
    });
    setAmount(null);
  };
  const mult = distanceMultiplierFor(ctx, me.id, asset.district);
  const sentPower = botsPower(idleBots.slice(0, sending), me);
  const strengthTip = `Strength ${n1((value + sentPower) * spm)}${mult > 1 ? ` (×${n1(1 / mult)}, far from your turf)` : ""}`;
  const membersInput = (label: string, title?: string) => (
    <NumberField value={value} onChange={setAmount} label={label} title={title} />
  );

  const queue = (action: QueuedAction) => dispatch({ type: "queue", action });
  const actions: ActionItem[] = [];
  if (street && !official)
    actions.push({
      key: "community",
      label: "Win over",
      title: `At least ${suggested} needed`,
      input: "members",
      run: () => go("community"),
    });
  if (rival && !official)
    actions.push({ key: "attack", label: "Attack", title: strengthTip, input: "members", run: () => go("attack") });
  if (official && !mine) {
    const tip = `At least ¥$${n0(minOffer)}`;
    actions.push({
      key: "bribe",
      label: street ? "Pay off" : "Outbid",
      title: tip,
      input: "offer",
      run: () => {
        queue({ kind: "bribe", asset: asset.id, credits: offerValue });
        setOffer(null);
      },
    });
    actions.push({
      key: "coup",
      label: "Coup",
      title: strengthTip,
      input: "members",
      inputLabel: "Crew for the coup",
      run: () => go("coup"),
    });
  }
  if (rival && official)
    actions.push({
      key: "threaten",
      label: `Lean on (${cost})`,
      title: `${Math.round(chance * 100)}% chance. If it fails, the whole crew is lost.`,
      run: () => queue({ kind: "threaten", asset: asset.id, members: cost }),
    });
  if (mine) {
    actions.push({ key: "reinforce", label: "Reinforce", input: "members", run: () => go("reinforce") });
    actions.push({
      key: "reduce",
      label: "Pull back",
      input: "members",
      disabled: asset.garrison <= 1,
      run: () => go("reduce"),
    });
    if (isCeo(asset) && debt)
      actions.push({
        key: "ceo-repay",
        label: `Repay ¥$${n0(debt.owed)}`,
        title: `Next interest ¥$${n0(debt.owed * RULES.ceoLoanInterest)} on day ${debt.nextDue}`,
        run: () => queue({ kind: "ceo-repay", asset: asset.id, credits: debt.owed }),
      });
    else if (isCeo(asset))
      actions.push({
        key: "ceo-loan",
        label: `Ask for a loan (¥$${n0(ceoLoanFor(asset))})`,
        title: `${n0(RULES.ceoLoanInterest * 100)}% interest every ${RULES.ceoLoanInterval} days, until repaid in full`,
        run: () => queue({ kind: "ceo-loan", asset: asset.id }),
      });
    else actions.push({ key: "withdraw", label: "Walk away", run: () => queue({ kind: "withdraw", asset: asset.id }) });
  }
  const warrant = game.shpd.warrants.find((w) => w.asset === asset.id);
  const settling = warrant !== undefined && game.queue.some((q) => q.kind === "settle" && q.warrant === warrant.id);
  if (mine && warrant && !settling) {
    const settle: QueuedAction = { kind: "settle", warrant: warrant.id, credits: settlePrice(warrant.strength) };
    const why = validate(game, { type: "queue", action: settle });
    actions.push({
      key: "settle",
      label: `Settle warrant (¥$${n0(settle.credits)})`,
      title: why ?? "Pay the SHPD to drop the raid. The district cools a little.",
      disabled: why !== null,
      run: () => queue(settle),
    });
  }
  if (mine)
    for (const def of UPGRADES.filter((u) => u.model && me.licenses[u.id] !== undefined)) {
      const build: QueuedAction = { kind: "build-bot", model: def.id, asset: asset.id, credits: def.model!.cost };
      const why = validate(game, { type: "queue", action: build });
      actions.push({
        key: `build-${def.id}`,
        label: `Build ${def.name} (¥$${n0(def.model!.cost)})`,
        title: why ?? `Strength ${def.model!.strength}, upkeep ¥$${n0(def.model!.upkeep)} a day. Arrives tomorrow.`,
        disabled: why !== null,
        run: () => queue(build),
      });
    }
  if (merc && !mine)
    for (const order of ["bribe", "coup", "threaten", "attack", "community"] as MercOrder[]) {
      const deploy: QueuedAction = { kind: "deploy", merc: merc.id, order, asset: asset.id };
      if (validate(game, { type: "queue", action: deploy }) !== null) continue;
      actions.push({
        key: `merc-${order}`,
        label: `Merc: ${ORDER_LABEL[order]}`,
        title: `${merc.name} works alone: strength ${n1(mercStrength(merc.stats))}, offer ¥$${n0(mercBribeOffer(merc.stats))}`,
        input: "merc",
        run: () => queue(deploy),
      });
    }
  const [actionKey, setActionKey] = useState<string | null>(null);
  const current =
    actions.find((x) => x.key === actionKey && !x.disabled) ?? actions.find((x) => !x.disabled) ?? actions[0]!;

  return (
    <li className="asset">
      <div className="asset-head">
        <span className="asset-name">
          {asset.hq && "★ "}
          {asset.name}
        </span>
        <span>{pct(asset.points)}</span>
      </div>
      <div className="asset-meta">
        {asset.kind === "official" ? "Official" : "Building"}
        {asset.recruiter && " · recruiting ground"}
        {holder && (
          <>
            {" · "}
            <Dot color={holder.color} />
            {holder.name}
            {" · crew "}
            {asset.garrison}
            {stationed.length > 0 &&
              ` · bots ${stationed.map((b) => upgradeDef(b.model)!.name.replace(" Bot", "")).join(", ")}`}
            {rival && ` · guard ${n1(guard)}`}
          </>
        )}
      </div>
      {warrant && (
        <div className={`warrant ${warrant.strength > guard ? "wins" : "fails"}`} title={`The ${SHPD_SHORT} raids tomorrow, after garrison orders.`}>
          🚨 {SHPD_SHORT} warrant: raid strength {n1(warrant.strength)} vs {mine ? "your" : "its"} defence {n1(guard)}
          {settling ? " · settling" : warrant.strength > guard ? " · it would fall" : " · it would hold"}
        </div>
      )}
      {!queued && actions.length > 0 && (
        <div className="row">
          {current.input === "members" && membersInput(current.inputLabel ?? "Crew to send", current.title)}
          {current.input === "offer" && (
            <NumberField value={offerValue} onChange={setOffer} step={100} label="¥$ to offer" title={current.title} />
          )}
          {current.input === "merc" && merc && (
            <select value={merc.id} onChange={(e) => setMercPick(e.target.value)} aria-label="Merc to send">
              {idleMercs.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          )}
          {(current.key === "community" || current.key === "attack" || current.key === "coup") && maxBots > 0 && (
            <select
              value={sending}
              onChange={(e) => setBotCount(+e.target.value)}
              aria-label="Bots to send along"
              title="Each bot needs one member to pilot it."
            >
              {Array.from({ length: maxBots + 1 }, (_, i) => (
                <option key={i} value={i}>
                  {i === 0 ? "No bots" : `${i} bot${i > 1 ? "s" : ""}`}
                </option>
              ))}
            </select>
          )}
          <ActionButton actions={actions} current={current} onPick={setActionKey} />
        </div>
      )}
      {queued && <div className="asset-meta">Move planned</div>}
    </li>
  );
}

/** Right column: the selected district's assets with the orders that apply to each, filterable and sorted. */
export function DistrictPanel({
  game,
  selected,
  dispatch,
}: {
  game: GameState;
  selected: string | null;
  dispatch: Dispatch;
}) {
  const ctx = makeContext(game);
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState<"value" | "gang" | "type">("value");
  const d = selected ? game.world.districts[selected] : null;
  const list = d
    ? assetIds(game.assets)
        .map((id) => game.assets[id]!)
        .filter((a) => a.district === d.id)
        .sort((a, b) => b.points - a.points || (a.id < b.id ? -1 : 1))
    : [];
  const ctrl = d ? game.control[d.id] : null;
  const share: Record<string, number> = {};
  for (const a of list) share[a.holder ?? "street"] = (share[a.holder ?? "street"] ?? 0) + a.points;
  const holderName = (a: Asset) => (a.holder ? game.gangs[a.holder]!.name : "");
  // The filter outlives district changes. It only falls back to "all" if the chosen gang is gone.
  const active = filter !== "all" && filter !== "street" && !game.gangs[filter]?.alive ? "all" : filter;
  const gangOptions = Object.keys(game.gangs).sort(
    (a, b) =>
      Number(game.gangs[b]!.alive) - Number(game.gangs[a]!.alive) ||
      (share[b] ?? 0) - (share[a] ?? 0) ||
      (a < b ? -1 : 1),
  );
  const byGang = (a: Asset, b: Asset) =>
    Number(a.holder === null) - Number(b.holder === null) || // street assets last
    holderName(a).localeCompare(holderName(b)) ||
    b.points - a.points ||
    (a.id < b.id ? -1 : 1);
  const byType = (a: Asset, b: Asset) =>
    Number(a.kind !== "official") - Number(b.kind !== "official") || // officials first, then buildings
    b.points - a.points ||
    (a.id < b.id ? -1 : 1);
  const shown = list
    .filter((a) => active === "all" || (a.holder ?? "street") === active)
    .sort(
      sort === "gang" ? byGang : sort === "type" ? byType : (a, b) => b.points - a.points || (a.id < b.id ? -1 : 1),
    );

  return (
    <>
      <section className="district-section">
        <h2>{d ? d.name : "District"}</h2>
        {!d && <p className="hint">Select a district on the map.</p>}
        {d && (
          <>
            <p className="asset-meta">
              {d.traits
                .map((t) => (d.traits.length > 1 ? `${TRAIT_LABEL[t.trait].en} ${t.weight}%` : TRAIT_LABEL[t.trait].en))
                .join(" · ")}
              {ctrl && (
                <>
                  {" · "}
                  <Dot color={game.gangs[ctrl]!.color} />
                  run by <span title={leaderTip(game.gangs[ctrl]!)}>{game.gangs[ctrl]!.name}</span>
                </>
              )}
            </p>
            <p className="asset-meta" title="How closely the SHPD watches this district. It multiplies the heat you gain here.">
              Policing ×{policingOf(d, precinctHolders(game.assets)[d.id] ?? []).toFixed(2)}
              {game.player && heatIn(game.heat, game.player, d.id) > 0 && (
                <>
                  {" · "}
                  <span className={`tier-${tierOfHeat(heatIn(game.heat, game.player, d.id))}`}>
                    your heat {heatIn(game.heat, game.player, d.id)}
                  </span>
                </>
              )}
              {game.player && lockdownOf(game, game.player, d.id) && " · 🔒 sealed"}
            </p>
            <ul className="share">
              {["street", ...Object.keys(game.gangs)]
                .sort(
                  (a, b) =>
                    Number(a !== "street" && !game.gangs[a]!.alive) - Number(b !== "street" && !game.gangs[b]!.alive) ||
                    (share[b] ?? 0) - (share[a] ?? 0) ||
                    (a < b ? -1 : 1),
                )
                .map((k) => {
                  const gang = k === "street" ? null : game.gangs[k]!;
                  const color = gang ? gang.color : "var(--nl-dim)";
                  const points = share[k] ?? 0;
                  return (
                    <li key={k} className={gang && !gang.alive ? "out" : undefined} style={{ color }}>
                      <span className="share-name">
                        <Dot color={color} />
                        {gang ? <span title={leaderTip(gang)}>{gang.name}</span> : "Street"}
                      </span>
                      <span className="share-bar">
                        <i style={{ width: `${(points / RULES.poolPoints) * 100}%`, background: color }} />
                      </span>
                      <span className="share-pts">{pct(points)}</span>
                    </li>
                  );
                })}
            </ul>
            <div className="row list-tools">
              <select value={active} onChange={(e) => setFilter(e.target.value)} aria-label="Show influence of">
                <option value="all">All influence</option>
                <option value="street">Street</option>
                {gangOptions.map((k) => {
                  const g = game.gangs[k]!;
                  return (
                    <option key={k} value={k} disabled={!g.alive}>
                      {g.alive ? g.name : `${strike(g.name)} (finished)`}
                    </option>
                  );
                })}
              </select>
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as "value" | "gang" | "type")}
                aria-label="Sort by"
              >
                <option value="value">Biggest first</option>
                <option value="gang">By gang</option>
                <option value="type">By type</option>
              </select>
            </div>
            {shown.length === 0 && <p className="hint">Nothing held here.</p>}
            <ul className="assets">
              {shown.map((a) => (
                <AssetRow key={a.id} game={game} ctx={ctx} asset={a} dispatch={dispatch} />
              ))}
            </ul>
          </>
        )}
      </section>
    </>
  );
}

/** The event log, opened from the header menu. */
export function LogPanel({ game, onClose }: { game: GameState; onClose: () => void }) {
  return (
    <div className="overlay" onClick={onClose}>
      <section className="log-panel" onClick={(e) => e.stopPropagation()}>
        <div className="merc-head">
          <h2>Word on the street</h2>
          <button onClick={onClose}>Close</button>
        </div>
        <ul className="log">
          {game.log
            .slice()
            .reverse()
            .map((e, i) => (
              <li key={i}>
                <span className="day">D{e.day}</span>
                {e.text}
              </li>
            ))}
        </ul>
      </section>
    </div>
  );
}

export function GangPick({ game, onPick }: { game: GameState; onPick: (id: string) => void }) {
  return (
    <div className="overlay">
      <section>
        <h2>CHOOSE YOUR GANG</h2>
        <p className="hint">
          Rich crews start with few hands, poor crews with many. Take the core and{" "}
          {winThresholds(Object.keys(game.world.districts).length).core - 1} more districts, or sweep{" "}
          {winThresholds(Object.keys(game.world.districts).length).sweep} outside it.
        </p>
        <div className="gangs">
          {Object.keys(game.gangs)
            .sort()
            .map((id) => {
              const g = game.gangs[id]!;
              return (
                <button key={id} className="gang-card" style={{ borderColor: g.color }} onClick={() => onPick(id)}>
                  <strong style={{ color: g.color }} title={leaderTip(g)}>
                    {g.name}
                  </strong>
                  <small>HQ: {game.world.districts[g.hq]!.name}</small>
                  <span>¥${n0(g.credits)}</span>
                  <span>{n0(totalMembers(game.assets, g))} in the crew</span>
                </button>
              );
            })}
        </div>
      </section>
    </div>
  );
}

export function GameOver({ game, onNew }: { game: GameState; onNew: () => void }) {
  if (game.status.kind !== "over") return null;
  const { winner, path } = game.status;
  const title =
    path === "player-eliminated"
      ? "Your gang is finished"
      : winner === game.player
        ? "You rule the city"
        : `${game.gangs[winner!]!.name} rules the city`;
  const how: Record<string, string> = {
    core: "by holding the core and enough of the city",
    sweep: "by sweeping the districts around the core",
    "last-standing": "as the last gang standing",
    "day-limit": `at the ${RULES.dayLimit}-day limit, with the most districts`,
    "player-eliminated": "Your gang no longer controls a district.",
  };
  return (
    <div className="overlay">
      <section>
        <h2>{title}</h2>
        <p>{how[path]}</p>
        <p className="hint">Day {game.day}.</p>
        <button className="primary" onClick={onNew}>
          Start over
        </button>
      </section>
    </div>
  );
}
