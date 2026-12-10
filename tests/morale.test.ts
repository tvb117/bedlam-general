import { describe, expect, it } from 'vitest';
import { expectedSalary, moraleTarget } from '../src/sim/morale';
import { addLitter } from '../src/sim/litter';
import { BONUS_COOLDOWN, BONUS_COST, BONUS_MORALE, RAISE_BELOW, RAISE_DEADLINE, RAISE_FORGIVE, RAISE_MORALE, RAISE_SUSTAIN } from '../src/sim/tuning';
import { moraleFactor } from '../src/sim/work';
import type { SimEvent } from '../src/sim/types';
import { World } from '../src/sim/world';
import { canon } from './fixtures';
import { flowWorld, lvl5, P5, staffById } from './p5';
import { mustApply, run } from './scenario';
import type { RunLog } from './scenario';

const log = (): RunLog => ({ events: [], moneyIn: 0 });
const mood = (w: World, id: number) => staffById(w, id).morale!;

/** Sulking doctor: very low morale target (underpaid), so a raise demand develops. */
function sulk() {
  const { w, doc } = flowWorld({ lounge: true });
  const s = staffById(w, doc);
  s.salary = Math.round(expectedSalary(s) * 0.3);
  s.morale = 0.2;
  return { w, doc, s };
}

describe('morale drivers', () => {
  it('fatigue, dirt and low pay pull the target down; good pay lifts it a little', () => {
    const { w, doc } = flowWorld();
    const s = staffById(w, doc);
    s.salary = expectedSalary(s);
    s.fatigue = 0;
    const base = moraleTarget(w, s, 0);
    s.fatigue = 1;
    expect(moraleTarget(w, s, 0)).toBeLessThan(base - 0.2);
    s.fatigue = 0;
    expect(moraleTarget(w, s, 1)).toBeLessThan(base - 0.1);
    s.salary = Math.round(expectedSalary(s) * 0.4);
    expect(moraleTarget(w, s, 0)).toBeLessThan(base - 0.1);
    s.salary = expectedSalary(s) * 2;
    expect(moraleTarget(w, s, 0)).toBeGreaterThan(base);
    s.salary = expectedSalary(s);
    expect(moraleTarget(w, s, 0)).toBeCloseTo(base, 9);
  });

  it('a long queue drags it down', () => {
    const { w, doc } = flowWorld();
    const s = staffById(w, doc);
    s.salary = expectedSalary(s);
    s.fatigue = 0;
    const room = w.rooms.get(s.roomId)!;
    const base = moraleTarget(w, s, 0);
    room.queue.push(...[901, 902, 903, 904, 905, 906, 907]);
    expect(moraleTarget(w, s, 0)).toBeLessThan(base);
    room.queue.length = 0;
  });

  it('drifts towards the target gradually and stays within 0..1', () => {
    const { w, doc } = flowWorld({ lounge: true });
    const s = staffById(w, doc);
    s.morale = 1;
    s.salary = 5000;
    run(w, 100, undefined, false);
    expect(mood(w, doc)).toBeLessThanOrEqual(1);
    expect(mood(w, doc)).toBeGreaterThan(0);
    s.salary = Math.round(expectedSalary(s) * 0.3);
    const m0 = mood(w, doc);
    run(w, 200, undefined, false);
    expect(mood(w, doc)).toBeLessThan(m0);
  });

  it('low morale slows work; healthy morale does not', () => {
    const { w, doc } = flowWorld();
    const s = staffById(w, doc);
    s.morale = 0.9;
    expect(moraleFactor(s)).toBe(1);
    s.morale = 0.25;
    expect(moraleFactor(s)).toBeLessThan(0.9);
    s.morale = 0;
    expect(moraleFactor(s)).toBeGreaterThan(0.4);
  });
});

