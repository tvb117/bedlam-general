import type { Content, LevelDef } from '../src/content/types';
import { spawnPatient } from '../src/sim/patients';
import type { Patient, Staff, WorldObject } from '../src/sim/types';
import { World } from '../src/sim/world';
import { FIX_CONTENT, FIX_LEVEL, build, fixLevel, hireCustom } from './fixtures';
import { mustApply, run } from './scenario';
import type { RunLog } from './scenario';

/** Shared setup for the phase 4 tests (needs, upkeep, wear). Fixture map: corridor rows y 9..14, rooms in the band y 5..8. */
export const ROOMS = [...FIX_LEVEL.rooms, 'restroom', 'mach'];

/** Content where consulting and the machine room take forever per visit, so lines stay put. */
export const SLOW: Content = {
  ...FIX_CONTENT,
  rooms: {
    ...FIX_CONTENT.rooms,
    consulting: { ...FIX_CONTENT.rooms.consulting, visitTicks: 100000 },
    mach: { ...FIX_CONTENT.rooms.mach, visitTicks: 100000 },
  },
};

export function level(over: Partial<LevelDef> = {}): LevelDef {
  return fixLevel({ rooms: ROOMS, illnesses: ['flu', 'jam'], ...over });
}

export function patientsOf(w: World): Patient[] {
  return w.people.filter((p): p is Patient => p.kind === 'patient');
}

export function handymen(w: World): Staff[] {
  return w.people.filter((p): p is Staff => p.kind === 'staff' && p.role === 'handyman');
}

export function objOf(w: World, def: string): WorldObject {
  const o = [...w.objects.values()].find((x) => x.def === def);
  if (!o) throw new Error('no ' + def);
  return o;
}

/** A patient who has been through reception and wants the consulting room. */
export function addPatient(w: World, illness = 'flu'): Patient {
  const p = spawnPatient(w, illness);
  p.registered = true;
  p.state = 'queueing';
  p.phase = 'seek';
  return p;
}

/** A calm patient: no needs at all. */
export function calm(p: Patient): void {
  p.thirst = 0;
  p.bladder = 0;
}

export interface Line {
  w: World;
  lvl: LevelDef;
  /** Patient ids in the consulting room's queue, first first. */
  queue: () => number[];
}

/**
 * A staffed consulting room whose first patient never finishes, with `n` patients behind them in line,
 * optionally with a drinks machine (corridor tile 14,11, use tile 14,12) and restrooms (x 9..12).
 */
export function lineWorld(opts: { n?: number; machine?: boolean; restroom?: boolean; seed?: number; ambient?: number } = {}): Line {
  const lvl = level({ ambient: opts.ambient });
  const w = new World(lvl, SLOW, opts.seed ?? 3);
  build(w, 'consulting', 5);
  hireCustom(w, 'doctor');
  if (opts.restroom) build(w, 'restroom', 9);
  if (opts.machine) mustApply(w, { type: 'placeObject', def: 'drinks_machine', x: 14, y: 11 });
  run(w, 300);
  for (let i = 0; i < (opts.n ?? 5); i++) addPatient(w);
  run(w, 800);
  for (const p of patientsOf(w)) calm(p);
  const room = [...w.rooms.values()].find((r) => r.def === 'consulting')!;
  return { w, lvl, queue: () => [...room.queue] };
}

/** Steps until `done()` or `max` ticks, checking invariants. Returns true if done. */
export function until(w: World, done: () => boolean, max = 3000, log?: RunLog): boolean {
  for (let i = 0; i < max; i++) {
    if (done()) return true;
    run(w, 1, log);
  }
  return done();
}

/** A machine room (rig, nurse), optionally with a handyman, and no patients. */
export function machWorld(opts: { handyman?: boolean; content?: Content; seed?: number; nurse?: boolean } = {}): { w: World; lvl: LevelDef; rig: WorldObject; nurseId: number } {
  const lvl = level({ illnesses: ['jam'] });
  const w = new World(lvl, opts.content ?? FIX_CONTENT, opts.seed ?? 5);
  build(w, 'mach', 5);
  const nurseId = opts.nurse === false ? 0 : hireCustom(w, 'nurse');
  if (opts.handyman) hireCustom(w, 'handyman');
  run(w, 300);
  return { w, lvl, rig: objOf(w, 'rig'), nurseId };
}
