import { charge, notice } from './economy';
import { discomfort, heatAt } from './heat';
import { DIRS, sideDelta } from './grid';
import { dropRubbish, addLitter, litterNear, pestNear } from './litter';
import { machineDefOf, machineUsable, wearMachine } from './machines';
import { halt, moveToward } from './movement';
import { objRot, useTile } from './objects';
import { facingOf } from './furniture';
import { routineRoom } from './routine';
import { findPath } from './pathfinding';
import { deskOf, releasePatient, roomCapacity } from './patients';
import { deskManned, roomStaffed } from './staff';
import {
  ACCIDENT_HAPPINESS,
  ACCIDENT_RESET,
  BLADDER_ACCIDENT,
  BLADDER_DRAIN,
  BLADDER_DRAIN_FROM,
  BLADDER_SEEK,
  BLADDER_UP,
  COMFY_FACTOR,
  COMFY_HI,
  COMFY_LO,
  CUP_P,
  DRINKS_DEF,
  DRINK_BLADDER,
  DRINK_PRICE,
  DRINK_TICKS,
  ERRAND_GRACE,
  SICK_STAYS,
  ERRAND_MAX,
  LITTER_DRAIN,
  LITTER_P,
  MACHINE_PATIENCE,
  NEED_CHECK,
  NEED_FAIL_MULT,
  NEED_RETRY,
  PEST_SIGHT_COOLDOWN,
  PEST_SIGHT_COST,
  PEST_SIGHT_RANGE,
  RESTROOM_DEF,
  SICK_MESS_P,
  TEMP_DRAIN,
  THIRST_DRAIN,
  THIRST_DRAIN_FROM,
  THIRST_SEEK,
  THIRST_UP,
  WARMTH_FOLLOW,
  WASH_TICKS,
} from './tuning';
import type { Errand, ErrandBack, Patient, Room, WorldObject } from './types';
import type { World } from './world';

const BASIN_DEF = 'washbasin';

// ---- the meters ---------------------------------------------------------------------------------

/** Multiplier on a patient's base happiness loss: a little less while comfortable. */
export function comfortFactor(p: Patient): number {
  return p.warmth >= COMFY_LO && p.warmth <= COMFY_HI ? COMFY_FACTOR : 1;
}

/**
 * One tick of a patient's needs: thirst and bladder rise, warmth drifts towards the tile's temperature.
 * Returns the extra happiness lost this tick on top of the usual rate.
 */
export function needsTick(world: World, p: Patient): number {
  p.thirst = Math.min(1, p.thirst + THIRST_UP);
  p.bladder = Math.min(1, p.bladder + BLADDER_UP);
  p.warmth += (heatAt(world, p.x, p.y) - p.warmth) * WARMTH_FOLLOW;
  const blocked = p.blocked ?? 0;
  let extra = 0;
  if (p.thirst > THIRST_DRAIN_FROM) {
    extra += THIRST_DRAIN * ((p.thirst - THIRST_DRAIN_FROM) / (1 - THIRST_DRAIN_FROM)) * (blocked & 1 ? NEED_FAIL_MULT : 1);
  }
  if (p.bladder > BLADDER_DRAIN_FROM) {
    extra += BLADDER_DRAIN * ((p.bladder - BLADDER_DRAIN_FROM) / (1 - BLADDER_DRAIN_FROM)) * (blocked & 2 ? NEED_FAIL_MULT : 1);
  }
  extra += TEMP_DRAIN * discomfort(p.warmth);
  if (p.state !== 'inRoom') extra += LITTER_DRAIN * litterNear(world, p.x, p.y);
  return extra;
}

