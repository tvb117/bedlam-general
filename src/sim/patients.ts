import type { IllnessDef } from '../content/types';
import { halt, moveToward } from './movement';
import { addReputation, charge, clamp, notice, tally } from './economy';
import { onArrival, onPatientCured, onPatientGone } from './events';
import { stepInspector } from './inspection';
import { growAbility } from './morale';
import { cureBonus, isLocked, noteTreated } from './research';
import { traitSum, workFactor } from './work';
import { WORK_ABILITY_CAP, WORK_GROWTH } from './tuning';
import { heatAt } from './heat';
import { dirtiness } from './litter';
import { machineDown, wearRoom } from './machines';
import { comfortFactor, endErrand, finishToiletVisit, needsCheck, needsTick, stepErrand } from './needs';
import { objRot, useTile } from './objects';
import { facingOf } from './furniture';
import { dropRun, hasRoutine, routineRoom, startRun } from './routine';
import { deskSlot, loiterTile, roomSlot } from './queues';
import { calmAt, magazineCalmAt } from './decor';
import { prestigeRepMult, roomPrestige } from './prestige';
import {
  deskCanServe,
  deskInPlace,
  deskManned,
  frontTile,
  getStaff,
  roomCanAdmit,
  roomEff,
  roomInPlace,
  roomStaffed,
  roomStations,
} from './staff';
import { BLADDER_INIT, DIRT_REP, LOCKED_ARRIVAL_SHARE, PRESTIGE_PATIENT_MOOD, PRESTIGE_RELIEF, RESTROOM_DEF, THIRST_INIT } from './tuning';
import type { Patient, PatientOutcome, Room, WorldObject } from './types';
import type { World } from './world';

const SERVE_TICKS = 40;
const RETRY_TICKS = 60;
const STUCK_LIMIT = 40;
const DEAD_TICKS = 60;
const MAX_PATIENTS = 80;
const BENCH_RANGE = 14;
/** Diagnosis certainty at which a patient accepts the result without more visits. */
const DIAGNOSIS_OK = 0.6;
/** How long a patient waits for a cure room that does not exist before being sent home. */
export const SENT_HOME_TICKS = 900;

/** Health lost per tick is HEALTH_K * illness severity. */
const HEALTH_K = 0.0005;
/** Happiness lost per tick in various situations. */
const STAND = 0.0003;
const SEATED = 0.00012;
const WALK = 0.0001;
const TREAT = 0.00003;

/** Mean ticks between arrivals at average reputation. */
export const BASE_ARRIVAL_TICKS = 180;

export function getPatient(world: World, id: number): Patient | undefined {
  const p = world.getPerson(id);
  return p && p.kind === 'patient' ? p : undefined;
}

function isDesk(world: World, o: WorldObject): boolean {
  const d = world.content.objects[o.def];
  return o.roomId === 0 && !!d && !!d.mannedBy;
}

function isBench(world: World, o: WorldObject): boolean {
  const d = world.content.objects[o.def];
  return o.roomId === 0 && !!d && !!d.use && !d.staff && !d.mannedBy && !d.machine;
}

// ---- arrivals -----------------------------------------------------------------

/** Illnesses that can turn up in this level, in level order. */
export function levelIllnesses(world: World): IllnessDef[] {
  const out: IllnessDef[] = [];
  for (const id of world.level.illnesses) {
    const ill = world.content.illnesses[id];
    if (ill && ill.frequency > 0) out.push(ill);
  }
  return out;
}

/** Arrival weight of an illness: illnesses that need a room still waiting to be researched turn up far less often. */
function arrivalWeight(world: World, i: IllnessDef): number {
  const locked = isLocked(world, i.cure) || i.diagnosis.some((d) => isLocked(world, d));
  return locked ? i.frequency * LOCKED_ARRIVAL_SHARE : i.frequency;
}

function pickIllness(world: World): string {
  const list = levelIllnesses(world);
  let total = 0;
  for (const i of list) total += arrivalWeight(world, i);
  let r = world.rng.next() * total;
  for (const i of list) {
    r -= arrivalWeight(world, i);
    if (r < 0) return i.id;
  }
  return list[list.length - 1].id;
}

