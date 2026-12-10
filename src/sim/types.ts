import type { AnimId, DoctorSkill, GoalKind, Rot, StaffRole, TraitId } from '../content/types';
import type { Side } from './grid';

/**
 * Simulation state contracts. The sim owns and mutates these; the renderer and UI only read them
 * and change the world through World.apply(Command).
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A door sits on the `side` edge of room tile (x, y). */
export interface DoorPos {
  x: number;
  y: number;
  side: Side;
}

export interface Room extends Rect {
  id: number;
  def: string;
  door: DoorPos;
  /** Staff ids currently assigned to work here. */
  staff: number[];
  /** Patient ids waiting outside, first in line first. */
  queue: number[];
  /** Patient ids currently being seen inside. */
  occupants: number[];
  /** Phase 6: true while required furniture is missing or unreachable. The room is closed: no staff, no patients. */
  unfinished?: boolean;
  /** Phase 6: routine progress of the patients inside, one entry per occupant, in admission order. Plain data, saved. */
  runs?: Run[];
  /** Phase 6: staff id that held each requirement slot last tick (a change restarts that slot's current step). */
  slotStaff?: number[];
  /** Phase 6: tick since which an occupied room could not carry on (no staff, broken machine). Patients are sent back after a grace period. */
  pausedSince?: number;
  /** Dollars paid on top of the build cost by editRoom (fees and extra floor). Missing means 0. Half comes back on demolition. */
  extraPaid?: number;
}

/** Progress of one actor through one stage of a routine (a stage is a step plus the steps tied to it with `with`). */
export interface RunMember {
  /** 0 = walking to the object, 1 = performing, 2 = finished (waits for the others of the stage). */
  phase: 0 | 1 | 2;
  /** Object being used, 0 if none chosen yet or the step has no target. */
  obj: number;
  /** Ticks of the step left (fractional: staff steps shrink at their working speed). */
  left: number;
}

/** One patient's way through RoomDef.routine. */
export interface Run {
  patientId: number;
  /** Index of the stage being run (stages are made from RoomDef.routine with `with` groups merged). */
  stage: number;
  /** One entry per step of the stage, in step order. */
  members: RunMember[];
  /** Object each actor holds right now: index 0 patient, 1 + slot for staff. 0 = none. */
  at: number[];
  /** Tick the patient was last served by staff (fairness for rooms that share staff). */
  served: number;
  /** Last lying or sitting pose of the patient, kept while they wait for staff. */
  pose?: AnimId;
}

/** Idle-loop progress of a member of staff (RoomDef.idle). */
export interface IdleRun {
  step: number;
  phase: 0 | 1 | 2;
  obj: number;
  left: number;
}

/** A placed piece of furniture or equipment. (x, y) is the origin tile of its footprint. */
export interface WorldObject {
  id: number;
  def: string;
  x: number;
  y: number;
  /** Quarter turns clockwise (phase 6). Missing = 0. */
  rot?: Rot;
  /** Room it belongs to, 0 for corridor items. */
  roomId: number;
  /** Person id using it (sitting on the bench, being served at the desk), 0 if free. */
  userId: number;
  /** Staff id manning it (reception desk), or working at it inside a room (phase 6), 0 if none. */
  staffId: number;
  /** Patient ids lined up for this object, first in line first (reception desks). */
  queue?: number[];
  /** Machines only (ObjectDef.machine). 0..1, 1 = like new. Falls with every use; 0 means broken. */
  condition?: number;
  /** Machines only. 0..1 ceiling for `condition`: starts at 1 and drops a little with every repair. */
  strength?: number;
  /** Machines only. True from the moment condition hits 0 until a handyman repairs it (the UI draws smoke). */
  broken?: boolean;
  /** Machines only. Id of the handyman working on it right now, 0/undefined if none. The machine's room pauses meanwhile. */
  fixing?: number;
}

/** What a handyman is doing. A handyman with no task is patrolling (or resting). */
export interface HandymanTask {
  kind: 'repair' | 'maintain' | 'sweep';
  /** Machine being repaired or maintained, 0 for sweeping. */
  objectId: number;
  /** Tile index they walk to and stand on while working: beside the machine, or the litter tile. */
  tile: number;
  /** 'walk' on the way, 'work' once there. */
  phase: 'walk' | 'work';
  /** Ticks of work left. */
  timer: number;
}

