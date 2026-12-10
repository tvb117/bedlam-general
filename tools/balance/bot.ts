import type { DoctorSkill, RoomDef, StaffRole } from '../../src/content/types';
import { Rng } from '../../src/sim/rng';
import type { DoorPos, Patient, Rect, Staff, StaffCandidate } from '../../src/sim/types';
import type { World } from '../../src/sim/world';

/**
 * A deterministic bot that plays a level through the public World API only (apply, checkRoom, checkObject,
 * checkPlot, reading state), the way a competent-but-imperfect human would.
 *
 * Layout strategy: a "comb" of corridors is reserved up front and never built over. A 3-tile-deep corridor
 * runs along the entrance row (reception desks and benches live there), further 2-tile corridors repeat every
 * 8 rows going north, and a 2-wide spine at the entrance column joins them. Rooms are packed flush against the
 * corridors with their door opening onto one, and every placement is validated with `checkRoom`.
 */

export type Profile = 'good' | 'casual' | 'neglectful';

interface Params {
  decMin: number;
  decMax: number;
  /** Months of salaries to keep in cash. */
  bufferMonths: number;
  /** Rooms/desks/plots the bot may buy per decision. */
  actions: number;
  /** How it picks staff from the candidate pool. */
  staffPick: 'good' | 'mediocre' | 'cheap';
  /** Average queue length per copy of a room that makes it add another copy. */
  dupQueue: number;
  /** Average reception queue per desk that makes it add a desk. */
  deskQueue: number;
  /** Decisions to wait after building a room before building the next. */
  roomPause: number;
  /** Minimum "value" (income per patient) before a new room is worth building. */
  minValue: number;
  /** Money multiple of (room cost + buffer) required before buying land. */
  plotCash: number;
  /** Bench count as a fraction of waiting patients. */
  benchFrac: number;
  /** Does nothing after the initial build. */
  minimal: boolean;
}

export const PROFILES: Record<Profile, Params> = {
  good: {
    decMin: 300,
    decMax: 600,
    bufferMonths: 1.5,
    actions: 2,
    staffPick: 'good',
    dupQueue: 2.5,
    deskQueue: 3,
    roomPause: 0,
    minValue: 20,
    plotCash: 1,
    benchFrac: 0.6,
    minimal: false,
  },
  casual: {
    decMin: 900,
    decMax: 1800,
    bufferMonths: 2.2,
    actions: 1,
    staffPick: 'mediocre',
    dupQueue: 4,
    deskQueue: 5,
    roomPause: 1,
    minValue: 0,
    plotCash: 1.6,
    benchFrac: 0.3,
    minimal: false,
  },
  neglectful: {
    decMin: 1_000_000,
    decMax: 1_000_001,
    bufferMonths: 2,
    actions: 0,
    staffPick: 'cheap',
    dupQueue: 99,
    deskQueue: 99,
    roomPause: 99,
    minValue: 1e9,
    plotCash: 9,
    benchFrac: 0,
    minimal: true,
  },
};

/** Rooms the bot never builds through the normal logic (the lab is built by its own rule; training is not used). */
const IGNORED = new Set(['research_lab', 'training_room']);
const MAX_COPIES: Record<string, number> = { consulting: 4, dispensary: 3 };
const DEFAULT_MAX_COPIES = 2;

interface Placement {
  rect: Rect;
  door: DoorPos;
}

export class Bot {
  readonly p: Params;
  private readonly rng: Rng;
  /** Separate stream for reactions to events, so they never disturb the building decisions. */
  private readonly evRng: Rng;
  private nextReact = 0;
  private nextAt = 0;
  private started = false;
  private decisions = 0;
  private pause = 0;
  private readonly ema = new Map<string, number>();
  private emaDesk = 0;
  /** Rooms (by def) with a patient in line whose health is getting low: the player would notice and act. */
  private readonly critical = new Set<string>();
  private readonly skel: Uint8Array;
  private readonly ex: number;
  private readonly ey: number;
  trace = false;
  roomsBuilt = 0;
  /** Human-readable record of what the bot did, for debugging. */
  readonly log: string[] = [];

  /** Systems this bot ignores (ablation runs): handyman, comforts (drinks/bins/benches/radiators/extinguishers), raises, emergencies, research, decor (decoration in rooms and corridors). */
  readonly off: ReadonlySet<string>;

  constructor(
    readonly w: World,
    readonly profile: Profile,
    seed: number,
    off: Iterable<string> = [],
  ) {
    this.off = new Set(off);
    this.p = PROFILES[profile];
    this.rng = new Rng(seed * 7919 + 13);
    this.evRng = new Rng(seed * 104729 + 7);
    const e = w.level.entrance;
    this.ex = e.x;
    this.ey = e.y;
    this.skel = this.makeSkeleton();
  }

  // ---- driver ---------------------------------------------------------------

  /** Call once per tick, before World.step(). */
  act(): void {
    if (!this.p.minimal && this.w.tick >= this.nextReact && this.started) {
      this.nextReact = this.w.tick + 100;
      // A casual player notices only about half the prompts in time.
      if (this.profile === 'good' || this.evRng.next() < 0.5) this.react();
    }
    if (this.w.tick < this.nextAt) return;
    if (!this.started) {
      this.started = true;
      this.setup();
      this.nextAt = this.w.tick + 200;
      return;
    }
    if (!this.p.minimal) this.decide();
    this.nextAt = this.w.tick + this.p.decMin + this.rng.int(this.p.decMax - this.p.decMin + 1);
  }

  // ---- skeleton -------------------------------------------------------------

