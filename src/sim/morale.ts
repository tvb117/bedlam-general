import { clamp, notice, spend } from './economy';
import { DIRS } from './grid';
import { fairSalary, traitProduct } from './candidates';
import { releaseTask } from './handyman';
import { discomfort, heatAt } from './heat';
import { dirtiness, sweepTile } from './litter';
import { halt } from './movement';
import { getStaff, unassign } from './staff';
import { prestigeMorale } from './prestige';
import {
  BONUS_COOLDOWN,
  BONUS_COST,
  BONUS_MORALE,
  MORALE_BASE,
  MORALE_COLD,
  MORALE_DIRT,
  MORALE_FATIGUE,
  MORALE_FOLLOW,
  MORALE_PAY_CAP,
  MORALE_PAY_COST,
  MORALE_PAY_OK,
  MORALE_QUEUE_CAP,
  MORALE_QUEUE_COST,
  MORALE_QUEUE_FREE,
  RAISE_BELOW,
  RAISE_COOLDOWN,
  RAISE_DEADLINE,
  RAISE_FORGIVE,
  RAISE_MORALE,
  RAISE_SUSTAIN,
  RAISE_FORGET,
  RAISE_GAP,
  RAISE_GAP_SPREAD,
  RAISE_GRUDGE,
  RAISE_GRUDGE_CAP,
  RAISE_GRUDGE_DECAY,
  RAISE_MIN_SINCE,
  RAISE_REASK,
  RAISE_REFUSE_MORALE,
  SALARY_MAX,
  SALARY_MIN,
  SENIORITY_CAP,
  SENIORITY_PER_YEAR,
  TIDY_P,
  YEAR_TICKS,
} from './tuning';
import type { CommandResult, Staff } from './types';
import { hasTrait, moraleOf, traitMul, traitSum } from './work';
import type { World } from './world';

const OK: CommandResult = { ok: true };
const fail = (reason: string): CommandResult => ({ ok: false, reason });

/** What this member of staff would call a fair salary for their ability right now. */
export function expectedSalary(s: Staff, tick?: number): number {
  const years = tick !== undefined && s.hiredAt !== undefined ? Math.max(0, tick - s.hiredAt) / YEAR_TICKS : 0;
  const seniority = 1 + Math.min(SENIORITY_CAP, SENIORITY_PER_YEAR * years);
  return Math.round((fairSalary(s.role, s.ability) * traitProduct(s.traits, 'salary') * seniority) / 10) * 10;
}

/** How far above their salary expected pay must climb before this person asks for a raise (a personal, fixed 10-17%). */
export function raiseGap(s: Staff): number {
  return RAISE_GAP + RAISE_GAP_SPREAD * ((Math.imul(s.id, 2654435761) >>> 0) % 1000) / 1000;
}

/** Where morale is heading: the sum of what bothers or pleases them. */
export function moraleTarget(world: World, s: Staff, dirt = dirtiness(world)): number {
  let t = MORALE_BASE + traitSum(s, 'morale');
  t -= MORALE_FATIGUE * s.fatigue;
  t -= MORALE_COLD * discomfort(heatAt(world, s.x, s.y));
  let waiting = 0;
  if (s.roomId) waiting = world.rooms.get(s.roomId)?.queue.length ?? 0;
  else if (s.objectId) waiting = world.objects.get(s.objectId)?.queue?.length ?? 0;
  if (waiting > MORALE_QUEUE_FREE) t -= Math.min(MORALE_QUEUE_CAP, (waiting - MORALE_QUEUE_FREE) * MORALE_QUEUE_COST);
  const fair = expectedSalary(s, world.tick);
  const ratio = fair > 0 ? s.salary / fair : 1;
  if (ratio < MORALE_PAY_OK) t -= Math.min(MORALE_PAY_CAP, (MORALE_PAY_OK - ratio) * MORALE_PAY_COST);
  else if (ratio > 1.15) t += Math.min(0.1, (ratio - 1.15) * 0.5);
  t -= MORALE_DIRT * dirt;
  t += prestigeMorale(world, s);
  t -= s.grudge ?? 0;
  if (s.state === 'resting') t += 0.04;
  if (s.trainRoom) t += 0.05;
  return clamp(t, 0, 1);
}

