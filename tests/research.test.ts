import { describe, expect, it } from 'vitest';
import { CONTENT } from '../src/content';
import { LEVELS } from '../src/content/levels';
import { cureChance, spawnPatient } from '../src/sim/patients';
import { wearMachine } from '../src/sim/machines';
import { budgetMult, cureBonus, lockedRooms, machineWearMult, noteTreated, researchRate, unlockCost } from '../src/sim/research';
import { BUDGET_MAX, CURE_CAP, CURE_POINTS, CURE_STEP, MACHINE_LEVEL_MAX } from '../src/sim/tuning';
import type { SimEvent } from '../src/sim/types';
import { World } from '../src/sim/world';
import { canon, build, hireCustom } from './fixtures';
import { objOf } from './p4';
import { labWorld, lvl5, P5, world5 } from './p5';
import { mustApply, run } from './scenario';

const events = (w: World, ticks: number): SimEvent[] => {
  const log = { events: [] as SimEvent[], moneyIn: 0 };
  run(w, ticks, log);
  return log.events;
};

describe('research gating', () => {
  it('rejects rooms that have not been researched', () => {
    const w = world5({ research: ['psych'] });
    const r = w.checkRoom('psych', { x: 5, y: 5, w: 4, h: 4 });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('Not researched yet');
    const b = w.apply({ type: 'buildRoom', def: 'psych', x: 5, y: 5, w: 4, h: 4, door: { x: 6, y: 8, side: 's' } });
    expect(b).toEqual({ ok: false, reason: 'Not researched yet' });
    expect(w.rooms.size).toBe(0);
    expect(w.roomLocked('psych')).toBe(true);
    expect(w.roomLocked('consulting')).toBe(false);
  });

  it('leaves levels without a research list untouched', () => {
    const w = world5();
    expect(w.checkRoom('psych', { x: 5, y: 5, w: 4, h: 4 }).ok).toBe(true);
    expect(lockedRooms(w)).toEqual([]);
  });

  it('builds a room once it is in the unlocked list', () => {
    const w = world5({ research: ['psych'] });
    w.research.unlocked.push('psych');
    expect(w.roomLocked('psych')).toBe(false);
    expect(w.apply({ type: 'buildRoom', def: 'psych', x: 5, y: 5, w: 4, h: 4, door: { x: 6, y: 8, side: 's' } }).ok).toBe(true);
  });

  it('is set only on the late campaign levels, for rooms that exist there', () => {
    LEVELS.forEach((l, i) => {
      if (i < 10) expect(l.research, l.id).toBeUndefined();
      else {
        expect(l.research!.length, l.id).toBeGreaterThanOrEqual(2);
        expect(l.research!.length, l.id).toBeLessThanOrEqual(3);
        for (const r of l.research!) {
          expect(l.rooms).toContain(r);
          expect(CONTENT.rooms[r].category).toBe('clinic');
        }
        expect(l.rooms).toContain('research_lab');
      }
    });
  });

  it('every illness on a research level can be cured once the research is done', () => {
    for (const l of LEVELS.filter((x) => x.research)) {
      for (const id of l.illnesses) {
        const ill = CONTENT.illnesses[id];
        expect(l.rooms).toContain(ill.cure);
        for (const d of ill.diagnosis) expect(l.research!.includes(d), l.id + ' ' + id).toBe(false);
      }
    }
  });
});

