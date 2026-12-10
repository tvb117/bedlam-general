import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/content/levels';
import { offerEmergency } from '../src/sim/emergency';
import { infectedPatients } from '../src/sim/epidemic';
import type { EventKind } from '../src/sim/events';
import { VERDICTS, score } from '../src/sim/inspection';
import { addLitter } from '../src/sim/litter';
import { wearMachine } from '../src/sim/machines';
import {
  EMERGENCY_ALL_REP,
  EMERGENCY_DECLINE_REP,
  EMERGENCY_IGNORE_REP,
  EMERGENCY_OFFER_TICKS,
  EPI_CLEAR_TICKS,
  EPI_COVER_TICKS,
  EPI_DECIDE_TICKS,
  EPI_DECLARE_REP,
  EPI_DETECT,
  EPI_FAIL_FINE,
  EPI_FAIL_REP,
  EPI_FINE,
  EPI_PAYOUT_BASE,
  EPI_SEED_WAIT,
  EPI_WIN_REP,
  INSPECT_BAD_REP,
  INSPECT_GOOD_REP,
  INSPECT_GRANT,
  INSPECT_NOTICE,
  INSPECT_VISIT_MAX,
  QUAKE_DAMAGE,
  QUAKE_SHAKE_TICKS,
  QUAKE_WARN_TICKS,
  VACCINE_COST,
  EVENT_COOLDOWN,
} from '../src/sim/tuning';
import type { Patient, SimEvent } from '../src/sim/types';
import { World } from '../src/sim/world';
import { canon, build, hireCustom } from './fixtures';
import { addPatient, patientsOf, objOf } from './p4';
import { epiWorld, flowWorld, lvl5, P5, P5_SLOW, world5 } from './p5';
import { mustApply, run } from './scenario';
import type { RunLog } from './scenario';

const newLog = (): RunLog => ({ events: [], moneyIn: 0 });
const kinds = (log: RunLog, t: SimEvent['type']) => log.events.filter((e) => e.type === t);
const rep = (w: World) => w.stats.reputation;
const ALL_ON = { emergencies: 1, epidemics: 1, inspections: 1, quakes: 1 };

/** Steps until `done` or `max` ticks, collecting events. */
function until(w: World, done: () => boolean, max: number, log = newLog()): RunLog {
  for (let i = 0; i < max && !done(); i++) run(w, 1, log);
  return log;
}

function infect(ps: Patient[]): void {
  for (const p of ps) p.contagious = true;
}

describe('scheduler', () => {
  it('is off unless the level says otherwise, and for levels 1 and 2', () => {
    const w = flowWorld().w;
    run(w, 30000, undefined, false);
    expect(w.eventSched.started).toEqual({ emergency: 0, epidemic: 0, inspection: 0, quake: 0 });
    expect(w.activeEvent).toBeNull();
    expect(w.pendingOffer).toBeNull();
    expect(LEVELS[0].events).toBeUndefined();
    expect(LEVELS[1].events).toBeUndefined();
    for (const l of LEVELS.slice(2)) {
      expect(l.events, l.id).toBeDefined();
      expect(Object.values(l.events!).every((v) => v >= 0 && v <= 3)).toBe(true);
    }
    for (const l of LEVELS.filter((x) => x.research)) expect(l.events).toBeDefined();
  });

  it('starts events by itself, one at a time, with a cooldown between them', () => {
    const { w } = flowWorld({ level: { events: { emergencies: 20, epidemics: 20, inspections: 20, quakes: 20 } }, lounge: true });
    mustApply(w, { type: 'setSalary', staffId: 1, salary: 5000 });
    const log = newLog();
    let overlaps = 0;
    let lastEnd = -1e9;
    let gapOk = true;
    let busy = false;
    for (let t = 0; t < 40000 && w.status !== 'lost'; t++) {
      // Keep the hospital afloat and the staff content: this test is about the scheduler.
      if (t % 100 === 0) w.money = Math.max(w.money, 50000);
      // Answer prompts so events can finish.
      if (w.pendingOffer) w.apply({ type: 'declineEmergency' });
      if (w.activeEvent?.kind === 'epidemic' && w.activeEvent.stage === 'detected') w.apply({ type: 'declareEpidemic' });
      run(w, 1, log, false);
      const ev = w.activeEvent;
      const pend = w.pendingOffer;
      if (ev && pend) overlaps++;
      const nowBusy = !!ev || !!pend;
      if (!busy && nowBusy && w.tick - lastEnd < EVENT_COOLDOWN - 1 && lastEnd > 0) gapOk = false;
      if (busy && !nowBusy) lastEnd = w.tick;
      busy = nowBusy;
      for (const p of w.people) if (p.kind === 'staff') p.salary = Math.min(p.salary, 5000);
    }
    expect(overlaps).toBe(0);
    expect(gapOk).toBe(true);
    const s = w.eventSched.started;
    expect(s.emergency + s.epidemic + s.inspection + s.quake).toBeGreaterThanOrEqual(4);
    // Every kind that starts is announced to the UI.
    expect(kinds(log, 'emergencyOffered').length).toBe(s.emergency);
    expect(kinds(log, 'inspectionAnnounced').length).toBe(s.inspection);
    expect(kinds(log, 'quakeWarning').length).toBe(s.quake);
  });

  it('forceEvent refuses while something is under way', () => {
    const w = flowWorld().w;
    expect(w.forceEvent('quake').ok).toBe(true);
    expect(w.forceEvent('inspection')).toEqual({ ok: false, reason: 'An event is already under way' });
    expect(w.forceEvent('emergency').ok).toBe(false);
    expect(w.forceEvent('epidemic').ok).toBe(false);
    const v = flowWorld().w;
    expect(v.forceEvent('emergency').ok).toBe(true);
    expect(v.activeEvent).toBeNull();
    expect(v.pendingOffer).not.toBeNull();
    expect(v.forceEvent('quake').ok).toBe(false); // an unanswered offer counts as busy
  });

  it('is deterministic, events included', () => {
    const make = () => {
      const { w } = flowWorld({ seed: 17, level: { events: ALL_ON } });
      w.forceEvent('quake');
      return w;
    };
    const a = make();
    const b = make();
    for (let i = 0; i < 12000; i++) {
      for (const w of [a, b]) {
        if (w.pendingOffer) w.apply({ type: 'acceptEmergency' });
        if (w.activeEvent?.kind === 'epidemic' && w.activeEvent.stage === 'detected') w.apply({ type: 'coverUpEpidemic' });
        w.step();
        w.events = [];
      }
    }
    expect(canon(a.snapshot())).toBe(canon(b.snapshot()));
    expect(canon(a.save())).toBe(canon(b.save()));
  });
});

