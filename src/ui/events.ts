import type { ActiveEvent, EmergencyOffer, SimEvent, Staff } from '../sim/types';
import type { World } from '../sim/world';
import {
  EMERGENCY_DECLINE_REP,
  EMERGENCY_IGNORE_REP,
  EMERGENCY_OFFER_TICKS,
  EPI_COVER_TICKS,
  EPI_DECIDE_TICKS,
  EPI_CLEAR_TICKS,
  EPI_DECLARE_REP,
  EPI_FAIL_FINE,
  EPI_FAIL_REP,
  EPI_FINE,
  EPI_LEFT_MAX,
  EPI_PAYOUT_BASE,
  EPI_PAYOUT_EACH,
  EPI_WIN_REP,
  QUAKE_WARN_TICKS,
  RAISE_DEADLINE,
  DAY_TICKS,
  VACCINE_COST,
} from '../sim/tuning';
import { infectedCount, ROLE_NAME } from './describe';
import { eventIcon, type EventIcon } from './icons';
import { act, bar, daysText, h, money, setter, type Game } from './state';

/**
 * Event cards and the status strip, in a column at the top centre. Nothing here blocks the game.
 * What needs a decision (an emergency offer, a detected outbreak, a raise request) is read from the world's state every update,
 * so it also works for a loaded save and for forced events; only one decision card shows at a time and the rest queue.
 * Countdowns come from sim ticks, so they follow pause and speed.
 */
export interface EventUi {
  /** Drop everything belonging to the previous game. */
  rebind(): void;
  /** Sim events that produce result cards. */
  handle(e: SimEvent): void;
  update(now: number): void;
}

/** How long a result card stays, in sim ticks (nine days). */
const RESULT_TICKS = 9 * DAY_TICKS;
const MAX_RESULTS = 3;

interface CardView {
  key: string;
  el: HTMLElement;
  update(world: World): void;
}

function timer(): { el: HTMLElement; set: (remaining: number, total: number, label: string) => void } {
  const el = h('div', 'ev-timer');
  const b = bar('timer');
  const text = h('span', 'ev-time');
  el.append(b.el, text);
  const setText = setter(text);
  return {
    el,
    set(remaining, total, label) {
      b.set(total > 0 ? remaining / total : 0);
      setText(label);
    },
  };
}

function head(icon: EventIcon, title: string): HTMLElement {
  const el = h('div', 'ev-head');
  el.append(eventIcon(icon, 2), h('span', 'ev-title', title));
  return el;
}

function line(label: string, value: string): HTMLElement {
  const row = h('div', 'ev-line');
  row.append(h('span', 'lbl', label), h('span', 'val', value));
  return row;
}

function sign(n: number): string {
  return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(Math.round(n));
}

