import { ignoreOffer, offerEmergency, stepEmergency, emergencyCured, emergencyGone } from './emergency';
import { extinguisherFactor } from './decor';
import { epidemicArrival, epidemicGone, epidemicPossible, startEpidemic, stepEpidemic } from './epidemic';
import { startInspection, stepInspection } from './inspection';
import { damageMachine } from './machines';
import {
  DAY_TICKS,
  EVENT_COOLDOWN,
  EVENT_FIRST,
  EVENT_P_EMERGENCY,
  EVENT_P_EPIDEMIC,
  EVENT_P_INSPECTION,
  EVENT_P_QUAKE,
  QUAKE_DAMAGE,
  QUAKE_MIN,
  QUAKE_SHAKE_TICKS,
  QUAKE_SPREAD,
  QUAKE_WARN_TICKS,
  QUAKE_WORN,
} from './tuning';
import type { CommandResult, EventSched, Patient } from './types';
import type { World } from './world';

export type EventKind = 'emergency' | 'epidemic' | 'inspection' | 'quake';

export function newEventSched(): EventSched {
  return { cooldownUntil: EVENT_FIRST, started: { emergency: 0, epidemic: 0, inspection: 0, quake: 0 } };
}

/** Is a major event active or an emergency offer waiting for an answer? */
export function eventsBusy(world: World): boolean {
  return world.activeEvent !== null || world.pendingOffer !== null;
}

/** An event is over: clear it and start the cooldown. */
export function endEvent(world: World): void {
  world.activeEvent = null;
  world.eventSched.cooldownUntil = world.tick + EVENT_COOLDOWN;
}

// ---- hooks called from the patient code ------------------------------------------------

export function onArrival(world: World, p: Patient): void {
  epidemicArrival(world, p);
}

export function onPatientCured(world: World, p: Patient): void {
  emergencyCured(world, p);
}

/** A patient gave up, died or was sent home. */
export function onPatientGone(world: World, p: Patient): void {
  emergencyGone(world, p);
  epidemicGone(world, p);
}

// ---- tremor ----------------------------------------------------------------------------------

export function startQuake(world: World): CommandResult {
  if (eventsBusy(world)) return { ok: false, reason: 'An event is already under way' };
  const intensity = Math.round((QUAKE_MIN + world.rng.next() * QUAKE_SPREAD) * 100) / 100;
  world.activeEvent = { kind: 'quake', stage: 'warning', until: world.tick + QUAKE_WARN_TICKS, intensity };
  world.events.push({ type: 'quakeWarning', inTicks: QUAKE_WARN_TICKS });
  world.events.push({ type: 'notice', text: 'The ground is rumbling. A tremor is coming: hold on to your machines' });
  return { ok: true };
}

function stepQuake(world: World): void {
  const a = world.activeEvent;
  if (!a || a.kind !== 'quake' || world.tick < a.until) return;
  if (a.stage === 'warning') {
    a.stage = 'shaking';
    a.until = world.tick + QUAKE_SHAKE_TICKS;
    for (const o of world.objects.values()) {
      const def = world.content.objects[o.def];
      if (!def?.machine) continue;
      const cond = o.condition ?? 1;
      damageMachine(world, o, a.intensity * QUAKE_DAMAGE * (1 + QUAKE_WORN * (1 - cond)) * extinguisherFactor(world, o.x, o.y));
    }
    world.events.push({ type: 'quake', intensity: a.intensity });
    return;
  }
  endEvent(world);
}

// ---- scheduler ---------------------------------------------------------------------------------

const PROB: Record<EventKind, number> = {
  emergency: EVENT_P_EMERGENCY,
  epidemic: EVENT_P_EPIDEMIC,
  inspection: EVENT_P_INSPECTION,
  quake: EVENT_P_QUAKE,
};
const KEY: Record<EventKind, 'emergencies' | 'epidemics' | 'inspections' | 'quakes'> = {
  emergency: 'emergencies',
  epidemic: 'epidemics',
  inspection: 'inspections',
  quake: 'quakes',
};

function hasDesk(world: World): boolean {
  for (const o of world.objects.values()) if (o.roomId === 0 && world.content.objects[o.def]?.mannedBy) return true;
  return false;
}

/** Starts the event now (tests and debugging only; the scheduler uses the same paths). Fails if one is under way. */
export function forceEvent(world: World, kind: EventKind): CommandResult {
  if (eventsBusy(world)) return { ok: false, reason: 'An event is already under way' };
  let res: CommandResult;
  switch (kind) {
    case 'emergency':
      res = offerEmergency(world);
      break;
    case 'epidemic':
      res = startEpidemic(world, true);
      break;
    case 'inspection':
      res = startInspection(world);
      break;
    case 'quake':
      res = startQuake(world);
      break;
    default:
      return { ok: false, reason: 'Unknown event' };
  }
  if (res.ok) world.eventSched.started[kind]++;
  return res;
}

function roll(world: World): void {
  const mult = world.level.events;
  if (!mult || eventsBusy(world) || world.tick < world.eventSched.cooldownUntil) return;
  const flowing = hasDesk(world) && world.rooms.size >= 2;
  const kinds: EventKind[] = ['emergency', 'epidemic', 'inspection', 'quake'];
  for (const k of kinds) {
    const m = mult[KEY[k]] ?? 0;
    if (m <= 0) continue;
    if (world.rng.next() >= PROB[k] * m) continue;
    let ok = false;
    if (k === 'emergency') ok = flowing && offerEmergency(world).ok;
    else if (k === 'epidemic') ok = flowing && epidemicPossible(world) && startEpidemic(world, false).ok;
    else if (k === 'inspection') ok = world.rooms.size >= 1 && startInspection(world).ok;
    else ok = world.objects.size > 0 && startQuake(world).ok;
    if (ok) {
      world.eventSched.started[k]++;
      return;
    }
  }
}

/** Per tick: advance whatever is going on; once a day, maybe start something. */
export function stepEvents(world: World): void {
  const o = world.pendingOffer;
  if (o && world.tick >= o.expiresAt) ignoreOffer(world);
  const a = world.activeEvent;
  if (a) {
    switch (a.kind) {
      case 'emergency':
        if (world.tick % 10 === 0) stepEmergency(world);
        break;
      case 'epidemic':
        stepEpidemic(world);
        break;
      case 'inspection':
        stepInspection(world);
        break;
      case 'quake':
        stepQuake(world);
        break;
    }
  }
  if (world.tick % DAY_TICKS === 0) roll(world);
}
