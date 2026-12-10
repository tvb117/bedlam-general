import { DIRS, sideDelta } from './grid';
import { refund, spend } from './economy';
import { releaseTask } from './handyman';
import { halt } from './movement';
import { doorOutsideTiles, footprint, importantTiles, objRot, pieceFits, reachFromEntrance, rebuildBlocked, roomReach, staffTileOf, useTile } from './objects';
import type { PieceLike, RoomGeo } from './objects';
import { layoutRoom } from './layout';
import type { Placement } from './layout';
import { bumpToQueueFront, refreshRoom } from './furnish';
import { clearRoutineState } from './routine';
import { EDIT_ROOM_FEE_SHARE, EDIT_ROOM_MIN_FEE, EDIT_TILE_SHARE } from './tuning';
import type { Rot } from '../content/types';
import type { CommandResult, DoorPos, Person, Rect, Room, WorldObject } from './types';
import type { World } from './world';

const OK: CommandResult = { ok: true };
const fail = (reason: string): CommandResult => ({ ok: false, reason });

const inRect = (r: Rect, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/**
 * What editing the room to `r` costs: nothing for the same rectangle; otherwise a flat fee (EDIT_ROOM_FEE_SHARE of the
 * build cost, at least EDIT_ROOM_MIN_FEE) plus EDIT_TILE_SHARE of the per-tile build price for every tile of NET floor area gained (new area minus old area).
 * Shrinking refunds nothing.
 */
export function editRoomCost(world: World, roomId: number, r: Rect): number {
  const room = world.rooms.get(roomId);
  const def = room ? world.content.rooms[room.def] : undefined;
  if (!room || !def || sameRect(room, r)) return 0;
  const added = Math.max(0, r.w * r.h - room.w * room.h); // net growth only: a pure move costs just the fee
  const perTile = def.cost / Math.max(1, def.minW * def.minH);
  const fee = Math.max(EDIT_ROOM_MIN_FEE, Math.round((def.cost * EDIT_ROOM_FEE_SHARE) / 10) * 10);
  return fee + Math.round(added * perTile * EDIT_TILE_SHARE);
}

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

/** Door check against the NEW rectangle: on its wall, opening onto a tile that will be corridor. */
function checkDoorFor(world: World, room: Room, r: Rect, door: DoorPos): CommandResult {
  if (!inRect(r, door.x, door.y)) return fail('Door must be on the room wall');
  const { dx, dy } = sideDelta(door.side);
  const ox = door.x + dx;
  const oy = door.y + dy;
  if (inRect(r, ox, oy)) return fail('Door must be on the room wall');
  const g = world.grid;
  if (!g.isOwned(ox, oy)) return fail('Door must open onto a corridor');
  const rid = g.roomAt(ox, oy);
  if (rid !== 0 && rid !== room.id) return fail('Door must open onto a corridor');
  if (rid === 0 && g.blocked[g.idx(ox, oy)]) return fail('Door must open onto a corridor');
  return OK;
}

/** Tiles reachable from the entrance once the room occupies `r` instead of its old rectangle. */
function reachAfter(world: World, room: Room, r: Rect): Uint8Array {
  const g = world.grid;
  const seen = new Uint8Array(g.w * g.h);
  const e = world.level.entrance;
  const passable = (x: number, y: number): boolean => {
    if (!g.isOwned(x, y) || inRect(r, x, y)) return false;
    if (inRect(room, x, y)) return true;
    const i = g.idx(x, y);
    return g.room[i] === 0 && g.blocked[i] === 0;
  };
  if (!passable(e.x, e.y)) return seen;
  const start = g.idx(e.x, e.y);
  const stack = [start];
  seen[start] = 1;
  while (stack.length > 0) {
    const t = stack.pop()!;
    const tx = t % g.w;
    const ty = (t / g.w) | 0;
    for (const d of DIRS) {
      const nx = tx + d.dx;
      const ny = ty + d.dy;
      if (!passable(nx, ny)) continue;
      const n = g.idx(nx, ny);
      if (seen[n]) continue;
      seen[n] = 1;
      stack.push(n);
    }
  }
  return seen;
}

function checkWithDoor(world: World, room: Room, r: Rect, door: DoorPos, before: Uint8Array): CommandResult {
  const d = checkDoorFor(world, room, r, door);
  if (!d.ok) return d;
  const g = world.grid;
  const { dx, dy } = sideDelta(door.side);
  const front = g.idx(door.x + dx, door.y + dy);
  const after = reachAfter(world, room, r);
  const oldFront = (() => {
    const o = sideDelta(room.door.side);
    return g.idx(room.door.x + o.dx, room.door.y + o.dy);
  })();
  for (const t of importantTiles(world)) {
    if (t === oldFront && t !== front) continue;
    if (before[t] && !after[t]) return fail('Would cut off part of the corridor');
  }
  if (!after[front]) return fail('Would cut off part of the corridor');
  if (planFurniture(world, room, r, door) === null) return fail('The furniture will not fit');
  return OK;
}

// ---- keeping the furniture ----------------------------------------------------------------------

interface FurniturePlan {
  /** Pieces that move with the room: same offset from the room's origin, same rotation. */
  keep: { o: WorldObject; x: number; y: number }[];
  /** Pieces that no longer fit and are laid out again (they keep their id, so machines keep their wear). */
  relay: { o: WorldObject; x: number; y: number; rot: Rot }[];
  /** Optional extras that no longer fit: sold at full price. */
  dropExtras: WorldObject[];
  decorKeep: { o: WorldObject; x: number; y: number }[];
  decorDrop: WorldObject[];
}

/**
 * Decides what happens to the room's furniture when it becomes rectangle `r` with door `d`: every piece stays at the
 * same offset and rotation where it still fits; required pieces that do not are laid out again around the others;
 * extras and decoration that do not fit are sold. Null if the required pieces cannot all be placed.
 */
function planFurniture(world: World, room: Room, r: Rect, d: DoorPos): FurniturePlan | null {
  const rdef = world.content.rooms[room.def];
  const names = new Set(rdef.objects.map((e) => e.def));
  const own = [...world.objects.values()].filter((o) => o.roomId === room.id).sort((a, b) => a.id - b.id);
  const geo: RoomGeo = { rect: r, door: d, pieces: [] };
  const plan: FurniturePlan = { keep: [], relay: [], dropExtras: [], decorKeep: [], decorDrop: [] };
  const failed = new Map<string, WorldObject[]>();
  const keptPlacements: Placement[] = [];
  for (const o of own) {
    if (!names.has(o.def)) continue;
    const x = r.x + (o.x - room.x);
    const y = r.y + (o.y - room.y);
    const rot = objRot(o);
    if (pieceFits(world, geo, o.def, x, y, rot, 0, false).ok) {
      geo.pieces.push({ id: o.id, def: o.def, x, y, rot });
      keptPlacements.push({ def: o.def, x, y, rot });
      plan.keep.push({ o, x, y });
    } else {
      const l = failed.get(o.def);
      if (l) l.push(o);
      else failed.set(o.def, [o]);
    }
  }
  const items: string[] = [];
  const reuse: WorldObject[] = [];
  for (const [def, list] of failed) {
    const count = rdef.objects.filter((e) => e.def === def).reduce((a, e) => a + e.count, 0);
    const placedBefore = own.filter((o) => o.def === def).length;
    const kept = placedBefore - list.length;
    const need = Math.max(0, Math.min(count, placedBefore) - kept);
    for (let i = 0; i < list.length; i++) {
      if (i < need) {
        items.push(def);
        reuse.push(list[i]);
      } else plan.dropExtras.push(list[i]);
    }
  }
  if (items.length > 0) {
    const lay = layoutRoom(world.content, room.def, r, d, { fixed: keptPlacements, items });
    if (lay === null) return null;
    lay.forEach((pl, i) => {
      plan.relay.push({ o: reuse[i], x: pl.x, y: pl.y, rot: pl.rot });
      geo.pieces.push({ id: reuse[i].id, def: pl.def, x: pl.x, y: pl.y, rot: pl.rot });
    });
  }
  for (const o of own) {
    if (names.has(o.def)) continue;
    const x = r.x + (o.x - room.x);
    const y = r.y + (o.y - room.y);
    const rot = objRot(o);
    if (world.content.objects[o.def]?.inRoom && pieceFits(world, geo, o.def, x, y, rot, 0, false).ok) {
      geo.pieces.push({ id: o.id, def: o.def, x, y, rot } as PieceLike);
      plan.decorKeep.push({ o, x, y });
    } else plan.decorDrop.push(o);
  }
  return plan;
}

/**
 * Would `editRoom` succeed? Same validation as a new room (owned land, minimum size, no overlap with OTHER rooms or
 * corridor objects, door valid, corridor stays connected, furniture fits) but the new rectangle may overlap the
 * room's own old tiles. Without a door, the old door and the middle of each side are tried.
 */
export function checkEditRoom(world: World, roomId: number, rect: Rect, door?: DoorPos): CommandResult {
  const room = world.rooms.get(roomId);
  if (!room) return fail('No such room');
  if (world.status === 'lost') return fail('The level is over');
  const def = world.content.rooms[room.def];
  if (!def) return fail('Unknown room type');
  const r: Rect = { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
  if (![r.x, r.y, r.w, r.h].every(Number.isInteger)) return fail('Bad rectangle');
  const fits = (r.w >= def.minW && r.h >= def.minH) || (r.w >= def.minH && r.h >= def.minW);
  if (!fits) return fail(def.name + ' needs at least ' + def.minW + '×' + def.minH);
  const cost = editRoomCost(world, roomId, r);
  if (world.money < cost) return fail('Not enough money');
  const g = world.grid;
  const e = world.level.entrance;
  const fronts = doorOutsideTiles(world);
  const own = sideDelta(room.door.side);
  fronts.delete(g.idx(room.door.x + own.dx, room.door.y + own.dy));
  const corridorClaim = new Map<number, string>();
  for (const o of world.objects.values()) {
    if (o.roomId !== 0) continue;
    const od = world.content.objects[o.def];
    if (!od) continue;
    for (const t of footprint(od, o.x, o.y, objRot(o))) if (g.inBounds(t.x, t.y)) corridorClaim.set(g.idx(t.x, t.y), od.name);
    for (const t of [useTile(od, o.x, o.y, objRot(o)), staffTileOf(od, o.x, o.y, objRot(o))]) if (t && g.inBounds(t.x, t.y)) corridorClaim.set(g.idx(t.x, t.y), od.name);
  }
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      if (!g.isOwned(x, y)) return fail('Outside your hospital');
      const rid = g.roomAt(x, y);
      if (rid !== 0 && rid !== roomId) return fail('Overlaps another room');
      if (x === e.x && y === e.y) return fail('Blocks the entrance');
      const i = g.idx(x, y);
      if (fronts.has(i)) return fail('Blocks a door');
      if (rid === 0) {
        const c = corridorClaim.get(i);
        if (c !== undefined) return fail((/^[aeiou]/i.test(c) ? 'An ' : 'A ') + c.toLowerCase() + ' is in the way');
        if (g.blocked[i]) return fail('Something is in the way');
      }
    }
  }
  const before = reachFromEntrance(world);
  if (door) return checkWithDoor(world, room, r, door, before);
  let firstFail: CommandResult | null = null;
  for (const d of [room.door, ...sampleDoors(r)]) {
    const res = checkWithDoor(world, room, r, d, before);
    if (res.ok) return OK;
    firstFail ??= res;
  }
  return firstFail ?? fail('No door fits');
}

