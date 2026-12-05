/**
 * Voronoi cells + adjacency for the district map, in unit coordinates (0..1).
 *
 * Deterministic across JS engines: uses only + - * / and comparisons, which are
 * exactly specified IEEE-754 operations. No sqrt/hypot (lengths are compared squared).
 */

export type Pt = [number, number];

export interface CellAdjacency {
  a: number;
  b: number;
  /** Squared length of the shared border. */
  len2: number;
}

export function voronoiCells(sites: readonly Pt[]): Pt[][] {
  const box: Pt[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  return sites.map((a, i) => {
    let poly = box;
    for (let j = 0; j < sites.length; j++) if (i !== j) poly = clipHalfPlane(poly, a, sites[j]!);
    return poly;
  });
}

/** Signed distance-like value: <= 0 on a's side of the a|b bisector. */
function bisectorSide(a: Pt, b: Pt) {
  const nx = b[0] - a[0];
  const ny = b[1] - a[1];
  const c = (nx * (a[0] + b[0]) + ny * (a[1] + b[1])) / 2;
  const scale = nx * nx + ny * ny;
  return (p: Pt) => (p[0] * nx + p[1] * ny - c) / scale;
}

function clipHalfPlane(poly: Pt[], a: Pt, b: Pt): Pt[] {
  const side = bisectorSide(a, b);
  const out: Pt[] = [];
  for (let k = 0; k < poly.length; k++) {
    const p = poly[k]!;
    const q = poly[(k + 1) % poly.length]!;
    const sp = side(p);
    const sq = side(q);
    if (sp <= 0) out.push(p);
    if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0)) {
      const t = sp / (sp - sq);
      out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
    }
  }
  return out;
}

const ON_LINE_EPS = 1e-9;

/**
 * Pairs of cells sharing a border. The shared border of cells a and b lies on their
 * bisector, so collect a's vertices on that line and measure their extent.
 */
export function cellAdjacency(sites: readonly Pt[], cells: readonly Pt[][]): CellAdjacency[] {
  const out: CellAdjacency[] = [];
  for (let a = 0; a < sites.length; a++)
    for (let b = a + 1; b < sites.length; b++) {
      const side = bisectorSide(sites[a]!, sites[b]!);
      const onLine = cells[a]!.filter((p) => {
        const s = side(p);
        return s > -ON_LINE_EPS && s < ON_LINE_EPS;
      });
      if (onLine.length < 2) continue;
      let len2 = 0;
      for (const p of onLine)
        for (const q of onLine) {
          const dx = p[0] - q[0];
          const dy = p[1] - q[1];
          if (dx * dx + dy * dy > len2) len2 = dx * dx + dy * dy;
        }
      if (len2 > 0) out.push({ a, b, len2 });
    }
  return out;
}

/**
 * Keep borders at least `minLen` long, then add back shorter ones (longest first)
 * only if needed to keep the graph connected.
 */
export function selectLinks(n: number, adj: readonly CellAdjacency[], minLen: number): CellAdjacency[] {
  const min2 = minLen * minLen;
  const kept = adj.filter((e) => e.len2 >= min2);
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x]!)));
  const union = (x: number, y: number) => {
    parent[find(x)] = find(y);
  };
  for (const e of kept) union(e.a, e.b);
  const spare = adj.filter((e) => e.len2 < min2).sort((x, y) => y.len2 - x.len2 || x.a - y.a || x.b - y.b);
  for (const e of spare)
    if (find(e.a) !== find(e.b)) {
      kept.push(e);
      union(e.a, e.b);
    }
  return kept;
}

/**
 * Unit circle as a 32-gon, counter-clockwise. A literal table because Math.sin/cos are
 * not guaranteed identical across engines (see the determinism rules).
 */
