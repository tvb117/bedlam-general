/** Tuning constants for patient needs, warmth, litter, pests and machine wear. Rates are per tick (100 ticks = 1 day). */

// ---- temperature ------------------------------------------------------------------------------
/** Site temperature when LevelDef.ambient is missing. */
export const DEFAULT_AMBIENT = 0.5;
/** Patients are comfortable between these temperatures. */
export const COMFY_LO = 0.4;
export const COMFY_HI = 0.7;
/** A radiator adds this much to its own tile, falling off linearly to nothing at RADIATOR_RADIUS tiles of walking distance. */
export const RADIATOR_HEAT = 0.28;
export const RADIATOR_RADIUS = 6;
/** Share of the gap between felt warmth and tile temperature closed each tick. */
export const WARMTH_FOLLOW = 0.02;
/** Happiness loss multiplier while comfortable. */
export const COMFY_FACTOR = 0.9;
/** Extra happiness lost per tick per unit of deviation outside the comfort band. */
export const TEMP_DRAIN = 0.00025;
/** Staff fatigue rises by this many times the deviation more (1 + k * deviation) when too cold or hot. */
export const STAFF_TEMP_FATIGUE = 2;

// ---- thirst and bladder -----------------------------------------------------------------------
export const THIRST_UP = 0.00035;
export const THIRST_SEEK = 0.55;
export const THIRST_INIT = 0.3;
/** Happiness lost per tick at thirst 1, growing linearly from 0 at THIRST_DRAIN_FROM. */
export const THIRST_DRAIN = 0.00012;
export const THIRST_DRAIN_FROM = 0.5;
export const BLADDER_UP = 0.00014;
export const BLADDER_SEEK = 0.6;
export const BLADDER_INIT = 0.25;
export const BLADDER_DRAIN = 0.00016;
export const BLADDER_DRAIN_FROM = 0.6;
/** Needs that found no way to be met drain this many times faster. */
export const NEED_FAIL_MULT = 1.6;
/** Bladder at which an accident happens. */
export const BLADDER_ACCIDENT = 1;
export const ACCIDENT_HAPPINESS = 0.1;
export const ACCIDENT_RESET = 0.2;

export const DRINK_PRICE = 18;
export const DRINK_TICKS = 30;
/** Bladder gained by a drink. */
export const DRINK_BLADDER = 0.1;
export const WASH_TICKS = 30;
/** Ticks waiting for a busy machine before giving up the errand. */
export const MACHINE_PATIENCE = 200;
/** Ticks before a failed search is repeated. */
export const NEED_RETRY = 200;
/** How often (ticks) a patient looks at their needs. */
export const NEED_CHECK = 10;
/** A patient who leaves their queue place for an errand and is back within this many ticks of leaving gets their old place back. */
/** Patients below this health do not leave their place for a drink or the toilet. */
export const SICK_STAYS = 0.55;
export const ERRAND_GRACE = 1500;
/** An errand not finished after this long is abandoned. */
export const ERRAND_MAX = 2800;
export const RESTROOM_DEF = 'restroom';
export const DRINKS_DEF = 'drinks_machine';
export const BIN_DEF = 'litter_bin';
export const RADIATOR_DEF = 'radiator';

// ---- litter and pests -------------------------------------------------------------------------
/** Chance per tick a walking or waiting patient drops rubbish (rolled every NEED_CHECK ticks). */
export const LITTER_P = 0.0001;
/** Chance a drink leaves a cup behind. */
export const CUP_P = 0.5;
/** A bin within this many tiles takes the rubbish instead, with this probability. */
export const BIN_RANGE = 4;
export const BIN_USE_P = 0.85;
/** Chance per tick a very sick patient (health below 0.5) leaves a mess. */
export const SICK_MESS_P = 0.00004;
export const LITTER_MAX_AMOUNT = 3;
/** Happiness lost per tick per unit of litter on or next to the patient's tile. */
export const LITTER_DRAIN = 0.00002;
/** Total litter amount at which the hospital counts as filthy (dirtiness 1). */
export const DIRT_FULL = 40;
/** Reputation gains are multiplied by 1 - DIRT_REP * dirtiness. */
export const DIRT_REP = 0.35;
export const SWEEP_TICKS = 40;
export const MESS_SWEEP_TICKS = 70;

