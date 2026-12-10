import { clamp, notice, spend } from './economy';
import { roomEff, roomInPlace } from './staff';
import {
  BUDGET_GAIN,
  BUDGET_MAX,
  BUDGET_SCALE,
  CURE_CAP,
  CURE_POINTS,
  CURE_STEP,
  MACHINE_LEVEL_MAX,
  MACHINE_POINTS,
  MACHINE_POINTS_GROWTH,
  MACHINE_WEAR_STEP,
  RECENT_DECAY,
  RESEARCH_RATE,
  UNLOCK_BASE,
  UNLOCK_COST_SHARE,
} from './tuning';
import type { CommandResult, ResearchState, Room } from './types';
import type { World } from './world';

const OK: CommandResult = { ok: true };
const fail = (reason: string): CommandResult => ({ ok: false, reason });

export function newResearch(): ResearchState {
  return {
    weights: { unlock: 0.5, cures: 0.3, machines: 0.2 },
    budget: 0,
    target: null,
    progress: { unlock: 0, cures: 0, machines: 0 },
    unlocked: [],
    cureBonus: {},
    cureTarget: null,
    machineLevel: 0,
    recent: {},
    points: 0,
  };
}

/** A room that has to be researched and has not been yet. */
export function isLocked(world: World, roomId: string): boolean {
  const r = world.level.research;
  return !!r && r.includes(roomId) && !world.research.unlocked.includes(roomId);
}

/** Rooms still waiting to be researched, in level order. */
export function lockedRooms(world: World): string[] {
  return (world.level.research ?? []).filter((id) => world.level.rooms.includes(id) && !world.research.unlocked.includes(id));
}

/** Does this room (a def id) do research? */
export function isResearchDef(world: World, defId: string): boolean {
  return !!world.content.rooms[defId]?.staff?.some((s) => s.skill === 'researcher');
}

export function researchRooms(world: World): Room[] {
  const out: Room[] = [];
  for (const r of world.rooms.values()) if (isResearchDef(world, r.def)) out.push(r);
  return out;
}

/** The room that is being researched right now: the chosen target if valid, else the first locked room. */
export function currentTarget(world: World): string | null {
  const t = world.research.target;
  if (t && isLocked(world, t) && world.level.rooms.includes(t)) return t;
  return lockedRooms(world)[0] ?? null;
}

export function unlockCost(world: World, roomId: string): number {
  return UNLOCK_BASE + (world.content.rooms[roomId]?.cost ?? 0) * UNLOCK_COST_SHARE;
}

export function budgetMult(budget: number): number {
  return 1 + BUDGET_GAIN * (1 - Math.exp(-Math.max(0, budget) / BUDGET_SCALE));
}

export function machineWearMult(world: World): number {
  return 1 - MACHINE_WEAR_STEP * world.research.machineLevel;
}

export function cureBonus(world: World, illness: string): number {
  return world.research.cureBonus[illness] ?? 0;
}

/** Count a treated patient towards "recently treated" (picks which cure gets researched). */
export function noteTreated(world: World, illness: string): void {
  const r = world.research.recent;
  r[illness] = (r[illness] ?? 0) + 1;
}

// ---- commands ---------------------------------------------------------------------

export function setResearch(world: World, unlock: number, cures: number, machines: number): CommandResult {
  for (const v of [unlock, cures, machines]) if (!Number.isFinite(v) || v < 0 || v > 1e6) return fail('Weights must be numbers of zero or more');
  const sum = unlock + cures + machines;
  world.research.weights = sum > 0 ? { unlock: unlock / sum, cures: cures / sum, machines: machines / sum } : { unlock: 0, cures: 0, machines: 0 };
  return OK;
}

export function setResearchTarget(world: World, roomId: string): CommandResult {
  if (!world.content.rooms[roomId] || !world.level.rooms.includes(roomId)) return fail('No such room');
  if (!(world.level.research ?? []).includes(roomId)) return fail('That room needs no research');
  if (world.research.unlocked.includes(roomId)) return fail('Already researched');
  world.research.target = roomId;
  return OK;
}

export function setResearchBudget(world: World, amount: number): CommandResult {
  if (!Number.isFinite(amount) || amount < 0) return fail('The budget must be zero or more');
  if (amount > BUDGET_MAX) return fail('The budget cannot be more than $' + BUDGET_MAX);
  world.research.budget = Math.round(amount);
  return OK;
}

// ---- per tick ------------------------------------------------------------------------

/** Points per tick from the labs that are staffed and in place right now. */
export function researchRate(world: World): number {
  let rate = 0;
  for (const r of researchRooms(world)) {
    if (!roomInPlace(world, r)) continue;
    rate += RESEARCH_RATE * (0.3 + 0.9 * roomEff(world, r));
  }
  return rate * budgetMult(world.research.budget);
}

function cureCandidates(world: World): string[] {
  const out: string[] = [];
  for (const id of world.level.illnesses) {
    const ill = world.content.illnesses[id];
    if (ill && ill.frequency > 0 && cureBonus(world, id) < CURE_CAP - 1e-9) out.push(id);
  }
  return out;
}

