import { audio } from '../audio';
import type { LevelDef, RoomDef } from '../content/types';
import {
  BONUS_COST,
  EMERGENCY_DECLINE_REP,
  EPI_COVER_TICKS,
  LOAN_RATE,
  LOAN_STEP,
  RAISE_DEADLINE,
  VACCINE_COST,
} from '../sim/tuning';
import type { Stats, YearReport } from '../sim/types';
import { GOAL_LABEL, goalValue } from './goals';
import { awardIcon } from './icons';
import { daysText, h, money, starRow, type UiState } from './state';
import type { Progress } from './storage';

/**
 * Full-window DOM overlays: main menu, campaign map, briefing, won, lost, pause and a few small dialogs.
 * Only one is open at a time. Opening one freezes the game (ui.modalOpen); the app loop checks isOpen().
 */

export type ScreenKind = 'menu' | 'howto' | 'campaign' | 'briefing' | 'won' | 'lost' | 'pause' | 'message' | 'year';

export interface MenuOptions {
  /** Short text about the autosave ("Cherry Tree Surgery, month 3"), or null when there is none. */
  continueInfo: string | null;
  onContinue: () => void;
  onCampaign: () => void;
  onSandbox: () => void;
  onHow: () => void;
}

export interface CampaignOptions {
  levels: LevelDef[];
  progress: Progress;
  isUnlocked: (index: number) => boolean;
  onPick: (index: number) => void;
  onBack: () => void;
}

export interface BriefingOptions {
  level: LevelDef;
  /** 1-based position in the campaign, 0 for the sandbox. */
  number: number;
  total: number;
  previous: LevelDef | null;
  roomDefs: Record<string, RoomDef>;
  onStart: () => void;
  onBack: () => void;
}

export interface SummaryOptions {
  level: LevelDef;
  stats: Stats;
  money: number;
}

export interface WonOptions extends SummaryOptions {
  stars: number;
  onKeep: () => void;
  /** null when this was the last level or the sandbox. */
  onNext: (() => void) | null;
  onSelect: () => void;
  selectLabel: string;
}

export interface LostOptions extends SummaryOptions {
  reason: string;
  onRetry: () => void;
  onSelect: () => void;
  selectLabel: string;
}

export interface YearOptions {
  report: YearReport;
  /** Label of the button that closes the report ("Continue" at year end, "Back" from the pause menu). */
  doneLabel: string;
  onDone: () => void;
}

export interface PauseOptions {
  onResume: () => void;
  /** Shows last year's report; null while there is none yet. */
  onLastYear: (() => void) | null;
  /** Returns true when the save was written. */
  onSave: () => boolean;
  onRestart: () => void;
  onQuit: () => void;
}

interface HowSection {
  title: string;
  items: string[];
}

