import type { TraitDef, TraitId } from './types';

/** Personality quirks for staff. Effects are deliberately modest. */
const list: TraitDef[] = [
  { id: 'iron_legs', name: 'Iron Legs', description: 'Hardly ever tires: fatigue builds 25% slower.', group: 'stamina', fatigue: 0.75 },
  { id: 'low_battery', name: 'Low Battery', description: 'Runs flat quickly: fatigue builds 35% faster.', group: 'stamina', fatigue: 1.35 },
  { id: 'brisk', name: 'Brisk', description: 'Gets through the work 10% faster.', group: 'pace', speed: 1.1 },
  { id: 'dawdler', name: 'Dawdler', description: 'Takes the scenic route through every task (8% slower) but asks for 10% less pay.', group: 'pace', speed: 0.92, salary: 0.9 },
  { id: 'sunny', name: 'Sunny Manner', description: 'Patients leave 0.05 happier after every visit.', group: 'mood', patientMood: 0.05 },
  { id: 'grumpy', name: 'Grumpy', description: 'Patients leave 0.05 less happy after every visit, but the work is done 5% faster.', group: 'mood', patientMood: -0.05, speed: 1.05 },
  { id: 'tidy', name: 'Tidy', description: 'Never leaves a mess and now and then sweeps up a bit of litter.', group: 'tidy', tidy: true },
  { id: 'quick_study', name: 'Quick Study', description: 'Learns 60% faster from work and from the Training Room.', group: 'learn', learn: 1.6 },
  { id: 'butterfingers', name: 'Butterfingers', description: 'Machines in their care wear 35% faster.', group: 'wear', wear: 1.35 },
  { id: 'frugal', name: 'Frugal', description: 'Asks for 15% less money.', group: 'pay', salary: 0.85 },
  { id: 'night_owl', name: 'Night Owl', description: 'Sluggish mornings (5% slower), sharp afternoons (8% faster).', group: 'pace2', morning: 0.95, afternoon: 1.08 },
  { id: 'steady', name: 'Steady Nerves', description: 'Hard to rattle: morale sits 0.08 higher.', group: 'nerves', morale: 0.08 },
  { id: 'perfectionist', name: 'Perfectionist', description: 'Works 8% slower but cures succeed 4% more often.', group: 'pace3', speed: 0.92, cure: 0.04 },
];

export const TRAIT_DEFS: Record<TraitId, TraitDef> = Object.fromEntries(list.map((t) => [t.id, t])) as Record<TraitId, TraitDef>;
export const TRAIT_IDS: TraitId[] = list.map((t) => t.id);
