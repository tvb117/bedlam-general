import type { GoalKind } from '../content/types';
import type { GoalProgress } from '../sim/types';
import { h, money, setter, starIcons, type Game } from './state';

export const GOAL_LABEL: Record<GoalKind, string> = {
  money: 'Bank balance',
  reputation: 'Reputation',
  cured: 'Patients cured',
  curePercent: 'Cure rate',
  hospitalValue: 'Hospital value',
};

/** Format a goal value in plain words. */
export function goalValue(kind: GoalKind, v: number): string {
  switch (kind) {
    case 'money':
    case 'hospitalValue':
      return money(v);
    case 'curePercent':
      return Math.round(v) + '%';
    default:
      return String(Math.round(v));
  }
}

export interface GoalsPanel {
  /** Rebuild the rows for the game's current level. */
  rebind(): void;
  update(now: number): void;
}

interface Row {
  kind: GoalKind;
  labelText: Text;
  fill: HTMLElement;
  check: HTMLElement;
  value: (s: string) => void;
  met: boolean;
  frac: number;
}

export function createGoalsPanel(game: Game): GoalsPanel {
  const root = document.getElementById('goals')!;
  root.textContent = '';
  const head = h('div', 'ptitle goals-head');
  const title = h('span', '', 'Goals');
  const stars = starIcons();
  const toggle = h('button', 'x', '–');
  toggle.title = 'Collapse or expand';
  head.append(title, stars.el, toggle);
  const body = h('div', 'goals-body');
  root.append(head, body);

  // In a small window the goals start folded up to their header, so they do not eat the column.
  let collapsed = window.innerWidth < 1100;
  body.classList.toggle('hidden', collapsed);
  toggle.textContent = collapsed ? '+' : '–';
  toggle.addEventListener('click', () => {
    collapsed = !collapsed;
    body.classList.toggle('hidden', collapsed);
    toggle.textContent = collapsed ? '+' : '–';
  });

  let rows: Row[] = [];
  let deaths: ((s: string) => void) | null = null;
  let last = 0;

  function rebind(): void {
    const level = game.world.level;
    body.textContent = '';
    rows = [];
    deaths = null;
    for (const g of level.goals) {
      const wrap = h('div', 'goal');
      const top = h('div', 'line');
      const label = h('span', 'lbl');
      const labelText = document.createTextNode(GOAL_LABEL[g.kind]);
      label.appendChild(labelText);
      const check = h('span', 'check', '✓');
      label.appendChild(check);
      const val = h('span', 'val small');
      top.append(label, val);
      const track = h('div', 'goalbar');
      const fill = h('i');
      track.appendChild(fill);
      const max = Math.max(g.star3, g.star2, g.target, 1);
      const ticks: [number, string][] = [[g.target, '1'], [g.star2, '2'], [g.star3, '3']];
      for (const [v, n] of ticks) {
        const t = h('b', 'tick');
        t.style.left = Math.min(100, (v / max) * 100) + '%';
        t.title = n + (n === '1' ? ' star: ' : ' stars: ') + goalValue(g.kind, v);
        track.appendChild(t);
      }
      wrap.append(top, track);
      body.appendChild(wrap);
      rows.push({ kind: g.kind, labelText, fill, check, value: setter(val), met: false, frac: -1 });
    }
    // Lose limits.
    const lose = level.lose;
    const lim = h('div', 'limits small');
    lim.appendChild(h('div', '', 'Overdraft limit ' + money(lose.minMoney)));
    if (lose.minReputation !== undefined) lim.appendChild(h('div', '', 'Reputation floor ' + Math.round(lose.minReputation)));
    if (lose.maxDeaths !== undefined) {
      const d = h('div');
      lim.appendChild(d);
      const set = setter(d);
      const max = lose.maxDeaths;
      deaths = (s) => set('Deaths ' + s + ' / ' + max);
    }
    body.appendChild(lim);
    last = 0;
  }

  return {
    rebind,
    update(now) {
      if (now - last < 200) return;
      last = now;
      const world = game.world;
      stars.set(world.stars);
      const prog: GoalProgress[] = world.goalProgress();
      for (let i = 0; i < prog.length && i < rows.length; i++) {
        const g = prog[i];
        const r = rows[i];
        const max = Math.max(g.star3, g.star2, g.target, 1);
        const frac = Math.round(Math.min(1, Math.max(0, g.current / max)) * 100);
        if (frac !== r.frac) {
          r.frac = frac;
          r.fill.style.width = frac + '%';
        }
        if (g.met !== r.met) {
          r.met = g.met;
          r.check.classList.toggle('on', g.met);
          r.fill.classList.toggle('met', g.met);
        }
        r.value(goalValue(g.kind, g.current) + ' / ' + goalValue(g.kind, g.target));
        // The bank-balance goal counts money net of the loan: say so while there is one.
        if (r.kind === 'money') {
          const text = world.loan > 0 ? 'Bank balance (after loan)' : GOAL_LABEL.money;
          if (r.labelText.data !== text) r.labelText.data = text;
        }
      }
      deaths?.(String(world.stats.died));
    },
  };
}