describe('raise demands', () => {
  it('appear after sustained very low morale, once, with a deadline', () => {
    const { w, doc, s } = sulk();
    const l = log();
    // Keep morale pinned low (the target is already low).
    for (let i = 0; i < RAISE_SUSTAIN + 200; i++) {
      s.morale = Math.min(s.morale!, 0.2);
      run(w, 1, l, false);
    }
    const asks = l.events.filter((e) => e.type === 'raiseRequested');
    expect(asks.length).toBe(1);
    const e = asks[0] as Extract<SimEvent, { type: 'raiseRequested' }>;
    expect(e.staffId).toBe(doc);
    expect(e.amount).toBeGreaterThanOrEqual(20);
    expect(e.to).toBe(s.salary + e.amount);
    expect(e.deadline - w.tick).toBeLessThanOrEqual(RAISE_DEADLINE);
    expect(s.raise).toMatchObject({ amount: e.amount, to: e.to });
  });

  it('are not made by contented staff', () => {
    const { w } = flowWorld({ lounge: true });
    const l = log();
    run(w, 9000, l, false);
    expect(l.events.some((e) => e.type === 'raiseRequested')).toBe(false);
  });

  function demanding() {
    const x = sulk();
    for (let i = 0; i < RAISE_SUSTAIN + 200 && !x.s.raise; i++) {
      x.s.morale = Math.min(x.s.morale!, 0.2);
      run(x.w, 1, undefined, false);
    }
    expect(x.s.raise).toBeDefined();
    return x;
  }

  it('granting pays the new salary and lifts morale', () => {
    const { w, doc, s } = demanding();
    const to = s.raise!.to;
    const before = mood(w, doc);
    mustApply(w, { type: 'giveRaise', staffId: doc });
    expect(s.salary).toBe(to);
    expect(s.raise).toBeUndefined();
    expect(mood(w, doc)).toBeCloseTo(Math.min(1, before + RAISE_MORALE), 9);
    expect(w.apply({ type: 'giveRaise', staffId: doc })).toEqual({ ok: false, reason: 'No raise has been asked for' });
  });

  it('refusing leaves the demand standing; the person quits at the deadline', () => {
    const { w, doc, s } = demanding();
    mustApply(w, { type: 'refuseRaise', staffId: doc });
    expect(w.apply({ type: 'refuseRaise', staffId: doc })).toEqual({ ok: false, reason: 'Already refused' });
    const l = log();
    for (let i = 0; i < RAISE_DEADLINE + 100 && !s.leaving; i++) {
      s.morale = Math.min(s.morale!, 0.2);
      run(w, 1, l, false);
    }
    expect(s.leaving).toBe(true);
    expect(l.events.find((e) => e.type === 'staffQuit')).toMatchObject({ staffId: doc, reason: 'raise' });
    expect(w.year.walkouts).toBe(1);
    run(w, 800, undefined, false);
    expect(w.getPerson(doc)).toBeUndefined();
  });

  it('ignoring it ends the same way', () => {
    const { w, doc, s } = demanding();
    const l = log();
    for (let i = 0; i < RAISE_DEADLINE + 100 && !s.leaving; i++) {
      s.morale = Math.min(s.morale!, 0.2);
      run(w, 1, l, false);
    }
    expect(l.events.some((e) => e.type === 'staffQuit')).toBe(true);
    expect(w.apply({ type: 'giveRaise', staffId: doc }).ok).toBe(false);
  });

  it('lapses if morale recovers by itself', () => {
    const { w, s } = demanding();
    s.morale = RAISE_FORGIVE + 0.1;
    s.salary = 5000;
    run(w, 100, undefined, false);
    expect(s.raise).toBeUndefined();
    expect(s.leaving).toBeFalsy();
  });

  it('setSalary at or above the ask also answers it; otherwise only changes the pay', () => {
    const { w, doc, s } = demanding();
    const to = s.raise!.to;
    mustApply(w, { type: 'setSalary', staffId: doc, salary: to - 40 });
    expect(s.raise).toBeDefined();
    mustApply(w, { type: 'setSalary', staffId: doc, salary: to });
    expect(s.raise).toBeUndefined();
    expect(w.apply({ type: 'setSalary', staffId: doc, salary: 1 }).ok).toBe(false);
    expect(w.apply({ type: 'setSalary', staffId: doc, salary: 1e9 }).ok).toBe(false);
    expect(w.apply({ type: 'setSalary', staffId: doc, salary: NaN }).ok).toBe(false);
    expect(w.apply({ type: 'setSalary', staffId: 9999, salary: 500 }).ok).toBe(false);
  });

  it('survives a save while a demand is open', () => {
    const { w } = demanding();
    const l = World.load(JSON.parse(JSON.stringify(w.save())), lvl5({ illnesses: ['flu'] }), P5);
    expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
    run(w, RAISE_DEADLINE + 50, undefined, false);
    run(l, RAISE_DEADLINE + 50, undefined, false);
    expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
  });
});

describe('bonus', () => {
  it('costs money, lifts morale, and has a cooldown', () => {
    const { w, doc } = flowWorld();
    const s = staffById(w, doc);
    s.morale = 0.3;
    const m = w.money;
    mustApply(w, { type: 'payBonus', staffId: doc });
    expect(w.money).toBe(m - BONUS_COST);
    expect(mood(w, doc)).toBeCloseTo(0.3 + BONUS_MORALE, 9);
    expect(w.apply({ type: 'payBonus', staffId: doc })).toEqual({ ok: false, reason: 'They had a bonus recently' });
    run(w, BONUS_COOLDOWN + 5, undefined, false);
    mustApply(w, { type: 'payBonus', staffId: doc });
    w.money = 10;
    s.bonusAt = undefined;
    expect(w.apply({ type: 'payBonus', staffId: doc })).toEqual({ ok: false, reason: 'Not enough money' });
    expect(w.apply({ type: 'payBonus', staffId: 4242 }).ok).toBe(false);
  });

  it('constants are sane', () => {
    expect(RAISE_BELOW).toBeLessThan(RAISE_FORGIVE);
    void addLitter;
  });
});
