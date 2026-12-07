import { useMemo, useRef, useState } from "react";
import { InvalidActionError, generateGame, step, type GameState } from "../core";
import { CityMap, type Owner } from "./map/CityMap";
import { DistrictPanel, GameOver, GangPick, HeaderStats, LogPanel, StatusPanel, type Dispatch } from "./panels";

const randomSeed = () => Date.now().toString(36);

export function App() {
  const [game, setGame] = useState<GameState>(() => generateGame(randomSeed()));
  const [selected, setSelected] = useState<string | null>(null);
  const [heatOn, setHeatOn] = useState(false);
  const [newGameOpen, setNewGameOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [seedInput, setSeedInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  // The latest state, so a panel can send several orders in a row before React re-renders.
  const latest = useRef(game);
  latest.current = game;
  const dispatch: Dispatch = (action) => {
    try {
      const next = step(latest.current, action); // outside an updater, so a rejected order is caught here
      latest.current = next;
      setGame(next);
      setError(null);
    } catch (e) {
      if (!(e instanceof InvalidActionError)) throw e;
      setError(e.message);
    }
  };

  const owners = useMemo(() => {
    const out: Record<string, Owner | undefined> = {};
    for (const [d, g] of Object.entries(game.control)) {
      if (g) out[d] = { color: game.gangs[g]!.color, name: game.gangs[g]!.name, hq: game.gangs[g]!.hq === d };
    }
    return out;
  }, [game.control, game.gangs]);

  const warrantCounts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const w of game.shpd.warrants) {
      const d = game.assets[w.asset]?.district;
      if (d) out[d] = (out[d] ?? 0) + 1;
    }
    return out;
  }, [game.shpd.warrants, game.assets]);

  const locks = useMemo(
    () =>
      new Set(
        game.shpd.lockdowns.filter((l) => l.gang === game.player && l.until >= game.day).map((l) => l.district),
      ),
    [game.shpd.lockdowns, game.player, game.day],
  );

  const playing = game.status.kind === "playing";
  const newGame = (seed: string) => {
    setGame(generateGame(seed));
    setSelected(null);
    setError(null);
    setNewGameOpen(false);
  };

  return (
    <div className="shell">
      <header className="header">
        <h1 className="title">NEO LANTERNS</h1>
        <nav className="menu" aria-label="Game menu">
          <button
            className="icon-btn"
            disabled={!game.player}
            onClick={() => setLogOpen(true)}
            aria-label="Word on the street"
            title="Word on the street"
          >
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4 5h13v14H6a2 2 0 0 1-2-2z" />
              <path d="M17 9h3v8a2 2 0 0 1-2 2" />
              <path d="M8 9h5M8 13h5" />
            </svg>
          </button>
          <div className="menu-item">
            <button
              className="icon-btn"
              aria-expanded={newGameOpen}
              onClick={() => setNewGameOpen((o) => !o)}
              aria-label="Settings"
              title="Settings"
            >
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="3" />
                <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" />
              </svg>
            </button>
            {newGameOpen && (
              <form
                className="dropdown"
                onSubmit={(e) => {
                  e.preventDefault();
                  newGame(seedInput.trim() || randomSeed());
                }}
              >
                <div className="dim">Current seed: {game.seed}</div>
                <label className="dim" htmlFor="seed">
                  Seed
                </label>
                <input
                  id="seed"
                  placeholder="random"
                  value={seedInput}
                  onChange={(e) => setSeedInput(e.target.value)}
                  autoFocus
                />
                <button className="primary" type="submit">
                  New game
                </button>
              </form>
            )}
          </div>
          {error && <span className="error">{error}</span>}
        </nav>
        <div className="header-right">
          {playing && <HeaderStats game={game} />}
          <button className="primary" disabled={!playing} onClick={() => dispatch({ type: "end-turn" })}>
            End day{playing ? ` ${game.day}` : ""}
          </button>
        </div>
      </header>

      <main className="stage">
        <aside className="column" aria-label="Your gang">
          {playing && game.player && <StatusPanel game={game} dispatch={dispatch} selected={selected} />}
        </aside>
        <div className="map-wrap">
          {playing && (
            <button
              className={`heat-toggle${heatOn ? " on" : ""}`}
              aria-pressed={heatOn}
              title="Shade each district by how much heat you have there."
              onClick={() => setHeatOn((v) => !v)}
            >
              ◈ Heat
            </button>
          )}
          <CityMap
            world={game.world}
            owners={owners}
            {...(playing && heatOn && game.player ? { heat: game.heat[game.player] ?? {} } : {})}
            warrants={warrantCounts}
            locks={locks}
            selected={selected}
            onSelect={setSelected}
          />
        </div>
        <aside className="column" aria-label="District">
          {game.player && <DistrictPanel game={game} selected={selected} dispatch={dispatch} />}
        </aside>
      </main>

      {logOpen && <LogPanel game={game} onClose={() => setLogOpen(false)} />}

      {game.status.kind === "picking" && (
        <GangPick game={game} onPick={(gang) => dispatch({ type: "choose-gang", gang })} />
      )}
      <GameOver game={game} onNew={() => newGame(randomSeed())} />
    </div>
  );
}
