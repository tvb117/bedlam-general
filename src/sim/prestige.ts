import { clamp } from './economy';
import { dirtiness } from './litter';
import { roomMachines } from './machines';
import {
  PRESTIGE_BROKEN,
  PRESTIGE_CACHE_TICKS,
  PRESTIGE_DECOR_MAX,
  PRESTIGE_DECOR_SCALE,
  PRESTIGE_DIRT,
  PRESTIGE_MAX,
  PRESTIGE_MORALE,
  PRESTIGE_MORALE_FROM,
  PRESTIGE_MORALE_LOSS,
  PRESTIGE_GRACE,
  PRESTIGE_REP_BASE,
  PRESTIGE_REP_SLOPE,
  PRESTIGE_SPACE_MAX,
  PRESTIGE_SPACE_SCALE,
} from './tuning';
import type { RoomPrestige, Staff } from './types';
import type { World } from './world';

const NONE: RoomPrestige = { score: 0, space: 0, decor: 0, upkeep: 0 };

/**
 * How pleasant a room is, 0..5: floor space beyond the minimum (diminishing, up to 2) plus decoration inside
 * (diminishing, up to 3) minus a penalty for dirt and a broken machine. Cached per room until the layout
 * changes or PRESTIGE_CACHE_TICKS pass (the upkeep part moves with the litter).
 */
export function roomPrestige(world: World, roomId: number): RoomPrestige {
  const room = world.rooms.get(roomId);
  if (!room) return NONE;
  const bucket = Math.floor(world.tick / PRESTIGE_CACHE_TICKS);
  const c = world.prestigeCache.get(roomId);
  if (c && c.version === world.grid.version && c.bucket === bucket) return c.value;
  const def = world.content.rooms[room.def];
  const minArea = def ? Math.max(1, def.minW * def.minH) : room.w * room.h;
  const extra = Math.max(0, room.w * room.h - minArea);
  const space = PRESTIGE_SPACE_MAX * (1 - Math.exp(-extra / minArea / PRESTIGE_SPACE_SCALE));
  let sum = 0;
  for (const o of world.objects.values()) {
    if (o.roomId === roomId) sum += world.content.objects[o.def]?.decor ?? 0;
  }
  const decor = PRESTIGE_DECOR_MAX * (1 - Math.exp(-sum / PRESTIGE_DECOR_SCALE));
  let upkeep = -PRESTIGE_DIRT * dirtiness(world);
  if (roomMachines(world, roomId).some((o) => o.broken)) upkeep -= PRESTIGE_BROKEN;
  const value: RoomPrestige = { score: clamp(space + decor + upkeep, 0, PRESTIGE_MAX), space, decor, upkeep };
  world.prestigeCache.set(roomId, { version: world.grid.version, bucket, value });
  return value;
}

export function prestigeScore(world: World, roomId: number): number {
  return roomId ? roomPrestige(world, roomId).score : 0;
}

/** Reputation multiplier for a cure in a room of this prestige: 0.95 at 0 to 1.15 at 5. */
export function prestigeRepMult(score: number): number {
  return PRESTIGE_REP_BASE + PRESTIGE_REP_SLOPE * score;
}

/** The room a member of staff is currently "at" for prestige: the lounge they rest in, the room they train in, else their post. */
export function staffRoomOf(world: World, s: Staff): number {
  if ((s.state === 'resting' || s.state === 'toRest') && s.restObjectId) return world.objects.get(s.restObjectId)?.roomId ?? 0;
  if (s.trainRoom) return s.trainRoom;
  return s.roomId;
}

/** Morale target contribution of the room they work in: a bonus above PRESTIGE_MORALE_FROM, a small loss below it once past the first months. */
export function prestigeMorale(world: World, s: Staff): number {
  const room = staffRoomOf(world, s);
  if (!room || !world.rooms.has(room)) return 0;
  const score = roomPrestige(world, room).score;
  if (score >= PRESTIGE_MORALE_FROM) return PRESTIGE_MORALE * (score - PRESTIGE_MORALE_FROM);
  return world.tick >= PRESTIGE_GRACE ? -PRESTIGE_MORALE_LOSS * (PRESTIGE_MORALE_FROM - score) : 0;
}

/** Average prestige of the rooms that have staff (the ones patients and inspectors really see). 0 with none. */
export function averagePrestige(world: World): number {
  let sum = 0;
  let n = 0;
  for (const r of world.rooms.values()) {
    if (!world.content.rooms[r.def]?.staff) continue;
    sum += roomPrestige(world, r.id).score;
    n++;
  }
  return n === 0 ? 0 : sum / n;
}