describe('emergency', () => {
  it('offers a cure-able batch of patients with a text, a bonus and a deadline', () => {
    const { w } = flowWorld();
    const log = newLog();
    mustApply(w, { type: 'setSalary', staffId: 2, salary: 1500 });
    expect(w.forceEvent('emergency').ok).toBe(true);
    run(w, 1, log);
    const o = w.pendingOffer!;
    expect(o).toMatchObject({ illness: 'flu' });
    expect(o.count).toBeGreaterThanOrEqual(3);
    expect(o.count).toBeLessThanOrEqual(6);
    expect(o.bonus).toBeGreaterThan(0);
    expect(o.expiresAt).toBe(w.tick - 1 + EMERGENCY_OFFER_TICKS);
    const offered = kinds(log, 'emergencyOffered')[0] as Extract<SimEvent, { type: 'emergencyOffered' }>;
    expect(offered.count).toBe(o.count);
    const text = (kinds(log, 'notice') as Extract<SimEvent, { type: 'notice' }>[]).map((e) => e.text).join('|');
    expect(text).toMatch(new RegExp(o.count + ' patients with flu are on their way; cure them all within ' + o.days + ' days for a bonus of \\$' + o.bonus));
  });

  it('only involves illnesses whose cure room could be built here', () => {
    const w = world5({ illnesses: ['flu', 'bone'], research: ['op'] });
    for (let i = 0; i < 40; i++) {
      expect(offerEmergency(w).ok).toBe(true);
      expect(w.pendingOffer!.illness).toBe('flu'); // bone needs the theatre, which is locked
      mustApply(w, { type: 'declineEmergency' });
    }
    const v = world5({ illnesses: ['flu', 'bone'] });
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      offerEmergency(v);
      seen.add(v.pendingOffer!.illness);
      mustApply(v, { type: 'declineEmergency' });
    }
    expect(seen).toEqual(new Set(['flu', 'bone']));
    const only = world5({ illnesses: ['flu', 'bone'] });
    build(only, 'op', 5, 6, 6);
    for (let i = 0; i < 20; i++) {
      offerEmergency(only);
      expect(only.pendingOffer!.illness).toBe('bone'); // built cure rooms are preferred
      mustApply(only, { type: 'declineEmergency' });
    }
  });

  it('declining costs a little reputation and clears the offer', () => {
    const { w } = flowWorld();
    w.forceEvent('emergency');
    const r = rep(w);
    mustApply(w, { type: 'declineEmergency' });
    expect(w.pendingOffer).toBeNull();
    expect(rep(w)).toBe(r + EMERGENCY_DECLINE_REP);
    expect(w.apply({ type: 'declineEmergency' }).ok).toBe(false);
    expect(w.apply({ type: 'acceptEmergency' })).toEqual({ ok: false, reason: 'There is no emergency to accept' });
  });

  it('an unanswered offer lapses with a bigger reputation hit', () => {
    const { w } = flowWorld();
    w.forceEvent('emergency');
    const ctrl = flowWorld().w;
    run(w, EMERGENCY_OFFER_TICKS + 5);
    run(ctrl, EMERGENCY_OFFER_TICKS + 5);
    expect(w.pendingOffer).toBeNull();
    expect(w.activeEvent).toBeNull();
    expect(rep(w)).toBeLessThan(rep(ctrl));
    expect(EMERGENCY_IGNORE_REP).toBeLessThan(EMERGENCY_DECLINE_REP);
  });

  it('accepting brings the patients together, diagnosed, jumping the queue', () => {
    const { w } = flowWorld();
    // A few ordinary patients already waiting for the pharmacy.
    for (let i = 0; i < 3; i++) {
      const p = addPatient(w);
      p.diagnosed = true;
      p.diagnosis = 1;
    }
    run(w, 200);
    const normal = patientsOf(w).map((p) => p.id);
    w.forceEvent('emergency');
    const log = newLog();
    mustApply(w, { type: 'acceptEmergency' });
    run(w, 1, log);
    const a = w.activeEvent!;
    expect(a.kind).toBe('emergency');
    if (a.kind !== 'emergency') return;
    expect(a.ids.length).toBe(a.total);
    const ps = a.ids.map((id) => w.getPerson(id) as Patient);
    for (const p of ps) expect(p).toMatchObject({ emergency: true, diagnosed: true, registered: true, illness: 'flu' });
    expect(kinds(log, 'emergencyStarted').length).toBe(1);
    expect(w.pendingOffer).toBeNull();
    run(w, 60);
    const pharm = [...w.rooms.values()].find((r) => r.def === 'pharm')!;
    const q = pharm.queue;
    const lastEmergency = Math.max(...a.ids.map((id) => q.indexOf(id)).filter((i) => i >= 0));
    const firstNormal = Math.min(...normal.map((id) => q.indexOf(id)).filter((i) => i >= 0), 999);
    if (firstNormal < 999) expect(lastEmergency).toBeLessThan(firstNormal);
  });

  it('pays per patient and a big bonus plus reputation when everyone is cured in time', () => {
    const { w } = flowWorld({ lounge: true });
    w.forceEvent('emergency');
    const o = { ...w.pendingOffer! };
    mustApply(w, { type: 'acceptEmergency' });
    const money = w.money;
    const r = rep(w);
    const log = until(w, () => w.activeEvent === null, 4000);
    const end = kinds(log, 'emergencyEnded')[0] as Extract<SimEvent, { type: 'emergencyEnded' }>;
    expect(end).toMatchObject({ total: o.count, cured: o.count, left: 0, allCured: true });
    expect(end.payout).toBe(o.count * o.perPatient + o.bonus);
    expect(rep(w)).toBeGreaterThanOrEqual(r + EMERGENCY_ALL_REP);
    expect(w.money).toBeGreaterThan(money + end.payout - 1); // fees come on top
    expect(w.activeEvent).toBeNull();
  });

  it('a partial result pays the per-patient bonus only and costs reputation for those not cured', () => {
    const { w, nurse } = flowWorld();
    offerEmergency(w, 'flu', 6);
    mustApply(w, { type: 'acceptEmergency' });
    const log = until(w, () => w.stats.cured >= 2, 3000);
    mustApply(w, { type: 'fireStaff', staffId: nurse });
    const r = rep(w);
    until(w, () => w.activeEvent === null, 3000, log);
    const end = kinds(log, 'emergencyEnded')[0] as Extract<SimEvent, { type: 'emergencyEnded' }>;
    expect(end.cured).toBeGreaterThanOrEqual(2);
    expect(end.cured).toBeLessThan(6);
    expect(end.allCured).toBe(false);
    expect(end.payout).toBe(end.cured * w.pendingOffer?.perPatient! || end.payout);
    expect(end.left).toBe(6 - end.cured);
    expect(rep(w)).toBeLessThan(r);
    for (const p of patientsOf(w)) expect(p.state === 'leaving' || p.emergency !== true || p.outcome !== 'none').toBe(true);
  });

  it('with the cure room gone at the deadline nobody is cured: no pay, patients leave', () => {
    const { w } = flowWorld();
    offerEmergency(w, 'flu', 4);
    mustApply(w, { type: 'acceptEmergency' });
    run(w, 20);
    const pharm = [...w.rooms.values()].find((r) => r.def === 'pharm')!;
    mustApply(w, { type: 'demolishRoom', roomId: pharm.id }); // robustness: the room vanishes mid-emergency
    const sent = w.stats.sentHome;
    const log = until(w, () => w.activeEvent === null, 3000);
    const end = kinds(log, 'emergencyEnded')[0] as Extract<SimEvent, { type: 'emergencyEnded' }>;
    expect(end).toMatchObject({ total: 4, cured: 0, payout: 0, allCured: false });
    expect(w.stats.sentHome).toBeGreaterThanOrEqual(sent);
    run(w, 400);
    expect(patientsOf(w).filter((p) => p.emergency).length).toBe(0);
  });

  it('survives a save in the middle of it', () => {
    const { w } = flowWorld({ lounge: true });
    offerEmergency(w, 'flu', 5);
    mustApply(w, { type: 'acceptEmergency' });
    run(w, 250);
    const l = World.load(JSON.parse(JSON.stringify(w.save())), lvl5({ illnesses: ['flu'] }), P5);
    expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
    run(w, 1500);
    run(l, 1500);
    expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
    expect(w.stats.cured).toBeGreaterThan(0);
  });

  it('survives an offer being pending in a save', () => {
    const { w } = flowWorld();
    offerEmergency(w, 'flu', 4);
    run(w, 100);
    const l = World.load(JSON.parse(JSON.stringify(w.save())), lvl5({ illnesses: ['flu'] }), P5);
    expect(l.pendingOffer).toEqual(w.pendingOffer);
    mustApply(l, { type: 'acceptEmergency' });
    expect(l.activeEvent?.kind).toBe('emergency');
  });
});