describe('research points', () => {
  it('a staffed lab makes points; an unstaffed or missing lab makes none', () => {
    const none = world5();
    run(none, 200);
    expect(none.research.points).toBe(0);
    const empty = world5();
    build(empty, 'lab', 5);
    run(empty, 600);
    expect(empty.research.points).toBe(0);
    const { w } = labWorld();
    const before = w.research.points;
    run(w, 600);
    expect(w.research.points).toBeGreaterThan(before + 10);
    expect(researchRate(w)).toBeGreaterThan(0);
  });

  it('scales with the researcher\'s ability', () => {
    const lo = labWorld({}, 0.2).w;
    const hi = labWorld({}, 0.95).w;
    expect(researchRate(hi)).toBeGreaterThan(researchRate(lo) * 1.3);
  });

  it('two labs produce more than one', () => {
    const { w } = labWorld();
    const one = researchRate(w);
    build(w, 'lab', 10);
    hireCustom(w, 'doctor', { skills: ['researcher'], ability: 0.5 });
    run(w, 600);
    expect(researchRate(w)).toBeGreaterThan(one * 1.6);
  });

  it('stops while the researcher is off post', () => {
    const { w, id } = labWorld();
    expect(researchRate(w)).toBeGreaterThan(0);
    mustApply(w, { type: 'fireStaff', staffId: id });
    expect(researchRate(w)).toBe(0);
  });
});