/** The illness the cure effort works on: most often treated recently, then most frequent, then level order. */
function pickCureTarget(world: World): string | null {
  let best: string | null = null;
  let bestScore = -1;
  for (const id of cureCandidates(world)) {
    const score = (world.research.recent[id] ?? 0) * 1000 + world.content.illnesses[id].frequency;
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

function addPoints(world: World, pts: number): void {
  const R = world.research;
  R.points += pts;
  const active: ('unlock' | 'cures' | 'machines')[] = [];
  if (currentTarget(world)) active.push('unlock');
  if (cureCandidates(world).length > 0) active.push('cures');
  if (R.machineLevel < MACHINE_LEVEL_MAX) active.push('machines');
  if (active.length === 0) return;
  let total = 0;
  for (const a of active) total += R.weights[a];
  for (const a of active) {
    const share = total > 0 ? R.weights[a] / total : 1 / active.length;
    if (share <= 0) continue;
    const p = pts * share;
    if (a === 'unlock') progressUnlock(world, p);
    else if (a === 'cures') progressCures(world, p);
    else progressMachines(world, p);
  }
}

function progressUnlock(world: World, pts: number): void {
  const R = world.research;
  R.progress.unlock += pts / unlockCost(world, currentTarget(world) ?? '');
  for (let guard = 0; guard < 5 && R.progress.unlock >= 1; guard++) {
    const id = currentTarget(world);
    if (!id) {
      R.progress.unlock = 0;
      break;
    }
    R.progress.unlock -= 1;
    R.unlocked.push(id);
    R.target = null;
    const name = world.content.rooms[id]?.name ?? id;
    const text = 'Research complete: you can now build the ' + name;
    world.events.push({ type: 'researchComplete', what: 'room', roomId: id, text });
    notice(world, 'research:' + id, text, 0);
    if (!currentTarget(world)) R.progress.unlock = 0;
    else R.progress.unlock = Math.min(R.progress.unlock, 0.999);
  }
}

function progressCures(world: World, pts: number): void {
  const R = world.research;
  if (!R.cureTarget || cureBonus(world, R.cureTarget) >= CURE_CAP - 1e-9) R.cureTarget = pickCureTarget(world);
  R.progress.cures += pts / CURE_POINTS;
  for (let guard = 0; guard < 5 && R.progress.cures >= 1; guard++) {
    const id = R.cureTarget;
    R.progress.cures -= 1;
    if (!id) {
      R.progress.cures = 0;
      break;
    }
    const level = Math.round((cureBonus(world, id) + CURE_STEP) / CURE_STEP);
    R.cureBonus[id] = Math.min(CURE_CAP, Math.round((cureBonus(world, id) + CURE_STEP) * 1000) / 1000);
    const name = world.content.illnesses[id]?.name ?? id;
    const text = 'Research complete: cures for ' + name + ' work better now';
    world.events.push({ type: 'researchComplete', what: 'cure', illness: id, level, text });
    notice(world, 'research:cure:' + id + ':' + level, text, 0);
    R.cureTarget = pickCureTarget(world);
    if (!R.cureTarget) R.progress.cures = 0;
  }
}

function progressMachines(world: World, pts: number): void {
  const R = world.research;
  R.progress.machines += pts / (MACHINE_POINTS * (1 + MACHINE_POINTS_GROWTH * R.machineLevel));
  for (let guard = 0; guard < 5 && R.progress.machines >= 1 && R.machineLevel < MACHINE_LEVEL_MAX; guard++) {
    R.progress.machines -= 1 / 1; // consume the full step; leftovers carry into the next
    R.machineLevel++;
    const text = 'Research complete: machines last longer (level ' + R.machineLevel + ')';
    world.events.push({ type: 'researchComplete', what: 'machines', level: R.machineLevel, text });
    notice(world, 'research:machines:' + R.machineLevel, text, 0);
    // Carry-over is relative to the old cost; renormalise for the next level's cost.
    R.progress.machines *= (MACHINE_POINTS * (1 + MACHINE_POINTS_GROWTH * (R.machineLevel - 1))) / (MACHINE_POINTS * (1 + MACHINE_POINTS_GROWTH * R.machineLevel));
  }
  if (R.machineLevel >= MACHINE_LEVEL_MAX) R.progress.machines = 0;
}

export function stepResearch(world: World): void {
  const rate = researchRate(world);
  if (rate > 0) addPoints(world, rate);
  const R = world.research;
  R.progress.unlock = clamp(R.progress.unlock, 0, 1);
  R.progress.cures = clamp(R.progress.cures, 0, 1);
  R.progress.machines = clamp(R.progress.machines, 0, 1);
}

/** Monthly: the budget is paid while a lab stands, and the "recent" counts fade. */
export function researchMonthEnd(world: World): void {
  const R = world.research;
  if (R.budget > 0 && researchRooms(world).length > 0) spend(world, R.budget);
  for (const k of Object.keys(R.recent)) {
    R.recent[k] *= RECENT_DECAY;
    if (R.recent[k] < 0.05) delete R.recent[k];
    else R.recent[k] = Math.round(R.recent[k] * 1000) / 1000;
  }
}
