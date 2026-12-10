import { DIRS, sideDelta } from './grid';
import type { ObjectDef, Rot } from '../content/types';
import { claimTilesOf, footprintTiles, normRot, staffTileOf as staffTileRot, useTileOf } from './furniture';
import type { TileXY } from './furniture';
import type { CommandResult, DoorPos, Rect, Room, WorldObject } from './types';
import type { World } from './world';

const OK: CommandResult = { ok: true };
const fail = (reason: string): CommandResult => ({ ok: false, reason });

export type { TileXY };

/** Footprint tiles of an object with origin (x, y) turned `rot` quarter turns. */
export function footprint(def: ObjectDef, x: number, y: number, rot: Rot = 0): TileXY[] {
  return footprintTiles(def, x, y, rot);
}

export function useTile(def: ObjectDef, x: number, y: number, rot: Rot = 0): TileXY | null {
  return useTileOf(def, x, y, rot);
}

export const staffTileOf = staffTileRot;

/** Everything an object occupies or needs free: footprint, use tile, staff tile. */
export function claimTiles(def: ObjectDef, x: number, y: number, rot: Rot = 0): TileXY[] {
  return claimTilesOf(def, x, y, rot);
}

export const objRot = (o: { rot?: Rot }): Rot => normRot(o.rot);

/** Tile index -> object id for every claimed tile (optionally ignoring one object). */
export function claimMap(world: World, excludeId = 0): Map<number, number> {
  const m = new Map<number, number>();
  for (const o of world.objects.values()) {
    if (o.id === excludeId) continue;
    const def = world.content.objects[o.def];
    if (!def) continue;
    for (const t of claimTiles(def, o.x, o.y, objRot(o))) {
      if (world.grid.inBounds(t.x, t.y)) m.set(world.grid.idx(t.x, t.y), o.id);
    }
  }
  return m;
}

/** Corridor tiles just outside each room's door. */
export function doorOutsideTiles(world: World): Set<number> {
  const s = new Set<number>();
  for (const r of world.rooms.values()) {
    const { dx, dy } = sideDelta(r.door.side);
    s.add(world.grid.idx(r.door.x + dx, r.door.y + dy));
  }
  return s;
}

/** Recomputes grid.blocked from the blocking objects that exist. */
export function rebuildBlocked(world: World): void {
  const grid = world.grid;
  grid.blocked.fill(0);
  for (const o of world.objects.values()) {
    const def = world.content.objects[o.def];
    if (!def || !def.blocks) continue;
    for (const t of footprint(def, o.x, o.y, objRot(o))) if (grid.inBounds(t.x, t.y)) grid.blocked[grid.idx(t.x, t.y)] = 1;
  }
}

/** Corridor tiles reachable from the entrance, optionally treating some tiles as blocked. */
export function reachFromEntrance(world: World, extraBlocked?: (tile: number) => boolean): Uint8Array {
  const grid = world.grid;
  const seen = new Uint8Array(grid.w * grid.h);
  const e = world.level.entrance;
  const start = grid.idx(e.x, e.y);
  if (!grid.walkable(e.x, e.y) || (extraBlocked && extraBlocked(start))) return seen;
  const stack = [start];
  seen[start] = 1;
  while (stack.length > 0) {
    const t = stack.pop()!;
    const tx = t % grid.w;
    const ty = (t / grid.w) | 0;
    for (const d of DIRS) {
      const nx = tx + d.dx;
      const ny = ty + d.dy;
      if (!grid.walkable(nx, ny) || grid.roomAt(nx, ny) !== 0) continue;
      const n = grid.idx(nx, ny);
      if (seen[n] || (extraBlocked && extraBlocked(n))) continue;
      seen[n] = 1;
      stack.push(n);
    }
  }
  return seen;
}

