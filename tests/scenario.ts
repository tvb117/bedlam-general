import { CONTENT } from '../src/content';
import { TRIAL_WING } from '../src/content/levels';
import type { StaffRole } from '../src/content/types';
import type { Command, Person, SimEvent } from '../src/sim/types';
import { roomCapacity } from '../src/sim/patients';
import { World } from '../src/sim/world';

export function newWorld(seed = 1): World {
  return new World(TRIAL_WING, CONTENT, seed);
}

export function mustApply(w: World, cmd: Command): void {
  const r = w.apply(cmd);
  if (!r.ok) throw new Error('command failed: ' + JSON.stringify(cmd) + ' -> ' + r.reason);
}

export function hire(w: World, role: StaffRole): number {
  const c = w.candidates.find((k) => k.role === role);
  if (!c) throw new Error('no candidate for ' + role);
  mustApply(w, { type: 'hireStaff', candidateId: c.id });
  return w.people[w.people.length - 1].id;
}

/** Reception desk, consulting room, dispensary, lounge; one of each staff role needed. */
export function buildStarter(w: World, opts: { lounge?: boolean } = {}): void {
  mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 15 });
  mustApply(w, { type: 'buildRoom', def: 'consulting', x: 6, y: 6, w: 4, h: 4, door: { x: 7, y: 9, side: 's' } });
  mustApply(w, { type: 'buildRoom', def: 'dispensary', x: 11, y: 6, w: 4, h: 4, door: { x: 12, y: 9, side: 's' } });
  if (opts.lounge) {
    mustApply(w, { type: 'buildRoom', def: 'lounge', x: 16, y: 6, w: 4, h: 4, door: { x: 17, y: 9, side: 's' } });
  }
  hire(w, 'receptionist');
  hire(w, 'doctor');
  hire(w, 'nurse');
}

