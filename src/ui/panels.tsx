import { useState } from "react";
import {
  RULES,
  assetIds,
  controlledBy,
  coreDistrictId,
  defenceOf,
  distanceMultiplierFor,
  incomeFor,
  makeContext,
  minBribe,
  minCommit,
  threatenChance,
  threatenCost,
  salaryFor,
  strengthPerMember,
  totalMembers,
  winThresholds,
  type Asset,
  type DayContext,
  type GameState,
  type QueuedAction,
} from "../core";

export type Dispatch = (action: Parameters<typeof import("../core").step>[1]) => void;

const n0 = (x: number) => Math.round(x).toLocaleString();
const n1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString();
/** Influence points of a district (1,000 in all) as a percentage. */
const pct = (points: number) => `${n1((points / RULES.poolPoints) * 100)}%`;

export function Dot({ color }: { color: string }) {
  return <span className="dot" style={{ background: color }} />;
}

function describe(s: GameState, q: QueuedAction): string {
  if (q.kind === "hire") return `Recruit ${q.members} members`;
  const a = s.assets[q.asset]!;
  const where = `${a.name}, ${s.world.districts[a.district]!.name}`;
  switch (q.kind) {
    case "bribe":
      return `Pay off ${where} (${n0(q.credits)} credits)`;
    case "coup":
      return `Coup against ${where} (${q.members})`;
    case "threaten":
      return `Lean on ${where} (${q.members})`;
    case "community":
      return `Win over the locals at ${where} (${q.members})`;
    case "attack":
      return `Attack ${where} (${q.members})`;
    case "reduce":
      return `Pull ${q.members} back from ${where}`;
    case "reinforce":
      return `Send ${q.members} to hold ${where}`;
    case "withdraw":
      return `Walk away from ${where}`;
  }
}

