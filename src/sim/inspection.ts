import { addReputation, clamp } from './economy';
import { endEvent, eventsBusy } from './events';
import { sideDelta } from './grid';
import { discomfort, heatAt } from './heat';
import { dirtiness, litterNear } from './litter';
import { condition } from './machines';
import { halt, moveToward } from './movement';
import { randomCorridorTile } from './staff';
import { objRot, useTile } from './objects';
import { averagePrestige } from './prestige';
import {
  COMFY_HI,
  COMFY_LO,
  DAY_TICKS,
  INSPECT_BAD,
  INSPECT_BAD_REP,
  INSPECT_DEATH_COST,
  INSPECT_GOOD,
  INSPECT_GOOD_REP,
  INSPECT_GRANT,
  INSPECT_LOOK,
  INSPECT_NOTICE,
  INSPECT_STOPS,
  INSPECT_VISIT_MAX,
  PRESTIGE_INSPECT,
  PRESTIGE_INSPECT_FULL,
} from './tuning';
import type { CommandResult, InspectorState, Patient } from './types';
import type { World } from './world';

const OK: CommandResult = { ok: true };
const fail = (reason: string): CommandResult => ({ ok: false, reason });

const FIRST = ['Odalys', 'Hubert', 'Ptolema', 'Cuthbert', 'Marisol', 'Leopold', 'Wilhelmina', 'Barnaby'];
const LAST = ['Fennimore', 'Strictwell', 'Tallowby', 'Greyling', 'Noseworthy', 'Dourbridge', 'Whitlow', 'Spindrift'];

export const VERDICTS: Record<'good' | 'middling' | 'bad', string[]> = {
  good: [
    'A credit to the region. The inspector tried to find a speck of dust and went home disappointed.',
    'Spotless, brisk and cheerful. The clipboard was filled with ticks and one small smiley face.',
    'Remarkable. The inspector asked for the name of your handyman, and not to complain.',
  ],
  middling: [
    'Acceptable. The inspector tutted twice, which is practically a compliment.',
    'Nothing to praise, nothing to fine. The clipboard says "carry on, but tidy up".',
    'Fair. The inspector left a leaflet about corridors, politely.',
  ],
  bad: [
    'Appalling. The inspector left holding a handkerchief to their nose and a very long list.',
    'The clipboard ran out of paper. Word will reach the regional board by teatime.',
    'A shambles. The inspector asked whether this was a hospital or a very elaborate trap.',
  ],
};

export function startInspection(world: World): CommandResult {
  if (eventsBusy(world)) return fail('An event is already under way');
  const name = world.rng.pick(FIRST) + ' ' + world.rng.pick(LAST);
  const arrivesAt = world.tick + INSPECT_NOTICE;
  world.activeEvent = { kind: 'inspection', stage: 'announced', until: arrivesAt, name, personId: 0 };
  world.events.push({ type: 'inspectionAnnounced', name, arrivesAt });
  world.events.push({ type: 'notice', text: 'Regional health inspector ' + name + ' will visit tomorrow. Tidy up!' });
  return OK;
}

/** Stops to visit: a few room doors, the reception desk, and random corridor spots, in random order. */
function buildRoute(world: World): number[] {
  const g = world.grid;
  const route: number[] = [];
  const add = (t: number) => {
    if (t >= 0 && !route.includes(t) && g.walkable(t % g.w, (t / g.w) | 0)) route.push(t);
  };
  const rooms = [...world.rooms.values()];
  for (let i = 0; i < 4 && rooms.length > 0; i++) {
    const r = rooms.splice(world.rng.int(rooms.length), 1)[0];
    const { dx, dy } = sideDelta(r.door.side);
    add(g.idx(r.door.x + dx, r.door.y + dy));
  }
  for (const o of world.objects.values()) {
    const d = world.content.objects[o.def];
    if (o.roomId === 0 && d?.mannedBy && d.use) {
      {
        const ut = useTile(d, o.x, o.y, objRot(o));
        if (ut) add(g.idx(ut.x, ut.y));
      }
      break;
    }
  }
  for (let tries = 0; route.length < INSPECT_STOPS && tries < 20; tries++) add(randomCorridorTile(world));
  for (let i = route.length - 1; i > 0; i--) {
    const j = world.rng.int(i + 1);
    [route[i], route[j]] = [route[j], route[i]];
  }
  return route;
}

