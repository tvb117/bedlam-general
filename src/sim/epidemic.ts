import { facingTowards } from './furniture';
import { addReputation, notice, spend } from './economy';
import { endEvent, eventsBusy } from './events';
import { halt, moveToward } from './movement';
import { getPatient } from './patients';
import { unassign } from './staff';
import {
  EPI_CHECK,
  EPI_CLEAR_TICKS,
  EPI_COVER_TICKS,
  EPI_DECIDE_TICKS,
  EPI_DECLARE_REP,
  EPI_DETECT,
  EPI_EXPOSURE,
  EPI_FAIL_FINE,
  EPI_FAIL_REP,
  EPI_FINE,
  EPI_LEFT_MAX,
  EPI_MIN_PATIENTS,
  EPI_PAYOUT_BASE,
  EPI_PAYOUT_EACH,
  EPI_RANGE,
  EPI_SEED_WAIT,
  EPI_SPREAD_P,
  EPI_WIN_REP,
  VACCINE_COST,
  VACCINE_TICKS,
} from './tuning';
import type { CommandResult, Patient, Staff } from './types';
import type { World } from './world';

const OK: CommandResult = { ok: true };
const fail = (reason: string): CommandResult => ({ ok: false, reason });

/** Real patients (not the inspector). */
function patientsOf(world: World): Patient[] {
  const out: Patient[] = [];
  for (const p of world.people) if (p.kind === 'patient' && !p.inspector) out.push(p);
  return out;
}

const live = (p: Patient) => p.state !== 'leaving' && p.phase !== 'dead';
const waiting = (p: Patient) => live(p) && p.state !== 'inRoom';

/** Infected patients still in the hospital. */
export function infectedPatients(world: World): Patient[] {
  return patientsOf(world).filter((p) => p.contagious && live(p));
}

export function patientCountForEpidemic(world: World): number {
  return patientsOf(world).filter(live).length;
}

/** Enough going on for an outbreak to make sense? Used by the scheduler. */
export function epidemicPossible(world: World): boolean {
  return patientCountForEpidemic(world) >= EPI_MIN_PATIENTS;
}

/**
 * Starts an outbreak. The next arriving patient carries the strain; when `now` is set (forceEvent) an existing
 * waiting patient is infected straight away if there is one.
 */
export function startEpidemic(world: World, now = false): CommandResult {
  if (eventsBusy(world)) return fail('An event is already under way');
  world.activeEvent = { kind: 'epidemic', stage: 'seeding', until: world.tick + EPI_SEED_WAIT, leftInfected: 0, peak: 0, since: world.tick };
  if (now) {
    const carrier = patientsOf(world).find((p) => waiting(p) && !p.vaccinated);
    if (carrier) {
      carrier.contagious = true;
      world.activeEvent.stage = 'spreading';
      world.activeEvent.peak = 1;
    }
  }
  return OK;
}

/** Called for every patient the arrival scheduler creates. */
export function epidemicArrival(world: World, p: Patient): void {
  const a = world.activeEvent;
  if (!a || a.kind !== 'epidemic' || a.stage !== 'seeding') return;
  p.contagious = true;
  a.stage = 'spreading';
  a.peak = 1;
}

/** A patient left (gave up, died, sent home) still carrying the strain. */
export function epidemicGone(world: World, p: Patient): void {
  if (!p.contagious) return;
  const a = world.activeEvent;
  p.contagious = false;
  if (a && a.kind === 'epidemic' && a.stage !== 'seeding') a.leftInfected++;
}

function spread(world: World, infected: Patient[]): void {
  const pts = patientsOf(world).filter(waiting);
  for (const q of pts) {
    if (q.contagious || q.vaccinated) continue;
    let near = false;
    for (const c of infected) {
      if (c !== q && waiting(c) && Math.abs(c.x - q.x) + Math.abs(c.y - q.y) <= EPI_RANGE) {
        near = true;
        break;
      }
    }
    if (near) {
      q.exposure = (q.exposure ?? 0) + EPI_CHECK;
      if (q.exposure >= EPI_EXPOSURE && world.rng.next() < EPI_SPREAD_P) {
        q.contagious = true;
        q.exposure = 0;
      }
    } else if (q.exposure) q.exposure = Math.max(0, q.exposure - 2);
  }
}

export function declareEpidemic(world: World): CommandResult {
  const a = world.activeEvent;
  if (!a || a.kind !== 'epidemic' || a.stage !== 'detected') return fail('There is no outbreak to declare');
  spend(world, EPI_FINE);
  addReputation(world, EPI_DECLARE_REP);
  a.stage = 'declared';
  a.until = world.tick + EPI_CLEAR_TICKS * 6;
  for (const p of infectedPatients(world)) p.strainTimer = EPI_CLEAR_TICKS;
  notice(world, 'epi-declared', 'Outbreak declared: $' + EPI_FINE + ' fine. The infected will be treated at no extra cost', 0);
  return OK;
}

export function coverUpEpidemic(world: World): CommandResult {
  const a = world.activeEvent;
  if (!a || a.kind !== 'epidemic' || a.stage !== 'detected') return fail('There is no outbreak to cover up');
  startCoverUp(world);
  return OK;
}

function startCoverUp(world: World): void {
  const a = world.activeEvent;
  if (!a || a.kind !== 'epidemic') return;
  a.stage = 'coverUp';
  a.until = world.tick + EPI_COVER_TICKS;
  notice(world, 'epi-cover', 'An inspector is on the way. Cure or vaccinate every infected patient before they arrive', 0);
}