/** Every NEED_CHECK ticks: accidents, litter, pest sightings, and setting off on an errand. */
export function needsCheck(world: World, p: Patient): void {
  if ((world.tick + p.id) % NEED_CHECK !== 0) return;
  const inRoom = p.state === 'inRoom';
  if (!inRoom) {
    if (p.bladder >= BLADDER_ACCIDENT && addLitter(world, p.x, p.y, 'mess')) {
      p.bladder = ACCIDENT_RESET;
      p.happiness -= ACCIDENT_HAPPINESS;
    }
    if (world.rng.next() < LITTER_P * NEED_CHECK) dropRubbish(world, p);
    if (p.health < 0.5 && world.rng.next() < SICK_MESS_P * NEED_CHECK) addLitter(world, p.x, p.y, 'mess');
    if (world.pests.length > 0 && world.tick - (p.pestSeen ?? -1e9) >= PEST_SIGHT_COOLDOWN && pestNear(world, p.x, p.y, PEST_SIGHT_RANGE)) {
      p.pestSeen = world.tick;
      p.happiness -= PEST_SIGHT_COST;
    }
  }
  maybeStartErrand(world, p);
}

// ---- errands ------------------------------------------------------------------------------------

/**
 * Can this patient step out for an errand, and what place do they leave behind? Not those being seen,
 * being served, or next in line. Returns null if not.
 */
function placeOf(world: World, p: Patient): ErrandBack | null {
  if (p.errand || p.phase === 'dead' || p.phase === 'serve' || p.phase === 'visit') return null;
  if (p.state === 'inRoom' || p.state === 'leaving') return null;
  if (p.roomId) {
    const room = world.rooms.get(p.roomId);
    const k = room ? room.queue.indexOf(p.id) : -1;
    return k >= 1 ? { kind: 'room', id: p.roomId, index: k } : null;
  }
  const desk = deskOf(world, p);
  if (desk) {
    const k = desk.queue!.indexOf(p.id);
    return k >= 1 ? { kind: 'desk', id: desk.id, index: k } : null;
  }
  if ((p.state === 'queueing' || p.state === 'arriving') && (p.phase === 'wait' || p.phase === 'seek')) return { kind: 'none', id: 0, index: 0 };
  return null;
}

function pathLen(world: World, p: Patient, tile: number): number {
  const g = world.grid;
  const path = findPath(g, p.x, p.y, tile % g.w, (tile / g.w) | 0);
  return path === null ? -1 : path.length;
}

function pickRestroom(world: World, p: Patient): Room | null {
  let best: Room | null = null;
  let bestScore = Infinity;
  const g = world.grid;
  for (const room of world.rooms.values()) {
    if (room.def !== RESTROOM_DEF || !roomStaffed(world, room)) continue;
    const { dx, dy } = sideDelta(room.door.side);
    const len = pathLen(world, p, g.idx(room.door.x + dx, room.door.y + dy));
    if (len < 0) continue;
    const load = room.queue.length + room.occupants.length;
    const score = len + (load >= roomCapacity(world, room) ? 30 + 15 * room.queue.length : 0);
    if (score < bestScore || (score === bestScore && best !== null && room.id < best.id)) {
      best = room;
      bestScore = score;
    }
  }
  return best;
}

function pickMachine(world: World, p: Patient): WorldObject | null {
  let best: WorldObject | null = null;
  let bestScore = Infinity;
  const g = world.grid;
  for (const o of world.objects.values()) {
    if (o.def !== DRINKS_DEF || !machineUsable(world, o)) continue;
    const def = world.content.objects[o.def];
    const u = def ? useTile(def, o.x, o.y, objRot(o)) : null;
    if (!u || !g.walkable(u.x, u.y)) continue;
    const len = pathLen(world, p, g.idx(u.x, u.y));
    if (len < 0) continue;
    const score = len + (o.userId !== 0 && o.userId !== p.id ? 8 : 0);
    if (score < bestScore || (score === bestScore && best !== null && o.id < best.id)) {
      best = o;
      bestScore = score;
    }
  }
  return best;
}

function failSearch(world: World, p: Patient, bit: number): void {
  p.blocked = (p.blocked ?? 0) | bit;
  p.needAt = world.tick + NEED_RETRY;
}

