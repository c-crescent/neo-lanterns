import type { DistrictTrait } from "../../core";

type Pt = readonly [number, number];

export const TRAIT_LABEL: Record<DistrictTrait, { zh: string; en: string }> = {
  core: { zh: "核心", en: "Core" },
  "black-market": { zh: "黑市", en: "Black market" },
  "data-hub": { zh: "数据", en: "Data hub" },
  clinic: { zh: "诊所", en: "Clinic" },
  "arms-depot": { zh: "军火", en: "Arms depot" },
  slums: { zh: "棚户", en: "Slums" },
  plaza: { zh: "企业", en: "Plaza" },
  highrise: { zh: "高层", en: "Highrise" },
  industrial: { zh: "工业", en: "Industrial" },
  docks: { zh: "港口", en: "Docks" },
  "neon-strip": { zh: "夜街", en: "Neon strip" },
  "old-quarter": { zh: "古城", en: "Old quarter" },
  civic: { zh: "市府", en: "Civic" },
  campus: { zh: "学园", en: "Campus" },
};

const GANG_GLYPHS: Record<string, string> = {
  "14N": "四",
  "Golden Dragons": "金",
  "242": "二",
  "Tiandihui Society": "天",
  Zhujiajiao: "朱",
  "K.I.A": "亡",
  "Shanghai Collective": "沪",
  Qingbang: "青",
  Snakehead: "蛇",
  "Thuan Thien Boyz": "顺",
  "Lotus Flowers": "莲",
  "Four Seas Gang": "海",
};
const GLYPH_POOL = "龙虎狼鹰蛇鬼影刃火雷霜铁";

/** The Chinese character that stands for a gang, chosen from its name. */
export function gangGlyph(name: string): string {
  const known = GANG_GLYPHS[name];
  if (known) return known;
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return [...GLYPH_POOL][h % [...GLYPH_POOL].length]!;
}

export const TRAITS = Object.keys(TRAIT_LABEL) as DistrictTrait[];

const f1 = (n: number) => Math.round(n * 10) / 10;

/** Area centroid of a polygon. For a cell with a bite taken out it still lands inside (checked over 300 seeds). */
export function centroid(pts: readonly Pt[]): Pt {
  let a = 0;
  let x = 0;
  let y = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[(i + 1) % pts.length]!;
    const c = x0 * y1 - x1 * y0;
    a += c;
    x += (x0 + x1) * c;
    y += (y0 + y1) * c;
  }
  return a ? [x / (3 * a), y / (3 * a)] : pts[0]!;
}

/** Distance from p to the nearest polygon edge: how much room a seal and label have before the border. */
export function roomAt(pts: readonly Pt[], p: Pt): number {
  let m = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[(i + 1) % pts.length]!;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const t = Math.max(0, Math.min(1, ((p[0] - x0) * dx + (p[1] - y0) * dy) / (dx * dx + dy * dy || 1)));
    m = Math.min(m, Math.hypot(p[0] - (x0 + t * dx), p[1] - (y0 + t * dy)));
  }
  return m;
}

// ---- Tile artwork (SVG markup as strings, placed inside <pattern>). Colours come only from the CSS classes in
// theme.css: sl/fl = line, sh/fh = highlight, sA/fA = accent, sr = rust, fi = ink. Re-theme there, never here.
// Tile is 192x192. Every trace leaves the tile at the coordinate it enters, so it tiles seamlessly.

const TRACES = ["M0 40H50L74 64H120L144 40H192", "M30 0V80L50 100V130L30 150V192", "M0 160H80L96 144H110L126 160H192"];
const VIAS: Pt[] = [
  [50, 115],
  [96, 144],
  [126, 160],
  [74, 64],
  [120, 64],
];
const CX = 156; // empty region of the tile: home of the trait accent
const CY = 100;

const rectO = (x: number, y: number, w: number, h: number, cls: string, op: number) =>
  `<rect class="${cls}" x="${f1(x)}" y="${f1(y)}" width="${w}" height="${h}" fill="none" stroke-opacity="${op}" stroke-width="1.4"/>`;

