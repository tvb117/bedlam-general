import { describe, expect, it } from 'vitest';
import { findPath } from '../src/sim/pathfinding';
import { SENT_HOME_TICKS, spawnPatient } from '../src/sim/patients';
import type { Patient, SimEvent } from '../src/sim/types';
import { TICKS_PER_DAY, DAYS_PER_MONTH } from '../src/sim/world';
import { build, fixLevel, fixWorld, hireCustom } from './fixtures';
import { hire, mustApply, run } from './scenario';
import type { RunLog } from './scenario';

const patients = (w: ReturnType<typeof fixWorld>): Patient[] => w.people.filter((p): p is Patient => p.kind === 'patient');

describe('level room and illness restrictions', () => {
  it('rejects rooms the level does not list, with a reason, and charges nothing', () => {
    const w = fixWorld({ rooms: ['consulting'] });
    const r = { x: 5, y: 5, w: 4, h: 4 };
    const door = { x: 6, y: 8, side: 's' as const };
    const check = w.checkRoom('pharm', r, door);
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/not available/);
    const res = w.apply({ type: 'buildRoom', def: 'pharm', ...r, door });
    expect(res.ok).toBe(false);
    expect(w.rooms.size).toBe(0);
    expect(w.money).toBe(w.level.startMoney);
    expect(w.checkRoom('consulting', r, door).ok).toBe(true);
  });

  it('only spawns illnesses listed by the level, weighted by frequency', () => {
    const w = fixWorld({ illnesses: ['flu', 'bone'] }, 3);
    mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 12 });
    const seen: Record<string, number> = {};
    const counted = new Set<number>();
    for (let t = 0; t < 40000; t++) {
      w.step();
      w.events = [];
      for (const p of patients(w)) {
        if (!counted.has(p.id)) {
          counted.add(p.id);
          seen[p.illness] = (seen[p.illness] ?? 0) + 1;
        }
      }
    }
    expect(Object.keys(seen).sort()).toEqual(['bone', 'flu']);
    expect(seen.flu).toBeGreaterThan(seen.bone * 3); // frequencies 9 : 1
    expect(seen.bone).toBeGreaterThan(0);
  });

  it('spawns nobody when no listed illness exists', () => {
    const w = fixWorld({ illnesses: ['nonsense'] });
    mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 12 });
    run(w, 2000);
    expect(patients(w).length).toBe(0);
  });

  it('divides the arrival interval by the level arrival rate', () => {
    const arrivals = (rate: number) => {
      const w = fixWorld({ illnesses: ['flu'], arrivalRate: rate }, 11);
      mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 12 });
      run(w, 6000, undefined, false);
      return w.nextPersonId - 1;
    };
    const slow = arrivals(1);
    const fast = arrivals(3);
    expect(slow).toBeGreaterThan(5);
    expect(fast).toBeGreaterThan(slow * 2);
  });
});

describe('buying plots', () => {
  it('starts with the owned plots listed', () => {
    const w = fixWorld();
    expect(w.ownedPlots).toEqual([1]);
    expect(w.grid.isOwned(6, 6)).toBe(true);
    expect(w.grid.isOwned(18, 6)).toBe(false);
  });

  it('checkPlot and buyPlot enforce ownership, adjacency and cost', () => {
    const w = fixWorld();
    expect(w.checkPlot(99).ok).toBe(false);
    expect(w.checkPlot(1)).toEqual({ ok: false, reason: 'You already own this plot' });
    expect(w.checkPlot(3).ok).toBe(false); // only borders plot 2
    expect(w.checkPlot(3).reason).toMatch(/next to/);
    expect(w.apply({ type: 'buyPlot', plotId: 4 }).ok).toBe(false); // diagonal-free gap (y 15..19)
    w.money = 4999;
    expect(w.checkPlot(2)).toEqual({ ok: false, reason: 'Not enough money' });
    w.money = 6000;
    const version = w.grid.version;
    expect(w.checkPlot(2).ok).toBe(true);
    expect(w.apply({ type: 'buyPlot', plotId: 2 }).ok).toBe(true);
    expect(w.money).toBe(1000);
    expect(w.ownedPlots).toEqual([1, 2]);
    expect(w.grid.version).toBeGreaterThan(version);
    expect(w.grid.isOwned(18, 6)).toBe(true);
    expect(w.stats.monthExpenses).toBe(5000);
    expect(w.apply({ type: 'buyPlot', plotId: 2 }).ok).toBe(false);
    // Plot 3 now borders owned land.
    expect(w.checkPlot(3).ok).toBe(true);
    expect(w.money).toBe(1000);
  });

  it('lets people walk onto and build on bought land', () => {
    const w = fixWorld();
    expect(w.apply({ type: 'placeObject', def: 'reception_desk', x: 19, y: 12 }).ok).toBe(false);
    mustApply(w, { type: 'buyPlot', plotId: 2 });
    const e = w.level.entrance;
    expect(findPath(w.grid, e.x, e.y, 20, 8)).not.toBeNull();
    mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 19, y: 12 });
    const rid = hire(w, 'receptionist');
    run(w, 800);
    const s = w.people.find((p) => p.id === rid)!;
    expect(s.x).toBe(19);
    expect(s.y).toBe(11);
    mustApply(w, { type: 'buildRoom', def: 'consulting', x: 19, y: 5, w: 4, h: 4, door: { x: 20, y: 8, side: 's' } });
  });
});