/** Every EPI_CHECK ticks. */
export function stepEpidemic(world: World): void {
  const a = world.activeEvent;
  if (!a || a.kind !== 'epidemic' || world.tick % EPI_CHECK !== 0) return;
  if (a.stage === 'seeding') {
    if (world.tick >= a.until) endEvent(world);
    return;
  }
  const infected = infectedPatients(world);
  a.peak = Math.max(a.peak, infected.length);
  if (a.stage === 'declared') {
    for (const p of infected) {
      p.strainTimer = (p.strainTimer ?? EPI_CLEAR_TICKS) - EPI_CHECK;
      if (p.strainTimer <= 0) {
        p.contagious = false;
        p.strainTimer = undefined;
      }
    }
    if (infectedPatients(world).length === 0 || world.tick >= a.until) {
      for (const p of infectedPatients(world)) p.contagious = false;
      finish(world, 'declared', 0);
    }
    return;
  }
  spread(world, infected);
  if (a.stage === 'spreading') {
    if (infected.length >= EPI_DETECT) {
      a.stage = 'detected';
      a.until = world.tick + EPI_DECIDE_TICKS;
      world.events.push({ type: 'epidemicDetected', infected: infected.length });
      world.events.push({ type: 'notice', text: infected.length + ' patients are carrying a nasty contagious strain. Declare the outbreak or cover it up?' });
    } else if (infected.length === 0) endEvent(world); // it fizzled out unnoticed
    return;
  }
  if (a.stage === 'detected') {
    if (world.tick >= a.until) startCoverUp(world);
    return;
  }
  // coverUp
  if (a.leftInfected > EPI_LEFT_MAX || (world.tick >= a.until && infected.length > 0)) {
    spend(world, EPI_FAIL_FINE);
    addReputation(world, EPI_FAIL_REP);
    for (const p of infected) p.contagious = false;
    finish(world, 'coverUpFailed', 0);
  } else if (infected.length === 0) {
    const payout = EPI_PAYOUT_BASE + EPI_PAYOUT_EACH * a.peak;
    world.money += payout;
    world.stats.monthIncome += payout;
    addReputation(world, EPI_WIN_REP);
    finish(world, 'coverUpSuccess', payout);
  }
}

function finish(world: World, outcome: 'declared' | 'coverUpSuccess' | 'coverUpFailed', payout: number): void {
  const a = world.activeEvent;
  if (!a || a.kind !== 'epidemic') return;
  world.events.push({ type: 'epidemicEnded', outcome, payout, infectedPeak: a.peak });
  const text =
    outcome === 'declared'
      ? 'The outbreak is over'
      : outcome === 'coverUpSuccess'
        ? 'The inspector found nothing: $' + payout + ' compensation'
        : 'The inspector found the outbreak: fined $' + EPI_FAIL_FINE;
  world.events.push({ type: 'notice', text });
  endEvent(world);
}

// ---- vaccination -----------------------------------------------------------------

export function vaccinate(world: World, patientId: number): CommandResult {
  const a = world.activeEvent;
  if (!a || a.kind !== 'epidemic' || a.stage === 'seeding') return fail('There is no outbreak to contain');
  const p = getPatient(world, patientId);
  if (!p || p.inspector || !live(p)) return fail('No such patient');
  if (p.vaccinated) return fail('Already vaccinated');
  for (const s of world.people) if (s.kind === 'staff' && s.vaccinate?.patientId === patientId) return fail('A nurse is already on the way');
  if (world.money < VACCINE_COST) return fail('Not enough money');
  let best: Staff | undefined;
  let bestKey = Infinity;
  for (const s of world.people) {
    if (s.kind !== 'staff' || s.role !== 'nurse' || s.leaving || s.vaccinate || s.trainRoom) continue;
    if (s.state === 'resting' || s.state === 'toRest') continue;
    const room = s.roomId ? world.rooms.get(s.roomId) : undefined;
    if (room && room.occupants.length > 0) continue;
    const d = Math.abs(s.x - p.x) + Math.abs(s.y - p.y);
    const key = d + (s.roomId || s.objectId ? 1000 : 0);
    if (key < bestKey || (key === bestKey && best && s.id < best.id)) {
      bestKey = key;
      best = s;
    }
  }
  if (!best) return fail('No nurse is free');
  unassign(world, best);
  best.vaccinate = { patientId, timer: 0 };
  best.state = 'toWork';
  best.stuck = 0;
  return OK;
}

/** One tick of a nurse on a vaccination errand. */
export function stepVaccinator(world: World, s: Staff): void {
  const v = s.vaccinate;
  if (!v) return;
  const p = getPatient(world, v.patientId);
  const stop = () => {
    s.vaccinate = undefined;
    s.state = 'idle';
    halt(s);
    s.stuck = 0;
  };
  if (!p || !live(p) || p.vaccinated) {
    stop();
    return;
  }
  if (Math.abs(s.x - p.x) + Math.abs(s.y - p.y) <= 1) {
    s.state = 'working';
    halt(s);
    s.anim = 'inject';
    s.facing = facingTowards(s.x, s.y, p.x, p.y);
    p.anim = 'wait';
    v.timer++;
    if (v.timer >= VACCINE_TICKS) {
      p.vaccinated = true;
      p.contagious = false;
      p.strainTimer = undefined;
      p.exposure = 0;
      spend(world, VACCINE_COST);
      stop();
    }
    return;
  }
  v.timer = 0;
  s.state = 'toWork';
  const r = moveToward(world, s, world.grid.idx(p.x, p.y));
  if (r === 'blocked' && (s.stuck ?? 0) > 30) stop();
}
