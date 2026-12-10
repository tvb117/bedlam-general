import { DIRS } from './grid';
import { clamp } from './economy';
import { COMFY_HI, COMFY_LO, DEFAULT_AMBIENT, RADIATOR_DEF, RADIATOR_HEAT, RADIATOR_RADIUS } from './tuning';
import type { World } from './world';

/** Site temperature with no radiators, 0..1. */
export function ambientOf(world: World): number {
  const a = world.level.ambient;
  return typeof a === 'number' && Number.isFinite(a) ? clamp(a, 0, 1) : DEFAULT_AMBIENT;
}

/** Heat travels between neighbouring owned tiles of the same room, and through doors, but not through walls. */
function heatStep(world: World, x: number, y: number, side: 'n' | 'e' | 's' | 'w', nx: number, ny: number): boolean {
  const grid = world.grid;
  if (!grid.isOwned(nx, ny)) return false;
  if (grid.room[grid.idx(x, y)] === grid.room[grid.idx(nx, ny)]) return true;
  return grid.hasDoor(x, y, side);
}

function compute(world: World): Float32Array {
  const grid = world.grid;
  const n = grid.w * grid.h;
  const base = ambientOf(world);
  const add = new Float32Array(n);
  const dist = new Int16Array(n);
  const queue = new Int32Array(n);
  for (const o of world.objects.values()) {
    if (o.def !== RADIATOR_DEF || !grid.inBounds(o.x, o.y)) continue;
    dist.fill(-1);
    const start = grid.idx(o.x, o.y);
    dist[start] = 0;
    queue[0] = start;
    let head = 0;
    let tail = 1;
    while (head < tail) {
      const t = queue[head++];
      const d = dist[t];
      add[t] += RADIATOR_HEAT * (1 - d / RADIATOR_RADIUS);
      if (d + 1 >= RADIATOR_RADIUS) continue;
      const tx = t % grid.w;
      const ty = (t / grid.w) | 0;
      for (const dir of DIRS) {
        const nx = tx + dir.dx;
        const ny = ty + dir.dy;
        if (!grid.inBounds(nx, ny) || !heatStep(world, tx, ty, dir.side, nx, ny)) continue;
        const ni = grid.idx(nx, ny);
        if (dist[ni] !== -1) continue;
        dist[ni] = d + 1;
        queue[tail++] = ni;
      }
    }
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = clamp(base + add[i], 0, 1);
  return out;
}

/**
 * Temperature of every tile, 0..1 (index y * width + x): the site's ambient temperature plus the warmth of every
 * radiator, spreading RADIATOR_RADIUS tiles but never through walls except by doors. Recomputed when the layout changes.
 */
export function heatMap(world: World): Float32Array {
  const c = world.heatCache;
  if (c && c.version === world.grid.version) return c.data;
  const data = compute(world);
  world.heatCache = { version: world.grid.version, data };
  return data;
}

export function heatAt(world: World, x: number, y: number): number {
  const grid = world.grid;
  if (!grid.inBounds(x, y)) return ambientOf(world);
  return heatMap(world)[grid.idx(x, y)];
}

/** How far a temperature is outside the comfort band, 0 when comfortable. */
export function discomfort(temp: number): number {
  return Math.max(0, COMFY_LO - temp, temp - COMFY_HI);
}