export const PEST_RADIUS = 3;
/** Litter amount within PEST_RADIUS of a pile that draws pests. */
export const PEST_DENSITY = 6;
export const PEST_SPAWN_P = 0.2;
export const PEST_MAX = 6;
export const PEST_SPEED = 0.12;
export const PEST_SIGHT_RANGE = 2;
export const PEST_SIGHT_COOLDOWN = 300;
export const PEST_SIGHT_COST = 0.04;
/** A pest vanishes when no litter lies within this many tiles. */
export const PEST_STAY_RADIUS = 5;

// ---- machines and handymen --------------------------------------------------------------------
/** Below this condition machines get slower and less effective (factor falls from 1 to MACHINE_MIN_FACTOR at 0). */
export const WORN_BELOW = 0.5;
export const MACHINE_MIN_FACTOR = 0.6;
/** Handymen service machines below this condition... */
export const MAINTAIN_BELOW = 0.45;
/** ...if that would gain at least this much condition. */
export const MAINTAIN_GAIN = 0.2;
export const REPAIR_TICKS = 140;
export const MAINTAIN_TICKS = 90;
/** Strength lost by a repair after a breakdown / by routine maintenance. */
export const REPAIR_STRENGTH_LOSS = 0.1;
export const MAINT_STRENGTH_LOSS = 0.03;
export const MIN_STRENGTH = 0.2;
/** Notice that a machine should be replaced once strength is below this. */
export const REPLACE_BELOW = 0.5;
/** Job scores: base value times the player's weight, minus distance * JOB_DIST. */
export const JOB_REPAIR = 100;
export const JOB_MAINTAIN = 40;
export const JOB_SWEEP = 20;
export const JOB_MESS = 28;
export const JOB_DIST = 0.25;
export const JOB_CHECK = 10;
export const JOB_RETRY = 400;
/** Handyman fatigue per tick while patrolling, as a share of FATIGUE_UP. */
export const PATROL_FATIGUE = 0.3;

// ---- research -----------------------------------------------------------------------------------
/** Research points per tick from one lab with a researcher of "efficiency 1" (see researchRate). */
export const RESEARCH_RATE = 0.8;
/** Points to unlock a room: base plus this share of its build cost. */
export const UNLOCK_BASE = 250;
export const UNLOCK_COST_SHARE = 0.03;
/** Points per +CURE_STEP of cure chance for one illness, and the largest total bonus per illness. */
export const CURE_POINTS = 220;
export const CURE_STEP = 0.04;
export const CURE_CAP = 0.16;
/** Points for a machine durability level: base * (1 + MACHINE_POINTS_GROWTH * current level). */
export const MACHINE_POINTS = 260;
export const MACHINE_POINTS_GROWTH = 0.4;
export const MACHINE_LEVEL_MAX = 5;
/** Each machine level cuts machine wear by this much (1 - step * level). */
export const MACHINE_WEAR_STEP = 0.08;
/** Budget speed multiplier: 1 + BUDGET_GAIN * (1 - exp(-budget / BUDGET_SCALE)). Diminishing returns. */
export const BUDGET_GAIN = 0.8;
export const BUDGET_SCALE = 3000;
export const BUDGET_MAX = 20000;
/** Monthly decay of the "recently treated" counts used to choose the cure target. */
export const RECENT_DECAY = 0.5;

// ---- staff growth and training ------------------------------------------------------------------
/** Ability gained per completed visit (or reception serve) and the ceiling work alone can reach. */
export const WORK_GROWTH = 0.0004;
export const WORK_ABILITY_CAP = 0.8;
/** Training: ability per tick at teacher ability 1 (scaled by 0.4 + 0.8 * teacher ability), and its ceiling. */
export const TRAIN_ABILITY_RATE = 0.00012;
export const TRAIN_ABILITY_CAP = 0.98;
/** Training: skill progress per tick (also scaled by the teacher), 1 = learned. */
export const TRAIN_SKILL_RATE = 0.00022;