describe('goals', () => {
  const goal = (kind: 'money' | 'reputation' | 'cured' | 'curePercent' | 'hospitalValue') => fixLevel({ goals: [{ kind, target: 10, star2: 20, star3: 30 }] });

  it('money and reputation read live state', () => {
    let w = fixWorld(goal('money'));
    w.money = 9;
    expect(w.goalProgress()).toEqual([{ kind: 'money', current: 9, target: 10, star2: 20, star3: 30, met: false }]);
    w.money = 10;
    expect(w.goalProgress()[0].met).toBe(true);
    w = fixWorld(goal('reputation'));
    w.stats.reputation = 250;
    expect(w.goalProgress()[0]).toMatchObject({ kind: 'reputation', current: 250, met: true });
  });

  it('cured counts cured patients', () => {
    const w = fixWorld(goal('cured'));
    w.stats.cured = 4;
    expect(w.goalProgress()[0]).toMatchObject({ current: 4, met: false });
    w.stats.cured = 10;
    expect(w.goalProgress()[0].met).toBe(true);
  });

  it('curePercent is zero until ten patients have finished, then cured / finished, sent-home patients included', () => {
    const w = fixWorld(goal('curePercent'));
    w.stats.cured = 9;
    expect(w.goalProgress()[0].current).toBe(0);
    w.stats.cured = 6;
    w.stats.died = 2;
    w.stats.gaveUp = 2;
    w.stats.sentHome = 0;
    expect(w.goalProgress()[0].current).toBeCloseTo(60);
    w.stats.sentHome = 10; // 6 cured of 20 finished
    expect(w.goalProgress()[0].current).toBeCloseTo(30);
    w.stats.cured = 83;
    w.stats.died = 0;
    w.stats.gaveUp = 0;
    w.stats.sentHome = 109; // the sandbox exploit: skipping cure rooms no longer keeps a perfect rate
    expect(w.goalProgress()[0].current).toBeCloseTo((83 / 192) * 100);
  });

  it('hospitalValue is money plus half of rooms and corridor objects plus bought plots', () => {
    const w = fixWorld(goal('hospitalValue'));
    expect(w.hospitalValue).toBe(w.money);
    build(w, 'consulting', 5); // 2000
    mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 12 }); // 300
    mustApply(w, { type: 'placeObject', def: 'bench', x: 13, y: 9 }); // 40
    expect(w.hospitalValue).toBe(w.money + 1000 + 150 + 20);
    const before = w.hospitalValue;
    mustApply(w, { type: 'buyPlot', plotId: 2 }); // -5000 money, +5000 value: unchanged
    expect(w.hospitalValue).toBe(before);
    expect(w.goalProgress()[0].current).toBe(before);
    // Demolition sells the room for half, which the value already counted.
    mustApply(w, { type: 'demolishRoom', roomId: 1 });
    expect(w.hospitalValue).toBe(before);
  });
});

