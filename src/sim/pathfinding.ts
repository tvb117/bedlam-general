import { DIRS, Grid } from './grid';

/**
 * A* over the tile grid (4-directional). Returns the tile indices to visit,
 * excluding the start tile, or null if the goal cannot be reached.
 * Ties are broken by insertion order, so results are deterministic.
 */
export function findPath(grid: Grid, sx: number, sy: number, gx: number, gy: number): number[] | null {
  if (!grid.walkable(sx, sy) || !grid.walkable(gx, gy)) return null;
  const start = grid.idx(sx, sy);
  const goal = grid.idx(gx, gy);
  if (start === goal) return [];

  const n = grid.w * grid.h;
  const g = new Int32Array(n).fill(-1);
  const from = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);

  // Binary heap of [f, seq, tile] triples stored flat.
  const heap: number[] = [];
  let seq = 0;
  const less = (a: number, b: number) =>
    heap[a * 3] < heap[b * 3] || (heap[a * 3] === heap[b * 3] && heap[a * 3 + 1] < heap[b * 3 + 1]);
  const swap = (a: number, b: number) => {
    for (let k = 0; k < 3; k++) {
      const t = heap[a * 3 + k];
      heap[a * 3 + k] = heap[b * 3 + k];
      heap[b * 3 + k] = t;
    }
  };
  const push = (f: number, tile: number) => {
    heap.push(f, seq++, tile);
    let i = heap.length / 3 - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!less(i, parent)) break;
      swap(i, parent);
      i = parent;
    }
  };
  const pop = (): number => {
    const size = heap.length / 3 - 1;
    const tile = heap[2];
    swap(0, size);
    heap.length = size * 3;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1;
      const r = l + 1;
      let m = i;
      if (l < size && less(l, m)) m = l;
      if (r < size && less(r, m)) m = r;
      if (m === i) break;
      swap(i, m);
      i = m;
    }
    return tile;
  };

  g[start] = 0;
  push(Math.abs(gx - sx) + Math.abs(gy - sy), start);

  while (heap.length > 0) {
    const cur = pop();
    if (cur === goal) {
      const path: number[] = [];
      for (let t = goal; t !== start; t = from[t]) path.push(t);
      return path.reverse();
    }
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % grid.w;
    const cy = (cur / grid.w) | 0;
    for (const d of DIRS) {
      if (!grid.canStep(cx, cy, d.side)) continue;
      const nx = cx + d.dx;
      const ny = cy + d.dy;
      const next = grid.idx(nx, ny);
      if (closed[next]) continue;
      const cost = g[cur] + 1;
      if (g[next] !== -1 && cost >= g[next]) continue;
      g[next] = cost;
      from[next] = cur;
      push(cost + Math.abs(gx - nx) + Math.abs(gy - ny), next);
    }
  }
  return null;
}