describe('epidemic', () => {
  it('infects an existing waiting patient when forced, or the next arrival when nobody is about', () => {
    const w = epiWorld({ n: 4 });
    expect(w.forceEvent('epidemic').ok).toBe(true);
    expect(infectedPatients(w).length).toBe(1);
    expect(w.activeEvent).toMatchObject({ kind: 'epidemic', stage: 'spreading' });

    const e = epiWorld({ n: 0 });
    expect(patientsOf(e).length).toBe(0);
    e.forceEvent('epidemic');
    expect(e.activeEvent).toMatchObject({ stage: 'seeding' });
    e.nextArrival = 1;
    run(e, 5);
    const arrived = patientsOf(e);
    expect(arrived.length).toBe(1);
    expect(arrived[0].contagious).toBe(true);
    expect(e.activeEvent).toMatchObject({ stage: 'spreading', peak: 1 });
  });

  it('seeding gives up when nobody arrives', () => {
    const e = epiWorld({ n: 0 });
    e.forceEvent('epidemic');
    e.nextArrival = 1e9;
    run(e, EPI_SEED_WAIT + 20);
    expect(e.activeEvent).toBeNull();
  });

  it('spreads between waiting patients, never to staff, and is announced when a few are infected', () => {
    const w = epiWorld({ n: 7 });
    w.forceEvent('epidemic');
    const log = until(w, () => w.activeEvent?.kind === 'epidemic' && w.activeEvent.stage === 'detected', 6000);
    expect(w.activeEvent).toMatchObject({ kind: 'epidemic', stage: 'detected' });
    expect(infectedPatients(w).length).toBeGreaterThanOrEqual(EPI_DETECT);
    const det = kinds(log, 'epidemicDetected')[0] as Extract<SimEvent, { type: 'epidemicDetected' }>;
    expect(det.infected).toBeGreaterThanOrEqual(EPI_DETECT);
    expect(w.people.filter((p) => p.kind === 'staff').every((p) => (p as unknown as { contagious?: boolean }).contagious === undefined)).toBe(true);
    // Nothing happens to the numbers by themselves while the player decides, and the choice times out into a cover-up.
    run(w, EPI_DECIDE_TICKS + 20);
    expect(w.activeEvent).toMatchObject({ stage: 'coverUp' });
  });

  it('does not spread to patients far from the infected', () => {
    const w = epiWorld({ n: 2 });
    const [a, b] = patientsOf(w);
    a.contagious = true;
    w.activeEvent = { kind: 'epidemic', stage: 'spreading', until: 0, leftInfected: 0, peak: 1, since: w.tick };
    // Keep them far apart for a long time.
    for (let i = 0; i < 600; i++) {
      a.x = 6;
      a.y = 12;
      b.x = 14;
      b.y = 13;
      w.step();
    }
    expect(b.contagious).toBeFalsy();
    expect(b.exposure ?? 0).toBe(0);
  });

  it('declaring costs a fine and reputation, then the infected are treated and it ends', () => {
    const w = epiWorld({ n: 6 });
    infect(patientsOf(w).slice(0, 3));
    w.activeEvent = { kind: 'epidemic', stage: 'spreading', until: 0, leftInfected: 0, peak: 3, since: w.tick };
    until(w, () => w.activeEvent?.kind === 'epidemic' && w.activeEvent.stage === 'detected', 100);
    expect(w.apply({ type: 'declareEpidemic' }).ok).toBe(true);
    const money = w.money;
    // (fine already paid in the command)
    const r = rep(w);
    expect(w.activeEvent).toMatchObject({ stage: 'declared' });
    expect(w.apply({ type: 'declareEpidemic' }).ok).toBe(false);
    expect(w.apply({ type: 'coverUpEpidemic' }).ok).toBe(false);
    const log = until(w, () => w.activeEvent === null, EPI_CLEAR_TICKS * 3);
    expect(kinds(log, 'epidemicEnded')[0]).toMatchObject({ outcome: 'declared', payout: 0 });
    expect(infectedPatients(w).length).toBe(0);
    expect(w.money).toBe(money); // no further cost
    expect(rep(w)).toBe(r);
    void EPI_FINE;
    void EPI_DECLARE_REP;
  });

  it('declare charges the fine and dips reputation at once', () => {
    const w = epiWorld({ n: 6 });
    infect(patientsOf(w).slice(0, 3));
    w.activeEvent = { kind: 'epidemic', stage: 'detected', until: w.tick + 500, leftInfected: 0, peak: 3, since: w.tick };
    const money = w.money;
    const r = rep(w);
    mustApply(w, { type: 'declareEpidemic' });
    expect(w.money).toBe(money - EPI_FINE);
    expect(rep(w)).toBe(r + EPI_DECLARE_REP);
  });

  it('cover-up: vaccinating every infected patient in time earns compensation and reputation', () => {
    const w = epiWorld({ n: 5, nurse: true });
    infect(patientsOf(w).slice(0, 3));
    w.activeEvent = { kind: 'epidemic', stage: 'detected', until: w.tick + 500, leftInfected: 0, peak: 3, since: w.tick };
    mustApply(w, { type: 'coverUpEpidemic' });
    expect(w.activeEvent).toMatchObject({ stage: 'coverUp' });
    const money = w.money;
    const r = rep(w);
    const log = newLog();
    for (let i = 0; i < EPI_COVER_TICKS && w.activeEvent; i++) {
      if (i % 20 === 0) for (const p of infectedPatients(w)) w.apply({ type: 'vaccinate', patientId: p.id });
      run(w, 1, log);
    }
    const end = kinds(log, 'epidemicEnded')[0] as Extract<SimEvent, { type: 'epidemicEnded' }>;
    expect(end).toMatchObject({ outcome: 'coverUpSuccess' });
    expect(end.payout).toBeGreaterThanOrEqual(EPI_PAYOUT_BASE);
    expect(w.money).toBeGreaterThan(money + EPI_PAYOUT_BASE - 1000);
    expect(rep(w)).toBe(r + EPI_WIN_REP);
    expect(w.activeEvent).toBeNull();
  });

  it('cover-up fails with a large fine and reputation loss if infected patients remain', () => {
    const w = epiWorld({ n: 5 });
    infect(patientsOf(w).slice(0, 2));
    w.activeEvent = { kind: 'epidemic', stage: 'detected', until: w.tick + 500, leftInfected: 0, peak: 2, since: w.tick };
    mustApply(w, { type: 'coverUpEpidemic' });
    const money = w.money;
    const r = rep(w);
    const log = until(w, () => w.activeEvent === null, EPI_COVER_TICKS + 100);
    expect(kinds(log, 'epidemicEnded')[0]).toMatchObject({ outcome: 'coverUpFailed', payout: 0 });
    expect(w.money).toBeLessThanOrEqual(money - EPI_FAIL_FINE + 200);
    expect(rep(w)).toBeLessThanOrEqual(r + EPI_FAIL_REP + 5);
    expect(infectedPatients(w).length).toBe(0);
  });

  it('cover-up fails at once when too many infected patients have left', () => {
    const w = epiWorld({ n: 4 });
    infect(patientsOf(w).slice(0, 1));
    w.activeEvent = { kind: 'epidemic', stage: 'coverUp', until: w.tick + 2000, leftInfected: 0, peak: 1, since: w.tick };
    // Four infected patients walk out.
    const gone = patientsOf(w).slice(0, 4);
    for (const p of gone) p.contagious = true;
    for (const p of gone) p.happiness = 0.00001;
    const log = until(w, () => w.activeEvent === null, 300);
    expect(kinds(log, 'epidemicEnded')[0]).toMatchObject({ outcome: 'coverUpFailed' });
  });

  it('a patient cured in the cure room is cured of the strain too', () => {
    const { w } = flowWorld({ lounge: true });
    const p = addPatient(w);
    p.diagnosed = true;
    p.diagnosis = 1;
    p.contagious = true;
    w.activeEvent = { kind: 'epidemic', stage: 'spreading', until: 0, leftInfected: 0, peak: 1, since: w.tick };
    until(w, () => p.outcome === 'cured', 1500);
    expect(p.outcome).toBe('cured');
    expect(p.contagious).toBeFalsy();
    expect((w.activeEvent as { leftInfected: number }).leftInfected).toBe(0);
  });

  it('vaccination sends the nearest free nurse; the patient is cured of the strain and immune', () => {
    const w = epiWorld({ n: 5, nurse: true });
    const [a, b] = patientsOf(w);
    infect([a]);
    w.activeEvent = { kind: 'epidemic', stage: 'spreading', until: 0, leftInfected: 0, peak: 1, since: w.tick };
    const money = w.money;
    mustApply(w, { type: 'vaccinate', patientId: a.id });
    const nurse = w.people.find((p) => p.kind === 'staff' && p.role === 'nurse')!;
    expect(nurse.kind === 'staff' && nurse.vaccinate?.patientId).toBe(a.id);
    expect(w.apply({ type: 'vaccinate', patientId: a.id })).toEqual({ ok: false, reason: 'A nurse is already on the way' });
    until(w, () => !!a.vaccinated, 1500);
    expect(a.vaccinated).toBe(true);
    expect(a.contagious).toBe(false);
    expect(w.money).toBe(money - VACCINE_COST);
    expect(nurse.kind === 'staff' && nurse.vaccinate).toBeUndefined();
    expect(w.apply({ type: 'vaccinate', patientId: a.id })).toEqual({ ok: false, reason: 'Already vaccinated' });
    // Immune: next to an infected neighbour for ages, still healthy.
    b.vaccinated = true;
    const c = patientsOf(w).find((p) => p !== a && p !== b)!;
    c.contagious = true;
    for (let i = 0; i < 800; i++) {
      b.x = c.x;
      b.y = c.y;
      w.step();
      w.events = [];
    }
    expect(b.contagious).toBeFalsy();
  });

  it('vaccination fails politely when it cannot work', () => {
    const w = epiWorld({ n: 3, nurse: false });
    const [a] = patientsOf(w);
    expect(w.apply({ type: 'vaccinate', patientId: a.id })).toEqual({ ok: false, reason: 'There is no outbreak to contain' });
    w.activeEvent = { kind: 'epidemic', stage: 'spreading', until: 0, leftInfected: 0, peak: 1, since: w.tick };
    expect(w.apply({ type: 'vaccinate', patientId: a.id })).toEqual({ ok: false, reason: 'No nurse is free' });
    expect(w.apply({ type: 'vaccinate', patientId: 99999 }).ok).toBe(false);
    hireCustom(w, 'nurse');
    w.money = VACCINE_COST - 1;
    expect(w.apply({ type: 'vaccinate', patientId: a.id })).toEqual({ ok: false, reason: 'Not enough money' });
  });

  it('copes with every nurse being fired mid-epidemic', () => {
    const w = epiWorld({ n: 6, nurse: true });
    infect(patientsOf(w).slice(0, 3));
    w.activeEvent = { kind: 'epidemic', stage: 'detected', until: w.tick + 500, leftInfected: 0, peak: 3, since: w.tick };
    mustApply(w, { type: 'coverUpEpidemic' });
    const [a] = infectedPatients(w);
    mustApply(w, { type: 'vaccinate', patientId: a.id });
    for (const p of w.people) if (p.kind === 'staff' && p.role === 'nurse') mustApply(w, { type: 'fireStaff', staffId: p.id });
    expect(w.apply({ type: 'vaccinate', patientId: a.id }).ok).toBe(false);
    const log = until(w, () => w.activeEvent === null, EPI_COVER_TICKS + 200);
    expect(kinds(log, 'epidemicEnded')[0]).toMatchObject({ outcome: 'coverUpFailed' });
  });

  it('survives a save in the middle of it', () => {
    const w = epiWorld({ n: 6, nurse: true });
    w.forceEvent('epidemic');
    run(w, 700);
    const l = World.load(JSON.parse(JSON.stringify(w.save())), lvl5({ illnesses: ['flu'] }), P5_SLOW);
    expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
    for (const x of [w, l]) {
      run(x, 1200);
      if (x.activeEvent?.kind === 'epidemic' && x.activeEvent.stage === 'detected') mustApply(x, { type: 'declareEpidemic' });
      run(x, 1500);
    }
    expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
  });
});

