import type { DoctorSkill } from '../content/types';
import { expectedSalary } from '../sim/morale';
import {
  BONUS_COST,
  MORALE_PAY_OK,
  MORALE_SLOW_BELOW,
  RAISE_BELOW,
  SALARY_MAX,
  SALARY_MIN,
  VACCINE_COST,
} from '../sim/tuning';
import type { Patient, Person, RoomPrestige, Staff, StaffCandidate } from '../sim/types';
import { isRoomPiece, rotatePlaced, sellHeld, startFurnish, stepsUsing } from './furnish';
import { startCopy, startTool } from './roomtools';
import { moraleOf } from '../sim/work';
import type { StaffRole } from '../content/types';
import {
  bonusReason,
  levelHasTraining,
  machineStatus,
  objectEffect,
  replaceReason,
  ROLE_NAME,
  roomNameOf,
  SKILL_NAME,
  staffActivity,
  trainingStatus,
  trainReason,
  vaccinateReason,
  warmthWord,
} from './describe';
import { REPLACE_BELOW, DRINKS_DEF, DRINK_PRICE } from '../sim/tuning';
import { act, bar, daysText, gauge, h, money, pips, pipsLive, setter, traitChips, type Game } from './state';

const ROLES: StaffRole[] = ['doctor', 'nurse', 'receptionist', 'handyman'];
const ROLE_LABEL: Record<StaffRole, string> = {
  doctor: 'Doctors',
  nurse: 'Nurses',
  receptionist: 'Receptionists',
  handyman: 'Handymen',
};

/** Salary steps for the stepper in the staff list (the sim rounds to tens). */
const SALARY_STEP = 50;

/** Coloured badges for a doctor's special skills; `needed` highlights the ones this level's rooms ask for. */
function skillBadges(skills: readonly DoctorSkill[], needed?: Set<DoctorSkill>): HTMLElement {
  const wrap = h('span', 'badges');
  if (skills.length === 0) wrap.appendChild(h('span', 'small', 'no special skills'));
  for (const sk of skills) {
    const b = h('span', 'badge skill-' + sk, SKILL_NAME[sk] ?? sk);
    if (needed?.has(sk)) b.classList.add('needed');
    wrap.appendChild(b);
  }
  return wrap;
}

/** Skills that a room allowed on this level asks for. */
function neededSkills(game: Game): Set<DoctorSkill> {
  const out = new Set<DoctorSkill>();
  for (const id of game.world.level.rooms) {
    for (const st of game.world.content.rooms[id]?.staff ?? []) if (st.skill) out.add(st.skill);
  }
  return out;
}

function findPerson(game: Game, id: number): Person | undefined {
  const people = game.world.people;
  for (let i = 0; i < people.length; i++) if (people[i].id === id) return people[i];
  return undefined;
}

function moraleWarning(m: number): string {
  if (m < RAISE_BELOW) return 'Very unhappy: may demand a raise, and works slowly';
  if (m < MORALE_SLOW_BELOW) return 'Unhappy: works more slowly';
  return '';
}

// ---- staff panel ------------------------------------------------------------

export interface StaffPanel {
  /** Close the panel and forget the old game's lists. */
  rebind(): void;
  toggle(): void;
  open(): void;
  close(): void;
  isOpen(): boolean;
  update(now: number): void;
}

interface EmpRow {
  update(s: Staff): void;
}