describe('research areas', () => {
  it('weights are normalised and validated', () => {
    const w = world5();
    mustApply(w, { type: 'setResearch', unlock: 2, cures: 1, machines: 1 });
    expect(w.research.weights).toEqual({ unlock: 0.5, cures: 0.25, machines: 0.25 });
    mustApply(w, { type: 'setResearch', unlock: 0, cures: 0, machines: 0 });
    expect(w.research.weights).toEqual({ unlock: 0, cures: 0, machines: 0 });
    expect(w.apply({ type: 'setResearch', unlock: -1, cures: 1, machines: 1 }).ok).toBe(false);
    expect(w.apply({ type: 'setResearch', unlock: NaN, cures: 1, machines: 1 }).ok).toBe(false);
  });

  it('unlock research opens the next room, announces it, and lets you build it', () => {
    const { w } = labWorld({ research: ['psych', 'op'] });
    mustApply(w, { type: 'setResearch', unlock: 1, cures: 0, machines: 0 });
    expect(w.research.unlocked).toEqual([]);
    w.research.progress = { unlock: 0, cures: 0, machines: 0 };
    const ev: SimEvent[] = [];
    for (let i = 0; i < 90 && w.research.unlocked.length === 0; i++) ev.push(...events(w, 100));
    expect(w.research.unlocked).toEqual(['psych']); // the first locked room by default
    const done = ev.find((e) => e.type === 'researchComplete');
    expect(done).toMatchObject({ type: 'researchComplete', what: 'room', roomId: 'psych' });
    expect(ev.some((e) => e.type === 'notice' && /Research complete/.test(e.text))).toBe(true);
    expect(w.roomLocked('psych')).toBe(false);
    expect(w.apply({ type: 'buildRoom', def: 'psych', x: 9, y: 5, w: 4, h: 4, door: { x: 10, y: 8, side: 's' } }).ok).toBe(true);
    // Machines and cures got nothing.
    expect(w.research.progress.cures).toBe(0);
    expect(w.research.machineLevel).toBe(0);
  });

  it('the player can pick the target', () => {
    const { w } = labWorld({ research: ['psych', 'op'] });
    expect(w.apply({ type: 'setResearchTarget', roomId: 'consulting' }).ok).toBe(false);
    expect(w.apply({ type: 'setResearchTarget', roomId: 'nope' }).ok).toBe(false);
    mustApply(w, { type: 'setResearchTarget', roomId: 'op' });
    mustApply(w, { type: 'setResearch', unlock: 1, cures: 0, machines: 0 });
    run(w, 12000);
    expect(w.research.unlocked[0]).toBe('op');
    expect(w.apply({ type: 'setResearchTarget', roomId: 'op' })).toEqual({ ok: false, reason: 'Already researched' });
    // The other one is researched next without being chosen.
    run(w, 12000);
    expect(w.research.unlocked).toEqual(['op', 'psych']);
    expect(w.research.target).toBeNull();
  });

  it('a room costs more to research the more it costs to build', () => {
    const w = world5({ research: ['psych', 'op'] });
    expect(unlockCost(w, 'op')).toBeGreaterThan(unlockCost(w, 'psych'));
  });

  it('cure research raises the bonus of the illness treated most recently, up to a cap', () => {
    const { w, id } = labWorld({ illnesses: ['flu', 'bone', 'jam'] });
    mustApply(w, { type: 'setResearch', unlock: 0, cures: 1, machines: 0 });
    w.research.cureTarget = null;
    w.research.progress = { unlock: 0, cures: 0, machines: 0 };
    noteTreated(w, 'bone');
    noteTreated(w, 'bone');
    noteTreated(w, 'flu');
    const ev = events(w, 1400);
    expect(w.research.cureTarget).not.toBeNull();
    expect(cureBonus(w, 'bone')).toBeGreaterThanOrEqual(CURE_STEP);
    expect(cureBonus(w, 'flu')).toBe(0);
    expect(ev.find((e) => e.type === 'researchComplete' && e.what === 'cure')).toMatchObject({ illness: 'bone', level: 1 });
    // Enough points push it to the cap and then move on to another illness.
    w.research.progress.cures = 0;
    w.money = 1e9;
    mustApply(w, { type: 'setSalary', staffId: id, salary: 5000 });
    for (let i = 0; i < 40; i++) {
      w.research.recent.bone = 5;
      run(w, 1000, undefined, false);
    }
    expect(cureBonus(w, 'bone')).toBeLessThanOrEqual(CURE_CAP + 1e-9);
    expect(cureBonus(w, 'bone')).toBeCloseTo(CURE_CAP, 5);
    expect(cureBonus(w, 'flu')).toBeGreaterThan(0);
    expect(CURE_POINTS).toBeGreaterThan(0);
  });

  it('the cure bonus raises the chance a cure works, never past the ceiling', () => {
    const w = world5({ illnesses: ['flu'] });
    build(w, 'pharm', 5);
    hireCustom(w, 'nurse', { ability: 0 });
    run(w, 300);
    const room = [...w.rooms.values()][0];
    const p = spawnPatient(w, 'flu');
    p.diagnosis = 0;
    const base = cureChance(w, p, room);
    w.research.cureBonus.flu = 0.06;
    expect(cureChance(w, p, room)).toBeCloseTo(base + 0.06, 9);
    w.research.cureBonus.flu = CURE_CAP;
    expect(cureChance(w, p, room)).toBeCloseTo(base + CURE_CAP, 9);
    p.diagnosis = 1;
    w.research.cureBonus.flu = 1;
    expect(cureChance(w, p, room)).toBe(0.97);
  });

  it('machine research cuts wear in steps', () => {
    const { w } = labWorld();
    w.apply({ type: 'buildRoom', def: 'mach', x: 10, y: 5, w: 4, h: 4, door: { x: 11, y: 8, side: 's' } });
    const rig = objOf(w, 'rig');
    expect(machineWearMult(w)).toBe(1);
    wearMachine(w, rig);
    const base = 1 - (rig.condition ?? 1);
    expect(base).toBeCloseTo(0.25, 6);
    rig.condition = 1;
    w.research.machineLevel = 3;
    wearMachine(w, rig);
    expect(1 - (rig.condition ?? 1)).toBeCloseTo(0.25 * machineWearMult(w), 6);
    expect(machineWearMult(w)).toBeLessThan(0.8);
    expect(MACHINE_LEVEL_MAX).toBe(5);
  });

  it('machine research progresses with effort and reports each level', () => {
    const { w, id } = labWorld();
    mustApply(w, { type: 'setSalary', staffId: id, salary: 5000 }); // so the researcher stays
    w.money = 1e9;
    mustApply(w, { type: 'setResearch', unlock: 0, cures: 0, machines: 1 });
    const ev = events(w, 6000);
    expect(w.research.machineLevel).toBeGreaterThanOrEqual(1);
    expect(ev.find((e) => e.type === 'researchComplete' && e.what === 'machines')).toMatchObject({ level: 1 });
    run(w, 200000, undefined, false);
    expect(w.research.machineLevel).toBe(MACHINE_LEVEL_MAX);
    expect(w.research.progress.machines).toBe(0);
  });

  it('effort moves to the other areas once one is finished', () => {
    const { w } = labWorld(); // nothing to unlock on this level
    mustApply(w, { type: 'setResearch', unlock: 1, cures: 0, machines: 0 });
    run(w, 2000);
    // Unlock has nothing to do, so the points still count somewhere.
    expect(w.research.progress.cures + w.research.machineLevel + w.research.progress.machines).toBeGreaterThan(0);
  });
});