/** A member of staff walks out of the hospital. */
export function walkOut(world: World, s: Staff, reason: 'raise'): void {
  unassign(world, s);
  releaseTask(world, s);
  s.raise = undefined;
  s.leaving = true;
  s.state = 'idle';
  halt(s);
  s.wait = 0;
  s.stuck = 0;
  world.year.walkouts++;
  world.events.push({ type: 'staffQuit', staffId: s.id, name: s.name, reason });
  notice(world, 'quit:' + s.id, s.name + ' has quit and is walking out', 0);
}

function sweepNear(world: World, s: Staff): void {
  if (world.litter.size === 0) return;
  const g = world.grid;
  const tiles = [g.idx(s.x, s.y)];
  for (const d of DIRS) {
    const nx = s.x + d.dx;
    const ny = s.y + d.dy;
    if (g.inBounds(nx, ny)) tiles.push(g.idx(nx, ny));
  }
  for (const t of tiles) {
    if (world.litter.has(t)) {
      sweepTile(world, t);
      return;
    }
  }
}

/** Has their expected pay run far enough ahead of their salary, and has it been long enough since they were hired or last asked? */
function wantsRaise(world: World, s: Staff): boolean {
  const since = world.tick - (s.raiseAt ?? s.hiredAt ?? world.tick);
  if (since < ((s.refusals ?? 0) > 0 ? RAISE_REASK : RAISE_MIN_SINCE)) return false;
  return expectedSalary(s, world.tick) >= s.salary * (1 + raiseGap(s));
}

function ask(world: World, p: Staff, to: number, reason: 'morale' | 'expectation'): void {
  const amount = Math.max(20, to - p.salary);
  p.raise = { amount, to: p.salary + amount, deadline: world.tick + RAISE_DEADLINE, reason };
  p.raiseAt = world.tick;
  world.events.push({ type: 'raiseRequested', staffId: p.id, amount, to: p.raise.to, deadline: p.raise.deadline, reason });
  notice(world, 'raise:' + p.id, p.name + ' wants $' + amount + ' more a month', 0);
}

/** A pay demand was refused or ignored: they sulk (morale and grudge), and a second time they quit. */
function takeRefusal(world: World, s: Staff): void {
  s.refusals = (s.refusals ?? 0) + 1;
  s.refusedAt = world.tick;
  s.grudge = Math.min(RAISE_GRUDGE_CAP, (s.grudge ?? 0) + RAISE_GRUDGE);
  s.morale = clamp(moraleOf(s) - RAISE_REFUSE_MORALE, 0, 1);
  if (s.refusals >= 2) walkOut(world, s, 'raise');
  else notice(world, 'sulk:' + s.id, s.name + ' is upset about the pay and will not forget it soon', 600);
}

function lapseExpectation(world: World, s: Staff): void {
  const refused = !!s.raise?.refused;
  s.raise = undefined;
  if (!refused) takeRefusal(world, s);
}

