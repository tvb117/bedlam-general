import type { Rot } from '../content/types';
import { refund, spend } from './economy';
import { releaseTask } from './handyman';
import { layoutRoom } from './layout';
import { halt } from './movement';
import { geoOf, newObject, objRot, pieceFits, rebuildBlocked, roomReach, staffTileOf, useTile } from './objects';
import { reseek } from './patients';
import { clearRoutineState, dropRun, releaseObjectUsers } from './routine';
import { releaseRest, unassign } from './staff';
import { EXTRA_REFUND } from './tuning';
import type { Placement } from './layout';
import type { CommandResult, Room, RoomNeeds, WorldObject } from './types';
import type { World } from './world';

const OK: CommandResult = { ok: true };
const fail = (reason: string): CommandResult => ({ ok: false, reason });

/** Money paid for optional extras standing in the room (pieces beyond the required count). */
export function extrasPaid(world: World, room: Room): number {
  const def = world.content.rooms[room.def];
  let sum = 0;
  const seen = new Set<string>();
  for (const e of def?.objects ?? []) {
    if (seen.has(e.def)) continue;
    seen.add(e.def);
    const count = def.objects.filter((x) => x.def === e.def).reduce((a, x) => a + x.count, 0);
    const placed = placedCount(world, room.id, e.def);
    sum += Math.max(0, placed - count) * (world.content.objects[e.def]?.cost ?? 0);
  }
  return sum;
}

/** The room's furniture (defs listed in RoomDef.objects), lowest id first. */
export function furnitureOf(world: World, room: Room): WorldObject[] {
  const def = world.content.rooms[room.def];
  const names = new Set((def?.objects ?? []).map((o) => o.def));
  const out: WorldObject[] = [];
  for (const o of world.objects.values()) if (o.roomId === room.id && names.has(o.def)) out.push(o);
  return out.sort((a, b) => a.id - b.id);
}

export function placedCount(world: World, roomId: number, defId: string): number {
  let n = 0;
  for (const o of world.objects.values()) if (o.roomId === roomId && o.def === defId) n++;
  return n;
}

/** Phase 6 contract: what a room still needs before it opens. */
export function roomNeeds(world: World, roomId: number): RoomNeeds {
  const room = world.rooms.get(roomId);
  const def = room ? world.content.rooms[room.def] : undefined;
  if (!room || !def) return { missing: [], extras: [], unreachable: [], ready: true };
  const missing: { def: string; count: number }[] = [];
  const extras: { def: string; count: number }[] = [];
  const counts = new Map<string, { count: number; max: number }>();
  for (const o of def.objects) {
    const c = counts.get(o.def) ?? { count: 0, max: 0 };
    c.count += o.count;
    c.max += o.max ?? o.count;
    counts.set(o.def, c);
  }
  for (const [d, c] of counts) {
    const placed = placedCount(world, roomId, d);
    if (placed < c.count) missing.push({ def: d, count: c.count - placed });
    const more = c.max - Math.max(placed, c.count);
    if (more > 0) extras.push({ def: d, count: more });
  }
  const unreachable: number[] = [];
  const reach = roomReach(world, room);
  const g = world.grid;
  for (const o of world.objects.values()) {
    if (o.roomId !== roomId) continue;
    const od = world.content.objects[o.def];
    if (!od) continue;
    const r = objRot(o);
    for (const t of [useTile(od, o.x, o.y, r), staffTileOf(od, o.x, o.y, r)]) {
      if (t && (!g.inBounds(t.x, t.y) || !reach[g.idx(t.x, t.y)])) {
        unreachable.push(o.id);
        break;
      }
    }
  }
  return { missing, extras, unreachable, ready: missing.length === 0 && unreachable.length === 0 };
}

