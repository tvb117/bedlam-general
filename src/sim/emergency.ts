import { addReputation, notice, tally } from './economy';
import { endEvent, eventsBusy } from './events';
import { getPatient, spawnPatient, startLeaving } from './patients';
import { isLocked } from './research';
import {
  EMERGENCY_ALL_REP,
  EMERGENCY_ALL_SHARE,
  EMERGENCY_DAYS_BASE,
  EMERGENCY_DAYS_EACH,
  EMERGENCY_DECLINE_REP,
  EMERGENCY_EACH_SHARE,
  EMERGENCY_IGNORE_REP,
  EMERGENCY_LEFT_REP,
  EMERGENCY_MIN,
  EMERGENCY_OFFER_TICKS,
  EMERGENCY_SPREAD,
  DAY_TICKS,
} from './tuning';
import type { CommandResult, EmergencyOffer, Patient } from './types';
import type { World } from './world';

const OK: CommandResult = { ok: true };
const fail = (reason: string): CommandResult => ({ ok: false, reason });

/** Illnesses an emergency could involve: on this level, with a cure room the player can build (or has). */
function emergencyIllnesses(world: World): string[] {
  const buildable = world.level.rooms.filter((r) => !isLocked(world, r));
  const out: string[] = [];
  for (const id of world.level.illnesses) {
    const ill = world.content.illnesses[id];
    if (ill && ill.frequency > 0 && buildable.includes(ill.cure)) out.push(id);
  }
  return out;
}

function hasRoom(world: World, def: string): boolean {
  for (const r of world.rooms.values()) if (r.def === def) return true;
  return false;
}

/** Makes an offer (the scheduler calls this; so does forceEvent). Prefers illnesses whose cure room is already built. */
export function offerEmergency(world: World, illness?: string, count?: number): CommandResult {
  if (eventsBusy(world)) return fail('An event is already under way');
  const all = emergencyIllnesses(world);
  const built = all.filter((id) => hasRoom(world, world.content.illnesses[id].cure));
  const pool = built.length > 0 ? built : all;
  if (illness !== undefined && !world.content.illnesses[illness]) return fail('Unknown illness');
  if (illness === undefined && pool.length === 0) return fail('Nothing to offer');
  const id = illness ?? world.rng.pick(pool);
  const ill = world.content.illnesses[id];
  const n = count ?? EMERGENCY_MIN + world.rng.int(EMERGENCY_SPREAD);
  const days = EMERGENCY_DAYS_BASE + EMERGENCY_DAYS_EACH * n;
  const offer: EmergencyOffer = {
    illness: id,
    count: n,
    days,
    bonus: Math.round((n * ill.fee * EMERGENCY_ALL_SHARE) / 50) * 50,
    perPatient: Math.round((ill.fee * EMERGENCY_EACH_SHARE) / 10) * 10,
    expiresAt: world.tick + EMERGENCY_OFFER_TICKS,
  };
  world.pendingOffer = offer;
  world.events.push({ type: 'emergencyOffered', illness: id, count: n, days, bonus: offer.bonus, perPatient: offer.perPatient, expiresAt: offer.expiresAt });
  world.events.push({
    type: 'notice',
    text: n + ' patients with ' + ill.name + ' are on their way; cure them all within ' + days + ' days for a bonus of $' + offer.bonus,
  });
  return OK;
}

export function acceptEmergency(world: World): CommandResult {
  const o = world.pendingOffer;
  if (!o) return fail('There is no emergency to accept');
  world.pendingOffer = null;
  const ids: number[] = [];
  for (let i = 0; i < o.count; i++) {
    const p = spawnPatient(world, o.illness);
    p.emergency = true;
    p.diagnosed = true;
    p.diagnosis = 1;
    p.registered = true;
    p.state = 'queueing';
    p.phase = 'seek';
    ids.push(p.id);
  }
  const deadline = world.tick + o.days * DAY_TICKS;
  world.activeEvent = { kind: 'emergency', illness: o.illness, total: o.count, cured: 0, left: 0, deadline, bonus: o.bonus, perPatient: o.perPatient, ids };
  world.events.push({ type: 'emergencyStarted', illness: o.illness, count: o.count, deadline, bonus: o.bonus });
  return OK;
}

export function declineEmergency(world: World): CommandResult {
  if (!world.pendingOffer) return fail('There is no emergency to decline');
  world.pendingOffer = null;
  addReputation(world, EMERGENCY_DECLINE_REP);
  world.eventSched.cooldownUntil = world.tick + 1200;
  return OK;
}

/** An unanswered offer lapses. */
export function ignoreOffer(world: World): void {
  world.pendingOffer = null;
  addReputation(world, EMERGENCY_IGNORE_REP);
  world.eventSched.cooldownUntil = world.tick + 1200;
  notice(world, 'emergency-ignored', 'You ignored the emergency call. Word gets around', 0);
}

export function emergencyCured(world: World, p: Patient): void {
  const a = world.activeEvent;
  if (!p.emergency || !a || a.kind !== 'emergency') return;
  a.cured++;
  a.ids = a.ids.filter((id) => id !== p.id);
}

export function emergencyGone(world: World, p: Patient): void {
  const a = world.activeEvent;
  if (!p.emergency || !a || a.kind !== 'emergency') return;
  if (!a.ids.includes(p.id)) return;
  a.left++;
  a.ids = a.ids.filter((id) => id !== p.id);
}

export function stepEmergency(world: World): void {
  const a = world.activeEvent;
  if (!a || a.kind !== 'emergency') return;
  // Patients that vanished without a trace count as lost.
  a.ids = a.ids.filter((id) => {
    if (getPatient(world, id)) return true;
    a.left++;
    return false;
  });
  const timedOut = world.tick >= a.deadline;
  if (a.cured + a.left < a.total && !timedOut) return;
  if (timedOut) {
    for (const id of a.ids) {
      const p = getPatient(world, id);
      if (!p || p.state === 'leaving') continue;
      startLeaving(world, p, 'sentHome');
      world.stats.sentHome++;
      tally(world, 'sentHome');
      world.events.push({ type: 'sentHome', personId: p.id, x: p.x, y: p.y });
      a.left++;
    }
    a.ids = [];
  }
  const all = a.cured === a.total;
  const payout = a.cured * a.perPatient + (all ? a.bonus : 0);
  if (payout > 0) {
    world.money += payout;
    world.stats.monthIncome += payout;
    const e = world.level.entrance;
    world.events.push({ type: 'money', amount: payout, x: e.x, y: e.y });
  }
  addReputation(world, all ? EMERGENCY_ALL_REP : EMERGENCY_LEFT_REP * (a.total - a.cured));
  const name = world.content.illnesses[a.illness]?.name ?? a.illness;
  world.events.push({ type: 'emergencyEnded', illness: a.illness, total: a.total, cured: a.cured, left: a.total - a.cured, payout, allCured: all });
  world.events.push({
    type: 'notice',
    text: all ? 'Every ' + name + ' emergency patient was cured: $' + payout + ' bonus' : a.cured + ' of ' + a.total + ' ' + name + ' emergency patients cured, $' + payout + ' earned',
  });
  endEvent(world);
}
