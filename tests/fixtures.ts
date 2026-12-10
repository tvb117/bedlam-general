import type { Content, IllnessDef, LevelDef, ObjectDef, RoomDef } from '../src/content/types';
import type { DoctorSkill, StaffRole } from '../src/content/types';
import type { StaffCandidate } from '../src/sim/types';
import { World } from '../src/sim/world';
import { mustApply } from './scenario';

/**
 * Small self-contained content set for phase 3 tests, so they do not depend on the shipped content.
 * Rooms: consulting (doctor), scan (nurse, diagnosis), pharm (nurse, cure), op (surgeon + nurse),
 * duo (doctor + surgeon), psych (psychiatrist), lab (researcher, facility), lounge.
 */
const obj = (o: Partial<ObjectDef> & { id: string }): ObjectDef => ({
  name: o.id,
  w: 1,
  h: 1,
  cost: 0,
  blocks: true,
  corridor: false,
  color: '#888888',
  height: 10,
  ...o,
});

const objects: ObjectDef[] = [
  obj({ id: 'reception_desk', w: 2, cost: 300, corridor: true, use: { dx: 0, dy: 1 }, staff: { dx: 0, dy: -1 }, mannedBy: 'receptionist' }),
  obj({ id: 'bench', cost: 40, blocks: false, corridor: true, use: { dx: 0, dy: 0 } }),
  obj({ id: 'desk', w: 2, use: { dx: 0, dy: 1 }, staff: { dx: 1, dy: -1 } }),
  obj({ id: 'cabinet' }),
  obj({ id: 'counter', w: 2, use: { dx: 0, dy: 1 }, staff: { dx: 0, dy: -1 } }),
  obj({ id: 'table', w: 2, use: { dx: 0, dy: 1 }, staff: { dx: 1, dy: -1 } }),
  obj({ id: 'tray' }),
  obj({ id: 'bench_lab' }),
  obj({ id: 'sofa', blocks: false, use: { dx: 0, dy: 0 } }),
  // Needs, upkeep and wear (phase 4).
  obj({ id: 'drinks_machine', name: 'Drinks Machine', cost: 150, corridor: true, use: { dx: 0, dy: 1 }, machine: { uses: 10 }, replaceCost: 150 }),
  obj({ id: 'radiator', name: 'Radiator', cost: 60, corridor: true, upkeep: 12 }),
  obj({ id: 'litter_bin', name: 'Litter Bin', cost: 20, corridor: true }),
  obj({ id: 'cubicle', blocks: false, use: { dx: 0, dy: 0 } }),
  obj({ id: 'washbasin' }),
  obj({ id: 'rig', name: 'Rig', w: 2, use: { dx: 0, dy: 1 }, staff: { dx: 1, dy: -1 }, machine: { uses: 4 }, replaceCost: 700 }),
];

const room = (r: Partial<RoomDef> & { id: string; objects: RoomDef['objects'] }): RoomDef => ({
  name: r.id,
  category: 'treatment',
  minW: 4,
  minH: 4,
  cost: 1000,
  floor: '#cccccc',
  capacity: 1,
  visitTicks: 60,
  fee: 0,
  ...r,
});

const rooms: RoomDef[] = [
  room({ id: 'consulting', name: 'Consulting Room', category: 'diagnosis', cost: 2000, fee: 100, staff: [{ role: 'doctor' }], objects: [{ def: 'desk', count: 1 }, { def: 'cabinet', count: 1 }] }),
  room({ id: 'scan', name: 'Scanner Room', category: 'diagnosis', cost: 3000, fee: 150, staff: [{ role: 'nurse' }], objects: [{ def: 'counter', count: 1 }, { def: 'cabinet', count: 1 }] }),
  room({ id: 'blood', name: 'Blood Lab', category: 'diagnosis', cost: 3000, fee: 150, staff: [{ role: 'nurse' }], objects: [{ def: 'counter', count: 1 }] }),
  room({ id: 'pharm', name: 'Pharmacy', cost: 1500, staff: [{ role: 'nurse' }], objects: [{ def: 'counter', count: 1 }, { def: 'cabinet', count: 1 }] }),
  room({
    id: 'op',
    name: 'Operating Theatre',
    category: 'clinic',
    minW: 6,
    minH: 6,
    cost: 5000,
    staff: [{ role: 'doctor', skill: 'surgeon' }, { role: 'nurse' }],
    // One object with a staff tile: the nurse has to stand on a free tile near it.
    objects: [{ def: 'table', count: 1 }, { def: 'tray', count: 2 }],
  }),
  room({ id: 'duo', name: 'Duo Clinic', category: 'clinic', minW: 6, minH: 6, cost: 4000, staff: [{ role: 'doctor' }, { role: 'doctor', skill: 'surgeon' }], objects: [{ def: 'table', count: 1 }, { def: 'desk', count: 1 }] }),
  room({ id: 'psych', name: 'Psychiatry Room', category: 'clinic', cost: 4000, staff: [{ role: 'doctor', skill: 'psychiatrist' }], objects: [{ def: 'desk', count: 1 }] }),
  room({ id: 'lab', name: 'Research Lab', category: 'facility', cost: 4000, staff: [{ role: 'doctor', skill: 'researcher' }], objects: [{ def: 'desk', count: 1 }, { def: 'cabinet', count: 1 }] }),
  room({ id: 'restroom', name: 'Restrooms', category: 'facility', minW: 4, minH: 3, cost: 1000, capacity: 2, objects: [{ def: 'cubicle', count: 2 }, { def: 'washbasin', count: 1 }] }),
  room({ id: 'mach', name: 'Machine Room', cost: 1500, staff: [{ role: 'nurse' }], objects: [{ def: 'rig', count: 1 }] }),
  room({ id: 'lounge', name: 'Lounge', category: 'facility', cost: 1000, objects: [{ def: 'sofa', count: 2 }] }),
];