/** plaza: three corporate blocks of different heights with lit windows and a beacon on the tallest. */
function plazaMotif(x: number, y: number): string {
  const blocks: [number, number, number][] = [
    [-30, 16, 30],
    [-10, 18, 44],
    [12, 16, 22],
  ]; // [dx, width, height]; all stand on y + 24
  let o = `<path class="sl" d="M${x - 36} ${y + 24}H${x + 34}" stroke-opacity=".5" stroke-width="1.4"/>`;
  for (const [dx, w, h] of blocks) {
    o += rectO(x + dx, y + 24 - h, w, h, "sh", 0.6);
    for (let wy = y + 24 - h + 6; wy < y + 20; wy += 7)
      for (let wx = x + dx + 4; wx < x + dx + w - 3; wx += 6)
        o += `<rect class="fh" x="${f1(wx)}" y="${f1(wy)}" width="2.4" height="3" fill-opacity="${(wx * 7 + wy * 3) % 5 < 2 ? 0.2 : 0.7}"/>`;
  }
  return o + `<circle class="fA" cx="${x - 1}" cy="${y + 24 - 44 - 4}" r="2.4" fill-opacity=".95"/>`;
}

/** highrise: one slender stepped spire inside a halo, a red beacon on top. */
function highriseMotif(x: number, y: number): string {
  return (
    `<circle class="sl" cx="${x}" cy="${y - 2}" r="30" fill="none" stroke-opacity=".22" stroke-width="1.2"/><circle class="sl" cx="${x}" cy="${y - 2}" r="22" fill="none" stroke-opacity=".14" stroke-width="1"/>` +
    `<path class="sh" d="M${x - 11} ${y + 26}V${y + 2}H${x - 7}V${y - 12}H${x - 3}L${x} ${y - 32}L${x + 3} ${y - 12}H${x + 7}V${y + 2}H${x + 11}V${y + 26}Z" fill="none" stroke-opacity=".7" stroke-width="1.5" stroke-linejoin="miter"/>` +
    `<path class="sl" d="M${x - 4} ${y - 4}V${y + 22}M${x + 4} ${y - 4}V${y + 22}" stroke-opacity=".4" stroke-width="1"/>` +
    `<circle class="fA" cx="${x}" cy="${y - 33}" r="2.6" fill-opacity=".95"/>`
  );
}

/** industrial: gear (8 teeth) beside two smokestacks with accent cap bars. */
function industrialMotif(x: number, y: number): string {
  let teeth = "";
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    teeth += `M${f1(x - 14 + Math.cos(a) * 11)} ${f1(y + 6 + Math.sin(a) * 11)}L${f1(x - 14 + Math.cos(a) * 16)} ${f1(y + 6 + Math.sin(a) * 16)}`;
  }
  const stacks: [number, number][] = [
    [12, 36],
    [26, 26],
  ];
  return (
    `<circle class="sh" cx="${x - 14}" cy="${y + 6}" r="10" fill="none" stroke-opacity=".6" stroke-width="1.6"/><circle class="sh" cx="${x - 14}" cy="${y + 6}" r="3.5" fill="none" stroke-opacity=".6" stroke-width="1.4"/><path class="sh" d="${teeth}" stroke-opacity=".65" stroke-width="3"/>` +
    stacks
      .map(
        ([dx, h]) =>
          rectO(x + dx - 5, y + 24 - h, 10, h, "sl", 0.6) +
          `<path class="sA" d="M${x + dx - 7} ${y + 24 - h - 3}H${x + dx + 7}" stroke-opacity=".9" stroke-width="2.4"/>`,
      )
      .join("") +
    `<path class="sl" d="M${x - 34} ${y + 24}H${x + 38}" stroke-opacity=".5" stroke-width="1.4"/>`
  );
}

/** docks: a gantry crane over stacked containers. */
function docksMotif(x: number, y: number): string {
  return (
    `<path class="sh" d="M${x - 30} ${y + 24}V${y - 22}H${x + 6}M${x - 22} ${y + 24}V${y - 22}M${x - 30} ${y - 22}L${x - 22} ${y - 30}H${x + 20}" fill="none" stroke-opacity=".65" stroke-width="1.5"/>` +
    `<path class="sA" d="M${x + 4} ${y - 30}V${y - 6}" stroke-opacity=".8" stroke-width="1.4"/>` +
    rectO(x - 4, y - 6, 16, 8, "sA", 0.8) +
    rectO(x - 8, y + 10, 14, 14, "sl", 0.6) +
    rectO(x + 8, y + 10, 14, 14, "sl", 0.6) +
    `<path class="sl" d="M${x - 36} ${y + 24}H${x + 30}" stroke-opacity=".5" stroke-width="1.4"/>`
  );
}