export function createEventUi(game: Game): EventUi {
  const root = document.getElementById('event-area')!;
  root.textContent = '';
  const cardSlot = h('div', 'ev-slot');
  const queueNote = h('div', 'ev-queue hidden');
  const stripEl = h('div', 'ev-strip hidden');
  const results = h('div', 'ev-results');
  root.append(cardSlot, queueNote, stripEl, results);

  // ---- decision cards ---------------------------------------------------------------

  let card: CardView | null = null;
  const setQueue = setter(queueNote);

  function fail(res: { ok: boolean; reason?: string }): void {
    if (!res.ok) game.ui.flash(res.reason ?? 'That did not work');
  }

  function offerCard(o: EmergencyOffer): CardView {
    const w = game.world;
    const ill = w.content.illnesses[o.illness];
    const name = ill?.name ?? o.illness;
    const cureRoom = ill ? (w.content.rooms[ill.cure]?.name ?? ill.cure) : '';
    const el = h('div', 'ev-card emergency');
    el.appendChild(head('emergency', 'Emergency call'));
    el.appendChild(
      h('p', 'ev-text', o.count + ' patients with ' + name + ' are being rushed to your doors. Cure every one of them within ' + o.days + ' days.'),
    );
    el.appendChild(line('Bonus if all are cured', money(o.bonus)));
    el.appendChild(line('Extra for each one cured in time', money(o.perPatient)));
    const warn = h('div', 'small warn');
    el.appendChild(warn);
    const setWarn = setter(warn);
    el.appendChild(
      h('div', 'small', 'Say no and you lose ' + -EMERGENCY_DECLINE_REP + ' reputation; ignore the call and it is ' + -EMERGENCY_IGNORE_REP + '.'),
    );
    const t = timer();
    el.appendChild(t.el);
    const row = h('div', 'ev-btns');
    const yes = h('button', 'primary', 'Accept');
    const no = h('button', 'danger', 'Decline');
    yes.addEventListener('click', () => {
      fail(act(game, { type: 'acceptEmergency' }));
      refresh = true;
    });
    no.addEventListener('click', () => {
      fail(act(game, { type: 'declineEmergency' }));
      refresh = true;
    });
    row.append(yes, no);
    el.appendChild(row);
    return {
      key: 'offer:' + o.expiresAt,
      el,
      update(world) {
        const p = world.pendingOffer;
        if (!p) return;
        let has = false;
        if (ill) for (const r of world.rooms.values()) if (r.def === ill.cure) has = true;
        setWarn(has ? '' : 'You have no ' + cureRoom + ' yet: they cannot be cured without one.');
        const left = p.expiresAt - world.tick;
        t.set(left, EMERGENCY_OFFER_TICKS, 'Answer within ' + daysText(left));
      },
    };
  }

  function epidemicCard(a: Extract<ActiveEvent, { kind: 'epidemic' }>): CardView {
    const el = h('div', 'ev-card epidemic');
    el.appendChild(head('epidemic', 'Outbreak!'));
    const intro = h('p', 'ev-text');
    el.appendChild(intro);
    const setIntro = setter(intro);

    const declare = h('div', 'ev-choice');
    declare.appendChild(h('div', 'strong', 'Declare the outbreak'));
    declare.appendChild(
      h(
        'div',
        'small',
        'Pay a fine of ' +
          money(EPI_FINE) +
          ' and lose ' +
          -EPI_DECLARE_REP +
          ' reputation now. The strain then clears from the infected in about ' +
          daysText(EPI_CLEAR_TICKS) +
          ' and the matter is closed.',
      ),
    );
    const dBtn = h('button', 'primary', 'Declare it');
    declare.appendChild(dBtn);

    const cover = h('div', 'ev-choice');
    cover.appendChild(h('div', 'strong', 'Cover it up'));
    cover.appendChild(
      h(
        'div',
        'small',
        'Nothing to pay today, but an inspector arrives in ' +
          daysText(EPI_COVER_TICKS) +
          '. Cure or vaccinate every infected patient before then (' +
          money(VACCINE_COST) +
          ' a jab, given by a free nurse) and you win ' +
          money(EPI_PAYOUT_BASE) +
          ' plus ' +
          money(EPI_PAYOUT_EACH) +
          ' for each case at the peak, and ' +
          EPI_WIN_REP +
          ' reputation. Fail, or let more than ' +
          EPI_LEFT_MAX +
          ' infected patients walk out, and you pay ' +
          money(EPI_FAIL_FINE) +
          ' and lose ' +
          -EPI_FAIL_REP +
          ' reputation.',
      ),
    );
    const cBtn = h('button', 'danger', 'Cover it up');
    cover.appendChild(cBtn);
    el.append(declare, cover);
    el.appendChild(h('div', 'small', 'If you do not choose in time, it is covered up for you.'));
    const t = timer();
    el.appendChild(t.el);
    dBtn.addEventListener('click', () => {
      fail(act(game, { type: 'declareEpidemic' }));
      refresh = true;
    });
    cBtn.addEventListener('click', () => {
      fail(act(game, { type: 'coverUpEpidemic' }));
      refresh = true;
    });
    return {
      key: 'epi:' + a.since,
      el,
      update(world) {
        const ev = world.activeEvent;
        if (!ev || ev.kind !== 'epidemic') return;
        const n = infectedCount(world);
        setIntro(n + (n === 1 ? ' patient is' : ' patients are') + ' carrying a nasty contagious strain. What do you do?');
        const left = ev.until - world.tick;
        t.set(left, EPI_DECIDE_TICKS, 'Decide within ' + daysText(left));
      },
    };
  }

  function raiseCard(staffId: number, deadline: number): CardView {
    const w0 = game.world;
    const s0 = w0.getPerson(staffId);
    const name = s0 && s0.kind === 'staff' ? s0.name : 'A member of staff';
    const el = h('div', 'ev-card raise');
    el.appendChild(head('raise', 'Pay demand'));
    const who = h('div', 'strong');
    el.appendChild(who);
    const setWho = setter(who);
    el.appendChild(h('p', 'ev-text', name + ' is unhappy and wants more money. Give in, or risk them walking out.'));
    const pay = line('Salary', '');
    el.appendChild(pay);
    const payVal = pay.lastElementChild as HTMLElement;
    const setPay = setter(payVal);
    const moraleRow = h('div', 'ev-line');
    moraleRow.appendChild(h('span', 'lbl', 'Morale'));
    const mb = bar('morale');
    moraleRow.appendChild(mb.el);
    el.appendChild(moraleRow);
    const t = timer();
    el.appendChild(t.el);
    const row = h('div', 'ev-btns');
    const give = h('button', 'primary', 'Give raise');
    const refuse = h('button', 'danger', 'Refuse');
    give.addEventListener('click', () => {
      fail(act(game, { type: 'giveRaise', staffId }));
      refresh = true;
    });
    refuse.addEventListener('click', () => {
      fail(act(game, { type: 'refuseRaise', staffId }));
      refresh = true;
    });
    row.append(give, refuse);
    el.appendChild(row);
    el.appendChild(h('div', 'small', 'Refusing leaves their morale as it is; they may still quit when the time runs out.'));
    return {
      key: 'raise:' + staffId + ':' + deadline,
      el,
      update(world) {
        const s = world.getPerson(staffId);
        if (!s || s.kind !== 'staff' || !s.raise) return;
        setWho(s.name + ', ' + ROLE_NAME[s.role]);
        setPay(money(s.salary) + ' → ' + money(s.raise.to) + ' a month (+' + money(s.raise.amount) + ')');
        mb.set(s.morale ?? 0);
        const left = s.raise.deadline - world.tick;
        t.set(left, RAISE_DEADLINE, 'Answer within ' + daysText(left));
      },
    };
  }

  /** Pending decisions, most urgent kind first. Keys are rebuilt from the world each time. */
  function decisionKeys(world: World): string[] {
    const keys: string[] = [];
    if (world.pendingOffer) keys.push('offer:' + world.pendingOffer.expiresAt);
    const a = world.activeEvent;
    if (a && a.kind === 'epidemic' && a.stage === 'detected') keys.push('epi:' + a.since);
    const raises: Staff[] = [];
    for (const p of world.people) if (p.kind === 'staff' && !p.leaving && p.raise && !p.raise.refused) raises.push(p);
    raises.sort((x, y) => x.raise!.deadline - y.raise!.deadline || x.id - y.id);
    for (const s of raises) keys.push('raise:' + s.id + ':' + s.raise!.deadline);
    return keys;
  }

  function buildCard(key: string): CardView | null {
    const world = game.world;
    if (key.startsWith('offer:')) return world.pendingOffer ? offerCard(world.pendingOffer) : null;
    if (key.startsWith('epi:')) {
      const a = world.activeEvent;
      return a && a.kind === 'epidemic' ? epidemicCard(a) : null;
    }
    const [, id, dl] = key.split(':');
    return raiseCard(Number(id), Number(dl));
  }

  // ---- status strip -------------------------------------------------------------------

  const stripIcon = h('span', 'ev-strip-icon');
  const stripMain = h('div', 'ev-strip-main');
  const stripTitle = h('div', 'strong');
  const stripSub = h('div', 'small');
  const stripHint = h('div', 'small hint');
  const stripBar = bar('timer');
  stripMain.append(stripTitle, stripSub, stripHint);
  stripEl.append(stripIcon, stripMain, stripBar.el);
  const setStripTitle = setter(stripTitle);
  const setStripSub = setter(stripSub);
  const setStripHint = setter(stripHint);
  let stripKind = '';
  let stripKey = '';
  let stripMax = 0;

  interface Strip {
    kind: EventIcon;
    key: string;
    title: string;
    sub: string;
    hint: string;
    remaining: number;
    max: number;
  }

  function stripOf(world: World): Strip | null {
    const a = world.activeEvent;
    if (!a) return null;
    const left = a.kind === 'emergency' ? 0 : a.until - world.tick;
    switch (a.kind) {
      case 'emergency': {
        const name = world.content.illnesses[a.illness]?.name ?? a.illness;
        const rem = a.deadline - world.tick;
        return {
          kind: 'emergency',
          key: 'em:' + a.deadline,
          title: 'Emergency: ' + name,
          sub: 'Cured ' + a.cured + ' of ' + a.total + (a.left > 0 ? ', lost ' + a.left : '') + '. Time left: ' + daysText(rem),
          hint: 'The patients are already diagnosed. Get them into the cure room.',
          remaining: rem,
          max: 0,
        };
      }
      case 'epidemic': {
        if (a.stage === 'seeding' || a.stage === 'spreading') return null;
        const n = infectedCount(world);
        if (a.stage === 'detected') {
          return {
            kind: 'epidemic',
            key: 'ep:d:' + a.since,
            title: 'Outbreak detected',
            sub: n + ' infected. Declare it or cover it up.',
            hint: '',
            remaining: left,
            max: EPI_DECIDE_TICKS,
          };
        }
        if (a.stage === 'declared') {
          return {
            kind: 'epidemic',
            key: 'ep:s:' + a.since,
            title: 'Outbreak declared',
            sub: n + ' still infected; the strain is clearing.',
            hint: '',
            remaining: left,
            max: 0,
          };
        }
        return {
          kind: 'epidemic',
          key: 'ep:c:' + a.since,
          title: 'Cover-up: the inspector is coming',
          sub: n + (n === 1 ? ' infected patient' : ' infected patients') + ' left. Time left: ' + daysText(left),
          hint: 'Click an infected patient to vaccinate them.',
          remaining: left,
          max: EPI_COVER_TICKS,
        };
      }
      case 'inspection':
        if (a.stage === 'announced') {
          return {
            kind: 'inspection',
            key: 'in:a:' + a.until,
            title: 'Inspector ' + a.name,
            sub: 'Arriving soon. Tidy up!',
            hint: '',
            remaining: left,
            max: 0,
          };
        }
        return {
          kind: 'inspection',
          key: 'in:v:' + a.personId,
          title: 'Inspector ' + a.name,
          sub: 'Inspecting the hospital. Keep things tidy.',
          hint: '',
          remaining: -1,
          max: 0,
        };
      case 'quake':
        if (a.stage === 'warning') {
          return {
            kind: 'quake',
            key: 'qk:w:' + a.until,
            title: 'Rumble warning',
            sub: 'A tremor is coming in ' + (left < DAY_TICKS ? 'moments' : daysText(left)) + '. Machines may be damaged.',
            hint: '',
            remaining: left,
            max: QUAKE_WARN_TICKS,
          };
        }
        return { kind: 'quake', key: 'qk:s:' + a.until, title: 'Tremor!', sub: 'Hold on to your machines.', hint: '', remaining: -1, max: 0 };
    }
  }

  function updateStrip(world: World): void {
    const s = world.status === 'lost' ? null : stripOf(world);
    if (!s) {
      if (stripKind) {
        stripKind = '';
        stripKey = '';
        stripEl.classList.add('hidden');
      }
      return;
    }
    if (s.key !== stripKey) {
      stripKey = s.key;
      stripMax = 0;
    }
    if (s.kind !== stripKind) {
      stripKind = s.kind;
      stripIcon.textContent = '';
      stripIcon.appendChild(eventIcon(s.kind, 2));
      stripEl.className = 'ev-strip ' + s.kind;
    }
    setStripTitle(s.title);
    setStripSub(s.sub);
    setStripHint(s.hint);
    stripHint.style.display = s.hint ? '' : 'none';
    if (s.remaining >= 0) {
      stripBar.el.style.visibility = 'visible';
      stripMax = Math.max(stripMax, s.max, s.remaining);
      stripBar.set(stripMax > 0 ? s.remaining / stripMax : 0);
    } else {
      stripBar.el.style.visibility = 'hidden';
    }
  }

  // ---- result cards -------------------------------------------------------------------------

  interface Result {
    el: HTMLElement;
    expires: number;
  }
  let shown: Result[] = [];

  function addResult(icon: EventIcon, tone: 'good' | 'bad' | 'neutral', title: string, lines: string[], extra?: HTMLElement): void {
    const el = h('div', 'ev-card result ' + tone);
    const hd = head(icon, title);
    const x = h('button', 'x', '×');
    x.title = 'Dismiss';
    hd.appendChild(x);
    el.appendChild(hd);
    for (const l of lines) el.appendChild(h('div', 'ev-text', l));
    if (extra) el.appendChild(extra);
    const r: Result = { el, expires: game.world.tick + RESULT_TICKS };
    x.addEventListener('click', () => {
      el.remove();
      shown = shown.filter((q) => q !== r);
    });
    shown.push(r);
    results.appendChild(el);
    while (shown.length > MAX_RESULTS) shown.shift()!.el.remove();
  }

  let refresh = false;
  let lastUpdate = -1000;

  return {
    rebind() {
      card?.el.remove();
      card = null;
      cardSlot.textContent = '';
      for (const r of shown) r.el.remove();
      shown = [];
      results.textContent = '';
      stripKind = '';
      stripKey = '';
      stripEl.classList.add('hidden');
      queueNote.classList.add('hidden');
      lastUpdate = -1000;
    },

    handle(e) {
      const world = game.world;
      switch (e.type) {
        case 'emergencyEnded': {
          const name = world.content.illnesses[e.illness]?.name ?? e.illness;
          addResult(
            'emergency',
            e.allCured ? 'good' : e.cured > 0 ? 'neutral' : 'bad',
            'Emergency over',
            [
              e.allCured ? 'Every ' + name + ' patient was cured in time.' : e.cured + ' of ' + e.total + ' ' + name + ' patients were cured in time.',
              e.left > 0 ? e.left + (e.left === 1 ? ' was' : ' were') + ' lost or sent home.' : 'Nobody was lost.',
              e.payout > 0 ? 'Paid: ' + money(e.payout) : 'No payout this time.',
            ],
          );
          break;
        }
        case 'epidemicEnded': {
          const lines: string[] = [];
          let tone: 'good' | 'bad' | 'neutral' = 'neutral';
          let title = 'Outbreak over';
          if (e.outcome === 'declared') {
            lines.push('The declared outbreak has cleared up.');
          } else if (e.outcome === 'coverUpSuccess') {
            tone = 'good';
            title = 'Cover-up worked';
            lines.push('The inspector found nothing wrong.', 'Paid: ' + money(e.payout));
          } else {
            tone = 'bad';
            title = 'Cover-up failed';
            lines.push('The inspector found the outbreak.', 'Fined ' + money(EPI_FAIL_FINE) + ' and ' + sign(EPI_FAIL_REP) + ' reputation.');
          }
          if (e.infectedPeak > 0) lines.push('Most infected at once: ' + e.infectedPeak);
          addResult('epidemic', tone, title, lines);
          break;
        }
        case 'inspectionEnded': {
          const grade = e.grade === 'good' ? 'Good' : e.grade === 'bad' ? 'Poor' : 'Middling';
          const lines = ['Inspector ' + e.name + ' scored the hospital ' + e.score + ' out of 100: ' + grade + '.', e.verdict];
          lines.push(e.payout > 0 ? 'Paid: ' + money(e.payout) : 'No payout.');
          addResult('inspection', e.grade === 'good' ? 'good' : e.grade === 'bad' ? 'bad' : 'neutral', 'Inspection report', lines);
          break;
        }
        default:
          break;
      }
    },

    update(now) {
      const world = game.world;
      if (!refresh && now - lastUpdate < 100) return;
      lastUpdate = now;
      refresh = false;
      const lost = world.status === 'lost';
      root.classList.toggle('hidden', lost && !card);

      // Decision card: the first pending decision, the rest queue behind it.
      const keys = lost ? [] : decisionKeys(world);
      const want = keys[0] ?? '';
      if (want !== (card?.key ?? '')) {
        card?.el.remove();
        card = want ? buildCard(want) : null;
        if (card) cardSlot.appendChild(card.el);
      }
      card?.update(world);
      const more = keys.length - 1;
      queueNote.classList.toggle('hidden', more <= 0);
      if (more > 0) setQueue(more + (more === 1 ? ' more decision is waiting' : ' more decisions are waiting'));

      updateStrip(world);

      for (let i = shown.length - 1; i >= 0; i--) {
        if (world.tick >= shown[i].expires) {
          shown[i].el.remove();
          shown.splice(i, 1);
        }
      }
    },
  };
}
