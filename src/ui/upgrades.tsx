import { useState } from "react";
import {
  RULES,
  UPGRADES,
  assetIds,
  botCap,
  botPower,
  botUpkeep,
  botsOf,
  holdsCeoOf,
  licenceFee,
  licencePrice,
  upgradeDef,
  validate,
  type GameState,
  type QueuedAction,
  type UpgradeDef,
  type WarBot,
} from "../core";
import { Dot, type Dispatch } from "./panels";

const n0 = (x: number) => Math.round(x).toLocaleString();
const pc = (x: number) => `${Math.round(x * 100)}%`;

/** One line saying what an upgrade does. */
export function describeEffect(def: UpgradeDef): string {
  const parts: string[] = [];
  const m = def.mods ?? {};
  if (m.strength) parts.push(`+${pc(m.strength)} strength in attacks, coups and community work`);
  if (m.defence) parts.push(`+${pc(m.defence)} defence on everything you hold`);
  if (m.casualty) parts.push(`−${pc(m.casualty)} casualties`);
  if (m.distance) parts.push(`−${pc(m.distance)} of the penalty for fighting far from home`);
  if (m.bribe) parts.push(`−${pc(m.bribe)} bribe cost`);
  if (m.recruits) parts.push(`+${pc(m.recruits)} daily recruits`);
  if (m.threat) parts.push(`+${pc(m.threat)} chance for threats`);
  if (m.knock) parts.push(`knocks ${m.knock} members out of a garrison before an assault`);
  if (def.model)
    parts.push(
      `strength ${def.model.strength}, ¥$${n0(def.model.cost)} to build, ¥$${n0(def.model.upkeep)} a day, needs a pilot`,
    );
  if (def.module) {
    if (def.module.strength) parts.push(`+${pc(def.module.strength)} bot strength`);
    if (def.module.survive) parts.push(`−${pc(def.module.survive)} chance of being destroyed`);
    parts.push(`¥$${n0(def.module.cost)} per bot`);
  }
  return parts.join(" · ");
}

const CATEGORY_LABEL: Record<UpgradeDef["category"], string> = {
  weapons: "Weapons",
  armour: "Armour",
  cyberware: "Cyberware",
  "war-bots": "War Bot",
  grenades: "Grenades",
  vehicles: "Vehicles",
};

/** A bot you own: its modules, where it stands, and the orders that fit it or move it. */
function BotRow({ game, bot, dispatch }: { game: GameState; bot: WarBot; dispatch: Dispatch }) {
  const me = game.gangs[game.player!]!;
  const [fit, setFit] = useState("");
  const [to, setTo] = useState("");
  const model = upgradeDef(bot.model)!;
  const at = bot.asset ? game.assets[bot.asset] : undefined;
  const fits = UPGRADES.filter(
    (d) =>
      d.module &&
      validate(game, {
        type: "queue",
        action: { kind: "refit-bot", bot: bot.id, module: d.id, credits: d.module.cost },
      }) === null,
  );
  const moves = assetIds(game.assets)
    .map((id) => game.assets[id]!)
    .filter((a) => validate(game, { type: "queue", action: { kind: "move-bot", bot: bot.id, to: a.id } }) === null);
  const fitId = fits.some((d) => d.id === fit) ? fit : (fits[0]?.id ?? "");
  const toId = moves.some((a) => a.id === to) ? to : (moves[0]?.id ?? "");
  const queued = game.queue.filter(
    (q): q is Extract<QueuedAction, { kind: "move-bot" | "refit-bot" }> =>
      (q.kind === "move-bot" || q.kind === "refit-bot") && q.bot === bot.id,
  );
  const sent = game.queue.some((q) => "bots" in q && q.bots?.includes(bot.id));
  const dead = bot.modules.filter((m) => me.licenses[m] === undefined);
  return (
    <li className="merc">
      <div className="asset-head">
        <span className="asset-name">
          {model.name} <small>#{bot.id.slice(2)}</small>
        </span>
        <span className="asset-meta">strength {botPower(bot, me)}</span>
      </div>
      <div className="asset-meta">
        {at ? `at ${at.name}, ${game.world.districts[at.district]!.name}` : "on a job"}
        {bot.modules.length > 0 &&
          ` · ${bot.modules.map((m) => upgradeDef(m)!.name + (dead.includes(m) ? " (licence lapsed)" : "")).join(", ")}`}
        {sent && " · sent out today"}
      </div>
      {queued.length === 0 && !sent && (
        <div className="row">
          <select
            value={fitId}
            disabled={fits.length === 0}
            onChange={(e) => setFit(e.target.value)}
            aria-label="Module to fit"
          >
            {fits.length === 0 && <option value="">No module to fit</option>}
            {fits.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} (¥${n0(d.module!.cost)})
              </option>
            ))}
          </select>
          <button
            disabled={!fitId}
            onClick={() =>
              dispatch({
                type: "queue",
                action: { kind: "refit-bot", bot: bot.id, module: fitId, credits: upgradeDef(fitId)!.module!.cost },
              })
            }
          >
            Fit
          </button>
        </div>
      )}
      {queued.length === 0 && !sent && (
        <div className="row">
          <select
            value={toId}
            disabled={moves.length === 0}
            onChange={(e) => setTo(e.target.value)}
            aria-label="Garrison to move to"
          >
            {moves.length === 0 && <option value="">No garrison has room</option>}
            {moves.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}, {game.world.districts[a.district]!.name}
              </option>
            ))}
          </select>
          <button
            disabled={!toId}
            onClick={() => dispatch({ type: "queue", action: { kind: "move-bot", bot: bot.id, to: toId } })}
          >
            Move
          </button>
        </div>
      )}
      {queued.length > 0 && <div className="asset-meta">Orders planned</div>}
    </li>
  );
}

