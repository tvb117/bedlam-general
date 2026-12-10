import { sideDelta } from './grid';
import { spend } from './economy';
import { layoutRoom } from './layout';
import type { Placement } from './layout';
import { isLocked } from './research';
import { claimMap, cutsCorridor, doorOutsideTiles, newObject, rebuildBlocked } from './objects';
import type { CommandResult, DoorPos, Rect } from './types';
import type { World } from './world';

const OK: CommandResult = { ok: true };
const fail = (reason: string): CommandResult => ({ ok: false, reason });

/** Cached furniture layout, translated to the rectangle's position. */
export function cachedLayout(world: World, defId: string, r: Rect, door: DoorPos): Placement[] | null {
  const key = defId + ':' + r.w + 'x' + r.h + ':' + (door.x - r.x) + ',' + (door.y - r.y) + door.side;
  let local = world.layoutCache.get(key);
  if (local === undefined) {
    local = layoutRoom(world.content, defId, { x: 0, y: 0, w: r.w, h: r.h }, { x: door.x - r.x, y: door.y - r.y, side: door.side });
    world.layoutCache.set(key, local);
  }
  return local === null ? null : local.map((p) => ({ def: p.def, x: p.x + r.x, y: p.y + r.y, rot: p.rot }));
}

/** Middle-of-each-side doors, used to judge a rectangle before the player has chosen a door. */
function sampleDoors(r: Rect): DoorPos[] {
  const mx = r.x + ((r.w - 1) >> 1);
  const my = r.y + ((r.h - 1) >> 1);
  return [
    { x: mx, y: r.y, side: 'n' },
    { x: r.x + r.w - 1, y: my, side: 'e' },
    { x: mx, y: r.y + r.h - 1, side: 's' },
    { x: r.x, y: my, side: 'w' },
  ];
}

/** Can a room of this type occupy this rectangle (with this door, if known)? Used for the build preview too. */
export function checkRoom(world: World, defId: string, r: Rect, door?: DoorPos, furnish: 'auto' | 'manual' = 'auto'): CommandResult {
  const def = world.content.rooms[defId];
  if (!def) return fail('Unknown room type');
  if (!world.level.rooms.includes(defId)) return fail(def.name + ' is not available in this hospital');
  if (isLocked(world, defId)) return fail('Not researched yet');
  const fits = (r.w >= def.minW && r.h >= def.minH) || (r.w >= def.minH && r.h >= def.minW);
  if (!fits) return fail(def.name + ' needs at least ' + def.minW + '×' + def.minH);
  if (world.money < def.cost) return fail('Not enough money');
  const grid = world.grid;
  const e = world.level.entrance;
  const claims = claimMap(world);
  const doors = doorOutsideTiles(world);
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      if (!grid.isOwned(x, y)) return fail('Outside your hospital');
      if (grid.roomAt(x, y) !== 0) return fail('Overlaps another room');
      if (x === e.x && y === e.y) return fail('Blocks the entrance');
      const i = grid.idx(x, y);
      if (claims.has(i) || grid.blocked[i]) return fail('Furniture is in the way');
      if (doors.has(i)) return fail('Blocks a door');
    }
  }
  for (const p of world.people) {
    if (p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h) return fail('People are in the way');
  }

  if (door) {
    const d = world.checkDoor(r, door);
    if (!d.ok) return d;
  }

  const inRect = (i: number) => {
    const x = i % grid.w;
    const y = (i / grid.w) | 0;
    return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
  };
  const mustReach: number[] = [];
  if (door) {
    const { dx, dy } = sideDelta(door.side);
    mustReach.push(grid.idx(door.x + dx, door.y + dy));
  }
  if (cutsCorridor(world, inRect, mustReach)) return fail('Would cut off part of the corridor');

  if (furnish === 'manual') return OK;
  if (door) {
    if (cachedLayout(world, defId, r, door) === null) return fail('The furniture will not fit');
  } else if (!sampleDoors(r).some((d) => cachedLayout(world, defId, r, d) !== null)) {
    return fail('The furniture will not fit');
  }
  return OK;
}

export function buildRoom(world: World, defId: string, rect: Rect, door: DoorPos, furnish: 'auto' | 'manual' = 'auto'): CommandResult {
  const r: Rect = { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
  const room = checkRoom(world, defId, r, door, furnish);
  if (!room.ok) return room;
  const layout = furnish === 'manual' ? [] : cachedLayout(world, defId, r, door);
  if (layout === null) return fail('The furniture will not fit');

  const grid = world.grid;
  const id = world.nextRoomId++;
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) grid.room[grid.idx(x, y)] = id;
  }
  grid.doors.add(grid.edgeKey(door.x, door.y, door.side));
  world.rooms.set(id, { id, def: defId, ...r, door: { ...door }, staff: [], queue: [], occupants: [], unfinished: furnish === 'manual' });
  for (const p of layout) {
    const o = newObject(world, p.def, p.x, p.y, id, p.rot);
    world.objects.set(o.id, o);
  }
  rebuildBlocked(world);
  grid.version++;
  spend(world, world.content.rooms[defId].cost);
  return OK;
}
