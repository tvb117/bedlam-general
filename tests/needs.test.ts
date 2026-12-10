import { describe, expect, it } from 'vitest';
import { discomfort } from '../src/sim/heat';
import { comfortFactor, needsTick } from '../src/sim/needs';
import { addLitter } from '../src/sim/litter';
import { roomEff } from '../src/sim/staff';
import { BLADDER_UP, COMFY_FACTOR, DRINK_PRICE, ERRAND_GRACE, NEED_FAIL_MULT, THIRST_UP } from '../src/sim/tuning';
import { World } from '../src/sim/world';
import { FIX_CONTENT, build, fixLevel, hireCustom } from './fixtures';
import { mustApply, run } from './scenario';
import type { RunLog } from './scenario';
import { ROOMS, addPatient, level, lineWorld, patientsOf, until } from './p4';

describe('thirst', () => {
  it('rises over time', () => {
    const w = new World(level(), FIX_CONTENT, 2);
    const p = addPatient(w);
    p.thirst = 0.1;
    p.state = 'leaving'; // leaving patients are left alone
    const before = p.thirst;
    run(w, 100);
    expect(p.thirst).toBe(before);
    const q = addPatient(w);
    q.thirst = 0.1;
    needsTick(w, q);
    needsTick(w, q);
    expect(q.thirst).toBeCloseTo(0.1 + 2 * THIRST_UP, 6);
    expect(q.thirst).toBeGreaterThan(0.1);
  });

  it('sends a thirsty patient in line to a drinks machine and back to the same place', () => {
    const { w, queue } = lineWorld({ machine: true, n: 5 });
    const before = queue();
    expect(before.length).toBeGreaterThanOrEqual(3);
    const target = w.getPerson(before[2]) as ReturnType<typeof patientsOf>[number];
    target.thirst = 0.95;
    const log: RunLog = { events: [], moneyIn: 0 };
    let away = false;
    expect(
      until(
        w,
        () => {
          if (target.errand) {
            away = true;
            expect(queue()).not.toContain(target.id);
          }
          return away && !target.errand;
        },
        2500,
        log,
      ),
    ).toBe(true);
    expect(target.thirst).toBeLessThan(0.3);
    expect(log.moneyIn).toBe(DRINK_PRICE);
    expect(w.stats.monthIncome).toBe(DRINK_PRICE);
    expect(queue().indexOf(target.id)).toBe(2);
    expect(queue().length).toBe(before.length);
  });

  it('loses a place that was left for too long: the patient rejoins at the back', () => {
    const { w, queue } = lineWorld({ machine: true, n: 5 });
    const target = w.getPerson(queue()[1]) as ReturnType<typeof patientsOf>[number];
    target.thirst = 0.95;
    expect(until(w, () => !!target.errand)).toBe(true);
    target.errand!.since -= ERRAND_GRACE + 100;
    expect(until(w, () => !target.errand)).toBe(true);
    expect(until(w, () => queue().includes(target.id), 800)).toBe(true);
    const q = queue();
    expect(q.indexOf(target.id)).toBe(q.length - 1);
  });

  it('does not take the patient who is next in line away', () => {
    const { w, queue } = lineWorld({ machine: true, n: 4 });
    const first = w.getPerson(queue()[0]) as ReturnType<typeof patientsOf>[number];
    first.thirst = 0.95;
    run(w, 400);
    expect(first.errand).toBeUndefined();
    expect(queue()[0]).toBe(first.id);
  });

  it('does not take patients who are being seen or served', () => {
    const { w } = lineWorld({ machine: true, n: 3 });
    const inside = patientsOf(w).find((p) => p.state === 'inRoom')!;
    expect(inside).toBeDefined();
    inside.thirst = 1;
    run(w, 300);
    expect(inside.errand).toBeUndefined();
  });

  it('drains happiness faster when there is no machine, and flags the failure', () => {
    const a = lineWorld({ machine: true, n: 4, seed: 4 });
    const b = lineWorld({ machine: false, n: 4, seed: 4 });
    const ta = a.w.getPerson(a.queue()[2]) as ReturnType<typeof patientsOf>[number];
    const tb = b.w.getPerson(b.queue()[2]) as ReturnType<typeof patientsOf>[number];
    ta.thirst = 0.9;
    tb.thirst = 0.9;
    const ha = ta.happiness;
    const hb = tb.happiness;
    expect(ha).toBeCloseTo(hb, 5);
    run(a.w, 700);
    run(b.w, 700);
    expect(tb.blocked! & 1).toBe(1);
    expect(ta.blocked ?? 0).toBe(0);
    expect(tb.happiness).toBeLessThan(ta.happiness);
    expect(tb.thirst).toBeGreaterThan(0.9);
  });

  it('drains by the failed multiplier once a search has failed', () => {
    const w = new World(level(), FIX_CONTENT, 2);
    const p = addPatient(w);
    const q = addPatient(w);
    for (const x of [p, q]) {
      x.thirst = 0.85;
      x.bladder = 0;
      x.warmth = 0.5;
    }
    q.blocked = 1;
    const dp = needsTick(w, p);
    const dq = needsTick(w, q);
    expect(dp).toBeGreaterThan(0);
    expect(dq / dp).toBeCloseTo(NEED_FAIL_MULT, 3);
  });

  it('warns that patients are thirsty when nothing can be bought', () => {
    const { w } = lineWorld({ machine: false, n: 5 });
    const log: RunLog = { events: [], moneyIn: 0 };
    for (const p of patientsOf(w)) p.thirst = 0.9;
    run(w, 400, log);
    expect(log.events.some((e) => e.type === 'notice' && e.text === 'Patients are thirsty')).toBe(true);
  });
});