function maybeStartErrand(world: World, p: Patient): void {
  if (p.errand || (p.needAt ?? 0) > world.tick) return;
  // Someone who is very ill stays put and keeps their place in line.
  if (p.health < SICK_STAYS) return;
  const wantToilet = p.bladder >= BLADDER_SEEK;
  const wantDrink = p.thirst >= THIRST_SEEK;
  if (!wantToilet && !wantDrink) return;
  const back = placeOf(world, p);
  if (!back) return;
  if (wantToilet) {
    const room = pickRestroom(world, p);
    if (room) {
      releasePatient(world, p);
      p.errand = { kind: 'toilet', phase: 'toilet', objectId: 0, roomId: room.id, timer: 0, since: world.tick, back };
      room.queue.push(p.id);
      p.roomId = room.id;
      p.state = 'toRoom';
      p.phase = 'walk';
      return;
    }
    failSearch(world, p, 2);
    return;
  }
  const m = pickMachine(world, p);
  if (m) {
    releasePatient(world, p);
    p.errand = { kind: 'drink', phase: 'toMachine', objectId: m.id, roomId: 0, timer: 0, since: world.tick, back };
    p.state = p.registered ? 'queueing' : 'arriving';
    p.phase = 'wait';
    return;
  }
  failSearch(world, p, 1);
}

/** Puts a patient who is done with an errand back in the flow: their old place if it is still good, else a fresh start. */
function restore(world: World, p: Patient, back: ErrandBack, since: number): void {
  p.state = p.registered ? 'queueing' : 'arriving';
  p.phase = 'seek';
  p.timer = 0;
  if (world.tick - since > ERRAND_GRACE) return;
  if (back.kind === 'room' && p.registered) {
    const room = world.rooms.get(back.id);
    if (room && roomStaffed(world, room)) {
      room.queue.splice(Math.min(back.index, room.queue.length), 0, p.id);
      p.roomId = room.id;
      p.state = 'toRoom';
      p.phase = 'walk';
    }
  } else if (back.kind === 'desk' && !p.registered) {
    const desk = world.objects.get(back.id);
    if (desk && desk.queue && desk.roomId === 0 && world.content.objects[desk.def]?.mannedBy && deskManned(world, desk)) {
      desk.queue.splice(Math.min(back.index, desk.queue.length), 0, p.id);
      p.objectId = desk.id;
      p.state = 'arriving';
      p.phase = 'walk';
    }
  }
}

/** The errand is over (done or abandoned). The caller has already released whatever the patient held. */
export function endErrand(world: World, p: Patient): void {
  const e = p.errand;
  if (!e) return;
  p.errand = undefined;
  restore(world, p, e.back, e.since);
}

function abandon(world: World, p: Patient): void {
  p.needAt = world.tick + NEED_RETRY;
  releasePatient(world, p);
  endErrand(world, p);
}

/** A tile beside a washbasin inside its room, or -1. */
function washTile(world: World, basin: WorldObject): number {
  const g = world.grid;
  for (const d of DIRS) {
    const x = basin.x + d.dx;
    const y = basin.y + d.dy;
    if (g.walkable(x, y) && g.roomAt(x, y) === basin.roomId) return g.idx(x, y);
  }
  return -1;
}

/** Called when a toilet visit ends. The patient is relieved, then washes their hands if a basin is free. */
export function finishToiletVisit(world: World, p: Patient, room: Room): void {
  p.bladder = 0;
  p.blocked = (p.blocked ?? 0) & ~2;
  releasePatient(world, p);
  const e = p.errand;
  if (!e) return;
  // A restroom with a routine already washed hands as part of it.
  if (routineRoom(world, room)) {
    endErrand(world, p);
    return;
  }
  for (const o of world.objects.values()) {
    if (o.roomId !== room.id || o.def !== BASIN_DEF || o.userId !== 0 || washTile(world, o) < 0) continue;
    o.userId = p.id;
    p.objectId = o.id;
    e.phase = 'washing';
    e.objectId = o.id;
    e.timer = WASH_TICKS;
    p.state = p.registered ? 'queueing' : 'arriving';
    p.phase = 'wait';
    return;
  }
  endErrand(world, p);
}

