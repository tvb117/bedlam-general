import type { Side } from '../sim/grid';

/** Content contracts. All game content (rooms, illnesses, levels) is plain data matching these shapes. */

export type RoomCategory = 'diagnosis' | 'treatment' | 'clinic' | 'facility';
export type StaffRole = 'doctor' | 'nurse' | 'handyman' | 'receptionist';
export type TraitId =
  | 'iron_legs'
  | 'low_battery'
  | 'brisk'
  | 'dawdler'
  | 'sunny'
  | 'grumpy'
  | 'tidy'
  | 'quick_study'
  | 'butterfingers'
  | 'frugal'
  | 'night_owl'
  | 'steady'
  | 'perfectionist';

/** A personality quirk of a member of staff. Effects are multipliers (1 = no effect) or small additive amounts (0 = none). */
export interface TraitDef {
  id: TraitId;
  name: string;
  description: string;
  /** Traits with the same group never appear together. */
  group: string;
  /** Multiplier on fatigue gained while working. */
  fatigue?: number;
  /** Multiplier on work speed (visit length and cure effectiveness scale with it). */
  speed?: number;
  /** Added to the happiness (0..1) of every patient this person finishes treating. */
  patientMood?: number;
  /** Never leaves litter and now and then sweeps a bit up. */
  tidy?: boolean;
  /** Multiplier on ability and skill gained from work and training. */
  learn?: number;
  /** Multiplier on the wear their rooms' machines take per visit. */
  wear?: number;
  /** Multiplier on the salary asked (and expected). */
  salary?: number;
  /** Speed multipliers for the first / second half of each day (days are 100 ticks). */
  morning?: number;
  afternoon?: number;
  /** Added to the morale target. */
  morale?: number;
  /** Added to the chance a cure works. */
  cure?: number;
}

export type DoctorSkill = 'surgeon' | 'psychiatrist' | 'researcher';

export interface RoomDef {
  id: string;
  name: string;
  category: RoomCategory;
  minW: number;
  minH: number;
  cost: number;
  /** Floor colour used by the renderer. */
  floor: string;
  /** Staff needed for the room to operate. Empty for unstaffed rooms. */
  staff?: { role: StaffRole; skill?: DoctorSkill }[];
  /**
   * Furniture of the room. `count` is how many the room REQUIRES before it can open; `max` (default = count)
   * is how many the player may place, so max > count means optional extras. The player places each item
   * (phase 6); auto-furnish lays out the required ones.
   */
  objects: { def: string; count: number; max?: number }[];
  /**
   * Phase 6: what happens during one patient visit, step by step. The visit lasts as long as the steps and
   * the walking between objects take, so the layout matters. Rooms without a routine fall back to visitTicks.
   */
  routine?: RoutineStep[];
  /** Phase 6: what a member of staff does here while no patient is inside (looped). */
  idle?: RoutineStep[];
  /** How many patients can be inside at once. */
  capacity: number;
  /** Ticks one patient visit takes with an average member of staff. */
  visitTicks: number;
  /** Charged per visit for diagnosis rooms. Cures charge the illness fee instead. */
  fee: number;
}

/** Quarter turns clockwise seen from above. Footprint and the use/staff offsets rotate with it. */
export type Rot = 0 | 1 | 2 | 3;

/** Every animation the renderer can play for a person. Fixed list: add here first, then in the renderer. */
export type AnimId =
  | 'stand' | 'sit' | 'talk' | 'listen' | 'write' | 'type' | 'read' | 'rummage' | 'examine' | 'operate'
  | 'lie' | 'wash' | 'scrub' | 'dispense' | 'mix' | 'inject' | 'lecture' | 'rest' | 'wait';

/** One step of a room routine. */
export interface RoutineStep {
  actor: 'staff' | 'patient';
  /** For staff: index into RoomDef.staff (default 0). */
  slot?: number;
  /**
   * Object def to go to first: staff walk to its staff tile, patients to its use tile, and face the object.
   * With several such objects in the room the nearest free one is used. Omitted = stay where you are.
   */
  at?: string;
  anim: AnimId;
  /** Base duration in ticks once in place, before staff speed is applied. */
  ticks: number;
  /** True: starts together with the following step instead of before it (doctor talks while patient listens). */
  with?: boolean;
}