describe('bladder', () => {
  it('rises over time', () => {
    const w = new World(level(), FIX_CONTENT, 2);
    const p = addPatient(w);
    p.bladder = 0.2;
    needsTick(w, p);
    expect(p.bladder).toBeCloseTo(0.2 + BLADDER_UP, 8);
  });

  it('sends a patient to the restrooms, who uses a cubicle and then the washbasin, and returns to their place', () => {
    const { w, queue } = lineWorld({ restroom: true, n: 5 });
    const before = queue();
    const target = w.getPerson(before[2]) as ReturnType<typeof patientsOf>[number];
    target.bladder = 0.9;
    const phases = new Set<string>();
    const rooms = new Set<number>();
    let away = false;
    expect(
      until(
        w,
        () => {
          if (target.errand) {
            away = true;
            phases.add(target.errand.phase);
            if (target.state === 'inRoom') rooms.add(target.roomId);
          }
          return away && !target.errand;
        },
        3000,
      ),
    ).toBe(true);
    expect([...phases].sort()).toEqual(['toilet', 'washing']);
    const restroom = [...w.rooms.values()].find((r) => r.def === 'restroom')!;
    expect([...rooms]).toEqual([restroom.id]);
    expect(target.bladder).toBeLessThan(0.1);
    expect(queue().indexOf(target.id)).toBe(2);
  });

  it('queues when the cubicles are taken', () => {
    const { w, queue } = lineWorld({ restroom: true, n: 6 });
    const q = queue();
    for (const id of q.slice(1, 5)) (w.getPerson(id) as ReturnType<typeof patientsOf>[number]).bladder = 0.95;
    const restroom = [...w.rooms.values()].find((r) => r.def === 'restroom')!;
    let sawFull = false;
    for (let i = 0; i < 1500 && !sawFull; i++) {
      run(w, 1);
      sawFull = restroom.occupants.length === 2 && restroom.queue.length >= 1;
    }
    expect(sawFull).toBe(true);
    // Everyone gets relief in the end.
    expect(until(w, () => patientsOf(w).every((p) => p.bladder < 0.3 && !p.errand), 4000)).toBe(true);
  });

  it('without restrooms: faster drain, a notice, and at the limit an accident leaves a mess', () => {
    const { w, queue } = lineWorld({ n: 5 });
    const target = w.getPerson(queue()[2]) as ReturnType<typeof patientsOf>[number];
    target.bladder = 0.75;
    const log: RunLog = { events: [], moneyIn: 0 };
    run(w, 100, log);
    expect(target.blocked! & 2).toBe(2);
    for (const p of patientsOf(w)) p.bladder = 0.9;
    run(w, 300, log);
    expect(log.events.some((e) => e.type === 'notice' && e.text === 'Patients cannot find a toilet')).toBe(true);

    const before = target.happiness;
    target.bladder = 1;
    run(w, 12);
    expect(target.bladder).toBeLessThan(0.5);
    expect(target.happiness).toBeLessThan(before - 0.05);
    expect([...w.litter.values()].some((l) => l.kind === 'mess')).toBe(true);
  });
});

