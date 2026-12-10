import type { Rot } from '../content/types';
import type { Content, LevelDef } from '../content/types';
import { refillCandidates } from './candidates';
import { buyPlot, checkLevel, checkPlot, goalProgress, hospitalValue } from './level';
import { createSave, restoreSave } from './save';
import { demolishRoom, fireStaff, hireStaff, placeObject, removeObject } from './commands';
import { monthEnd } from './economy';
import { acceptEmergency, declineEmergency } from './emergency';
import { coverUpEpidemic, declareEpidemic, vaccinate } from './epidemic';
import { forceEvent, newEventSched, stepEvents } from './events';
import type { EventKind } from './events';
import { newYearAcc, repayLoan, sampleDay, takeLoan } from './finance';
import { giveRaise, payBonus, refuseRaise, setSalary, stepMorale } from './morale';
import { isLocked, newResearch, setResearch, setResearchBudget, setResearchTarget, stepResearch } from './research';
import { recallFromTraining, sendToTraining } from './training';
import { heatAt, heatMap } from './heat';
import { dirtiness, stepEnvironment } from './litter';
import { replaceMachine, stepMachines } from './machines';
import { setHandymanPriorities } from './handyman';
import { needsNotices } from './needs';
import { Grid, sideDelta } from './grid';
import type { Placement } from './layout';
import { checkObjectAt } from './objects';
import { roomPrestige } from './prestige';
import type { DecorMaps } from './decor';
import { checkEditRoom, editRoom, editRoomCost } from './edit';
import { admitPatients, stepArrivals, stepPatients } from './patients';
import { Rng } from './rng';
import { buildRoom, checkRoom } from './rooms';
import { autoFurnish, checkFurniture, moveFurniture, placeFurniture, removeFurniture, roomNeeds } from './furnish';
import { stepRoutines } from './routine';
import { assignStaff, stepStaff } from './staff';
import type {
  Command,
  GameStatus,
  GoalProgress,
  Litter,
  Pest,
  SaveData,
  CommandResult,
  RoomNeeds,
  RoomPrestige,
  DoorPos,
  Person,
  Rect,
  Room,
  SimEvent,
  StaffCandidate,
  Stats,
  WorldObject,
  ActiveEvent,
  EmergencyOffer,
  EventSched,
  HistoryEntry,
  ResearchState,
  YearAcc,
  YearReport,
} from './types';

export const TICKS_PER_SECOND = 20;
export const TICKS_PER_DAY = 100;
export const DAYS_PER_MONTH = 30;

const OK: CommandResult = { ok: true };
const fail = (reason: string): CommandResult => ({ ok: false, reason });

/** Door position for a room `rect` given a tile just outside one of its sides, or null. */
export function doorFromOutside(rect: Rect, ox: number, oy: number): DoorPos | null {
  const inX = ox >= rect.x && ox < rect.x + rect.w;
  const inY = oy >= rect.y && oy < rect.y + rect.h;
  if (inX && oy === rect.y - 1) return { x: ox, y: rect.y, side: 'n' };
  if (inX && oy === rect.y + rect.h) return { x: ox, y: rect.y + rect.h - 1, side: 's' };
  if (inY && ox === rect.x - 1) return { x: rect.x, y: oy, side: 'w' };
  if (inY && ox === rect.x + rect.w) return { x: rect.x + rect.w - 1, y: oy, side: 'e' };
  return null;
}