/** Numbers come from the same constants the simulation uses. */
function howToSections(): HowSection[] {
  return [
    {
      title: 'The basics',
      items: [
        'Build rooms from the bar at the bottom: pick one, drag out its floor in the corridor area, then click a corridor tile beside it for the door.',
        'Hire staff (Staff button) before you open the doors. Every room needs the people listed in its tooltip. Some need special skills.',
        'Patients arrive, register at a reception desk, are diagnosed and then cured for a fee. Put a reception desk and benches in the corridor.',
        'Watch the Goals panel: reach every target to win the level, then keep playing for more stars. Do not go too far into debt or let too many patients die.',
        'Buy neighbouring land from the Land tab, or by clicking a FOR SALE sign.',
        'Controls: drag or W A S D to pan, mouse wheel to zoom, Space to pause, 1 2 3 for speed, Esc to cancel or open the menu. F1 to F4 switch the map views.',
      ],
    },
    {
      title: 'Needs',
      items: [
        'Patients get thirsty and need the toilet. A drinks machine sells a drink, and restrooms let them relieve themselves; without either they grow cross and may have accidents.',
        'Patients also feel the temperature. Radiators warm the tiles around them; the Warmth view (F1) shows where it is too cold or hot.',
      ],
    },
    {
      title: 'Upkeep',
      items: [
        'Machines wear out with use and break down. Handymen repair and service them and sweep up litter; litter bins mean less mess. Replace a worn-out machine from its panel.',
        'Salaries, radiator upkeep and loan interest are paid at the end of every month.',
      ],
    },
    {
      title: 'Research',
      items: [
        'Some levels have a Research Laboratory. It works once a doctor with the Researcher skill is at the bench.',
        'In the Research panel, split the effort between three things: new rooms (locked rooms in the build bar show a padlock until researched), better cures, and tougher machines. A monthly budget makes research faster.',
      ],
    },
    {
      title: 'Training',
      items: [
        'A Training Room has a teaching doctor and desks. Send doctors there from the Staff panel: they grow in ability, and can learn the special skills their teacher has.',
        'Staff also grow a little in ability just by working, up to a limit; training takes them further.',
      ],
    },
    {
      title: 'Staff morale',
      items: [
        'Morale falls when staff are tired, cold, work among litter, face long queues or are paid less than they think fair. Low morale slows them down. Quirks on each person change how they work.',
        'Unhappy for long enough, and they demand a raise: give it, or refuse and risk them quitting within ' +
          daysText(RAISE_DEADLINE) +
          '. You can also pay a ' +
          money(BONUS_COST) +
          ' bonus to cheer someone up, or set salaries yourself in the Staff panel.',
      ],
    },
    {
      title: 'Furnishing rooms',
      items: [
        'After you size a room and choose its door, you furnish it yourself (switch on "Auto-furnish new rooms" in the Rooms tab to skip this). The furnish panel lists the pieces the room needs, optional extras with their prices, and what happens in a visit, step by step. A room stays closed, with a "Needs furniture" sign over its door, until every required piece is placed and can be reached from the door.',
        'Pick a piece, then click the floor: green is allowed, red shows the reason in the hint bar. R turns the piece (Shift+R turns it back), right-click puts it down again, Esc leaves. Click a placed piece to pick it up and move it; Del sells it. Auto-arrange lays out whatever is still missing.',
        'Layout matters. Every visit is a chain of steps (the patient sits, the doctor talks, writes, looks in the cabinet...), and people walk between the pieces they use. While you furnish, dotted lines show the patient route (blue) and staff route (orange), with the step numbers, and the panel estimates how long a visit takes. Keep the pieces of a routine close together, leave a clear path from the door, and a room treats more patients per day. Each piece shows where a patient stands (footprints) and where staff stand (figure); chairs have a front, so turn them to face their desk.',
        'To change a finished room later, open its panel and press Furniture, or click any piece of furniture and use Turn, Move or Sell. Copy duplicates the furniture arrangement too, wherever it fits.',
      ],
    },
    {
      title: 'Editing rooms',
      items: [
        'Click a room to open its panel. Move lifts the whole room and sets it down elsewhere (click to confirm, Esc or right-click to cancel); Resize lets you drag any edge, then Confirm or press Enter; Move door picks a new doorway on the edge; Copy starts building another room of the same kind at the same size.',
        'The hint bar shows the price of each change and, in red, the reason when it is not allowed. Furniture is laid out again after a change and staff keep their posts.',
      ],
    },
    {
      title: 'Decoration and prestige',
      items: [
        'The Decoration tab holds rugs, lamps, plants and other pieces. Many can go inside rooms as well as in corridors; hover for what each one does. To take one out, use Demolish or the Remove button in its panel.',
        'Each room has a prestige score of up to five pips: floor space beyond the minimum, decoration, minus a penalty for dirt and broken machines. The room panel shows the three parts and a tip for improving it.',
      ],
    },
    {
      title: 'Loans and the year',
      items: [
        'The Bank panel lets you borrow in steps of ' +
          money(LOAN_STEP) +
          ' up to the level\'s limit. The loan costs ' +
          (LOAN_RATE * 100).toFixed(1).replace(/\.0$/, '') +
          '% interest each month, and the Bank balance goal counts your money after the loan.',
        'Every twelve months you get a year-end report with prizes and booby prizes, and a chart history of your hospital.',
      ],
    },
    {
      title: 'Events',
      items: [
        'Emergency: a group of patients is offered to you. Accept to cure them all in time for a bonus; refusing costs ' + -EMERGENCY_DECLINE_REP + ' reputation.',
        'Outbreak: declare it (a fine and a reputation hit now), or cover it up. A cover-up gives you ' +
          daysText(EPI_COVER_TICKS) +
          ' to cure or vaccinate every infected patient before an inspector arrives; click an infected patient and press Vaccinate (' +
          money(VACCINE_COST) +
          ', a nurse does it). Fail and the penalty is much worse.',
        'Inspector: an official walks round and scores corridors, queues, machines and moods. A good score pays a grant.',
        'Tremor: a rumble warns you, then the ground shakes and machines take damage.',
        'Decisions appear as cards at the top of the screen. The game keeps running while they wait, so pause if you need to think.',
      ],
    },
  ];
}