// ---- litter and pests -------------------------------------------------------

export type LitterKind =
  /** Dropped rubbish: cups, wrappers. */
  | 'rubbish'
  /** An accident or sickness. Worse than rubbish and takes longer to clean. */
  | 'mess';

/** What lies on a corridor tile. World.litter maps tile index (y * width + x) to this. */
export interface Litter {
  kind: LitterKind;
  /** 1..LITTER_MAX_AMOUNT. Each sweep removes one. */
  amount: number;
}

/** A decorative scurrying pest, drawn by the renderer. Costs patients who see it a little happiness. */
export interface Pest {
  id: number;
  /** Tile it stands on, and the neighbouring tile it is walking to (same as x, y when pausing). */
  x: number;
  y: number;
  tx: number;
  ty: number;
  /** 0..1 of the way from (x, y) to (tx, ty). */
  progress: number;
  /** Appearance seed. */
  look: number;
}

// ---- people -----------------------------------------------------------------

interface PersonBase {
  id: number;
  /** Tile the person occupies. While walking, they are `progress` of the way to path[0]. */
  x: number;
  y: number;
  path: number[];
  progress: number;
  /** Tiles per tick. */
  speed: number;
  /** Destination tile index, -1 if none. */
  goal: number;
  /**
   * Phase 6, for the renderer: what the person is doing right now while not walking (undefined = default
   * pose for their state), which way they face (0 = +x, 1 = +y, 2 = -x, 3 = -y) and the object they use.
   */
  anim?: AnimId;
  facing?: Rot;
  animObject?: number;
  /** Grid version the path was computed against. */
  pathVersion: number;
  /** Ticks left standing still. */
  wait: number;
  /** Appearance seed for the renderer. */
  look: number;
  /** Consecutive failed path plans; the sim gives up on people who stay stuck. */
  stuck?: number;
}

export type PatientState =
  | 'arriving' // walking to a reception desk
  | 'atReception' // queueing for or being served at reception
  | 'toRoom' // walking to the room in `roomId`
  | 'queueing' // waiting outside the room in `roomId`
  | 'inRoom' // being diagnosed or treated in `roomId`
  | 'leaving'; // walking to the exit

/** Finer-grained step within a PatientState. */
export type PatientPhase =
  | 'seek' // about to pick a desk or room
  | 'walk' // heading for the chosen desk, queue slot or exit
  | 'wait' // standing or sitting, waiting
  | 'serve' // being registered at the desk
  | 'enter' // walking to the treatment spot inside a room
  | 'visit' // being diagnosed or treated
  | 'dead'; // collapsed, about to be removed

export type PatientOutcome = 'none' | 'cured' | 'gaveUp' | 'died' | 'sentHome';