export class World {
  tick = 0;
  money: number;
  readonly grid: Grid;
  readonly rooms = new Map<number, Room>();
  readonly objects = new Map<number, WorldObject>();
  people: Person[] = [];
  /** People available to hire right now. */
  candidates: StaffCandidate[] = [];
  readonly stats: Stats = {
    cured: 0,
    died: 0,
    gaveUp: 0,
    sentHome: 0,
    reputation: 500,
    monthIncome: 0,
    monthExpenses: 0,
    lastMonthIncome: 0,
    lastMonthExpenses: 0,
  };
  /** One-off happenings for the UI. The UI empties this every frame; the sim only appends. */
  events: SimEvent[] = [];
  readonly rng: Rng;
  /** Litter on the floor: tile index (y * width + x) to what lies there. Corridor tiles only. Read-only for the UI. */
  readonly litter = new Map<number, Litter>();
  /** Scurrying pests, drawn by the renderer. */
  pests: Pest[] = [];
  /** Level outcome. Checked once a day; the sim freezes after 'lost'. */
  status: GameStatus = 'playing';
  /** 0 until the level is won, then 1..3. Never drops. */
  stars: 0 | 1 | 2 | 3 = 0;
  /** Ids of the plots the player owns (start plots included), ascending. */
  ownedPlots: number[] = [];
  /** Research state: weights, budget, target, progress, unlocked rooms, bonuses. See ResearchState. */
  research: ResearchState = newResearch();
  /** Outstanding loan in dollars (steps of 5,000). */
  loan = 0;
  /** One entry per month, oldest first (capped). For graphs. */
  history: HistoryEntry[] = [];
  /** Running tallies of the current year. Read-only for the UI. */
  year: YearAcc;
  /** Report of the last completed year, null until the first year ends. */
  lastYear: YearReport | null = null;
  /** The major event under way (at most one), or null. An unanswered emergency offer is in pendingOffer instead. */
  activeEvent: ActiveEvent | null = null;
  /** An emergency offer waiting for acceptEmergency / declineEmergency. */
  pendingOffer: EmergencyOffer | null = null;
  /** Scheduler bookkeeping. */
  eventSched: EventSched = newEventSched();

  // Sim bookkeeping. Everything here except the caches is part of snapshot().
  nextRoomId = 1;
  nextPersonId = 1;
  nextObjectId = 1;
  nextCandidateId = 1;
  nextPestId = 1;
  /** Ticks until the next patient turns up. */
  nextArrival = 150;
  /** Tick each notice key last fired, for rate limiting. */
  noticeAt: Record<string, number> = {};
  // Derived caches, rebuilt on demand.
  readonly layoutCache = new Map<string, Placement[] | null>();
  readonly slotCache = new Map<string, { version: number; tiles: number[] }>();
  heatCache: { version: number; data: Float32Array } | null = null;
  machineCache: { version: number; byRoom: Map<number, WorldObject[]> } | null = null;
  prestigeCache = new Map<number, { version: number; bucket: number; value: RoomPrestige }>();
  decorCache: DecorMaps | null = null;
  /** Grid version litter and pests were last checked against. */
  envVersion = -1;
  private readonly index = new Map<number, Person>();

  constructor(
    readonly level: LevelDef,
    readonly content: Content,
    public seed = 1,
  ) {
    this.rng = new Rng(seed);
    this.money = level.startMoney;
    this.grid = new Grid(level.width, level.height);
    for (const p of level.plots) {
      for (let y = p.y; y < p.y + p.h; y++) {
        for (let x = p.x; x < p.x + p.w; x++) {
          const i = this.grid.idx(x, y);
          this.grid.plot[i] = p.id;
          this.grid.owned[i] = p.owned ? 1 : 0;
        }
      }
      if (p.owned) this.ownedPlots.push(p.id);
    }
    this.ownedPlots.sort((a, b) => a - b);
    this.year = newYearAcc(this.stats.reputation, this.money);
    refillCandidates(this);
  }

  get day(): number {
    return Math.floor(this.tick / TICKS_PER_DAY) + 1;
  }

  // ---- people index -------------------------------------------------------

  getPerson(id: number): Person | undefined {
    return this.index.get(id);
  }

  addPerson(p: Person): void {
    this.people.push(p);
    this.index.set(p.id, p);
  }

  clearPeople(): void {
    this.people = [];
    this.index.clear();
  }

  removePeople(ids: Set<number>): void {
    this.people = this.people.filter((p) => !ids.has(p.id));
    for (const id of ids) this.index.delete(id);
  }

  // ---- commands -----------------------------------------------------------