const ill = (i: Partial<IllnessDef> & { id: string; diagnosis: string[]; cure: string }): IllnessDef => ({
  name: i.id,
  description: '',
  fee: 300,
  severity: 0.05,
  difficulty: 0.2,
  frequency: 1,
  ...i,
});

const illnesses: IllnessDef[] = [
  ill({ id: 'flu', diagnosis: ['consulting'], cure: 'pharm', frequency: 9 }),
  ill({ id: 'bone', diagnosis: ['consulting'], cure: 'op', frequency: 1 }),
  ill({ id: 'jam', diagnosis: [], cure: 'mach', frequency: 1 }),
  ill({ id: 'multi', diagnosis: ['consulting', 'scan', 'blood'], cure: 'pharm', difficulty: 0.95 }),
];

export const FIX_CONTENT: Content = {
  rooms: Object.fromEntries(rooms.map((r) => [r.id, r])),
  objects: Object.fromEntries(objects.map((o) => [o.id, o])),
  illnesses: Object.fromEntries(illnesses.map((i) => [i.id, i])),
};

export const FIX_LEVEL: LevelDef = {
  id: 'fixture',
  name: 'Fixture',
  width: 40,
  height: 30,
  plots: [
    { id: 1, x: 5, y: 5, w: 12, h: 10, price: 0, owned: true },
    { id: 2, x: 17, y: 5, w: 6, h: 10, price: 5000, owned: false },
    { id: 3, x: 23, y: 5, w: 5, h: 10, price: 1000, owned: false },
    { id: 4, x: 5, y: 20, w: 5, h: 5, price: 500, owned: false },
  ],
  entrance: { x: 10, y: 14, side: 's' },
  startMoney: 40000,
  goals: [{ kind: 'money', target: 50000, star2: 60000, star3: 80000 }],
  lose: { minMoney: -5000, minReputation: 100, maxDeaths: 5 },
  briefing: 'Fixture level.',
  rooms: ['consulting', 'scan', 'blood', 'pharm', 'op', 'duo', 'psych', 'lab', 'lounge'],
  illnesses: ['flu', 'bone', 'multi'],
  arrivalRate: 1,
};

export function fixLevel(over: Partial<LevelDef> = {}): LevelDef {
  return { ...FIX_LEVEL, ...over };
}

export function fixWorld(over: Partial<LevelDef> = {}, seed = 1): World {
  return new World(fixLevel(over), FIX_CONTENT, seed);
}

/** Puts a custom candidate in the pool and hires them. Returns the new staff id. */
export function hireCustom(w: World, role: StaffRole, opts: { skills?: DoctorSkill[]; ability?: number } = {}): number {
  const c: StaffCandidate = {
    id: w.nextCandidateId++,
    role,
    name: 'Test ' + role,
    ability: opts.ability ?? 0.5,
    skills: opts.skills ?? [],
    salary: 800,
    look: 1,
  };
  w.candidates.push(c);
  mustApply(w, { type: 'hireStaff', candidateId: c.id });
  return w.people[w.people.length - 1].id;
}

/** Rooms in the top band of plot 1, doors facing the corridor at y=10 (rooms occupy y 5..9). */
export function build(w: World, def: string, x: number, w_ = 4, h = 4, y = 5): void {
  mustApply(w, { type: 'buildRoom', def, x, y, w: w_, h, door: { x: x + 1, y: y + h - 1, side: 's' } });
}

/** Stable string for comparing snapshots: JSON with sorted keys (undefined and -0 vanish like in a save). */
export function canon(v: unknown): string {
  return JSON.stringify(v, (_k, val) => {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      return Object.fromEntries(Object.keys(val).sort().map((k) => [k, (val as Record<string, unknown>)[k]]));
    }
    return val;
  });
}
