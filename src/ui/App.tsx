import { useMemo, useState } from "react";
import { InvalidActionError, generateGame, step, type GameState } from "../core";
import { CityMap, type Owner } from "./map/CityMap";
import { DistrictPanel, GameOver, GangPick, LogPanel, StatusPanel, type Dispatch } from "./panels";

const DEFAULT_SEED = "neo-lanterns";

export function App() {
  const [game, setGame] = useState<GameState>(() => generateGame(DEFAULT_SEED));
  const [selected, setSelected] = useState<string | null>(null);
  const [newGameOpen, setNewGameOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [seedInput, setSeedInput] = useState(DEFAULT_SEED);
  const [error, setError] = useState<string | null>(null);

  const dispatch: Dispatch = (action) => {
    try {
      setGame(step(game, action)); // outside an updater, so a rejected order is caught here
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
          <div className="menu-item">
            <button aria-expanded={newGameOpen} onClick={() => setNewGameOpen((o) => !o)}>
              New game ▾
            </button>
            {newGameOpen && (
              <form
                className="dropdown"
                onSubmit={(e) => {
                  e.preventDefault();
                  newGame(seedInput);
                }}
              >
                <label className="dim" htmlFor="seed">
                  Seed
                </label>
                <input id="seed" value={seedInput} onChange={(e) => setSeedInput(e.target.value)} autoFocus />
                <button className="primary" type="submit">
                  Generate
                </button>
              </form>
            )}
          </div>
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
          {error && <span className="error">{error}</span>}
        </nav>
        <div className="status dim">
          <span>Seed: {game.seed}</span>
          <span>{Object.keys(game.world.districts).length} districts</span>
          <span>{Object.keys(game.gangs).length} gangs</span>
        </div>
        <button className="primary" disabled={!playing} onClick={() => dispatch({ type: "end-turn" })}>
          End day{playing ? ` ${game.day}` : ""}
        </button>
      </header>

      <main className="stage">
        <aside className="column" aria-label="Your gang">
          {playing && game.player && <StatusPanel game={game} dispatch={dispatch} />}
        </aside>
        <div className="map-wrap">
          <CityMap world={game.world} owners={owners} selected={selected} onSelect={setSelected} />
        </div>
        <aside className="column" aria-label="District">
          {game.player && <DistrictPanel game={game} selected={selected} dispatch={dispatch} />}
        </aside>
      </main>

      {logOpen && <LogPanel game={game} onClose={() => setLogOpen(false)} />}

      {game.status.kind === "picking" && (
        <GangPick game={game} onPick={(gang) => dispatch({ type: "choose-gang", gang })} />
      )}
      <GameOver game={game} onNew={() => newGame(Date.now().toString(36))} />
    </div>
  );
}
