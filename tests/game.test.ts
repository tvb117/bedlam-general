import { describe, expect, it } from 'vitest';
import { TRIAL_WING } from '../src/content/levels';
import type { Patient, Staff } from '../src/sim/types';
import { reachFromEntrance } from '../src/sim/objects';
import { buildStarter, hire, invariantProblems, mustApply, newWorld, run } from './scenario';
import type { RunLog } from './scenario';

const BUILD_COST = 2500 + 3000 + 1500 + 300; // consulting + dispensary + lounge + reception desk

function patients(w: ReturnType<typeof newWorld>): Patient[] {
  return w.people.filter((p): p is Patient => p.kind === 'patient');
}
function staff(w: ReturnType<typeof newWorld>): Staff[] {
  return w.people.filter((p): p is Staff => p.kind === 'staff');
}

describe('hiring', () => {
  it('keeps about three candidates per role with sensible stats', () => {
    const w = newWorld(5);
    for (const role of ['doctor', 'nurse', 'receptionist', 'handyman'] as const) {
      const list = w.candidates.filter((c) => c.role === role);
      expect(list.length).toBe(3);
      for (const c of list) {
        expect(c.ability).toBeGreaterThanOrEqual(0);
        expect(c.ability).toBeLessThanOrEqual(1);
        expect(c.salary).toBeGreaterThan(0);
        expect(c.name.length).toBeGreaterThan(3);
      }
    }
    const ids = w.candidates.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('salary scales with ability', () => {
    const w = newWorld(5);
    for (let i = 0; i < 20; i++) run(w, 3000, undefined, false);
    for (const role of ['doctor', 'nurse'] as const) {
      const list = w.candidates.filter((c) => c.role === role).sort((a, b) => a.ability - b.ability);
      expect(list[0].salary).toBeLessThanOrEqual(list[list.length - 1].salary);
    }
  });

  it('hiring moves the candidate to the entrance as staff and restocks the pool', () => {
    const w = newWorld(5);
    const c = w.candidates.find((k) => k.role === 'doctor')!;
    mustApply(w, { type: 'hireStaff', candidateId: c.id });
    const s = staff(w)[0];
    expect(s.name).toBe(c.name);
    expect(s.salary).toBe(c.salary);
    expect(s.ability).toBe(c.ability);
    expect([s.x, s.y]).toEqual([TRIAL_WING.entrance.x, TRIAL_WING.entrance.y]);
    expect(w.candidates.find((k) => k.id === c.id)).toBeUndefined();
    expect(w.candidates.filter((k) => k.role === 'doctor').length).toBe(3);
    expect(w.apply({ type: 'hireStaff', candidateId: c.id }).ok).toBe(false);
  });

  it('firing makes staff walk out and disappear, and unassigns them', () => {
    const w = newWorld(5);
    buildStarter(w);
    run(w, 600);
    const doc = staff(w).find((s) => s.role === 'doctor')!;
    expect(doc.state).toBe('working');
    expect(w.rooms.get(1)!.staff).toEqual([doc.id]);
    mustApply(w, { type: 'fireStaff', staffId: doc.id });
    expect(w.rooms.get(1)!.staff).toEqual([]);
    expect(staff(w).some((s) => s.id === doc.id)).toBe(true); // still walking out
    run(w, 600);
    expect(staff(w).some((s) => s.id === doc.id)).toBe(false);
    expect(w.apply({ type: 'fireStaff', staffId: doc.id }).ok).toBe(false);
  });

  it('pays salaries at each month end and rolls the month figures over', () => {
    const w = newWorld(5);
    hire(w, 'doctor');
    hire(w, 'nurse');
    const total = staff(w).reduce((n, s) => n + s.salary, 0);
    const start = w.money;
    run(w, 2999);
    expect(w.money).toBe(start);
    run(w, 1);
    expect(w.money).toBe(start - total);
    expect(w.stats.monthExpenses).toBe(0);
    expect(w.stats.lastMonthExpenses).toBe(total);
  });
});

describe('staff behaviour', () => {
  it('assigns the nearest idle staff to unstaffed posts and puts them to work', () => {
    const w = newWorld(2);
    buildStarter(w);
    run(w, 800);
    for (const s of staff(w)) {
      expect(s.state).toBe('working');
    }
    const desk = [...w.objects.values()].find((o) => o.def === 'reception_desk')!;
    const recep = staff(w).find((s) => s.role === 'receptionist')!;
    expect(desk.staffId).toBe(recep.id);
    expect([recep.x, recep.y]).toEqual([desk.x, desk.y - 1]);
    const doc = staff(w).find((s) => s.role === 'doctor')!;
    const cons = [...w.rooms.values()].find((r) => r.def === 'consulting')!;
    expect(w.grid.roomAt(doc.x, doc.y)).toBe(cons.id); // between patients the doctor busies themselves inside the room
  });

  it('handymen wander without trouble', () => {
    const w = newWorld(2);
    hire(w, 'handyman');
    const seen = new Set<number>();
    for (let t = 0; t < 2000; t++) {
      w.step();
      const h = staff(w)[0];
      expect(h.state).toBe('idle');
      seen.add(h.x * 100 + h.y);
    }
    expect(seen.size).toBeGreaterThan(5);
  });

  it('tired staff rest in the lounge and come back', () => {
    const w = newWorld(3);
    buildStarter(w, { lounge: true });
    run(w, 600);
    const doc = staff(w).find((s) => s.role === 'doctor')!;
    doc.fatigue = 0.9;
    const states = new Set<string>();
    for (let t = 0; t < 1500; t++) {
      w.step();
      states.add(doc.state);
      w.events = [];
    }
    expect(states.has('resting')).toBe(true);
    expect(doc.state).toBe('working');
    expect(doc.fatigue).toBeLessThan(0.5);
  });

  it('warns when a room has no staff', () => {
    const w = newWorld(3);
    mustApply(w, { type: 'buildRoom', def: 'consulting', x: 6, y: 6, w: 4, h: 4, door: { x: 7, y: 9, side: 's' } });
    for (let t = 0; t < 20; t++) w.step();
    const notices = w.events.filter((e) => e.type === 'notice').map((e) => (e as { text: string }).text);
    expect(notices).toContain('No doctor for the Consulting Room');
  });
});

describe('patient flow', () => {
  it('no patients turn up before there is a reception desk', () => {
    const w = newWorld(4);
    run(w, 3000);
    expect(patients(w).length).toBe(0);
  });

  it('patients wait near the entrance when the desk is unmanned, then give up', () => {
    const w = newWorld(4);
    mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 15 });
    run(w, 800);
    const ps = patients(w);
    expect(ps.length).toBeGreaterThan(0);
    for (const p of ps) {
      expect(p.state).toBe('arriving');
      expect(Math.abs(p.x - TRIAL_WING.entrance.x) + Math.abs(p.y - TRIAL_WING.entrance.y)).toBeLessThan(8);
    }
    run(w, 6000);
    expect(w.stats.gaveUp).toBeGreaterThan(0);
    expect(w.stats.cured).toBe(0);
  });

  it('patients sit on a bench while waiting for a room that is not there', () => {
    const w = newWorld(4);
    mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 15 });
    mustApply(w, { type: 'placeObject', def: 'bench', x: 16, y: 18 });
    hire(w, 'receptionist');
    const log: RunLog = { events: [], moneyIn: 0 };
    run(w, 1500, log);
    const bench = [...w.objects.values()].find((o) => o.def === 'bench')!;
    expect(bench.userId).not.toBe(0);
    const sitter = patients(w).find((p) => p.id === bench.userId)!;
    expect([sitter.x, sitter.y]).toEqual([bench.x, bench.y]);
    const notices = log.events.filter((e) => e.type === 'notice');
    expect(notices.some((e) => (e as { text: string }).text.includes('Consulting Room'))).toBe(true);
  });

  it('a hospital with reception, consulting and dispensary cures patients and the books balance', () => {
    const w = newWorld(11);
    const start = w.money;
    buildStarter(w, { lounge: true });
    const log: RunLog = { events: [], moneyIn: 0 };
    run(w, 20000, log);

    expect(w.stats.cured).toBeGreaterThanOrEqual(25);
    // One consulting room and one dispensary are swamped by the busier arrival rate, so some give up.
    expect(w.stats.died + w.stats.gaveUp).toBeLessThanOrEqual(Math.ceil(w.stats.cured * 0.8));
    expect(log.events.filter((e) => e.type === 'cured').length).toBe(w.stats.cured);
    expect(log.events.filter((e) => e.type === 'died').length).toBe(w.stats.died);

    const salaries = staff(w).reduce((n, s) => n + s.salary, 0);
    const months = Math.floor(20000 / 3000);
    expect(w.money).toBe(start - BUILD_COST - months * salaries + log.moneyIn);
    expect(log.moneyIn).toBeGreaterThan(w.stats.cured * 300);

    for (const e of log.events) {
      if (e.type === 'money') {
        expect(e.amount).toBeGreaterThan(0);
        expect(w.grid.isOwned(e.x, e.y)).toBe(true);
      }
    }
    expect(invariantProblems(w)).toEqual([]);
    for (const p of patients(w)) {
      if (p.outcome === 'cured') expect(p.state).toBe('leaving');
    }
    // Cured patients really leave.
    expect(patients(w).length).toBeLessThan(30);
  });

  it('is mildly profitable over a few months', () => {
    for (const seed of [1, 2, 6]) {
      const w = newWorld(seed);
      buildStarter(w);
      const afterBuild = w.money;
      run(w, 9000, undefined, false);
      expect(w.money, 'seed ' + seed).toBeGreaterThan(afterBuild);
    }
  });

  it('lines patients up outside the door without stacking them on one tile where there is room', () => {
    const w = newWorld(8);
    buildStarter(w);
    let maxQueue = 0;
    for (let t = 0; t < 8000; t++) {
      w.step();
      w.events = [];
      const room = w.rooms.get(1)!;
      if (room.queue.length > maxQueue) maxQueue = room.queue.length;
      if (room.queue.length >= 3) {
        const settled = room.queue.map((id) => w.getPerson(id)!).filter((p) => p.path.length === 0);
        const tiles = new Set(settled.map((p) => p.x + ',' + p.y));
        expect(tiles.size).toBe(settled.length);
      }
    }
  });

  it('each diagnosis visit charges the room fee and the cure charges the illness fee', () => {
    const w = newWorld(9);
    buildStarter(w);
    const log: RunLog = { events: [], moneyIn: 0 };
    run(w, 6000, log);
    const amounts = new Set(log.events.filter((e) => e.type === 'money').map((e) => (e as { amount: number }).amount));
    expect(amounts.has(100)).toBe(true); // consulting fee
    const fees = Object.values(w.content.illnesses).map((i) => i.fee);
    expect([...amounts].some((a) => fees.includes(a))).toBe(true);
  });
});