function spawnInspector(world: World, name: string): Patient {
  const e = world.level.entrance;
  const ins: InspectorState = {
    name,
    route: buildRoute(world),
    leg: 0,
    look: 0,
    leaveAt: world.tick + INSPECT_VISIT_MAX,
    deaths0: world.stats.died,
    samples: 0,
    litter: 0,
    queues: 0,
    mood: 0,
    machines: 0,
    warmth: 0,
    staff: 0,
    done: false,
  };
  const p: Patient = {
    id: world.nextPersonId++,
    kind: 'patient',
    x: e.x,
    y: e.y,
    path: [],
    progress: 0,
    speed: 0.08,
    goal: -1,
    pathVersion: world.grid.version,
    wait: 0,
    look: world.rng.int(1 << 16),
    stuck: 0,
    illness: '',
    diagnosis: 1,
    diagnosed: true,
    state: 'arriving',
    roomId: 0,
    objectId: 0,
    visited: [],
    health: 1,
    happiness: 1,
    outcome: 'none',
    phase: 'walk',
    timer: 0,
    registered: true,
    thirst: 0,
    bladder: 0,
    warmth: 0.5,
    inspector: ins,
  };
  world.addPerson(p);
  return p;
}

// ---- observation ---------------------------------------------------------------

interface Obs {
  litter: number;
  queues: number;
  mood: number;
  machines: number;
  warmth: number;
  staff: number;
}

/** What the inspector makes of the hospital right now, each part 0..1 (1 is excellent). x, y is where they stand. */
export function observe(world: World, x: number, y: number): Obs {
  const local = clamp(1 - litterNear(world, x, y) / 4, 0, 1);
  const litter = 0.5 * local + 0.5 * (1 - clamp(dirtiness(world) * 1.5, 0, 1));
  let qSum = 0;
  let qRooms = 0;
  for (const r of world.rooms.values()) {
    if (!world.content.rooms[r.def]?.staff) continue;
    qSum += r.queue.length;
    qRooms++;
  }
  const queues = qRooms === 0 ? 1 : 1 - clamp(qSum / qRooms / 6, 0, 1);
  let hSum = 0;
  let comfy = 0;
  let n = 0;
  for (const p of world.people) {
    if (p.kind !== 'patient' || p.inspector || p.state === 'leaving' || p.phase === 'dead') continue;
    hSum += p.happiness;
    if (p.warmth >= COMFY_LO && p.warmth <= COMFY_HI) comfy++;
    n++;
  }
  const mood = n === 0 ? 0.7 : hSum / n;
  const warmth = n === 0 ? 1 - clamp(discomfort(heatAt(world, x, y)) * 4, 0, 1) : comfy / n;
  let mSum = 0;
  let mN = 0;
  for (const o of world.objects.values()) {
    if (!world.content.objects[o.def]?.machine) continue;
    mN++;
    mSum += o.broken ? 0 : condition(o);
  }
  const machines = mN === 0 ? 1 : mSum / mN;
  let resting = 0;
  let staffN = 0;
  for (const p of world.people) {
    if (p.kind !== 'staff' || p.leaving) continue;
    staffN++;
    if (p.state === 'resting' || p.state === 'toRest') resting++;
  }
  const staff = staffN === 0 ? 0.5 : 1 - clamp((resting / staffN) * 2, 0, 1);
  return { litter, queues, mood, machines, warmth, staff };
}

function sample(world: World, ins: InspectorState, x: number, y: number): void {
  const o = observe(world, x, y);
  ins.samples++;
  ins.litter += o.litter;
  ins.queues += o.queues;
  ins.mood += o.mood;
  ins.machines += o.machines;
  ins.warmth += o.warmth;
  ins.staff += o.staff;
}