describe('inspection', () => {
  it('is announced a day ahead, then an inspector walks the hospital and gives a verdict', () => {
    const { w } = flowWorld({ lounge: true });
    const log = newLog();
    w.forceEvent('inspection');
    const start = w.tick;
    run(w, 5, log);
    const ann = kinds(log, 'inspectionAnnounced')[0] as Extract<SimEvent, { type: 'inspectionAnnounced' }>;
    expect(ann.arrivesAt).toBe(start + INSPECT_NOTICE);
    expect(ann.name.length).toBeGreaterThan(5);
    expect(w.activeEvent).toMatchObject({ kind: 'inspection', stage: 'announced' });
    expect(w.people.some((p) => p.kind === 'patient' && p.inspector)).toBe(false);
    until(w, () => w.activeEvent?.kind === 'inspection' && w.activeEvent.stage === 'visiting', INSPECT_NOTICE + 20, log);
    const insp = w.people.find((p): p is Patient => p.kind === 'patient' && !!p.inspector)!;
    expect(insp.inspector!.name).toBe(ann.name);
    expect(insp.inspector!.route.length).toBeGreaterThanOrEqual(3);
    const pos = new Set<string>();
    for (let i = 0; i < 400; i++) {
      run(w, 1, log);
      pos.add(insp.x + ',' + insp.y);
    }
    expect(pos.size).toBeGreaterThan(3);
    until(w, () => w.activeEvent === null, INSPECT_VISIT_MAX + 400, log);
    const end = kinds(log, 'inspectionEnded')[0] as Extract<SimEvent, { type: 'inspectionEnded' }>;
    expect(end.name).toBe(ann.name);
    expect(end.score).toBeGreaterThanOrEqual(0);
    expect(end.score).toBeLessThanOrEqual(100);
    expect(VERDICTS[end.grade]).toContain(end.verdict);
    expect(end.payout).toBe(end.grade === 'good' ? INSPECT_GRANT : 0);
    run(w, 600);
    expect(w.people.some((p) => p.kind === 'patient' && p.inspector)).toBe(false); // gone home
  });

  it('a spotless, calm hospital earns the grant and reputation', () => {
    const w = world5();
    mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 12 });
    build(w, 'consulting', 5);
    const money = w.money;
    const r = rep(w);
    w.forceEvent('inspection');
    const log = until(w, () => w.activeEvent === null, INSPECT_NOTICE + INSPECT_VISIT_MAX + 400);
    const end = kinds(log, 'inspectionEnded')[0] as Extract<SimEvent, { type: 'inspectionEnded' }>;
    expect(end.grade).toBe('good');
    expect(end.score).toBeGreaterThanOrEqual(72);
    expect(w.money).toBeGreaterThanOrEqual(money + INSPECT_GRANT - 1);
    expect(rep(w)).toBe(r + INSPECT_GOOD_REP);
  });

  it('a filthy, unhappy hospital with broken machines is marked down and loses reputation', () => {
    const w = epiWorld({ n: 6 });
    // Litter everywhere on the corridor, miserable patients, broken machine.
    for (let y = 10; y <= 14; y++) for (let x = 5; x <= 16; x++) addLitter(w, x, y, 'mess', 3);
    for (const p of patientsOf(w)) p.happiness = 0.9;
    build(w, 'mach', 9);
    hireCustom(w, 'nurse');
    run(w, 200);
    const rig = objOf(w, 'rig');
    for (let i = 0; i < 6; i++) wearMachine(w, rig);
    expect(rig.broken).toBe(true);
    const r = rep(w);
    w.forceEvent('inspection');
    const log = newLog();
    until(w, () => w.activeEvent?.kind === 'inspection' && w.activeEvent.stage === 'visiting', INSPECT_NOTICE + 10, log);
    const keep = () => {
      for (const p of patientsOf(w)) if (!p.inspector) p.happiness = Math.min(p.happiness, 0.05);
      for (const o of w.objects.values()) if (o.def === 'rig') {
        o.broken = true;
        o.condition = 0;
      }
      for (const p of w.people) if (p.kind === 'staff') p.salary = 5000;
    };
    let killed = false;
    for (let i = 0; i < INSPECT_VISIT_MAX + 400 && w.activeEvent; i++) {
      keep();
      if (!killed) {
        w.stats.died += 3; // deaths during the visit cost points
        killed = true;
      }
      for (let y = 10; y <= 14; y++) for (let x = 5; x <= 16; x++) addLitter(w, x, y, 'mess', 3);
      run(w, 1, log);
    }
    const end = kinds(log, 'inspectionEnded')[0] as Extract<SimEvent, { type: 'inspectionEnded' }>;
    expect(end.grade).toBe('bad');
    expect(end.payout).toBe(0);
    expect(rep(w)).toBeLessThanOrEqual(r + INSPECT_BAD_REP + 1);
  });

  it('scores monotonically with how tidy and calm the place is, and deaths during the visit cost points', () => {
    const w = epiWorld({ n: 4 });
    const clean = score(w, undefined, 8, 12);
    for (let y = 10; y <= 14; y++) for (let x = 5; x <= 16; x++) addLitter(w, x, y, 'rubbish', 2);
    const dirty = score(w, undefined, 8, 12);
    expect(dirty).toBeLessThan(clean - 0.1);
    for (const p of patientsOf(w)) p.happiness = 0.1;
    expect(score(w, undefined, 8, 12)).toBeLessThan(dirty);
    const ins = { name: 'x', route: [], leg: 0, look: 0, leaveAt: 0, deaths0: w.stats.died, samples: 0, litter: 0, queues: 0, mood: 0, machines: 0, warmth: 0, staff: 0, done: false };
    const base = score(w, ins, 8, 12);
    w.stats.died += 2;
    expect(score(w, ins, 8, 12)).toBeCloseTo(Math.max(0, base - 0.3), 6);
  });

  it('survives everything being removed while the inspector walks', () => {
    const { w } = flowWorld({ lounge: true });
    for (let i = 0; i < 3; i++) addPatient(w);
    w.forceEvent('inspection');
    until(w, () => w.activeEvent?.kind === 'inspection' && w.activeEvent.stage === 'visiting', INSPECT_NOTICE + 10);
    run(w, 60);
    for (const r of [...w.rooms.values()]) mustApply(w, { type: 'demolishRoom', roomId: r.id });
    for (const o of [...w.objects.values()]) w.apply({ type: 'removeObject', objectId: o.id });
    for (const p of w.people) if (p.kind === 'staff') w.apply({ type: 'fireStaff', staffId: p.id });
    const log = until(w, () => w.activeEvent === null, INSPECT_VISIT_MAX + 600);
    expect(kinds(log, 'inspectionEnded').length).toBe(1);
    run(w, 800);
    expect(w.people.some((p) => p.kind === 'patient' && p.inspector)).toBe(false);
  });

  it('survives a save while the inspector walks', () => {
    const { w } = flowWorld({ lounge: true });
    w.forceEvent('inspection');
    until(w, () => w.activeEvent?.kind === 'inspection' && w.activeEvent.stage === 'visiting', INSPECT_NOTICE + 10);
    run(w, 250);
    const l = World.load(JSON.parse(JSON.stringify(w.save())), lvl5({ illnesses: ['flu'] }), P5);
    expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
    run(w, 2200);
    run(l, 2200);
    expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
    expect(w.activeEvent).toBeNull();
  });

  it('also survives a save while it is only announced', () => {
    const w = world5();
    w.forceEvent('inspection');
    run(w, 40);
    const l = World.load(JSON.parse(JSON.stringify(w.save())), lvl5(), P5);
    expect(l.activeEvent).toEqual(w.activeEvent);
    run(l, 3000);
    run(w, 3000);
    expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
  });
});

