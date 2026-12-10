import { addReputation, cureRate, finishedPatients, notice, spend } from './economy';
import { dirtiness } from './litter';
import { researchMonthEnd } from './research';
import { HISTORY_MAX, LOAN_CAP_DEFAULT, LOAN_RATE, LOAN_STEP, MONTH_TICKS } from './tuning';
import type { Award, CommandResult, HistoryEntry, YearAcc, YearReport } from './types';
import { moraleOf } from './work';
import type { World } from './world';

const OK: CommandResult = { ok: true };
const fail = (reason: string): CommandResult => ({ ok: false, reason });

export function newYearAcc(repStart: number, moneyStart: number): YearAcc {
  return {
    cured: 0,
    died: 0,
    gaveUp: 0,
    sentHome: 0,
    visitors: 0,
    walkouts: 0,
    income: 0,
    expenses: 0,
    samples: 0,
    waitingSum: 0,
    moraleSum: 0,
    dirtSum: 0,
    repStart,
    moneyStart,
    mCured: 0,
    mDied: 0,
    mVisitors: 0,
  };
}

// ---- loans -------------------------------------------------------------------------

export function loanCap(world: World): number {
  return world.level.loanCap ?? LOAN_CAP_DEFAULT;
}

const fmt = (n: number) => '$' + n.toLocaleString('en-US');

export function takeLoan(world: World, amount: number): CommandResult {
  if (!Number.isInteger(amount) || amount <= 0 || amount % LOAN_STEP !== 0) return fail('Loans come in steps of ' + fmt(LOAN_STEP));
  const cap = loanCap(world);
  if (world.loan + amount > cap) {
    const room = Math.max(0, cap - world.loan);
    return fail(room > 0 ? 'You can only borrow ' + fmt(room) + ' more (limit ' + fmt(cap) + ')' : 'You have reached the loan limit of ' + fmt(cap));
  }
  world.loan += amount;
  world.money += amount;
  return OK;
}

export function repayLoan(world: World, amount: number): CommandResult {
  if (!Number.isInteger(amount) || amount <= 0 || amount % LOAN_STEP !== 0) return fail('Repayments come in steps of ' + fmt(LOAN_STEP));
  if (world.loan <= 0) return fail('You have no loan');
  if (amount > world.loan) return fail('You only owe ' + fmt(world.loan));
  if (world.money < amount) return fail('Not enough money');
  world.loan -= amount;
  world.money -= amount;
  return OK;
}

// ---- awards ---------------------------------------------------------------------------

interface AwardDef {
  id: string;
  name: string;
  kind: 'prize' | 'booby';
  text: string;
  cash: number;
  reputation: number;
  test: (r: YearReport) => boolean;
}

const finished = (r: YearReport) => finishedPatients(r);

export const AWARD_DEFS: AwardDef[] = [
  { id: 'golden_thermometer', name: 'The Golden Thermometer', kind: 'prize', text: 'Nine in ten patients walked out cured.', cash: 4000, reputation: 15, test: (r) => finished(r) >= 15 && r.cureRate >= 0.9 },
  { id: 'quiet_year', name: 'The Quiet Year Ribbon', kind: 'prize', text: 'Not a single patient was lost all year.', cash: 2000, reputation: 20, test: (r) => finished(r) >= 15 && r.died === 0 },
  { id: 'gleaming_mop', name: 'The Gleaming Mop', kind: 'prize', text: 'The corridors were so clean you could eat off them (please do not).', cash: 1500, reputation: 8, test: (r) => r.avgDirt <= 0.08 },
  { id: 'warm_cuppa', name: 'The Warm Cuppa', kind: 'prize', text: 'Your staff were happier than average, and said so.', cash: 1500, reputation: 6, test: (r) => r.avgMorale >= 0.68 },
  { id: 'brisk_queue', name: 'The Brisk Queue Trophy', kind: 'prize', text: 'Nobody waited long: the queues stayed short all year.', cash: 2000, reputation: 10, test: (r) => r.visitors >= 15 && r.avgWaiting <= 8 },
  { id: 'fat_purse', name: 'The Fat Purse', kind: 'prize', text: 'Takings beat spending by a wide margin.', cash: 3000, reputation: 0, test: (r) => r.expenses > 0 && r.income >= 1.4 * r.expenses },
  { id: 'revolving_door', name: 'The Revolving Door', kind: 'booby', text: 'Several members of staff walked out this year.', cash: -1000, reputation: -10, test: (r) => r.walkouts >= 2 },
  { id: 'grubby_cup', name: 'The Grubby Corridor Cup', kind: 'booby', text: 'The floors were a disgrace. Somebody found a sandwich from last spring.', cash: -1500, reputation: -15, test: (r) => r.avgDirt >= 0.4 },
  { id: 'rusty_scalpel', name: 'The Rusty Scalpel', kind: 'booby', text: 'Far too many patients were lost this year.', cash: 0, reputation: -20, test: (r) => r.died >= 6 },
];