export interface Patient extends PersonBase {
  kind: 'patient';
  /** IllnessDef id. */
  illness: string;
  /** 0..1 certainty of the diagnosis so far. */
  diagnosis: number;
  /** True once the illness is known, so the patient goes for the cure. */
  diagnosed: boolean;
  state: PatientState;
  /** Room being walked to, queued for or visited, 0 if none. */
  roomId: number;
  /** Object being used or queued at (reception desk, bench), 0 if none. */
  objectId: number;
  /** Diagnosis room def ids already visited. */
  visited: string[];
  /** 0..1, drops over time by illness severity; the patient dies at 0. */
  health: number;
  /** 0..1, drops while waiting; the patient gives up and leaves at 0. */
  happiness: number;
  outcome: PatientOutcome;
  phase?: PatientPhase;
  /** Ticks left in the current phase (serving, visiting, waiting to retry). */
  timer?: number;
  /** Has been through reception. */
  registered?: boolean;
  /** Tick at which the patient first found no usable cure room (not built or not allowed here). */
  noRoomSince?: number;
  /**
   * Needs, all 0..1.
   * thirst: 0 quenched, 1 parched (HIGH IS BAD). A thirsty patient visits a drinks machine.
   * bladder: 0 empty, 1 bursting (HIGH IS BAD). A patient in need visits the restrooms; at 1 with no relief there is an accident.
   * warmth: how warm the patient feels, 0 freezing, 0.5 mild, 1 scorching (BOTH EXTREMES ARE BAD, comfortable is 0.4..0.7).
   *   It drifts towards the temperature of the tile they stand on (World.heatAt).
   */
  thirst: number;
  bladder: number;
  warmth: number;
  /** Set while the patient has stepped out of the flow to drink or use the restrooms. */
  errand?: Errand;
  /** Bitmask: 1 = last search for a drinks machine found none in reach, 2 = same for restrooms. Needs of that kind drain happiness faster. */
  blocked?: number;
  /** Tick before which the patient does not start another search for a machine or restroom. */
  needAt?: number;
  /** Tick the patient last saw a pest (sightings are rate limited). */
  pestSeen?: number;
  /** Arrived as part of an accepted emergency: already diagnosed, jumps the cure room's queue. */
  emergency?: boolean;
  /** Carries the contagious strain of the current epidemic. */
  contagious?: boolean;
  /** Vaccinated against the strain: cannot catch it. */
  vaccinated?: boolean;
  /** Ticks spent close to a contagious patient while waiting (epidemic only). */
  exposure?: number;
  /** Ticks until the strain clears, once the epidemic was declared. */
  strainTimer?: number;
  /** Set on the visiting inspector (a Patient-like visitor; ignore illness, needs and queues). */
  inspector?: InspectorState;
}

/** The visiting inspector's progress. The inspector is a Patient with this field set; illness is ''. */
export interface InspectorState {
  name: string;
  /** Tile indices to visit, in order. */
  route: number[];
  /** Index into route of the stop being walked to or looked at. */
  leg: number;
  /** Ticks left looking around at the current stop (0 = still walking). */
  look: number;
  /** Tick after which the inspector heads for the exit whatever is left of the route. */
  leaveAt: number;
  /** Deaths (stats.died) when the visit began. */
  deaths0: number;
  /** Running sums of the observations, one sample per stop. */
  samples: number;
  litter: number;
  queues: number;
  mood: number;
  machines: number;
  warmth: number;
  staff: number;
  /** True once the verdict has been given and the inspector is walking out. */
  done: boolean;
}

/** Where a patient who left for an errand rejoins the flow. See ERRAND_GRACE in tuning.ts. */
export interface ErrandBack {
  kind: 'none' | 'room' | 'desk';
  /** Room id or reception desk object id. */
  id: number;
  /** Place they held in that queue (0 is first). */
  index: number;
}

export interface Errand {
  kind: 'drink' | 'toilet';
  /** toMachine / drinking: drink errands. toilet: queueing for, entering and using the restrooms (the normal room machinery). washing: at the basin afterwards. */
  phase: 'toMachine' | 'drinking' | 'toilet' | 'washing';
  /** Drinks machine, or washbasin while washing; 0 otherwise. */
  objectId: number;
  /** Restrooms room id for toilet errands, 0 for drink errands. */
  roomId: number;
  /** Ticks left of the current activity (drinking, washing). */
  timer: number;
  /** Tick the errand began. */
  since: number;
  back: ErrandBack;
}

export type StaffState =
  | 'idle' // nothing to do, standing or wandering
  | 'toWork' // walking to the room or object they were assigned
  | 'working' // in position
  | 'toRest' // walking to a staff lounge
  | 'resting'; // recovering in a lounge

