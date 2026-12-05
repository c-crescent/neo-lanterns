import { useMemo, useState } from "react";
import { PUSH_COST, createSave, migrateSave, replay, step, validate, type Action, type GameState } from "../core";
import { CityMap } from "./CityMap";

const SAVE_KEY = "neo-lanterns-save";

interface Run {
  seed: string;
  actions: Action[];
  state: GameState;
}

const newRun = (seed: string): Run => ({ seed, actions: [], state: replay(seed, []) });

export function App() {
  const [seedInput, setSeedInput] = useState("night-city-42");
  const [run, setRun] = useState<Run>(() => newRun(seedInput));
  const [selected, setSelected] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const { state } = run;
  const dispatch = (a: Action) => {
    const err = validate(state, a);
    if (err) return setMessage(err);
    setMessage("");
    setRun({ ...run, actions: [...run.actions, a], state: step(state, a) });
  };

  const save = () => {
    localStorage.setItem(SAVE_KEY, JSON.stringify(createSave(run.seed, {}, run.actions)));
    setMessage(`Saved (${run.actions.length} actions).`);
  };
  const load = () => {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return setMessage("No save found.");
      const s = migrateSave(JSON.parse(raw));
      setRun({ seed: s.seed, actions: s.actions, state: replay(s.seed, s.actions, s.options) });
      setSeedInput(s.seed);
      setMessage("Loaded.");
    } catch (e) {
      setMessage(`Load failed: ${(e as Error).message}`);
    }
  };

  const district = selected ? state.districts[selected] : null;
  const pushAction = useMemo<Action | null>(
    () => (selected ? { type: "push-influence", district: selected } : null),
    [selected],
  );
  const pushError = pushAction ? validate(state, pushAction) : "select a district";

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 340px", height: "100vh" }}>
      <CityMap state={state} selected={selected} onSelect={setSelected} />
      <aside style={{ padding: 16, borderLeft: "1px solid #2a2a40", overflowY: "auto" }}>
        <h2 style={{ marginTop: 0 }}>NEO LANTERNS · turn {state.turn}</h2>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          <input value={seedInput} onChange={(e) => setSeedInput(e.target.value)} />
          <button
            onClick={() => {
              setRun(newRun(seedInput));
              setSelected(null);
            }}
          >
            New
          </button>
          <button onClick={() => dispatch({ type: "end-turn" })}>End turn</button>
          <button onClick={save}>Save</button>
          <button onClick={load}>Load</button>
        </div>
        {message && <p style={{ color: "#ffb43a" }}>{message}</p>}

        <h3>Factions</h3>
        {Object.values(state.factions).map((f) => (
          <div key={f.id} style={{ color: f.color }}>
            {f.isPlayer ? "▶ " : ""}
            {f.name} · ¤{f.credits}
          </div>
        ))}

        {district && (
          <>
            <h3>{district.name}</h3>
            <div>Owner: {district.owner ? state.factions[district.owner]!.name : "unclaimed"}</div>
            <div>
              Income: ¤{district.income} · Trait: {district.trait}
            </div>
            {Object.entries(district.influence).map(([fid, v]) => (
              <div key={fid} style={{ color: state.factions[fid]!.color }}>
                {state.factions[fid]!.name}: {v}
              </div>
            ))}
            <button disabled={!!pushError} title={pushError ?? ""} onClick={() => pushAction && dispatch(pushAction)}>
              Push influence (¤{PUSH_COST})
            </button>
          </>
        )}

        <h3>Mercs for hire</h3>
        {Object.values(state.mercs).map((m) => (
          <div key={m.id}>
            {m.handle}{" "}
            <small>
              ({m.rarity}) C{m.stats.combat}/T{m.stats.tech}/X{m.stats.cunning} · ¤{m.fee} · {m.traits.join(", ")}
            </small>
          </div>
        ))}

        <h3>Log</h3>
        {state.log
          .slice(-12)
          .reverse()
          .map((e, i) => (
            <div key={i}>
              <small>[{e.turn}]</small> {e.text}
            </div>
          ))}
      </aside>
    </div>
  );
}