/** neon-strip: a hanging sign with double-stroked tubes and a spark. */
function neonMotif(x: number, y: number): string {
  return (
    `<path class="sA" d="M${x - 24} ${y - 22}V${y - 8}M${x + 24} ${y - 22}V${y - 8}" stroke-opacity=".5" stroke-width="1.2"/>` +
    rectO(x - 28, y - 8, 56, 28, "sA", 0.85) +
    rectO(x - 23, y - 3, 46, 18, "sh", 0.4) +
    `<path class="sh" d="M${x - 14} ${y + 6}H${x - 4}M${x + 4} ${y + 6}H${x + 14}" stroke-opacity=".85" stroke-width="3"/>` +
    `<circle class="fA" cx="${x + 20}" cy="${y - 14}" r="2.4" fill-opacity=".9"/>`
  );
}

/** old-quarter: a two-tier pagoda roof over a gate. */
function oldQuarterMotif(x: number, y: number): string {
  return (
    `<path class="sA" d="M${x - 34} ${y - 4}Q${x - 14} ${y - 4} ${x - 8} ${y - 16}H${x + 8}Q${x + 14} ${y - 4} ${x + 34} ${y - 4}" fill="none" stroke-opacity=".8" stroke-width="1.8"/>` +
    `<path class="sA" d="M${x - 22} ${y - 16}Q${x - 8} ${y - 18} ${x} ${y - 30}Q${x + 8} ${y - 18} ${x + 22} ${y - 16}" fill="none" stroke-opacity=".8" stroke-width="1.8"/>` +
    `<path class="sh" d="M${x - 20} ${y - 4}V${y + 24}M${x + 20} ${y - 4}V${y + 24}M${x - 12} ${y + 4}H${x + 12}" stroke-opacity=".6" stroke-width="1.6"/>` +
    `<circle class="fA" cx="${x}" cy="${y - 32}" r="2" fill-opacity=".9"/>`
  );
}

/** civic: a pediment on four columns. */
function civicMotif(x: number, y: number): string {
  const cols = [-20, -7, 7, 20].map((dx) => `M${x + dx} ${y - 6}V${y + 20}`).join("");
  return (
    `<path class="sA" d="M${x - 30} ${y - 8}L${x} ${y - 28}L${x + 30} ${y - 8}Z" fill="none" stroke-opacity=".8" stroke-width="1.6" stroke-linejoin="miter"/>` +
    `<path class="sh" d="${cols}" stroke-opacity=".6" stroke-width="2.4"/>` +
    `<path class="sl" d="M${x - 32} ${y + 24}H${x + 32}M${x - 28} ${y + 20}H${x + 28}" stroke-opacity=".55" stroke-width="1.4"/>` +
    `<circle class="fA" cx="${x}" cy="${y - 14}" r="2.2" fill-opacity=".9"/>`
  );
}

/** campus: an open book under a clock tower. */
function campusMotif(x: number, y: number): string {
  return (
    rectO(x - 6, y - 32, 12, 30, "sh", 0.65) +
    `<circle class="sA" cx="${x}" cy="${y - 22}" r="4" fill="none" stroke-opacity=".85" stroke-width="1.4"/>` +
    `<path class="sA" d="M${x} ${y - 22}V${y - 25}M${x} ${y - 22}H${x + 2.5}" stroke-opacity=".85" stroke-width="1.2"/>` +
    `<path class="sh" d="M${x - 30} ${y + 4}Q${x - 14} ${y - 2} ${x} ${y + 8}Q${x + 14} ${y - 2} ${x + 30} ${y + 4}V${y + 22}Q${x + 14} ${y + 16} ${x} ${y + 26}Q${x - 14} ${y + 16} ${x - 30} ${y + 22}Z" fill="none" stroke-opacity=".7" stroke-width="1.5"/>` +
    `<path class="sl" d="M${x} ${y + 8}V${y + 26}" stroke-opacity=".5" stroke-width="1.2"/>`
  );
}

