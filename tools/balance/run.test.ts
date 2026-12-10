/**
 * Balance run: plays every campaign level with the bot (tools/balance/bot.ts) and prints one table row per
 * level and skill profile.
 *
 *   npx vitest run --config tools/balance/vitest.config.ts
 *
 * Options (environment variables): BAL_LEVELS="1,3-5" (default all), BAL_PROFILES="good,casual,neglectful",
 * BAL_SEEDS=5, BAL_HORIZON=150000 (ticks), BAL_WORKERS=8 (parallel child processes), BAL_DETAIL=1 (one line
 * per run), BAL_OUT=file.json (also dump raw results), BAL_OFF="handyman,comforts,raises,emergencies,research,decor" (ablation: the bot ignores those systems), BAL_EVENTS=1 (per-year event rates).
 *
 * Time: 20 ticks = 1 s at 1x, so 1 minute = 1200 ticks. Targets:
 *  good      1 star after 15-30 min on levels 1-4 and 20-40 min on 5-12 (median over seeds), never loses;
 *            2 stars about 1.5-2x the 1-star time, 3 stars about 2.5-3.5x, reached on most seeds
 *            (levels 8-12 may miss on 1-2 of 5 seeds);
 *  casual    1 star on every level within about 2x the good bot's time, rarely loses on levels 1-6;
 *  neglectful never wins from level 3 on, and from level 4 on hits a lose condition on most seeds.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../../src/content';
import { LEVELS } from '../../src/content/levels';
import { World } from '../../src/sim/world';
import { Bot } from './bot';
import type { Profile } from './bot';

export interface RunResult {
  level: number;
  profile: Profile;
  seed: number;
  star1: number | null;
  star2: number | null;
  star3: number | null;
  lostAt: number | null;
  lostReason: string | null;
  ticks: number;
  cured: number;
  died: number;
  gaveUp: number;
  sentHome: number;
  reputation: number;
  money: number;
  peakPatients: number;
  rooms: number;
  moneyByMonth: number[];
  /** Every 300 ticks: [tick, money, cured, finished (cured+died+gaveUp), reputation, hospitalValue]. Only with BAL_SERIES=1. */
  series?: number[][];
  /** Goal values at the end of the run, as kind:current/star3. */
  goals: string;
  /** Counts of things that happened: raises (requests), quits, breaks (machine breakdowns), emergencies, epidemics, inspections, quakes. */
  ev: Record<string, number>;
}

const MIN = 1200;
const stopStars: Record<Profile, number> = { good: 3, casual: 2, neglectful: 1 };
/** BAL_STOP=n stops every run once it has n stars (faster 1-star tuning runs). */
const STOP = process.env.BAL_STOP ? Number(process.env.BAL_STOP) : 0;

