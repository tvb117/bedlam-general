import { DIRS, sideDelta } from './grid';
import { claimMap, doorOutsideTiles, objRot, useTile } from './objects';
import { FACING_DELTA, facingOf } from './furniture';
import type { Room, WorldObject } from './types';
import type { World } from './world';

/** Longest line we lay out; people further back share the last slot. */
const MAX_SLOTS = 16;

interface Cached {
  version: number;
  tiles: number[];
}

/** Tiles queues and waiting spots should avoid: the entrance, door fronts and everything furniture needs. */
function reserved(world: World): Set<number> {
  const c = world.slotCache.get('reserved');
  if (c && c.version === world.grid.version) return new Set(c.tiles);
  const set = new Set<number>(claimMap(world).keys());
  for (const t of doorOutsideTiles(world)) set.add(t);
  const e = world.level.entrance;
  set.add(world.grid.idx(e.x, e.y));
  world.slotCache.set('reserved', { version: world.grid.version, tiles: Array.from(set) });
  return set;
}

function corridorOk(world: World, x: number, y: number): boolean {
  return world.grid.walkable(x, y) && world.grid.roomAt(x, y) === 0;
}

/**
 * A line of corridor tiles starting at the anchor and heading in (dx, dy), turning where the corridor
 * does. Falls back to the nearest free corridor tiles when the line dead-ends.
 */
function buildLine(world: World, anchor: number, dx: number, dy: number, count: number, skipAnchorCheck: boolean): number[] {
  const grid = world.grid;
  const res = reserved(world);
  const eligible = (i: number) => {
    const x = i % grid.w;
    const y = (i / grid.w) | 0;
    return corridorOk(world, x, y) && !res.has(i);
  };
  const slots: number[] = [];
  const used = new Set<number>();
  if (skipAnchorCheck || eligible(anchor)) {
    slots.push(anchor);
    used.add(anchor);
  }
  let cur = anchor;
  let cdx = dx;
  let cdy = dy;
  const order = (ddx: number, ddy: number) => [
    { dx: ddx, dy: ddy },
    { dx: -ddy, dy: ddx },
    { dx: ddy, dy: -ddx },
  ];
  while (slots.length < count) {
    const cx = cur % grid.w;
    const cy = (cur / grid.w) | 0;
    let next = -1;
    for (const d of order(cdx, cdy)) {
      const n = grid.idx(cx + d.dx, cy + d.dy);
      if (!grid.inBounds(cx + d.dx, cy + d.dy) || used.has(n) || !eligible(n)) continue;
      next = n;
      cdx = d.dx;
      cdy = d.dy;
      break;
    }
    if (next === -1) {
      // Dead end: nearest unused eligible tile by breadth-first search from the anchor.
      const seen = new Set<number>([anchor]);
      const queue = [anchor];
      for (let h = 0; h < queue.length && next === -1; h++) {
        const t = queue[h];
        const tx = t % grid.w;
        const ty = (t / grid.w) | 0;
        for (const d of DIRS) {
          const nx = tx + d.dx;
          const ny = ty + d.dy;
          if (!corridorOk(world, nx, ny)) continue;
          const n = grid.idx(nx, ny);
          if (seen.has(n)) continue;
          seen.add(n);
          queue.push(n);
          if (!used.has(n) && eligible(n)) {
            next = n;
            break;
          }
        }
      }
      if (next === -1) break;
    }
    slots.push(next);
    used.add(next);
    cur = next;
  }
  return slots;
}

function cachedLine(world: World, key: string, make: () => number[]): number[] {
  const c: Cached | undefined = world.slotCache.get(key);
  if (c && c.version === world.grid.version) return c.tiles;
  const tiles = make();
  world.slotCache.set(key, { version: world.grid.version, tiles });
  return tiles;
}

/** Tile where the patient at position `k` of a room's queue stands. Position 0 is just outside the door. */
export function roomSlot(world: World, room: Room, k: number): number {
  const tiles = cachedLine(world, 'room:' + room.id, () => {
    const { dx, dy } = sideDelta(room.door.side);
    const anchor = world.grid.idx(room.door.x + dx, room.door.y + dy);
    return buildLine(world, anchor, dx, dy, MAX_SLOTS, true);
  });
  return tiles[Math.min(k, tiles.length - 1)];
}

/** Tile where the patient at position `k` of a desk's queue stands. Position 0 is the desk's use tile. */
export function deskSlot(world: World, desk: WorldObject, k: number): number {
  const tiles = cachedLine(world, 'desk:' + desk.id, () => {
    const def = world.content.objects[desk.def];
    const rot = objRot(desk);
    const u = useTile(def, desk.x, desk.y, rot) ?? { x: desk.x, y: desk.y + 1 };
    // The queue leads away from the desk: opposite to the way the person at the use tile looks.
    const away = (facingOf(def, rot, 'use') + 2) % 4;
    const { dx, dy } = FACING_DELTA[away];
    const anchor = world.grid.idx(u.x, u.y);
    return buildLine(world, anchor, dx, dy, MAX_SLOTS, true);
  });
  return tiles[Math.min(k, tiles.length - 1)];
}

/** A standing spot near the entrance, stable for a given person id. */
export function loiterTile(world: World, id: number): number {
  const tiles = cachedLine(world, 'loiter', () => {
    const e = world.level.entrance;
    const anchor = world.grid.idx(e.x, e.y);
    // Start one step inside the entrance so the entrance tile itself stays free.
    const out: number[] = [];
    const grid = world.grid;
    const res = reserved(world);
    const seen = new Set<number>([anchor]);
    const queue = [anchor];
    for (let h = 0; h < queue.length && out.length < 24; h++) {
      const t = queue[h];
      const tx = t % grid.w;
      const ty = (t / grid.w) | 0;
      for (const d of DIRS) {
        const nx = tx + d.dx;
        const ny = ty + d.dy;
        if (!corridorOk(world, nx, ny)) continue;
        const n = grid.idx(nx, ny);
        if (seen.has(n)) continue;
        seen.add(n);
        queue.push(n);
        if (!res.has(n)) out.push(n);
      }
    }
    return out;
  });
  if (tiles.length === 0) return world.grid.idx(world.level.entrance.x, world.level.entrance.y);
  return tiles[(id * 5) % Math.min(tiles.length, 14)];
}
