import { halt } from './movement';
import { refillCandidates } from './candidates';
import { refund, spend } from './economy';
import { newObject, rebuildBlocked, checkObjectAt } from './objects';
import { reseek } from './patients';
import { releaseTask } from './handyman';
import { extrasPaid, releaseUsers } from './furnish';
import { createStaff, getStaff, releaseRest, unassign } from './staff';
import type { Rot } from '../content/types';
import type { CommandResult } from './types';
import type { World } from './world';

const OK: CommandResult = { ok: true };
const fail = (reason: string): CommandResult => ({ ok: false, reason });

export function demolishRoom(world: World, roomId: number): CommandResult {
  const room = world.rooms.get(roomId);
  if (!room) return fail('No such room');
  const grid = world.grid;

  for (const p of world.people) {
    if (p.kind === 'patient') {
      if (p.roomId === roomId) reseek(world, p);
    } else {
      if (p.roomId === roomId || p.trainRoom === roomId) unassign(world, p);
      const sofa = p.restObjectId ? world.objects.get(p.restObjectId) : undefined;
      if (sofa && sofa.roomId === roomId) {
        releaseRest(world, p);
        p.state = p.roomId || p.objectId ? 'toWork' : 'idle';
        halt(p);
      }
    }
  }
  let decorRefund = Math.floor(extrasPaid(world, room) / 2);
  for (const o of [...world.objects.values()]) {
    if (o.roomId !== roomId) continue;
    const od = world.content.objects[o.def];
    if (od?.inRoom) decorRefund += Math.floor(od.cost / 2);
    world.objects.delete(o.id);
  }
  for (let y = room.y; y < room.y + room.h; y++) {
    for (let x = room.x; x < room.x + room.w; x++) grid.room[grid.idx(x, y)] = 0;
  }
  grid.doors.delete(grid.edgeKey(room.door.x, room.door.y, room.door.side));
  world.rooms.delete(roomId);
  rebuildBlocked(world);
  grid.version++;
  refund(world, Math.floor(world.content.rooms[room.def].cost / 2) + Math.floor((room.extraPaid ?? 0) / 2) + decorRefund);
  return OK;
}

export function placeObject(world: World, defId: string, x: number, y: number, rot: Rot = 0): CommandResult {
  if (![0, 1, 2, 3].includes(rot)) return fail('Bad rotation');
  const res = checkObjectAt(world, defId, x, y, rot);
  if (!res.ok) return res;
  const o = newObject(world, defId, x, y, world.grid.roomAt(x, y), rot);
  world.objects.set(o.id, o);
  rebuildBlocked(world);
  world.grid.version++;
  spend(world, world.content.objects[defId].cost);
  return OK;
}

export function removeObject(world: World, objectId: number): CommandResult {
  const o = world.objects.get(objectId);
  if (!o) return fail('No such object');
  if (o.roomId !== 0 && !world.content.objects[o.def]?.inRoom) return fail('Room furniture goes when the room is demolished');
  const room = o.roomId ? world.rooms.get(o.roomId) : undefined;
  if (room) releaseUsers(world, room, o);
  for (const p of world.people) {
    if (p.kind === 'patient' && p.objectId === objectId) reseek(world, p);
    if (p.kind === 'staff' && p.task && p.task.objectId === objectId) {
      releaseTask(world, p);
      p.state = 'idle';
      halt(p);
    }
  }
  const s = o.roomId === 0 ? getStaff(world, o.staffId) : undefined;
  if (s) unassign(world, s);
  world.objects.delete(objectId);
  rebuildBlocked(world);
  world.grid.version++;
  refund(world, Math.floor(world.content.objects[o.def].cost / 2));
  return OK;
}

export function hireStaff(world: World, candidateId: number): CommandResult {
  const c = world.candidates.find((k) => k.id === candidateId);
  if (!c) return fail('That candidate is no longer available');
  world.candidates = world.candidates.filter((k) => k.id !== candidateId);
  world.addPerson(createStaff(world, c));
  refillCandidates(world);
  return OK;
}

export function fireStaff(world: World, staffId: number): CommandResult {
  const s = getStaff(world, staffId);
  if (!s) return fail('No such member of staff');
  if (s.leaving) return fail('Already leaving');
  unassign(world, s);
  releaseTask(world, s);
  s.leaving = true;
  s.state = 'idle';
  halt(s);
  s.wait = 0;
  s.stuck = 0;
  return OK;
}