/** Lets an interrupted patient go back to the front of the room's queue. */
export function bumpToQueueFront(world: World, room: Room, pid: number): void {
  const p = world.getPerson(pid);
  dropRun(world, room, pid);
  room.occupants = room.occupants.filter((id) => id !== pid);
  if (!p || p.kind !== 'patient') return;
  for (const o of world.objects.values()) if (o.userId === pid && o.roomId === room.id) o.userId = 0;
  if (p.objectId && world.objects.get(p.objectId)?.roomId === room.id) p.objectId = 0;
  room.queue = [pid, ...room.queue.filter((id) => id !== pid)];
  p.roomId = room.id;
  p.state = 'toRoom';
  p.phase = 'walk';
  p.timer = 0;
  p.anim = undefined;
  p.animObject = undefined;
  halt(p);
}

/** Closes a room that cannot work: staff and patients are sent away exactly like when it is demolished. */
export function closeRoom(world: World, room: Room): void {
  for (const p of world.people) {
    if (p.kind === 'patient') {
      if (p.roomId === room.id) reseek(world, p);
    } else {
      if (p.roomId === room.id || p.trainRoom === room.id) unassign(world, p);
      const sofa = p.restObjectId ? world.objects.get(p.restObjectId) : undefined;
      if (sofa && sofa.roomId === room.id) {
        releaseRest(world, p);
        p.state = p.roomId || p.objectId ? 'toWork' : 'idle';
        halt(p);
      }
    }
  }
  room.queue = [];
  room.occupants = [];
  room.staff = [];
  clearRoutineState(world, room);
}

/** Recomputes Room.unfinished; a room that just lost something it needs is closed. */
export function refreshRoom(world: World, room: Room): void {
  const needs = roomNeeds(world, room.id);
  room.unfinished = !needs.ready;
  if (room.unfinished) closeRoom(world, room);
}

function afterChange(world: World, room: Room): void {
  rebuildBlocked(world);
  world.grid.version++;
  refreshRoom(world, room);
}

// ---- commands -----------------------------------------------------------------------------------

/** Phase 6 contract. Would placeFurniture (or moveFurniture when movingId is given) succeed here? */
export function checkFurniture(world: World, roomId: number, defId: string, x: number, y: number, rot: Rot, movingId = 0): CommandResult {
  if (world.status === 'lost') return fail('The level is over');
  const room = world.rooms.get(roomId);
  if (!room) return fail('No such room');
  const rdef = world.content.rooms[room.def];
  const od = world.content.objects[defId];
  if (!rdef || !od) return fail('Unknown object');
  if (![x, y].every(Number.isInteger) || ![0, 1, 2, 3].includes(rot)) return fail('Bad position');
  if (movingId) {
    const o = world.objects.get(movingId);
    if (!o || o.roomId !== roomId || o.def !== defId) return fail('No such piece in this room');
    if (!rdef.objects.some((e) => e.def === defId) && !od.inRoom) return fail('Not a piece of this room');
  } else {
    const entries = rdef.objects.filter((e) => e.def === defId);
    if (entries.length === 0) return fail('The ' + rdef.name + ' has no use for a ' + od.name);
    const count = entries.reduce((a, e) => a + e.count, 0);
    const max = entries.reduce((a, e) => a + (e.max ?? e.count), 0);
    const placed = placedCount(world, roomId, defId);
    if (placed >= max) return fail('No room for more than ' + max + ' of those');
    if (placed >= count && od.cost > 0 && world.money < od.cost) return fail('Not enough money');
  }
  return pieceFits(world, geoOf(world, room), defId, x, y, rot, movingId);
}

export function placeFurniture(world: World, roomId: number, defId: string, x: number, y: number, rot: Rot): CommandResult {
  const res = checkFurniture(world, roomId, defId, x, y, rot);
  if (!res.ok) return res;
  const room = world.rooms.get(roomId)!;
  const od = world.content.objects[defId];
  const count = world.content.rooms[room.def].objects.filter((e) => e.def === defId).reduce((a, e) => a + e.count, 0);
  const extra = placedCount(world, roomId, defId) >= count;
  const o = newObject(world, defId, x, y, roomId, rot);
  world.objects.set(o.id, o);
  if (extra && od.cost > 0) spend(world, od.cost);
  afterChange(world, room);
  return OK;
}