export interface Staff extends PersonBase {
  kind: 'staff';
  role: StaffRole;
  name: string;
  /** 0..1, affects diagnosis speed and cure success. */
  ability: number;
  skills: DoctorSkill[];
  /** Paid at the end of every month. */
  salary: number;
  /** 0..1, rises while working; staff go to rest when it gets high. */
  fatigue: number;
  state: StaffState;
  /** Room they are assigned to, 0 if none. */
  roomId: number;
  /** Object they are manning (reception desk), 0 if none. */
  objectId: number;
  /** Sofa they are walking to or resting on, 0 if none. */
  restObjectId?: number;
  /** Fired: walking out of the hospital. */
  leaving?: boolean;
  /** Handymen only: the job in hand. Undefined while patrolling or resting. */
  task?: HandymanTask;
  /** Handymen only: weights for choosing jobs, set with `setHandymanPriorities`. Missing means 1 and 1. 0 switches a kind of job off. */
  priorities?: { repair: number; clean: number };
  /** Handymen only: a job they could not do and will not retry until the tick has passed. */
  skip?: { key: string; until: number };
  /** 0..1 (default MORALE_START). Low morale slows work; very low for long triggers a raise demand. */
  morale?: number;
  /** 0-2 personality traits (TRAIT_DEFS). */
  traits?: TraitId[];
  /** Open raise demand. `amount` is the extra monthly pay asked, `to` the new salary. Walks out at `deadline` (a tick) unless granted or morale recovers. */
  raise?: { amount: number; to: number; deadline: number; refused?: boolean; reason?: 'morale' | 'expectation' };
  /** Tick morale first fell below RAISE_BELOW in the current spell (undefined while morale is fine). */
  lowSince?: number;
  /** Tick of the last raise demand, for the cooldown. */
  raiseAt?: number;
  /** Tick the person was hired (missing in old saves: treated as 0). Expected pay grows with time served. */
  hiredAt?: number;
  /** Pay demands refused or ignored recently (two means they quit), and when the last one happened. */
  refusals?: number;
  refusedAt?: number;
  /** 0..RAISE_GRUDGE_CAP: lingering sulk after a refused demand. Lowers the morale target and fades with time. */
  grudge?: number;
  /** Tick of the last bonus paid, for the cooldown. */
  bonusAt?: number;
  /** Doctors only: id of the Training Room they are a student in (0/undefined = not training). Students are not in Room.staff. */
  trainRoom?: number;
  /** Doctors in training: the skill being learned and progress 0..1. */
  learning?: { skill: DoctorSkill; progress: number };
  /** Phase 6: id of the patient whose visit this member of staff is serving right now (0/undefined = free). */
  servingId?: number;
  /** Phase 6: progress through RoomDef.idle while nobody is being seen. */
  idleRun?: IdleRun;
  /** Nurses only: sent to vaccinate a patient. */
  vaccinate?: { patientId: number; timer: number };
}

export type Person = Patient | Staff;

/** Someone available to hire. */
export interface StaffCandidate {
  id: number;
  role: StaffRole;
  name: string;
  ability: number;
  skills: DoctorSkill[];
  salary: number;
  look: number;
  /** 0-2 traits, visible before hiring. */
  traits?: TraitId[];
}

// ---- hospital-wide state ----------------------------------------------------

export interface Stats {
  cured: number;
  died: number;
  gaveUp: number;
  /** Patients sent home because the hospital has no room that can cure them. */
  sentHome: number;
  /** 0..1000 */
  reputation: number;
  /** Money in and out during the current month. */
  monthIncome: number;
  monthExpenses: number;
  /** Totals of the month that just ended (set at month end, before the month figures reset). */
  lastMonthIncome?: number;
  lastMonthExpenses?: number;
}

