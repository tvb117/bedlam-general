import type { DoctorSkill } from '../content/types';
import { notice } from './economy';
import { moveToward } from './movement';
import { objRot, useTile } from './objects';
import { facingOf } from './furniture';
import { getStaff, matchSlots, roomStaffed, staffInPlace, unassign } from './staff';
import { TRAIN_ABILITY_CAP, TRAIN_ABILITY_RATE, TRAIN_SKILL_RATE } from './tuning';
import type { CommandResult, Room, Staff, WorldObject } from './types';
import { moraleFactor, traitMul } from './work';
import type { World } from './world';

const OK: CommandResult = { ok: true };
const fail = (reason: string): CommandResult => ({ ok: false, reason });

const DESK = 'training_desk';
const SKILL_ORDER: DoctorSkill[] = ['surgeon', 'psychiatrist', 'researcher'];

/** A room def that trains staff: it has training desks. */
export function isTrainingDef(world: World, defId: string): boolean {
  return !!world.content.rooms[defId]?.objects.some((o) => o.def === DESK);
}

export function trainingRooms(world: World): Room[] {
  const out: Room[] = [];
  for (const r of world.rooms.values()) if (isTrainingDef(world, r.def)) out.push(r);
  return out;
}

function desksOf(world: World, room: Room): WorldObject[] {
  const out: WorldObject[] = [];
  for (const o of world.objects.values()) if (o.roomId === room.id && o.def === DESK) out.push(o);
  return out;
}

/** Doctors currently studying in the room. */
export function studentsOf(world: World, roomId: number): Staff[] {
  const out: Staff[] = [];
  for (const p of world.people) if (p.kind === 'staff' && p.trainRoom === roomId && !p.leaving) out.push(p);
  return out;
}

/** How many students the room takes: its capacity, limited by its desks. */
export function trainingCapacity(world: World, room: Room): number {
  const def = world.content.rooms[room.def];
  return desksOf(world, room).length || def.capacity;
}

/** The teaching doctor (the room's required doctor) if they are at their post. */
export function teacherOf(world: World, room: Room): Staff | undefined {
  for (const id of matchSlots(world, room)) {
    const s = getStaff(world, id);
    if (s && s.role === 'doctor') return s;
  }
  return undefined;
}

/** Stops studying (the student becomes an ordinary idle doctor). Safe to call at any time. */
export function releaseTraining(world: World, s: Staff): void {
  if (s.trainRoom) {
    for (const o of world.objects.values()) if (o.def === DESK && o.userId === s.id) o.userId = 0;
  }
  s.trainRoom = 0;
}

export function sendToTraining(world: World, staffId: number): CommandResult {
  const s = getStaff(world, staffId);
  if (!s) return fail('No such member of staff');
  if (s.leaving) return fail('Already leaving');
  if (s.role !== 'doctor') return fail('Only doctors can be trained');
  if (s.trainRoom) return fail('Already in training');
  const rooms = trainingRooms(world);
  if (rooms.length === 0) return fail('Build a Training Room first');
  if (s.roomId && rooms.some((r) => r.id === s.roomId)) return fail('They are the teacher here');
  let pick: Room | undefined;
  let full = false;
  for (const r of rooms) {
    if (!roomStaffed(world, r)) continue;
    if (studentsOf(world, r.id).length >= trainingCapacity(world, r)) {
      full = true;
      continue;
    }
    pick = r;
    break;
  }
  if (!pick) return fail(full ? 'The Training Room is full' : 'The Training Room has no teacher');
  unassign(world, s);
  s.trainRoom = pick.id;
  s.state = 'toWork';
  s.stuck = 0;
  return OK;
}

export function recallFromTraining(world: World, staffId: number): CommandResult {
  const s = getStaff(world, staffId);
  if (!s) return fail('No such member of staff');
  if (!s.trainRoom) return fail('Not in training');
  unassign(world, s);
  return OK;
}

/** The skill a student would learn next from this teacher. */
function nextSkill(s: Staff, teacher: Staff): DoctorSkill | undefined {
  return SKILL_ORDER.find((k) => teacher.skills.includes(k) && !s.skills.includes(k));
}

/** One tick of a student: walk to a desk, sit, learn when the teacher is at their post. */
export function stepStudent(world: World, s: Staff): void {
  const room = world.rooms.get(s.trainRoom ?? 0);
  if (!room || !isTrainingDef(world, room.def)) {
    unassign(world, s);
    return;
  }
  // Claim a desk (keep ours, else take a free one).
  let desk = desksOf(world, room).find((o) => o.userId === s.id);
  if (!desk) {
    desk = desksOf(world, room).find((o) => o.userId === 0 || !world.getPerson(o.userId));
    if (!desk) {
      unassign(world, s);
      return;
    }
    desk.userId = s.id;
  }
  const t = useTile(world.content.objects[desk.def], desk.x, desk.y, objRot(desk));
  if (!t) {
    unassign(world, s);
    return;
  }
  const tile = world.grid.idx(t.x, t.y);
  if (s.state !== 'working' && s.state !== 'toWork') s.state = 'toWork';
  const r = moveToward(world, s, tile);
  if (r !== 'arrived') {
    if (s.state === 'working') s.state = 'toWork';
    if ((s.stuck ?? 0) > 30) unassign(world, s);
    return;
  }
  s.state = 'working';
  s.anim = 'sit';
  s.animObject = desk.id;
  s.facing = facingOf(world.content.objects[desk.def], objRot(desk), 'use');
  const teacher = teacherOf(world, room);
  if (!teacher || !staffInPlace(world, teacher)) return;
  s.anim = 'listen';
  const k = (0.4 + 0.8 * teacher.ability * (1 - 0.35 * teacher.fatigue)) * traitMul(s, 'learn') * moraleFactor(s);
  if (s.ability < TRAIN_ABILITY_CAP) s.ability = Math.min(TRAIN_ABILITY_CAP, s.ability + TRAIN_ABILITY_RATE * k);
  if (s.learning && (s.skills.includes(s.learning.skill) || !teacher.skills.includes(s.learning.skill))) s.learning = undefined;
  if (!s.learning) {
    const skill = nextSkill(s, teacher);
    if (skill) s.learning = { skill, progress: 0 };
  }
  if (s.learning) {
    s.learning.progress += TRAIN_SKILL_RATE * k;
    if (s.learning.progress >= 1) {
      const skill = s.learning.skill;
      s.skills.push(skill);
      s.learning = undefined;
      world.events.push({ type: 'skillLearned', staffId: s.id, skill });
      notice(world, 'learned:' + s.id + skill, s.name + ' has learned ' + skill, 0);
    }
  }
}
