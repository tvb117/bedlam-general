import { budgetMult, currentTarget, isResearchDef, lockedRooms, machineWearMult, researchRate, researchRooms, unlockCost } from '../sim/research';
import { roomStaffed } from '../sim/staff';
import { BUDGET_MAX, CURE_CAP, CURE_STEP, MACHINE_LEVEL_MAX } from '../sim/tuning';
import type { World } from '../sim/world';
import { act, bar, h, money, pipsLive, setter, stepper, type Game } from './state';

/** Does this level have a research lab to build? Then the Research button is shown. */
export function levelHasResearch(world: World): boolean {
  return world.level.rooms.some((id) => isResearchDef(world, id));
}

export interface ResearchPanel {
  rebind(): void;
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  update(now: number): void;
}

type Area = 'unlock' | 'cures' | 'machines';
const AREAS: { id: Area; label: string; tip: string }[] = [
  { id: 'unlock', label: 'New rooms', tip: 'Work towards the room chosen below.' },
  { id: 'cures', label: 'Better cures', tip: 'Makes the cure for one illness more likely to work.' },
  { id: 'machines', label: 'Tougher machines', tip: 'Machines wear out more slowly.' },
];

const BUDGET_STEP = 500;
const DEBOUNCE_MS = 300;

/** Splits 100 into three whole percentages that follow the weights (largest remainder), all equal when the weights are zero. */
function percents(w: Record<Area, number>): Record<Area, number> {
  const sum = w.unlock + w.cures + w.machines;
  const raw = AREAS.map((a) => (sum > 0 ? (w[a.id] / sum) * 100 : 100 / 3));
  const base = raw.map(Math.floor);
  let rest = 100 - base.reduce((s, v) => s + v, 0);
  const order = raw.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (rest <= 0) break;
    base[i]++;
    rest--;
  }
  return { unlock: base[0], cures: base[1], machines: base[2] };
}