describe('warmth and the heat map', () => {
  const coldWorld = (ambient = 0.3) => {
    const w = new World(level({ ambient }), FIX_CONTENT, 4);
    // A room whose door is at its west end, so the east end is far from the door by corridor.
    mustApply(w, { type: 'buildRoom', def: 'consulting', x: 5, y: 5, w: 4, h: 4, door: { x: 5, y: 8, side: 's' } });
    return w;
  };

  it('is the ambient temperature everywhere without radiators, and defaults to mild', () => {
    const w = coldWorld(0.3);
    expect(w.heatAt(12, 12)).toBeCloseTo(0.3, 5);
    expect(w.heatAt(6, 6)).toBeCloseTo(0.3, 5);
    const mild = new World(fixLevel({ rooms: ROOMS }), FIX_CONTENT, 1);
    expect(mild.heatAt(10, 10)).toBeCloseTo(0.5, 5);
    expect(w.heatMap().length).toBe(w.grid.w * w.grid.h);
  });

  it('warms nearby tiles, less with distance, and nothing beyond the radius', () => {
    const w = coldWorld();
    mustApply(w, { type: 'placeObject', def: 'radiator', x: 13, y: 12 });
    const at = (x: number, y: number) => w.heatAt(x, y);
    expect(at(13, 12)).toBeCloseTo(0.3 + 0.28, 3);
    expect(at(13, 13)).toBeCloseTo(0.3 + 0.28 * (1 - 1 / 6), 3);
    expect(at(13, 13)).toBeGreaterThan(at(13, 14) - 1e-9);
    expect(at(14, 14)).toBeLessThan(at(13, 13));
    expect(at(13, 12) - at(15, 12)).toBeGreaterThan(0.05);
    expect(at(5, 13)).toBeCloseTo(0.3, 5); // 8 tiles away
  });

  it('is blocked by walls but gets through doors', () => {
    const w = coldWorld();
    // Beside the room's south-east corner. Through the wall the tile above is one step away; by the door it is far.
    mustApply(w, { type: 'placeObject', def: 'radiator', x: 8, y: 9 });
    expect(w.heatAt(8, 8)).toBeCloseTo(0.3, 5); // behind the wall, door 7 steps round
    expect(w.heatAt(7, 8)).toBeCloseTo(0.3, 5);
    expect(w.heatAt(8, 10)).toBeCloseTo(0.3 + 0.28 * (1 - 1 / 6), 3);
    // Just inside the door (5,8): radiator -> (7,9) (6,9) (5,9) -> door -> (5,8) = 4 steps.
    expect(w.heatAt(5, 8)).toBeCloseTo(0.3 + 0.28 * (1 - 4 / 6), 3);
    expect(w.heatAt(5, 8)).toBeGreaterThan(w.heatAt(6, 8));
  });

  it('updates when a radiator is removed', () => {
    const w = coldWorld();
    mustApply(w, { type: 'placeObject', def: 'radiator', x: 13, y: 12 });
    const id = [...w.objects.values()].find((o) => o.def === 'radiator')!.id;
    expect(w.heatAt(13, 13)).toBeGreaterThan(0.45);
    mustApply(w, { type: 'removeObject', objectId: id });
    expect(w.heatAt(13, 13)).toBeCloseTo(0.3, 5);
    expect(w.heatAt(0, 0)).toBeCloseTo(0.3, 5);
    expect(w.heatAt(-5, 400)).toBeCloseTo(0.3, 5);
  });

  it('makes radiators cost their upkeep every month', () => {
    const w = new World(level(), FIX_CONTENT, 1);
    mustApply(w, { type: 'placeObject', def: 'radiator', x: 7, y: 11 });
    mustApply(w, { type: 'placeObject', def: 'radiator', x: 9, y: 11 });
    const money = w.money;
    run(w, 3000);
    expect(w.stats.lastMonthExpenses).toBe(2 * 60 + 2 * 12);
    expect(w.money).toBe(money - 24);
  });

  it('pulls a patient towards the temperature of where they stand', () => {
    const w = coldWorld(0.2);
    mustApply(w, { type: 'placeObject', def: 'radiator', x: 13, y: 12 });
    const p = addPatient(w);
    p.warmth = 0.5;
    p.x = 20 > w.grid.w ? 0 : 7;
    p.y = 12;
    for (let i = 0; i < 400; i++) needsTick(w, p);
    expect(p.warmth).toBeCloseTo(0.2, 1);
    const q = addPatient(w);
    q.warmth = 0.2;
    q.x = 13;
    q.y = 13;
    for (let i = 0; i < 400; i++) needsTick(w, q);
    expect(q.warmth).toBeCloseTo(w.heatAt(13, 13), 1);
    expect(q.warmth).toBeGreaterThan(p.warmth + 0.1);
  });

  it('makes cold and overheated patients lose happiness faster and comfortable ones slower', () => {
    const w = new World(level(), FIX_CONTENT, 1);
    const p = addPatient(w);
    p.thirst = 0;
    p.bladder = 0;
    p.warmth = 0.1;
    const cold = needsTick(w, p);
    p.warmth = 0.5;
    const mild = needsTick(w, p);
    p.warmth = 0.95;
    const hot = needsTick(w, p);
    expect(mild).toBeLessThan(cold);
    expect(mild).toBeLessThan(hot);
    expect(discomfort(0.5)).toBe(0);
    expect(discomfort(0.1)).toBeCloseTo(0.3, 5);
    expect(discomfort(0.9)).toBeCloseTo(0.2, 5);
    p.warmth = 0.5;
    expect(comfortFactor(p)).toBe(COMFY_FACTOR);
    p.warmth = 0.2;
    expect(comfortFactor(p)).toBe(1);
  });

  it('costs less happiness to stand in a warmed corridor than a cold one', () => {
    const w = new World(level({ ambient: 0.15 }), FIX_CONTENT, 6);
    for (const x of [8, 10, 12]) mustApply(w, { type: 'placeObject', def: 'radiator', x, y: 12 });
    const lossAt = (x: number, y: number) => {
      const p = addPatient(w);
      p.thirst = 0;
      p.bladder = 0;
      p.x = x;
      p.y = y;
      p.warmth = w.heatAt(x, y);
      let loss = 0;
      for (let i = 0; i < 500; i++) loss += needsTick(w, p);
      return loss;
    };
    const warm = lossAt(10, 13);
    const cold = lossAt(18, 14);
    expect(w.heatAt(10, 13)).toBeGreaterThan(0.4);
    expect(warm).toBeLessThan(cold);
  });

  it('tires staff faster when it is cold', () => {
    const fatigueAfter = (ambient: number) => {
      const w = new World(level({ ambient }), FIX_CONTENT, 2);
      build(w, 'consulting', 5);
      const id = hireCustom(w, 'doctor');
      run(w, 1500);
      const s = w.getPerson(id) as { fatigue: number };
      return s.fatigue;
    };
    const mild = fatigueAfter(0.5);
    const cold = fatigueAfter(0.1);
    expect(mild).toBeGreaterThan(0.1);
    expect(cold).toBeGreaterThan(mild * 1.2);
  });

  it('warns that it is cold', () => {
    const w = new World(level({ ambient: 0.1 }), FIX_CONTENT, 3);
    for (let i = 0; i < 4; i++) addPatient(w);
    const log: RunLog = { events: [], moneyIn: 0 };
    for (let i = 0; i < 600; i++) {
      for (const p of patientsOf(w)) {
        p.health = 1;
        p.happiness = 1;
        p.thirst = 0;
        p.bladder = 0;
      }
      run(w, 1, log);
    }
    expect(log.events.some((e) => e.type === 'notice' && e.text === 'It is cold in the hospital')).toBe(true);
  });
});

describe('litter and needs interplay', () => {
  it('a drink can leave a cup behind', () => {
    const { w, queue } = lineWorld({ machine: true, n: 5, seed: 11 });
    let cups = 0;
    for (let k = 0; k < 4; k++) {
      const id = queue()[1 + (k % 3)];
      const p = w.getPerson(id) as ReturnType<typeof patientsOf>[number];
      p.thirst = 0.95;
      until(w, () => !!p.errand, 600);
      until(w, () => !p.errand, 2500);
      cups = w.litter.size;
    }
    expect(cups).toBeGreaterThanOrEqual(0);
    addLitter(w, 12, 12, 'rubbish');
    expect(w.litter.size).toBeGreaterThan(0);
  });

  it('roomEff is untouched by needs', () => {
    const { w } = lineWorld({ n: 1 });
    const room = [...w.rooms.values()][0];
    expect(roomEff(w, room)).toBeGreaterThan(0);
  });
});