export function spawnPatient(world: World, illness?: string): Patient {
  const e = world.level.entrance;
  const p: Patient = {
    id: world.nextPersonId++,
    kind: 'patient',
    x: e.x,
    y: e.y,
    path: [],
    progress: 0,
    speed: 0.07 + world.rng.next() * 0.03,
    goal: -1,
    pathVersion: world.grid.version,
    wait: 0,
    look: world.rng.int(1 << 16),
    stuck: 0,
    illness: illness ?? pickIllness(world),
    diagnosis: 0,
    diagnosed: false,
    state: 'arriving',
    roomId: 0,
    objectId: 0,
    visited: [],
    health: 1,
    happiness: 1,
    outcome: 'none',
    phase: 'seek',
    timer: 0,
    registered: false,
    thirst: world.rng.next() * THIRST_INIT,
    bladder: world.rng.next() * BLADDER_INIT,
    warmth: heatAt(world, e.x, e.y),
  };
  world.addPerson(p);
  world.year.visitors++;
  world.year.mVisitors++;
  return p;
}

/** New patients turn up once the hospital has somewhere to register them. */
export function stepArrivals(world: World): void {
  if (levelIllnesses(world).length === 0) return;
  let hasDesk = false;
  for (const o of world.objects.values()) {
    if (isDesk(world, o)) {
      hasDesk = true;
      break;
    }
  }
  if (!hasDesk) return;
  world.nextArrival--;
  if (world.nextArrival > 0) return;
  let patients = 0;
  for (const p of world.people) if (p.kind === 'patient' && !p.inspector && !p.emergency) patients++;
  const factor = 0.7 + 0.6 * (world.stats.reputation / 1000);
  const rate = world.level.arrivalRate > 0 ? world.level.arrivalRate : 1;
  world.nextArrival = Math.max(20, Math.round((BASE_ARRIVAL_TICKS / factor / rate) * (0.6 + 0.8 * world.rng.next())));
  if (patients >= MAX_PATIENTS) return;
  onArrival(world, spawnPatient(world));
}

// ---- releasing ----------------------------------------------------------------

/** Detaches a patient from every queue, room, desk, bench and bed they hold. Does not move them. */
export function releasePatient(world: World, p: Patient): void {
  if (p.objectId) {
    const o = world.objects.get(p.objectId);
    if (o) {
      if (o.userId === p.id) o.userId = 0;
      if (o.queue) o.queue = o.queue.filter((id) => id !== p.id);
    }
    p.objectId = 0;
  }
  if (p.roomId) {
    const room = world.rooms.get(p.roomId);
    if (room) {
      room.queue = room.queue.filter((id) => id !== p.id);
      room.occupants = room.occupants.filter((id) => id !== p.id);
      if (room.runs && room.runs.length > 0) dropRun(world, room, p.id);
    }
    p.roomId = 0;
  }
  p.anim = undefined;
  p.animObject = undefined;
}

/** Puts a patient back to choosing where to go next. */
export function reseek(world: World, p: Patient): void {
  releasePatient(world, p);
  if (p.errand) {
    endErrand(world, p);
    return;
  }
  p.state = p.registered ? 'queueing' : 'arriving';
  p.phase = 'seek';
  p.timer = 0;
}

function markRemove(world: World, p: Patient, remove: Set<number>): void {
  releasePatient(world, p);
  remove.add(p.id);
}

export function startLeaving(world: World, p: Patient, outcome: PatientOutcome): void {
  releasePatient(world, p);
  p.errand = undefined;
  p.outcome = outcome;
  p.state = 'leaving';
  p.phase = 'walk';
}

/** The hospital cannot cure this patient: they leave with a small reputation hit. */
function sendHome(world: World, p: Patient): void {
  startLeaving(world, p, 'sentHome');
  world.stats.sentHome++;
  tally(world, 'sentHome');
  onPatientGone(world, p);
  addReputation(world, -2);
  world.events.push({ type: 'sentHome', personId: p.id, x: p.x, y: p.y });
}