/** Corridor tiles that must stay connected to the entrance: door fronts and corridor-object use/staff tiles. */
export function importantTiles(world: World): number[] {
  const out: number[] = [...doorOutsideTiles(world)];
  for (const o of world.objects.values()) {
    if (o.roomId !== 0) continue;
    const def = world.content.objects[o.def];
    if (!def) continue;
    const u = useTile(def, o.x, o.y, objRot(o));
    const s = staffTileOf(def, o.x, o.y, objRot(o));
    if (u && world.grid.inBounds(u.x, u.y)) out.push(world.grid.idx(u.x, u.y));
    if (s && world.grid.inBounds(s.x, s.y)) out.push(world.grid.idx(s.x, s.y));
  }
  return out;
}

/**
 * Would treating `extraBlocked` tiles as solid cut anything off from the entrance? Tiles in `mustReach`
 * (new door fronts, new use tiles) have to be reachable afterwards; existing important tiles only
 * must not lose a connection they had.
 */
export function cutsCorridor(world: World, extraBlocked: (tile: number) => boolean, mustReach: number[]): boolean {
  const before = reachFromEntrance(world);
  const after = reachFromEntrance(world, extraBlocked);
  for (const t of importantTiles(world)) if (before[t] && !after[t]) return true;
  for (const t of mustReach) if (!after[t]) return true;
  return false;
}

/** Tile index just inside a room's door (the door tile itself when the room is one tile deep). */
export function doorInsideTile(world: World, room: Room): number {
  const { dx, dy } = sideDelta(room.door.side);
  const x = room.door.x - dx;
  const y = room.door.y - dy;
  const inside = x >= room.x && x < room.x + room.w && y >= room.y && y < room.y + room.h;
  return inside ? world.grid.idx(x, y) : world.grid.idx(room.door.x, room.door.y);
}

/** Tiles of the room a person can walk to from its door tile, optionally treating some tiles as solid. 1 = reachable. */
export function roomReach(world: World, room: Room, extraBlocked?: (tile: number) => boolean): Uint8Array {
  const grid = world.grid;
  const seen = new Uint8Array(grid.w * grid.h);
  const start = grid.idx(room.door.x, room.door.y);
  if (!grid.walkable(room.door.x, room.door.y) || (extraBlocked && extraBlocked(start))) return seen;
  const stack = [start];
  seen[start] = 1;
  while (stack.length > 0) {
    const t = stack.pop()!;
    const tx = t % grid.w;
    const ty = (t / grid.w) | 0;
    for (const d of DIRS) {
      const nx = tx + d.dx;
      const ny = ty + d.dy;
      if (!grid.walkable(nx, ny) || grid.roomAt(nx, ny) !== room.id) continue;
      const n = grid.idx(nx, ny);
      if (seen[n] || (extraBlocked && extraBlocked(n))) continue;
      seen[n] = 1;
      stack.push(n);
    }
  }
  return seen;
}

export interface PieceLike {
  id: number;
  def: string;
  x: number;
  y: number;
  rot: Rot;
}

/** A room as it is, or as it would be: rectangle, door and the pieces standing in it. */
export interface RoomGeo {
  rect: Rect;
  door: DoorPos;
  pieces: PieceLike[];
}

export function geoOf(world: World, room: Room): RoomGeo {
  const pieces: PieceLike[] = [];
  for (const o of world.objects.values()) if (o.roomId === room.id) pieces.push({ id: o.id, def: o.def, x: o.x, y: o.y, rot: objRot(o) });
  return { rect: { x: room.x, y: room.y, w: room.w, h: room.h }, door: room.door, pieces };
}

/**
 * Can this piece (room furniture or decoration) stand with its origin at (x, y), turned `rot`, inside the room
 * described by `geo`? Never on the door or the tile in front of it, never on a tile some other piece needs
 * (footprint, use, staff), the use and staff tiles must lie inside the room, and a blocking piece may not cut
 * the door off from any use/staff tile. `movingId` is ignored among the pieces; `checkPeople` refuses a blocking
 * footprint on a person.
 */