export function simulate(level: number, profile: Profile, seed: number, horizon: number, trace = false): RunResult {
  let def = LEVELS[level - 1];
  // Calibration: goals nobody can reach, so the run never stops early and the bot never goes thrifty.
  if (process.env.BAL_CALIB) def = { ...def, goals: def.goals.map((g) => ({ ...g, target: 1e12, star2: 1e12, star3: 1e12 })) };
  if (process.env.BAL_RATE) def = { ...def, arrivalRate: Math.min(def.arrivalRate, Number(process.env.BAL_RATE)) };
  const w = new World(def, CONTENT, seed);
  const bot = new Bot(w, profile, seed, (process.env.BAL_OFF ?? '').split(',').filter(Boolean));
  bot.trace = trace;
  const res: RunResult = {
    level,
    profile,
    seed,
    star1: null,
    star2: null,
    star3: null,
    lostAt: null,
    lostReason: null,
    ticks: 0,
    cured: 0,
    died: 0,
    gaveUp: 0,
    sentHome: 0,
    reputation: 0,
    money: 0,
    peakPatients: 0,
    rooms: 0,
    moneyByMonth: [],
    goals: '',
    ev: { raises: 0, quits: 0, breaks: 0, emergencies: 0, epidemics: 0, inspections: 0, quakes: 0 },
  };
  while (w.tick < horizon) {
    bot.act();
    w.step();
    for (const e of w.events) {
      if (trace && (e.type === 'died' || e.type === 'gaveUp')) {
        const p = w.getPerson(e.personId);
        if (p && p.kind === 'patient') bot.log.push(`  t${w.tick} ${e.type}: ${p.illness} diagnosed=${p.diagnosed} state=${p.state} room=${p.roomId ? w.rooms.get(p.roomId)?.def : '-'} health=${p.health.toFixed(2)} happy=${p.happiness.toFixed(2)}`);
      }
      if (e.type === 'raiseRequested') res.ev.raises++;
      else if (e.type === 'staffQuit') res.ev.quits++;
      else if (e.type === 'machineBroke') res.ev.breaks++;
      if (e.type === 'levelLost') {
        res.lostAt = w.tick;
        res.lostReason = e.reason;
      }
    }
    w.events = [];
    if (process.env.BAL_SERIES && w.tick % 300 === 0) {
      (res.series ??= []).push([w.tick, Math.round(w.money), w.stats.cured, w.stats.cured + w.stats.died + w.stats.gaveUp + w.stats.sentHome, Math.round(w.stats.reputation), Math.round(w.hospitalValue)]);
    }
    if (w.tick % 100 === 0) {
      let n = 0;
      for (const p of w.people) if (p.kind === 'patient') n++;
      if (n > res.peakPatients) res.peakPatients = n;
      if (w.tick % 3000 === 0) res.moneyByMonth.push(Math.round(w.money));
    }
    if (w.stars >= 1 && res.star1 === null) res.star1 = w.tick;
    if (w.stars >= 2 && res.star2 === null) res.star2 = w.tick;
    if (w.stars >= 3 && res.star3 === null) res.star3 = w.tick;
    if (w.status === 'lost') break;
    if (w.stars >= (STOP || stopStars[profile])) break;
  }
  if (trace) process.stdout.write(bot.log.join("\n") + "\n");
  res.ev.emergencies = w.eventSched.started.emergency;
  res.ev.epidemics = w.eventSched.started.epidemic;
  res.ev.inspections = w.eventSched.started.inspection;
  res.ev.quakes = w.eventSched.started.quake;
  res.goals = w.goalProgress().map((g) => `${g.kind}:${Math.round(g.current)}/${g.star3}`).join(' ');
  res.ticks = w.tick;
  res.cured = w.stats.cured;
  res.died = w.stats.died;
  res.gaveUp = w.stats.gaveUp;
  res.sentHome = w.stats.sentHome;
  res.reputation = Math.round(w.stats.reputation);
  res.money = Math.round(w.money);
  res.rooms = w.rooms.size;
  return res;
}

// ---- reporting -----------------------------------------------------------------

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const mins = (t: number | null) => (t === null ? '-' : (t / MIN).toFixed(0));

function table(results: RunResult[], seeds: number): string {
  const lines: string[] = [];
  lines.push(
    'lvl profile    |  1* min (n) |  2* min (n) |  3* min (n) | lost (reasons)         | cured died gave sent  rep | peak rooms',
  );
  lines.push('-'.repeat(125));
  const levels = [...new Set(results.map((r) => r.level))].sort((a, b) => a - b);
  for (const lv of levels) {
    for (const profile of ['good', 'casual', 'neglectful'] as Profile[]) {
      const rs = results.filter((r) => r.level === lv && r.profile === profile);
      if (rs.length === 0) continue;
      const col = (pick: (r: RunResult) => number | null) => {
        const got = rs.map(pick).filter((x): x is number => x !== null);
        return `${mins(median(got))} (${got.length}/${rs.length})`.padStart(12);
      };
      const lost = rs.filter((r) => r.lostAt !== null);
      const reasons = new Map<string, number>();
      for (const r of lost) reasons.set(r.lostReason!.replace('You went ', '').replace('Your ', '').replace('Too many patients died', 'deaths'), (reasons.get(r.lostReason!.replace('You went ', '').replace('Your ', '').replace('Too many patients died', 'deaths')) ?? 0) + 1);
      const lostStr = lost.length === 0 ? '0' : `${lost.length}: ` + [...reasons].map(([k, v]) => `${k} ${v}`).join(', ');
      const med = (f: (r: RunResult) => number) => String(Math.round(median(rs.map(f))!)).padStart(4);
      lines.push(
        `${String(lv).padStart(2)}  ${profile.padEnd(10)} |${col((r) => r.star1)} |${col((r) => r.star2)} |${col((r) => r.star3)} | ${lostStr.padEnd(22).slice(0, 22)} | ${med((r) => r.cured)} ${med((r) => r.died)} ${med((r) => r.gaveUp)} ${med((r) => r.sentHome)} ${med((r) => r.reputation)} | ${med((r) => r.peakPatients)} ${med((r) => r.rooms)}`,
      );
    }
  }
  void seeds;
  return lines.join('\n');
}