/** Every MORALE_EVERY ticks: morale drifts to its target, raise demands appear, expire or end in a walk-out. */
export function stepMorale(world: World): void {
  const dirt = dirtiness(world);
  const tick = world.tick;
  for (const p of [...world.people]) {
    if (p.kind !== 'staff' || p.leaving) continue;
    p.morale = clamp(moraleOf(p) + (moraleTarget(world, p, dirt) - moraleOf(p)) * MORALE_FOLLOW, 0, 1);
    if (hasTrait(p, 'tidy') && p.role !== 'handyman' && world.rng.next() < TIDY_P) sweepNear(world, p);
    const m = p.morale;
    if (m < RAISE_BELOW) {
      if (p.lowSince === undefined) p.lowSince = tick;
    } else if (m > RAISE_BELOW + 0.05) p.lowSince = undefined;
    if (p.grudge) p.grudge = Math.max(0, p.grudge - RAISE_GRUDGE_DECAY);
    if (p.refusedAt !== undefined && tick - p.refusedAt > RAISE_FORGET) {
      p.refusals = 0;
      p.refusedAt = undefined;
    }
    if (p.raise) {
      if (p.raise.reason === 'expectation') {
        // Asked because the pay has fallen behind, not because of a bad mood: a good mood does not make it go away.
        if (tick >= p.raise.deadline) lapseExpectation(world, p);
      } else if (m > RAISE_FORGIVE) {
        p.raise = undefined;
        p.lowSince = undefined;
        notice(world, 'cheer:' + p.id, p.name + ' has cheered up and dropped the pay demand', 600);
      } else if (tick >= p.raise.deadline) walkOut(world, p, 'raise');
    } else if (p.lowSince !== undefined && tick - p.lowSince >= RAISE_SUSTAIN && (p.raiseAt === undefined || tick - p.raiseAt >= RAISE_COOLDOWN)) {
      const to = Math.max(expectedSalary(p, tick), Math.round((p.salary * 1.1) / 10) * 10);
      ask(world, p, to, 'morale');
    } else if (wantsRaise(world, p)) {
      ask(world, p, Math.max(expectedSalary(p, tick), p.salary + 20), 'expectation');
    }
  }
}

// ---- commands -------------------------------------------------------------------------

function staffOrFail(world: World, id: number): Staff | CommandResult {
  const s = getStaff(world, id);
  if (!s) return fail('No such member of staff');
  if (s.leaving) return fail('Already leaving');
  return s;
}
const isFail = (v: Staff | CommandResult): v is CommandResult => 'ok' in v;

export function giveRaise(world: World, staffId: number): CommandResult {
  const s = staffOrFail(world, staffId);
  if (isFail(s)) return s;
  if (!s.raise) return fail('No raise has been asked for');
  s.salary = s.raise.to;
  s.raise = undefined;
  s.lowSince = undefined;
  s.refusals = 0;
  s.grudge = (s.grudge ?? 0) / 2;
  s.morale = clamp(moraleOf(s) + RAISE_MORALE, 0, 1);
  return OK;
}

export function refuseRaise(world: World, staffId: number): CommandResult {
  const s = staffOrFail(world, staffId);
  if (isFail(s)) return s;
  if (!s.raise) return fail('No raise has been asked for');
  if (s.raise.refused) return fail('Already refused');
  s.raise.refused = true;
  if (s.raise.reason === 'expectation') takeRefusal(world, s);
  return OK;
}

export function setSalary(world: World, staffId: number, salary: number): CommandResult {
  const s = staffOrFail(world, staffId);
  if (isFail(s)) return s;
  if (!Number.isFinite(salary) || salary < SALARY_MIN || salary > SALARY_MAX) return fail('Salary must be between $' + SALARY_MIN + ' and $' + SALARY_MAX);
  salary = Math.round(salary / 10) * 10;
  s.salary = salary;
  if (s.raise && salary >= s.raise.to) {
    s.raise = undefined;
    s.lowSince = undefined;
    s.morale = clamp(moraleOf(s) + RAISE_MORALE, 0, 1);
  }
  return OK;
}

export function payBonus(world: World, staffId: number): CommandResult {
  const s = staffOrFail(world, staffId);
  if (isFail(s)) return s;
  if (s.bonusAt !== undefined && world.tick - s.bonusAt < BONUS_COOLDOWN) return fail('They had a bonus recently');
  if (world.money < BONUS_COST) return fail('Not enough money');
  spend(world, BONUS_COST);
  s.bonusAt = world.tick;
  s.morale = clamp(moraleOf(s) + BONUS_MORALE, 0, 1);
  return OK;
}

/** Ability gained from doing the job, with the trait multiplier, up to `cap`. */
export function growAbility(s: Staff, amount: number, cap: number): void {
  if (s.ability >= cap) return;
  s.ability = Math.min(cap, s.ability + amount * traitMul(s, 'learn'));
}
