import { extrasPaid } from './furnish';
import { cureRate, finishedPatients, spend } from './economy';
import { DIRS } from './grid';
import type { CommandResult, GoalProgress } from './types';
import type { World } from './world';

const OK: CommandResult = { ok: true };
const fail = (reason: string): CommandResult => ({ ok: false, reason });

/** A level needs this many finished patients before the cure percentage counts. */
export const CURE_PERCENT_MIN_PATIENTS = 10;

// ---- land ---------------------------------------------------------------------

export function checkPlot(world: World, plotId: number): CommandResult {
  const plot = world.level.plots.find((p) => p.id === plotId);
  if (!plot) return fail('No such plot');
  if (world.ownedPlots.includes(plotId)) return fail('You already own this plot');
  if (world.money < plot.price) return fail('Not enough money');
  const grid = world.grid;
  let touches = false;
  for (let y = plot.y; y < plot.y + plot.h && !touches; y++) {
    for (let x = plot.x; x < plot.x + plot.w && !touches; x++) {
      for (const d of DIRS) {
        const nx = x + d.dx;
        const ny = y + d.dy;
        const inside = nx >= plot.x && nx < plot.x + plot.w && ny >= plot.y && ny < plot.y + plot.h;
        if (!inside && grid.isOwned(nx, ny)) {
          touches = true;
          break;
        }
      }
    }
  }
  if (!touches) return fail('Not next to your hospital');
  return OK;
}

export function buyPlot(world: World, plotId: number): CommandResult {
  const res = checkPlot(world, plotId);
  if (!res.ok) return res;
  const plot = world.level.plots.find((p) => p.id === plotId)!;
  const grid = world.grid;
  for (let y = plot.y; y < plot.y + plot.h; y++) {
    for (let x = plot.x; x < plot.x + plot.w; x++) grid.owned[grid.idx(x, y)] = 1;
  }
  world.ownedPlots.push(plotId);
  world.ownedPlots.sort((a, b) => a - b);
  grid.version++;
  spend(world, plot.price);
  return OK;
}

// ---- goals --------------------------------------------------------------------

export function hospitalValue(world: World): number {
  let v = world.money - world.loan;
  for (const r of world.rooms.values()) v += ((world.content.rooms[r.def]?.cost ?? 0) + (r.extraPaid ?? 0) + extrasPaid(world, r)) / 2;
  for (const o of world.objects.values()) {
    const d = world.content.objects[o.def];
    if (o.roomId === 0 || d?.inRoom) v += (d?.cost ?? 0) / 2;
  }
  for (const p of world.level.plots) if (!p.owned && world.ownedPlots.includes(p.id)) v += p.price;
  return v;
}

export function goalProgress(world: World): GoalProgress[] {
  const st = world.stats;
  const finished = finishedPatients(st);
  return world.level.goals.map((g) => {
    let current = 0;
    switch (g.kind) {
      case 'money':
        current = world.money - world.loan;
        break;
      case 'reputation':
        current = st.reputation;
        break;
      case 'cured':
        current = st.cured;
        break;
      case 'curePercent':
        current = finished >= CURE_PERCENT_MIN_PATIENTS ? cureRate(st) * 100 : 0;
        break;
      case 'hospitalValue':
        current = hospitalValue(world);
        break;
    }
    return { kind: g.kind, current, target: g.target, star2: g.star2, star3: g.star3, met: current >= g.target };
  });
}

// ---- win and lose -------------------------------------------------------------

function loseReason(world: World): string | null {
  const l = world.level.lose;
  if (world.money < l.minMoney) return 'You went bankrupt';
  if (l.minReputation !== undefined && world.stats.reputation < l.minReputation) return 'Your reputation collapsed';
  if (l.maxDeaths !== undefined && world.stats.died >= l.maxDeaths) return 'Too many patients died';
  return null;
}

/** Once per day: win, stars and loss. */
export function checkLevel(world: World): void {
  if (world.status === 'lost') return;
  const goals = goalProgress(world);
  if (world.status === 'playing') {
    if (goals.length > 0 && goals.every((g) => g.met)) {
      world.status = 'won';
      world.stars = 1;
      world.events.push({ type: 'levelWon' });
    } else {
      const reason = loseReason(world);
      if (reason) {
        world.status = 'lost';
        world.events.push({ type: 'levelLost', reason });
        return;
      }
    }
  }
  if (world.status === 'won') {
    let stars: 1 | 2 | 3 = 1;
    if (goals.every((g) => g.current >= g.star2)) stars = 2;
    if (goals.every((g) => g.current >= g.star3)) stars = 3;
    if (stars > world.stars) {
      world.stars = stars;
      world.events.push({ type: 'stars', stars: stars as 2 | 3 });
    }
  }
}