/** One-off happenings for the UI to show. The UI drains World.events every frame. */
export type SimEvent =
  | { type: 'money'; amount: number; x: number; y: number }
  | { type: 'cured'; personId: number; x: number; y: number }
  | { type: 'died'; personId: number; x: number; y: number }
  | { type: 'gaveUp'; personId: number; x: number; y: number }
  | { type: 'sentHome'; personId: number; x: number; y: number }
  | { type: 'notice'; text: string }
  /** A machine's condition hit zero. It smokes (WorldObject.broken) until repaired. */
  | { type: 'machineBroke'; objectId: number; x: number; y: number }
  /** A handyman finished repairing a broken machine. */
  | { type: 'machineRepaired'; objectId: number; x: number; y: number }
  /** Every level goal reached its target for the first time. The sim keeps running. */
  | { type: 'levelWon' }
  /** The star rating rose after winning. */
  | { type: 'stars'; stars: 2 | 3 }
  /** The level was lost; the sim is frozen from now on. */
  | { type: 'levelLost'; reason: string }
  // ---- research ----
  /** Something was discovered. `what`: 'room' (roomId), 'cure' (illness, level = new bonus level), 'machines' (level). */
  | { type: 'researchComplete'; what: 'room' | 'cure' | 'machines'; roomId?: string; illness?: string; level?: number; text: string }
  // ---- staff ----
  | { type: 'skillLearned'; staffId: number; skill: DoctorSkill }
  | { type: 'raiseRequested'; staffId: number; amount: number; to: number; deadline: number; reason?: 'morale' | 'expectation' }
  | { type: 'staffQuit'; staffId: number; name: string; reason: 'raise' }
  // ---- money ----
  | { type: 'yearEnd'; report: YearReport }
  // ---- special events ----
  | { type: 'emergencyOffered'; illness: string; count: number; days: number; bonus: number; perPatient: number; expiresAt: number }
  | { type: 'emergencyStarted'; illness: string; count: number; deadline: number; bonus: number }
  | { type: 'emergencyEnded'; illness: string; total: number; cured: number; left: number; payout: number; allCured: boolean }
  | { type: 'epidemicDetected'; infected: number }
  | { type: 'epidemicEnded'; outcome: 'declared' | 'coverUpSuccess' | 'coverUpFailed'; payout: number; infectedPeak: number }
  | { type: 'inspectionAnnounced'; name: string; arrivesAt: number }
  | { type: 'inspectionEnded'; name: string; score: number; verdict: string; grade: 'good' | 'middling' | 'bad'; payout: number }
  | { type: 'quakeWarning'; inTicks: number }
  | { type: 'quake'; intensity: number };

// ---- commands ---------------------------------------------------------------

/** Every change to the world goes through a command, so a game is replayable from seed + commands. */
export type Command =
  /** furnish 'auto' (default) lays the furniture out; 'manual' builds an empty, unfinished room for the player to furnish. */
  | ({ type: 'buildRoom'; def: string; door: DoorPos; furnish?: 'auto' | 'manual' } & Rect)
  | { type: 'demolishRoom'; roomId: number }
  /** Corridor items only. Room furniture is laid out automatically when the room is built. */
  | { type: 'placeObject'; def: string; x: number; y: number; rot?: Rot }
  | { type: 'removeObject'; objectId: number }
  | { type: 'hireStaff'; candidateId: number }
  | { type: 'fireStaff'; staffId: number }
  /** Buy a plot of land that borders the hospital. */
  | { type: 'buyPlot'; plotId: number }
  /** Pay ObjectDef.replaceCost for a new machine: condition and strength back to 1. */
  | { type: 'replaceMachine'; objectId: number }
  /** Weights (0..10, 0 = never) for which jobs a handyman prefers. Repairs and maintenance count as `repair`; sweeping as `clean`. */
  | { type: 'setHandymanPriorities'; staffId: number; repair: number; clean: number }
  // ---- research ----
  /** Effort weights (any non-negative numbers, normalised). */
  | { type: 'setResearch'; unlock: number; cures: number; machines: number }
  | { type: 'setResearchTarget'; roomId: string }
  /** Monthly research budget in dollars (0 allowed). */
  | { type: 'setResearchBudget'; amount: number }
  // ---- training and pay ----
  | { type: 'sendToTraining'; staffId: number }
  | { type: 'recallFromTraining'; staffId: number }
  | { type: 'giveRaise'; staffId: number }
  | { type: 'refuseRaise'; staffId: number }
  | { type: 'setSalary'; staffId: number; salary: number }
  | { type: 'payBonus'; staffId: number }
  // ---- loans ----
  | { type: 'takeLoan'; amount: number }
  | { type: 'repayLoan'; amount: number }
  // ---- special events ----
  | { type: 'acceptEmergency' }
  | { type: 'declineEmergency' }
  | { type: 'declareEpidemic' }
  | { type: 'coverUpEpidemic' }
  | { type: 'vaccinate'; patientId: number }
  // ---- phase 5: room editing ----
  /**
   * Move, resize and/or re-door an existing room in one step. The new rect may overlap the room's own old
   * rect. Furniture is laid out again, staff keep their posts, decoration that no longer fits is refunded.
   * Costs world.editRoomCost(roomId, rect). Check first with world.checkEditRoom.
   */
  // ---- phase 6: player-placed furniture ----
  /** Place one piece of the room's own furniture (a def listed in RoomDef.objects). Check with world.checkFurniture. */
  | { type: 'placeFurniture'; roomId: number; def: string; x: number; y: number; rot: Rot }
  /** Move and/or rotate a piece of room furniture or in-room decoration. Free of charge. */
  | { type: 'moveFurniture'; objectId: number; x: number; y: number; rot: Rot }
  /** Sell a piece of room furniture. If a required piece goes, the room closes until it is replaced. */
  | { type: 'removeFurniture'; objectId: number }
  /** Lay out every still-missing required piece automatically. */
  | { type: 'autoFurnish'; roomId: number }
  | ({ type: 'editRoom'; roomId: number; door: DoorPos } & Rect);

