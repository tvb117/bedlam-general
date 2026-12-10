import { CONTENT } from '../src/content';
import { TRIAL_WING } from '../src/content/levels';
import type { DoctorSkill, Rot, StaffRole } from '../src/content/types';
import type { DoorPos, Patient, Staff, StaffCandidate } from '../src/sim/types';
import { spawnPatient } from '../src/sim/patients';
import { roomSlot } from '../src/sim/queues';
import { World } from '../src/sim/world';
import { mustApply } from './scenario';

/** A big empty level with every room available and plenty of money, for measuring single visits. */
export function labWorld(seed = 1): World {
  const level = {
    ...TRIAL_WING,
    width: 48,
    height: 40,
    plots: [{ id: 1, x: 2, y: 2, w: 44, h: 36, price: 0, owned: true }],
    entrance: { x: 24, y: 36, side: 's' as const },
    startMoney: 5_000_000,
    rooms: Object.keys(CONTENT.rooms),
    research: undefined,
    illnesses: Object.keys(CONTENT.illnesses),
  };
  return new World(level, CONTENT, seed);
}

export function hireWith(w: World, role: StaffRole, ability = 0.5, skills: DoctorSkill[] = []): Staff {
  const c: StaffCandidate = { id: w.nextCandidateId++, role, name: 'T ' + role, ability, skills, salary: 800, look: 1 };
  w.candidates.push(c);
  mustApply(w, { type: 'hireStaff', candidateId: c.id });
  const s = w.people[w.people.length - 1] as Staff;
  s.morale = 0.7;
  return s;
}

export interface Lab {
  w: World;
  roomId: number;
  staff: Staff[];
}

/** Builds a room (auto furnished, door in the middle of the south wall unless given) and hires average staff for it. */
export function labRoom(defId: string, o: { w?: number; h?: number; ability?: number; door?: DoorPos; furnish?: 'auto' | 'manual'; seed?: number; world?: World; x?: number; y?: number } = {}): Lab {
  const w = o.world ?? labWorld(o.seed ?? 1);
  const def = w.content.rooms[defId];
  const rw = o.w ?? def.minW;
  const rh = o.h ?? def.minH;
  const x = o.x ?? 10;
  const y = o.y ?? 10;
  const door = o.door ?? { x: x + ((rw - 1) >> 1), y: y + rh - 1, side: 's' as const };
  mustApply(w, { type: 'buildRoom', def: defId, x, y, w: rw, h: rh, door, furnish: o.furnish ?? 'auto' });
  const room = [...w.rooms.values()].pop()!;
  const staff: Staff[] = [];
  for (const s of def.staff ?? []) staff.push(hireWith(w, s.role, o.ability ?? 0.5, s.skill ? [s.skill] : []));
  return { w, roomId: room.id, staff };
}

/** Steps until everybody the room needs stands in it. */
export function settle(lab: Lab, max = 600): boolean {
  for (let t = 0; t < max; t++) {
    const room = lab.w.rooms.get(lab.roomId)!;
    const def = lab.w.content.rooms[room.def];
    if (room.staff.length >= (def.staff?.length ?? 0) && lab.staff.every((s) => s.state === 'working' && lab.w.grid.roomAt(s.x, s.y) === room.id)) return true;
    lab.w.step();
    lab.w.events = [];
  }
  return false;
}

/** Queues a patient at the room's door, as if reception had sent them. */
export function sendPatient(lab: Lab, illness?: string, opts: { toilet?: boolean } = {}): Patient {
  const { w } = lab;
  const room = w.rooms.get(lab.roomId)!;
  const p = spawnPatient(w, illness ?? Object.keys(w.content.illnesses)[0]);
  p.registered = true;
  p.health = 1;
  p.happiness = 1;
  p.thirst = 0;
  p.bladder = 0;
  p.needAt = 1e9;
  const slot = roomSlot(w, room, room.queue.length);
  p.x = slot % w.grid.w;
  p.y = (slot / w.grid.w) | 0;
  p.state = 'toRoom';
  p.phase = 'walk';
  p.roomId = room.id;
  room.queue.push(p.id);
  if (opts.toilet) p.errand = { kind: 'toilet', phase: 'toilet', objectId: 0, roomId: room.id, timer: 0, since: w.tick, back: { kind: 'none', id: 0, index: 0 } };
  return p;
}

/** Ticks from the moment a patient is admitted until they leave the room. -1 if it takes longer than `max`. */
export function visitLength(lab: Lab, p: Patient, max = 3000): number {
  const { w } = lab;
  let start = -1;
  for (let t = 0; t < max; t++) {
    w.step();
    w.events = [];
    if (start < 0 && p.state === 'inRoom') start = w.tick;
    if (start >= 0 && p.state !== 'inRoom') return w.tick - start;
  }
  return -1;
}

export const rotations: Rot[] = [0, 1, 2, 3];