  /** Rows (above the entrance corridor) that hold a corridor, derived from the land the level has. */
  private corridorRows(): Set<number> {
    const rows = new Set<number>([this.ey - 2, this.ey - 1, this.ey]);
    let top = this.ey;
    for (const p of this.w.level.plots) top = Math.min(top, p.y);
    let y = this.ey - 3; // bottom row of the next band
    let remaining = y - top + 1;
    while (remaining > 0) {
      const bh = remaining >= 12 ? 6 : remaining >= 11 ? 5 : remaining >= 10 ? 4 : remaining;
      if (remaining - bh < 6) break; // the last band takes whatever is left
      rows.add(y - bh);
      rows.add(y - bh - 1);
      y -= bh + 2;
      remaining -= bh + 2;
    }
    return rows;
  }

  private makeSkeleton(): Uint8Array {
    const g = this.w.grid;
    const s = new Uint8Array(g.w * g.h);
    const rows = this.corridorRows();
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) {
        const spine = (x === this.ex || x === this.ex + 1) && y <= this.ey;
        if (spine || rows.has(y)) s[g.idx(x, y)] = 1;
      }
    }
    return s;
  }

  private claimed(): Set<number> {
    const g = this.w.grid;
    const out = new Set<number>();
    for (const o of this.w.objects.values()) {
      if (o.roomId !== 0) continue;
      const d = this.w.content.objects[o.def];
      if (!d) continue;
      for (let dy = 0; dy < d.h; dy++) for (let dx = 0; dx < d.w; dx++) out.add(g.idx(o.x + dx, o.y + dy));
      if (d.use) out.add(g.idx(o.x + d.use.dx, o.y + d.use.dy));
      if (d.staff) out.add(g.idx(o.x + d.staff.dx, o.y + d.staff.dy));
    }
    return out;
  }

  /** True when only money-like goals remain for the next star: a sensible player stops spending on growth. */
  private thrift(): boolean {
    if (this.profile === 'neglectful') return false;
    const tier = this.w.stars === 0 ? 'target' : this.w.stars === 1 ? 'star2' : 'star3';
    const unmet = this.w.goalProgress().filter((g) => g.current < g[tier]);
    // Close to the finish line with only money-like goals left: stop spending on growth.
    return unmet.length > 0 && unmet.every((g) => (g.kind === 'money' || g.kind === 'hospitalValue') && g.current >= 0.65 * g[tier]);
  }

  private note(s: string): void {
    this.log.push(`t${this.w.tick} (${(this.w.tick / 1200).toFixed(1)}m) ${Math.round(this.w.money)} ${s}`);
  }

  // ---- money ----------------------------------------------------------------

  private salaries(): number {
    let t = 0;
    for (const p of this.w.people) if (p.kind === 'staff' && !p.leaving) t += p.salary;
    return t;
  }

  private buffer(extraSalary = 0): number {
    const sal = this.salaries() + extraSalary;
    if (this.profile !== 'good') return this.p.bufferMonths * sal;
    // A seasoned player counts the income that is already flowing in against the wage bill.
    const income = this.w.stats.lastMonthIncome ?? 0;
    return this.p.bufferMonths * Math.max(0.4 * sal, sal - 0.7 * income);
  }

  private canAfford(cost: number, extraSalary = 0, mult = 1): boolean {
    if (this.w.money - cost < this.buffer(extraSalary) * mult) return false;
    // Wages fall due at month end: what is left after this purchase plus the takings until then must cover them.
    const w = this.w;
    const left = Math.ceil(w.tick / 3000) * 3000 - w.tick;
    const takings = 0.7 * (w.stats.lastMonthIncome ?? 0) * (left / 3000);
    return w.money - cost + takings >= 1.1 * (this.salaries() + extraSalary);
  }

  // ---- setup ----------------------------------------------------------------

  private setup(): void {
    const w = this.w;
    this.placeDesk();
    const benches = this.off.has('comforts') ? 0 : this.p.minimal ? 1 : 3;
    for (let i = 0; i < benches; i++) this.placeBench();
    for (const id of ['consulting', 'dispensary']) this.buildRoomOfDef(id, true);
    // A busy level with money to spare: a careful player plans a second consulting room from day one.
    if (this.profile === 'good' && w.level.arrivalRate >= 1.3 && w.money >= 30000) this.buildRoomOfDef('consulting', true);
    this.hire('receptionist');
    this.hireNeeded(3, true);
    if (!this.p.minimal) {
      this.comforts(true);
    }
    if (!this.p.minimal) {
      for (const id of ['lounge', 'restroom']) {
        if (w.level.rooms.includes(id) && this.canAfford(w.content.rooms[id].cost, 0, 0.5)) this.buildRoomOfDef(id, true);
      }
    }
  }

  /** One-line summary of the hospital, for the trace. */
  snapshotLine(): string {
    const w = this.w;
    const rooms = [...w.rooms.values()].filter((r) => w.content.rooms[r.def].category !== 'facility').map((r) => `${r.def}:q${r.queue.length}/o${r.occupants.length}${r.staff.length < (w.content.rooms[r.def].staff?.length ?? 0) ? '!' : ''}`);
    const st = { reception: 0, queue: 0, inRoom: 0, other: 0 };
    for (const p of w.people) {
      if (p.kind !== 'patient') continue;
      if (p.state === 'arriving' || p.state === 'atReception') st.reception++;
      else if (p.state === 'queueing' || p.state === 'toRoom') st.queue++;
      else if (p.state === 'inRoom') st.inRoom++;
      else st.other++;
    }
    const s = w.stats;
    return `  [t${w.tick} ${Math.round(w.money)} rep${Math.round(s.reputation)} cured${s.cured} died${s.died} gave${s.gaveUp} sent${s.sentHome}] recep${st.reception} q${st.queue} in${st.inRoom} | ${rooms.join(' ')}`;
  }

  // ---- the decision ---------------------------------------------------------

  private decide(): void {
    const w = this.w;
    this.decisions++;
    this.observe();
    if (this.trace && this.decisions % 4 === 0) this.log.push(this.snapshotLine());
    if (this.pause > 0) this.pause--;

    // Staff first: a built room without staff earns nothing.
    this.hireNeeded(3, false);
    if (this.profile === 'good') this.upgradeStaff();
    this.comforts(false);
    if (this.profile === 'good') this.replaceWornMachines();
    if (!this.off.has('research')) this.research();
    this.loans();

    let acts = 0;
    const max = this.p.actions;
    const thrift = this.thrift();

    // Base facilities, once there is spare cash.
    for (const id of ['lounge', 'restroom']) {
      if (acts >= max) break;
      if (!thrift && w.level.rooms.includes(id) && !this.hasRoom(id) && this.pause === 0 && this.canAfford(w.content.rooms[id].cost, 0, 1.2)) {
        if (this.buildRoomOfDef(id, false)) acts++;
      }
    }

    // Reception.
    if (acts < max && this.emaDesk >= this.p.deskQueue && this.deskCount() < 3 && this.canAfford(300, 500)) {
      if (this.placeDesk()) {
        this.hire('receptionist');
        acts++;
      }
    }

    // Enough consulting rooms for the footfall come before anything new: every patient passes through them.
    let saving = false;
    if (acts < max && !thrift && !this.p.minimal && this.copies('consulting') < this.wantConsult() && w.level.rooms.includes('consulting')) {
      const def = w.content.rooms['consulting'];
      if (this.canAfford(def.cost, this.salaryOf('consulting'))) {
        if (this.buildRoomOfDef('consulting', false)) acts++;
        else this.maybeBuyPlot(def);
      } else saving = true;
    }

    // A second copy of a room whose queue stays long.
    if (acts < max) {
      const dup = this.pickDuplicate(thrift ? 2 : 1);
      if (dup) {
        const def = w.content.rooms[dup];
        if (this.canAfford(def.cost, this.salaryOf(dup))) {
          if (this.buildRoomOfDef(dup, false)) acts++;
          else this.maybeBuyPlot(def);
        } else saving = true; // a long queue comes before anything new
      }
    }

    // Running out of floor space: keep what is left for second consulting rooms and save for land.
    if (!saving && this.freeArea() < 50) {
      const plots = w.level.plots.filter((p) => !p.owned && !w.ownedPlots.includes(p.id) && w.checkPlot(p.id).ok);
      if (plots.length > 0) {
        saving = true;
        const plot = plots.sort((a, b) => a.price - b.price || a.id - b.id)[0];
        if (w.money - plot.price >= this.buffer() * this.p.plotCash && w.apply({ type: 'buyPlot', plotId: plot.id }).ok) this.note('buy plot ' + plot.id + ' (space)');
      }
    }

    // A new kind of room, or the land to put it on.
    if (acts < max && this.pause === 0 && !thrift && !saving) {
      const room = this.pickNewRoom();
      if (this.trace && this.decisions % 4 === 0) this.log.push('    want ' + room + ' dup ' + this.pickDuplicate(1) + ' money ' + Math.round(w.money) + ' buffer ' + Math.round(this.buffer(room ? this.salaryOf(room) : 0)));
      if (room) {
        const def = w.content.rooms[room];
        if (this.canAfford(def.cost, this.salaryOf(room))) {
          const r = this.buildRoomOfDef(room, false);
          if (r) {
            acts++;
            this.pause = this.p.roomPause;
          } else this.maybeBuyPlot(def);
        }
      }
    }

    // Benches for the people waiting about.
    let waiting = 0;
    let benches = 0;
    for (const p of w.people) if (p.kind === 'patient' && p.state !== 'leaving' && p.state !== 'inRoom') waiting++;
    for (const o of w.objects.values()) if (o.def === 'bench') benches++;
    const target = Math.max(3, Math.min(14, Math.round(waiting * this.p.benchFrac)));
    if (benches < target && this.canAfford(40) && !this.off.has('comforts')) this.placeBench();
    // Decoration is a luxury: once the first star is won, or when cash is piling up.
    if (this.profile === 'good' && !this.off.has('decor') && w.tick >= 9000 && !thrift && (w.stars >= 1 || w.money >= 20000)) this.decorate();
  }

  /** Update moving averages of queue lengths. */
  private observe(): void {
    const w = this.w;
    const sums = new Map<string, { q: number; n: number }>();
    this.critical.clear();
    for (const r of w.rooms.values()) {
      const s = sums.get(r.def) ?? { q: 0, n: 0 };
      // Only people who are standing in line and not at the head count (those walking up are not waiting yet).
      let waiting = 0;
      for (let i = 1; i < r.queue.length; i++) {
        const p = w.getPerson(r.queue[i]);
        if (p && p.kind === 'patient' && p.state === 'queueing') waiting++;
        if (p && p.kind === 'patient' && p.health < 0.4 && p.diagnosed) this.critical.add(r.def);
      }
      s.q += waiting;
      s.n++;
      sums.set(r.def, s);
    }
    for (const [def, s] of sums) {
      const avg = s.q / s.n;
      this.ema.set(def, 0.65 * (this.ema.get(def) ?? 0) + 0.35 * avg);
    }
    let q = 0;
    let d = 0;
    for (const o of w.objects.values()) {
      if (o.roomId === 0 && w.content.objects[o.def]?.mannedBy) {
        d++;
        q += o.queue?.length ?? 0;
      }
    }
    this.emaDesk = d > 0 ? 0.5 * this.emaDesk + 0.5 * (q / d) : 0;
  }

  /** Tiles still free to build on (owned, not corridor, not in a room). */
  private freeArea(): number {
    const g = this.w.grid;
    let n = 0;
    for (let i = 0; i < g.w * g.h; i++) if (g.owned[i] === 1 && g.room[i] === 0 && g.blocked[i] === 0 && !this.skel[i]) n++;
    return n;
  }

  private hasRoom(def: string): boolean {
    for (const r of this.w.rooms.values()) if (r.def === def) return true;
    return false;
  }

  private copies(def: string): number {
    let n = 0;
    for (const r of this.w.rooms.values()) if (r.def === def) n++;
    return n;
  }

  private deskCount(): number {
    let n = 0;
    for (const o of this.w.objects.values()) if (o.roomId === 0 && this.w.content.objects[o.def]?.mannedBy) n++;
    return n;
  }

  /** Rough monthly pay of the staff a new room needs. */
  private salaryOf(defId: string): number {
    const def = this.w.content.rooms[defId];
    let t = 0;
    for (const s of def.staff ?? []) t += s.role === 'doctor' ? 1300 : 700;
    return t;
  }

  /** Every kind of room the level offers (and research has unlocked) stands at least once. */
  private allBuilt(): boolean {
    const w = this.w;
    for (const id of w.level.rooms) {
      const def = w.content.rooms[id];
      if (!def || IGNORED.has(id) || def.category === 'facility' || w.roomLocked(id)) continue;
      if (!this.hasRoom(id)) return false;
    }
    return true;
  }

  /** Copies of a room this player will run: floor space is kept for rooms that do not exist yet before treatment rooms are doubled. */
  private maxCopies(def: string): number {
    const cap = MAX_COPIES[def] ?? DEFAULT_MAX_COPIES;
    const cat = this.w.content.rooms[def]?.category;
    return cat === 'clinic' && def !== 'theatre' && !this.allBuilt() ? 1 : cap;
  }

  private pickDuplicate(strict: number): string | null {
    let best: string | null = null;
    let bestQ = 0;
    for (const def of this.critical) {
      if (this.p.minimal || this.copies(def) >= (MAX_COPIES[def] ?? DEFAULT_MAX_COPIES)) continue;
      if (this.profile === 'good' || this.rng.next() < 0.3) return def;
    }
    for (const [def, q] of this.ema) {
      if (IGNORED.has(def) || this.w.content.rooms[def].category === 'facility') continue;
      if (q < this.p.dupQueue * strict * this.urgency(def) || this.copies(def) >= this.maxCopies(def)) continue;
      if (q > bestQ) {
        bestQ = q;
        best = def;
      }
    }
    return best;
  }

  /** How many consulting rooms the level's footfall calls for (a casual player is content with one fewer). */
  private wantConsult(): number {
    const rate = this.w.level.arrivalRate;
    const n = rate < 1.15 ? 1 : rate < 1.65 ? 2 : 3;
    return this.profile === 'good' ? n : Math.max(1, n - 1);
  }

  /** Rooms that serve fast-dying patients need a shorter queue before a second copy is bought (1 = normal). */
  private urgency(def: string): number {
    let sev = 0;
    for (const id of this.w.level.illnesses) {
      const i = this.w.content.illnesses[id];
      if (i && (i.cure === def || i.diagnosis.includes(def))) sev = Math.max(sev, i.severity);
    }
    return sev >= 0.35 ? 0.7 : 1;
  }

  /** The unbuilt room that would earn the most per patient, plus a nudge from patients waiting for it now. */
  private pickNewRoom(): string | null {
    const w = this.w;
    const ills = w.level.illnesses.map((i) => w.content.illnesses[i]).filter((i) => i && i.frequency > 0);
    let total = 0;
    for (const i of ills) total += i.frequency;
    if (total === 0) return null;
    const now = new Map<string, number>();
    for (const p of w.people) {
      if (p.kind !== 'patient' || p.state === 'leaving') continue;
      const ill = w.content.illnesses[p.illness];
      if (!ill) continue;
      if (!p.diagnosed) {
        for (const d of ill.diagnosis) if (!p.visited.includes(d)) now.set(d, (now.get(d) ?? 0) + 1);
      } else now.set(ill.cure, (now.get(ill.cure) ?? 0) + 1);
    }
    const rep = w.stats.reputation;
    const arrivals = 3000 / (180 / (0.7 + 0.6 * (rep / 1000)) / (w.level.arrivalRate || 1)); // patients per month
    let best: string | null = null;
    let bestScore = 0;
    for (const id of w.level.rooms) {
      const def = w.content.rooms[id];
      if (!def || IGNORED.has(id) || def.category === 'facility' || this.hasRoom(id) || w.roomLocked(id)) continue;
      let perPatient = 0;
      for (const i of ills) {
        if (i.cure === id) perPatient += (i.frequency / total) * i.fee;
        if (i.diagnosis.includes(id)) perPatient += (i.frequency / total) * def.fee * 0.5;
      }
      perPatient += 40 * (now.get(id) ?? 0);
      if (perPatient < this.p.minValue) continue;
      const profit = arrivals * perPatient - this.salaryOf(id);
      if (profit <= 0) continue;
      const score = profit / def.cost;
      if (score > bestScore) {
        bestScore = score;
        best = id;
      }
    }
    return best;
  }

  private maybeBuyPlot(def: RoomDef): void {
    const w = this.w;
    const plots = w.level.plots.filter((p) => !p.owned && !w.ownedPlots.includes(p.id)).sort((a, b) => a.price - b.price || a.id - b.id);
    for (const plot of plots) {
      if (!w.checkPlot(plot.id).ok) continue;
      if (w.money - plot.price - def.cost >= this.buffer(this.salaryOf(def.id)) * this.p.plotCash) {
        w.apply({ type: 'buyPlot', plotId: plot.id });
        this.note('buy plot ' + plot.id);
      }
      return;
    }
  }

  // ---- events, pay, research and loans --------------------------------------------

  /** Answers the prompts a player would see: emergency offers, outbreaks, pay demands. */
  private react(): void {
    const w = this.w;
    const offer = w.pendingOffer;
    if (offer) {
      const ill = w.content.illnesses[offer.illness];
      const rooms = [...w.rooms.values()].filter((r) => ill && r.def === ill.cure);
      const staffed = rooms.filter((r) => r.staff.length >= (w.content.rooms[r.def].staff?.length ?? 0));
      const queue = staffed.reduce((n, r) => n + r.queue.length + r.occupants.length, 0);
      const spare = staffed.length > 0 && queue <= 2 * staffed.length && offer.count <= 3 * staffed.length + 2;
      const accept = spare && !this.off.has('emergencies');
      w.apply({ type: accept ? 'acceptEmergency' : 'declineEmergency' });
      this.note((accept ? 'accept' : 'decline') + ' emergency');
    }
    const ev = w.activeEvent;
    if (ev && ev.kind === 'epidemic') {
      const infected = w.people.filter((p): p is Patient => p.kind === 'patient' && !!p.contagious && p.state !== 'leaving');
      if (ev.stage === 'detected') {
        const nurses = w.people.filter((p) => p.kind === 'staff' && p.role === 'nurse' && !p.leaving).length;
        const cover = this.profile === 'good' && infected.length <= 3 && nurses >= 2 && w.money >= 10000;
        w.apply({ type: cover ? 'coverUpEpidemic' : 'declareEpidemic' });
        this.note((cover ? 'cover up' : 'declare') + ' epidemic');
      } else if (ev.stage === 'coverUp') {
        for (const p of infected) if (!p.vaccinated && !w.apply({ type: 'vaccinate', patientId: p.id }).ok) break;
      }
    }
    if (this.off.has('raises')) return;
    for (const s of w.people) {
      if (s.kind !== 'staff' || !s.raise || s.leaving || s.raise.refused) continue;
      if (this.canAfford(0, s.raise.amount)) {
        w.apply({ type: 'giveRaise', staffId: s.id });
        this.note('raise for ' + s.role);
      } else w.apply({ type: 'refuseRaise', staffId: s.id });
    }
  }

  /** On levels with research: build a lab early, staff it (the hiring rule does that) and fund it. */
  private research(): void {
    const w = this.w;
    if (!w.level.research || w.level.research.length === 0) return;
    if (!this.hasRoom('research_lab')) {
      const def = w.content.rooms['research_lab'];
      if (def && w.level.rooms.includes('research_lab') && w.tick >= 9000 && w.rooms.size >= 7 && this.canAfford(def.cost, this.salaryOf('research_lab'), 0.8)) this.buildRoomOfDef('research_lab', false);
      return;
    }
    const left = w.level.research.filter((r) => !w.research.unlocked.includes(r)).length;
    w.apply({ type: 'setResearch', unlock: left > 0 ? 8 : 0, cures: 2, machines: 1 });
    const budget = this.profile === 'good' && this.canAfford(1500, 0, 2) ? 1000 : 0;
    if (w.research.budget !== budget) w.apply({ type: 'setResearchBudget', amount: budget });
  }

  /** Borrows only to stay out of bankruptcy, and repays as soon as the money is comfortable. */
  private loans(): void {
    const w = this.w;
    const floor = w.level.lose.minMoney;
    if (w.money < 0.4 * floor && w.loan < (w.level.loanCap ?? 50000)) {
      if (w.apply({ type: 'takeLoan', amount: 5000 }).ok) this.note('loan 5000');
    } else if (w.loan > 0 && w.money - 5000 >= this.buffer() * 2 + 15000) {
      if (w.apply({ type: 'repayLoan', amount: 5000 }).ok) this.note('repay 5000');
    }
  }

  // ---- staff ----------------------------------------------------------------

  /**
   * Hire for every post that is really empty: looked at the way the player sees it (the room's own staff list),
   * not by an idealised matching, since the game decides who works where. Staff who are free and could fill a
   * post count as already hired.
   */
  private hireNeeded(limit: number, force: boolean): void {
    const w = this.w;
    const free = w.people.filter((p): p is Staff => p.kind === 'staff' && !p.leaving && p.roomId === 0 && p.objectId === 0 && p.role !== 'handyman');
    const spare = free.map((f) => ({ role: f.role, skills: [...f.skills], used: false }));
    const take = (role: StaffRole, skill?: DoctorSkill): boolean => {
      const i = spare.findIndex((f) => !f.used && f.role === role && (!skill || f.skills.includes(skill)));
      if (i < 0) return false;
      spare[i].used = true;
      return true;
    };
    const needs: { role: StaffRole; skill?: DoctorSkill }[] = [];
    for (const r of w.rooms.values()) {
      const req = w.content.rooms[r.def].staff ?? [];
      const have = r.staff.map((id) => w.getPerson(id)).filter((x): x is Staff => !!x && x.kind === 'staff');
      const used = new Set<number>();
      // Skilled slots first, then the plain ones.
      const order = req.map((_, i) => i).sort((x, y) => (req[x].skill ? 0 : 1) - (req[y].skill ? 0 : 1));
      for (const i of order) {
        const slot = req[i];
        const k = have.findIndex((h, j) => !used.has(j) && h.role === slot.role && (!slot.skill || h.skills.includes(slot.skill)));
        if (k >= 0) used.add(k);
        else if (!take(slot.role, slot.skill)) needs.push({ role: slot.role, skill: slot.skill });
      }
    }
    for (const o of w.objects.values()) {
      if (o.roomId !== 0 || !w.content.objects[o.def]?.mannedBy || (o.staffId && w.getPerson(o.staffId))) continue;
      if (!take('receptionist')) needs.push({ role: 'receptionist' });
    }
    needs.sort((x, y) => (y.skill ? 1 : 0) - (x.skill ? 1 : 0));
    let hired = 0;
    for (const n of needs) {
      if (hired >= limit) break;
      if (this.hire(n.role, n.skill, force)) hired++;
    }
  }

  /** Swap a hopeless doctor or nurse for a clearly better candidate when the pool has one. */
  private upgradeStaff(): void {
    const w = this.w;
    for (const s of w.people) {
      if (s.kind !== 'staff' || s.leaving || (s.role !== 'doctor' && s.role !== 'nurse') || s.ability >= 0.4 || s.skills.length > 0) continue;
      const better = w.candidates
        .filter((c) => c.role === s.role && c.skills.length === 0 && c.ability >= s.ability + 0.25 && this.canAfford(0, Math.max(0, c.salary - s.salary)))
        .sort((a, b) => b.ability - a.ability || a.id - b.id)[0];
      if (!better) continue;
      if (w.apply({ type: 'hireStaff', candidateId: better.id }).ok) {
        w.apply({ type: 'fireStaff', staffId: s.id });
        this.note('swap ' + s.role + ' ab ' + s.ability + ' for ' + better.ability);
      }
      return; // one per decision
    }
  }

  private hire(role: StaffRole, skill?: DoctorSkill, force = true): boolean {
    const w = this.w;
    let pool: StaffCandidate[] = w.candidates.filter((c) => c.role === role);
    const cheap = this.p.staffPick === 'cheap' || role === 'handyman';
    if (skill) pool = pool.filter((c) => c.skills.includes(skill));
    else if (role === 'doctor') {
      const plain = pool.filter((c) => c.skills.length === 0);
      if (plain.length > 0) pool = plain;
    }
    if (pool.length === 0) {
      if (this.trace && skill && this.decisions % 4 === 0) this.note('no ' + skill + ' in the pool');
      return false;
    }
    let pick: StaffCandidate;
    if (cheap) pick = [...pool].sort((a, b) => a.salary - b.salary || a.id - b.id)[0];
    else {
      const sorted = [...pool].sort((a, b) => b.ability - a.ability || a.id - b.id);
      if (this.p.staffPick === 'mediocre') pick = sorted[Math.floor(sorted.length / 2)];
      else pick = sorted[sorted.length > 1 && this.rng.next() < 0.25 ? 1 : 0];
    }
    // Over budget: settle for a cheaper one rather than not hire at all.
    // (A room that stands empty earns nothing, so a month of wages in hand is enough to staff it.)
    const enough = (c: StaffCandidate) => this.canAfford(0, c.salary) || (this.profile !== 'neglectful' && this.w.money >= this.salaries() + c.salary);
    if (!force && !enough(pick)) {
      const cheaper = [...pool].filter((c) => enough(c)).sort((a, b) => b.ability - a.ability || a.id - b.id);
      if (cheaper.length === 0) {
        if (this.trace && this.decisions % 4 === 0) this.note('cannot afford ' + role + (skill ? '/' + skill : '') + ' sal ' + pick.salary);
        return false;
      }
      pick = cheaper[0];
    }
    const ok = w.apply({ type: 'hireStaff', candidateId: pick.id }).ok;
    if (ok) this.note('hire ' + role + (skill ? '/' + skill : '') + ' ab ' + pick.ability + ' sal ' + pick.salary);
    return ok;
  }

  // ---- upkeep: handymen, drinks, bins, radiators ----------------------------------

  private countObjects(def: string): number {
    let n = 0;
    for (const o of this.w.objects.values()) if (o.def === def) n++;
    return n;
  }

  /** The things a sensible manager adds around the corridors as the hospital grows. */
  private comforts(startup: boolean): void {
    const w = this.w;
    const rooms = w.rooms.size;
    let patients = 0;
    for (const p of w.people) if (p.kind === 'patient') patients++;
    const staff = w.people.filter((p): p is Staff => p.kind === 'staff' && !p.leaving);
    const handymen = staff.filter((s) => s.role === 'handyman').length;
    // One handyman to start; more only when the mess or the machines pile up beyond what he can handle.
    let litter = 0;
    for (const l of w.litter.values()) litter += l.amount;
    let broken = 0;
    let worn = 0;
    for (const o of w.objects.values()) {
      if (o.broken) broken++;
      else if ((o.condition ?? 1) < 0.7) worn++;
    }
    // Nobody is hired until there is something to clean or fix.
    const need = litter >= 6 || broken > 0 || worn > 0;
    const wantHandymen = !need ? 0 : this.profile === 'good' ? 1 + (litter >= 14 || broken >= 2 ? 1 : 0) + (litter >= 30 ? 1 : 0) : 1;
    if (handymen < wantHandymen && !startup && !this.off.has('handyman')) this.hire('handyman', undefined, false);

    const casual = this.profile === 'casual';
    if (this.off.has('comforts')) return;
    // The basics wait until the core hospital is up and the money is not tight.
    if (startup) {
      // Day one: a drinks machine (it pays for itself) and a bin.
      if (this.canAfford(150, 0, 0.5)) this.placeCorridor('drinks_machine', 'spread');
      if (this.canAfford(20, 0, 0.5)) this.placeCorridor('litter_bin', 'spread');
      return;
    }
    if (w.tick < 6000 || this.thrift()) return;
    // Busy hospitals need more than one set of restrooms.
    const wantRest = this.profile === 'good' ? 1 + Math.floor(patients / 30) : 1;
    if (!startup && this.hasRoom('restroom') && this.copies('restroom') < Math.min(2, wantRest) && !this.thrift() && w.level.rooms.includes('restroom') && this.canAfford(w.content.rooms['restroom'].cost, 0, 1.5)) {
      this.buildRoomOfDef('restroom', false);
    }
    const wantDrinks = Math.min(3, 1 + Math.floor(patients / 20));
    if (this.countObjects('drinks_machine') < wantDrinks && this.canAfford(150, 0, 1.6)) this.placeCorridor('drinks_machine', 'spread');
    const wantBins = Math.min(casual ? 3 : 5, 2 + Math.floor(rooms / 4));
    if (this.countObjects('litter_bin') < wantBins && this.canAfford(20)) this.placeCorridor('litter_bin', 'spread');
    const quakes = (w.level.events?.quakes ?? 0) > 0;
    if (quakes && this.profile === 'good' && this.countObjects('fire_extinguisher') < Math.min(3, 1 + Math.floor(rooms / 6)) && this.canAfford(50, 0, 1.5)) this.placeCorridor('fire_extinguisher', 'spread');
    if (w.level.ambient !== undefined && w.level.ambient < 0.4 && !casual) {
      const wantRad = Math.min(6, 2 + Math.floor(rooms / 3));
      if (this.countObjects('radiator') < wantRad && !this.thrift() && this.canAfford(60, 0, 2)) this.placeCorridor('radiator', 'spread');
    }
  }

  /** A few decoration items per room once the money is comfortable, and a little something for the waiting corridor. */
  private decorate(): void {
    const w = this.w;
    const g = w.grid;
    // Corridor: a magazine rack and a plant or two near the benches.
    const corridor: [string, number][] = [['magazine_rack', 1], ['plant', Math.min(3, 1 + Math.floor(w.rooms.size / 6))], ['noticeboard', 1]];
    for (const [def, want] of corridor) {
      if (this.countObjects(def) < want && this.canAfford(w.content.objects[def].cost, 0, 2)) {
        this.placeCorridor(def, 'spread');
        return;
      }
    }
    // Rooms: plant, rug, lamp, then a certificate stand; the busiest staffed rooms first.
    const order = ['plant', 'rug', 'floor_lamp', 'certificate_stand'];
    const rooms = [...w.rooms.values()].filter((r) => w.content.rooms[r.def].category !== 'facility' || r.def === 'restroom' || r.def === 'lounge');
    rooms.sort((a, b) => b.queue.length - a.queue.length || a.id - b.id);
    for (const r of rooms) {
      const have = new Set<string>();
      for (const o of w.objects.values()) if (o.roomId === r.id && w.content.objects[o.def]?.inRoom) have.add(o.def);
      const next = order.find((d) => !have.has(d));
      if (!next || have.size >= 3 + (w.money > 20000 ? 1 : 0)) continue;
      const cost = w.content.objects[next].cost;
      if (!this.canAfford(cost, 0, 2)) return;
      const tiles: { x: number; y: number; d: number }[] = [];
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) tiles.push({ x, y, d: Math.abs(x - r.door.x) + Math.abs(y - r.door.y) });
      tiles.sort((a, b) => b.d - a.d || a.y - b.y || a.x - b.x);
      for (const t of tiles) {
        if (!g.isOwned(t.x, t.y) || !w.checkObject(next, t.x, t.y).ok) continue;
        if (w.apply({ type: 'placeObject', def: next, x: t.x, y: t.y }).ok) this.note('decor ' + next + ' in ' + r.def);
        return;
      }
    }
  }

  /** Replaces machines whose strength has dropped too far. */
  private replaceWornMachines(): void {
    const w = this.w;
    for (const o of w.objects.values()) {
      const def = w.content.objects[o.def];
      if (!def || !def.machine || def.replaceCost === undefined || (o.strength ?? 1) >= 0.45) continue;
      if (!this.canAfford(def.replaceCost)) continue;
      if (w.apply({ type: 'replaceMachine', objectId: o.id }).ok) this.note('replace ' + o.def);
      return;
    }
  }

  /** Puts a one-tile corridor object on the corridor skeleton, near the entrance and away from others of its kind. */
  private placeCorridor(defId: string, _mode: 'spread'): boolean {
    const w = this.w;
    const g = w.grid;
    const others: { x: number; y: number }[] = [];
    for (const o of w.objects.values()) if (o.def === defId && o.roomId === 0) others.push({ x: o.x, y: o.y });
    const tiles: { x: number; y: number; s: number }[] = [];
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) {
        if (!this.skel[g.idx(x, y)] || !g.isOwned(x, y) || g.roomAt(x, y) !== 0) continue;
        let near = 99;
        for (const o of others) near = Math.min(near, Math.abs(o.x - x) + Math.abs(o.y - y));
        const spine = x === this.ex || x === this.ex + 1;
        const s = Math.abs(x - this.ex) + Math.abs(y - this.ey) + (near < 5 ? 40 : 0) + (spine ? 3 : 0) + (y === this.ey ? 6 : 0);
        tiles.push({ x, y, s });
      }
    }
    tiles.sort((a, b) => a.s - b.s || a.y - b.y || a.x - b.x);
    let tries = 0;
    for (const t of tiles) {
      if (tries++ > 60) break;
      if (!w.checkObject(defId, t.x, t.y).ok) continue;
      return w.apply({ type: 'placeObject', def: defId, x: t.x, y: t.y }).ok;
    }
    return false;
  }

  // ---- corridor objects -----------------------------------------------------

  private placeDesk(): boolean {
    const w = this.w;
    const xs: number[] = [];
    for (let x = this.ex - 14; x <= this.ex + 16; x++) xs.push(x);
    xs.sort((a, b) => Math.abs(a - (this.ex + 3)) - Math.abs(b - (this.ex + 3)) || a - b);
    for (const x of xs) {
      if (!w.checkObject('reception_desk', x, this.ey - 1).ok) continue;
      this.note('desk');
      return w.apply({ type: 'placeObject', def: 'reception_desk', x, y: this.ey - 1 }).ok;
    }
    return false;
  }

  private placeBench(): boolean {
    const w = this.w;
    const g = w.grid;
    const tiles: { x: number; y: number; s: number }[] = [];
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) {
        if (!this.skel[g.idx(x, y)] || !g.isOwned(x, y) || g.roomAt(x, y) !== 0) continue;
        const spine = x === this.ex || x === this.ex + 1;
        const s = Math.abs(x - this.ex) + Math.abs(y - this.ey) + (spine ? 6 : 0) + (y === this.ey ? 8 : 0);
        tiles.push({ x, y, s });
      }
    }
    tiles.sort((a, b) => a.s - b.s || a.y - b.y || a.x - b.x);
    let tries = 0;
    for (const t of tiles) {
      if (tries++ > 40) break;
      if (!w.checkObject('bench', t.x, t.y).ok) continue;
      return w.apply({ type: 'placeObject', def: 'bench', x: t.x, y: t.y }).ok;
    }
    return false;
  }

  // ---- rooms ----------------------------------------------------------------

  private buildRoomOfDef(defId: string, startup: boolean): boolean {
    const w = this.w;
    const def = w.content.rooms[defId];
    if (!def || !w.level.rooms.includes(defId) || w.roomLocked(defId)) return false;
    if (w.money < def.cost) return false;
    const pl = this.findPlacement(def);
    if (!pl) return false;
    const r = w.apply({ type: 'buildRoom', def: defId, ...pl.rect, door: pl.door });
    if (r.ok) {
      this.roomsBuilt++;
      this.note('build ' + defId + (startup ? ' (setup)' : ''));
      // A room without staff earns nothing: whoever builds one hires for it at once.
      if (!startup) this.hireNeeded(3, false);
    }
    return r.ok;
  }

  private findPlacement(def: RoomDef): Placement | null {
    const w = this.w;
    const g = w.grid;
    const claims = this.claimed();
    // Buildable mask and its summed-area table.
    const mask = new Uint8Array(g.w * g.h);
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) {
        const i = g.idx(x, y);
        if (g.owned[i] === 1 && g.room[i] === 0 && g.blocked[i] === 0 && !this.skel[i] && !claims.has(i)) mask[i] = 1;
      }
    }
    const W1 = g.w + 1;
    const sat = new Int32Array(W1 * (g.h + 1));
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) sat[(y + 1) * W1 + x + 1] = mask[g.idx(x, y)] + sat[y * W1 + x + 1] + sat[(y + 1) * W1 + x] - sat[y * W1 + x];
    }
    const sum = (x: number, y: number, rw: number, rh: number): number => {
      const x0 = Math.max(0, x);
      const y0 = Math.max(0, y);
      const x1 = Math.min(g.w, x + rw);
      const y1 = Math.min(g.h, y + rh);
      if (x1 <= x0 || y1 <= y0) return 0;
      return sat[y1 * W1 + x1] - sat[y0 * W1 + x1] - sat[y1 * W1 + x0] + sat[y0 * W1 + x0];
    };
    const doorOk = (ox: number, oy: number): boolean => {
      if (!g.inBounds(ox, oy)) return false;
      const i = g.idx(ox, oy);
      return this.skel[i] === 1 && g.walkable(ox, oy) && g.room[i] === 0 && !claims.has(i);
    };

    const sizes: [number, number][] = [];
    const add = (a: number, b: number) => {
      if (!sizes.some((s) => s[0] === a && s[1] === b)) sizes.push([a, b]);
    };
    add(def.minW, def.minH);
    add(def.minH, def.minW);
    add(def.minW + 1, def.minH);
    add(def.minH + 1, def.minW);
    add(def.minW, def.minH + 1);
    add(def.minH, def.minW + 1);
    add(def.minW + 1, def.minH + 1);
    add(def.minH + 1, def.minW + 1);

    for (const [rw, rh] of sizes) {
      const cands: { rect: Rect; door: DoorPos; score: number }[] = [];
      for (let y = 0; y + rh <= g.h; y++) {
        for (let x = 0; x + rw <= g.w; x++) {
          if (sum(x, y, rw, rh) !== rw * rh) continue;
          // How many sides lean against something (a wall, another room, a corridor, the plot edge)?
          let touched = 0;
          if (sum(x, y - 1, rw, 1) < rw) touched++;
          if (sum(x, y + rh, rw, 1) < rw) touched++;
          if (sum(x - 1, y, 1, rh) < rh) touched++;
          if (sum(x + rw, y, 1, rh) < rh) touched++;
          const sides: { side: DoorPos['side']; pos: [number, number][] }[] = [
            { side: 'n', pos: [] },
            { side: 's', pos: [] },
            { side: 'w', pos: [] },
            { side: 'e', pos: [] },
          ];
          for (let dx = 0; dx < rw; dx++) {
            if (doorOk(x + dx, y - 1)) sides[0].pos.push([x + dx, y]);
            if (doorOk(x + dx, y + rh)) sides[1].pos.push([x + dx, y + rh - 1]);
          }
          for (let dy = 0; dy < rh; dy++) {
            if (doorOk(x - 1, y + dy)) sides[2].pos.push([x, y + dy]);
            if (doorOk(x + rw, y + dy)) sides[3].pos.push([x + rw - 1, y + dy]);
          }
          for (const sd of sides) {
            if (sd.pos.length === 0) continue;
            const mid = sd.pos[(sd.pos.length - 1) >> 1];
            const picks = [mid, sd.pos[0], sd.pos[sd.pos.length - 1]].filter((p, i, a) => a.findIndex((q) => q[0] === p[0] && q[1] === p[1]) === i);
            for (const [dx, dy] of picks) {
              const dist = Math.abs(dx - this.ex) + Math.abs(dy - this.ey);
              cands.push({ rect: { x, y, w: rw, h: rh }, door: { x: dx, y: dy, side: sd.side }, score: dist + (touched < 2 ? 60 : 0) - touched });
            }
          }
        }
      }
      cands.sort((a, b) => a.score - b.score || a.rect.y - b.rect.y || a.rect.x - b.rect.x || a.door.x - b.door.x || a.door.y - b.door.y);
      let tries = 0;
      for (const c of cands) {
        if (tries++ >= 50) break;
        if (w.checkRoom(def.id, c.rect, c.door).ok) return { rect: c.rect, door: c.door };
      }
    }
    return null;
  }
}
