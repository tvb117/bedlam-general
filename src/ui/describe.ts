import type { DoctorSkill, ObjectDef, StaffRole } from '../content/types';
import { roomStaffed } from '../sim/staff';
import { isTrainingDef, studentsOf, trainingCapacity, trainingRooms } from '../sim/training';
import {
  BIN_DEF,
  BIN_RANGE,
  BONUS_COOLDOWN,
  BONUS_COST,
  DRINKS_DEF,
  DRINK_PRICE,
  LOAN_CAP_DEFAULT,
  LOAN_STEP,
  RADIATOR_DEF,
  RADIATOR_RADIUS,
  VACCINE_COST,
  WORN_BELOW,
} from '../sim/tuning';
import type { Patient, Staff, WorldObject } from '../sim/types';
import type { World } from '../sim/world';
import { money } from './state';

/** Plain-words descriptions shared by the panels and the build bar. */

export function roomNameOf(world: World, id: number): string {
  const r = world.rooms.get(id);
  return r ? (world.content.rooms[r.def]?.name ?? r.def) : 'a room';
}

function objName(world: World, id: number): string {
  const o = world.objects.get(id);
  const def = o ? world.content.objects[o.def] : undefined;
  return def ? def.name.toLowerCase() : 'machine';
}

/** What a member of staff is doing right now, in a few words. */
export function staffActivity(world: World, s: Staff): string {
  if (s.leaving) return 'Leaving';
  if (s.role === 'handyman') {
    const t = s.task;
    if (t) {
      const walking = t.phase === 'walk';
      if (t.kind === 'repair') return (walking ? 'Going to repair the ' : 'Repairing the ') + objName(world, t.objectId);
      if (t.kind === 'maintain') return (walking ? 'Going to service the ' : 'Servicing the ') + objName(world, t.objectId);
      const mess = world.litter.get(t.tile)?.kind === 'mess';
      if (walking) return mess ? 'Going to clean up a mess' : 'Going to sweep up';
      return mess ? 'Mopping up a mess' : 'Sweeping up litter';
    }
    if (s.state === 'idle' || s.state === 'working' || s.state === 'toWork') return 'Patrolling';
  }
  switch (s.state) {
    case 'idle':
      return 'Idle';
    case 'toWork':
      return s.roomId ? 'Heading to ' + roomNameOf(world, s.roomId) : s.objectId ? 'Heading to the desk' : 'Heading to work';
    case 'working':
      return s.roomId ? 'Working in ' + roomNameOf(world, s.roomId) : s.objectId ? 'Manning the desk' : 'Working';
    case 'toRest':
      return 'Going for a break';
    case 'resting':
      return 'Resting';
    default:
      return String(s.state);
  }
}

export type MachineStatus = 'ok' | 'worn' | 'broken' | 'fixing';

export function machineStatus(o: WorldObject): MachineStatus {
  if ((o.fixing ?? 0) > 0) return 'fixing';
  if (o.broken) return 'broken';
  return (o.condition ?? 1) < WORN_BELOW ? 'worn' : 'ok';
}

/** Why a machine cannot be replaced right now, or '' if it can. Mirrors the sim's checks so the button can say why. */
export function replaceReason(world: World, o: WorldObject, def: ObjectDef): string {
  if (world.status === 'lost') return 'The level is over';
  if (def.replaceCost === undefined) return 'It cannot be replaced';
  if ((o.condition ?? 1) >= 0.999 && (o.strength ?? 1) >= 0.999 && !o.broken) return 'It is as good as new';
  if (world.money < def.replaceCost) return 'Not enough money';
  return '';
}

/** What a corridor item actually does in the simulation. Only effects that exist are claimed. */
export function objectEffect(def: ObjectDef): string {
  if (def.effect) return def.effect;
  switch (def.id) {
    case 'reception_desk':
      return 'Registers arriving patients. Needs a receptionist.';
    case 'bench':
      return 'Patients waiting nearby sit down and lose patience more slowly.';
    case DRINKS_DEF:
      return 'Quenches thirst for ' + money(DRINK_PRICE) + ' a drink. Wears out with use and needs repairs.';
    case RADIATOR_DEF:
      return 'Warms the tiles around it (up to ' + RADIATOR_RADIUS + ' tiles, through doors but not walls). Costs ' + money(def.upkeep ?? 0) + ' a month.';
    case BIN_DEF:
      return 'Patients within ' + BIN_RANGE + ' tiles bin their rubbish: less litter.';
    case 'magazine_rack':
    case 'noticeboard':
    case 'fire_extinguisher':
      return 'Decorative for now.';
    default:
      return def.decor ? 'Decoration: makes rooms and corridors more pleasant.' : '';
  }
}

/** Wording for a 0..1 temperature (0.4..0.7 is comfortable). */
export function warmthWord(t: number): string {
  if (t < 0.25) return 'Freezing';
  if (t < 0.4) return 'Cold';
  if (t <= 0.7) return 'Comfortable';
  if (t <= 0.85) return 'Hot';
  return 'Scorching';
}