/** Furniture and equipment. Footprints are w along x and h along y at rot 0. */
export interface ObjectDef {
  id: string;
  name: string;
  w: number;
  h: number;
  cost: number;
  /** True if people cannot walk through its footprint. */
  blocks: boolean;
  /** Can the player place it in corridors? */
  corridor: boolean;
  /** Direction (at rot 0, see Rot) a person standing on a use/staff tile INSIDE the footprint (chairs, beds, stools) faces. Default 1 (+y). */
  face?: Rot;
  /** Tile, relative to the origin, where a patient stands or sits to use it. Must be walkable. */
  use?: { dx: number; dy: number };
  /** Tile, relative to the origin, where the member of staff stands. */
  staff?: { dx: number; dy: number };
  /** Role that mans this object when it stands in a corridor (reception desk). */
  mannedBy?: StaffRole;
  /**
   * Machines wear out: each use (a finished visit in its room, a drink sold) takes 1/uses off its condition.
   * At zero it breaks down until a handyman repairs it.
   */
  machine?: { uses: number };
  /** Price of a replacement machine (the `replaceMachine` command). Machines without it cannot be replaced. */
  replaceCost?: number;
  /** Running cost charged at the end of every month while it stands (radiators). */
  upkeep?: number;
  /** Can the player place it inside rooms (on a free floor tile, never blocking the door or a use/staff tile)? */
  inRoom?: boolean;
  /** Decoration value: raises the prestige of the room it stands in, or cheers people waiting near it in a corridor. */
  decor?: number;
  /** One-line player-facing description of what it does, e.g. "Keeps waiting patients patient". */
  effect?: string;
  /** Placeholder look for the renderer: base colour and height in pixels. */
  color: string;
  height: number;
}

export interface IllnessDef {
  id: string;
  name: string;
  description: string;
  /** Room ids that can contribute to the diagnosis, in the order patients try them. */
  diagnosis: string[];
  /** Room id that cures it. */
  cure: string;
  fee: number;
  /** 0..1, how fast an untreated patient's health drops. */
  severity: number;
  /** 0..1, how hard it is to diagnose. Harder illnesses need more diagnosis visits. */
  difficulty: number;
  /** Relative chance of a new patient having it. */
  frequency: number;
}

export interface PlotDef {
  /** 1..255 */
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  price: number;
  owned: boolean;
}

export type GoalKind = 'money' | 'reputation' | 'cured' | 'curePercent' | 'hospitalValue';

/**
 * The level is won when every goal reaches `target` (one star). The player may keep playing:
 * two stars when every goal reaches its `star2`, three when every goal reaches its `star3`.
 */
export interface GoalDef {
  kind: GoalKind;
  target: number;
  star2: number;
  star3: number;
}

/** The level is lost as soon as any of these is crossed. */
export interface LoseDef {
  /** Lost if money falls below this (a negative number: the overdraft limit). */
  minMoney: number;
  /** Lost if reputation falls below this. */
  minReputation?: number;
  /** Lost if this many patients have died. */
  maxDeaths?: number;
}

export interface LevelDef {
  id: string;
  name: string;
  width: number;
  height: number;
  plots: PlotDef[];
  /** Tile inside an owned plot whose `side` edge is the front door. */
  entrance: { x: number; y: number; side: Side };
  startMoney: number;
  goals: GoalDef[];
  lose: LoseDef;
  /** Shown before the level starts: a couple of sentences of scene-setting and advice. */
  briefing: string;
  /** RoomDef ids the player may build here. */
  rooms: string[];
  /** IllnessDef ids that turn up here. Every one must be diagnosable and curable with `rooms`. */
  illnesses: string[];
  /** Multiplier on how often patients arrive, 1 = normal. */
  arrivalRate: number;
  /**
   * Temperature of the site with no radiators, 0..1 (0 freezing, 0.5 mild and the default, 1 scorching).
   * Patients are comfortable between 0.4 and 0.7.
   */
  ambient?: number;
  /**
   * Room ids from `rooms` that are NOT buildable at the start and must be researched first (Research Laboratory).
   * Missing means everything in `rooms` is available from the start.
   */
  research?: string[];
  /** Largest total loan the player may have, in steps of 5,000. Default 50,000. */
  loanCap?: number;
  /**
   * Frequency multipliers for special events (0 = never, 1 = normal). Missing means no special events at all
   * (tests, trial wing); the campaign sets it from level 3 on.
   */
  events?: { emergencies?: number; epidemics?: number; inspections?: number; quakes?: number };
}

/** All content the simulation needs, passed to the World so tests can supply their own. */
export interface Content {
  rooms: Record<string, RoomDef>;
  objects: Record<string, ObjectDef>;
  illnesses: Record<string, IllnessDef>;
}