// ---- morale and pay -----------------------------------------------------------------------------
export const MORALE_START = 0.75;
export const MORALE_EVERY = 20;
export const MORALE_FOLLOW = 0.08;
export const MORALE_BASE = 0.8;
export const MORALE_FATIGUE = 0.35;
export const MORALE_COLD = 0.5;
export const MORALE_DIRT = 0.25;
/** Workload: patients waiting for the room beyond this many cost morale each, up to the cap. */
export const MORALE_QUEUE_FREE = 3;
export const MORALE_QUEUE_COST = 0.03;
export const MORALE_QUEUE_CAP = 0.18;
/** Pay below this share of the fair salary costs morale (1 - ratio from here), capped. */
export const MORALE_PAY_OK = 0.85;
export const MORALE_PAY_COST = 1.0;
export const MORALE_PAY_CAP = 0.3;
/** Morale below this slows work: factor = LOW_FACTOR_BASE + LOW_FACTOR_SLOPE * morale. */
export const MORALE_SLOW_BELOW = 0.5;
export const LOW_FACTOR_BASE = 0.6;
export const LOW_FACTOR_SLOPE = 0.8;
/** Raise demands: morale under RAISE_BELOW for RAISE_SUSTAIN ticks asks for more pay. */
export const RAISE_BELOW = 0.32;
export const RAISE_SUSTAIN = 3000;
export const RAISE_COOLDOWN = 9000;
export const RAISE_DEADLINE = 1500;
/** A pending demand lapses if morale climbs back above this. */
export const RAISE_FORGIVE = 0.55;
export const BONUS_COST = 250;
export const BONUS_MORALE = 0.25;
export const BONUS_COOLDOWN = 1500;
export const RAISE_MORALE = 0.3;
export const SALARY_MIN = 100;
export const SALARY_MAX = 20000;
/** Tidy staff: chance per check (every 20 ticks) to sweep litter on or beside their tile. */
export const TIDY_P = 0.1;

/** Illnesses whose treatment room is still locked behind research arrive at this share of their normal frequency. */
export const LOCKED_ARRIVAL_SHARE = 0.35;

// ---- reputation ---------------------------------------------------------------------------------
export const REP_MAX = 1000;
/** Gain multiplier at zero reputation is REP_GAIN_SLOPE; it falls quadratically to 0 at REP_MAX (1 at 500 when the slope is 4). */
export const REP_GAIN_SLOPE = 4;

// ---- loans and year end -------------------------------------------------------------------------
export const LOAN_STEP = 5000;
export const LOAN_CAP_DEFAULT = 50000;
/** Monthly interest on the outstanding loan. */
export const LOAN_RATE = 0.012;
export const HISTORY_MAX = 240;
export const TICKS_PER_YEAR_MONTHS = 12;

// ---- special events -----------------------------------------------------------------------------
/** Scheduler: checked once a day; no event before this tick, and this long after one ends. */
export const EVENT_FIRST = 12000;
export const EVENT_COOLDOWN = 1000;
/** Daily chance of each kind at multiplier 1. */
export const EVENT_P_EMERGENCY = 0.02;
export const EVENT_P_EPIDEMIC = 0.012;
export const EVENT_P_INSPECTION = 0.016;
export const EVENT_P_QUAKE = 0.012;

export const EMERGENCY_OFFER_TICKS = 600;
export const EMERGENCY_MIN = 3;
export const EMERGENCY_SPREAD = 4;
/** Days allowed: base + per patient. */
export const EMERGENCY_DAYS_BASE = 8;
export const EMERGENCY_DAYS_EACH = 3;
/** Per-patient bonus as a share of the illness fee, and the all-cured bonus as a share of count * fee. */
export const EMERGENCY_EACH_SHARE = 0.5;
export const EMERGENCY_ALL_SHARE = 0.8;
export const EMERGENCY_ALL_REP = 30;
export const EMERGENCY_LEFT_REP = -4;
export const EMERGENCY_DECLINE_REP = -2;
export const EMERGENCY_IGNORE_REP = -6;