  apply(cmd: Command): CommandResult {
    switch (cmd.type) {
      case 'buildRoom':
        return buildRoom(this, cmd.def, cmd, cmd.door, cmd.furnish ?? 'auto');
      case 'demolishRoom':
        return demolishRoom(this, cmd.roomId);
      case 'placeObject':
        return placeObject(this, cmd.def, cmd.x, cmd.y, cmd.rot ?? 0);
      case 'removeObject':
        return removeObject(this, cmd.objectId);
      case 'hireStaff':
        return hireStaff(this, cmd.candidateId);
      case 'fireStaff':
        return fireStaff(this, cmd.staffId);
      case 'buyPlot':
        return buyPlot(this, cmd.plotId);
      case 'replaceMachine':
        return replaceMachine(this, cmd.objectId);
      case 'setHandymanPriorities':
        return setHandymanPriorities(this, cmd.staffId, cmd.repair, cmd.clean);
      case 'setResearch':
        return setResearch(this, cmd.unlock, cmd.cures, cmd.machines);
      case 'setResearchTarget':
        return setResearchTarget(this, cmd.roomId);
      case 'setResearchBudget':
        return setResearchBudget(this, cmd.amount);
      case 'sendToTraining':
        return sendToTraining(this, cmd.staffId);
      case 'recallFromTraining':
        return recallFromTraining(this, cmd.staffId);
      case 'giveRaise':
        return giveRaise(this, cmd.staffId);
      case 'refuseRaise':
        return refuseRaise(this, cmd.staffId);
      case 'setSalary':
        return setSalary(this, cmd.staffId, cmd.salary);
      case 'payBonus':
        return payBonus(this, cmd.staffId);
      case 'takeLoan':
        return takeLoan(this, cmd.amount);
      case 'repayLoan':
        return repayLoan(this, cmd.amount);
      case 'acceptEmergency':
        return acceptEmergency(this);
      case 'declineEmergency':
        return declineEmergency(this);
      case 'declareEpidemic':
        return declareEpidemic(this);
      case 'coverUpEpidemic':
        return coverUpEpidemic(this);
      case 'vaccinate':
        return vaccinate(this, cmd.patientId);
      case 'editRoom':
        return editRoom(this, cmd.roomId, cmd, cmd.door);
      case 'placeFurniture':
        return placeFurniture(this, cmd.roomId, cmd.def, cmd.x, cmd.y, cmd.rot);
      case 'moveFurniture':
        return moveFurniture(this, cmd.objectId, cmd.x, cmd.y, cmd.rot);
      case 'removeFurniture':
        return removeFurniture(this, cmd.objectId);
      case 'autoFurnish':
        return autoFurnish(this, cmd.roomId);
      default:
        return fail('Unknown command');
    }
  }

  /**
   * Can a room of this type occupy this rectangle? Used for the build preview too. Pass the door once it
   * is known so the furniture layout and corridor connections are judged against it.
   */
  checkRoom(defId: string, r: Rect, door?: DoorPos): CommandResult {
    return checkRoom(this, defId, r, door);
  }

  /** True for a room the level makes you research that has not been researched yet. */
  roomLocked(defId: string): boolean {
    return isLocked(this, defId);
  }

  /** TEST / DEBUG ONLY: starts a special event right now instead of waiting for the scheduler. Fails if one is under way. */
  forceEvent(kind: EventKind): CommandResult {
    return forceEvent(this, kind);
  }

  /** Can this corridor object stand with its origin at (x, y)? Used for the placement preview too. */
  /** Phase 5 contract. Would `editRoom` succeed? Same reasons style as checkRoom. */
  checkEditRoom(roomId: number, r: Rect, door?: DoorPos): CommandResult {
    return checkEditRoom(this, roomId, r, door);
  }

  /** Phase 5 contract. Price of editing the room to the given rect (0 for the unchanged rect). */
  editRoomCost(roomId: number, r: Rect): number {
    return editRoomCost(this, roomId, r);
  }

  /** Phase 5 contract. How pleasant a room is; see RoomPrestige. */
  roomPrestige(roomId: number): RoomPrestige {
    return roomPrestige(this, roomId);
  }

  /** Phase 6 contract. Would placeFurniture (or moveFurniture when movingId is given) succeed here? */
  checkFurniture(roomId: number, def: string, x: number, y: number, rot: Rot, movingId?: number): CommandResult {
    return checkFurniture(this, roomId, def, x, y, rot, movingId ?? 0);
  }

  /** Phase 6 contract. What the room still needs before it opens. */
  roomNeeds(roomId: number): RoomNeeds {
    return roomNeeds(this, roomId);
  }

  checkObject(defId: string, x: number, y: number, rot: Rot = 0): CommandResult {
    return checkObjectAt(this, defId, x, y, rot);
  }

  /** Can the player buy this plot now? Used for the UI's plot buttons. */
  checkPlot(plotId: number): CommandResult {
    return checkPlot(this, plotId);
  }

  /**
   * Temperature of tile (x, y), 0..1: 0 freezing, 0.5 mild, 1 scorching; 0.4..0.7 is comfortable. The level's
   * ambient temperature plus nearby radiators, which warm through doors but not walls. Cached until the layout changes.
   */
  heatAt(x: number, y: number): number {
    return heatAt(this, x, y);
  }