function button(label: string, cls: string, onClick: () => void): HTMLButtonElement {
  const b = h('button', cls, label);
  b.addEventListener('click', onClick);
  return b;
}

export class Screens {
  private readonly root: HTMLElement;
  private readonly toastEl: HTMLElement;
  private escape: (() => void) | null = null;
  private open = false;
  private kind: ScreenKind | null = null;

  constructor(private readonly ui: UiState) {
    this.root = document.getElementById('screens')!;
    this.toastEl = document.getElementById('toast')!;
    this.root.classList.add('hidden');
  }

  isOpen(): boolean {
    return this.open;
  }

  current(): ScreenKind | null {
    return this.kind;
  }

  /** Esc while a screen is open: screens that can be dismissed handle it, others ignore it. */
  onEscape(): void {
    this.escape?.();
  }

  close(): void {
    this.root.textContent = '';
    this.root.classList.add('hidden');
    this.open = false;
    this.kind = null;
    this.escape = null;
    this.ui.modalOpen = false;
  }

  /** A short notice at the bottom of the screen. Several can be showing at once; each fades by itself. */
  toast(text: string): void {
    const el = h('div', 'toast-item', text);
    this.toastEl.appendChild(el);
    while (this.toastEl.children.length > 4) this.toastEl.firstElementChild!.remove();
    requestAnimationFrame(() => el.classList.add('show'));
    window.setTimeout(() => el.classList.remove('show'), 3800);
    window.setTimeout(() => el.remove(), 4300);
  }

  /** Remove any toasts left over from the previous game. */
  clearToasts(): void {
    this.toastEl.textContent = '';
  }

  private show(kind: ScreenKind, wide: boolean, onEscape: (() => void) | null): HTMLElement {
    this.root.textContent = '';
    const card = h('div', 'card' + (wide ? ' wide' : ''));
    const wrap = h('div', 'screen');
    wrap.appendChild(card);
    this.root.appendChild(wrap);
    this.root.classList.remove('hidden');
    this.open = true;
    this.kind = kind;
    this.escape = onEscape;
    this.ui.modalOpen = true;
    return card;
  }

  // ---- screens --------------------------------------------------------------

  mainMenu(o: MenuOptions): void {
    const card = this.show('menu', false, null);
    card.classList.add('menu-card');
    card.appendChild(titleBlock());
    const col = h('div', 'menu-buttons');
    if (o.continueInfo !== null) {
      const b = button('Continue', 'big primary', o.onContinue);
      col.appendChild(b);
      col.appendChild(h('div', 'small center', o.continueInfo));
    }
    col.appendChild(button('Campaign', 'big' + (o.continueInfo === null ? ' primary' : ''), o.onCampaign));
    col.appendChild(button('Sandbox', 'big', o.onSandbox));
    col.appendChild(button('How to play', 'big', o.onHow));
    card.appendChild(col);
    card.appendChild(h('div', 'small center foot', 'Sandbox: every room and illness, no deadlines.'));
  }

