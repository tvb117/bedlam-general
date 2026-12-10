import { TRAIT_DEFS } from '../content/traits';
import type { TraitDef } from '../content/types';
import { DAY_TICKS, LOW_FACTOR_BASE, LOW_FACTOR_SLOPE, MORALE_SLOW_BELOW, MORALE_START } from './tuning';
import type { Staff } from './types';
import type { World } from './world';

/** Small helpers about how well someone works. No dependencies on the rest of the sim, so staff.ts can use them. */

export function moraleOf(s: Staff): number {
  return s.morale ?? MORALE_START;
}

/** 1 while morale is fine, falling to LOW_FACTOR_BASE at zero morale. */
export function moraleFactor(s: Staff): number {
  const m = moraleOf(s);
  return m >= MORALE_SLOW_BELOW ? 1 : LOW_FACTOR_BASE + LOW_FACTOR_SLOPE * m;
}

function def(t: string): TraitDef | undefined {
  return (TRAIT_DEFS as Record<string, TraitDef | undefined>)[t];
}

export function hasTrait(s: Staff, id: string): boolean {
  return !!s.traits && s.traits.includes(id as never);
}

/** Sum of an additive trait effect. */
export function traitSum(s: Staff, key: 'patientMood' | 'morale' | 'cure'): number {
  let v = 0;
  for (const t of s.traits ?? []) v += def(t)?.[key] ?? 0;
  return v;
}

/** Product of a multiplicative trait effect. */
export function traitMul(s: Staff, key: 'fatigue' | 'speed' | 'learn' | 'wear' | 'salary'): number {
  let v = 1;
  for (const t of s.traits ?? []) v *= def(t)?.[key] ?? 1;
  return v;
}

/** Trait speed including the time-of-day traits. */
export function traitSpeed(world: World, s: Staff): number {
  if (!s.traits || s.traits.length === 0) return 1;
  let v = traitMul(s, 'speed');
  const afternoon = world.tick % DAY_TICKS >= DAY_TICKS / 2;
  for (const t of s.traits) {
    const d = def(t);
    if (!d) continue;
    v *= (afternoon ? d.afternoon : d.morning) ?? 1;
  }
  return v;
}

/** Multiplier on a member of staff's effective ability right now: low morale slows them, some traits speed or slow them. */
export function workFactor(world: World, s: Staff): number {
  return moraleFactor(s) * traitSpeed(world, s);
}
