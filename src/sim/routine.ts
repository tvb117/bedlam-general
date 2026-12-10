import type { AnimId, RoomDef, RoutineStep } from '../content/types';
import { facingOf } from './furniture';
import { moveToward } from './movement';
import { objRot, staffTileOf, useTile } from './objects';
import { completeVisit, getPatient, reseek } from './patients';
import { matchSlots, roomEff, roomInPlace, getStaff, unassign } from './staff';
import { ROUTINE_GRACE, PRESTIGE_RELIEF, RESTROOM_DEF } from './tuning';
import { roomPrestige } from './prestige';
import type { Patient, Person, Room, Run, RunMember, Staff, WorldObject } from './types';
import type { World } from './world';

/**
 * Phase 6 executor. A visit is the room's RoomDef.routine run by the patient and the room's staff: every step means
 * walking to the target object, turning to face it and performing the animation for the step's ticks. Steps tied with
 * \`with\` form a stage that ends when all its members are finished. Staff steps shrink with the room's efficiency;
 * walking uses the normal speed of the person, so a compact layout is faster than a sprawling one.
 */

const stageCache = new WeakMap<RoutineStep[], number[][]>();

/** Groups routine steps into stages: a step with \`with\` joins the step after it. */
export function stagesOf(routine: RoutineStep[]): number[][] {
  let s = stageCache.get(routine);
  if (s) return s;
  s = [];
  let cur: number[] = [];
  for (let i = 0; i < routine.length; i++) {
    cur.push(i);
    if (!routine[i].with || i === routine.length - 1) {
      s.push(cur);
      cur = [];
    }
  }
  stageCache.set(routine, s);
  return s;
}

/** Does this room run its visits (and idle loops) through the executor? Rooms without a routine keep the plain visit timer. */
export function hasRoutine(def: RoomDef | undefined): boolean {
  return !!def && !!def.routine && def.routine.length > 0;
}

export function routineRoom(world: World, room: Room): boolean {
  return hasRoutine(world.content.rooms[room.def]);
}

/** Total ticks of an uninterrupted visit with the given staff speed factor, ignoring walking (for tools and tests). */
export function routineTicks(def: RoomDef, staffFactor = 1): number {
  if (!def.routine) return def.visitTicks;
  let sum = 0;
  for (const st of stagesOf(def.routine)) {
    let m = 0;
    for (const i of st) m = Math.max(m, def.routine[i].ticks * (def.routine[i].actor === 'staff' ? staffFactor : 1));
    sum += m;
  }
  return sum;
}

function newMember(): RunMember {
  return { phase: 0, obj: 0, left: 0 };
}

export function newRun(world: World, patientId: number): Run {
  return { patientId, stage: 0, members: [], at: [], served: world.tick };
}

// ---- reservations -------------------------------------------------------------

/** Frees every object of the room the person holds (except `keep`). Patients hold with userId, staff with staffId. */
function releaseHolds(world: World, room: Room, personId: number, isStaff: boolean, keep = 0): void {
  for (const o of world.objects.values()) {
    if (o.roomId !== room.id || o.id === keep) continue;
    if (isStaff) {
      if (o.staffId === personId) o.staffId = 0;
    } else if (o.userId === personId) o.userId = 0;
  }
}

/** Ends a patient's run (visit finished or interrupted): frees their objects and the staff serving them. */
export function dropRun(world: World, room: Room, patientId: number): void {
  if (room.runs) room.runs = room.runs.filter((r) => r.patientId !== patientId);
  releaseHolds(world, room, patientId, false);
  for (const id of room.staff) {
    const s = getStaff(world, id);
    if (s && s.servingId === patientId) s.servingId = 0;
  }
}

/** Starts a run for a patient who was just admitted. */
export function startRun(world: World, room: Room, patientId: number): void {
  const runs = (room.runs ??= []);
  if (!runs.some((r) => r.patientId === patientId)) runs.push(newRun(world, patientId));
}

/**
 * Something about an object changed (moved, removed, rotated): everyone in a routine using it lets go. Patients
 * return to the front of the queue (the caller does that for the ids returned), staff walk to a new spot.
 */