function giveUp(world: World, p: Patient): void {
  startLeaving(world, p, 'gaveUp');
  world.stats.gaveUp++;
  tally(world, 'gaveUp');
  onPatientGone(world, p);
  addReputation(world, -8);
  world.events.push({ type: 'gaveUp', personId: p.id, x: p.x, y: p.y });
}

function die(world: World, p: Patient): void {
  startLeaving(world, p, 'died');
  halt(p);
  p.phase = 'dead';
  p.timer = DEAD_TICKS;
  world.stats.died++;
  tally(world, 'died');
  onPatientGone(world, p);
  addReputation(world, -20);
  world.events.push({ type: 'died', personId: p.id, x: p.x, y: p.y });
  notice(world, 'death', 'A patient has died. Keep an eye on the queues.', 600);
}

// ---- waiting ------------------------------------------------------------------

function benchOf(world: World, p: Patient): WorldObject | undefined {
  const o = p.objectId ? world.objects.get(p.objectId) : undefined;
  return o && isBench(world, o) && o.userId === p.id ? o : undefined;
}

function releaseBench(world: World, p: Patient): void {
  const b = benchOf(world, p);
  if (b) {
    b.userId = 0;
    p.objectId = 0;
  }
}

function isSeated(world: World, p: Patient): boolean {
  const b = benchOf(world, p);
  if (!b) return false;
  const t = useTile(world.content.objects[b.def], b.x, b.y, objRot(b));
  return !!t && t.x === p.x && t.y === p.y;
}

/** Where to wait: a free bench within reach if there is one, else a standing spot near the entrance. */
function waitTile(world: World, p: Patient): number {
  const grid = world.grid;
  let b = benchOf(world, p);
  if (!b) {
    if (p.objectId !== 0 && !world.objects.has(p.objectId)) p.objectId = 0;
    if (p.objectId === 0) {
      let best: WorldObject | undefined;
      let bestD = Infinity;
      for (const o of world.objects.values()) {
        if (o.userId !== 0 || !isBench(world, o)) continue;
        const d = Math.abs(o.x - p.x) + Math.abs(o.y - p.y);
        if (d <= BENCH_RANGE && d < bestD) {
          bestD = d;
          best = o;
        }
      }
      if (best) {
        best.userId = p.id;
        p.objectId = best.id;
        b = best;
      }
    }
  }
  if (b) {
    const t = useTile(world.content.objects[b.def], b.x, b.y, objRot(b))!;
    return grid.idx(t.x, t.y);
  }
  return loiterTile(world, p.id);
}

function waitAt(world: World, p: Patient): void {
  const r = moveToward(world, p, waitTile(world, p));
  const b = benchOf(world, p);
  if (b && r === 'arrived' && isSeated(world, p)) {
    p.anim = 'sit';
    p.animObject = b.id;
    p.facing = facingOf(world.content.objects[b.def], objRot(b), 'use');
  }
}

// ---- choosing where to go -----------------------------------------------------

function trySelectDesk(world: World, p: Patient): void {
  let best: WorldObject | undefined;
  let bestLoad = Infinity;
  let bestD = Infinity;
  for (const o of world.objects.values()) {
    if (!isDesk(world, o) || !deskManned(world, o)) continue;
    const load = o.queue ? o.queue.length : 0;
    const d = Math.abs(o.x - p.x) + Math.abs(o.y - p.y);
    if (load < bestLoad || (load === bestLoad && d < bestD)) {
      best = o;
      bestLoad = load;
      bestD = d;
    }
  }
  if (!best) {
    p.state = 'arriving';
    p.phase = 'wait';
    p.timer = RETRY_TICKS;
    return;
  }
  releaseBench(world, p);
  if (!best.queue) best.queue = [];
  best.queue.push(p.id);
  p.objectId = best.id;
  p.state = 'arriving';
  p.phase = 'walk';
}

