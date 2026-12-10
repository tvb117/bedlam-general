import { refreshCandidates } from './candidates';
import { REP_GAIN_SLOPE, REP_MAX } from './tuning';
import type { Person } from './types';
import { monthClose, yearClose } from './finance';
import type { World } from './world';

export const NOTICE_COOLDOWN = 2000;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Income from a patient: adds to money and the month figures and floats a "+$" at the patient. */
export function charge(world: World, p: Person, amount: number): void {
  if (amount <= 0) return;
  world.money += amount;
  world.stats.monthIncome += amount;
  world.events.push({ type: 'money', amount, x: p.x, y: p.y });
}

/** Spending (building, buying). */
export function spend(world: World, amount: number): void {
  world.money -= amount;
  world.stats.monthExpenses += amount;
}

/** Money back (demolition, selling). */
export function refund(world: World, amount: number): void {
  world.money += amount;
  world.stats.monthExpenses = Math.max(0, world.stats.monthExpenses - amount);
}

/** Counts a finished patient in this year's and this month's tallies. */
export function tally(world: World, kind: 'cured' | 'died' | 'gaveUp' | 'sentHome'): void {
  world.year[kind]++;
  if (kind === 'cured') world.year.mCured++;
  else if (kind === 'died') world.year.mDied++;
}

/**
 * Reputation gains have diminishing returns: they are scaled by REP_GAIN_SLOPE * (1 - rep / REP_MAX)^2, which is 1 at the
 * starting 500, about 0.36 at 700 and 0.04 at 900, and falls to nothing at the cap, so only a hospital that almost never loses a patient creeps towards 1000.
 * Losses are not scaled. Good-but-imperfect play settles where the average gain per patient balances the average loss.
 */
export function repGainFactor(rep: number): number {
  const left = Math.max(0, 1 - rep / REP_MAX);
  return REP_GAIN_SLOPE * left * left;
}

/** Patients whose visit is over, one way or another (sent-home patients count: they were not cured). */
export function finishedPatients(t: { cured: number; died: number; gaveUp: number; sentHome: number }): number {
  return t.cured + t.died + t.gaveUp + t.sentHome;
}

/** The one definition of "cure rate" (0..1) shared by the level goal and the year report: cured / finished. */
export function cureRate(t: { cured: number; died: number; gaveUp: number; sentHome: number }): number {
  const n = finishedPatients(t);
  return n > 0 ? t.cured / n : 0;
}

export function addReputation(world: World, delta: number): void {
  const rep = world.stats.reputation;
  const d = delta > 0 ? delta * repGainFactor(rep) : delta;
  world.stats.reputation = clamp(rep + d, 0, REP_MAX);
}

/** Pushes a notice event, at most once per `cooldown` ticks for the same key. */
export function notice(world: World, key: string, text: string, cooldown = NOTICE_COOLDOWN): void {
  const last = world.noticeAt[key];
  if (last !== undefined && world.tick - last < cooldown) return;
  world.noticeAt[key] = world.tick;
  world.events.push({ type: 'notice', text });
}

/** Pays every salary, rolls the month figures over and refreshes the candidate pool. */
export function monthEnd(world: World): void {
  let total = 0;
  for (const p of world.people) if (p.kind === 'staff' && !p.leaving) total += p.salary;
  // Running costs of objects (radiators).
  let upkeep = 0;
  for (const o of world.objects.values()) upkeep += world.content.objects[o.def]?.upkeep ?? 0;
  if (upkeep > 0) {
    world.money -= upkeep;
    world.stats.monthExpenses += upkeep;
  }
  if (total > 0) {
    world.money -= total;
    world.stats.monthExpenses += total;
    world.events.push({ type: 'notice', text: 'Month end: $' + total + ' paid in salaries' });
  }
  monthClose(world);
  world.stats.lastMonthIncome = world.stats.monthIncome;
  world.stats.lastMonthExpenses = world.stats.monthExpenses;
  world.stats.monthIncome = 0;
  world.stats.monthExpenses = 0;
  yearClose(world);
  refreshCandidates(world);
}