export function createStaffPanel(game: Game, onToggle: (open: boolean) => void): StaffPanel {
  const { ui } = game;
  const root = document.getElementById('staff-panel')!;
  root.textContent = '';
  const title = h('div', 'ptitle');
  title.appendChild(h('span', '', 'Staff'));
  const close = h('button', 'x', '×');
  title.appendChild(close);
  const tabs = h('div', 'tabs');
  const hireTab = h('button', '', 'Hire');
  const empTab = h('button', '', 'Employed');
  tabs.append(hireTab, empTab);
  const body = h('div', 'body');
  root.append(title, tabs, body);
  const setEmpTab = setter(empTab);

  let open = false;
  let tab: 'hire' | 'emp' = 'hire';
  let sig = '';
  let last = 0;
  let rows = new Map<number, EmpRow>();
  let training = levelHasTraining(game.world);

  function setOpen(v: boolean): void {
    if (v === open) return;
    open = v;
    root.classList.toggle('hidden', !v);
    sig = '';
    last = 0;
    onToggle(v);
  }
  close.addEventListener('click', () => setOpen(false));
  hireTab.addEventListener('click', () => {
    tab = 'hire';
    sig = '';
    last = 0;
  });
  empTab.addEventListener('click', () => {
    tab = 'emp';
    sig = '';
    last = 0;
  });

  // Event delegation, so lists can be rebuilt freely.
  body.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest('button[data-act]') as HTMLButtonElement | null;
    if (!t || t.disabled) return;
    const id = Number(t.dataset.id);
    const world = game.world;
    let res: { ok: boolean; reason?: string };
    switch (t.dataset.act) {
      case 'hire':
        res = act(game, { type: 'hireStaff', candidateId: id });
        break;
      case 'fire':
        res = act(game, { type: 'fireStaff', staffId: id });
        break;
      case 'give':
        res = act(game, { type: 'giveRaise', staffId: id });
        break;
      case 'refuse':
        res = act(game, { type: 'refuseRaise', staffId: id });
        break;
      case 'bonus':
        res = act(game, { type: 'payBonus', staffId: id });
        if (res.ok) ui.flash('Paid a ' + money(BONUS_COST) + ' bonus: that cheered them up');
        break;
      case 'train':
        res = act(game, { type: 'sendToTraining', staffId: id });
        break;
      case 'recall':
        res = act(game, { type: 'recallFromTraining', staffId: id });
        break;
      case 'sal-':
      case 'sal+': {
        const p = world.getPerson(id);
        if (!p || p.kind !== 'staff') return;
        const next = Math.max(SALARY_MIN, Math.min(SALARY_MAX, p.salary + (t.dataset.act === 'sal+' ? SALARY_STEP : -SALARY_STEP)));
        res = act(game, { type: 'setSalary', staffId: id, salary: next });
        break;
      }
      default:
        return;
    }
    if (!res.ok) ui.flash(res.reason ?? 'That did not work');
    if (t.dataset.act === 'hire' || t.dataset.act === 'fire') sig = '';
    last = 0;
  });

  function staffList(): Staff[] {
    const out: Staff[] = [];
    for (const p of game.world.people) if (p.kind === 'staff' && !p.leaving) out.push(p);
    return out;
  }

  let needed = neededSkills(game);

  function candidateRow(c: StaffCandidate): HTMLElement {
    const row = h('div', 'row');
    const info = h('div', 'grow');
    info.appendChild(h('div', 'strong', c.name));
    const l2 = h('div', 'small');
    l2.appendChild(pips(c.ability));
    l2.appendChild(h('span', 'ability-num', ' ' + Math.round(c.ability * 100) + ' '));
    l2.appendChild(skillBadges(c.skills, needed));
    info.appendChild(l2);
    info.appendChild(traitChips(c.traits));
    const wanted = c.skills.some((sk) => needed.has(sk));
    if (wanted) {
      row.classList.add('wanted');
      info.appendChild(h('div', 'small wanted-tag', 'Needed: a room on this level requires this skill'));
    }
    row.appendChild(info);
    row.appendChild(h('span', 'val', money(c.salary) + '/mo'));
    const b = h('button', '', 'Hire');
    b.dataset.act = 'hire';
    b.dataset.id = String(c.id);
    row.appendChild(b);
    return row;
  }

  function renderHire(): void {
    needed = neededSkills(game);
    body.textContent = '';
    const cands = game.world.candidates;
    if (cands.length === 0) body.appendChild(h('div', 'note', 'Nobody is looking for work right now.'));
    for (const role of ROLES) {
      const list = cands.filter((c) => c.role === role);
      if (list.length === 0) continue;
      body.appendChild(h('div', 'heading', ROLE_LABEL[role]));
      for (const c of list) body.appendChild(candidateRow(c));
    }
  }

  function actBtn(label: string, action: string, id: number, cls = ''): HTMLButtonElement {
    const b = h('button', cls, label);
    b.dataset.act = action;
    b.dataset.id = String(id);
    return b;
  }

  function employedRow(s0: Staff): { el: HTMLElement; row: EmpRow } {
    const el = h('div', 'emp');
    const id = s0.id;

    const top = h('div', 'emp-top');
    top.appendChild(h('div', 'strong grow', s0.name + ' – ' + ROLE_NAME[s0.role]));
    const sal = h('span', 'stepper');
    const salMinus = actBtn('−', 'sal-', id, 'x');
    salMinus.title = 'Lower the monthly salary';
    const salVal = h('span', 'val');
    const salPlus = actBtn('+', 'sal+', id, 'x');
    salPlus.title = 'Raise the monthly salary';
    sal.append(salMinus, salVal, salPlus);
    top.appendChild(sal);
    top.appendChild(actBtn('Fire', 'fire', id));
    el.appendChild(top);

    const mid = h('div', 'small emp-mid');
    const ap = pipsLive(5);
    const an = h('span', 'ability-num');
    mid.append(ap.el, an);
    if (s0.role === 'doctor') mid.appendChild(skillBadges(s0.skills, needed));
    const st = h('span', '');
    mid.appendChild(st);
    el.appendChild(mid);
    el.appendChild(traitChips(s0.traits));

    const bars = h('div', 'emp-bars');
    const fb = bar('fatigue');
    const mb = bar('morale');
    bars.append(h('span', 'lbl', 'Tired'), fb.el, h('span', 'lbl', 'Morale'), mb.el);
    el.appendChild(bars);
    const moraleWarn = h('div', 'small warn');
    el.appendChild(moraleWarn);
    const fairNote = h('div', 'small');
    el.appendChild(fairNote);

    const raiseBox = h('div', 'emp-raise hidden');
    const raiseText = h('div', 'small');
    const raiseBtns = h('div', 'ev-btns');
    const give = actBtn('Give raise', 'give', id, 'primary');
    const refuse = actBtn('Refuse', 'refuse', id, 'danger');
    raiseBtns.append(give, refuse);
    raiseBox.append(raiseText, raiseBtns);
    el.appendChild(raiseBox);

    const actions = h('div', 'emp-actions');
    const bonus = actBtn('Pay bonus (' + money(BONUS_COST) + ')', 'bonus', id);
    actions.appendChild(bonus);
    const trainBtn = actBtn('Train', 'train', id);
    const showTrain = s0.role === 'doctor' && training;
    if (showTrain) actions.appendChild(trainBtn);
    el.appendChild(actions);
    const reasons = h('div', 'small warn');
    el.appendChild(reasons);

    const setSal = setter(salVal);
    const setAn = setter(an);
    const setSt = setter(st);
    const setMw = setter(moraleWarn);
    const setFair = setter(fairNote);
    const setRaise = setter(raiseText);
    const setReasons = setter(reasons);
    let raiseShown = false;
    let trainMode = '';

    return {
      el,
      row: {
        update(s) {
          const world = game.world;
          ap.set(s.ability);
          setAn(' ' + Math.round(s.ability * 100) + ' ');
          setSt(' ' + (s.trainRoom ? trainingStatus(s) : staffActivity(world, s)));
          fb.set(s.fatigue);
          const m = moraleOf(s);
          mb.set(m);
          setMw(moraleWarning(m));
          el.classList.toggle('unhappy', m < MORALE_SLOW_BELOW);
          setSal(money(s.salary) + '/mo');
          const fair = expectedSalary(s);
          setFair(s.salary < fair * MORALE_PAY_OK ? 'Paid well below what they think fair (about ' + money(fair) + ')' : '');
          salMinus.disabled = s.salary <= SALARY_MIN;
          salPlus.disabled = s.salary >= SALARY_MAX;

          const r = s.raise;
          const showRaise = !!r;
          if (showRaise !== raiseShown) {
            raiseShown = showRaise;
            raiseBox.classList.toggle('hidden', !showRaise);
          }
          if (r) {
            const left = daysText(r.deadline - world.tick);
            setRaise(
              r.refused
                ? 'You refused their demand for ' + money(r.to) + ' a month. They may quit in ' + left + ' unless they cheer up.'
                : 'Wants ' + money(r.to) + ' a month (+' + money(r.amount) + '). Answer within ' + left + '.',
            );
            give.classList.toggle('hidden', false);
            refuse.classList.toggle('hidden', !!r.refused);
          }

          const br = bonusReason(world, s);
          bonus.disabled = br !== '';
          bonus.title = br || 'A one-off payment that lifts their morale';
          const reasonList: string[] = [];
          if (br) reasonList.push('Bonus: ' + br);
          if (showTrain) {
            const mode = s.trainRoom ? 'recall' : 'train';
            if (mode !== trainMode) {
              trainMode = mode;
              trainBtn.textContent = s.trainRoom ? 'Recall from training' : 'Train';
              trainBtn.dataset.act = mode;
            }
            if (s.trainRoom) {
              trainBtn.disabled = false;
              trainBtn.title = 'Stop studying and go back to work';
            } else {
              const tr = trainReason(world, s);
              trainBtn.disabled = tr !== '';
              trainBtn.title = tr || 'Study in the Training Room to build ability and learn skills';
              if (tr) reasonList.push('Training: ' + tr);
            }
          }
          setReasons(reasonList.join('. '));
        },
      },
    };
  }

  function renderEmployed(list: Staff[]): void {
    needed = neededSkills(game);
    training = levelHasTraining(game.world);
    body.textContent = '';
    rows = new Map();
    if (list.length === 0) body.appendChild(h('div', 'note', 'You have not hired anybody yet.'));
    for (const s of list) {
      const { el, row } = employedRow(s);
      body.appendChild(el);
      rows.set(s.id, row);
    }
  }

  return {
    rebind() {
      rows = new Map();
      needed = neededSkills(game);
      training = levelHasTraining(game.world);
      tab = 'hire';
      last = 0;
      sig = '';
      setOpen(false);
      setEmpTab('Employed');
    },
    toggle: () => setOpen(!open),
    open: () => setOpen(true),
    close: () => setOpen(false),
    isOpen: () => open,
    update(now) {
      if (now - last < 250) return;
      last = now;
      // The tab label tells you about pay demands even while the panel is shut.
      let asking = 0;
      for (const p of game.world.people) if (p.kind === 'staff' && !p.leaving && p.raise && !p.raise.refused) asking++;
      setEmpTab(asking > 0 ? 'Employed (' + asking + ' asking for a raise)' : 'Employed');
      if (!open) return;
      hireTab.classList.toggle('active', tab === 'hire');
      empTab.classList.toggle('active', tab === 'emp');
      if (tab === 'hire') {
        let s = 'h';
        for (const c of game.world.candidates) s += c.id + ',';
        if (s !== sig) {
          sig = s;
          renderHire();
        }
      } else {
        const list = staffList();
        let s = 'e';
        for (const p of list) s += p.id + ',';
        if (s !== sig) {
          sig = s;
          renderEmployed(list);
        }
        for (const p of list) rows.get(p.id)?.update(p);
      }
    },
  };
}

