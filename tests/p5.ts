import type { Content, LevelDef, ObjectDef, RoomDef } from '../src/content/types';
import type { TraitId } from '../src/content/types';
import { addPatient, patientsOf } from './p4';
import type { Staff } from '../src/sim/types';
import { World } from '../src/sim/world';
import { FIX_CONTENT, build, fixLevel, hireCustom } from './fixtures';
import { mustApply, run } from './scenario';

/** Fixture content plus a training room (teacher + two student desks) for the phase 4 wave 2 tests. */
const desk: ObjectDef = { id: 'training_desk', name: 'Training Desk', w: 1, h: 1, cost: 0, blocks: true, corridor: false, use: { dx: 0, dy: 1 }, color: '#888888', height: 10 };
const training: RoomDef = {
  id: 'training',
  name: 'Training Room',
  category: 'facility',
  minW: 5,
  minH: 5,
  cost: 1500,
  floor: '#cccccc',
  staff: [{ role: 'doctor' }],
  objects: [
    { def: 'desk', count: 1 },
    { def: 'training_desk', count: 2 },
  ],
  capacity: 2,
  visitTicks: 300,
  fee: 0,
};

export const P5: Content = {
  ...FIX_CONTENT,
  rooms: { ...FIX_CONTENT.rooms, training, restroom: FIX_CONTENT.rooms.restroom, mach: FIX_CONTENT.rooms.mach },
  objects: { ...FIX_CONTENT.objects, training_desk: desk },
};

export const ALL_ROOMS = ['consulting', 'scan', 'blood', 'pharm', 'op', 'duo', 'psych', 'lab', 'lounge', 'training', 'restroom', 'mach'];

export function lvl5(over: Partial<LevelDef> = {}): LevelDef {
  return fixLevel({ rooms: ALL_ROOMS, illnesses: ['flu', 'jam'], ...over });
}

export function world5(over: Partial<LevelDef> = {}, seed = 7): World {
  return new World(lvl5(over), P5, seed);
}

export function staffById(w: World, id: number): Staff {
  const s = w.getPerson(id);
  if (!s || s.kind !== 'staff') throw new Error('no staff ' + id);
  return s;
}

/** A research lab (4x4 at x) with a researcher of the given ability. Returns the researcher's id. */
export function labWorld(over: Partial<LevelDef> = {}, ability = 0.5, seed = 7): { w: World; id: number } {
  const w = world5(over, seed);
  build(w, 'lab', 5);
  const id = hireCustom(w, 'doctor', { skills: ['researcher'], ability });
  run(w, 400);
  return { w, id };
}

/** Training room at x=5 (5x5) with a teacher; returns the teacher id. */
export function trainWorld(teacher: { ability?: number; skills?: ('surgeon' | 'psychiatrist' | 'researcher')[] } = {}, seed = 7): { w: World; teacher: number } {
  const w = world5({}, seed);
  build(w, 'training', 5, 5, 5);
  const t = hireCustom(w, 'doctor', { ability: teacher.ability ?? 0.5, skills: teacher.skills ?? [] });
  run(w, 400);
  return { w, teacher: t };
}

export function setTraits(s: Staff, ...t: TraitId[]): void {
  s.traits = t;
}

/** A reception desk, consulting room and pharmacy, staffed, plus the usual helpers. Returns ids. */
export function flowWorld(opts: { seed?: number; content?: Content; level?: Partial<LevelDef>; nurses?: number; lounge?: boolean } = {}): { w: World; doc: number; nurse: number } {
  const w = new World(lvl5({ illnesses: ['flu'], ...(opts.level ?? {}) }), opts.content ?? P5, opts.seed ?? 11);
  mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 12 });
  mustApply(w, { type: 'placeObject', def: 'bench', x: 14, y: 12 });
  build(w, 'consulting', 5);
  build(w, 'pharm', 9);
  if (opts.lounge) build(w, 'lounge', 13);
  hireCustom(w, 'receptionist');
  const doc = hireCustom(w, 'doctor');
  let nurse = hireCustom(w, 'nurse');
  for (let i = 1; i < (opts.nurses ?? 1); i++) nurse = hireCustom(w, 'nurse');
  run(w, 300);
  return { w, doc, nurse };
}

export { addPatient, patientsOf };

/** P5 content where consulting and pharm take forever per visit, so lines stay put. */
export const P5_SLOW: Content = {
  ...P5,
  rooms: {
    ...P5.rooms,
    consulting: { ...P5.rooms.consulting, visitTicks: 100000 },
    pharm: { ...P5.rooms.pharm, visitTicks: 100000 },
  },
};

/** A staffed consulting room whose first patient never finishes, `n` patients lined up, optionally a free (idle) nurse. */
export function epiWorld(opts: { n?: number; nurse?: boolean; seed?: number; level?: Partial<LevelDef> } = {}): World {
  const w = new World(lvl5({ illnesses: ['flu'], ...(opts.level ?? {}) }), P5_SLOW, opts.seed ?? 3);
  mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 12 });
  mustApply(w, { type: 'placeObject', def: 'bench', x: 14, y: 12 });
  build(w, 'consulting', 5);
  hireCustom(w, 'receptionist');
  hireCustom(w, 'doctor');
  if (opts.nurse) hireCustom(w, 'nurse');
  if (opts.n === 0) w.nextArrival = 1e9;
  run(w, 300);
  for (let i = 0; i < (opts.n ?? 6); i++) {
    const p = addPatient(w);
    p.thirst = 0;
    p.bladder = 0;
  }
  run(w, 500);
  for (const p of patientsOf(w)) {
    p.thirst = 0;
    p.bladder = 0;
    p.happiness = 1;
  }
  return w;
}