  howToPlay(onBack: () => void): void {
    const card = this.show('howto', true, onBack);
    card.appendChild(h('div', 'screen-title', 'How to play'));
    for (const sec of howToSections()) {
      card.appendChild(h('div', 'heading', sec.title));
      const ul = h('ul', 'howto');
      for (const t of sec.items) ul.appendChild(h('li', '', t));
      card.appendChild(ul);
    }
    card.appendChild(this.row(button('Back', 'big', onBack)));
  }

  campaign(o: CampaignOptions): void {
    const card = this.show('campaign', true, o.onBack);
    card.appendChild(h('div', 'screen-title', 'Campaign'));
    card.appendChild(h('div', 'small center', 'Earn at least one star to unlock the next hospital.'));
    const grid = h('div', 'level-grid');
    o.levels.forEach((lv, i) => {
      const unlocked = o.isUnlocked(i);
      const stars = o.progress[lv.id] ?? 0;
      const b = h('button', 'level-card' + (unlocked ? '' : ' locked') + (stars > 0 ? ' done' : ''));
      b.disabled = !unlocked;
      b.appendChild(h('span', 'level-num', String(i + 1)));
      const info = h('span', 'level-info');
      info.appendChild(h('span', 'level-name', lv.name));
      info.appendChild(h('span', 'small', unlocked ? (stars > 0 ? 'Best: ' + stars + (stars === 1 ? ' star' : ' stars') : 'Not played yet') : 'Locked'));
      b.appendChild(info);
      b.appendChild(unlocked ? starRow(stars) : h('span', 'lock', 'LOCKED'));
      b.addEventListener('click', () => o.onPick(i));
      grid.appendChild(b);
    });
    card.appendChild(grid);
    card.appendChild(this.row(button('Back', 'big', o.onBack)));
  }

  briefing(o: BriefingOptions): void {
    const card = this.show('briefing', false, o.onBack);
    card.appendChild(h('div', 'small center', o.number > 0 ? 'Level ' + o.number + ' of ' + o.total : 'Sandbox'));
    card.appendChild(h('div', 'screen-title', o.level.name));
    card.appendChild(h('p', 'briefing-text', o.level.briefing));
    const ambient = o.level.ambient;
    if (typeof ambient === 'number' && ambient <= 0.35) card.appendChild(h('p', 'small', 'A draughty site: bring radiators.'));
    else if (typeof ambient === 'number' && ambient >= 0.65) card.appendChild(h('p', 'small', 'A warm site: go easy on the radiators.'));

    card.appendChild(h('div', 'heading', 'Goals'));
    const goals = h('ul', 'goal-list');
    for (const g of o.level.goals) {
      const li = h('li');
      li.appendChild(h('span', 'strong', GOAL_LABEL[g.kind] + ': '));
      li.appendChild(document.createTextNode('reach ' + goalValue(g.kind, g.target)));
      li.appendChild(h('span', 'small', '  (2 stars ' + goalValue(g.kind, g.star2) + ', 3 stars ' + goalValue(g.kind, g.star3) + ')'));
      goals.appendChild(li);
    }
    card.appendChild(goals);

    const lose = o.level.lose;
    const lines = ['bank balance falls below ' + money(lose.minMoney)];
    if (lose.minReputation !== undefined) lines.push('reputation falls below ' + Math.round(lose.minReputation));
    if (lose.maxDeaths !== undefined) lines.push(lose.maxDeaths + ' patients die');
    card.appendChild(h('div', 'small', 'You lose if your ' + lines.join(', or ') + '.'));

    const prev = new Set(o.previous?.rooms ?? []);
    const fresh = o.level.rooms.filter((r) => !prev.has(r)).map((r) => o.roomDefs[r]?.name ?? r);
    if (fresh.length > 0) {
      card.appendChild(h('div', 'heading', o.previous ? 'New rooms this level' : 'Rooms you can build'));
      const wrap = h('div', 'chips');
      for (const n of fresh) wrap.appendChild(h('span', 'chip', n));
      card.appendChild(wrap);
    }

    const r = this.row(button('Back', 'big', o.onBack), button('Start', 'big primary', o.onStart));
    card.appendChild(r);
  }