describe('winning, stars and losing', () => {
  // Steps without clearing events, then drains only the level events.
  const day = (w: ReturnType<typeof fixWorld>, n = 1) => {
    for (let i = 0; i < TICKS_PER_DAY * n; i++) w.step();
  };
  const drain = (w: ReturnType<typeof fixWorld>): SimEvent[] => {
    const e = w.events.filter((x) => x.type === 'levelWon' || x.type === 'stars' || x.type === 'levelLost');
    w.events = [];
    return e;
  };

  it('checks once per day', () => {
    const w = fixWorld();
    w.money = 55000;
    for (let i = 0; i < TICKS_PER_DAY - 1; i++) w.step();
    expect(w.status).toBe('playing');
    w.step();
    expect(w.status).toBe('won');
  });

  it('full win and star progression', () => {
    const w = fixWorld({
      goals: [
        { kind: 'money', target: 50000, star2: 60000, star3: 80000 },
        { kind: 'reputation', target: 600, star2: 700, star3: 900 },
      ],
    });
    w.money = 90000;
    day(w);
    expect(w.status).toBe('playing'); // reputation 500 < 600
    expect(drain(w)).toEqual([]);
    w.stats.reputation = 650;
    day(w);
    expect(w.status).toBe('won');
    expect(w.stars).toBe(1);
    expect(drain(w)).toEqual([{ type: 'levelWon' }]);
    const t = w.tick;
    day(w);
    expect(w.tick).toBe(t + TICKS_PER_DAY); // keeps running
    expect(drain(w)).toEqual([]);
    w.stats.reputation = 750;
    day(w);
    expect(w.stars).toBe(2);
    expect(drain(w)).toEqual([{ type: 'stars', stars: 2 }]);
    w.stats.reputation = 950;
    day(w);
    expect(w.stars).toBe(3);
    expect(drain(w)).toEqual([{ type: 'stars', stars: 3 }]);
    w.money = 0;
    w.stats.reputation = 400;
    day(w);
    expect(w.stars).toBe(3); // never drops
    expect(w.status).toBe('won');
  });

  it('can jump straight to three stars', () => {
    const w = fixWorld();
    w.money = 100000;
    day(w);
    expect(w.status).toBe('won');
    expect(w.stars).toBe(3);
    expect(drain(w)).toEqual([{ type: 'levelWon' }, { type: 'stars', stars: 3 }]);
  });

  it('a level with no goals is never won', () => {
    const w = fixWorld({ goals: [] });
    day(w, 3);
    expect(w.status).toBe('playing');
  });

  it('loses when money falls below the overdraft limit, and freezes', () => {
    const w = fixWorld();
    w.money = -5001;
    day(w);
    expect(w.status).toBe('lost');
    expect(drain(w)).toEqual([{ type: 'levelLost', reason: expect.stringMatching(/bankrupt/) }]);
    const snap = JSON.stringify(w.snapshot());
    const t = w.tick;
    for (let i = 0; i < 500; i++) w.step();
    expect(w.tick).toBe(t);
    expect(JSON.stringify(w.snapshot())).toBe(snap);
    expect(w.events).toEqual([]);
  });

  it('exactly at the limit is still alive', () => {
    const w = fixWorld();
    w.money = -5000;
    day(w);
    expect(w.status).toBe('playing');
  });

  it('loses on low reputation', () => {
    const w = fixWorld();
    w.stats.reputation = 99;
    day(w);
    expect(w.status).toBe('lost');
    expect((drain(w)[0] as { reason: string }).reason).toMatch(/reputation/i);
  });

  it('loses when deaths reach the limit', () => {
    const w = fixWorld();
    w.stats.died = 4;
    day(w);
    expect(w.status).toBe('playing');
    w.stats.died = 5;
    day(w);
    expect(w.status).toBe('lost');
    expect((drain(w)[0] as { reason: string }).reason).toMatch(/died/);
  });

  it('optional lose conditions are ignored when absent', () => {
    const w = fixWorld({ lose: { minMoney: -5000 } });
    w.stats.reputation = 0;
    w.stats.died = 500;
    day(w);
    expect(w.status).toBe('playing');
  });

  it('a won level cannot be lost', () => {
    const w = fixWorld({ goals: [{ kind: 'cured', target: 5, star2: 50, star3: 500 }] });
    w.stats.cured = 5;
    day(w);
    expect(w.status).toBe('won');
    w.money = -100000;
    w.stats.reputation = 0;
    w.stats.died = 99;
    day(w, 3);
    expect(w.status).toBe('won');
  });

  it('salaries can push the bank below zero down to the limit, and over it loses', () => {
    const w = fixWorld();
    hireCustom(w, 'doctor');
    w.money = 100;
    run(w, TICKS_PER_DAY * DAYS_PER_MONTH, undefined, false);
    expect(w.money).toBe(100 - 800);
    expect(w.status).toBe('playing');
    w.money = -4500;
    run(w, TICKS_PER_DAY * DAYS_PER_MONTH, undefined, false);
    expect(w.status).toBe('lost');
  });

  it('purchases still need the money in hand, even with an overdraft allowed', () => {
    const w = fixWorld();
    w.money = -1;
    expect(w.apply({ type: 'buildRoom', def: 'lounge', x: 5, y: 5, w: 4, h: 4, door: { x: 6, y: 8, side: 's' } })).toEqual({ ok: false, reason: 'Not enough money' });
    expect(w.apply({ type: 'placeObject', def: 'bench', x: 11, y: 11 }).ok).toBe(false);
    expect(w.apply({ type: 'buyPlot', plotId: 4 }).ok).toBe(false);
    w.money = 1000;
    expect(w.apply({ type: 'buildRoom', def: 'lounge', x: 5, y: 5, w: 4, h: 4, door: { x: 6, y: 8, side: 's' } }).ok).toBe(true);
    expect(w.money).toBe(0);
    expect(w.apply({ type: 'hireStaff', candidateId: w.candidates[0].id }).ok).toBe(true); // hiring is free
  });
});