/** The next kind of room this patient needs, or null if their illness is unknown. */
function nextNeed(world: World, p: Patient): string | null {
  const ill = world.content.illnesses[p.illness];
  if (!ill) return null;
  if (!p.diagnosed) {
    if (p.diagnosis >= 1) p.diagnosed = true;
    else {
      const exists = (d: string) => {
        for (const r of world.rooms.values()) if (r.def === d) return true;
        return false;
      };
      // Follow the illness's list in order, skipping rooms that are not built.
      let next = ill.diagnosis.find((d) => !p.visited.includes(d) && exists(d));
      if (next === undefined) {
        const nothingBuilt = p.visited.length === 0 && ill.diagnosis.length > 0 && !ill.diagnosis.some(exists);
        if (nothingBuilt) next = ill.diagnosis[0];
        else if (ill.diagnosis.length === 0 || p.diagnosis >= DIAGNOSIS_OK) p.diagnosed = true;
        else {
          // Every built room on the list has been tried and the diagnosis is still shaky: go round again,
          // starting with a consultation if there is one.
          p.visited = [];
          next = ill.diagnosis.includes('consulting') && exists('consulting') ? 'consulting' : (ill.diagnosis.find(exists) ?? ill.diagnosis[0]);
        }
      }
      if (!p.diagnosed && next !== undefined) return next;
    }
  }
  return ill.cure;
}

function trySelectRoom(world: World, p: Patient): void {
  const need = nextNeed(world, p);
  if (need === null) {
    sendHome(world, p);
    return;
  }
  let best: Room | undefined;
  let bestLoad = Infinity;
  let bestD = Infinity;
  let anyBuilt = false;
  const allowed = world.level.rooms.includes(need);
  for (const r of world.rooms.values()) {
    if (r.def !== need || !allowed) continue;
    anyBuilt = true;
    if (!roomStaffed(world, r)) continue;
    const load = r.queue.length + r.occupants.length + (machineDown(world, r) ? 6 : 0);
    const d = Math.abs(r.door.x - p.x) + Math.abs(r.door.y - p.y);
    if (load < bestLoad || (load === bestLoad && d < bestD)) {
      best = r;
      bestLoad = load;
      bestD = d;
    }
  }
  if (!best) {
    p.state = 'queueing';
    p.phase = 'wait';
    p.timer = RETRY_TICKS;
    const name = world.content.rooms[need]?.name ?? need;
    const isCure = p.diagnosed && world.content.illnesses[p.illness]?.cure === need;
    if (isCure && !anyBuilt) {
      if (isLocked(world, need)) notice(world, 'need:' + need, 'A patient needs the ' + name + ', which you have not researched yet');
      else notice(world, 'need:' + need, 'A patient needs ' + (/^[aeiou]/i.test(name) ? 'an ' : 'a ') + name);
      if (p.noRoomSince === undefined) p.noRoomSince = world.tick;
      else if (world.tick - p.noRoomSince >= SENT_HOME_TICKS) sendHome(world, p);
    } else {
      if (anyBuilt) p.noRoomSince = undefined;
      else notice(world, 'need:' + need, 'Patients are waiting for a ' + name + ' that you have not built');
    }
    return;
  }
  p.noRoomSince = undefined;
  releaseBench(world, p);
  if (p.emergency) {
    // Emergencies go ahead of everyone but other emergencies.
    let at = 0;
    while (at < best.queue.length && getPatient(world, best.queue[at])?.emergency) at++;
    best.queue.splice(at, 0, p.id);
  } else best.queue.push(p.id);
  p.roomId = best.id;
  p.state = 'toRoom';
  p.phase = 'walk';
}

// ---- per-state behaviour ------------------------------------------------------

export function deskOf(world: World, p: Patient): WorldObject | undefined {
  const o = p.objectId ? world.objects.get(p.objectId) : undefined;
  return o && isDesk(world, o) && o.queue && o.queue.includes(p.id) ? o : undefined;
}