  won(o: WonOptions): void {
    const card = this.show('won', false, null);
    card.appendChild(h('div', 'screen-title win', 'Level complete!'));
    card.appendChild(h('div', 'center', o.level.name));
    const st = h('div', 'center big-stars');
    st.appendChild(starRow(o.stars));
    card.appendChild(st);
    card.appendChild(h('div', 'small center', o.stars < 3 ? 'Keep playing to earn more stars: reach the 2 and 3 star targets in the Goals panel.' : 'Perfect: all three stars.'));
    card.appendChild(statTable(o));
    const btns = [button('Keep playing', 'big', o.onKeep)];
    if (o.onNext) btns.push(button('Next level', 'big primary', o.onNext));
    btns.push(button(o.selectLabel, 'big', o.onSelect));
    card.appendChild(this.row(...btns));
  }

  lost(o: LostOptions): void {
    const card = this.show('lost', false, null);
    card.appendChild(h('div', 'screen-title lose', 'Level lost'));
    card.appendChild(h('div', 'center', o.level.name));
    card.appendChild(h('p', 'center strong reason', o.reason));
    card.appendChild(statTable(o));
    card.appendChild(this.row(button('Retry', 'big primary', o.onRetry), button(o.selectLabel, 'big', o.onSelect)));
  }

  pause(o: PauseOptions): void {
    const card = this.show('pause', false, o.onResume);
    card.appendChild(h('div', 'screen-title', 'Paused'));
    const col = h('div', 'menu-buttons');
    col.appendChild(button('Resume', 'big primary', o.onResume));
    if (o.onLastYear) col.appendChild(button("Last year's report", 'big', o.onLastYear));
    const save = button('Save', 'big', () => {
      const ok = o.onSave();
      save.textContent = ok ? 'Saved!' : 'Could not save';
    });
    col.appendChild(save);
    let armed = false;
    const restart = button('Restart level', 'big', () => {
      if (!armed) {
        armed = true;
        restart.textContent = 'Really restart?';
        restart.classList.add('danger');
        return;
      }
      o.onRestart();
    });
    col.appendChild(restart);
    col.appendChild(button('Quit to menu', 'big', o.onQuit));
    card.appendChild(col);
    card.appendChild(soundSection());
    card.appendChild(h('div', 'small center foot', 'Quitting saves your game first.'));
  }