// ---- per day / month / year ---------------------------------------------------------------

/** Once a day: samples for the year's averages. */
export function sampleDay(world: World): void {
  let waiting = 0;
  let m = 0;
  let n = 0;
  for (const p of world.people) {
    if (p.kind === 'patient') {
      if (p.inspector || p.state === 'leaving' || p.state === 'inRoom') continue;
      waiting++;
    } else if (!p.leaving) {
      m += moraleOf(p);
      n++;
    }
  }
  const y = world.year;
  y.samples++;
  y.waitingSum += waiting;
  y.moraleSum += n > 0 ? m / n : 0.75;
  y.dirtSum += dirtiness(world);
}

/** Called from monthEnd once salaries are paid, before the month figures reset. */
export function monthClose(world: World): void {
  const st = world.stats;
  if (world.loan > 0) {
    const interest = Math.round(world.loan * LOAN_RATE);
    if (interest > 0) spend(world, interest);
  }
  researchMonthEnd(world);
  const y = world.year;
  y.income += st.monthIncome;
  y.expenses += st.monthExpenses;
  const month = Math.round(world.tick / MONTH_TICKS);
  const h: HistoryEntry = {
    month,
    money: Math.round(world.money),
    reputation: Math.round(st.reputation),
    cured: y.mCured,
    died: y.mDied,
    visitors: y.mVisitors,
    loan: world.loan,
  };
  world.history.push(h);
  if (world.history.length > HISTORY_MAX) world.history.splice(0, world.history.length - HISTORY_MAX);
  y.mCured = 0;
  y.mDied = 0;
  y.mVisitors = 0;
}

/** After the month's figures were rolled over: on every twelfth month, award the year. */
export function yearClose(world: World): void {
  const month = Math.round(world.tick / MONTH_TICKS);
  if (month % 12 !== 0) return;
  const y = world.year;
  const report: YearReport = {
    year: month / 12,
    cured: y.cured,
    died: y.died,
    gaveUp: y.gaveUp,
    sentHome: y.sentHome,
    visitors: y.visitors,
    walkouts: y.walkouts,
    income: Math.round(y.income),
    expenses: Math.round(y.expenses),
    cureRate: cureRate(y),
    avgWaiting: y.samples > 0 ? y.waitingSum / y.samples : 0,
    avgMorale: y.samples > 0 ? y.moraleSum / y.samples : 0.75,
    avgDirt: y.samples > 0 ? y.dirtSum / y.samples : 0,
    repStart: Math.round(y.repStart),
    repEnd: Math.round(world.stats.reputation),
    moneyEnd: Math.round(world.money),
    awards: [],
  };
  for (const d of AWARD_DEFS) {
    if (!d.test(report)) continue;
    report.awards.push({ id: d.id, name: d.name, text: d.text, kind: d.kind, cash: d.cash, reputation: d.reputation });
  }
  for (const a of report.awards) applyAward(world, a);
  report.repEnd = Math.round(world.stats.reputation);
  report.moneyEnd = Math.round(world.money);
  world.lastYear = report;
  world.year = newYearAcc(world.stats.reputation, world.money);
  world.events.push({ type: 'yearEnd', report });
  const names = report.awards.map((a) => a.name);
  notice(world, 'yearEnd', 'Year ' + report.year + ' is over' + (names.length > 0 ? ': ' + names.join(', ') : ''), 0);
}

function applyAward(world: World, a: Award): void {
  if (a.cash > 0) {
    world.money += a.cash;
    world.stats.monthIncome += a.cash;
  } else if (a.cash < 0) spend(world, -a.cash);
  if (a.reputation !== 0) addReputation(world, a.reputation);
}