// ---- orchestration -------------------------------------------------------------

function parseLevels(s: string | undefined): number[] {
  if (!s) return LEVELS.map((_, i) => i + 1);
  const out: number[] = [];
  for (const part of s.split(',')) {
    const m = part.match(/^(\d+)-(\d+)$/);
    if (m) for (let i = +m[1]; i <= +m[2]; i++) out.push(i);
    else out.push(+part);
  }
  return out;
}

interface Job {
  level: number;
  profile: Profile;
  seed: number;
}

function jobList(): Job[] {
  const levels = parseLevels(process.env.BAL_LEVELS);
  const profiles = (process.env.BAL_PROFILES ?? 'good,casual,neglectful').split(',') as Profile[];
  const seeds = Number(process.env.BAL_SEEDS ?? 5);
  const jobs: Job[] = [];
  for (const level of levels) for (const profile of profiles) for (let s = 1; s <= seeds; s++) if (!process.env.BAL_SEED || Number(process.env.BAL_SEED) === s) jobs.push({ level, profile, seed: s });
  return jobs;
}

const HORIZON = Number(process.env.BAL_HORIZON ?? 150_000);
const child = process.env.BAL_CHILD; // "k/K" when this process is a worker

describe('balance', () => {
  it('plays the campaign', async () => {
    const jobs = jobList();
    if (child) {
      const [k, K] = child.split('/').map(Number);
      const mine = jobs.filter((_, i) => i % K === k);
      const results = mine.map((j) => simulate(j.level, j.profile, j.seed, HORIZON));
      writeFileSync(process.env.BAL_CHILD_OUT!, JSON.stringify(results));
      return;
    }
    if (process.env.BAL_WORKERS === "0") {
      // In-process, with the bot's action log, for debugging one run.
      for (const j of jobs) process.stdout.write(JSON.stringify(simulate(j.level, j.profile, j.seed, HORIZON, true)) + "\n");
      return;
    }
    const workers = Math.max(1, Math.min(Number(process.env.BAL_WORKERS ?? 8), jobs.length));
    const dir = mkdtempSync(join(tmpdir(), 'balance-'));
    const vitestBin = join(process.cwd(), 'node_modules', 'vitest', 'vitest.mjs');
    const outs: string[] = [];
    const procs: Promise<void>[] = [];
    for (let k = 0; k < workers; k++) {
      const out = join(dir, `w${k}.json`);
      outs.push(out);
      procs.push(
        new Promise<void>((resolve, reject) => {
          const p = spawn(process.execPath, [vitestBin, 'run', '--config', 'tools/balance/vitest.config.ts', 'tools/balance/run.test.ts'], {
            env: { ...process.env, BAL_CHILD: `${k}/${workers}`, BAL_CHILD_OUT: out },
            stdio: 'ignore',
          });
          p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('worker ' + k + ' failed (' + code + ')'))));
        }),
      );
    }
    await Promise.all(procs);
    const results: RunResult[] = outs.flatMap((o) => JSON.parse(readFileSync(o, 'utf8')) as RunResult[]);
    results.sort((a, b) => a.level - b.level || a.profile.localeCompare(b.profile) || a.seed - b.seed);
    if (process.env.BAL_OUT) writeFileSync(process.env.BAL_OUT, JSON.stringify(results));
    process.stdout.write('\n' + table(results, Number(process.env.BAL_SEEDS ?? 5)) + '\n');
    if (process.env.BAL_DETAIL) {
      for (const r of results) {
        process.stdout.write(
          `L${r.level} ${r.profile} s${r.seed}: stars@ ${mins(r.star1)}/${mins(r.star2)}/${mins(r.star3)} min lost=${r.lostReason ?? '-'}@${r.lostAt ?? '-'} cured ${r.cured} died ${r.died} gave ${r.gaveUp} sent ${r.sentHome} rep ${r.reputation} money ${r.money} peak ${r.peakPatients} rooms ${r.rooms} goals ${r.goals}\n`,
        );
      }
    }
    expect(results.length).toBe(jobs.length);
  });
});