/** Left column: your gang, how close you are to winning, recruiting, and today's queue. */
export function StatusPanel({ game, dispatch }: { game: GameState; dispatch: Dispatch }) {
  const [hire, setHire] = useState(10);
  const me = game.gangs[game.player!]!;
  const members =
    totalMembers(game.assets, me) +
    game.queue.reduce((n, q) => n + (q.kind === "hire" || q.kind === "reduce" ? 0 : "members" in q ? q.members : 0), 0);
  const income = incomeFor(game, me.id);
  const salary = salaryFor(members + me.pendingHire);
  const need = winThresholds(Object.keys(game.world.districts).length);
  const core = coreDistrictId(game.world);
  const held = controlledBy(game.control, me.id);
  const coreHeld = game.control[core] === me.id;
  const sweepHeld = held.length - (coreHeld ? 1 : 0);
  const net = income - salary;

  return (
    <>
      <section>
        <h2>
          <Dot color={me.color} />
          {me.name}
        </h2>
        <dl className="stats">
          <dt>Day</dt>
          <dd>
            {game.day} / {RULES.dayLimit}
          </dd>
          <dt>Credits</dt>
          <dd>{n0(me.credits)}</dd>
          <dt>Idle crew</dt>
          <dd>{n0(me.free)}</dd>
          <dt>Whole crew</dt>
          <dd>{n0(members)}</dd>
          <dt>Take / day</dt>
          <dd>+{n1(income)}</dd>
          <dt>Crew pay / day</dt>
          <dd>−{n0(salary)}</dd>
          <dt>Net / day</dt>
          <dd className={net < 0 ? "neg" : ""}>
            {net >= 0 ? "+" : "−"}
            {n1(Math.abs(net))}
          </dd>
        </dl>
        {me.credits + net < 0 && <p className="error">The stash won't cover the crew's pay: they'll walk.</p>}
      </section>

      <section>
        <h2>Hold on the city</h2>
        <small>
          Take the core and {need.core} districts ({held.length}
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

      <section>
        <h2>Recruit</h2>
        <div className="row">
          <input
            type="number"
            min={1}
            value={hire}
            onChange={(e) => setHire(Math.max(1, Math.floor(+e.target.value || 1)))}
            aria-label="Members to recruit"
          />
          <button onClick={() => dispatch({ type: "queue", action: { kind: "hire", members: hire } })}>
            Recruit for {n0(hire * RULES.hireCost)}
          </button>
        </div>
        <small>Recruits join tomorrow.</small>
      </section>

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
    </>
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
  const rival = holder !== null && !mine;
  const street = holder === null;
  const official = asset.kind === "official";
  const spm = strengthPerMember(ctx, me.id, asset.district);
  const suggested = street
    ? official
      ? Math.ceil((defenceOf(asset) * 1.2 + 1) / spm)
      : minCommit(ctx, me.id, asset)
    : rival
      ? Math.ceil((defenceOf(asset) * 1.2 + 1) / spm)
      : 5;
  const [amount, setAmount] = useState<number | null>(null);
  const [offer, setOffer] = useState<number | null>(null);
  const value = amount ?? suggested;
  const minOffer = official && !mine ? minBribe(ctx, asset) : 0;
  const offerValue = offer ?? minOffer;
  const cost = threatenCost(asset);
  const chance = threatenChance(game.assets, me.id, asset.district);
  const queued = game.queue.some((q) => "asset" in q && q.asset === asset.id);
  const go = (k: "community" | "attack" | "coup" | "reinforce" | "reduce") => {
    dispatch({ type: "queue", action: { kind: k, asset: asset.id, members: value } });
    setAmount(null);
  };
  const mult = distanceMultiplierFor(ctx, me.id, asset.district);
  const strengthTip = `Strength ${n1(value * spm)}${mult > 1 ? ` (×${n1(1 / mult)}, far from your turf)` : ""}`;
  const membersInput = (label: string, title?: string) => (
    <input
      title={title}
      type="number"
      min={1}
      value={value}
      onChange={(e) => setAmount(Math.max(1, Math.floor(+e.target.value || 1)))}
      aria-label={label}
    />
  );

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
        {asset.recruiter && " · recruiting ground"} ·{" "}
        {holder ? (
          <>
            <Dot color={holder.color} />
            {holder.name}
            {" · crew "}
            {asset.garrison}
            {rival && ` · guard ${n1(defenceOf(asset))}`}
          </>
        ) : (
          "Nobody's"
        )}
      </div>
      {!queued && (
        <div className="row">
          {street && !official && (
            <>
              {membersInput("Crew to send", `At least ${suggested} needed`)}
              <button title={`At least ${suggested} needed`} onClick={() => go("community")}>
                Win over
              </button>
            </>
          )}
          {rival && !official && (
            <>
              {membersInput("Crew to send", strengthTip)}
              <button title={strengthTip} onClick={() => go("attack")}>
                Attack
              </button>
            </>
          )}
          {official && !mine && (
            <>
              <input
                type="number"
                min={minOffer}
                value={offerValue}
                onChange={(e) => setOffer(Math.max(1, Math.floor(+e.target.value || 1)))}
                aria-label="Credits to offer"
                title={`At least ${n0(minOffer)} credits`}
              />
              <button
                title={`At least ${n0(minOffer)} credits`}
                onClick={() => {
                  dispatch({ type: "queue", action: { kind: "bribe", asset: asset.id, credits: offerValue } });
                  setOffer(null);
                }}
              >
                {street ? "Pay off" : "Outbid"}
              </button>
            </>
          )}
          {official && !mine && (
            <>
              {membersInput("Crew for the coup", strengthTip)}
              <button title={strengthTip} onClick={() => go("coup")}>
                Coup
              </button>
            </>
          )}
          {rival && official && (
            <>
              <button
                title={`${Math.round(chance * 100)}% chance. If it fails, the whole crew is lost.`}
                onClick={() =>
                  dispatch({ type: "queue", action: { kind: "threaten", asset: asset.id, members: cost } })
                }
              >
                Lean on ({cost})
              </button>
            </>
          )}
          {mine && (
            <>
              {membersInput("Crew to send")}
              <button onClick={() => go("reinforce")}>Reinforce</button>
              <button disabled={asset.garrison <= 1} onClick={() => go("reduce")}>
                Pull back
              </button>
              <button onClick={() => dispatch({ type: "queue", action: { kind: "withdraw", asset: asset.id } })}>
                Walk away
              </button>
            </>
          )}
        </div>
      )}
      {queued && <div className="asset-meta">Move planned</div>}
    </li>
  );
}

/** Right column: the selected district's assets with the orders that apply to each, then the event log. */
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

  return (
    <>
      <section>
        <h2>{d ? d.name : "District"}</h2>
        {!d && <p className="hint">Select a district on the map.</p>}
        {d && (
          <>
            <p className="asset-meta">
              {d.trait === "none" ? "Ordinary turf" : d.trait} ·{" "}
              {ctrl ? (
                <>
                  <Dot color={game.gangs[ctrl]!.color} />
                  run by {game.gangs[ctrl]!.name}
                </>
              ) : (
                "nobody's turf"
              )}
            </p>
            <ul className="share">
              {Object.keys(share)
                .sort((a, b) => share[b]! - share[a]!)
                .map((k) => {
                  const color = k === "street" ? "var(--nl-dim)" : game.gangs[k]!.color;
                  return (
                    <li key={k} style={{ color }}>
                      <span className="share-name">
                        <Dot color={color} />
                        {k === "street" ? "Street" : game.gangs[k]!.name}
                      </span>
                      <span className="share-bar">
                        <i style={{ width: `${(share[k]! / RULES.poolPoints) * 100}%`, background: color }} />
                      </span>
                      <span className="share-pts">{pct(share[k]!)}</span>
                    </li>
                  );
                })}
            </ul>
            <ul className="assets">
              {list.map((a) => (
                <AssetRow key={a.id} game={game} ctx={ctx} asset={a} dispatch={dispatch} />
              ))}
            </ul>
          </>
        )}
      </section>
      <section>
        <h2>Word on the street</h2>
        <ul className="log">
          {game.log
            .slice(-14)
            .reverse()
            .map((e, i) => (
              <li key={i}>
                <span className="day">D{e.day}</span>
                {e.text}
              </li>
            ))}
        </ul>
      </section>
    </>
  );
}

export function GangPick({ game, onPick }: { game: GameState; onPick: (id: string) => void }) {
  return (
    <div className="overlay">
      <section>
        <h2>CHOOSE YOUR GANG</h2>
        <p className="hint">
          Rich crews start with few hands, poor crews with many. Take the core and{" "}
          {winThresholds(Object.keys(game.world.districts).length).core} districts, or sweep everything around it.
        </p>
        <div className="gangs">
          {Object.keys(game.gangs)
            .sort()
            .map((id) => {
              const g = game.gangs[id]!;
              return (
                <button key={id} className="gang-card" style={{ borderColor: g.color }} onClick={() => onPick(id)}>
                  <strong style={{ color: g.color }}>{g.name}</strong>
                  <small>HQ: {game.world.districts[g.hq]!.name}</small>
                  <span>{n0(g.credits)} credits</span>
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