/** The 192x192 pattern tile for a trait: PCB traces and vias, plus one accent that says what the district is. */
export function tileMarkup(trait: DistrictTrait): string {
  const rust = trait === "slums";
  const heavy = trait === "industrial";
  const cls = rust ? "sr" : "sl";
  const op = rust ? 0.34 : heavy ? 0.24 : trait === "highrise" ? 0.11 : 0.17;
  const traces = TRACES.map(
    (d) =>
      `<path class="${cls}" d="${d}" fill="none" stroke-opacity="${op}" stroke-width="${heavy ? 2.4 : 1.4}" stroke-linejoin="miter"/>`,
  ).join("");
  const vias = VIAS.map(
    ([x, y]) =>
      `<circle class="fi" cx="${x}" cy="${y}" r="5"/><circle class="${cls}" cx="${x}" cy="${y}" r="4" fill="none" stroke-opacity=".5" stroke-width="1.4"/><circle class="fh" cx="${x}" cy="${y}" r="1.3" fill-opacity=".6"/>`,
  ).join("");
  const base = traces + vias;
  switch (trait) {
    case "black-market": // chamfered neon price tag
      return (
        base +
        `<path class="sA" d="M${CX - 22} ${CY - 12}H${CX + 14}L${CX + 22} ${CY - 4}V${CY + 12}H${CX - 22}Z" fill="none" stroke-opacity=".7" stroke-width="1.8"/><path class="sh" d="M${CX - 14} ${CY + 2}H${CX + 8}" stroke-opacity=".5" stroke-width="2"/><circle class="fA" cx="${CX + 12}" cy="${CY - 4}" r="2.2" fill-opacity=".9"/>`
      );
    case "data-hub": // parallel data bus + packet blocks
      return (
        base +
        [0, 5, 10]
          .map(
            (o) =>
              `<path class="sh" d="M${CX - 34} ${CY - 6 + o}H${CX + 34}" stroke-opacity="${o === 5 ? 0.45 : 0.25}" stroke-width="1.2"/>`,
          )
          .join("") +
        [-20, 2, 18]
          .map((x) => `<rect class="fh" x="${CX + x}" y="${CY - 8}" width="8" height="18" fill-opacity=".35"/>`)
          .join("")
      );
    case "clinic": // ECG pulse
      return (
        base +
        `<path class="sA" d="M${CX - 34} ${CY}H${CX - 14}L${CX - 8} ${CY - 14}L${CX} ${CY + 14}L${CX + 7} ${CY - 6}L${CX + 11} ${CY}H${CX + 34}" fill="none" stroke-opacity=".8" stroke-width="1.8" stroke-linejoin="miter"/>`
      );
    case "arms-depot": // targeting reticle
      return (
        base +
        `<circle class="sA" cx="${CX}" cy="${CY}" r="16" fill="none" stroke-opacity=".6" stroke-width="1.5"/><path class="sA" d="M${CX - 26} ${CY}H${CX - 8}M${CX + 8} ${CY}H${CX + 26}M${CX} ${CY - 26}V${CY - 8}M${CX} ${CY + 8}V${CY + 26}" stroke-opacity=".75" stroke-width="2"/><circle class="fA" cx="${CX}" cy="${CY}" r="2" fill-opacity=".9"/>`
      );
    case "slums": {
      // glitched, broken traces
      const bars: [number, number, number][] = [
        [CX - 30, CY - 14, 30],
        [CX - 10, CY - 2, 24],
        [CX - 34, CY + 10, 16],
        [CX + 8, CY + 14, 22],
      ];
      return (
        base +
        bars
          .map(
            ([x, y, w]) =>
              `<rect class="${w % 2 ? "fh" : "fl"}" x="${x}" y="${y}" width="${w}" height="3" fill-opacity=".55"/>`,
          )
          .join("")
      );
    }
    case "plaza":
      return base + plazaMotif(CX, CY - 4);
    case "highrise":
      return base + highriseMotif(CX, CY);
    case "industrial":
      return base + industrialMotif(CX, CY - 4);
    case "docks":
      return base + docksMotif(CX, CY - 4);
    case "neon-strip":
      return base + neonMotif(CX, CY - 4);
    case "old-quarter":
      return base + oldQuarterMotif(CX, CY);
    case "civic":
      return base + civicMotif(CX, CY - 2);
    case "campus":
      return base + campusMotif(CX, CY - 4);
    case "core":
      return base;
  }
}