export const EPI_MIN_PATIENTS = 6;
/** Ticks the seeding stage waits for an arrival before giving up. */
export const EPI_SEED_WAIT = 1500;
export const EPI_CHECK = 10;
/** Tiles (Manhattan) within which waiting patients expose each other. */
export const EPI_RANGE = 2;
export const EPI_EXPOSURE = 200;
export const EPI_SPREAD_P = 0.5;
export const EPI_DETECT = 3;
export const EPI_DECIDE_TICKS = 600;
export const EPI_FINE = 2500;
export const EPI_DECLARE_REP = -12;
export const EPI_CLEAR_TICKS = 600;
export const EPI_COVER_TICKS = 3000;
export const EPI_LEFT_MAX = 3;
export const EPI_PAYOUT_BASE = 2500;
export const EPI_PAYOUT_EACH = 250;
export const EPI_WIN_REP = 12;
export const EPI_FAIL_FINE = 7000;
export const EPI_FAIL_REP = -40;
export const VACCINE_COST = 60;
export const VACCINE_TICKS = 60;

export const INSPECT_NOTICE = 100;
export const INSPECT_STOPS = 7;
export const INSPECT_LOOK = 50;
export const INSPECT_VISIT_MAX = 1800;
export const INSPECT_GOOD = 0.72;
export const INSPECT_BAD = 0.45;
export const INSPECT_GRANT = 3500;
export const INSPECT_GOOD_REP = 20;
export const INSPECT_BAD_REP = -25;
export const INSPECT_DEATH_COST = 0.15;

export const QUAKE_WARN_TICKS = 300;
export const QUAKE_SHAKE_TICKS = 60;
export const QUAKE_MIN = 0.25;
export const QUAKE_SPREAD = 0.5;
/** Condition lost by a machine at intensity 1 and condition 1; worn machines lose up to (1 + QUAKE_WORN) times more. */
export const QUAKE_DAMAGE = 0.2;
export const QUAKE_WORN = 1;

/** Ticks in a day and in a month (same as World's TICKS_PER_DAY and DAYS_PER_MONTH * TICKS_PER_DAY). */
export const DAY_TICKS = 100;
export const MONTH_TICKS = 3000;

// ---- room editing ---------------------------------------------------------------------------------
/** Flat fee for resizing, moving or re-dooring a room: this share of the room's build cost, at least EDIT_ROOM_MIN_FEE. */
export const EDIT_ROOM_FEE_SHARE = 0.1;
export const EDIT_ROOM_MIN_FEE = 100;
/** Each tile of floor added costs this share of the room's per-tile build price (def.cost / (minW * minH)). Shrinking refunds nothing. */
export const EDIT_TILE_SHARE = 0.5;