export function releaseObjectUsers(world: World, room: Room, objId: number): number[] {
  const bump: number[] = [];
  const o = world.objects.get(objId);
  if (o) {
    if (o.userId) {
      const p = world.getPerson(o.userId);
      if (p && p.kind === 'patient' && p.roomId === room.id && room.occupants.includes(p.id)) bump.push(p.id);
      else if (p && p.kind === 'staff') o.userId = 0;
    }
    o.userId = 0;
    o.staffId = 0;
  }
  const def = world.content.rooms[room.def];
  for (const run of room.runs ?? []) {
    if (run.at[0] === objId && !bump.includes(run.patientId)) bump.push(run.patientId);
    for (let k = 1; k < run.at.length; k++) if (run.at[k] === objId) run.at[k] = 0;
    if (!def?.routine) continue;
    const idxs = stagesOf(def.routine)[run.stage] ?? [];
    idxs.forEach((si, mi) => {
      const mem = run.members[mi];
      if (mem && mem.obj === objId && def.routine![si].actor === 'staff') {
        mem.phase = 0;
        mem.obj = 0;
        mem.left = 0;
      }
    });
  }
  for (const id of room.staff) {
    const s = getStaff(world, id);
    if (s?.idleRun && s.idleRun.obj === objId) s.idleRun = { step: s.idleRun.step, phase: 0, obj: 0, left: 0 };
  }
  return bump;
}

/** Clears all routine state of a room (it closed). */
export function clearRoutineState(world: World, room: Room): void {
  room.runs = [];
  room.pausedSince = undefined;
  room.slotStaff = [];
  for (const o of world.objects.values()) {
    if (o.roomId !== room.id) continue;
    const u = o.userId ? world.getPerson(o.userId) : undefined;
    if (!u || u.kind === 'patient') o.userId = 0;
    o.staffId = 0;
  }
  for (const id of room.staff) {
    const s = getStaff(world, id);
    if (s) {
      s.servingId = 0;
      s.idleRun = undefined;
    }
  }
}

// ---- picking objects -----------------------------------------------------------

function tileOfFor(world: World, o: WorldObject, isStaff: boolean): { x: number; y: number } | null {
  const od = world.content.objects[o.def];
  if (!od) return null;
  return isStaff ? staffTileOf(od, o.x, o.y, objRot(o)) : useTile(od, o.x, o.y, objRot(o));
}

function usable(world: World, o: WorldObject, actor: Person, isStaff: boolean): boolean {
  const holder = isStaff ? o.staffId : o.userId;
  if (holder !== 0 && holder !== actor.id) return false;
  const od = world.content.objects[o.def];
  if (od?.use && od.staff && od.use.dx === od.staff.dx && od.use.dy === od.staff.dy) {
    const other = isStaff ? o.userId : o.staffId;
    if (other !== 0 && other !== actor.id) return false;
  }
  return true;
}