export function moveFurniture(world: World, objectId: number, x: number, y: number, rot: Rot): CommandResult {
  const o = world.objects.get(objectId);
  if (!o || o.roomId === 0) return fail('No such piece of furniture');
  const room = world.rooms.get(o.roomId);
  if (!room) return fail('No such room');
  const res = checkFurniture(world, room.id, o.def, x, y, rot, objectId);
  if (!res.ok) return res;
  if (o.x === x && o.y === y && objRot(o) === rot) return OK;
  releaseUsers(world, room, o);
  o.x = x;
  o.y = y;
  if (rot) o.rot = rot;
  else delete o.rot;
  afterChange(world, room);
  return OK;
}

/** Everyone using the object lets go: patients return to the front of the queue, staff walk on. */
export function releaseUsers(world: World, room: Room, o: WorldObject): void {
  const bump = releaseObjectUsers(world, room, o.id);
  for (const pid of bump) bumpToQueueFront(world, room, pid);
  for (const p of world.people) {
    if (p.kind === 'patient') {
      if (p.objectId === o.id && p.roomId === room.id && room.occupants.includes(p.id) && !bump.includes(p.id)) bumpToQueueFront(world, room, p.id);
      continue;
    }
    if (p.task && p.task.objectId === o.id) {
      releaseTask(world, p);
      p.state = 'idle';
      p.goal = -1;
      halt(p);
    }
    if (p.restObjectId === o.id) {
      releaseRest(world, p);
      p.state = p.roomId || p.objectId ? 'toWork' : 'idle';
      halt(p);
    }
    if (p.roomId === room.id && (p.state === 'working' || p.state === 'toWork')) halt(p);
  }
  o.userId = 0;
  o.staffId = 0;
}

export function removeFurniture(world: World, objectId: number): CommandResult {
  const o = world.objects.get(objectId);
  if (!o || o.roomId === 0) return fail('No such piece of furniture');
  const room = world.rooms.get(o.roomId);
  if (!room) return fail('No such room');
  const rdef = world.content.rooms[room.def];
  const od = world.content.objects[o.def];
  const entry = rdef.objects.filter((e) => e.def === o.def);
  if (entry.length === 0) {
    if (od?.inRoom) return fail('Sell decoration with removeObject');
    return fail('Not a piece of this room');
  }
  const count = entry.reduce((a, e) => a + e.count, 0);
  const wasExtra = placedCount(world, room.id, o.def) > count;
  releaseUsers(world, room, o);
  world.objects.delete(objectId);
  if (wasExtra && od) refund(world, Math.floor(od.cost * EXTRA_REFUND));
  afterChange(world, room);
  return OK;
}

/** Lays out every still-missing required piece around what already stands. */
export function autoFurnish(world: World, roomId: number): CommandResult {
  const room = world.rooms.get(roomId);
  if (!room) return fail('No such room');
  if (world.status === 'lost') return fail('The level is over');
  const needs = roomNeeds(world, roomId);
  if (needs.missing.length === 0) {
    if (needs.ready) return OK;
    return fail('Something the room needs cannot be reached: move the furniture');
  }
  const items: string[] = [];
  for (const m of needs.missing) for (let i = 0; i < m.count; i++) items.push(m.def);
  const fixed: Placement[] = [];
  for (const o of world.objects.values()) if (o.roomId === roomId) fixed.push({ def: o.def, x: o.x, y: o.y, rot: objRot(o) });
  const rect = { x: room.x, y: room.y, w: room.w, h: room.h };
  const lay = layoutRoom(world.content, room.def, rect, room.door, { fixed, items });
  if (lay === null) return fail('The rest of the furniture will not fit: make room or move things');
  for (const pl of lay) {
    const od = world.content.objects[pl.def];
    if (od?.blocks) {
      for (const p of world.people) {
        if (od && p.x >= pl.x && p.y >= pl.y) {
          const fp = pl.rot % 2 === 0 ? { w: od.w, h: od.h } : { w: od.h, h: od.w };
          if (p.x < pl.x + fp.w && p.y < pl.y + fp.h) return fail('People are in the way');
        }
      }
    }
  }
  for (const pl of lay) {
    const o = newObject(world, pl.def, pl.x, pl.y, roomId, pl.rot);
    world.objects.set(o.id, o);
  }
  afterChange(world, room);
  return OK;
}