const UNIT_CIRCLE: readonly Pt[] = [
  [1, 0],
  [0.9807852804032304, 0.1950903220161282],
  [0.9238795325112867, 0.3826834323650898],
  [0.8314696123025452, 0.5555702330196022],
  [0.7071067811865476, 0.7071067811865475],
  [0.5555702330196023, 0.8314696123025452],
  [0.3826834323650898, 0.9238795325112867],
  [0.1950903220161283, 0.9807852804032304],
  [1e-16, 1],
  [-0.1950903220161282, 0.9807852804032304],
  [-0.3826834323650897, 0.9238795325112867],
  [-0.555570233019602, 0.8314696123025453],
  [-0.7071067811865475, 0.7071067811865476],
  [-0.8314696123025453, 0.5555702330196022],
  [-0.9238795325112867, 0.3826834323650899],
  [-0.9807852804032304, 0.1950903220161286],
  [-1, 1e-16],
  [-0.9807852804032304, -0.1950903220161284],
  [-0.9238795325112868, -0.3826834323650897],
  [-0.8314696123025455, -0.555570233019602],
  [-0.7071067811865477, -0.7071067811865475],
  [-0.5555702330196022, -0.8314696123025452],
  [-0.3826834323650903, -0.9238795325112865],
  [-0.1950903220161287, -0.9807852804032303],
  [-2e-16, -1],
  [0.1950903220161283, -0.9807852804032304],
  [0.38268343236509, -0.9238795325112866],
  [0.5555702330196018, -0.8314696123025455],
  [0.7071067811865474, -0.7071067811865477],
  [0.8314696123025452, -0.5555702330196022],
  [0.9238795325112865, -0.3826834323650904],
  [0.9807852804032303, -0.1950903220161287],
];

export const CIRCLE_SIDES = UNIT_CIRCLE.length;

export function circlePolygon(cx: number, cy: number, r: number): Pt[] {
  return UNIT_CIRCLE.map(([ux, uy]) => [cx + ux * r, cy + uy * r]);
}

export interface CarveResult {
  poly: Pt[];
  /** Where the subject's boundary enters and leaves the hole; null if it never does. */
  chord: [Pt, Pt] | null;
  /** How many separate times the subject's boundary crossed into the hole. 1 is the expected case. */
  crossings: number;
}

/**
 * Subject minus hole, for a convex subject and a convex counter-clockwise hole, as one polygon
 * whose boundary follows the hole clockwise between the two crossing points. Only + - * / and
 * comparisons, so it is deterministic. Worldgen guarantees a single crossing per cell (tested);
 * `crossings` lets callers and tests verify that instead of trusting it.
 */
export function carveHole(subject: readonly Pt[], hole: readonly Pt[]): CarveResult {
  const m = hole.length;
  const cross = (i: number, p: Pt) => {
    const a = hole[i]!;
    const b = hole[(i + 1) % m]!;
    return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  };
  const inside = (p: Pt) => {
    for (let i = 0; i < m; i++) if (cross(i, p) <= 0) return false;
    return true;
  };
  const start = subject.findIndex((p) => !inside(p));
  if (start < 0) return { poly: [], chord: null, crossings: 0 }; // subject entirely inside the hole
  const s = [...subject.slice(start), ...subject.slice(0, start)];
  const out: Pt[] = [];
  let enterEdge = -1;
  let first: Pt | null = null;
  let last: Pt | null = null;
  let crossings = 0;
  for (let k = 0; k < s.length; k++) {
    const p = s[k]!;
    const q = s[(k + 1) % s.length]!;
    if (!inside(p)) out.push(p);
    // Cyrus-Beck: the part of segment p->q inside the hole is t in (t0, t1).
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    let t0 = 0;
    let t1 = 1;
    let eIn = -1;
    let eOut = -1;
    let empty = false;
    for (let i = 0; i < m; i++) {
      const a = cross(i, p);
      const e0 = hole[i]!;
      const e1 = hole[(i + 1) % m]!;
      const b = (e1[0] - e0[0]) * dy - (e1[1] - e0[1]) * dx;
      if (b === 0) {
        if (a <= 0) {
          empty = true;
          break;
        }
        continue;
      }
      const t = -a / b;
      if (b > 0) {
        if (t > t0) {
          t0 = t;
          eIn = i;
        }
      } else if (t < t1) {
        t1 = t;
        eOut = i;
      }
    }
    if (empty || t0 >= t1) continue;
    if (eIn >= 0) {
      const e: Pt = [p[0] + t0 * dx, p[1] + t0 * dy];
      out.push(e);
      enterEdge = eIn;
      first = first ?? e;
      crossings++;
    }
    if (eOut >= 0) {
      if (enterEdge >= 0) for (let i = enterEdge; i !== eOut; i = (i - 1 + m) % m) out.push(hole[i]!);
      const x: Pt = [p[0] + t1 * dx, p[1] + t1 * dy];
      out.push(x);
      last = x;
      enterEdge = -1;
    }
  }
  return { poly: out, chord: first && last ? [first, last] : null, crossings };
}