describe('research budget', () => {
  it('multiplies speed with diminishing returns', () => {
    expect(budgetMult(0)).toBe(1);
    const a = budgetMult(1000) - budgetMult(0);
    const b = budgetMult(2000) - budgetMult(1000);
    const c = budgetMult(BUDGET_MAX) - budgetMult(BUDGET_MAX - 1000);
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c);
    expect(budgetMult(BUDGET_MAX)).toBeLessThan(1.81);
    const { w } = labWorld();
    const base = researchRate(w);
    mustApply(w, { type: 'setResearchBudget', amount: 3000 });
    expect(researchRate(w)).toBeGreaterThan(base * 1.3);
  });

  it('is charged every month while a lab stands, and 0 is allowed', () => {
    const a = labWorld({}, 0.5, 9).w;
    const b = labWorld({}, 0.5, 9).w;
    mustApply(b, { type: 'setResearchBudget', amount: 1500 });
    mustApply(a, { type: 'setResearchBudget', amount: 0 });
    run(a, 3000 - a.tick);
    run(b, 3000 - b.tick);
    expect(a.money - b.money).toBe(1500);
    expect(b.stats.lastMonthExpenses! - a.stats.lastMonthExpenses!).toBe(1500);
  });

  it('is not charged without a lab, and bad amounts fail', () => {
    const w = world5();
    mustApply(w, { type: 'setResearchBudget', amount: 2000 });
    const m = w.money;
    run(w, 3000);
    expect(w.money).toBe(m);
    expect(w.apply({ type: 'setResearchBudget', amount: -5 }).ok).toBe(false);
    expect(w.apply({ type: 'setResearchBudget', amount: BUDGET_MAX + 1 }).ok).toBe(false);
    expect(w.apply({ type: 'setResearchBudget', amount: NaN }).ok).toBe(false);
    mustApply(w, { type: 'setResearchBudget', amount: 0 });
    expect(w.research.budget).toBe(0);
  });
});

describe('research persistence', () => {
  it('survives a save in the middle of research', () => {
    const { w } = labWorld({ research: ['psych', 'op'] });
    mustApply(w, { type: 'setResearchBudget', amount: 1000 });
    mustApply(w, { type: 'setResearch', unlock: 2, cures: 1, machines: 1 });
    run(w, 2500);
    expect(w.research.points).toBeGreaterThan(0);
    const data = JSON.parse(JSON.stringify(w.save()));
    const l = World.load(data, lvl5({ research: ['psych', 'op'] }), P5);
    expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
    run(w, 3000);
    run(l, 3000);
    expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
    expect(l.research.points).toBeCloseTo(w.research.points, 9);
  });

  it('rejects a damaged research block', () => {
    const { w } = labWorld();
    const data = JSON.parse(JSON.stringify(w.save()));
    data.research.weights = 'x';
    expect(() => World.load(data, lvl5(), P5)).toThrow(/research/);
    const d2 = JSON.parse(JSON.stringify(w.save()));
    d2.research.unlocked = ['nonexistent'];
    expect(() => World.load(d2, lvl5(), P5)).toThrow(/unknown room/);
  });
});


describe('arrivals and locked rooms', () => {
  it('illnesses whose cure room is not researched yet arrive far less often', () => {
    const share = (unlocked: boolean) => {
      const w = world5({ research: ['mach'] });
      if (unlocked) w.research.unlocked.push('mach');
      let jam = 0;
      for (let i = 0; i < 1500; i++) if (spawnPatient(w).illness === 'jam') jam++;
      return jam / 1500;
    };
    expect(share(true)).toBeGreaterThan(0.07);
    expect(share(false)).toBeLessThan(0.04);
  });
});
