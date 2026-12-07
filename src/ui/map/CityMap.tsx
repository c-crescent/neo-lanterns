import { memo, useMemo } from "react";
import type { District, World } from "../../core";
import { TRAIT_LABEL, TRAITS, centroid, gangGlyph, roomAt, tileMarkup } from "./art";

const SIZE = 1000; // the map is a unit square; keep it square so the city centre stays a circle
const BAND = 44; // depth of the circuit band along each cell edge, px
const SEAL = 32; // seal edge, px (chamfered square)
const TILE_SCALE = 0.7;

const f1 = (n: number) => Math.round(n * 10) / 10;

/** Heat colour: cool blue-white as the SHPD notices you, red as it closes in (full red at 50). */
function heatColour(heat: number): string {
  const k = Math.min(1, heat / 50);
  const mix = (a: number, b: number) => Math.round(a + (b - a) * k);
  return `rgb(${mix(110, 255)},${mix(190, 42)},${mix(255, 74)})`;
}

/** Cheap stable hash so each district's pattern is offset differently (neighbours never line up). */
function hash(s: string): number {
  let h = 2166136261;
  for (const c of s) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

interface Geo {
  d: District;
  points: string;
  cx: number;
  cy: number;
  /** Distance from the seal point to the nearest border; labels need about 60px of it. */
  room: number;
  ox: number;
  oy: number;
}

function geometry(districts: Record<string, District>): Geo[] {
  return Object.keys(districts)
    .sort()
    .map((id) => {
      const d = districts[id]!;
      const px = d.cell.map(([x, y]) => [x * SIZE, y * SIZE] as const);
      const [cx, cy] = centroid(px);
      const hv = hash(d.id);
      return {
        d,
        points: px.map(([x, y]) => `${f1(x)},${f1(y)}`).join(" "),
        cx,
        cy,
        room: roomAt(px, [cx, cy]),
        ox: hv % 192,
        oy: (hv >> 8) % 192,
      };
    });
}

/** Who holds a district, drawn as a tint over its circuit art. */
export interface Owner {
  color: string;
  name: string;
  hq: boolean;
}

export interface CityMapProps {
  world: World;
  /** District id -> controlling gang (omitted or missing = no controller). */
  owners?: Record<string, Owner | undefined>;
  /** District id -> the player's heat there. When given, the map shows a heat overlay. */
  heat?: Record<string, number>;
  /** District id -> number of SHPD warrants against buildings there (any gang's; they are public). */
  warrants?: Record<string, number>;
  /** Districts sealed against the player (🔒). */
  locks?: ReadonlySet<string>;
  selected: string | null;
  onSelect: (id: string) => void;
}

/** Shared artwork: trait tiles, the scanline layer and the glow filter. Rendered once. */
const SharedDefs = memo(function SharedDefs() {
  return (
    <>
      <filter id="cm-glow" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation="5" />
      </filter>
      <pattern id="cm-scan" width="6" height="4" patternUnits="userSpaceOnUse">
        <rect className="fl" width="6" height="1" fillOpacity=".06" />
      </pattern>
      {TRAITS.map((t) => (
        <pattern
          key={t}
          id={`cm-t-${t}`}
          width="192"
          height="192"
          patternUnits="userSpaceOnUse"
          patternTransform={`scale(${TILE_SCALE})`}
          dangerouslySetInnerHTML={{ __html: tileMarkup(t) }}
        />
      ))}
    </>
  );
});

export function CityMap({ world, owners, heat, warrants, locks, selected, onSelect }: CityMapProps) {
  const geos = useMemo(() => geometry(world.districts), [world.districts]);

  return (
    <svg className="city-map" viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label="City map">
      <defs>
        <SharedDefs />
        {geos.map(({ d, points, cx, cy, ox, oy }) => (
          <g key={d.id}>
            <radialGradient id={`cm-g-${d.id}`} gradientUnits="userSpaceOnUse" cx={f1(cx)} cy={f1(cy)} r={0.2 * SIZE}>
              <stop offset="0" className="zl" />
              <stop offset="1" className="zi" />
            </radialGradient>
            <clipPath id={`cm-c-${d.id}`}>
              <polygon points={points} />
            </clipPath>
            <pattern
              id={`cm-p-${d.id}`}
              href={`#cm-t-${d.traits[0]!.trait}`}
              patternTransform={`translate(${ox} ${oy}) scale(${TILE_SCALE})`}
            />
          </g>
        ))}
      </defs>
      {geos.map(({ d, points, cx, cy }) => (
        <Cell
          key={d.id}
          d={d}
          points={points}
          cx={cx}
          cy={cy}
          selected={selected === d.id}
          owner={owners?.[d.id]}
          heat={heat ? (heat[d.id] ?? 0) : null}
          warrants={warrants?.[d.id] ?? 0}
          locked={locks?.has(d.id) ?? false}
          corners={d.cell}
          onSelect={onSelect}
        />
      ))}
    </svg>
  );
}

interface CellProps {
  d: District;
  points: string;
  cx: number;
  cy: number;
  selected: boolean;
  owner: Owner | undefined;
  /** The player's heat here, or null when the overlay is off. */
  heat: number | null;
  /** SHPD warrants against buildings in this district. */
  warrants: number;
  /** Sealed against the player by a lockdown. */
  locked: boolean;
  corners: readonly (readonly [number, number])[];
  onSelect: (id: string) => void;
}

const Cell = memo(function Cell({ d, points, cx, cy, selected, owner, heat, warrants, locked, corners, onSelect }: CellProps) {
  const h = SEAL / 2;
  const c = 6; // seal corner chamfer
  const label = TRAIT_LABEL[d.traits[0]!.trait];
  return (
    <g
      className={`cell${selected ? " sel" : ""}`}
      data-id={d.id}
      data-trait={d.traits.map((t) => t.trait).join(" ")}
      onClick={() => onSelect(d.id)}
    >
      <polygon points={points} fill={`url(#cm-g-${d.id})`} />
      <polygon points={points} fill="url(#cm-scan)" />
      <g clipPath={`url(#cm-c-${d.id})`}>
        <polygon
          points={points}
          fill="none"
          stroke={`url(#cm-p-${d.id})`}
          strokeWidth={BAND * 2}
          strokeLinejoin="round"
        />
        <polygon className="sl" points={points} fill="none" strokeWidth="2" strokeOpacity=".75" />
      </g>
      {owner && (
        <polygon
          points={points}
          pointerEvents="none"
          fill={owner.color}
          fillOpacity=".16"
          stroke={owner.color}
          strokeOpacity=".9"
          strokeWidth="5"
          strokeLinejoin="round"
          clipPath={`url(#cm-c-${d.id})`}
        />
      )}
      {heat !== null && heat > 0 && (
        <polygon
          className="heat-wash"
          points={points}
          pointerEvents="none"
          fill={heatColour(heat)}
          fillOpacity={f1(0.12 + 0.4 * Math.min(1, heat / 50))}
          stroke={heatColour(heat)}
          strokeOpacity=".9"
          strokeWidth="4"
          strokeDasharray="14 8"
          strokeLinejoin="round"
          clipPath={`url(#cm-c-${d.id})`}
        />
      )}
      {d.circle !== undefined && (
        <g pointerEvents="none" fill="none">
          <circle
            className="sl"
            cx={f1(cx)}
            cy={f1(cy)}
            r={f1(d.circle * SIZE * 0.74)}
            strokeOpacity=".4"
            strokeWidth="1.5"
          />
          <circle
            className="sA"
            cx={f1(cx)}
            cy={f1(cy)}
            r={f1(d.circle * SIZE * 0.62)}
            strokeOpacity=".55"
            strokeWidth="2"
            strokeDasharray="3 7"
          />
        </g>
      )}
      {corners.map(([qx, qy], i) => (
        <path
          key={i}
          className="fA"
          pointerEvents="none"
          fillOpacity=".85"
          d={`M${f1(qx * SIZE)} ${f1(qy * SIZE - 5)}l5 5l-5 5l-5 -5z`}
        />
      ))}
      {owner && (
        <g className="seal" pointerEvents="none">
          <path
            className="fa sh"
            strokeWidth="1.5"
            d={`M${f1(cx - h + c)} ${f1(cy - h)}H${f1(cx + h)}V${f1(cy + h - c)}L${f1(cx + h - c)} ${f1(cy + h)}H${f1(cx - h)}V${f1(cy - h + c)}Z`}
          />
          <text x={f1(cx)} y={f1(cy)} fontSize="22" textAnchor="middle" dominantBaseline="central" fill={owner.color}>
            {gangGlyph(owner.name)}
          </text>
        </g>
      )}
      <text className="lbl" x={f1(cx)} y={f1(cy + 34)}>
        {d.name}
      </text>
      <text className="lbl sub" x={f1(cx)} y={f1(cy + 52)}>
        {label.zh}
      </text>
      {locked && (
        <text className="lbl warrant-mark" x={f1(cx - 34)} y={f1(cy - 20)} pointerEvents="none">
          🔒
        </text>
      )}
      {warrants > 0 && (
        <text className="lbl warrant-mark" x={f1(cx + 34)} y={f1(cy - 20)} pointerEvents="none">
          🚨{warrants > 1 ? warrants : ""}
        </text>
      )}
      {heat !== null && heat > 0 && (
        <text className="lbl heat" x={f1(cx)} y={f1(cy - 26)} style={{ fill: heatColour(heat) }}>
          ◈ {heat}
        </text>
      )}
      {owner && (
        <text className="lbl owner" x={f1(cx)} y={f1(cy + 70)} fill={owner.color}>
          {owner.hq ? "★ " : ""}
          {owner.name}
        </text>
      )}
      <polygon className="hit" points={points} />
    </g>
  );
});