export interface CommandResult {
  ok: boolean;
  reason?: string;
}

/** Phase 6: what a room still needs before it can open. */
export interface RoomNeeds {
  /** Required furniture not placed yet. */
  missing: { def: string; count: number }[];
  /** Optional extras that may still be bought: def and how many more. */
  extras: { def: string; count: number }[];
  /** Placed objects whose use or staff tile cannot be reached from the door. */
  unreachable: number[];
  /** missing and unreachable are both empty. */
  ready: boolean;
}

/** What makes a room pleasant, shown in the room panel. All parts are already included in `score`. */
export interface RoomPrestige {
  /** 0..5, may be fractional. */
  score: number;
  /** Share of the score from floor space beyond the minimum size. */
  space: number;
  /** Share from decoration placed inside the room. */
  decor: number;
  /** Penalty (<= 0) from dirt and a broken machine. */
  upkeep: number;
}

// ---- level progress ---------------------------------------------------------

export type GameStatus = 'playing' | 'won' | 'lost';

export interface GoalProgress {
  kind: GoalKind;
  current: number;
  target: number;
  star2: number;
  star3: number;
  /** current >= target */
  met: boolean;
}

// ---- save data --------------------------------------------------------------

export const SAVE_VERSION = 4;

/** Plain JSON-serialisable save. Derived state (walls, doors, blocked tiles, caches) is rebuilt on load. */
export interface SaveData {
  version: number;
  levelId: string;
  seed: number;
  /** Rng internal state. */
  rng: number;
  tick: number;
  money: number;
  status: GameStatus;
  stars: 0 | 1 | 2 | 3;
  counters: { room: number; person: number; object: number; candidate: number; arrival: number; pest: number };
  gridVersion: number;
  /** Plot ids owned right now (including those owned from the start). */
  ownedPlots: number[];
  noticeAt: Record<string, number>;
  stats: Stats;
  candidates: StaffCandidate[];
  rooms: Room[];
  objects: WorldObject[];
  people: Person[];
  /** Litter piles, ascending by tile. */
  litter: { tile: number; kind: LitterKind; amount: number }[];
  pests: Pest[];
  research: ResearchState;
  loan: number;
  history: HistoryEntry[];
  year: YearAcc;
  lastYear: YearReport | null;
  activeEvent: ActiveEvent | null;
  pendingOffer: EmergencyOffer | null;
  eventSched: EventSched;
}

// ---- research -----------------------------------------------------------------

export interface ResearchState {
  /** Normalised effort weights, summing to 1 (or all 0 when the player set nothing). */
  weights: { unlock: number; cures: number; machines: number };
  /** Dollars charged every month while a research lab exists. */
  budget: number;
  /** Room being researched, or null when nothing is left (or none chosen yet: the first locked room is used). */
  target: string | null;
  /** 0..1 progress towards the next discovery in each area. */
  progress: { unlock: number; cures: number; machines: number };
  /** Rooms researched so far (LevelDef.research entries that are now buildable), in discovery order. */
  unlocked: string[];
  /** Illness id to cure-effectiveness bonus (added to the chance a cure works). */
  cureBonus: Record<string, number>;
  /** Illness the cure effort is working on right now, or null. */
  cureTarget: string | null;
  /** Machine durability level 0..MACHINE_LEVEL_MAX; each level cuts wear by MACHINE_WEAR_STEP. */
  machineLevel: number;
  /** Recently treated patients per illness (decays monthly), used to pick the cure target. */
  recent: Record<string, number>;
  /** Total research points produced, for the UI. */
  points: number;
}