// ---- carrying it out -----------------------------------------------------------------------------

function bfsNearest(world: World, sx: number, sy: number, ok: (i: number) => boolean): number {
  const g = world.grid;
  const start = g.idx(sx, sy);
  if (ok(start)) return start;
  const seen = new Set<number>([start]);
  const queue = [start];
  for (let h = 0; h < queue.length; h++) {
    const t = queue[h];
    const tx = t % g.w;
    const ty = (t / g.w) | 0;
    for (const d of DIRS) {
      const nx = tx + d.dx;
      const ny = ty + d.dy;
      if (!g.inBounds(nx, ny)) continue;
      const n = g.idx(nx, ny);
      if (seen.has(n)) continue;
      seen.add(n);
      if (ok(n)) return n;
      queue.push(n);
    }
  }
  return -1;
}

function belongsTo(world: World, p: Person, room: Room): boolean {
  if (p.kind === 'patient') return p.roomId === room.id;
  if (p.roomId === room.id || p.trainRoom === room.id) return true;
  const sofa = p.restObjectId ? world.objects.get(p.restObjectId) : undefined;
  return !!sofa && sofa.roomId === room.id;
}

/** After the layout changed: nobody stands on a blocked tile, in a cut-off pocket, or inside a room they have no business in. */
function relocate(world: World, room: Room, old: Rect): void {
  const g = world.grid;
  const corr = reachFromEntrance(world);
  const inside = roomReach(world, room);
  const corridorOk = (i: number) => g.walkable(i % g.w, (i / g.w) | 0) && g.room[i] === 0 && corr[i] === 1;
  const roomOk = (i: number) => g.room[i] === room.id && inside[i] === 1;
  for (const p of world.people) {
    const i = g.idx(p.x, p.y);
    const rid = g.room[i];
    let target: ((i: number) => boolean) | null = null;
    if (!g.walkable(p.x, p.y)) target = rid === room.id ? roomOk : corridorOk;
    else if (rid === 0) {
      if (!corr[i]) target = corridorOk;
    } else if (rid === room.id) {
      const swallowed = !inRect(old, p.x, p.y);
      if (swallowed && !belongsTo(world, p, room)) target = corridorOk;
      else if (!inside[i]) target = roomOk;
    }
    if (!target) continue;
    const t = bfsNearest(world, p.x, p.y, target);
    if (t < 0) continue;
    p.x = t % g.w;
    p.y = (t / g.w) | 0;
    halt(p);
    p.wait = 0;
    p.stuck = 0;
  }
}