/** The nearest free object of this def in the room that has the right kind of tile, or undefined. */
export function pickObject(world: World, room: Room, defId: string, actor: Person, isStaff: boolean): WorldObject | undefined {
  let best: WorldObject | undefined;
  let bestD = Infinity;
  for (const o of world.objects.values()) {
    if (o.roomId !== room.id || o.def !== defId) continue;
    const t = tileOfFor(world, o, isStaff);
    if (!t || !usable(world, o, actor, isStaff)) continue;
    const d = Math.abs(t.x - actor.x) + Math.abs(t.y - actor.y);
    if (d < bestD || (d === bestD && best !== undefined && o.id < best.id)) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

function face(world: World, actor: Person, o: WorldObject, isStaff: boolean): void {
  const od = world.content.objects[o.def];
  if (!od) return;
  actor.facing = facingOf(od, objRot(o), isStaff ? 'staff' : 'use');
}

// ---- one member of a stage ------------------------------------------------------

type MemberResult = 'walking' | 'working' | 'done' | 'blocked' | 'waiting';

function stepMember(world: World, room: Room, step: RoutineStep, mem: RunMember, actor: Person, isStaff: boolean, rate: number, held: { obj: number }, gate = true): MemberResult {
  const grid = world.grid;
  if (mem.phase === 2) return 'done';
  if (mem.phase === 0) {
    let target: WorldObject | undefined;
    if (step.at) {
      target = mem.obj ? world.objects.get(mem.obj) : undefined;
      if (target && (target.roomId !== room.id || target.def !== step.at || !usable(world, target, actor, isStaff))) target = undefined;
      if (!target) {
        mem.obj = 0;
        target = pickObject(world, room, step.at, actor, isStaff);
        if (!target) return 'blocked';
        mem.obj = target.id;
        releaseHolds(world, room, actor.id, isStaff, target.id);
        if (isStaff) target.staffId = actor.id;
        else target.userId = actor.id;
      }
      const t = tileOfFor(world, target, isStaff)!;
      const r = moveToward(world, actor, grid.idx(t.x, t.y));
      if (r !== 'arrived') return r === 'blocked' ? 'blocked' : 'walking';
      held.obj = target.id;
      face(world, actor, target, isStaff);
    }
    if (!gate) return 'waiting';
    mem.phase = 1;
    mem.left = step.ticks;
  }
  // Performing.
  const o = held.obj ? world.objects.get(held.obj) : undefined;
  if (step.at && o && o.def === step.at) face(world, actor, o, isStaff);
  actor.anim = step.anim;
  actor.animObject = o ? o.id : 0;
  mem.left -= rate;
  if (mem.left <= 0) {
    mem.phase = 2;
    return 'done';
  }
  return 'working';
}

function waitPose(run: Run): AnimId {
  return run.pose === 'lie' || run.pose === 'sit' ? run.pose : 'wait';
}

function staffRate(world: World, room: Room): number {
  const f = Math.min(2.2, Math.max(0.6, 1.4 - 0.8 * roomEff(world, room)));
  return 1 / f;
}

function patientRate(world: World, room: Room): number {
  if (room.def !== RESTROOM_DEF) return 1;
  const relief = 1 - PRESTIGE_RELIEF * roomPrestige(world, room.id).score;
  return 1 / Math.max(0.2, relief);
}

/** Ticks per tick a staff step of this room currently counts down with (1 = as written). For the UI and tools. */
export function staffStepRate(world: World, room: Room): number {
  return staffRate(world, room);
}

// ---- the room ---------------------------------------------------------------------

function ejectRun(world: World, room: Room, patientId: number): void {
  const p = getPatient(world, patientId);
  dropRun(world, room, patientId);
  if (p) reseek(world, p);
}

function stepRoom(world: World, room: Room, def: RoomDef): void {
  const routine = def.routine!;
  const stages = stagesOf(routine);
  const runs = (room.runs ??= []);
  const slots = matchSlots(world, room);

  // A different person in a slot restarts that slot's current step and lets go of what the old one held.
  const prev = room.slotStaff ?? [];
  for (let k = 0; k < slots.length; k++) {
    if ((prev[k] ?? 0) === slots[k]) continue;
    if (prev[k]) releaseHolds(world, room, prev[k], true);
    for (const run of runs) {
      const idxs = stages[run.stage] ?? [];
      idxs.forEach((si, mi) => {
        if (routine[si].actor === 'staff' && (routine[si].slot ?? 0) === k && run.members[mi]) run.members[mi] = newMember();
      });
      if (run.at[1 + k]) run.at[1 + k] = 0;
    }
    const s = getStaff(world, slots[k]);
    if (s) {
      s.servingId = 0;
      s.idleRun = undefined;
    }
  }
  room.slotStaff = slots.slice();

  // Runs belong to occupants: drop those of patients who left, start one for any occupant without.
  const occ = new Set<number>();
  for (const id of room.occupants) {
    const p = getPatient(world, id);
    if (p && p.roomId === room.id && p.state === 'inRoom') occ.add(id);
  }
  for (const run of [...runs]) if (!occ.has(run.patientId)) dropRun(world, room, run.patientId);
  for (const id of occ) startRun(world, room, id);

  // Reservations of people who no longer have a business here.
  const slotSet = new Set(slots.filter((s) => s !== 0));
  for (const o of world.objects.values()) {
    if (o.roomId !== room.id) continue;
    if (o.staffId && !slotSet.has(o.staffId)) o.staffId = 0;
    if (o.userId) {
      const u = world.getPerson(o.userId);
      if (!u || (u.kind === 'patient' && !occ.has(u.id))) o.userId = 0;
    }
  }

  const present = roomInPlace(world, room);
  const live = room.runs!;
  if (!present) {
    if (live.length > 0) {
      room.pausedSince ??= world.tick;
      for (const run of live) {
        const p = getPatient(world, run.patientId);
        if (p) {
          p.anim = waitPose(run);
          p.animObject = run.at[0] || 0;
        }
      }
      if (world.tick - room.pausedSince > ROUTINE_GRACE) for (const run of [...live]) ejectRun(world, room, run.patientId);
    }
    for (const id of room.staff) {
      const s = getStaff(world, id);
      if (s) s.idleRun = undefined;
    }
    return;
  }
  room.pausedSince = undefined;

  const sRate = staffRate(world, room);
  const pRate = patientRate(world, room);
  const runOf = new Map<number, Run>();
  for (const r of live) runOf.set(r.patientId, r);
  const needed = new Set<number>();
  const order = [...live].sort((a, b) => a.served - b.served || a.patientId - b.patientId);

  const claimValid = (s: Staff, mySlot: number): boolean => {
    if (!s.servingId) return false;
    const r = runOf.get(s.servingId);
    if (!r) return false;
    const idxs = stages[r.stage] ?? [];
    for (let mi = 0; mi < idxs.length; mi++) {
      const st = routine[idxs[mi]];
      if (st.actor === 'staff' && (st.slot ?? 0) === mySlot && r.members[mi] && r.members[mi].phase < 2) return true;
    }
    return false;
  };

  for (const run of order) {
    const p = getPatient(world, run.patientId);
    if (!p) continue;
    if (run.stage >= stages.length) {
      finish(world, room, run, p);
      continue;
    }
    const idxs = stages[run.stage];
    if (run.members.length !== idxs.length) run.members = idxs.map(() => newMember());
    let allDone = true;
    let patientActive = false;
    // Staff begin their step only once the patient of the same stage is in place (they may walk there meanwhile).
    let patientReady = true;
    for (let mi = 0; mi < idxs.length; mi++) {
      const st = routine[idxs[mi]];
      if (st.actor === 'patient' && st.at && run.members[mi] && run.members[mi].phase === 0) patientReady = false;
    }
    for (let mi = 0; mi < idxs.length; mi++) {
      const step = routine[idxs[mi]];
      const mem = run.members[mi];
      const isStaff = step.actor === 'staff';
      const slot = step.slot ?? 0;
      let actor: Person | undefined = p;
      if (isStaff) {
        actor = getStaff(world, slots[slot] ?? 0);
        if (!actor) {
          if (mem.phase < 2) allDone = false;
          continue;
        }
        const s = actor as Staff;
        if (mem.phase < 2) {
          needed.add(s.id);
          if (s.servingId && s.servingId !== run.patientId && claimValid(s, slot)) {
            allDone = false;
            continue;
          }
          s.servingId = run.patientId;
          s.idleRun = undefined;
        }
      }
      if (mem.phase === 2) continue;
      const ai = isStaff ? 1 + slot : 0;
      const held = { obj: run.at[ai] ?? 0 };
      const res = stepMember(world, room, step, mem, actor, isStaff, isStaff ? sRate : pRate, held, !isStaff || patientReady);
      run.at[ai] = held.obj;
      if (!isStaff && res === 'working') patientActive = true;
      if (!isStaff && res === 'working' && (step.anim === 'lie' || step.anim === 'sit')) run.pose = step.anim;
      if (res === 'walking') actor.anim = undefined;
      if ((mem.phase as number) === 2) {
        if (isStaff) {
          (actor as Staff).servingId = 0;
          run.served = world.tick;
        }
      } else allDone = false;
      if ((actor.stuck ?? 0) > 30 && isStaff) unassign(world, actor as Staff);
    }
    if (!patientActive) {
      // Walking patients show no pose; those who wait for staff or the others of the stage keep their pose.
      const moving = p.path.length > 0;
      if (!moving) {
        p.anim = waitPose(run);
        p.animObject = run.at[0] || 0;
      }
    }
    if (allDone) {
      for (let mi = 0; mi < idxs.length; mi++) {
        const step = routine[idxs[mi]];
        if (step.actor === 'staff') {
          const s = getStaff(world, slots[step.slot ?? 0] ?? 0);
          if (s && s.servingId === run.patientId) s.servingId = 0;
        }
      }
      run.stage++;
      run.members = [];
      if (run.stage >= stages.length) finish(world, room, run, p);
    }
  }

  // Idle loops: staff nobody needs right now.
  const idle = def.idle;
  for (let k = 0; k < slots.length; k++) {
    const s = getStaff(world, slots[k]);
    if (!s || s.state !== 'working' || needed.has(s.id) || (s.servingId && claimValid(s, k))) continue;
    if (!idle || idle.length === 0) continue;
    stepIdle(world, room, s, k, idle, sRate);
  }
}

function finish(world: World, room: Room, run: Run, p: Patient): void {
  dropRun(world, room, run.patientId);
  completeVisit(world, p, room);
}

function stepIdle(world: World, room: Room, s: Staff, slot: number, idle: RoutineStep[], rate: number): void {
  const mine: RoutineStep[] = idle.filter((st) => st.actor === 'staff' && (st.slot ?? 0) === slot);
  if (mine.length === 0) return;
  const ir = (s.idleRun ??= { step: 0, phase: 0, obj: 0, left: 0 });
  if (ir.step >= mine.length) ir.step = 0;
  const step = mine[ir.step];
  const mem: RunMember = { phase: ir.phase, obj: ir.obj, left: ir.left };
  const held = { obj: ir.obj };
  const res = stepMember(world, room, step, mem, s, true, rate, held);
  ir.phase = mem.phase;
  ir.obj = mem.obj;
  ir.left = mem.left;
  if (res === 'walking') s.anim = undefined;
  if (mem.phase === 2) {
    ir.step = (ir.step + 1) % mine.length;
    ir.phase = 0;
    ir.left = 0;
    // Keep the object only if the next step uses the same def (then the nearest free one is picked again anyway).
    ir.obj = 0;
  }
  if (res === 'blocked' && (s.stuck ?? 0) > 30) unassign(world, s);
}

/** One tick of every room that runs a routine. Call after admitPatients and before stepPatients. */
export function stepRoutines(world: World): void {
  for (const room of world.rooms.values()) {
    const def = world.content.rooms[room.def];
    if (!hasRoutine(def)) continue;
    if (room.unfinished) continue;
    stepRoom(world, room, def);
  }
}