  /** The whole heat map, index y * width + x. Do not modify. For an overlay. */
  heatMap(): Float32Array {
    return heatMap(this);
  }

  /** 0 (spotless) .. 1 (filthy): how much litter lies about. Filth slows reputation gains. */
  get dirtiness(): number {
    return dirtiness(this);
  }

  /** Live progress towards each level goal, in the level's order. */
  goalProgress(): GoalProgress[] {
    return goalProgress(this);
  }

  /** Money plus half the build cost of rooms and corridor objects plus the price of plots bought. */
  get hospitalValue(): number {
    return hospitalValue(this);
  }

  checkDoor(r: Rect, door: DoorPos): CommandResult {
    const inside = door.x >= r.x && door.x < r.x + r.w && door.y >= r.y && door.y < r.y + r.h;
    const { dx, dy } = sideDelta(door.side);
    const ox = door.x + dx;
    const oy = door.y + dy;
    const outside = ox < r.x || ox >= r.x + r.w || oy < r.y || oy >= r.y + r.h;
    if (!inside || !outside) return fail('Door must be on the room wall');
    if (!this.grid.walkable(ox, oy) || this.grid.roomAt(ox, oy) !== 0) return fail('Door must open onto a corridor');
    return OK;
  }

  // ---- simulation ---------------------------------------------------------

  step(): void {
    if (this.status === 'lost') return;
    this.tick++;
    for (const p of this.people) {
      if (p.anim !== undefined) {
        p.anim = undefined;
        p.animObject = undefined;
      }
    }
    stepArrivals(this);
    if (this.tick % 5 === 0) assignStaff(this);
    const leaving = new Set<number>();
    for (const p of this.people) {
      if (p.kind === 'staff') stepStaff(this, p, leaving);
    }
    if (leaving.size > 0) this.removePeople(leaving);
    admitPatients(this);
    stepRoutines(this);
    stepPatients(this);
    stepEnvironment(this);
    if (this.tick % 20 === 0) stepMachines(this);
    stepResearch(this);
    if (this.tick % 20 === 0) stepMorale(this);
    stepEvents(this);
    if (this.tick % TICKS_PER_DAY === 0) sampleDay(this);
    if (this.tick % 100 === 0) needsNotices(this);
    if (this.tick % (TICKS_PER_DAY * DAYS_PER_MONTH) === 0) monthEnd(this);
    if (this.tick % TICKS_PER_DAY === 0) checkLevel(this);
  }

  // ---- persistence --------------------------------------------------------

  /** Everything mutable as plain JSON-safe data. Throws nothing; see World.load. */
  save(): SaveData {
    return createSave(this);
  }

  /** Rebuilds a world from a save. Throws an Error on a version, level or content mismatch or bad data. */
  static load(data: SaveData, level: LevelDef, content: Content): World {
    const seed = data && typeof (data as { seed?: unknown }).seed === 'number' ? data.seed : 1;
    const w = new World(level, content, seed);
    restoreSave(w, data);
    return w;
  }

  /** Plain-data snapshot of everything that changes during play. */
  snapshot(): unknown {
    return {
      tick: this.tick,
      money: this.money,
      status: this.status,
      stars: this.stars,
      ownedPlots: this.ownedPlots,
      rng: this.rng.state,
      counters: {
        room: this.nextRoomId,
        person: this.nextPersonId,
        object: this.nextObjectId,
        candidate: this.nextCandidateId,
        arrival: this.nextArrival,
        pest: this.nextPestId,
      },
      notices: Object.keys(this.noticeAt)
        .sort()
        .map((k) => [k, this.noticeAt[k]]),
      owned: Array.from(this.grid.owned),
      room: Array.from(this.grid.room),
      blocked: Array.from(this.grid.blocked),
      doors: Array.from(this.grid.doors).sort((a, b) => a - b),
      gridVersion: this.grid.version,
      rooms: Array.from(this.rooms.values()),
      objects: Array.from(this.objects.values()),
      candidates: this.candidates,
      stats: this.stats,
      people: this.people,
      litter: Array.from(this.litter.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([tile, l]) => ({ tile, kind: l.kind, amount: l.amount })),
      pests: this.pests,
      research: this.research,
      loan: this.loan,
      history: this.history,
      year: this.year,
      lastYear: this.lastYear,
      activeEvent: this.activeEvent,
      pendingOffer: this.pendingOffer,
      eventSched: this.eventSched,
    };
  }
}