/** Overall score 0..1 from the samples (or a fresh look when there are none), less the deaths during the visit. */
export function score(world: World, ins: InspectorState | undefined, x: number, y: number): number {
  let o: Obs;
  if (ins && ins.samples > 0) {
    const k = 1 / ins.samples;
    o = { litter: ins.litter * k, queues: ins.queues * k, mood: ins.mood * k, machines: ins.machines * k, warmth: ins.warmth * k, staff: ins.staff * k };
  } else o = observe(world, x, y);
  const mean = (o.litter + o.queues + o.mood + o.machines + o.warmth + o.staff) / 6 + PRESTIGE_INSPECT * clamp(averagePrestige(world) / PRESTIGE_INSPECT_FULL, 0, 1);
  const deaths = ins ? Math.max(0, world.stats.died - ins.deaths0) : 0;
  return clamp(mean - deaths * INSPECT_DEATH_COST, 0, 1);
}

function verdictOf(world: World, name: string, sc: number): void {
  const grade = sc >= INSPECT_GOOD ? 'good' : sc >= INSPECT_BAD ? 'middling' : 'bad';
  const verdict = world.rng.pick(VERDICTS[grade]);
  let payout = 0;
  if (grade === 'good') {
    payout = INSPECT_GRANT;
    world.money += payout;
    world.stats.monthIncome += payout;
    addReputation(world, INSPECT_GOOD_REP);
    const e = world.level.entrance;
    world.events.push({ type: 'money', amount: payout, x: e.x, y: e.y });
  } else if (grade === 'bad') addReputation(world, INSPECT_BAD_REP);
  world.events.push({ type: 'inspectionEnded', name, score: Math.round(sc * 100), verdict, grade, payout });
  world.events.push({ type: 'notice', text: 'Inspector ' + name + ' scored the hospital ' + Math.round(sc * 100) + '/100. ' + verdict });
}

/** The visit is over: score it, pay out, and send the inspector home. */
function finishVisit(world: World, p: Patient | undefined): void {
  const a = world.activeEvent;
  if (!a || a.kind !== 'inspection') return;
  const e = world.level.entrance;
  const sc = score(world, p?.inspector, p?.x ?? e.x, p?.y ?? e.y);
  verdictOf(world, a.name, sc);
  if (p && p.inspector) {
    p.inspector.done = true;
    p.state = 'leaving';
    p.phase = 'walk';
    halt(p);
  }
  endEvent(world);
}

/** Per-tick event step: the inspector arrives, and a stuck or vanished visit is wrapped up. */
export function stepInspection(world: World): void {
  const a = world.activeEvent;
  if (!a || a.kind !== 'inspection') return;
  if (a.stage === 'announced') {
    if (world.tick < a.until) return;
    const p = spawnInspector(world, a.name);
    a.stage = 'visiting';
    a.personId = p.id;
    a.until = world.tick + INSPECT_VISIT_MAX + DAY_TICKS;
    return;
  }
  const p = world.getPerson(a.personId);
  const ins = p && p.kind === 'patient' ? p.inspector : undefined;
  if (!p || p.kind !== 'patient' || !ins) {
    finishVisit(world, undefined); // the inspector disappeared
    return;
  }
  if (world.tick >= a.until && !ins.done) finishVisit(world, p);
}

/** One tick of the inspector as a person. */
export function stepInspector(world: World, p: Patient, remove: Set<number>): void {
  const ins = p.inspector!;
  const g = world.grid;
  const ev = world.activeEvent;
  if (!ins.done && !(ev && ev.kind === 'inspection' && ev.personId === p.id)) {
    ins.done = true; // the visit was wrapped up elsewhere
    p.state = 'leaving';
    p.phase = 'walk';
    halt(p);
  }
  if (ins.done) {
    const e = world.level.entrance;
    const r = moveToward(world, p, g.idx(e.x, e.y));
    if (r === 'arrived' || (p.stuck ?? 0) > 20) remove.add(p.id);
    return;
  }
  if (world.tick >= ins.leaveAt || ins.leg >= ins.route.length) {
    finishVisit(world, p);
    return;
  }
  if (ins.look > 0) {
    ins.look--;
    if (ins.look === 0) {
      ins.leg++;
      p.stuck = 0;
    }
    return;
  }
  const r = moveToward(world, p, ins.route[ins.leg]);
  if (r === 'arrived') {
    ins.look = INSPECT_LOOK;
    sample(world, ins, p.x, p.y);
  } else if ((p.stuck ?? 0) >= 3) {
    ins.leg++; // cannot get there: skip this stop
    p.stuck = 0;
    p.wait = 0;
  }
}