// ---- inspect panel ----------------------------------------------------------

export interface InfoPanel {
  update(now: number): void;
}

/** Advice for the weakest part of a room's prestige. */
function prestigeAdvice(p: RoomPrestige): string {
  if (p.upkeep <= -0.25) return 'Clean it up';
  if (p.score >= 4.5) return 'Lovely: nothing to add';
  return p.decor <= p.space ? 'Add decoration' : 'Make it bigger';
}

/** Five pips, each filled by however much of the score reaches it (fractions allowed). */
function prestigePips(): { el: HTMLElement; set: (score: number) => void } {
  const el = h('span', 'pips fine');
  const items: HTMLElement[] = [];
  for (let i = 0; i < 5; i++) {
    const p = h('span');
    items.push(p);
    el.appendChild(p);
  }
  let last = -1;
  return {
    el,
    set(score) {
      const q = Math.round(score * 10);
      if (q === last) return;
      last = q;
      items.forEach((p, i) => {
        const f = Math.max(0, Math.min(1, score - i));
        p.style.background = f <= 0 ? '' : 'linear-gradient(90deg, #ffe27a ' + Math.round(f * 100) + '%, #121a20 ' + Math.round(f * 100) + '%)';
      });
    },
  };
}

const signed = (v: number): string => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1);