  /** The year-end report: figures, then each award or booby prize with its icon and effect. */
  yearReport(o: YearOptions): void {
    const r = o.report;
    const card = this.show('year', true, o.onDone);
    card.classList.add('year-card');
    card.appendChild(h('div', 'small center', 'Year ' + r.year + ' is over'));
    card.appendChild(h('div', 'screen-title', 'Year ' + r.year + ' report'));
    const net = r.income - r.expenses;
    const repDelta = r.repEnd - r.repStart;
    const cols = h('div', 'year-cols');
    const left = h('div', 'stat-table');
    const right = h('div', 'stat-table');
    const rows = (box: HTMLElement, list: [string, string, string?][]) => {
      for (const [k, v, cls] of list) {
        const line = h('div', 'line');
        line.append(h('span', 'lbl', k), h('span', 'val' + (cls ? ' ' + cls : ''), v));
        box.appendChild(line);
      }
    };
    rows(left, [
      ['Patients cured', String(r.cured)],
      ['Patients died', String(r.died)],
      ['Walked out', String(r.gaveUp)],
      ['Sent home', String(r.sentHome)],
      ['Cure rate', Math.round(r.cureRate * 100) + '%'],
      ['Staff who quit', String(r.walkouts)],
    ]);
    rows(right, [
      ['Income', money(r.income)],
      ['Expenses', money(r.expenses)],
      ['Net', (net >= 0 ? '+' : '-') + money(Math.abs(net)).replace('-', ''), net >= 0 ? 'good' : 'bad'],
      ['Reputation', r.repStart + ' → ' + r.repEnd + ' (' + (repDelta >= 0 ? '+' : '') + repDelta + ')', repDelta >= 0 ? 'good' : 'bad'],
      ['Bank balance', money(r.moneyEnd)],
      ['Average staff morale', Math.round(r.avgMorale * 100) + '%'],
    ]);
    cols.append(left, right);
    card.appendChild(cols);

    card.appendChild(h('div', 'heading', 'Awards'));
    if (r.awards.length === 0) {
      card.appendChild(h('div', 'small center', 'No awards or booby prizes this year. Quiet, in its way.'));
    }
    const list = h('div', 'awards');
    for (const a of r.awards) {
      const row = h('div', 'award ' + a.kind);
      row.appendChild(awardIcon(a.id, a.kind, 3));
      const info = h('div', 'award-info');
      info.appendChild(h('div', 'strong', (a.kind === 'booby' ? 'Booby prize: ' : '') + a.name));
      info.appendChild(h('div', 'small', a.text));
      const fx: string[] = [];
      if (a.cash !== 0) fx.push((a.cash > 0 ? '+' : '-') + money(Math.abs(a.cash)).replace('-', ''));
      if (a.reputation !== 0) fx.push((a.reputation > 0 ? '+' : '-') + Math.abs(a.reputation) + ' reputation');
      info.appendChild(h('div', 'small award-fx ' + (a.kind === 'booby' ? 'bad' : 'good'), fx.length > 0 ? fx.join(', ') : 'No cash or reputation change'));
      row.appendChild(info);
      list.appendChild(row);
    }
    card.appendChild(list);
    card.appendChild(this.row(button(o.doneLabel, 'big primary', o.onDone)));
  }

  message(title: string, text: string, onOk: () => void): void {
    const card = this.show('message', false, onOk);
    card.appendChild(h('div', 'screen-title', title));
    card.appendChild(h('p', 'center', text));
    card.appendChild(this.row(button('OK', 'big primary', onOk)));
  }

  private row(...btns: HTMLElement[]): HTMLElement {
    const r = h('div', 'btn-row');
    r.append(...btns);
    return r;
  }
}

/** The pause menu's Sound section: three volume sliders and a mute toggle, applied and saved immediately. */
function soundSection(): HTMLElement {
  const box = h('div', 'sound-section');
  box.appendChild(h('div', 'heading', 'Sound'));
  const s = audio.getSettings();
  const rows: [string, 'master' | 'sfx' | 'music'][] = [
    ['Master', 'master'],
    ['Effects', 'sfx'],
    ['Music', 'music'],
  ];
  for (const [label, key] of rows) {
    const row = h('label', 'sound-row');
    row.appendChild(h('span', 'lbl', label));
    const input = h('input');
    input.type = 'range';
    input.min = '0';
    input.max = '100';
    input.step = '1';
    input.value = String(Math.round(s[key] * 100));
    input.addEventListener('input', () => audio.setVolumes({ [key]: Number(input.value) / 100 }));
    // Let go of the effects slider and you hear the new level.
    if (key !== 'music') input.addEventListener('change', () => audio.ui('tab'));
    row.appendChild(input);
    box.appendChild(row);
  }
  const mute = h('button', 'sub', s.muted ? 'Unmute' : 'Mute');
  mute.dataset.sound = 'none';
  mute.addEventListener('click', () => {
    const m = !audio.getSettings().muted;
    audio.setMuted(m);
    mute.textContent = m ? 'Unmute' : 'Mute';
  });
  box.appendChild(mute);
  return box;
}