function stepReception(world: World, p: Patient): void {
  const desk = deskOf(world, p);
  if (!desk) {
    if (p.state !== 'arriving' || (p.objectId !== 0 && !benchOf(world, p))) {
      releasePatient(world, p);
      p.state = 'arriving';
      p.phase = 'seek';
    }
    if (p.phase === 'wait' && (p.timer ?? 0) > 0) {
      waitAt(world, p);
      p.timer = (p.timer ?? 0) - 1;
      return;
    }
    trySelectDesk(world, p);
    return;
  }
  const staff = getStaff(world, desk.staffId);
  if (!staff) {
    reseek(world, p);
    return;
  }
  if (p.phase === 'serve') {
    p.anim = 'talk';
    p.animObject = desk.id;
    p.facing = facingOf(world.content.objects[desk.def], objRot(desk), 'use');
    if (!deskInPlace(world, desk)) return;
    p.timer = (p.timer ?? 0) - 1;
    if (p.timer <= 0) {
      growAbility(staff, WORK_GROWTH * 0.3, WORK_ABILITY_CAP);
      desk.queue = desk.queue!.filter((id) => id !== p.id);
      desk.userId = 0;
      p.objectId = 0;
      p.registered = true;
      p.state = 'queueing';
      p.phase = 'seek';
      p.timer = 0;
    }
    return;
  }
  const k = desk.queue!.indexOf(p.id);
  const r = moveToward(world, p, deskSlot(world, desk, k));
  if (r === 'arrived') {
    if (p.state === 'arriving') {
      p.state = 'atReception';
      p.phase = 'wait';
    }
    if (k === 0) {
      desk.userId = p.id;
      if (deskCanServe(world, desk)) {
        p.phase = 'serve';
        const eff = staff.ability * (1 - 0.35 * staff.fatigue) * workFactor(world, staff);
        p.timer = Math.round(SERVE_TICKS * (1.4 - 0.8 * eff));
      }
    }
  }
}

function stepRoomQueue(world: World, p: Patient): void {
  if (p.roomId === 0) {
    if (p.state !== 'queueing') p.state = 'queueing';
    if (p.phase === 'wait' && (p.timer ?? 0) > 0) {
      waitAt(world, p);
      p.timer = (p.timer ?? 0) - 1;
      return;
    }
    trySelectRoom(world, p);
    return;
  }
  const room = world.rooms.get(p.roomId);
  if (!room || !room.queue.includes(p.id) || !roomStaffed(world, room)) {
    reseek(world, p);
    return;
  }
  const k = room.queue.indexOf(p.id);
  const r = moveToward(world, p, roomSlot(world, room, k));
  if (r === 'arrived') {
    p.state = 'queueing';
    p.phase = 'wait';
  }
}

function stationTile(world: World, p: Patient, room: Room): number {
  const o = p.objectId ? world.objects.get(p.objectId) : undefined;
  if (o) {
    const t = useTile(world.content.objects[o.def], o.x, o.y, objRot(o));
    if (t) return world.grid.idx(t.x, t.y);
  }
  return frontTile(world, room);
}

function visitTicks(world: World, room: Room): number {
  const def = world.content.rooms[room.def];
  const relief = room.def === RESTROOM_DEF ? 1 - PRESTIGE_RELIEF * roomPrestige(world, room.id).score : 1;
  return Math.max(10, Math.round(def.visitTicks * relief * (1.4 - 0.8 * roomEff(world, room))));
}

function stepInRoom(world: World, p: Patient): void {
  const room = world.rooms.get(p.roomId);
  if (!room || !room.occupants.includes(p.id)) {
    reseek(world, p);
    return;
  }
  if (routineRoom(world, room)) {
    // The executor (routine.ts) drives the visit.
    p.phase = 'visit';
    return;
  }
  const tile = stationTile(world, p, room);
  if (p.phase === 'enter') {
    const r = moveToward(world, p, tile);
    if (r === 'arrived') {
      p.phase = 'visit';
      p.timer = visitTicks(world, room);
    }
    return;
  }
  if (p.phase !== 'visit') {
    p.phase = 'enter';
    return;
  }
  if (world.grid.idx(p.x, p.y) !== tile) {
    p.phase = 'enter';
    return;
  }
  if (!roomInPlace(world, room)) return;
  p.timer = (p.timer ?? 0) - 1;
  if (p.timer <= 0) completeVisit(world, p, room);
}