export function pieceFits(world: World, geo: RoomGeo, defId: string, x: number, y: number, rot: Rot, movingId = 0, checkPeople = true): CommandResult {
  const def = world.content.objects[defId];
  if (!def) return fail('Unknown object');
  const grid = world.grid;
  const { rect, door: dpos } = geo;
  const inside = (tx: number, ty: number) => tx >= rect.x && ty >= rect.y && tx < rect.x + rect.w && ty < rect.y + rect.h;
  const pieces = geo.pieces.filter((p) => p.id !== movingId);
  const claims = new Set<number>();
  for (const p of pieces) {
    const od = world.content.objects[p.def];
    if (!od) continue;
    for (const t of claimTiles(od, p.x, p.y, p.rot)) if (grid.inBounds(t.x, t.y)) claims.add(grid.idx(t.x, t.y));
  }
  const door = grid.idx(dpos.x, dpos.y);
  const sd = sideDelta(dpos.side);
  const fx = dpos.x - sd.dx;
  const fy = dpos.y - sd.dy;
  const front = inside(fx, fy) ? grid.idx(fx, fy) : door;
  for (const t of claimTiles(def, x, y, rot)) {
    if (!grid.inBounds(t.x, t.y) || !inside(t.x, t.y)) return fail('It has to fit inside the room');
    const i = grid.idx(t.x, t.y);
    if (i === door || i === front) return fail('Keep the doorway clear');
    if (claims.has(i)) return fail('Something is in the way');
  }
  const foot = footprint(def, x, y, rot);
  const footSet = new Set(foot.map((t) => grid.idx(t.x, t.y)));
  const needs: number[] = [];
  for (const t of [useTile(def, x, y, rot), staffTileOf(def, x, y, rot)]) {
    if (!t) continue;
    const i = grid.idx(t.x, t.y);
    if (def.blocks && footSet.has(i)) return fail('Its working spot is blocked');
    needs.push(i);
  }
  if (def.blocks && checkPeople) {
    for (const p of world.people) for (const t of foot) if (p.x === t.x && p.y === t.y) return fail('People are in the way');
  }
  const solid = new Set<number>();
  if (def.blocks) for (const i of footSet) solid.add(i);
  for (const p of pieces) {
    const od = world.content.objects[p.def];
    if (!od) continue;
    if (od.blocks) for (const t of footprint(od, p.x, p.y, p.rot)) solid.add(grid.idx(t.x, t.y));
    for (const t of [useTile(od, p.x, p.y, p.rot), staffTileOf(od, p.x, p.y, p.rot)]) if (t) needs.push(grid.idx(t.x, t.y));
  }
  const seen = new Uint8Array(grid.w * grid.h);
  const stack = [door];
  seen[door] = 1;
  while (stack.length > 0) {
    const tt = stack.pop()!;
    const tx = tt % grid.w;
    const ty = (tt / grid.w) | 0;
    for (const d of DIRS) {
      const nx = tx + d.dx;
      const ny = ty + d.dy;
      if (!grid.inBounds(nx, ny) || !inside(nx, ny)) continue;
      const n = grid.idx(nx, ny);
      if (seen[n] || solid.has(n)) continue;
      seen[n] = 1;
      stack.push(n);
    }
  }
  if (!seen[front]) return fail('Would block the doorway');
  for (const i of needs) if (!seen[i]) return fail('Would cut off a working spot');
  return OK;
}

export interface PieceOpts {
  /** Object being moved: ignored by every check. */
  movingId?: number;
  /** Skip the check for people standing in the way (used when editRoom puts pieces back). */
  free?: boolean;
}

/** pieceFits against the room as it stands. */
export function checkRoomPiece(world: World, roomId: number, defId: string, x: number, y: number, rot: Rot, opts: PieceOpts = {}): CommandResult {
  const room = world.rooms.get(roomId);
  if (!room) return fail('No such room');
  return pieceFits(world, geoOf(world, room), defId, x, y, rot, opts.movingId ?? 0, !opts.free);
}