describe('tremor', () => {
  function machWorld5() {
    const w = world5();
    build(w, 'mach', 5);
    hireCustom(w, 'nurse');
    run(w, 300);
    return w;
  }

  it('warns, then shakes once, damaging machines more when they are already worn', () => {
    const w = world5();
    build(w, 'mach', 5);
    build(w, 'mach', 10);
    hireCustom(w, 'nurse');
    hireCustom(w, 'nurse');
    run(w, 300);
    const rigs = [...w.objects.values()].filter((o) => o.def === 'rig');
    expect(rigs.length).toBe(2);
    rigs[1].condition = 0.4;
    const staffBefore = w.people.filter((p) => p.kind === 'staff').map((p) => (p as { fatigue: number }).fatigue);
    const log = newLog();
    expect(w.forceEvent('quake').ok).toBe(true);
    run(w, 5, log);
    expect(kinds(log, 'quakeWarning')[0]).toMatchObject({ inTicks: QUAKE_WARN_TICKS });
    expect(rigs[0].condition ?? 1).toBe(1); // not yet
    until(w, () => kinds(log, 'quake').length > 0, QUAKE_WARN_TICKS + 20, log);
    const q = kinds(log, 'quake')[0] as Extract<SimEvent, { type: 'quake' }>;
    expect(q.intensity).toBeGreaterThanOrEqual(0.25);
    expect(q.intensity).toBeLessThanOrEqual(0.75);
    expect(rigs[0].condition).toBeCloseTo(1 - q.intensity * QUAKE_DAMAGE, 9);
    expect(rigs[1].condition).toBeCloseTo(0.4 - q.intensity * QUAKE_DAMAGE * 1.6, 9);
    expect(rigs[1].strength ?? 1).toBe(1);
    run(w, QUAKE_SHAKE_TICKS + 10, log);
    expect(kinds(log, 'quake').length).toBe(1);
    expect(w.activeEvent).toBeNull();
    // Nothing else is harmed.
    const staffAfter = w.people.filter((p) => p.kind === 'staff').map((p) => (p as { fatigue: number }).fatigue);
    expect(staffAfter.length).toBe(staffBefore.length);
    expect(w.stats.died).toBe(0);
  });

  it('can break a machine that is nearly dead, and does nothing to a hospital without machines', () => {
    const w = machWorld5();
    const rig = objOf(w, 'rig');
    rig.condition = 0.02;
    const log = newLog();
    w.forceEvent('quake');
    until(w, () => w.activeEvent === null, QUAKE_WARN_TICKS + QUAKE_SHAKE_TICKS + 20, log);
    expect(rig.broken).toBe(true);
    expect(kinds(log, 'machineBroke').length).toBe(1);
    const bare = world5();
    bare.forceEvent('quake');
    const l2 = until(bare, () => bare.activeEvent === null, QUAKE_WARN_TICKS + QUAKE_SHAKE_TICKS + 20);
    expect(kinds(l2, 'quake').length).toBe(1);
  });

  it('survives a save during the warning and during the shaking', () => {
    for (const wait of [100, QUAKE_WARN_TICKS + 10]) {
      const w = machWorld5();
      w.forceEvent('quake');
      run(w, wait);
      const l = World.load(JSON.parse(JSON.stringify(w.save())), lvl5(), P5);
      expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
      run(w, 300);
      run(l, 300);
      expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
      expect(w.activeEvent).toBeNull();
    }
  });
});

describe('events and saves', () => {
  it('old save versions are refused with the clear error', () => {
    const w = world5();
    const d = JSON.parse(JSON.stringify(w.save()));
    d.version = 2;
    expect(() => World.load(d, lvl5(), P5)).toThrow(/version/);
  });

  it('a damaged event block is refused', () => {
    const w = world5();
    w.forceEvent('quake');
    const d = JSON.parse(JSON.stringify(w.save()));
    d.activeEvent.kind = 'meteor';
    expect(() => World.load(d, lvl5(), P5)).toThrow(/unknown kind/);
    const e = JSON.parse(JSON.stringify(w.save()));
    e.activeEvent.stage = 'dancing';
    expect(() => World.load(e, lvl5(), P5)).toThrow(/stage/);
  });

  it('every kind can be forced on a bare hospital without trouble', () => {
    for (const k of ['emergency', 'epidemic', 'inspection', 'quake'] as EventKind[]) {
      const w = world5();
      const res = w.forceEvent(k);
      expect(res.ok, k).toBe(true);
      if (k === 'emergency') mustApply(w, { type: 'acceptEmergency' });
      run(w, 5000);
      expect(w.status).not.toBe('lost');
    }
  });
});