/**
 * Moves, resizes and/or re-doors a room. The room keeps its id, staff and queue; the furniture is laid out again
 * (machines keep their wear), patients inside go back to the front of the queue, decoration stays at the same offset
 * if it still fits (otherwise it is removed with a full refund), and anyone standing where a wall or object now is
 * is moved to the nearest free tile.
 */
export function editRoom(world: World, roomId: number, rect: Rect, door: DoorPos): CommandResult {
  const chk = checkEditRoom(world, roomId, rect, door);
  if (!chk.ok) return chk;
  const room = world.rooms.get(roomId)!;
  const r: Rect = { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
  const d: DoorPos = { x: door.x, y: door.y, side: door.side };
  const old: Rect = { x: room.x, y: room.y, w: room.w, h: room.h };
  const oldDoor: DoorPos = { ...room.door };
  if (sameRect(old, r) && oldDoor.x === d.x && oldDoor.y === d.y && oldDoor.side === d.side) return OK;
  const plan = planFurniture(world, room, r, d);
  if (plan === null) return fail('The furniture will not fit');
  const cost = editRoomCost(world, roomId, r);
  const g = world.grid;

  // Patients being seen go back to the front of the queue; the rest of the line stays.
  const inside = [...room.occupants];
  for (const id of [...inside].reverse()) bumpToQueueFront(world, room, id);
  for (const p of world.people) {
    if (p.kind !== 'patient' || p.roomId !== roomId) continue;
    halt(p);
  }
  clearRoutineState(world, room);

  const own = [...world.objects.values()].filter((o) => o.roomId === roomId);
  const furniture = new Set(own.filter((o) => !plan.decorKeep.some((k) => k.o === o) && !plan.decorDrop.includes(o)).map((o) => o.id));
  for (const p of world.people) {
    if (p.kind !== 'staff') continue;
    if (p.task && furniture.has(p.task.objectId)) {
      releaseTask(world, p);
      p.state = 'idle';
      p.goal = -1;
      halt(p);
    }
  }
  for (const k of plan.keep) {
    k.o.x = k.x;
    k.o.y = k.y;
  }
  for (const k of plan.relay) {
    k.o.x = k.x;
    k.o.y = k.y;
    if (k.rot) k.o.rot = k.rot;
    else delete k.o.rot;
  }
  for (const o of plan.dropExtras) {
    world.objects.delete(o.id);
    refund(world, world.content.objects[o.def]?.cost ?? 0);
  }
  for (const o of plan.decorDrop) {
    world.objects.delete(o.id);
    refund(world, world.content.objects[o.def]?.cost ?? 0);
  }
  for (const k of plan.decorKeep) {
    k.o.x = k.x;
    k.o.y = k.y;
    k.o.userId = 0;
  }

  // The grid.
  for (let y = old.y; y < old.y + old.h; y++) for (let x = old.x; x < old.x + old.w; x++) g.room[g.idx(x, y)] = 0;
  g.doors.delete(g.edgeKey(oldDoor.x, oldDoor.y, oldDoor.side));
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      const i = g.idx(x, y);
      g.room[i] = roomId;
      world.litter.delete(i);
    }
  }
  g.doors.add(g.edgeKey(d.x, d.y, d.side));
  room.x = r.x;
  room.y = r.y;
  room.w = r.w;
  room.h = r.h;
  room.door = d;
  rebuildBlocked(world);
  g.version++;
  spend(world, cost);
  if (cost > 0) room.extraPaid = (room.extraPaid ?? 0) + cost;
  refreshRoom(world, room);

  // People: staff walk to their new posts, nobody stays in a wall, nobody keeps a path through one.
  for (const p of world.people) {
    if (p.kind !== 'staff') continue;
    const sofa = p.restObjectId ? world.objects.get(p.restObjectId) : undefined;
    if (sofa && sofa.roomId === roomId && (p.state === 'resting' || p.state === 'toRest')) {
      p.state = 'toRest';
      halt(p);
    } else if (p.roomId === roomId || p.trainRoom === roomId) {
      if (p.state === 'working' || p.state === 'toWork') p.state = 'toWork';
      halt(p);
    }
  }
  relocate(world, room, old);
  const changed = new Set<number>();
  for (const rc of [old, r]) for (let y = rc.y; y < rc.y + rc.h; y++) for (let x = rc.x; x < rc.x + rc.w; x++) changed.add(g.idx(x, y));
  for (const p of world.people) {
    if (p.path.length > 0 && p.path.some((t) => changed.has(t))) halt(p);
  }
  return OK;
}