/**
 * Runs an errand that happens outside the room machinery. Returns true if it handled the patient's tick
 * (so the normal flow is skipped), false if the normal flow should carry on.
 */
export function stepErrand(world: World, p: Patient): boolean {
  const e: Errand = p.errand!;
  if (world.tick - e.since > ERRAND_MAX && !(e.phase === 'toilet' && p.state === 'inRoom')) {
    abandon(world, p);
    return false;
  }
  const g = world.grid;
  switch (e.phase) {
    case 'toilet': {
      const room = world.rooms.get(e.roomId);
      if (!room && p.state !== 'inRoom') {
        abandon(world, p);
        return false;
      }
      return false;
    }
    case 'toMachine': {
      const m = world.objects.get(e.objectId);
      const def = m ? machineDefOf(world, m) : undefined;
      const u = m && def ? useTile(def, m.x, m.y, objRot(m)) : null;
      if (!m || !u || m.def !== DRINKS_DEF || !machineUsable(world, m) || !g.walkable(u.x, u.y)) {
        abandon(world, p);
        return false;
      }
      const r = moveToward(world, p, g.idx(u.x, u.y));
      if (r === 'arrived') {
        if (m.userId === 0 || m.userId === p.id) {
          m.userId = p.id;
          p.objectId = m.id;
          e.phase = 'drinking';
          e.timer = DRINK_TICKS;
          halt(p);
        } else if (++e.timer > MACHINE_PATIENCE) {
          abandon(world, p);
          return false;
        }
      } else if ((p.stuck ?? 0) > 5) {
        abandon(world, p);
        return false;
      }
      return true;
    }
    case 'drinking': {
      const m = world.objects.get(e.objectId);
      if (!m || m.userId !== p.id) {
        abandon(world, p);
        return false;
      }
      p.anim = 'operate';
      p.animObject = m.id;
      p.facing = facingOf(world.content.objects[m.def], objRot(m), 'use');
      if (--e.timer > 0) return true;
      charge(world, p, DRINK_PRICE);
      p.thirst = 0;
      p.bladder = Math.min(1, p.bladder + DRINK_BLADDER);
      p.blocked = (p.blocked ?? 0) & ~1;
      wearMachine(world, m);
      if (world.rng.next() < CUP_P) dropRubbish(world, p);
      releasePatient(world, p);
      endErrand(world, p);
      return true;
    }
    case 'washing': {
      const basin = world.objects.get(e.objectId);
      const tile = basin ? washTile(world, basin) : -1;
      if (!basin || tile < 0 || basin.userId !== p.id) {
        releasePatient(world, p);
        endErrand(world, p);
        return false;
      }
      const r = moveToward(world, p, tile);
      if (r === 'arrived' && --e.timer <= 0) {
        releasePatient(world, p);
        endErrand(world, p);
      } else if (r !== 'arrived' && (p.stuck ?? 0) > 5) {
        releasePatient(world, p);
        endErrand(world, p);
      }
      return true;
    }
  }
  return false;
}

/** Rate-limited notices about the hospital's comfort, looked at every few seconds. */
export function needsNotices(world: World): void {
  let thirsty = 0;
  let toilet = 0;
  let cold = 0;
  let hot = 0;
  for (const p of world.people) {
    if (p.kind !== 'patient' || p.state === 'leaving') continue;
    if (p.thirst > 0.7 && (p.blocked ?? 0) & 1) thirsty++;
    if (p.bladder > 0.75 && (p.blocked ?? 0) & 2) toilet++;
    if (p.warmth < 0.33) cold++;
    if (p.warmth > 0.8) hot++;
  }
  if (thirsty >= 2) notice(world, 'thirst', 'Patients are thirsty', 3000);
  if (toilet >= 2) notice(world, 'toilet', 'Patients cannot find a toilet', 3000);
  if (cold >= 3) notice(world, 'cold', 'It is cold in the hospital', 3000);
  if (hot >= 3) notice(world, 'hot', 'It is too hot in the hospital', 3000);
}