// ---- prestige and decoration ------------------------------------------------------------------------
/** Space: extra floor beyond the minimum, as a share of the minimum area, gives PRESTIGE_SPACE_MAX * (1 - exp(-extra / PRESTIGE_SPACE_SCALE)). */
export const PRESTIGE_SPACE_MAX = 2;
export const PRESTIGE_SPACE_SCALE = 0.6;
/** Decoration: the sum of decor values inside gives PRESTIGE_DECOR_MAX * (1 - exp(-sum / PRESTIGE_DECOR_SCALE)). */
export const PRESTIGE_DECOR_MAX = 3;
export const PRESTIGE_DECOR_SCALE = 5;
/** Upkeep penalties: dirtiness (0..1) times this, and a broken machine in the room. */
export const PRESTIGE_DIRT = 1;
export const PRESTIGE_BROKEN = 0.7;
export const PRESTIGE_MAX = 5;
/** Prestige is recomputed at most this often (ticks) for the dirt part. */
export const PRESTIGE_CACHE_TICKS = 20;
/** Staff morale target: + this per point of prestige above PRESTIGE_MORALE_FROM... */
export const PRESTIGE_MORALE = 0.03;
export const PRESTIGE_MORALE_FROM = 1;
/** ...and - this per point below it, but only after PRESTIGE_GRACE ticks (bare rooms are fine in the first months). */
export const PRESTIGE_MORALE_LOSS = 0;
export const PRESTIGE_GRACE = 6000;
/** Happiness a patient gains on finishing a visit, per point of prestige. */
export const PRESTIGE_PATIENT_MOOD = 0.012;
/** Reputation gained from a cure is multiplied by PRESTIGE_REP_BASE + PRESTIGE_REP_SLOPE * score (0.95 at 0, 1.15 at 5). */
export const PRESTIGE_REP_BASE = 1.0;
export const PRESTIGE_REP_SLOPE = 0.03;
/** Inspector: score bonus = PRESTIGE_INSPECT * clamp(average prestige / PRESTIGE_INSPECT_FULL, 0, 1). */
export const PRESTIGE_INSPECT = 0.07;
export const PRESTIGE_INSPECT_FULL = 3;
/** Lounge prestige: fatigue recovery is faster by this share per point. Restroom prestige: visits are shorter by this share per point. */
export const PRESTIGE_REST = 0.05;
export const PRESTIGE_RELIEF = 0.04;

/** Corridor decoration (plant, fish tank, sculpture, noticeboard): people waiting within this many tiles lose happiness more slowly. */
export const CALM_RADIUS = 4;
/** Slowdown = CALM_MAX * (1 - exp(-weight / CALM_SCALE)), where weight sums decor * (1 - distance / (CALM_RADIUS + 1)). */
export const CALM_MAX = 0.28;
export const CALM_SCALE = 2.2;
/** Magazine rack: seated patients within MAG_RADIUS tiles lose happiness this much more slowly (stacking with diminishing returns, capped). */
export const MAG_DEF = 'magazine_rack';
export const MAG_RADIUS = 2;
export const MAG_CALM = 0.3;
export const MAG_CALM_CAP = 0.5;
/** Fire extinguisher: machines within EXT_RADIUS tiles take EXT_FACTOR times the tremor damage per extinguisher, never below EXT_MIN. */
export const EXT_DEF = 'fire_extinguisher';
export const EXT_RADIUS = 7;
export const EXT_FACTOR = 0.7;
export const EXT_MIN = 0.35;

// ---- pay expectations -----------------------------------------------------------------------------
/** Game year in ticks. */
export const YEAR_TICKS = 36000;
/** Expected pay grows by this share per year served (on top of ability), up to SENIORITY_CAP. */
export const SENIORITY_PER_YEAR = 0.05;
export const SENIORITY_CAP = 0.35;
/** A member of staff asks for a raise once their expected pay exceeds their salary by RAISE_GAP + a personal 0..RAISE_GAP_SPREAD, and at least RAISE_MIN_SINCE ticks after hire or the last demand. */
export const RAISE_GAP = 0.1;
export const RAISE_GAP_SPREAD = 0.07;
export const RAISE_MIN_SINCE = 12000;
/** Morale lost for good measure: a refusal (or ignoring a demand) adds this to `grudge`, which eats into the morale target and fades by RAISE_GRUDGE_DECAY per morale step. */
export const RAISE_GRUDGE = 0.4;
export const RAISE_GRUDGE_CAP = 0.6;
export const RAISE_GRUDGE_DECAY = 0.0025;
/** Immediate morale drop on a refusal. */
export const RAISE_REFUSE_MORALE = 0.2;
/** A refused demand is dropped after this many ticks; the same person asks again no sooner than RAISE_REASK later. */
export const RAISE_STAY = 600;
export const RAISE_REASK = 4500;
/** Refusals older than this are forgotten. */
export const RAISE_FORGET = 36000;

// ---- routines (phase 6) -----------------------------------------------------------------------
/** An occupied routine room that cannot carry on (no staff, broken machine) keeps its patients this long before sending them back. */
export const ROUTINE_GRACE = 300;
/** Price share refunded when an optional extra is sold. */
export const EXTRA_REFUND = 0.5;