export function createInfoPanel(game: Game): InfoPanel {
  const { ui, renderer } = game;
  const root = document.getElementById('info-panel')!;
  root.classList.add('hidden');

  let shownKey = '';
  let refresh: (() => void) | null = null;
  let last = 0;

  function clear(): void {
    root.textContent = '';
    root.classList.add('hidden');
    shownKey = '';
    refresh = null;
  }

  function header(text: string): { title: HTMLElement } {
    const t = h('div', 'ptitle');
    const title = h('span', '', text);
    const x = h('button', 'x', '×');
    x.addEventListener('click', () => {
      ui.selection = null;
    });
    t.append(title, x);
    root.appendChild(t);
    return { title };
  }

  function line(label: string): { row: HTMLElement; set: (s: string) => void } {
    const row = h('div', 'line');
    row.appendChild(h('span', 'lbl', label));
    const v = h('span', 'val');
    row.appendChild(v);
    root.appendChild(row);
    return { row, set: setter(v) };
  }

  function barLine(label: string, kind: string): (v: number) => void {
    const row = h('div', 'line');
    row.appendChild(h('span', 'lbl', label));
    const b = bar(kind);
    row.appendChild(b.el);
    root.appendChild(row);
    return b.set;
  }

  function roomName(id: number): string {
    return roomNameOf(game.world, id);
  }

  function buildPatient(id: number): void {
    header('Patient #' + id);
    const ill = line('Illness');
    const desc = h('div', 'small desc');
    root.appendChild(desc);
    const setDesc = setter(desc);
    const diag = barLine('Diagnosis', 'diag');
    const state = line('Doing');
    const health = barLine('Health', 'health');
    const happy = barLine('Happiness', 'happy');
    const thirst = barLine('Thirst', 'thirst');
    const bladder = barLine('Bladder', 'bladder');
    const warmRow = h('div', 'line');
    warmRow.appendChild(h('span', 'lbl', 'Warmth'));
    const warmVal = h('span', 'val small');
    const warm = gauge();
    warmRow.append(warmVal, warm.el);
    root.appendChild(warmRow);
    const setWarmVal = setter(warmVal);
    const needNote = h('div', 'small warn');
    root.appendChild(needNote);
    const setNeedNote = setter(needNote);
    const tag = h('div', 'small tag-line');
    root.appendChild(tag);
    const setTag = setter(tag);
    // Vaccination: shown while an outbreak is known about; prominent for an infected patient.
    const vacc = h('div', 'vacc hidden');
    const vbtn = h('button', 'buy vaccinate', 'Vaccinate (' + money(VACCINE_COST) + ')');
    const vwhy = h('div', 'small warn');
    vbtn.addEventListener('click', () => {
      const res = act(game, { type: 'vaccinate', patientId: id });
      ui.flash(res.ok ? 'A nurse is on the way to give the jab' : (res.reason ?? 'Cannot vaccinate'));
    });
    vacc.append(vbtn, vwhy);
    root.appendChild(vacc);
    const setVwhy = setter(vwhy);
    refresh = () => {
      const p = findPerson(game, id);
      if (!p || p.kind !== 'patient') return clear();
      if (p.inspector) {
        // The inspector was selected as a patient id: rebuild as an inspector.
        shownKey = '';
        return;
      }
      const pat: Patient = p;
      const world = game.world;
      const tags: string[] = [];
      if (pat.emergency) tags.push('Emergency patient');
      if (pat.contagious) tags.push('Infected: contagious');
      if (pat.vaccinated) tags.push('Vaccinated');
      setTag(tags.join('. '));
      const ev = world.activeEvent;
      const epi = !!ev && ev.kind === 'epidemic' && ev.stage !== 'seeding';
      vacc.classList.toggle('hidden', !epi);
      if (epi) {
        const reason = vaccinateReason(world, pat);
        vbtn.disabled = reason !== '';
        vbtn.classList.toggle('urgent', !!pat.contagious);
        setVwhy(reason);
      }
      const def = game.world.content.illnesses[pat.illness];
      if (pat.diagnosed && def) {
        ill.set(def.name);
        setDesc(def.description);
      } else {
        ill.set('Undiagnosed');
        setDesc('');
      }
      diag(pat.diagnosed ? 1 : pat.diagnosis);
      state.set(patientState(pat));
      health(pat.health);
      happy(pat.happiness);
      thirst(pat.thirst);
      bladder(pat.bladder);
      warm.set(pat.warmth);
      setWarmVal(warmthWord(pat.warmth));
      const notes: string[] = [];
      if ((pat.blocked ?? 0) & 1) notes.push('Cannot find a drinks machine');
      if ((pat.blocked ?? 0) & 2) notes.push('Cannot find a toilet');
      setNeedNote(notes.join('. '));
    };
  }

  function patientState(p: Patient): string {
    if (p.errand) {
      switch (p.errand.phase) {
        case 'toMachine':
          return 'Getting a drink';
        case 'drinking':
          return 'Having a drink';
        case 'toilet':
          return p.state === 'inRoom' ? 'Using the toilet' : 'Looking for a toilet';
        case 'washing':
          return 'Washing their hands';
        default:
          break;
      }
    }
    switch (p.state) {
      case 'arriving':
        return 'Heading to reception';
      case 'atReception':
        return 'At reception';
      case 'toRoom':
        return 'Walking to ' + roomName(p.roomId);
      case 'queueing':
        return 'Queueing for ' + roomName(p.roomId);
      case 'inRoom':
        return 'Being seen in ' + roomName(p.roomId);
      case 'leaving':
        return p.outcome === 'cured'
          ? 'Leaving, cured'
          : p.outcome === 'died'
            ? 'Dead'
            : p.outcome === 'gaveUp'
              ? 'Leaving, fed up'
              : p.outcome === 'sentHome'
                ? 'Sent home'
                : 'Heading home';
    }
  }

  function buildInspector(id: number): void {
    const hd = header('Inspector');
    const doing = line('Doing');
    const stops = line('Stops seen');
    root.appendChild(
      h('div', 'small desc', 'A regional health inspector with a clipboard. Tidy corridors, short queues, working machines and content patients all count in the verdict.'),
    );
    let named = false;
    refresh = () => {
      const p = findPerson(game, id);
      if (!p || p.kind !== 'patient' || !p.inspector) return clear();
      const ins = p.inspector;
      if (!named) {
        named = true;
        hd.title.textContent = ins.name;
      }
      doing.set(ins.done ? 'Leaving the hospital' : 'Inspecting the hospital');
      stops.set(Math.min(ins.leg, ins.route.length) + ' of ' + ins.route.length);
    };
  }

  function buildStaff(id: number): void {
    const hd = header('Staff');
    const role = line('Role');
    const ability = h('div', 'line');
    ability.appendChild(h('span', 'lbl', 'Ability'));
    const abilityVal = h('span', 'val');
    const abilityPips = pipsLive(5);
    const abilityNum = h('span', 'ability-num');
    abilityVal.append(abilityPips.el, abilityNum);
    ability.appendChild(abilityVal);
    root.appendChild(ability);
    const setAbilityNum = setter(abilityNum);
    const skills = h('div', 'line');
    skills.appendChild(h('span', 'lbl', 'Skills'));
    root.appendChild(skills);
    const traitsRow = h('div', 'line');
    traitsRow.appendChild(h('span', 'lbl', 'Quirks'));
    root.appendChild(traitsRow);
    const state = line('Doing');
    const fatigue = barLine('Fatigue', 'fatigue');
    const morale = barLine('Morale', 'morale');
    const moraleNote = h('div', 'small warn');
    root.appendChild(moraleNote);
    const setMoraleNote = setter(moraleNote);
    const salary = line('Salary');
    let built = false;
    let prio: { sync: (repair: number, clean: number) => void } | null = null;
    const first = findPerson(game, id);
    if (first && first.kind === 'staff' && first.role === 'handyman') prio = handymanControls(id);
    refresh = () => {
      const p = findPerson(game, id);
      if (!p || p.kind !== 'staff') return clear();
      if (!built) {
        built = true;
        hd.title.textContent = p.name;
        role.set(ROLE_NAME[p.role]);
        skills.appendChild(skillBadges(p.skills));
        traitsRow.appendChild(traitChips(p.traits));
      }
      abilityPips.set(p.ability);
      setAbilityNum(' ' + Math.round(p.ability * 100));
      salary.set(money(p.salary) + '/mo');
      state.set(p.trainRoom ? trainingStatus(p) : staffActivity(game.world, p));
      fatigue(p.fatigue);
      const m = moraleOf(p);
      morale(m);
      setMoraleNote(moraleWarning(m));
      if (prio) prio.sync(p.priorities ? p.priorities.repair : 1, p.priorities ? p.priorities.clean : 1);
    };
  }

  /** Two 0..10 sliders for a handyman's job weights. Changes are sent once the slider has rested for a moment. */
  function handymanControls(id: number): { sync: (repair: number, clean: number) => void } {
    const world = game.world;
    const head = h('div', 'heading', 'Job priorities');
    root.appendChild(head);
    let timer = 0;
    const send = () => {
      timer = 0;
      if (game.world !== world) return;
      const res = act(game, { type: 'setHandymanPriorities', staffId: id, repair: Number(repair.input.value), clean: Number(clean.input.value) });
      if (!res.ok) ui.flash(res.reason ?? 'Could not set priorities');
    };
    const slider = (label: string) => {
      const row = h('div', 'line');
      row.appendChild(h('span', 'lbl', label));
      const input = h('input');
      input.type = 'range';
      input.min = '0';
      input.max = '10';
      input.step = '1';
      input.className = 'prio';
      const val = h('span', 'val', '1');
      input.addEventListener('input', () => {
        val.textContent = input.value;
        if (timer) window.clearTimeout(timer);
        timer = window.setTimeout(send, 300);
      });
      row.append(input, val);
      root.appendChild(row);
      return { input, val };
    };
    const repair = slider('Repairs');
    const clean = slider('Cleaning');
    root.appendChild(h('div', 'small', '0 switches that kind of job off.'));
    return {
      sync(r, c) {
        if (timer) return; // the player is mid-change: do not fight them
        for (const [s, v] of [[repair, r], [clean, c]] as const) {
          const text = String(Math.round(v));
          if (s.input.value !== text) s.input.value = text;
          s.val.textContent = text;
        }
      },
    };
  }

  function buildObject(id: number): void {
    const o0 = game.world.objects.get(id);
    const def = o0 ? game.world.content.objects[o0.def] : undefined;
    if (!o0 || !def) {
      ui.selection = null;
      return;
    }
    header(def.name);
    if (o0.roomId) line('In').set(roomNameOf(game.world, o0.roomId));
    const machine = def.machine;
    const status = machine ? line('Status') : null;
    const cond = machine ? barLine('Condition', 'cond') : null;
    const str = machine ? barLine('Strength', 'strength') : null;
    const uses = machine ? line('Uses left') : null;
    if (def.upkeep !== undefined) line('Upkeep').set(money(def.upkeep) + ' a month');
    if (def.inRoom && def.cost > 0 && o0.roomId !== 0) line('Decoration').set(def.decor ? '+' + def.decor : 'yes');
    if (def.id === DRINKS_DEF) line('Price').set(money(DRINK_PRICE) + ' a drink');
    const effect = objectEffect(def);
    if (effect) root.appendChild(h('div', 'small desc', effect));
    if (o0.roomId !== 0) {
      const room = game.world.rooms.get(o0.roomId);
      const steps = room ? stepsUsing(game.world, room.def, o0.def) : [];
      if (steps.length) {
        root.appendChild(h('div', 'heading', 'Used in the routine'));
        for (const st of steps) root.appendChild(h('div', 'small', st));
      } else if (room && isRoomPiece(game.world, o0)) root.appendChild(h('div', 'small desc', 'Not used by the routine: it only fills the room'));
      const tools = h('div', 'room-tools');
      const mkb = (label: string, tip: string, fn: () => void, cls = '') => {
        const b = h('button', cls, label);
        b.title = tip;
        b.addEventListener('click', fn);
        tools.appendChild(b);
      };
      mkb('Turn', 'Turn it a quarter turn where it stands', () => rotatePlaced(game, id));
      mkb('Move', 'Pick it up and put it down somewhere else in the room', () => startFurnish(game, o0.roomId, o0.def, (o0.rot ?? 0) as 0 | 1 | 2 | 3, id));
      mkb('Sell', 'Sell it. A piece the room needs closes it until replaced', () => {
        startFurnish(game, o0.roomId, o0.def, (o0.rot ?? 0) as 0 | 1 | 2 | 3, id);
        sellHeld(game);
      }, 'danger');
      root.appendChild(tools);
    }
    if (o0.roomId !== 0) {
      const back = h('button', '', 'Select the room');
      back.addEventListener('click', () => {
        ui.selection = { kind: 'room', id: o0.roomId };
      });
      root.appendChild(back);
    } else if (def.corridor && !def.machine) {
      const rm = h('button', 'buy danger', 'Remove');
      rm.addEventListener('click', () => {
        const res = act(game, { type: 'removeObject', objectId: id });
        if (!res.ok) ui.flash(res.reason ?? 'Cannot remove that');
        else ui.selection = null;
      });
      root.appendChild(rm);
    }
    let buy: HTMLButtonElement | null = null;
    let why: ((s: string) => void) | null = null;
    if (machine && def.replaceCost !== undefined) {
      buy = h('button', 'buy', 'Replace (' + money(def.replaceCost) + ')');
      buy.addEventListener('click', () => {
        const res = act(game, { type: 'replaceMachine', objectId: id });
        ui.flash(res.ok ? 'Replaced the ' + def.name.toLowerCase() + ' for ' + money(def.replaceCost ?? 0) : (res.reason ?? 'Cannot replace that'));
      });
      root.appendChild(buy);
      const note = h('div', 'small warn');
      root.appendChild(note);
      why = setter(note);
    }
    refresh = () => {
      const o = game.world.objects.get(id);
      if (!o) return clear();
      if (!machine || !status || !cond || !str || !uses) return;
      const st = machineStatus(o);
      const c = o.condition ?? 1;
      const sv = o.strength ?? 1;
      let text = st === 'ok' ? 'OK' : st === 'worn' ? 'Worn' : st === 'broken' ? 'Broken' : o.broken ? 'Being repaired' : 'Being serviced';
      if (sv < REPLACE_BELOW && def.replaceCost !== undefined) text += ', worn out';
      status.set(text);
      status.row.classList.toggle('warn', st === 'broken' || st === 'worn');
      cond(c);
      str(sv);
      uses.set(o.broken ? 'none until repaired' : 'about ' + Math.round(c * machine.uses));
      if (buy && why) {
        const reason = replaceReason(game.world, o, def);
        buy.disabled = reason !== '';
        why(reason);
      }
    };
  }

  function buildRoom(id: number): void {
    const hd = header('Room');
    const staff = line('Staff');
    const queue = line('Queue');
    const occ = line('Inside');
    const warn = h('div', 'small warn');
    root.appendChild(warn);
    const setWarn = setter(warn);
    const prow = h('div', 'line');
    prow.appendChild(h('span', 'lbl', 'Prestige'));
    const pv = h('span', 'val');
    const pp = prestigePips();
    const pnum = h('span', 'ability-num');
    pv.append(pp.el, pnum);
    prow.appendChild(pv);
    root.appendChild(prow);
    const setPnum = setter(pnum);
    const pSpace = line('Space');
    const pDecor = line('Decoration');
    const pUpkeep = line('Upkeep');
    for (const l of [pSpace, pDecor, pUpkeep]) l.row.classList.add('indent');
    const pAdvice = h('div', 'small tag-line');
    root.appendChild(pAdvice);
    const setAdvice = setter(pAdvice);
    const needsBox = h('div', 'furn-needs');
    root.appendChild(needsBox);
    let needsSig = '\u0000';
    root.appendChild(h('div', 'heading', 'Edit room'));
    const tools = h('div', 'room-tools');
    const mk = (label: string, tip: string, fn: () => void) => {
      const b = h('button', '', label);
      b.title = tip;
      b.addEventListener('click', fn);
      tools.appendChild(b);
    };
    mk('Furniture', 'Place, turn, move and sell the furniture to design the flow of the room', () => startFurnish(game, id));
    mk('Move', 'Pick the room up and put it down somewhere else', () => startTool(game, 'move', id));
    mk('Resize', 'Drag the edges to make it bigger or smaller', () => startTool(game, 'resize', id));
    mk('Move door', 'Choose another doorway on the edge', () => startTool(game, 'door', id));
    mk('Copy', 'Build another room of this kind at the same size', () => startCopy(game, id));
    root.appendChild(tools);
    let named = false;
    refresh = () => {
      const r = game.world.rooms.get(id);
      if (!r) return clear();
      if (!named) {
        named = true;
        hd.title.textContent = game.world.content.rooms[r.def]?.name ?? r.def;
      }
      const names: string[] = [];
      for (const sid of r.staff) {
        const p = findPerson(game, sid);
        names.push(p && p.kind === 'staff' ? p.name : '#' + sid);
      }
      staff.set(names.length ? names.join(', ') : 'nobody assigned');
      queue.set(r.queue.length + (r.queue.length === 1 ? ' patient' : ' patients'));
      const cap = game.world.content.rooms[r.def]?.capacity;
      occ.set(r.occupants.length + (cap ? ' / ' + cap : ''));
      let msg = '';
      let worn = '';
      for (const o of game.world.objects.values()) {
        if (o.roomId !== id) continue;
        const od = game.world.content.objects[o.def];
        if (!od?.machine) continue;
        const st = machineStatus(o);
        const nm = od.name.toLowerCase();
        if (st === 'broken') msg = 'The ' + nm + ' is broken: the room is out of action until it is repaired.';
        else if (st === 'fixing' && !msg) msg = 'The ' + nm + ' is being worked on, so the room is paused.';
        else if (st === 'worn' && !worn) worn = 'The ' + nm + ' is worn and slows the room down.';
      }
      setWarn(msg || worn);
      const needs = game.world.roomNeeds(id);
      const nsig = (r.unfinished ? '1' : '0') + '|' + needs.ready + '|' + needs.missing.map((q) => q.def + q.count).join(',') + '|' + needs.unreachable.join(',');
      if (nsig !== needsSig) {
        needsSig = nsig;
        needsBox.textContent = '';
        if (r.unfinished || !needs.ready) {
          needsBox.appendChild(h('div', 'heading', 'Needs furniture'));
          needsBox.appendChild(h('div', 'small warn', 'The room is closed: no staff or patients until it is furnished'));
          const defs = game.world.content.objects;
          const mkRow = (text: string, def: string | null) => {
            const b = h('button', 'furn-need', text);
            b.title = 'Open furnish mode';
            b.addEventListener('click', () => startFurnish(game, id, def));
            needsBox.appendChild(b);
          };
          for (const q of needs.missing) mkRow('Missing: ' + (q.count > 1 ? q.count + ' × ' : '') + (defs[q.def]?.name ?? q.def), q.def);
          for (const oid of needs.unreachable) {
            const o = game.world.objects.get(oid);
            mkRow('Cannot be reached from the door: ' + (o ? (defs[o.def]?.name ?? o.def) : 'a piece'), null);
          }
          if (needs.missing.length === 0 && needs.unreachable.length === 0) mkRow('Open furnish mode', null);
        }
      }
      const pr = game.world.roomPrestige(id);
      pp.set(pr.score);
      setPnum(' ' + pr.score.toFixed(1));
      pSpace.set(signed(pr.space));
      pDecor.set(signed(pr.decor));
      pUpkeep.set(signed(pr.upkeep));
      pUpkeep.row.classList.toggle('warn', pr.upkeep <= -0.25);
      setAdvice(prestigeAdvice(pr));
    };
  }

  function buildPlot(id: number): void {
    const plot = game.world.level.plots.find((q) => q.id === id);
    if (!plot) {
      ui.selection = null;
      return;
    }
    header('Land for sale');
    line('Size').set(plot.w + ' × ' + plot.h + ' tiles');
    line('Price').set(money(plot.price));
    const funds = line('Your money');
    const note = h('div', 'small desc');
    root.appendChild(note);
    const setNote = setter(note);
    const buy = h('button', 'buy', 'Buy for ' + money(plot.price));
    root.appendChild(buy);
    buy.addEventListener('click', () => {
      const res = act(game, { type: 'buyPlot', plotId: id });
      if (!res.ok) {
        ui.flash(res.reason ?? 'Cannot buy that');
        return;
      }
      ui.flash('Bought plot ' + id + ' for ' + money(plot.price));
      ui.selection = null;
    });
    refresh = () => {
      const w = game.world;
      if (w.ownedPlots.includes(id)) return clear();
      funds.set(money(w.money));
      const res = w.status === 'lost' ? { ok: false, reason: 'The level is over' } : w.checkPlot(id);
      buy.disabled = !res.ok;
      setNote(res.ok ? 'Next to your hospital and affordable.' : (res.reason ?? 'Cannot buy that'));
    };
  }

  return {
    update(now) {
      const sel = ui.selection;
      renderer.selectedPerson = sel && sel.kind === 'person' ? sel.id : 0;
      renderer.selectedRoom = sel && sel.kind === 'room' ? sel.id : 0;
      renderer.selectedObject = sel && sel.kind === 'object' ? sel.id : 0;
      if (!sel) {
        if (shownKey) clear();
        return;
      }
      const key = sel.kind + ':' + sel.id;
      if (key !== shownKey) {
        root.textContent = '';
        refresh = null;
        shownKey = key;
        if (sel.kind === 'person') {
          const p = findPerson(game, sel.id);
          if (!p) {
            ui.selection = null;
            return clear();
          }
          if (p.kind === 'patient') {
            if (p.inspector) buildInspector(sel.id);
            else buildPatient(sel.id);
          } else buildStaff(sel.id);
        } else if (sel.kind === 'plot') {
          buildPlot(sel.id);
          if (!ui.selection) return clear();
        } else if (sel.kind === 'object') {
          buildObject(sel.id);
          if (!ui.selection) return clear();
        } else {
          buildRoom(sel.id);
        }
        root.classList.remove('hidden');
        last = 0;
      }
      if (now - last >= 100 && refresh) {
        last = now;
        refresh();
        if (!refresh) ui.selection = null; // the subject went away; clear() dropped the panel
      }
    },
  };
}