function statTable(o: SummaryOptions): HTMLElement {
  const t = h('div', 'stat-table');
  const rows: [string, string][] = [
    ['Patients cured', String(o.stats.cured)],
    ['Patients died', String(o.stats.died)],
    ['Left unhappy', String(o.stats.gaveUp)],
    ['Sent home', String(o.stats.sentHome)],
    ['Bank balance', money(o.money)],
    ['Reputation', String(Math.round(o.stats.reputation))],
  ];
  for (const [k, v] of rows) {
    const line = h('div', 'line');
    line.append(h('span', 'lbl', k), h('span', 'val', v));
    t.appendChild(line);
  }
  return t;
}

/** "Bedlam General": a pixel hospital drawn on a canvas, and chunky CSS lettering. */
function titleBlock(): HTMLElement {
  const wrap = h('div', 'title-block');
  const cv = h('canvas', 'logo');
  const W = 96;
  const H = 52;
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d')!;
  const r = (x: number, y: number, w: number, hh: number, col: string) => {
    c.fillStyle = col;
    c.fillRect(x, y, w, hh);
  };
  // Ground and path.
  r(0, 46, W, 6, '#58a854');
  r(0, 46, W, 1, '#7fcf6a');
  r(42, 46, 12, 6, '#c9b88a');
  // Main block.
  r(14, 22, 68, 24, '#f4eddc');
  r(14, 22, 68, 2, '#fffaf0');
  r(78, 24, 4, 22, '#d9cfb8');
  // Wings' roofs.
  r(12, 18, 24, 5, '#d9453f');
  r(60, 18, 24, 5, '#d9453f');
  r(12, 22, 24, 1, '#8f2a27');
  r(60, 22, 24, 1, '#8f2a27');
  // Central tower.
  r(36, 8, 24, 38, '#fffaf0');
  r(56, 10, 4, 36, '#e6dcc4');
  r(34, 4, 28, 5, '#4f8fd9');
  r(34, 8, 28, 1, '#2f5f9f');
  // Red cross.
  r(45, 12, 6, 14, '#d9453f');
  r(41, 16, 14, 6, '#d9453f');
  // Windows, a few lit.
  const win = (x: number, y: number, lit: boolean) => {
    r(x, y, 7, 7, '#2f5f9f');
    r(x + 1, y + 1, 5, 5, lit ? '#ffe27a' : '#8fd8ff');
    r(x + 3, y + 1, 1, 5, '#2f5f9f');
  };
  for (const x of [18, 28, 64, 74]) win(x, 28, x === 28 || x === 74);
  for (const x of [18, 28, 64, 74]) win(x, 38, x === 18);
  win(39, 30, false);
  win(51, 30, true);
  // Door.
  r(44, 36, 8, 10, '#7a4c26');
  r(45, 37, 6, 9, '#a06a38');
  r(50, 41, 1, 1, '#ffe27a');
  // Wonky chimney with smoke.
  r(18, 8, 6, 11, '#a85a3a');
  r(17, 7, 8, 2, '#7a3a22');
  r(20, 2, 4, 4, '#ffffff');
  r(24, 0, 3, 3, '#e8eef2');
  // Flag on the tower.
  r(47, 0, 1, 5, '#7a4c26');
  r(48, 0, 6, 3, '#58b368');
  // Bushes.
  r(10, 43, 8, 4, '#3f8f4a');
  r(78, 43, 9, 4, '#3f8f4a');
  wrap.appendChild(cv);
  const t1 = h('div', 'title-top', 'BEDLAM');
  const t2 = h('div', 'title-bottom', 'GENERAL');
  wrap.append(t1, t2);
  return wrap;
}
