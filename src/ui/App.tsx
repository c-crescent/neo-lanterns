import { useState } from "react";
import { generateWorld } from "../core";
import { CityMap } from "./map/CityMap";

const DEFAULT_SEED = "neo-lanterns";

export function App() {
  const [world, setWorld] = useState(() => generateWorld(DEFAULT_SEED));
  const [selected, setSelected] = useState<string | null>(null);
  const [newGameOpen, setNewGameOpen] = useState(false);
  const [seedInput, setSeedInput] = useState(DEFAULT_SEED);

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
                  setSelected(null);
                  setNewGameOpen(false);
                  setWorld(generateWorld(seedInput));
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
        </nav>
        <div className="status dim">
          <span>Seed: {world.seed}</span>
          <span>{Object.keys(world.districts).length} districts</span>
        </div>
      </header>

      <main className="stage">
        <aside className="column" aria-label="Left column" />
        <div className="map-wrap">
          <CityMap world={world} selected={selected} onSelect={setSelected} />
        </div>
        <aside className="column" aria-label="Right column" />
      </main>
    </div>
  );
}