describe('patients the hospital cannot cure', () => {
  function stranded(level: Parameters<typeof fixWorld>[0]) {
    const w = fixWorld(level, 5);
    build(w, 'consulting', 5);
    const p = spawnPatient(w, 'bone');
    p.diagnosed = true;
    p.diagnosis = 1;
    p.registered = true;
    p.state = 'queueing';
    p.phase = 'seek';
    return { w, p };
  }

  it('waits, posts a rate-limited notice naming the room, then goes home', () => {
    const { w, p } = stranded({});
    const log: RunLog = { events: [], moneyIn: 0 };
    const rep = w.stats.reputation;
    run(w, SENT_HOME_TICKS - 200, log);
    expect(p.outcome).toBe('none');
    expect(w.stats.sentHome).toBe(0);
    run(w, 600, log);
    expect(p.outcome).toBe('sentHome');
    expect(w.stats.sentHome).toBe(1);
    expect(w.stats.reputation).toBe(rep - 2);
    expect(w.stats.gaveUp).toBe(0);
    const notices = log.events.filter((e) => e.type === 'notice').map((e) => (e as { text: string }).text);
    expect(notices.filter((t) => t === 'A patient needs an Operating Theatre').length).toBe(1);
    expect(log.events.some((e) => e.type === 'sentHome')).toBe(true);
    run(w, 600);
    expect(patients(w).length).toBe(0); // walked out
  });

  it('also applies when the cure room is not allowed in this level', () => {
    const { w, p } = stranded({ rooms: ['consulting', 'pharm'] });
    run(w, SENT_HOME_TICKS + 300);
    expect(p.outcome).toBe('sentHome');
    expect(w.stats.sentHome).toBe(1);
  });

  it('keeps the notice rate limited across many patients', () => {
    const { w } = stranded({});
    for (let i = 0; i < 4; i++) {
      const p = spawnPatient(w, 'bone');
      Object.assign(p, { diagnosed: true, diagnosis: 1, registered: true, state: 'queueing', phase: 'seek' });
    }
    const log: RunLog = { events: [], moneyIn: 0 };
    run(w, 3000, log);
    expect(w.stats.sentHome).toBe(5);
    const n = log.events.filter((e) => e.type === 'notice' && (e as { text: string }).text.startsWith('A patient needs')).length;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(2);
  });

  it('does not send home a patient whose room is built but waiting for staff', () => {
    const { w, p } = stranded({});
    build(w, 'op', 9, 6, 6);
    run(w, SENT_HOME_TICKS + 600);
    expect(p.outcome).toBe('none');
    expect(w.stats.sentHome).toBe(0);
  });
});

describe('diagnosis routing', () => {
  function multiWorld() {
    const w = fixWorld({}, 8);
    build(w, 'consulting', 5);
    build(w, 'scan', 9);
    mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 12 });
    build(w, 'pharm', 13);
    hire(w, 'receptionist');
    hireCustom(w, 'doctor');
    hireCustom(w, 'nurse');
    hireCustom(w, 'nurse');
    return w;
  }

  it('follows the illness list in order, skipping unbuilt rooms, and revisits consulting', () => {
    const w = multiWorld();
    const p = spawnPatient(w, 'multi');
    const entered: string[] = [];
    let last = '';
    for (let t = 0; t < 20000 && p.outcome === 'none'; t++) {
      run(w, 1);
      if (p.state === 'inRoom' && p.roomId) {
        const def = w.rooms.get(p.roomId)!.def;
        if (def !== last) entered.push(def);
        last = def;
      } else if (p.state !== 'inRoom') last = '';
    }
    expect(entered.slice(0, 3)).toEqual(['consulting', 'scan', 'consulting']);
    expect(entered).not.toContain('blood'); // never built
    expect(entered[entered.length - 1]).toBe('pharm');
    expect(p.outcome).toBe('cured');
  });
});
