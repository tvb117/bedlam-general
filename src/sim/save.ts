import { TRAIT_DEFS } from '../content/traits';
import { rebuildBlocked } from './objects';
import { autoFurnish, refreshRoom, roomNeeds } from './furnish';
import { SAVE_VERSION } from './types';
import { LITTER_MAX_AMOUNT } from './tuning';
import type { ActiveEvent, EmergencyOffer, EventSched, GameStatus, HistoryEntry, Person, Pest, ResearchState, Room, SaveData, StaffCandidate, Stats, WorldObject, YearAcc, YearReport } from './types';
import type { World } from './world';

/** Deep copy through JSON, so the save shares nothing with the live world and holds only plain data. */
function plain<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export function createSave(world: World): SaveData {
  return plain<SaveData>({
    version: SAVE_VERSION,
    levelId: world.level.id,
    seed: world.seed,
    rng: world.rng.state,
    tick: world.tick,
    money: world.money,
    status: world.status,
    stars: world.stars,
    counters: {
      room: world.nextRoomId,
      person: world.nextPersonId,
      object: world.nextObjectId,
      candidate: world.nextCandidateId,
      arrival: world.nextArrival,
      pest: world.nextPestId,
    },
    gridVersion: world.grid.version,
    ownedPlots: [...world.ownedPlots],
    noticeAt: { ...world.noticeAt },
    stats: world.stats,
    candidates: world.candidates,
    rooms: Array.from(world.rooms.values()),
    objects: Array.from(world.objects.values()),
    people: world.people,
    litter: Array.from(world.litter.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([tile, l]) => ({ tile, kind: l.kind, amount: l.amount })),
    pests: world.pests,
    research: world.research,
    loan: world.loan,
    history: world.history,
    year: world.year,
    lastYear: world.lastYear,
    activeEvent: world.activeEvent,
    pendingOffer: world.pendingOffer,
    eventSched: world.eventSched,
  });
}

function bad(msg: string): never {
  throw new Error('Cannot load save: ' + msg);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown): v is number => isNum(v) && Number.isInteger(v);

function arr(v: unknown, what: string): unknown[] {
  if (!Array.isArray(v)) bad(what + ' must be a list');
  return v as unknown[];
}
function num(o: Record<string, unknown>, k: string, what: string): number {
  if (!isNum(o[k])) bad(what + '.' + k + ' must be a number');
  return o[k] as number;
}
function int(o: Record<string, unknown>, k: string, what: string): number {
  if (!isInt(o[k])) bad(what + '.' + k + ' must be an integer');
  return o[k] as number;
}
function str(o: Record<string, unknown>, k: string, what: string): string {
  if (typeof o[k] !== 'string') bad(what + '.' + k + ' must be text');
  return o[k] as string;
}
function traitList(v: unknown, what: string): void {
  if (v === undefined) return;
  for (const t of arr(v, what + '.traits')) if (typeof t !== 'string' || !(t in TRAIT_DEFS)) bad(what + ' has an unknown trait');
}
function numMap(v: unknown, what: string): void {
  if (!isObj(v)) bad(what + ' must be an object');
  for (const x of Object.values(v as Record<string, unknown>)) if (!isNum(x)) bad(what + ' must hold numbers');
}
function intList(v: unknown, what: string): number[] {
  const a = arr(v, what);
  for (const x of a) if (!isInt(x)) bad(what + ' must hold integers');
  return a as number[];
}