// ---- staff, training, pay ----------------------------------------------------

export const ROLE_NAME: Record<StaffRole, string> = {
  doctor: 'Doctor',
  nurse: 'Nurse',
  receptionist: 'Receptionist',
  handyman: 'Handyman',
};

export const SKILL_NAME: Record<DoctorSkill, string> = {
  surgeon: 'Surgeon',
  psychiatrist: 'Psychiatrist',
  researcher: 'Researcher',
};

/** Does this level have a room that trains staff? Then the Train button makes sense. */
export function levelHasTraining(world: World): boolean {
  return world.level.rooms.some((id) => isTrainingDef(world, id));
}

/** Why a doctor cannot be sent to training right now, or '' if they can. Mirrors sendToTraining. */
export function trainReason(world: World, s: Staff): string {
  if (world.status === 'lost') return 'The level is over';
  if (s.leaving) return 'Already leaving';
  if (s.role !== 'doctor') return 'Only doctors can be trained';
  const rooms = trainingRooms(world);
  if (rooms.length === 0) return 'Build a Training Room first';
  if (s.roomId && rooms.some((r) => r.id === s.roomId)) return 'They are the teacher here';
  let full = false;
  for (const r of rooms) {
    if (!roomStaffed(world, r)) continue;
    if (studentsOf(world, r.id).length >= trainingCapacity(world, r)) {
      full = true;
      continue;
    }
    return '';
  }
  return full ? 'The Training Room is full' : 'The Training Room has no teacher';
}

/** Why a bonus cannot be paid right now, or '' if it can. Mirrors payBonus. */
export function bonusReason(world: World, s: Staff): string {
  if (world.status === 'lost') return 'The level is over';
  if (s.leaving) return 'Already leaving';
  if (s.bonusAt !== undefined && world.tick - s.bonusAt < BONUS_COOLDOWN) return 'They had a bonus recently';
  if (world.money < BONUS_COST) return 'Not enough money';
  return '';
}

/** The skill a trainee is working on and how far along, e.g. "learning Surgeon, 40%". */
export function trainingStatus(s: Staff): string {
  if (!s.trainRoom) return '';
  if (s.learning) return 'In training: learning ' + (SKILL_NAME[s.learning.skill] ?? s.learning.skill) + ', ' + Math.round(s.learning.progress * 100) + '%';
  return 'In training: building up their ability';
}

// ---- epidemic -------------------------------------------------------------------

/** Infected patients still in the hospital (the inspector never counts). */
export function infectedCount(world: World): number {
  let n = 0;
  for (const p of world.people) if (p.kind === 'patient' && !p.inspector && p.contagious && p.state !== 'leaving' && p.phase !== 'dead') n++;
  return n;
}

/** Why a patient cannot be vaccinated right now, or '' if they can. Mirrors the sim's vaccinate. */
export function vaccinateReason(world: World, p: Patient): string {
  if (world.status === 'lost') return 'The level is over';
  const a = world.activeEvent;
  if (!a || a.kind !== 'epidemic' || a.stage === 'seeding') return 'There is no outbreak to contain';
  if (p.inspector || p.state === 'leaving' || p.phase === 'dead') return 'They are leaving';
  if (p.vaccinated) return 'Already vaccinated';
  for (const s of world.people) if (s.kind === 'staff' && s.vaccinate?.patientId === p.id) return 'A nurse is already on the way';
  if (world.money < VACCINE_COST) return 'Not enough money';
  let nurse = false;
  for (const s of world.people) {
    if (s.kind !== 'staff' || s.role !== 'nurse' || s.leaving || s.vaccinate || s.trainRoom) continue;
    if (s.state === 'resting' || s.state === 'toRest') continue;
    const room = s.roomId ? world.rooms.get(s.roomId) : undefined;
    if (room && room.occupants.length > 0) continue;
    nurse = true;
    break;
  }
  return nurse ? '' : 'No nurse is free';
}

// ---- loans ----------------------------------------------------------------------

export function loanLimit(world: World): number {
  return world.level.loanCap ?? LOAN_CAP_DEFAULT;
}

/** Why $5,000 cannot be borrowed right now, or ''. Mirrors takeLoan. */
export function borrowReason(world: World): string {
  if (world.status === 'lost') return 'The level is over';
  const cap = loanLimit(world);
  if (world.loan + LOAN_STEP > cap) {
    const room = Math.max(0, cap - world.loan);
    return room > 0 ? 'You can only borrow ' + money(room) + ' more (limit ' + money(cap) + ')' : 'You have reached the loan limit of ' + money(cap);
  }
  return '';
}

/** Why $5,000 cannot be repaid right now, or ''. Mirrors repayLoan. */
export function repayReason(world: World): string {
  if (world.status === 'lost') return 'The level is over';
  if (world.loan <= 0) return 'You have no loan';
  if (world.loan < LOAN_STEP) return 'You only owe ' + money(world.loan);
  if (world.money < LOAN_STEP) return 'Not enough money';
  return '';
}
