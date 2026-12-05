import { useMemo } from "react";
import type { GameState } from "../core";

type Pt = readonly [number, number];
const centroid = (poly: readonly Pt[]): Pt => {
  const n = poly.length || 1;
  return [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n];
};

/** District fill palette sampled from a classic tourist map of Shanghai's districts. */
const DISTRICT_FILLS = [
  "#f6c4e6", // Putuo pink
  "#5cc6b4", // Yangpu North teal
  "#fbe3ee", // Pudong North blush
  "#f5efc4", // Hongkou North cream
  "#e9c8ef", // Zhabei lilac
  "#f4b3d3", // Huangpu NW rose
  "#6fbf6a", // Jing'an green
  "#f8e48a", // Huangpu North yellow
  "#bfe27c", // Yangpu lime
  "#f8b46b", // Jinqiao orange
  "#d5e7a6", // Lianyang sage
  "#f3c26b", // Pudong Centre amber
  "#e6d2a6", // Changning tan
  "#a6d76a", // Hongqiao green
  "#e2e2e2", // Luwan grey
  "#f2df5e", // Huangpu South gold
  "#f6aec6", // Xuhui East pink
  "#8fa6df", // Xuhui West periwinkle
  "#f1e59e", // Minhang straw
  "#c8a6d8", // Hongqiaozhen mauve
  "#cfd4dd", // Zhabei North slate
];
const WATER = "#9cc3e0";
const BORDER = "#ffffff";

const SIZE = 800;
const MARGIN = 20;

export function CityMap({
  state,
  selected,
  onSelect,
}: {
  state: GameState;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const ds = useMemo(() => Object.values(state.districts).sort((a, b) => (a.id < b.id ? -1 : 1)), [state.districts]);

  // Cells come from the sim (they define adjacency); scale unit coords to the viewBox.
  const cells = useMemo(() => {
    const P = (v: number) => MARGIN + v * (SIZE - 2 * MARGIN);
    return ds.map((d) => d.cell.map(([x, y]): Pt => [P(x), P(y)]));
  }, [ds]);

  const path = (poly: readonly Pt[]) => "M" + poly.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("L") + "Z";

  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} style={{ width: "100%", height: "100%", background: WATER }}>
      {/* Base layer: pastel district fills with white borders, like a tourist map. */}
      {ds.map((d, i) => (
        <path
          key={d.id}
          d={path(cells[i]!)}
          fill={DISTRICT_FILLS[i % DISTRICT_FILLS.length]}
          stroke={BORDER}
          strokeWidth={3}
          strokeLinejoin="round"
          onClick={() => onSelect(d.id)}
          style={{ cursor: "pointer" }}
        />
      ))}

      {/* Ownership layer: faction colour as an inset border, so the fill stays readable. */}
      {ds.map((d, i) => {
        if (!d.owner) return null;
        return (
          <path
            key={`own-${d.id}`}
            d={path(cells[i]!)}
            fill="none"
            stroke={state.factions[d.owner]!.color}
            strokeWidth={6}
            strokeOpacity={0.9}
            strokeDasharray={state.factions[d.owner]!.isPlayer ? undefined : "10 5"}
            transform={insetTransform(cells[i]!)}
            pointerEvents="none"
          />
        );
      })}

      {selected &&
        ds.map((d, i) =>
          d.id === selected ? (
            <path
              key="sel"
              d={path(cells[i]!)}
              fill="#000"
              fillOpacity={0.12}
              stroke="#11111c"
              strokeWidth={4}
              pointerEvents="none"
            />
          ) : null,
        )}

      {/* Labels */}
      {ds.map((d, i) => {
        const [cx, cy] = centroid(cells[i]!);
        const owner = d.owner ? state.factions[d.owner]! : null;
        return (
          <g key={`lbl-${d.id}`} pointerEvents="none" textAnchor="middle" fontFamily="ui-sans-serif, sans-serif">
            <text x={cx} y={cy} fontSize={13} fontWeight={700} fill="#1c1c28">
              {d.name}
            </text>
            {owner && (
              <text x={cx} y={cy + 16} fontSize={10} fill="#1c1c28" opacity={0.75}>
                ★ {owner.name}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** Shrink a cell slightly toward its centroid so ownership borders sit inside the white border. */
function insetTransform(poly: readonly Pt[]): string {
  const [cx, cy] = centroid(poly);
  const k = 0.94;
  return `translate(${cx * (1 - k)} ${cy * (1 - k)}) scale(${k})`;
}