export function createResearchPanel(game: Game, onToggle: (open: boolean) => void): ResearchPanel {
  const { ui } = game;
  const root = document.getElementById('research-panel')!;
  root.textContent = '';
  const title = h('div', 'ptitle');
  title.appendChild(h('span', '', 'Research'));
  const close = h('button', 'x', '×');
  title.appendChild(close);
  const body = h('div', 'body');
  root.append(title, body);

  let isOpen = false;
  function setOpen(v: boolean): void {
    if (v === isOpen) return;
    isOpen = v;
    root.classList.toggle('hidden', !v);
    last = 0;
    onToggle(v);
  }
  close.addEventListener('click', () => setOpen(false));

  // ---- status ------------------------------------------------------------------------
  const status = h('div', 'note-box');
  const setStatus = setter(status);
  body.appendChild(status);

  // ---- effort sliders ----------------------------------------------------------------
  body.appendChild(h('div', 'heading', 'Where the effort goes'));
  body.appendChild(h('div', 'small', 'The three shares always add up to 100%.'));
  const local: Record<Area, number> = { unlock: 34, cures: 33, machines: 33 };
  const sliders = new Map<Area, { input: HTMLInputElement; val: HTMLElement }>();
  let sendTimer = 0;
  let sendWorld: unknown = null;

  function send(): void {
    sendTimer = 0;
    if (game.world !== sendWorld) return;
    const res = act(game, { type: 'setResearch', unlock: local.unlock, cures: local.cures, machines: local.machines });
    if (!res.ok) ui.flash(res.reason ?? 'Could not set the research effort');
  }

  function showLocal(): void {
    for (const a of AREAS) {
      const s = sliders.get(a.id)!;
      const text = String(local[a.id]);
      if (s.input.value !== text) s.input.value = text;
      s.val.textContent = local[a.id] + '%';
    }
  }

  for (const a of AREAS) {
    const row = h('div', 'line');
    const lbl = h('span', 'lbl', a.label);
    lbl.title = a.tip;
    const input = h('input');
    input.type = 'range';
    input.min = '0';
    input.max = '100';
    input.step = '1';
    input.className = 'prio wide';
    const val = h('span', 'val', '');
    row.append(lbl, input, val);
    body.appendChild(row);
    sliders.set(a.id, { input, val });
    input.addEventListener('input', () => {
      const v = Math.max(0, Math.min(100, Number(input.value)));
      const others = AREAS.filter((o) => o.id !== a.id);
      const [o1, o2] = others;
      const rest = 100 - v;
      const sum = local[o1.id] + local[o2.id];
      const n1 = sum > 0 ? Math.round((rest * local[o1.id]) / sum) : Math.round(rest / 2);
      local[a.id] = v;
      local[o1.id] = n1;
      local[o2.id] = rest - n1;
      showLocal();
      sendWorld = game.world;
      if (sendTimer) window.clearTimeout(sendTimer);
      sendTimer = window.setTimeout(send, DEBOUNCE_MS);
    });
  }

  // ---- budget -----------------------------------------------------------------------------
  body.appendChild(h('div', 'heading', 'Monthly budget'));
  const budgetRow = h('div', 'line');
  budgetRow.appendChild(h('span', 'lbl', 'Spend each month'));
  const budgetStep = stepper((dir) => {
    const cur = game.world.research.budget;
    const next = Math.max(0, Math.min(BUDGET_MAX, (Math.round(cur / BUDGET_STEP) + dir) * BUDGET_STEP));
    const res = act(game, { type: 'setResearchBudget', amount: next });
    if (!res.ok) ui.flash(res.reason ?? 'Could not change the budget');
    last = 0;
  });
  budgetRow.appendChild(budgetStep.el);
  body.appendChild(budgetRow);
  const budgetNote = h('div', 'small');
  const setBudgetNote = setter(budgetNote);
  body.appendChild(budgetNote);

  // ---- unlock ------------------------------------------------------------------------------
  body.appendChild(h('div', 'heading', 'New rooms'));
  const unlockText = h('div', 'strong');
  const setUnlockText = setter(unlockText);
  const unlockBar = bar('research');
  const unlockLine = h('div', 'line');
  unlockLine.append(unlockText, unlockBar.el);
  body.appendChild(unlockLine);
  const lockedList = h('div', 'research-list');
  body.appendChild(lockedList);
  let lockedSig = '';

  lockedList.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button[data-room]') as HTMLButtonElement | null;
    if (!b) return;
    const res = act(game, { type: 'setResearchTarget', roomId: b.dataset.room! });
    if (!res.ok) ui.flash(res.reason ?? 'Cannot research that');
    lockedSig = '';
    last = 0;
  });

  // ---- cures -------------------------------------------------------------------------------
  body.appendChild(h('div', 'heading', 'Better cures'));
  const cureText = h('div', 'strong');
  const setCureText = setter(cureText);
  const cureBar = bar('research');
  const cureLine = h('div', 'line');
  cureLine.append(cureText, cureBar.el);
  body.appendChild(cureLine);
  const cureList = h('div', 'small');
  body.appendChild(cureList);
  let cureSig = '';

  // ---- machines -----------------------------------------------------------------------------
  body.appendChild(h('div', 'heading', 'Tougher machines'));
  const machLine = h('div', 'line');
  const machPips = pipsLive(MACHINE_LEVEL_MAX, 0);
  const machText = h('span', 'small');
  const setMachText = setter(machText);
  const machBar = bar('research');
  machLine.append(machPips.el, machText, machBar.el);
  body.appendChild(machLine);

  let last = 0;

  function labText(world: World): string {
    const labs = researchRooms(world);
    if (labs.length === 0) return 'No Research Laboratory yet. Build one (Facilities tab) and staff it with a doctor who has the Researcher skill.';
    if (researchRate(world) > 0) return '';
    const lab = labs[0];
    if (!roomStaffed(world, lab)) return 'The Research Laboratory has nobody working in it. It needs a doctor with the Researcher skill: hire one in the Staff panel, or train a doctor.';
    return 'The researcher is not at the bench right now (walking, resting, or the lab is out of action), so nothing is being discovered.';
  }

  function syncSliders(world: World): void {
    if (sendTimer) return; // mid-change: do not fight the player
    const p = percents(world.research.weights);
    local.unlock = p.unlock;
    local.cures = p.cures;
    local.machines = p.machines;
    showLocal();
  }

  function renderLocked(world: World): void {
    const ids = lockedRooms(world);
    const cur = currentTarget(world);
    const sig = ids.join(',') + '|' + (cur ?? '');
    if (sig === lockedSig) return;
    lockedSig = sig;
    lockedList.textContent = '';
    if (ids.length === 0) {
      lockedList.appendChild(h('div', 'note', 'Every room on this level is already researched.'));
      return;
    }
    lockedList.appendChild(h('div', 'small', 'Click a room to research it next:'));
    for (const id of ids) {
      const def = world.content.rooms[id];
      const b = h('button', 'research-room' + (id === cur ? ' active' : ''));
      b.dataset.room = id;
      b.appendChild(h('span', 'strong', (def?.name ?? id) + (id === cur ? ' (now)' : '')));
      b.appendChild(h('span', 'small', 'costs ' + money(def?.cost ?? 0) + ' to build'));
      lockedList.appendChild(b);
    }
  }

  function renderCures(world: World): void {
    const r = world.research;
    const sig = Object.keys(r.cureBonus)
      .sort()
      .map((k) => k + '=' + r.cureBonus[k])
      .join(',');
    if (sig === cureSig) return;
    cureSig = sig;
    cureList.textContent = '';
    const ids = Object.keys(r.cureBonus).filter((k) => r.cureBonus[k] > 0);
    if (ids.length === 0) {
      cureList.textContent = 'No cure has been improved yet.';
      return;
    }
    for (const id of ids) {
      const name = world.content.illnesses[id]?.name ?? id;
      const lv = Math.round(r.cureBonus[id] / CURE_STEP);
      const row = h('div', 'line');
      row.append(h('span', '', name), h('span', 'val', '+' + Math.round(r.cureBonus[id] * 100) + '% (level ' + lv + (r.cureBonus[id] >= CURE_CAP - 1e-9 ? ', best' : '') + ')'));
      cureList.appendChild(row);
    }
  }

  return {
    rebind() {
      if (sendTimer) window.clearTimeout(sendTimer);
      sendTimer = 0;
      sendWorld = null;
      lockedSig = '';
      cureSig = '';
      last = 0;
      setOpen(false);
    },
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!isOpen),
    isOpen: () => isOpen,
    update(now) {
      if (!isOpen || now - last < 200) return;
      last = now;
      const world = game.world;
      const R = world.research;
      const warn = labText(world);
      setStatus(warn || 'The laboratory is at work.');
      status.classList.toggle('warn', warn !== '');
      syncSliders(world);

      budgetStep.set(money(R.budget));
      budgetStep.minus.disabled = R.budget <= 0;
      budgetStep.plus.disabled = R.budget >= BUDGET_MAX;
      setBudgetNote(
        'Charged every month while a laboratory stands. Research runs ×' + budgetMult(R.budget).toFixed(2) + ' as fast (limit ' + money(BUDGET_MAX) + ').',
      );

      const cur = currentTarget(world);
      if (cur) {
        const def = world.content.rooms[cur];
        setUnlockText('Now: ' + (def?.name ?? cur));
        unlockBar.set(R.progress.unlock);
        unlockText.title = 'About ' + Math.round(unlockCost(world, cur)) + ' research points in all';
      } else {
        setUnlockText('Nothing left to research');
        unlockBar.set(0);
      }
      renderLocked(world);

      if (R.cureTarget) {
        setCureText('Now: ' + (world.content.illnesses[R.cureTarget]?.name ?? R.cureTarget));
        cureBar.set(R.progress.cures);
      } else {
        setCureText('Every cure is at its best');
        cureBar.set(0);
      }
      renderCures(world);

      machPips.set(R.machineLevel / MACHINE_LEVEL_MAX);
      const wear = Math.round((1 - machineWearMult(world)) * 100);
      if (R.machineLevel >= MACHINE_LEVEL_MAX) setMachText('Level ' + R.machineLevel + ' (best): machines wear ' + wear + '% slower');
      else setMachText('Level ' + R.machineLevel + ' of ' + MACHINE_LEVEL_MAX + ': machines wear ' + wear + '% slower');
      machBar.set(R.machineLevel >= MACHINE_LEVEL_MAX ? 0 : R.progress.machines);
    },
  };
}
