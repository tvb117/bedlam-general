import { describe, expect, it } from 'vitest';
import { repGainFactor } from '../src/sim/economy';
import { AWARD_DEFS, yearClose } from '../src/sim/finance';
import { LOAN_CAP_DEFAULT, LOAN_RATE, MONTH_TICKS } from '../src/sim/tuning';
import type { SimEvent, YearReport } from '../src/sim/types';
import { World } from '../src/sim/world';
import { canon } from './fixtures';
import { lvl5, P5, world5, flowWorld } from './p5';
import { mustApply, run } from './scenario';

describe('loans', () => {
  it('lends in steps of 5,000 up to the default cap and no further', () => {
    const w = world5();
    const m = w.money;
    mustApply(w, { type: 'takeLoan', amount: 5000 });
    expect(w.loan).toBe(5000);
    expect(w.money).toBe(m + 5000);
    expect(w.apply({ type: 'takeLoan', amount: 2500 }).ok).toBe(false);
    expect(w.apply({ type: 'takeLoan', amount: 0 }).ok).toBe(false);
    expect(w.apply({ type: 'takeLoan', amount: -5000 }).ok).toBe(false);
    expect(w.apply({ type: 'takeLoan', amount: NaN }).ok).toBe(false);
    mustApply(w, { type: 'takeLoan', amount: 45000 });
    expect(w.loan).toBe(LOAN_CAP_DEFAULT);
    const r = w.apply({ type: 'takeLoan', amount: 5000 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/limit/);
    expect(w.loan).toBe(LOAN_CAP_DEFAULT);
  });

  it('honours a per-level cap', () => {
    const w = world5({ loanCap: 20000 });
    expect(w.apply({ type: 'takeLoan', amount: 25000 }).ok).toBe(false);
    const r = w.apply({ type: 'takeLoan', amount: 15000 });
    expect(r.ok).toBe(true);
    const r2 = w.apply({ type: 'takeLoan', amount: 10000 });
    expect(r2.ok).toBe(false);
    expect(r2.reason).toMatch(/5,000 more/);
  });

  it('is repaid in steps, from the bank balance only', () => {
    const w = world5();
    mustApply(w, { type: 'takeLoan', amount: 10000 });
    expect(w.apply({ type: 'repayLoan', amount: 15000 }).reason).toMatch(/only owe/);
    expect(w.apply({ type: 'repayLoan', amount: 2000 }).ok).toBe(false);
    mustApply(w, { type: 'repayLoan', amount: 5000 });
    expect(w.loan).toBe(5000);
    w.money = 3000;
    expect(w.apply({ type: 'repayLoan', amount: 5000 })).toEqual({ ok: false, reason: 'Not enough money' });
    w.money = 9000;
    mustApply(w, { type: 'repayLoan', amount: 5000 });
    expect(w.loan).toBe(0);
    expect(w.apply({ type: 'repayLoan', amount: 5000 })).toEqual({ ok: false, reason: 'You have no loan' });
  });

  it('charges interest every month as an expense', () => {
    const a = world5({}, 3);
    const b = world5({}, 3);
    mustApply(b, { type: 'takeLoan', amount: 20000 });
    run(a, MONTH_TICKS);
    run(b, MONTH_TICKS);
    const interest = Math.round(20000 * LOAN_RATE);
    expect(interest).toBeGreaterThan(0);
    expect(b.stats.lastMonthExpenses! - a.stats.lastMonthExpenses!).toBe(interest);
    expect(b.money - a.money).toBe(20000 - interest);
  });

  it('counts against hospital value and the money goal, so borrowing cannot win', () => {
    const w = world5({ goals: [{ kind: 'money', target: 50000, star2: 60000, star3: 80000 }] });
    const v = w.hospitalValue;
    mustApply(w, { type: 'takeLoan', amount: 50000 });
    expect(w.hospitalValue).toBe(v);
    expect(w.goalProgress()[0].current).toBe(w.money - 50000);
    expect(w.goalProgress()[0].met).toBe(false);
    run(w, 100);
    expect(w.status).toBe('playing');
    mustApply(w, { type: 'repayLoan', amount: 50000 });
    expect(w.goalProgress()[0].current).toBe(w.money);
  });

  it('judges bankruptcy by the bank balance, not the net figure', () => {
    const w = world5();
    mustApply(w, { type: 'takeLoan', amount: 50000 });
    w.money = -4000; // minMoney is -5000 on the fixture level; net worth is far lower
    run(w, 100);
    expect(w.status).toBe('playing');
    w.money = -6000;
    run(w, 100);
    expect(w.status).toBe('lost');
  });
});

describe('history', () => {
  it('records one entry per month with the month\'s counts', () => {
    const { w, doc } = flowWorld({ lounge: true });
    void doc;
    run(w, 3 * MONTH_TICKS - w.tick, undefined, false);
    expect(w.history.length).toBe(3);
    expect(w.history.map((h) => h.month)).toEqual([1, 2, 3]);
    for (const h of w.history) {
      expect(Number.isFinite(h.money)).toBe(true);
      expect(h.reputation).toBeGreaterThanOrEqual(0);
      expect(h.visitors).toBeGreaterThanOrEqual(0);
    }
    expect(w.history.reduce((n, h) => n + h.visitors, 0)).toBeGreaterThan(5);
    expect(w.history.reduce((n, h) => n + h.cured, 0)).toBeLessThanOrEqual(w.stats.cured);
    expect(w.history[2].money).toBe(Math.round(w.money));
  });
});

describe('year end', () => {
  const stamp = (w: World, f: (y: World['year']) => void) => {
    f(w.year);
    w.tick = 12 * MONTH_TICKS;
    w.events = [];
    yearClose(w);
  };

  it('does nothing before the twelfth month and reports on it', () => {
    const w = world5();
    w.tick = 5 * MONTH_TICKS;
    yearClose(w);
    expect(w.lastYear).toBeNull();
    run(w, 7 * MONTH_TICKS, undefined, false);
    expect(w.lastYear).not.toBeNull();
    expect(w.lastYear!.year).toBe(1);
  });

  it('counts sent-home patients against the cure rate and the cure-rate prize', () => {
    const w = world5();
    stamp(w, (y) => {
      y.cured = 83;
      y.sentHome = 109;
      y.visitors = 192;
      y.samples = 10;
    });
    const r = w.lastYear!;
    expect(r.cureRate).toBeCloseTo(83 / 192, 9);
    expect(r.awards.map((x) => x.id)).not.toContain('golden_thermometer');
  });

  it('computes stats and a yearEnd event, then starts a fresh year', () => {
    const w = world5();
    w.stats.reputation = 400;
    stamp(w, (y) => {
      y.cured = 30;
      y.died = 1;
      y.gaveUp = 4;
      y.visitors = 50;
      y.income = 1000;
      y.expenses = 2000;
      y.samples = 10;
      y.waitingSum = 100;
      y.moraleSum = 6;
      y.dirtSum = 2;
    });
    const r = w.lastYear!;
    expect(r).toMatchObject({ year: 1, cured: 30, died: 1, gaveUp: 4, visitors: 50, income: 1000, expenses: 2000 });
    expect(r.cureRate).toBeCloseTo(30 / 35, 9);
    expect(r.avgWaiting).toBe(10);
    expect(r.avgMorale).toBeCloseTo(0.6, 9);
    expect(r.avgDirt).toBeCloseTo(0.2, 9);
    expect(w.events.find((e) => e.type === 'yearEnd')).toMatchObject({ type: 'yearEnd', report: { year: 1 } });
    expect(w.year.cured).toBe(0);
    expect(w.year.samples).toBe(0);
  });

  const report = (over: Partial<YearReport>): YearReport => ({
    year: 1, cured: 0, died: 0, gaveUp: 0, sentHome: 0, visitors: 0, walkouts: 0, income: 0, expenses: 0, cureRate: 0,
    avgWaiting: 12, avgMorale: 0.5, avgDirt: 0.2, repStart: 500, repEnd: 500, moneyEnd: 0, awards: [], ...over,
  });

  it('has about nine awards with original names, prizes and booby prizes', () => {
    expect(AWARD_DEFS.length).toBeGreaterThanOrEqual(8);
    expect(AWARD_DEFS.filter((a) => a.kind === 'prize').length).toBeGreaterThanOrEqual(4);
    expect(AWARD_DEFS.filter((a) => a.kind === 'booby').length).toBeGreaterThanOrEqual(2);
    expect(new Set(AWARD_DEFS.map((a) => a.id)).size).toBe(AWARD_DEFS.length);
    for (const a of AWARD_DEFS) expect(a.cash !== 0 || a.reputation !== 0).toBe(true);
    expect(AWARD_DEFS.filter((a) => a.test(report({}))).length).toBe(0);
  });

  it('each award triggers on its own criteria', () => {
    const t = (id: string, r: YearReport) => AWARD_DEFS.find((a) => a.id === id)!.test(r);
    expect(t('golden_thermometer', report({ cured: 95, died: 5, cureRate: 0.95 }))).toBe(true);
    expect(t('golden_thermometer', report({ cured: 5, cureRate: 1 }))).toBe(false); // too few patients to mean anything
    expect(t('quiet_year', report({ cured: 20 }))).toBe(true);
    expect(t('quiet_year', report({ cured: 20, died: 1 }))).toBe(false);
    expect(t('gleaming_mop', report({ avgDirt: 0.02 }))).toBe(true);
    expect(t('gleaming_mop', report({ avgDirt: 0.3 }))).toBe(false);
    expect(t('warm_cuppa', report({ avgMorale: 0.8 }))).toBe(true);
    expect(t('brisk_queue', report({ visitors: 40, avgWaiting: 3 }))).toBe(true);
    expect(t('brisk_queue', report({ visitors: 40, avgWaiting: 15 }))).toBe(false);
    expect(t('fat_purse', report({ income: 3000, expenses: 1000 }))).toBe(true);
    expect(t('revolving_door', report({ walkouts: 3 }))).toBe(true);
    expect(t('revolving_door', report({ walkouts: 1 }))).toBe(false);
    expect(t('grubby_cup', report({ avgDirt: 0.6 }))).toBe(true);
    expect(t('rusty_scalpel', report({ died: 8 }))).toBe(true);
  });

  it('applies cash and reputation effects of the awards won', () => {
    const w = world5();
    w.stats.reputation = 400;
    const money = w.money;
    stamp(w, (y) => {
      y.cured = 40;
      y.visitors = 40;
      y.samples = 10;
      y.waitingSum = 20;
      y.moraleSum = 8;
      y.dirtSum = 0;
      y.income = 5000;
      y.expenses = 1000;
    });
    const ids = w.lastYear!.awards.map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(['golden_thermometer', 'quiet_year', 'gleaming_mop', 'warm_cuppa', 'brisk_queue', 'fat_purse']));
    const cash = w.lastYear!.awards.reduce((n, a) => n + a.cash, 0);
    // Gains have diminishing returns (applied award by award); losses are taken in full.
    let rep = 400;
    for (const aw of w.lastYear!.awards) rep += aw.reputation > 0 ? aw.reputation * repGainFactor(rep) : aw.reputation;
    expect(w.money).toBe(money + cash);
    expect(w.stats.reputation).toBeCloseTo(rep, 6);
    expect(w.lastYear!.repEnd).toBe(Math.round(rep));
  });

  it('applies the booby prizes too', () => {
    const w = world5();
    w.stats.reputation = 600;
    const money = w.money;
    stamp(w, (y) => {
      y.walkouts = 4;
      y.died = 9;
      y.cured = 10;
      y.samples = 10;
      y.dirtSum = 8;
    });
    const ids = w.lastYear!.awards.map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(['revolving_door', 'grubby_cup', 'rusty_scalpel']));
    expect(w.stats.reputation).toBeLessThan(600 - 30);
    expect(w.money).toBeLessThan(money);
  });

  it('survives a save across the year boundary', () => {
    const w = world5({}, 12);
    run(w, 12 * MONTH_TICKS - 50, undefined, false);
    const l = World.load(JSON.parse(JSON.stringify(w.save())), lvl5(), P5);
    const evs: SimEvent[] = [];
    run(w, 100, { events: evs, moneyIn: 0 }, false);
    run(l, 100, undefined, false);
    expect(evs.some((e) => e.type === 'yearEnd')).toBe(true);
    expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
    expect(l.lastYear?.year).toBe(1);
  });
});
