import { audio } from '../audio';
import { DAYS_PER_MONTH } from '../sim/world';
import { levelHasResearch } from './research';
import { bar, h, money, setter, type Game } from './state';

const SPEEDS: [number, string][] = [
  [0, 'Pause'],
  [1, '1×'],
  [2, '2×'],
  [4, '4×'],
];

export interface Hud {
  update(now: number): void;
  log(text: string): void;
  /** Highlight the button of a side panel that is open. */
  setPanelOpen(name: 'staff' | 'research' | 'bank', open: boolean): void;
  /** Forget the old game's log lines and show only the buttons this level needs. */
  reset(): void;
}

interface LogEntry {
  el: HTMLElement;
  born: number;
  opacity: number;
}

export function createHud(
  game: Game,
  opts: { onStaff: () => void; onResearch: () => void; onBank: () => void; onMenu: () => void },
): Hud {
  const ui = game.ui;
  const root = document.getElementById('hud')!;
  root.textContent = '';

  const cell = (cls: string, label: string) => {
    const wrap = h('span', 'cell');
    if (label) wrap.appendChild(h('span', 'lbl', label));
    const v = h('span', cls);
    wrap.appendChild(v);
    root.appendChild(wrap);
    return { wrap, v };
  };

  const moneyCell = cell('val money', '');
  const dateCell = cell('val', '');
  const rep = cell('', 'Rep');
  const repBar = bar('rep');
  rep.v.appendChild(repBar.el);
  const repNum = h('span', 'val small');
  rep.wrap.appendChild(repNum);
  const cured = cell('val', 'Cured');
  const died = cell('val', 'Died');
  const left = cell('val', 'Left');
  const sent = cell('val', 'Sent home');
  const inHosp = cell('val', 'In hospital');
  const loanCell = cell('val loan', 'Loan');
  loanCell.wrap.classList.add('hidden');
  loanCell.wrap.title = 'You owe the bank this much. See the Bank panel.';

  const speedWrap = h('span', 'cell');
  const speedBtns: [number, HTMLButtonElement][] = [];
  for (const [s, label] of SPEEDS) {
    const b = h('button', '', label);
    b.addEventListener('click', () => ui.setSpeed(s));
    speedWrap.appendChild(b);
    speedBtns.push([s, b]);
  }
  root.appendChild(speedWrap);
  const staffBtn = h('button', '', 'Staff');
  staffBtn.addEventListener('click', opts.onStaff);
  root.appendChild(staffBtn);
  const researchBtn = h('button', '', 'Research');
  researchBtn.addEventListener('click', opts.onResearch);
  researchBtn.classList.add('hidden');
  root.appendChild(researchBtn);
  const bankBtn = h('button', '', 'Bank');
  bankBtn.addEventListener('click', opts.onBank);
  root.appendChild(bankBtn);
  const menuBtn = h('button', '', 'Menu');
  menuBtn.addEventListener('click', opts.onMenu);
  root.appendChild(menuBtn);
  const soundBtn = h('button', 'sound-btn');
  soundBtn.title = 'Mute or unmute all sound';
  soundBtn.addEventListener('click', () => audio.setMuted(!audio.getSettings().muted));
  root.appendChild(soundBtn);
  let lastMuted: boolean | null = null;

  const setMoney = setter(moneyCell.v);
  const setDate = setter(dateCell.v);
  const setRepNum = setter(repNum);
  const setCured = setter(cured.v);
  const setDied = setter(died.v);
  const setLeft = setter(left.v);
  const setSent = setter(sent.v);
  const setIn = setter(inHosp.v);
  const setLoan = setter(loanCell.v);
  let loanShown = false;
  let lastSpeed = -1;

  const logEl = document.getElementById('log')!;
  const entries: LogEntry[] = [];

  return {
    update(now) {
      const world = game.world;
      setMoney(money(world.money));
      moneyCell.v.classList.toggle('neg', world.money < 0);
      const monthIdx = Math.floor((world.day - 1) / DAYS_PER_MONTH);
      const dom = ((world.day - 1) % DAYS_PER_MONTH) + 1;
      setDate('Year ' + (Math.floor(monthIdx / 12) + 1) + ', Month ' + ((monthIdx % 12) + 1) + ', day ' + dom);
      const owes = world.loan > 0;
      if (owes !== loanShown) {
        loanShown = owes;
        loanCell.wrap.classList.toggle('hidden', !owes);
      }
      if (owes) setLoan(money(world.loan));
      const r = Math.min(1000, Math.max(0, world.stats.reputation));
      repBar.set(r / 1000);
      setRepNum(String(Math.round(r)));
      setCured(String(world.stats.cured));
      setDied(String(world.stats.died));
      setLeft(String(world.stats.gaveUp));
      setSent(String(world.stats.sentHome));
      let patients = 0;
      const people = world.people;
      for (let i = 0; i < people.length; i++) {
        const q = people[i];
        if (q.kind === 'patient' && !q.inspector) patients++;
      }
      setIn(String(patients));
      const muted = audio.getSettings().muted;
      if (muted !== lastMuted) {
        lastMuted = muted;
        soundBtn.textContent = muted ? 'Sound: off' : 'Sound: on';
        soundBtn.classList.toggle('muted', muted);
        soundBtn.setAttribute('aria-pressed', String(muted));
      }
      if (lastSpeed !== ui.speed) {
        lastSpeed = ui.speed;
        for (const [s, b] of speedBtns) b.classList.toggle('active', s === ui.speed);
      }

      for (let i = entries.length - 1; i >= 0; i--) {
        const en = entries[i];
        const age = now - en.born;
        if (age > 9000) {
          en.el.remove();
          entries.splice(i, 1);
          continue;
        }
        const op = age < 6000 ? 1 : Math.round((1 - (age - 6000) / 3000) * 10) / 10;
        if (op !== en.opacity) {
          en.opacity = op;
          en.el.style.opacity = String(op);
        }
      }
    },
    log(text) {
      const el = h('div', 'logline', text);
      logEl.appendChild(el);
      entries.push({ el, born: performance.now(), opacity: 1 });
      while (entries.length > 4) entries.shift()!.el.remove();
    },
    setPanelOpen(name, open) {
      const b = name === 'staff' ? staffBtn : name === 'research' ? researchBtn : bankBtn;
      b.classList.toggle('active', open);
    },
    reset() {
      researchBtn.classList.toggle('hidden', !levelHasResearch(game.world));
      loanShown = false;
      loanCell.wrap.classList.add('hidden');
      for (const en of entries) en.el.remove();
      entries.length = 0;
    },
  };
}