/** Chance that a cure visit works: staff ability and condition, how sure the diagnosis was, research and traits. */
export function cureChance(world: World, p: Patient, room: Room): number {
  let cureTrait = 0;
  for (const id of room.staff) {
    const st = getStaff(world, id);
    if (st) cureTrait = Math.max(cureTrait, traitSum(st, 'cure'));
  }
  return clamp(0.72 + 0.2 * roomEff(world, room) + 0.1 * p.diagnosis + cureBonus(world, p.illness) + cureTrait, 0, 0.97);
}

export function completeVisit(world: World, p: Patient, room: Room): void {
  if (p.errand && p.errand.kind === 'toilet') {
    finishToiletVisit(world, p, room);
    return;
  }
  const def = world.content.rooms[room.def];
  const ill = world.content.illnesses[p.illness];
  const eff = roomEff(world, room);
  const chance0 = cureChance(world, p, room);
  const wasCure = p.diagnosed;
  releasePatient(world, p);
  wearRoom(world, room);
  const prestige = roomPrestige(world, room.id).score;
  let mood = PRESTIGE_PATIENT_MOOD * prestige;
  for (const id of room.staff) {
    const st = getStaff(world, id);
    if (!st) continue;
    growAbility(st, WORK_GROWTH, WORK_ABILITY_CAP);
    mood += traitSum(st, 'patientMood');
  }
  if (mood !== 0) p.happiness = clamp(p.happiness + mood, 0, 1);
  if (wasCure && ill) {
    noteTreated(world, p.illness);
    const chance = chance0;
    if (world.rng.next() < chance) {
      charge(world, p, ill.fee);
      world.stats.cured++;
      tally(world, 'cured');
      p.contagious = false;
      onPatientCured(world, p);
      addReputation(world, 3 * (1 - DIRT_REP * dirtiness(world)) * prestigeRepMult(prestige));
      world.events.push({ type: 'cured', personId: p.id, x: p.x, y: p.y });
      startLeaving(world, p, 'cured');
      return;
    }
  } else if (ill) {
    charge(world, p, def.fee);
    const gain = clamp((0.55 + 0.6 * eff) * (1.2 - ill.difficulty), 0.05, 1);
    p.diagnosis = Math.min(1, p.diagnosis + gain);
    if (!p.visited.includes(room.def)) p.visited.push(room.def);
  }
  p.state = 'queueing';
  p.phase = 'seek';
  p.timer = 0;
}

function stepLeaving(world: World, p: Patient, remove: Set<number>): void {
  const e = world.level.entrance;
  const r = moveToward(world, p, world.grid.idx(e.x, e.y));
  if (r === 'arrived') markRemove(world, p, remove);
}

/** Waiting in a corridor: slower loss near decoration, and near magazine racks while seated. */
function waitRate(world: World, p: Patient): number {
  const seated = isSeated(world, p);
  let k = 1 - calmAt(world, p.x, p.y);
  if (seated) k *= 1 - magazineCalmAt(world, p.x, p.y);
  return (seated ? SEATED : STAND) * k;
}

function happinessRate(world: World, p: Patient): number {
  if (p.errand && p.errand.phase !== 'toilet') return WALK;
  switch (p.state) {
    case 'inRoom':
      return TREAT;
    case 'atReception':
      return p.phase === 'serve' ? TREAT : waitRate(world, p);
    case 'queueing':
      return waitRate(world, p);
    case 'arriving':
      return p.phase === 'wait' ? waitRate(world, p) : WALK;
    case 'toRoom':
      return WALK;
    default:
      return 0;
  }
}

/** Health and mood. Returns true if the patient died or gave up this tick. */
function updateVitals(world: World, p: Patient): boolean {
  if (p.state === 'leaving') return false;
  const ill = world.content.illnesses[p.illness];
  const sev = ill ? ill.severity : 0.1;
  const treating = p.state === 'inRoom' && p.phase === 'visit';
  p.health -= HEALTH_K * sev * (treating ? 0.5 : 1);
  p.happiness -= happinessRate(world, p) * comfortFactor(p) + needsTick(world, p);
  if (p.health <= 0) {
    p.health = 0;
    die(world, p);
    return true;
  }
  if (p.happiness <= 0) {
    p.happiness = 0;
    giveUp(world, p);
    return true;
  }
  return false;
}

