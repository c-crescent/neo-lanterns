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