/**
 * Can this decoration (ObjectDef.inRoom) stand with its origin at (x, y) inside room `roomId`? `free` skips the money
 * check (used when editRoom puts decoration back).
 */
export function checkRoomObject(world: World, defId: string, x: number, y: number, roomId: number, free = false, rot: Rot = 0): CommandResult {
  const def = world.content.objects[defId];
  if (!def) return fail('Unknown object');
  if (!def.inRoom) return fail(def.name + ' goes in corridors');
  if (!world.rooms.has(roomId)) return fail('No such room');
  if (!free && world.money < def.cost) return fail('Not enough money');
  return checkRoomPiece(world, roomId, defId, x, y, rot, { free });
}

/** Can this object stand with its origin at (x, y)? Corridor tiles take corridor objects, room tiles take decoration. */
export function checkObjectAt(world: World, defId: string, x: number, y: number, rot: Rot = 0): CommandResult {
  const def = world.content.objects[defId];
  if (!def) return fail('Unknown object');
  const room = world.grid.roomAt(x, y);
  if (room === 0) return checkCorridorObject(world, defId, x, y, rot);
  if (!def.inRoom) return fail('Corridors only');
  return checkRoomObject(world, defId, x, y, room, false, rot);
}

/** Can this corridor object stand with its origin at (x, y)? */
export function checkCorridorObject(world: World, defId: string, x: number, y: number, rot: Rot = 0): CommandResult {
  const def = world.content.objects[defId];
  if (!def) return fail('Unknown object');
  if (!def.corridor) return fail(def.name + ' goes inside a room');
  if (world.money < def.cost) return fail('Not enough money');
  const grid = world.grid;
  const e = world.level.entrance;
  const doors = doorOutsideTiles(world);
  const claims = claimMap(world);
  const foot = footprint(def, x, y, rot);

  for (const t of claimTiles(def, x, y, rot)) {
    if (!grid.inBounds(t.x, t.y)) return fail('Outside the map');
    if (!grid.isOwned(t.x, t.y)) return fail('Outside your hospital');
    const i = grid.idx(t.x, t.y);
    if (grid.roomAt(t.x, t.y) !== 0) return fail('Corridors only');
    if (grid.blocked[i]) return fail('Something is in the way');
    if (claims.has(i)) return fail('Something is in the way');
  }
  for (const t of foot) {
    if (t.x === e.x && t.y === e.y) return fail('Blocks the entrance');
    if (doors.has(grid.idx(t.x, t.y))) return fail('Blocks a door');
  }
  if (def.blocks) {
    for (const p of world.people) {
      for (const t of foot) {
        if (p.x === t.x && p.y === t.y) return fail('People are in the way');
      }
    }
  }
  const mustReach: number[] = [];
  const u = useTile(def, x, y, rot);
  const s = staffTileOf(def, x, y, rot);
  if (u) mustReach.push(grid.idx(u.x, u.y));
  if (s) mustReach.push(grid.idx(s.x, s.y));
  const solid = def.blocks ? new Set(foot.map((t) => grid.idx(t.x, t.y))) : new Set<number>();
  if (cutsCorridor(world, (i) => solid.has(i), mustReach)) return fail('Would cut off part of the corridor');
  return OK;
}

export function newObject(world: World, defId: string, x: number, y: number, roomId: number, rot: Rot = 0): WorldObject {
  const def = world.content.objects[defId];
  const o: WorldObject = { id: world.nextObjectId++, def: defId, x, y, roomId, userId: 0, staffId: 0 };
  if (rot) o.rot = normRot(rot);
  if (def && def.mannedBy) o.queue = [];
  if (def && def.machine) {
    o.condition = 1;
    o.strength = 1;
    o.broken = false;
    o.fixing = 0;
  }
  return o;
}