/** Licences by corporation, your bots, and what your rivals have bought. */
export function UpgradesPanel({
  game,
  dispatch,
  onClose,
}: {
  game: GameState;
  dispatch: Dispatch;
  onClose: () => void;
}) {
  const me = game.gangs[game.player!]!;
  const bots = botsOf(game.warbots, me.id);
  const [type, setType] = useState<UpgradeDef["category"] | "all">("all");
  const listed = type === "all" ? UPGRADES : UPGRADES.filter((u) => u.category === type);
  const corps = [...new Set(listed.map((u) => u.corp))].sort();
  const fees = Object.keys(me.licenses)
    .sort()
    .reduce((n, id) => n + licenceFee(game.assets, me.id, upgradeDef(id)!), 0);
  const rivals = Object.keys(game.gangs)
    .sort()
    .filter((g) => g !== me.id && game.gangs[g]!.alive);

  return (
    <div className="overlay" onClick={onClose}>
      <section className="upgrades-panel" onClick={(e) => e.stopPropagation()}>
        <div className="merc-head">
          <h2>Upgrades</h2>
          <button onClick={onClose}>Close</button>
        </div>
        <p className="hint">
          Every upgrade is licensed from a corporation: a price now, then a fee every {RULES.licenceFeeInterval} days
          or the licence lapses. Holding a corporation&apos;s CEO seat takes {pc(RULES.ceoLicenceDiscount)} off both.
          Licences start working tomorrow. Your credits: ¥${n0(me.credits)} · weekly fees ¥${n0(fees)} · bots{" "}
          {bots.length} / {botCap(game.control, me.id)} (¥${n0(botUpkeep(bots))} a day).
        </p>
        <div className="row list-tools">
          <select value={type} onChange={(e) => setType(e.target.value as typeof type)} aria-label="Upgrade type">
            <option value="all">All types</option>
            {Object.entries(CATEGORY_LABEL).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="upgrades-body">
          {corps.map((corp) => {
            const discount = holdsCeoOf(game.assets, me.id, corp);
            return (
              <div key={corp}>
                <h2>
                  {corp}
                  {discount && <small title="You hold this corporation's CEO seat"> · your CEO: −{pc(RULES.ceoLicenceDiscount)}</small>}
                </h2>
                <ul className="mercs">
                  {listed.filter((u) => u.corp === corp).map((u) => {
                    const price = licencePrice(game.assets, me.id, u);
                    const fee = licenceFee(game.assets, me.id, u);
                    const due = me.licenses[u.id];
                    const action: QueuedAction = { kind: "license", upgrade: u.id, credits: price };
                    const queued = game.queue.some((q) => q.kind === "license" && q.upgrade === u.id);
                    const why = due === undefined && !queued ? validate(game, { type: "queue", action }) : null;
                    return (
                      <li key={u.id} className="merc">
                        <div className="asset-head">
                          <span className="asset-name">
                            {u.name} <small>{CATEGORY_LABEL[u.category]} · tier {u.tier}</small>
                          </span>
                          <span className="asset-meta">
                            {discount && <s>¥${n0(u.price)}</s>} ¥${n0(price)} · fee ¥${n0(fee)}
                          </span>
                        </div>
                        <div className="asset-meta">{describeEffect(u)}</div>
                        {due !== undefined && <div className="asset-meta">Licensed · next fee on day {due}</div>}
                        {queued && <div className="asset-meta">Licence planned</div>}
                        {due === undefined && !queued && (
                          <div className="row">
                            {why && (
                              <span>
                                <small>{why}</small>
                              </span>
                            )}
                            <button disabled={why !== null} title={why ?? undefined} onClick={() => dispatch({ type: "queue", action })}>
                              License
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}

          <h2>Your war bots</h2>
          {bots.length === 0 && (
            <p className="hint">
              None yet. License a bot model, then build one into a garrison from an asset you hold (it needs a ganger,
              and a pilot to take it out).
            </p>
          )}
          <ul className="mercs">
            {bots.map((b) => (
              <BotRow key={b.id} game={game} bot={b} dispatch={dispatch} />
            ))}
          </ul>

          <h2>Rivals</h2>
          <ul className="mercs">
            {rivals.map((g) => {
              const gang = game.gangs[g]!;
              const theirs = botsOf(game.warbots, g);
              const held = Object.keys(gang.licenses).sort();
              return (
                <li key={g} className="merc">
                  <div className="asset-head">
                    <span className="asset-name">
                      <Dot color={gang.color} />
                      {gang.name}
                    </span>
                    <span className="asset-meta">
                      {theirs.length} bot{theirs.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="asset-meta">
                    {held.length ? held.map((id) => upgradeDef(id)!.name).join(", ") : "No licences"}
                  </div>
                  {theirs.length > 0 && (
                    <div className="asset-meta">
                      {theirs
                        .map((b) => upgradeDef(b.model)!.name + (b.modules.length ? ` (${b.modules.length} mod)` : ""))
                        .join(", ")}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    </div>
  );
}