function stepPatient(world: World, p: Patient, remove: Set<number>): void {
  if (p.inspector) {
    stepInspector(world, p, remove);
    return;
  }
  if (p.phase === 'dead') {
    p.timer = (p.timer ?? 0) - 1;
    if (p.timer <= 0) markRemove(world, p, remove);
    return;
  }
  if ((p.stuck ?? 0) > STUCK_LIMIT) {
    if (p.state === 'leaving') markRemove(world, p, remove);
    else giveUp(world, p);
    return;
  }
  if (updateVitals(world, p)) return;
  needsCheck(world, p);
  if (p.errand && stepErrand(world, p)) return;
  switch (p.state) {
    case 'arriving':
    case 'atReception':
      stepReception(world, p);
      break;
    case 'toRoom':
    case 'queueing':
      stepRoomQueue(world, p);
      break;
    case 'inRoom':
      stepInRoom(world, p);
      break;
    case 'leaving':
      stepLeaving(world, p, remove);
      break;
  }
}

/** How many patients the room can see at once: its capacity, limited by the beds or chairs it has. */
export function roomCapacity(world: World, room: Room): number {
  const def = world.content.rooms[room.def];
  if (hasRoutine(def)) {
    if (def.capacity <= 1) return 1;
    // Rooms that see several patients at once: as many as there are pieces of the patients' main fitting, capped by what may be placed.
    const main = def.routine!.find((s) => s.actor === 'patient' && s.at)?.at;
    if (!main) return def.capacity;
    let n = 0;
    for (const o of world.objects.values()) if (o.roomId === room.id && o.def === main) n++;
    return Math.max(1, n);
  }
  const stations = roomStations(world, room).length;
  return Math.max(1, Math.min(def.capacity, stations > 0 ? stations : def.capacity));
}

function ejectAll(world: World, room: Room): void {
  for (const id of [...room.occupants]) {
    const p = getPatient(world, id);
    if (p) reseek(world, p);
  }
  room.occupants = [];
}

/** Room housekeeping: purge stale ids, eject patients from rooms that lost their staff, admit the next in line. */
export function admitPatients(world: World): void {
  const grid = world.grid;
  for (const room of world.rooms.values()) {
    room.queue = room.queue.filter((id) => getPatient(world, id)?.roomId === room.id);
    room.occupants = room.occupants.filter((id) => getPatient(world, id)?.roomId === room.id);
    if (room.occupants.length > 0 && !roomStaffed(world, room) && !hasRoutine(world.content.rooms[room.def])) ejectAll(world, room);
    if (room.unfinished) {
      if (room.occupants.length > 0) ejectAll(world, room);
      continue;
    }
    if (room.queue.length === 0) continue;
    if (room.occupants.length >= roomCapacity(world, room)) continue;
    if (!roomCanAdmit(world, room)) continue;
    const head = getPatient(world, room.queue[0])!;
    if (head.path.length !== 0 || grid.idx(head.x, head.y) !== roomSlot(world, room, 0)) continue;
    room.queue.shift();
    room.occupants.push(head.id);
    head.state = 'inRoom';
    if (hasRoutine(world.content.rooms[room.def])) {
      head.phase = 'visit';
      head.objectId = 0;
      startRun(world, room, head.id);
      continue;
    }
    head.phase = 'enter';
    const station = roomStations(world, room).find((o) => o.userId === 0);
    if (station) {
      station.userId = head.id;
      head.objectId = station.id;
    } else head.objectId = 0;
  }
}

export function stepPatients(world: World): void {
  const remove = new Set<number>();
  for (const p of world.people) {
    if (p.kind === 'patient') stepPatient(world, p, remove);
  }
  if (remove.size > 0) world.removePeople(remove);
}