/** Checks `data` against the level and content, then rebuilds `world` (a fresh World for the same level) from it. */
export function restoreSave(world: World, raw: unknown): void {
  if (!isObj(raw)) bad('not a save');
  const data = raw as Record<string, unknown>;
  // Version 3 saves have no rotations, runs or unfinished rooms: they load as they are (rot 0) and rooms that lack the new furniture are furnished automatically.
  const migrating = data.version === 3;
  if (data.version !== SAVE_VERSION && !migrating) bad('save version ' + String(data.version) + ' is not supported (expected ' + SAVE_VERSION + ')');
  if (data.levelId !== world.level.id) bad('save is for level "' + String(data.levelId) + '", not "' + world.level.id + '"');
  const { level, content, grid } = world;
  const inBounds = (x: unknown, y: unknown) => isInt(x) && isInt(y) && grid.inBounds(x as number, y as number);
  const tileOk = (t: unknown) => isInt(t) && (t as number) >= 0 && (t as number) < grid.w * grid.h;

  // Scalars.
  const seed = num(data, 'seed', 'save');
  const rng = num(data, 'rng', 'save');
  const tick = int(data, 'tick', 'save');
  const money = num(data, 'money', 'save');
  const gridVersion = int(data, 'gridVersion', 'save');
  if (data.status !== 'playing' && data.status !== 'won' && data.status !== 'lost') bad('save.status is invalid');
  if (data.stars !== 0 && data.stars !== 1 && data.stars !== 2 && data.stars !== 3) bad('save.stars is invalid');
  if (!isObj(data.counters)) bad('save.counters missing');
  const c = data.counters as Record<string, unknown>;
  const counters = {
    room: int(c, 'room', 'counters'),
    person: int(c, 'person', 'counters'),
    object: int(c, 'object', 'counters'),
    candidate: int(c, 'candidate', 'counters'),
    arrival: num(c, 'arrival', 'counters'),
    pest: int(c, 'pest', 'counters'),
  };
  if (!isObj(data.noticeAt)) bad('save.noticeAt missing');
  for (const v of Object.values(data.noticeAt as Record<string, unknown>)) if (!isNum(v)) bad('noticeAt must hold numbers');
  if (!isObj(data.stats)) bad('save.stats missing');
  const st = data.stats as Record<string, unknown>;
  for (const k of ['cured', 'died', 'gaveUp', 'sentHome', 'reputation', 'monthIncome', 'monthExpenses']) num(st, k, 'stats');

  // Land.
  const plotIds = intList(data.ownedPlots, 'ownedPlots');
  for (const id of plotIds) if (!level.plots.some((p) => p.id === id)) bad('unknown plot ' + id);
  for (const p of level.plots) if (p.owned && !plotIds.includes(p.id)) bad('plot ' + p.id + ' must be owned');

  // Candidates.
  const candidates = arr(data.candidates, 'candidates');
  for (const k of candidates) {
    if (!isObj(k)) bad('candidate is not an object');
    int(k, 'id', 'candidate');
    str(k, 'name', 'candidate');
    num(k, 'ability', 'candidate');
    num(k, 'salary', 'candidate');
    if (!['doctor', 'nurse', 'handyman', 'receptionist'].includes(str(k, 'role', 'candidate'))) bad('candidate has an unknown role');
    arr(k.skills, 'candidate.skills');
    traitList(k.traits, 'candidate');
  }

  // Rooms.
  const rooms = arr(data.rooms, 'rooms');
  const roomIds = new Set<number>();
  for (const r of rooms) {
    if (!isObj(r)) bad('room is not an object');
    const id = int(r, 'id', 'room');
    const def = str(r, 'def', 'room');
    if (!content.rooms[def]) bad('unknown room type "' + def + '"');
    if (roomIds.has(id) || id <= 0) bad('bad or duplicate room id ' + id);
    roomIds.add(id);
    const x = int(r, 'x', 'room');
    const y = int(r, 'y', 'room');
    const w = int(r, 'w', 'room');
    const h = int(r, 'h', 'room');
    if (w <= 0 || h <= 0 || !inBounds(x, y) || !inBounds(x + w - 1, y + h - 1)) bad('room ' + id + ' is outside the map');
    if (!isObj(r.door) || !inBounds(r.door.x, r.door.y) || !['n', 'e', 's', 'w'].includes(r.door.side as string)) bad('room ' + id + ' has a bad door');
    intList(r.staff, 'room.staff');
    intList(r.queue, 'room.queue');
    intList(r.occupants, 'room.occupants');
    if (r.extraPaid !== undefined) num(r, 'extraPaid', 'room');
    if (r.unfinished !== undefined && typeof r.unfinished !== 'boolean') bad('room.unfinished must be true or false');
    if (r.slotStaff !== undefined) intList(r.slotStaff, 'room.slotStaff');
    if (r.pausedSince !== undefined) num(r, 'pausedSince', 'room');
    if (r.runs !== undefined) {
      for (const run of arr(r.runs, 'room.runs')) {
        if (!isObj(run)) bad('run is not an object');
        int(run, 'patientId', 'run');
        int(run, 'stage', 'run');
        num(run, 'served', 'run');
        intList(run.at, 'run.at');
        for (const m of arr(run.members, 'run.members')) {
          if (!isObj(m) || ![0, 1, 2].includes(m.phase as number)) bad('run member is invalid');
          int(m, 'obj', 'run member');
          num(m, 'left', 'run member');
        }
      }
    }
  }

  // Objects.
  const objects = arr(data.objects, 'objects');
  const objectIds = new Set<number>();
  for (const o of objects) {
    if (!isObj(o)) bad('object is not an object');
    const id = int(o, 'id', 'object');
    const def = str(o, 'def', 'object');
    if (!content.objects[def]) bad('unknown object type "' + def + '"');
    if (objectIds.has(id)) bad('duplicate object id ' + id);
    objectIds.add(id);
    if (!inBounds(o.x, o.y)) bad('object ' + id + ' is outside the map');
    const rid = int(o, 'roomId', 'object');
    if (rid !== 0 && !roomIds.has(rid)) bad('object ' + id + ' is in a missing room');
    int(o, 'userId', 'object');
    int(o, 'staffId', 'object');
    if (o.rot !== undefined && ![0, 1, 2, 3].includes(o.rot as number)) bad('object.rot must be 0..3');
    if (o.queue !== undefined) intList(o.queue, 'object.queue');
    for (const k of ['condition', 'strength']) if (o[k] !== undefined) num(o, k, 'object');
    if (o.broken !== undefined && typeof o.broken !== 'boolean') bad('object.broken must be true or false');
    if (o.fixing !== undefined) int(o, 'fixing', 'object');
  }

  // People.
  const people = arr(data.people, 'people');
  const personIds = new Set<number>();
  for (const p of people) {
    if (!isObj(p)) bad('person is not an object');
    const id = int(p, 'id', 'person');
    if (personIds.has(id)) bad('duplicate person id ' + id);
    personIds.add(id);
    if (!inBounds(p.x, p.y)) bad('person ' + id + ' is outside the map');
    for (const t of arr(p.path, 'person.path')) if (!tileOk(t)) bad('person ' + id + ' has a bad path');
    num(p, 'progress', 'person');
    num(p, 'speed', 'person');
    int(p, 'goal', 'person');
    int(p, 'pathVersion', 'person');
    num(p, 'wait', 'person');
    const rid = int(p, 'roomId', 'person');
    if (rid !== 0 && !roomIds.has(rid)) bad('person ' + id + ' refers to a missing room');
    const oid = int(p, 'objectId', 'person');
    if (oid !== 0 && !objectIds.has(oid)) bad('person ' + id + ' refers to a missing object');
    if (p.kind === 'patient') {
      const ill = str(p, 'illness', 'patient');
      if (!content.illnesses[ill] && !p.inspector) bad('unknown illness "' + ill + '"');
      num(p, 'health', 'patient');
      num(p, 'happiness', 'patient');
      num(p, 'diagnosis', 'patient');
      num(p, 'thirst', 'patient');
      num(p, 'bladder', 'patient');
      num(p, 'warmth', 'patient');
      if (p.errand !== undefined) {
        if (!isObj(p.errand)) bad('patient.errand is not an object');
        const e = p.errand;
        if (!['drink', 'toilet'].includes(str(e, 'kind', 'errand'))) bad('errand has an unknown kind');
        if (!['toMachine', 'drinking', 'toilet', 'washing'].includes(str(e, 'phase', 'errand'))) bad('errand has an unknown phase');
        const eo = int(e, 'objectId', 'errand');
        if (eo !== 0 && !objectIds.has(eo)) bad('errand refers to a missing object');
        const er = int(e, 'roomId', 'errand');
        if (er !== 0 && !roomIds.has(er)) bad('errand refers to a missing room');
        num(e, 'timer', 'errand');
        num(e, 'since', 'errand');
        if (!isObj(e.back) || !['none', 'room', 'desk'].includes(str(e.back, 'kind', 'errand.back'))) bad('errand.back is invalid');
        int(e.back, 'id', 'errand.back');
        int(e.back, 'index', 'errand.back');
      }
      for (const k of ['emergency', 'contagious', 'vaccinated']) if (p[k] !== undefined && typeof p[k] !== 'boolean') bad('patient.' + k + ' must be true or false');
      for (const k of ['exposure', 'strainTimer']) if (p[k] !== undefined) num(p, k, 'patient');
      if (p.inspector !== undefined) {
        if (!isObj(p.inspector)) bad('patient.inspector is not an object');
        const ins = p.inspector;
        str(ins, 'name', 'inspector');
        for (const t of arr(ins.route, 'inspector.route')) if (!tileOk(t)) bad('inspector has a bad route');
        for (const k of ['leg', 'look', 'leaveAt', 'deaths0', 'samples']) int(ins, k, 'inspector');
        for (const k of ['litter', 'queues', 'mood', 'machines', 'warmth', 'staff']) num(ins, k, 'inspector');
        if (typeof ins.done !== 'boolean') bad('inspector.done must be true or false');
      }
      if (p.blocked !== undefined) int(p, 'blocked', 'patient');
      if (p.needAt !== undefined) num(p, 'needAt', 'patient');
      if (p.pestSeen !== undefined) num(p, 'pestSeen', 'patient');
      for (const v of arr(p.visited, 'patient.visited')) {
        if (typeof v !== 'string' || !content.rooms[v]) bad('patient has visited unknown room "' + String(v) + '"');
      }
    } else if (p.kind === 'staff') {
      if (!['doctor', 'nurse', 'handyman', 'receptionist'].includes(str(p, 'role', 'staff'))) bad('staff has an unknown role');
      num(p, 'ability', 'staff');
      num(p, 'salary', 'staff');
      num(p, 'fatigue', 'staff');
      arr(p.skills, 'staff.skills');
      if (p.priorities !== undefined) {
        if (!isObj(p.priorities)) bad('staff.priorities is not an object');
        num(p.priorities, 'repair', 'priorities');
        num(p.priorities, 'clean', 'priorities');
      }
      if (p.task !== undefined) {
        if (!isObj(p.task)) bad('staff.task is not an object');
        const t = p.task;
        if (!['repair', 'maintain', 'sweep'].includes(str(t, 'kind', 'task'))) bad('task has an unknown kind');
        if (!['walk', 'work'].includes(str(t, 'phase', 'task'))) bad('task has an unknown phase');
        const to = int(t, 'objectId', 'task');
        if (to !== 0 && !objectIds.has(to)) bad('task refers to a missing object');
        if (!tileOk(t.tile)) bad('task has a bad tile');
        num(t, 'timer', 'task');
      }
      if (p.morale !== undefined) num(p, 'morale', 'staff');
      if (p.servingId !== undefined) int(p, 'servingId', 'staff');
      if (p.idleRun !== undefined) {
        if (!isObj(p.idleRun) || ![0, 1, 2].includes(p.idleRun.phase as number)) bad('staff.idleRun is invalid');
        int(p.idleRun, 'step', 'idleRun');
        int(p.idleRun, 'obj', 'idleRun');
        num(p.idleRun, 'left', 'idleRun');
      }
      traitList(p.traits, 'staff');
      if (p.raise !== undefined) {
        if (!isObj(p.raise)) bad('staff.raise is not an object');
        for (const k of ['amount', 'to', 'deadline']) num(p.raise, k, 'raise');
      }
      for (const k of ['lowSince', 'raiseAt', 'bonusAt', 'hiredAt', 'refusals', 'refusedAt', 'grudge']) if (p[k] !== undefined) num(p, k, 'staff');
      if (p.trainRoom !== undefined) {
        const tr = int(p, 'trainRoom', 'staff');
        if (tr !== 0 && !roomIds.has(tr)) bad('staff is training in a missing room');
      }
      if (p.learning !== undefined) {
        if (!isObj(p.learning) || !['surgeon', 'psychiatrist', 'researcher'].includes(str(p.learning, 'skill', 'learning'))) bad('staff.learning is invalid');
        num(p.learning, 'progress', 'learning');
      }
      if (p.vaccinate !== undefined) {
        if (!isObj(p.vaccinate)) bad('staff.vaccinate is not an object');
        int(p.vaccinate, 'patientId', 'vaccinate');
        num(p.vaccinate, 'timer', 'vaccinate');
      }
      if (p.skip !== undefined) {
        if (!isObj(p.skip)) bad('staff.skip is not an object');
        str(p.skip, 'key', 'skip');
        num(p.skip, 'until', 'skip');
      }
    } else bad('person ' + id + ' has an unknown kind');
  }

  // Litter and pests.
  const litter = arr(data.litter, 'litter');
  const litterTiles = new Set<number>();
  for (const l of litter) {
    if (!isObj(l)) bad('litter is not an object');
    if (!tileOk(l.tile) || litterTiles.has(l.tile as number)) bad('litter has a bad or duplicate tile');
    litterTiles.add(l.tile as number);
    if (l.kind !== 'rubbish' && l.kind !== 'mess') bad('litter has an unknown kind');
    const amount = int(l, 'amount', 'litter');
    if (amount < 1 || amount > LITTER_MAX_AMOUNT) bad('litter amount is out of range');
  }
  const pests = arr(data.pests, 'pests');
  const pestIds = new Set<number>();
  for (const q of pests) {
    if (!isObj(q)) bad('pest is not an object');
    const id = int(q, 'id', 'pest');
    if (pestIds.has(id)) bad('duplicate pest id ' + id);
    pestIds.add(id);
    if (!inBounds(q.x, q.y) || !inBounds(q.tx, q.ty)) bad('pest ' + id + ' is outside the map');
    num(q, 'progress', 'pest');
    int(q, 'look', 'pest');
  }

  // Research, money, events.
  if (!isObj(data.research)) bad('save.research missing');
  const rs = data.research as Record<string, unknown>;
  if (!isObj(rs.weights) || !isObj(rs.progress)) bad('research is malformed');
  for (const k of ['unlock', 'cures', 'machines']) {
    num(rs.weights as Record<string, unknown>, k, 'research.weights');
    num(rs.progress as Record<string, unknown>, k, 'research.progress');
  }
  num(rs, 'budget', 'research');
  num(rs, 'points', 'research');
  int(rs, 'machineLevel', 'research');
  numMap(rs.cureBonus, 'research.cureBonus');
  numMap(rs.recent, 'research.recent');
  for (const k of ['target', 'cureTarget']) if (rs[k] !== null && typeof rs[k] !== 'string') bad('research.' + k + ' must be text or null');
  for (const r of arr(rs.unlocked, 'research.unlocked')) if (typeof r !== 'string' || !content.rooms[r]) bad('research.unlocked holds an unknown room');
  const loan = num(data, 'loan', 'save');
  if (loan < 0) bad('save.loan is negative');
  const history = arr(data.history, 'history');
  for (const h of history) {
    if (!isObj(h)) bad('history entry is not an object');
    for (const k of ['month', 'money', 'reputation', 'cured', 'died', 'visitors', 'loan']) num(h, k, 'history');
  }
  if (!isObj(data.year)) bad('save.year missing');
  for (const k of ['cured', 'died', 'gaveUp', 'sentHome', 'visitors', 'walkouts', 'income', 'expenses', 'samples', 'waitingSum', 'moraleSum', 'dirtSum', 'repStart', 'moneyStart', 'mCured', 'mDied', 'mVisitors']) {
    num(data.year as Record<string, unknown>, k, 'year');
  }
  if (data.lastYear !== null) {
    if (!isObj(data.lastYear)) bad('save.lastYear is malformed');
    const ly = data.lastYear as Record<string, unknown>;
    for (const k of ['year', 'cured', 'died', 'gaveUp', 'sentHome', 'visitors', 'walkouts', 'income', 'expenses', 'cureRate', 'avgWaiting', 'avgMorale', 'avgDirt', 'repStart', 'repEnd', 'moneyEnd']) num(ly, k, 'lastYear');
    for (const a of arr(ly.awards, 'lastYear.awards')) {
      if (!isObj(a)) bad('award is not an object');
      str(a, 'id', 'award');
      str(a, 'name', 'award');
      str(a, 'text', 'award');
      num(a, 'cash', 'award');
      num(a, 'reputation', 'award');
    }
  }
  if (data.activeEvent !== null) {
    if (!isObj(data.activeEvent)) bad('save.activeEvent is malformed');
    const ae = data.activeEvent as Record<string, unknown>;
    const kind = str(ae, 'kind', 'activeEvent');
    if (kind === 'emergency') {
      if (!content.illnesses[str(ae, 'illness', 'activeEvent')]) bad('activeEvent names an unknown illness');
      for (const k of ['total', 'cured', 'left', 'deadline', 'bonus', 'perPatient']) num(ae, k, 'activeEvent');
      intList(ae.ids, 'activeEvent.ids');
    } else if (kind === 'epidemic') {
      if (!['seeding', 'spreading', 'detected', 'declared', 'coverUp'].includes(str(ae, 'stage', 'activeEvent'))) bad('activeEvent has an unknown stage');
      for (const k of ['until', 'leftInfected', 'peak', 'since']) num(ae, k, 'activeEvent');
    } else if (kind === 'inspection') {
      if (!['announced', 'visiting'].includes(str(ae, 'stage', 'activeEvent'))) bad('activeEvent has an unknown stage');
      num(ae, 'until', 'activeEvent');
      str(ae, 'name', 'activeEvent');
      int(ae, 'personId', 'activeEvent');
    } else if (kind === 'quake') {
      if (!['warning', 'shaking'].includes(str(ae, 'stage', 'activeEvent'))) bad('activeEvent has an unknown stage');
      num(ae, 'until', 'activeEvent');
      num(ae, 'intensity', 'activeEvent');
    } else bad('activeEvent has an unknown kind');
  }
  if (data.pendingOffer !== null) {
    if (!isObj(data.pendingOffer)) bad('save.pendingOffer is malformed');
    const po = data.pendingOffer as Record<string, unknown>;
    if (!content.illnesses[str(po, 'illness', 'pendingOffer')]) bad('pendingOffer names an unknown illness');
    for (const k of ['count', 'days', 'bonus', 'perPatient', 'expiresAt']) num(po, k, 'pendingOffer');
  }
  if (!isObj(data.eventSched)) bad('save.eventSched missing');
  const es = data.eventSched as Record<string, unknown>;
  num(es, 'cooldownUntil', 'eventSched');
  if (!isObj(es.started)) bad('eventSched.started missing');
  for (const k of ['emergency', 'epidemic', 'inspection', 'quake']) num(es.started as Record<string, unknown>, k, 'eventSched.started');

  // Everything checked: apply.
  world.seed = seed;
  world.rng.state = rng >>> 0;
  world.tick = tick;
  world.money = money;
  world.status = data.status as GameStatus;
  world.stars = data.stars as 0 | 1 | 2 | 3;
  world.nextRoomId = counters.room;
  world.nextPersonId = counters.person;
  world.nextObjectId = counters.object;
  world.nextCandidateId = counters.candidate;
  world.nextArrival = counters.arrival;
  world.nextPestId = counters.pest;
  world.noticeAt = plain(data.noticeAt as Record<string, number>);
  Object.assign(world.stats, plain(data.stats as unknown as Stats));
  world.candidates = plain(candidates as StaffCandidate[]);
  world.events = [];
  world.research = plain(data.research as unknown as ResearchState);
  world.loan = loan;
  world.history = plain(history as HistoryEntry[]);
  world.year = plain(data.year as unknown as YearAcc);
  world.lastYear = plain(data.lastYear as unknown as YearReport | null);
  world.activeEvent = plain(data.activeEvent as unknown as ActiveEvent | null);
  world.pendingOffer = plain(data.pendingOffer as unknown as EmergencyOffer | null);
  world.eventSched = plain(data.eventSched as unknown as EventSched);

  grid.owned.fill(0);
  world.ownedPlots = [...plotIds].sort((a, b) => a - b);
  for (const p of level.plots) {
    if (!plotIds.includes(p.id)) continue;
    for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) grid.owned[grid.idx(x, y)] = 1;
  }

  grid.room.fill(0);
  grid.doors.clear();
  world.rooms.clear();
  for (const r of plain(rooms as Room[])) {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) grid.room[grid.idx(x, y)] = r.id;
    grid.doors.add(grid.edgeKey(r.door.x, r.door.y, r.door.side));
    world.rooms.set(r.id, r);
  }
  world.objects.clear();
  for (const o of plain(objects as WorldObject[])) world.objects.set(o.id, o);
  rebuildBlocked(world);

  world.clearPeople();
  for (const p of plain(people as Person[])) world.addPerson(p);

  world.litter.clear();
  for (const l of litter as { tile: number; kind: 'rubbish' | 'mess'; amount: number }[]) world.litter.set(l.tile, { kind: l.kind, amount: l.amount });
  world.pests = plain(pests as Pest[]);
  world.heatCache = null;
  world.machineCache = null;
  world.envVersion = -1;

  world.layoutCache.clear();
  world.slotCache.clear();
  world.prestigeCache.clear();
  world.decorCache = null;
  grid.version = gridVersion;

  // Rooms: furnish what the (new) content asks for in old saves, then recompute which rooms are open.
  for (const r of [...world.rooms.values()]) {
    if (migrating && roomNeeds(world, r.id).missing.length > 0) autoFurnish(world, r.id);
    refreshRoom(world, r);
  }
}
