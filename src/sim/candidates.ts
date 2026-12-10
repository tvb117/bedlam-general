import type { DoctorSkill, StaffRole, TraitId } from '../content/types';
import { TRAIT_DEFS, TRAIT_IDS } from '../content/traits';
import type { StaffCandidate } from './types';
import type { World } from './world';

export const HIRE_ROLES: readonly StaffRole[] = ['doctor', 'nurse', 'receptionist', 'handyman'];
export const CANDIDATES_PER_ROLE = 3;

/** Monthly pay for an average (0.5 ability) member of staff; actual pay scales with ability. */
export const BASE_SALARY: Record<StaffRole, number> = {
  doctor: 1100,
  nurse: 650,
  receptionist: 450,
  handyman: 250,
};

const FIRST = [
  'Ansel', 'Brisa', 'Corvin', 'Dalia', 'Emeric', 'Fenna', 'Garrick', 'Hollis', 'Isolde', 'Jory',
  'Kestrel', 'Lunetta', 'Marlo', 'Nerys', 'Orrin', 'Petra', 'Quill', 'Rhoswen', 'Soren', 'Tamsin',
  'Ulric', 'Vesna', 'Wystan', 'Yara', 'Zeb', 'Alba', 'Bram', 'Clove', 'Doran', 'Elspeth',
];
const LAST = [
  'Ashgrove', 'Brindle', 'Cobbett', 'Dunmore', 'Eldritch', 'Fairweather', 'Gallowglass', 'Hartnoll',
  'Ironside', 'Juniper', 'Kettleby', 'Lockhart', 'Marrow', 'Nettlefold', 'Oakhurst', 'Pennywhistle',
  'Quillfeather', 'Redmayne', 'Stonebridge', 'Thistlewood', 'Underhill', 'Voss', 'Whitlock', 'Yarrow',
];
const SKILLS: DoctorSkill[] = ['surgeon', 'psychiatrist', 'researcher'];

/** The pay an average member of staff of this role and ability expects (before trait modifiers). */
export function fairSalary(role: StaffRole, ability: number): number {
  return Math.round((BASE_SALARY[role] * (0.6 + 0.9 * ability)) / 10) * 10;
}

/** Product of one trait effect over a list of traits (1 when none has it). */
export function traitProduct(traits: readonly TraitId[] | undefined, key: 'fatigue' | 'speed' | 'learn' | 'wear' | 'salary'): number {
  let m = 1;
  for (const t of traits ?? []) m *= TRAIT_DEFS[t]?.[key] ?? 1;
  return m;
}

/** 0 to 2 traits (40% none, 40% one, 20% two), never two from the same group. */
function rollTraits(world: World): TraitId[] {
  const rng = world.rng;
  const r = rng.next();
  const n = r < 0.4 ? 0 : r < 0.8 ? 1 : 2;
  const out: TraitId[] = [];
  for (let tries = 0; out.length < n && tries < 12; tries++) {
    const t = rng.pick(TRAIT_IDS);
    if (out.some((o) => o === t || TRAIT_DEFS[o].group === TRAIT_DEFS[t].group)) continue;
    out.push(t);
  }
  return out;
}

export function generateCandidate(world: World, role: StaffRole): StaffCandidate {
  const rng = world.rng;
  const name = rng.pick(FIRST) + ' ' + rng.pick(LAST);
  const ability = Math.round(((rng.next() + rng.next()) / 2) * 100) / 100;
  const skills: DoctorSkill[] = [];
  if (role === 'doctor') {
    for (const s of SKILLS) if (rng.next() < 0.2) skills.push(s);
  }
  const traits = rollTraits(world);
  const salary = Math.round((fairSalary(role, ability) * traitProduct(traits, 'salary')) / 10) * 10;
  return { id: world.nextCandidateId++, role, name, ability, skills, salary, look: rng.int(1 << 16), traits };
}

/** Doctor skills that some room the level allows needs, in a fixed order. */
export function requiredSkills(world: World): DoctorSkill[] {
  const need = new Set<DoctorSkill>();
  for (const id of world.level.rooms) {
    for (const r of world.content.rooms[id]?.staff ?? []) if (r.skill) need.add(r.skill);
  }
  return SKILLS.filter((s) => need.has(s));
}

/** Makes sure the pool holds at least one doctor for every skill the level's rooms need. */
function ensureSkills(world: World): void {
  for (const skill of requiredSkills(world)) {
    if (world.candidates.some((c) => c.role === 'doctor' && c.skills.includes(skill))) continue;
    const c = generateCandidate(world, 'doctor');
    if (!c.skills.includes(skill)) c.skills.push(skill);
    const wanted = requiredSkills(world);
    // Replace a doctor with nothing the level needs, so the pool stays at about three per role.
    const spare = world.candidates.filter((k) => k.role === 'doctor' && !k.skills.some((s) => wanted.includes(s)));
    if (spare.length > 0 && world.candidates.filter((k) => k.role === 'doctor').length >= CANDIDATES_PER_ROLE) {
      const gone = spare[spare.length - 1].id;
      world.candidates = world.candidates.filter((k) => k.id !== gone);
    }
    world.candidates.push(c);
  }
}

/** Tops every role up to three candidates, and guarantees a doctor for each skill the level needs. */
export function refillCandidates(world: World): void {
  for (const role of HIRE_ROLES) {
    let n = world.candidates.filter((c) => c.role === role).length;
    while (n < CANDIDATES_PER_ROLE) {
      world.candidates.push(generateCandidate(world, role));
      n++;
    }
  }
  ensureSkills(world);
}

/** Monthly: one candidate per role moves on and is replaced. */
export function refreshCandidates(world: World): void {
  for (const role of HIRE_ROLES) {
    const ids = world.candidates.filter((c) => c.role === role).map((c) => c.id);
    if (ids.length > 0) {
      const gone = world.rng.pick(ids);
      world.candidates = world.candidates.filter((c) => c.id !== gone);
    }
  }
  refillCandidates(world);
}