describe('determinism', () => {
  function play(seed: number): string {
    const w = newWorld(seed);
    buildStarter(w, { lounge: true });
    run(w, 6000, undefined, false);
    mustApply(w, { type: 'placeObject', def: 'bench', x: 16, y: 18 });
    hire(w, 'handyman');
    run(w, 6000, undefined, false);
    return JSON.stringify(w.snapshot());
  }

  it('same seed and commands give an identical snapshot', () => {
    const a = play(21);
    expect(play(21)).toBe(a);
    expect(a.length).toBeGreaterThan(1000);
  });

  it('different seeds diverge', () => {
    expect(play(21)).not.toBe(play(22));
  });
});

describe('robustness', () => {
  /** A busy hospital two months in, with people in every stage. */
  function busy(seed: number) {
    const w = newWorld(seed);
    buildStarter(w, { lounge: true });
    mustApply(w, { type: 'placeObject', def: 'bench', x: 16, y: 18 });
    mustApply(w, { type: 'placeObject', def: 'bench', x: 17, y: 18 });
    run(w, 4000);
    return w;
  }

  it('survives demolishing a room with patients inside and queueing', () => {
    const w = busy(31);
    const room = w.rooms.get(1)!;
    expect(room.queue.length + room.occupants.length).toBeGreaterThan(0);
    mustApply(w, { type: 'demolishRoom', roomId: 1 });
    run(w, 300);
    for (const p of patients(w)) expect(p.roomId).not.toBe(1);
    // Patients re-plan: without a consulting room they wait, then rebuild and carry on.
    mustApply(w, { type: 'buildRoom', def: 'consulting', x: 6, y: 6, w: 4, h: 4, door: { x: 7, y: 9, side: 's' } });
    const curedBefore = w.stats.cured;
    run(w, 4000);
    expect(w.stats.cured).toBeGreaterThan(curedBefore);
  });

  it('survives firing working staff mid-visit', () => {
    const w = busy(32);
    const doc = staff(w).find((s) => s.role === 'doctor')!;
    // Wait for someone to be mid-visit with the doctor.
    for (let t = 0; t < 2000 && w.rooms.get(1)!.occupants.length === 0; t++) run(w, 1);
    expect(w.rooms.get(1)!.occupants.length).toBeGreaterThan(0);
    mustApply(w, { type: 'fireStaff', staffId: doc.id });
    run(w, 400);
    expect(w.rooms.get(1)!.occupants).toEqual([]);
    expect(w.rooms.get(1)!.queue).toEqual([]);
    hire(w, 'doctor');
    const curedBefore = w.stats.cured;
    run(w, 4000);
    expect(w.stats.cured).toBeGreaterThan(curedBefore);
  });

  it('survives firing the receptionist and nurse', () => {
    const w = busy(33);
    for (const s of staff(w)) if (s.role !== 'doctor') mustApply(w, { type: 'fireStaff', staffId: s.id });
    run(w, 1500);
    hire(w, 'receptionist');
    hire(w, 'nurse');
    const curedBefore = w.stats.cured;
    run(w, 5000);
    expect(w.stats.cured).toBeGreaterThan(curedBefore);
  });

  it('survives removing the reception desk while patients queue at it', () => {
    const w = busy(34);
    const desk = [...w.objects.values()].find((o) => o.def === 'reception_desk')!;
    for (let t = 0; t < 3000 && (desk.queue?.length ?? 0) === 0; t++) run(w, 1);
    mustApply(w, { type: 'removeObject', objectId: desk.id });
    run(w, 600);
    const recep = staff(w).find((s) => s.role === 'receptionist')!;
    expect(recep.objectId).toBe(0);
    expect(recep.state).toBe('idle');
    mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 15 });
    const curedBefore = w.stats.cured;
    run(w, 4000);
    expect(w.stats.cured).toBeGreaterThan(curedBefore);
  });

  it('survives removing a bench someone is sitting on', () => {
    const w = newWorld(35);
    mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 15 });
    mustApply(w, { type: 'placeObject', def: 'bench', x: 16, y: 18 });
    hire(w, 'receptionist');
    run(w, 1500);
    const bench = [...w.objects.values()].find((o) => o.def === 'bench')!;
    expect(bench.userId).not.toBe(0);
    mustApply(w, { type: 'removeObject', objectId: bench.id });
    run(w, 500);
  });

  it('survives demolishing the lounge while staff rest in it', () => {
    const w = busy(36);
    for (const s of staff(w)) s.fatigue = 0.9;
    for (let t = 0; t < 600 && !staff(w).some((s) => s.state === 'resting' || s.state === 'toRest'); t++) run(w, 1);
    expect(staff(w).some((s) => s.state === 'resting' || s.state === 'toRest')).toBe(true);
    mustApply(w, { type: 'demolishRoom', roomId: 3 });
    run(w, 1500);
    for (const s of staff(w)) expect(s.restObjectId ?? 0).toBe(0);
  });

  it('survives demolishing everything', () => {
    const w = busy(37);
    for (const id of [...w.rooms.keys()]) mustApply(w, { type: 'demolishRoom', roomId: id });
    run(w, 3000);
    expect(w.rooms.size).toBe(0);
    for (const o of [...w.objects.values()]) mustApply(w, { type: 'removeObject', objectId: o.id });
    run(w, 3000);
  });

  it('does not let the player box a room in', () => {
    const w = newWorld(38);
    mustApply(w, { type: 'buildRoom', def: 'consulting', x: 6, y: 6, w: 4, h: 4, door: { x: 7, y: 9, side: 's' } });
    expect(w.apply({ type: 'placeObject', def: 'plant', x: 7, y: 10 }).ok).toBe(false);
    // Plants on the three other sides of the door front would seal it in; the last one must be refused.
    const results = [[6, 10], [8, 10], [7, 11]].map(([x, y]) => w.apply({ type: 'placeObject', def: 'plant', x, y }).ok);
    expect(results.filter((ok) => !ok).length).toBeGreaterThanOrEqual(1);
    const reach = reachFromEntrance(w);
    expect(reach[w.grid.idx(7, 10)]).toBe(1);
    run(w, 200);
  });

  it('stays sane over a long chaotic game', () => {
    const w = newWorld(40);
    buildStarter(w, { lounge: true });
    const cmds = [
      () => w.apply({ type: 'buildRoom', def: 'ward', x: 6, y: 11, w: 6, h: 5, door: { x: 8, y: 11, side: 'n' } }),
      () => w.apply({ type: 'demolishRoom', roomId: 2 }),
      () => w.apply({ type: 'hireStaff', candidateId: w.candidates[w.rng.int(w.candidates.length)].id }),
      () => w.apply({ type: 'fireStaff', staffId: staff(w)[w.rng.int(Math.max(1, staff(w).length))]?.id ?? 0 }),
      () => w.apply({ type: 'placeObject', def: 'bench', x: 14 + w.rng.int(8), y: 12 + w.rng.int(8) }),
      () => w.apply({ type: 'buildRoom', def: 'dispensary', x: 11, y: 6, w: 4, h: 4, door: { x: 12, y: 9, side: 's' } }),
    ];
    for (let t = 0; t < 12000; t++) {
      if (t % 500 === 250) cmds[w.rng.int(cmds.length)]();
      w.step();
      w.events = [];
      const bad = invariantProblems(w);
      if (bad.length > 0) throw new Error('tick ' + w.tick + ': ' + bad.join('; '));
    }
  });
});