// ---- year end -----------------------------------------------------------------

/** One entry per month, oldest first. money and reputation are levels at month end; cured, died, visitors count that month. */
export interface HistoryEntry {
  /** 1-based month number since the level began. */
  month: number;
  money: number;
  reputation: number;
  cured: number;
  died: number;
  visitors: number;
  loan: number;
}

/** Running tallies for the current year (and the base for the month's history entry). */
export interface YearAcc {
  cured: number;
  died: number;
  gaveUp: number;
  sentHome: number;
  visitors: number;
  walkouts: number;
  income: number;
  expenses: number;
  /** Daily samples. */
  samples: number;
  waitingSum: number;
  moraleSum: number;
  dirtSum: number;
  repStart: number;
  moneyStart: number;
  /** This month's counters for the history entry. */
  mCured: number;
  mDied: number;
  mVisitors: number;
}

export interface Award {
  id: string;
  name: string;
  text: string;
  /** 'prize' or 'booby'. */
  kind: 'prize' | 'booby';
  /** Cash (negative for a fine) and reputation change that came with it. */
  cash: number;
  reputation: number;
}

export interface YearReport {
  /** 1-based year number. */
  year: number;
  cured: number;
  died: number;
  gaveUp: number;
  sentHome: number;
  visitors: number;
  walkouts: number;
  income: number;
  expenses: number;
  /** 0..1 */
  cureRate: number;
  /** Average number of patients waiting (in reception or queues) per daily sample. */
  avgWaiting: number;
  /** Average staff morale 0..1. */
  avgMorale: number;
  /** Average dirtiness 0..1. */
  avgDirt: number;
  repStart: number;
  repEnd: number;
  moneyEnd: number;
  awards: Award[];
}

// ---- special events -------------------------------------------------------------

export interface EmergencyOffer {
  illness: string;
  count: number;
  days: number;
  /** Bonus when every patient is cured in time. */
  bonus: number;
  /** Extra per patient cured in time. */
  perPatient: number;
  /** Tick at which an unanswered offer is declined for you. */
  expiresAt: number;
}

export type ActiveEvent =
  | {
      kind: 'emergency';
      illness: string;
      /** Patients that arrived, how many were cured in time so far, and how many have gone without being cured. */
      total: number;
      cured: number;
      left: number;
      /** Tick by which they must all be cured. */
      deadline: number;
      bonus: number;
      perPatient: number;
      /** Ids of the patients still around. */
      ids: number[];
    }
  | {
      kind: 'epidemic';
      /** seeding: waiting for an arriving patient to carry it; spreading: undetected; detected: waiting for the player's choice; declared: being cleared; coverUp: race against the inspector. */
      stage: 'seeding' | 'spreading' | 'detected' | 'declared' | 'coverUp';
      /** Stage deadline: seeding gives up, detected auto-covers-up, coverUp ends in inspection. */
      until: number;
      /** Patients that left the hospital while infected. */
      leftInfected: number;
      peak: number;
      /** Tick the event began. */
      since: number;
    }
  | {
      kind: 'inspection';
      stage: 'announced' | 'visiting';
      /** announced: tick the inspector arrives; visiting: tick the visit times out. */
      until: number;
      name: string;
      /** Id of the inspector entity while visiting (0 before). */
      personId: number;
    }
  | {
      kind: 'quake';
      stage: 'warning' | 'shaking';
      /** warning: tick the shaking starts; shaking: tick it stops. */
      until: number;
      intensity: number;
    };

export interface EventSched {
  /** No new event starts before this tick. */
  cooldownUntil: number;
  /** Event counters for the UI/debug: how many of each kind have started. */
  started: { emergency: number; epidemic: number; inspection: number; quake: number };
}