/** Everything that must hold at every tick. Returns a list of problems (empty when fine). */
export function invariantProblems(w: World): string[] {
  const out: string[] = [];
  const ids = new Set<number>();
  const patients = new Set<number>();
  for (const p of w.people) {
    if (ids.has(p.id)) out.push('duplicate person id ' + p.id);
    ids.add(p.id);
    if (p.kind === 'patient') patients.add(p.id);
    if (!w.grid.isOwned(p.x, p.y)) out.push('person ' + p.id + ' on unowned tile ' + p.x + ',' + p.y);
    else if (w.grid.blocked[w.grid.idx(p.x, p.y)]) out.push('person ' + p.id + ' on blocked tile ' + p.x + ',' + p.y);
  }
  for (const r of w.rooms.values()) {
    for (const id of r.queue) if (!patients.has(id)) out.push('room ' + r.id + ' queue holds departed ' + id);
    for (const id of r.occupants) if (!patients.has(id)) out.push('room ' + r.id + ' occupants hold departed ' + id);
    for (const id of r.staff) if (!ids.has(id)) out.push('room ' + r.id + ' staff holds departed ' + id);
    const def = w.content.rooms[r.def];
    if (r.occupants.length > Math.max(def.capacity, roomCapacity(w, r))) out.push('room ' + r.id + ' over capacity');
    for (const run of r.runs ?? []) if (!r.occupants.includes(run.patientId)) out.push('room ' + r.id + ' has a run for a patient who is not inside: ' + run.patientId);
    if (!r.unfinished) {
      const needs = w.roomNeeds(r.id);
      if (!needs.ready) out.push('room ' + r.id + ' is open but needs things');
    }
  }
  for (const o of w.objects.values()) {
    if (o.userId && !ids.has(o.userId)) out.push('object ' + o.id + ' used by departed ' + o.userId);
    if (o.staffId && !ids.has(o.staffId)) out.push('object ' + o.id + ' manned by departed ' + o.staffId);
    for (const id of o.queue ?? []) if (!patients.has(id)) out.push('object ' + o.id + ' queue holds departed ' + id);
  }
  // Phase 4: needs, litter, pests, machines.
  const g = w.grid;
  for (const tile of w.litter.keys()) {
    const x = tile % g.w;
    const y = (tile / g.w) | 0;
    if (!g.isOwned(x, y) || g.blocked[tile] || g.room[tile] !== 0) out.push('litter on bad tile ' + x + ',' + y);
  }
  for (const l of w.litter.values()) if (l.amount < 1 || l.amount > 3) out.push('litter amount out of range ' + l.amount);
  for (const pe of w.pests) {
    for (const [x, y] of [[pe.x, pe.y], [pe.tx, pe.ty]]) {
      if (!g.isOwned(x, y) || g.blocked[g.idx(x, y)] || g.roomAt(x, y) !== 0) out.push('pest on bad tile ' + x + ',' + y);
    }
  }
  for (const o of w.objects.values()) {
    if (o.fixing && !(w.getPerson(o.fixing)?.kind === 'staff')) out.push('object ' + o.id + ' being fixed by departed ' + o.fixing);
    if (o.condition !== undefined && (o.condition < 0 || o.condition > 1)) out.push('object ' + o.id + ' condition out of range');
    if (o.strength !== undefined && (o.strength < 0 || o.strength > 1)) out.push('object ' + o.id + ' strength out of range');
    if (o.broken && o.condition !== 0) out.push('object ' + o.id + ' is broken with condition ' + o.condition);
  }
  for (const p of w.people) {
    if (p.kind === 'patient') {
      for (const k of ['thirst', 'bladder', 'warmth'] as const) if (!(p[k] >= 0 && p[k] <= 1)) out.push('patient ' + p.id + ' ' + k + ' out of range: ' + p[k]);
      const e = p.errand;
      if (e) {
        if (p.state === 'leaving') out.push('patient ' + p.id + ' is leaving on an errand');
        if (e.objectId && !w.objects.has(e.objectId)) out.push('patient ' + p.id + ' errand uses a removed object');
        if (e.kind === 'toilet' && e.phase === 'toilet' && !w.rooms.has(e.roomId)) out.push('patient ' + p.id + ' errand names a removed room');
      }
    } else if (p.task) {
      if (p.role !== 'handyman') out.push('staff ' + p.id + ' has a task but is not a handyman');
      if (p.task.objectId && !w.objects.has(p.task.objectId)) out.push('handyman ' + p.id + ' task names a removed object');
    }
  }
  // Phase 4 wave 2: morale, training, loans, events.
  for (const p of w.people) {
    if (p.kind !== 'staff') continue;
    if (p.morale !== undefined && !(p.morale >= 0 && p.morale <= 1)) out.push('staff ' + p.id + ' morale out of range: ' + p.morale);
    if (!(p.ability >= 0 && p.ability <= 1)) out.push('staff ' + p.id + ' ability out of range: ' + p.ability);
    if (p.trainRoom && !w.rooms.has(p.trainRoom)) out.push('staff ' + p.id + ' trains in a removed room');
    if (p.trainRoom && (p.roomId || p.objectId)) out.push('staff ' + p.id + ' trains and works');
    if (p.trainRoom && p.role !== 'doctor') out.push('staff ' + p.id + ' trains but is not a doctor');
    if (p.vaccinate && !(w.getPerson(p.vaccinate.patientId) || p.state === 'toWork' || p.state === 'working')) out.push('nurse ' + p.id + ' vaccinates a departed patient');
  }
  if (w.loan < 0 || w.loan % 5000 !== 0) out.push('loan is not a non-negative multiple of 5000: ' + w.loan);
  if (w.activeEvent && w.pendingOffer) out.push('an emergency offer and an active event at once');
  if (w.activeEvent?.kind === 'emergency') for (const id of w.activeEvent.ids) if (!patients.has(id)) out.push('emergency lists departed patient ' + id);
  let inspectors = 0;
  for (const p of w.people) if (p.kind === 'patient' && p.inspector) inspectors++;
  if (inspectors > 1) out.push('more than one inspector');
  if (!(w.research.machineLevel >= 0 && w.research.machineLevel <= 5)) out.push('machine level out of range');
  for (const k of ['unlock', 'cures', 'machines'] as const) if (!(w.research.progress[k] >= 0 && w.research.progress[k] <= 1)) out.push('research progress out of range: ' + k);
  return out;
}

export interface RunLog {
  events: SimEvent[];
  moneyIn: number;
}

/** Steps the world, draining events like the UI does, and checks invariants every tick. */
export function run(w: World, ticks: number, log?: RunLog, check = true): void {
  for (let t = 0; t < ticks; t++) {
    w.step();
    if (log) {
      for (const e of w.events) {
        log.events.push(e);
        if (e.type === 'money') log.moneyIn += e.amount;
      }
    }
    w.events = [];
    if (check) {
      const bad = invariantProblems(w);
      if (bad.length > 0) throw new Error('tick ' + w.tick + ': ' + bad.join('; '));
    }
  }
}

export function staffOf(w: World, role: StaffRole): Person[] {
  return w.people.filter((p) => p.kind === 'staff' && p.role === role);
}
