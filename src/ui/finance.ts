import { LOAN_RATE, LOAN_STEP } from '../sim/tuning';
import type { HistoryEntry } from '../sim/types';
import { borrowReason, loanLimit, repayReason } from './describe';
import { act, h, money, setter, type Game } from './state';

export interface BankPanel {
  rebind(): void;
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  update(now: number): void;
}

/** Colour-blind-safe, distinct hues (Okabe-Ito, lightened for the dark panel). One metric per chart, named in its title. */
const COLORS = { money: '#56b4e9', reputation: '#e69f00', cured: '#2fd0a0', visitors: '#f0e442' };
const CHART_MONTHS = 36;
const CW = 222;
const CH = 124;
const FONT = 'bold 10px ui-monospace, Menlo, Consolas, monospace';

interface ChartSpec {
  title: string;
  color: string;
  get: (e: HistoryEntry) => number;
  fmt: (n: number) => string;
  /** Include zero in the vertical range. */
  zero: boolean;
}

function compact(n: number): string {
  const a = Math.abs(n);
  const s = n < 0 ? '-' : '';
  if (a >= 1e6) return s + (a / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (a >= 1e4) return s + Math.round(a / 1e3) + 'k';
  if (a >= 1e3) return s + (a / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
  return s + Math.round(a);
}

const SPECS: ChartSpec[] = [
  { title: 'Bank balance', color: COLORS.money, get: (e) => e.money, fmt: money, zero: false },
  { title: 'Reputation', color: COLORS.reputation, get: (e) => e.reputation, fmt: (n) => String(Math.round(n)), zero: true },
  { title: 'Cured per month', color: COLORS.cured, get: (e) => e.cured, fmt: (n) => String(Math.round(n)), zero: true },
  { title: 'Visitors per month', color: COLORS.visitors, get: (e) => e.visitors, fmt: (n) => String(Math.round(n)), zero: true },
];

class Chart {
  readonly el: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private hover = -1;
  private data: HistoryEntry[] = [];
  private dpr = 1;

  constructor(private readonly spec: ChartSpec) {
    this.el = h('canvas', 'chart');
    this.ctx = this.el.getContext('2d')!;
    this.size();
    this.el.addEventListener('mousemove', (e) => {
      const r = this.el.getBoundingClientRect();
      const x = e.clientX - r.left;
      const n = this.data.length;
      if (n < 1) return;
      const left = 44;
      const w = CW - left - 8;
      const i = n === 1 ? 0 : Math.round(((x - left) / w) * (n - 1));
      const idx = Math.max(0, Math.min(n - 1, i));
      if (idx !== this.hover) {
        this.hover = idx;
        this.draw();
      }
    });
    this.el.addEventListener('mouseleave', () => {
      if (this.hover !== -1) {
        this.hover = -1;
        this.draw();
      }
    });
  }

  size(): void {
    this.dpr = window.devicePixelRatio || 1;
    this.el.width = Math.round(CW * this.dpr);
    this.el.height = Math.round(CH * this.dpr);
    this.el.style.width = CW + 'px';
    this.el.style.height = CH + 'px';
  }

  setData(history: HistoryEntry[]): void {
    this.data = history.length > CHART_MONTHS ? history.slice(history.length - CHART_MONTHS) : history.slice();
    if (this.hover >= this.data.length) this.hover = -1;
    this.draw();
  }

  draw(): void {
    const c = this.ctx;
    const { spec, data } = this;
    if (Math.round(CW * this.dpr) !== this.el.width) this.size();
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.imageSmoothingEnabled = false;
    c.fillStyle = '#1b262e';
    c.fillRect(0, 0, CW, CH);
    c.font = FONT;
    c.textBaseline = 'alphabetic';
    // Title with a colour swatch.
    c.fillStyle = spec.color;
    c.fillRect(6, 5, 8, 8);
    c.fillStyle = '#e6dfca';
    c.textAlign = 'left';
    c.fillText(spec.title, 18, 13);

    const left = 44;
    const right = CW - 8;
    const top = 22;
    const bottom = CH - 20;
    const w = right - left;
    const ph = bottom - top;
    c.fillStyle = '#34444f';
    c.fillRect(left, top, 1, ph + 1);
    c.fillRect(left, bottom, w + 1, 1);

    if (data.length < 2) {
      c.fillStyle = '#9db4c4';
      c.textAlign = 'center';
      c.fillText('Fills in at month end', (left + right) / 2, (top + bottom) / 2);
      c.fillText(data.length === 1 ? '1 month so far' : 'no months yet', (left + right) / 2, (top + bottom) / 2 + 13);
      c.textAlign = 'left';
      return;
    }

    let lo = Infinity;
    let hi = -Infinity;
    for (const e of data) {
      const v = spec.get(e);
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (spec.zero) lo = Math.min(lo, 0);
    if (hi - lo < 1e-9) {
      hi += 1;
      lo -= spec.zero ? 0 : 1;
    }
    const pad = spec.zero ? 0 : (hi - lo) * 0.06;
    lo -= pad;
    hi += pad;
    const X = (i: number) => Math.round(left + 2 + (i / (data.length - 1)) * (w - 4));
    const Y = (v: number) => Math.round(bottom - 2 - ((v - lo) / (hi - lo)) * (ph - 4));

    // Gridlines and y labels.
    c.fillStyle = '#9db4c4';
    c.textAlign = 'right';
    c.fillText(compact(hi), left - 4, top + 8);
    c.fillText(compact(lo), left - 4, bottom);
    c.fillStyle = '#2b3a45';
    c.fillRect(left + 1, top, w, 1);
    if (lo < 0 && hi > 0) {
      const zy = Y(0);
      c.fillStyle = '#4a6172';
      c.fillRect(left + 1, zy, w, 1);
      c.fillStyle = '#9db4c4';
      c.fillText('0', left - 4, zy + 4);
    }
    // X labels: first and last month.
    c.textAlign = 'left';
    c.fillStyle = '#9db4c4';
    c.fillText('Mo ' + data[0].month, left, CH - 6);
    c.textAlign = 'right';
    c.fillText('Mo ' + data[data.length - 1].month, right, CH - 6);

    // The line.
    c.strokeStyle = spec.color;
    c.lineWidth = 2;
    c.lineJoin = 'miter';
    c.beginPath();
    for (let i = 0; i < data.length; i++) {
      const x = X(i);
      const y = Y(spec.get(data[i]));
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();
    if (data.length <= 24) {
      c.fillStyle = spec.color;
      for (let i = 0; i < data.length; i++) c.fillRect(X(i) - 2, Y(spec.get(data[i])) - 2, 4, 4);
    }
    // Latest value, labelled at the end of the line.
    const lastV = spec.get(data[data.length - 1]);
    c.fillStyle = '#ffffff';
    c.textAlign = 'right';
    const lastTxt = spec.fmt(lastV);

    // Hover read-out.
    if (this.hover >= 0) {
      const e = data[this.hover];
      const x = X(this.hover);
      const y = Y(spec.get(e));
      c.fillStyle = 'rgba(243,236,216,0.45)';
      c.fillRect(x, top, 1, ph);
      c.fillStyle = '#ffffff';
      c.fillRect(x - 3, y - 3, 7, 7);
      c.fillStyle = spec.color;
      c.fillRect(x - 2, y - 2, 5, 5);
      const txt = 'Month ' + e.month + ': ' + spec.fmt(spec.get(e));
      const tw = Math.ceil(c.measureText(txt).width) + 8;
      const bx = Math.max(left + 2, Math.min(right - tw, x - tw / 2));
      c.fillStyle = '#0d141a';
      c.fillRect(bx, top + 2, tw, 15);
      c.fillStyle = '#ffffff';
      c.textAlign = 'left';
      c.fillText(txt, bx + 4, top + 13);
    } else {
      c.fillText(lastTxt, right, 13);
    }
    c.textAlign = 'left';
  }
}

export function createBankPanel(game: Game, onToggle: (open: boolean) => void): BankPanel {
  const { ui } = game;
  const root = document.getElementById('bank-panel')!;
  root.textContent = '';
  const title = h('div', 'ptitle');
  title.appendChild(h('span', '', 'Bank'));
  const close = h('button', 'x', '×');
  title.appendChild(close);
  const body = h('div', 'body');
  root.append(title, body);

  let isOpen = false;
  let last = 0;
  let sig = '';

  function setOpen(v: boolean): void {
    if (v === isOpen) return;
    isOpen = v;
    root.classList.toggle('hidden', !v);
    last = 0;
    sig = '';
    onToggle(v);
  }
  close.addEventListener('click', () => setOpen(false));

  const row = (label: string): { row: HTMLElement; set: (s: string) => void } => {
    const r = h('div', 'line');
    r.appendChild(h('span', 'lbl', label));
    const v = h('span', 'val');
    r.appendChild(v);
    body.appendChild(r);
    return { row: r, set: setter(v) };
  };

  const balance = row('Bank balance');
  const loan = row('Loan outstanding');
  const interest = row('Interest each month');
  const net = row('Balance after the loan');
  const value = row('Hospital value');

  const btns = h('div', 'ev-btns');
  const borrow = h('button', 'primary', 'Borrow ' + money(LOAN_STEP));
  const repay = h('button', '', 'Repay ' + money(LOAN_STEP));
  btns.append(borrow, repay);
  body.appendChild(btns);
  const why = h('div', 'small warn');
  body.appendChild(why);
  const setWhy = setter(why);

  const act2 = (type: 'takeLoan' | 'repayLoan') => {
    const res = act(game, { type, amount: LOAN_STEP });
    if (!res.ok) ui.flash(res.reason ?? 'The bank said no');
    last = 0;
  };
  borrow.addEventListener('click', () => act2('takeLoan'));
  repay.addEventListener('click', () => act2('repayLoan'));

  body.appendChild(h('div', 'heading', 'This month and last month'));
  const grid = h('div', 'fin-grid');
  const cell = (label: string) => {
    const wrap = h('div', 'fin-cell');
    wrap.appendChild(h('span', 'lbl', label));
    const v = h('span', 'val');
    wrap.appendChild(v);
    grid.appendChild(wrap);
    return setter(v);
  };
  grid.appendChild(h('div', 'fin-head', ''));
  grid.appendChild(h('div', 'fin-head', 'Income'));
  grid.appendChild(h('div', 'fin-head', 'Expenses'));
  const mkRow = (label: string) => {
    grid.appendChild(h('div', 'lbl', label));
    return [cell(''), cell('')] as const;
  };
  const thisM = mkRow('This month');
  const lastM = mkRow('Last month');
  body.appendChild(grid);
  body.appendChild(h('div', 'small', 'Salaries, upkeep, interest and research are paid at the end of each month.'));

  body.appendChild(h('div', 'heading', 'History (one point per month)'));
  const charts = SPECS.map((s) => new Chart(s));
  const chartGrid = h('div', 'chart-grid');
  for (const c of charts) chartGrid.appendChild(c.el);
  body.appendChild(chartGrid);

  return {
    rebind() {
      sig = '';
      last = 0;
      for (const c of charts) c.setData([]);
      setOpen(false);
    },
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!isOpen),
    isOpen: () => isOpen,
    update(now) {
      if (!isOpen || now - last < 250) return;
      last = now;
      const w = game.world;
      balance.set(money(w.money));
      balance.row.classList.toggle('warn', w.money < 0);
      loan.set(w.loan > 0 ? money(w.loan) + ' of ' + money(loanLimit(w)) + ' allowed' : 'none (limit ' + money(loanLimit(w)) + ')');
      interest.set(w.loan > 0 ? money(Math.round(w.loan * LOAN_RATE)) + ' (' + (LOAN_RATE * 100).toFixed(1).replace(/\.0$/, '') + '% of the loan)' : '$0');
      net.set(money(w.money - w.loan));
      value.set(money(w.hospitalValue));
      const br = borrowReason(w);
      const rr = repayReason(w);
      borrow.disabled = br !== '';
      repay.disabled = rr !== '';
      setWhy([br, rr].filter((s) => s && !(s === 'You have no loan')).join('. '));
      const st = w.stats;
      thisM[0](money(st.monthIncome));
      thisM[1](money(st.monthExpenses));
      lastM[0](money(st.lastMonthIncome ?? 0));
      lastM[1](money(st.lastMonthExpenses ?? 0));

      const hist = w.history;
      const lastEntry = hist.length > 0 ? hist[hist.length - 1] : null;
      const s = hist.length + ':' + (lastEntry ? lastEntry.month + ':' + lastEntry.money : '');
      if (s !== sig) {
        sig = s;
        for (const c of charts) c.setData(hist);
      }
    },
  };
}
