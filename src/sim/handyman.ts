import { DIRS } from './grid';
import { clamp } from './economy';
import { condition, finishService, machineDefOf, strength } from './machines';
import { halt, moveToward } from './movement';
import { footprint, objRot, staffTileOf, useTile } from './objects';
import { fatigueRate, getStaff, tryRest, wander } from './staff';
import {
  JOB_CHECK,
  JOB_DIST,
  JOB_MAINTAIN,
  JOB_MESS,
  JOB_REPAIR,
  JOB_RETRY,
  JOB_SWEEP,
  MAINTAIN_BELOW,
  MAINTAIN_GAIN,
  MAINTAIN_TICKS,
  MAINT_STRENGTH_LOSS,
  MESS_SWEEP_TICKS,
  REPAIR_STRENGTH_LOSS,
  REPAIR_TICKS,
  PATROL_FATIGUE,
  SWEEP_TICKS,
} from './tuning';
import { sweepTile } from './litter';
import type { CommandResult, HandymanTask, Staff, WorldObject } from './types';
import type { World } from './world';

export function handymanPriorities(s: Staff): { repair: number; clean: number } {
  return s.priorities ? { repair: s.priorities.repair, clean: s.priorities.clean } : { repair: 1, clean: 1 };
}

export function setHandymanPriorities(world: World, staffId: number, repair: number, clean: number): CommandResult {
  const s = getStaff(world, staffId);
  if (!s) return { ok: false, reason: 'No such member of staff' };
  if (s.role !== 'handyman') return { ok: false, reason: 'Only handymen take priorities' };
  if (!Number.isFinite(repair) || !Number.isFinite(clean) || repair < 0 || clean < 0) return { ok: false, reason: 'Priorities must be numbers from 0 to 10' };
  s.priorities = { repair: clamp(repair, 0, 10), clean: clamp(clean, 0, 10) };
  return { ok: true };
}

/** Drops the job in hand, freeing any machine they were working on. */
export function releaseTask(world: World, s: Staff): void {
  const t = s.task;
  if (t && t.objectId) {
    const o = world.objects.get(t.objectId);
    if (o && o.fixing === s.id) o.fixing = 0;
  }
  s.task = undefined;
}

const keyOf = (t: { kind: string; objectId: number; tile: number }) => (t.kind === 'sweep' ? 't' + t.tile : 'o' + t.objectId);

/** A tile beside (or on the working spots of) a machine where a handyman can stand, or -1. */
export function serviceTile(world: World, o: WorldObject): number {
  const def = world.content.objects[o.def];
  if (!def) return -1;
  const g = world.grid;
  const ok = (x: number, y: number) => g.walkable(x, y) && g.roomAt(x, y) === o.roomId;
  const cand: { x: number; y: number }[] = [];
  const rot = objRot(o);
  const st = staffTileOf(def, o.x, o.y, rot);
  if (st) cand.push(st);
  const ut = useTile(def, o.x, o.y, rot);
  if (ut) cand.push(ut);
  for (const f of footprint(def, o.x, o.y, rot)) {
    for (const d of DIRS) cand.push({ x: f.x + d.dx, y: f.y + d.dy });
  }
  for (const c of cand) if (ok(c.x, c.y)) return g.idx(c.x, c.y);
  return -1;
}

/** Is a patient in the middle of a visit in the machine's room? */
function visitInProgress(world: World, o: WorldObject): boolean {
  const room = o.roomId ? world.rooms.get(o.roomId) : undefined;
  if (!room) return false;
  for (const id of room.occupants) {
    const p = world.getPerson(id);
    if (p && p.kind === 'patient' && p.phase === 'visit') return true;
  }
  return false;
}

/**
 * Chooses the most valuable job for an idle handyman: repair broken machines first, then maintain worn ones,
 * then sweep (messes before rubbish), each scaled by the handyman's weights and discounted by distance.
 */
export function pickTask(world: World, s: Staff): HandymanTask | null {
  const pr = handymanPriorities(s);
  const taken = new Set<string>();
  for (const q of world.people) if (q.kind === 'staff' && q.id !== s.id && q.task) taken.add(keyOf(q.task));
  const skip = s.skip && s.skip.until > world.tick ? s.skip.key : '';
  const g = world.grid;
  let best: HandymanTask | null = null;
  let bestScore = -Infinity;
  const consider = (task: HandymanTask, base: number, tx: number, ty: number) => {
    const key = keyOf(task);
    if (key === skip || taken.has(key)) return;
    const score = base - (Math.abs(tx - s.x) + Math.abs(ty - s.y)) * JOB_DIST;
    if (score > bestScore) {
      bestScore = score;
      best = task;
    }
  };
  if (pr.repair > 0) {
    for (const o of world.objects.values()) {
      const def = machineDefOf(world, o);
      if (!def || o.fixing) continue;
      const broken = !!o.broken;
      const worn = !broken && condition(o) < MAINTAIN_BELOW && strength(o) - condition(o) >= MAINTAIN_GAIN && o.userId === 0 && !visitInProgress(world, o);
      if (!broken && !worn) continue;
      const tile = serviceTile(world, o);
      if (tile < 0) continue;
      consider(
        { kind: broken ? 'repair' : 'maintain', objectId: o.id, tile, phase: 'walk', timer: 0 },
        (broken ? JOB_REPAIR : JOB_MAINTAIN) * pr.repair,
        tile % g.w,
        (tile / g.w) | 0,
      );
    }
  }
  if (pr.clean > 0) {
    for (const [tile, l] of world.litter) {
      consider({ kind: 'sweep', objectId: 0, tile, phase: 'walk', timer: 0 }, (l.kind === 'mess' ? JOB_MESS : JOB_SWEEP) * pr.clean + l.amount, tile % g.w, (tile / g.w) | 0);
    }
  }
  return best;
}

function dropTask(world: World, s: Staff, retry: boolean): void {
  if (retry && s.task) s.skip = { key: keyOf(s.task), until: world.tick + JOB_RETRY };
  releaseTask(world, s);
  s.state = 'idle';
  s.goal = -1;
  s.wait = 0;
  s.stuck = 0;
  halt(s);
}

function workTicks(world: World, s: Staff, base: number): number {
  void world;
  return Math.round(base * (1 + 0.5 * s.fatigue));
}

/** One tick of a handyman who is patrolling (idle), walking to a job (toWork) or doing it (working). */
export function stepHandyman(world: World, s: Staff): void {
  const g = world.grid;
  if (s.state === 'idle') {
    if (tryRest(world, s)) return;
    if ((world.tick + s.id) % JOB_CHECK === 0) {
      const t = pickTask(world, s);
      if (t) {
        s.task = t;
        s.state = 'toWork';
        s.goal = -1;
        s.wait = 0;
        s.stuck = 0;
        halt(s);
        return;
      }
    }
    s.fatigue = Math.min(1, s.fatigue + fatigueRate(world, s) * PATROL_FATIGUE);
    wander(world, s);
    return;
  }

  const t = s.task;
  if (!t) {
    // No job (it was dropped elsewhere): back to patrolling.
    s.state = 'idle';
    s.goal = -1;
    return;
  }
  // Is the job still there to do?
  let o: WorldObject | undefined;
  if (t.kind === 'sweep') {
    if (!world.litter.has(t.tile)) return dropTask(world, s, false);
  } else {
    o = world.objects.get(t.objectId);
    if (!o || !machineDefOf(world, o)) return dropTask(world, s, false);
    if (t.kind === 'repair' && !o.broken) return dropTask(world, s, false);
    if (t.kind === 'maintain' && o.broken) return dropTask(world, s, false);
    if (o.fixing && o.fixing !== s.id) return dropTask(world, s, false);
  }

  if (s.state === 'toWork') {
    const r = moveToward(world, s, t.tile);
    if (r === 'arrived') {
      if (o && t.kind === 'maintain' && (o.userId !== 0 || visitInProgress(world, o))) return dropTask(world, s, true);
      t.phase = 'work';
      if (o) {
        o.fixing = s.id;
        t.timer = workTicks(world, s, t.kind === 'repair' ? REPAIR_TICKS : MAINTAIN_TICKS);
      } else {
        const l = world.litter.get(t.tile)!;
        t.timer = workTicks(world, s, l.kind === 'mess' ? MESS_SWEEP_TICKS : SWEEP_TICKS);
      }
      s.state = 'working';
      halt(s);
    } else if ((s.stuck ?? 0) > 20) dropTask(world, s, true);
    return;
  }

  // working
  if (t.tile !== g.idx(s.x, s.y)) {
    t.phase = 'walk';
    s.state = 'toWork';
    if (o && o.fixing === s.id) o.fixing = 0;
    return;
  }
  s.fatigue = Math.min(1, s.fatigue + fatigueRate(world, s));
  s.anim = o ? 'operate' : 'scrub';
  s.animObject = o ? o.id : 0;
  if (--t.timer > 0) return;
  if (o) {
    finishService(world, o, t.kind === 'repair', t.kind === 'repair' ? REPAIR_STRENGTH_LOSS : MAINT_STRENGTH_LOSS);
    s.task = undefined;
  } else {
    sweepTile(world, t.tile);
    const l = world.litter.get(t.tile);
    if (l) {
      t.timer = workTicks(world, s, l.kind === 'mess' ? MESS_SWEEP_TICKS : SWEEP_TICKS);
      return;
    }
    s.task = undefined;
  }
  s.state = 'idle';
  s.goal = -1;
  s.wait = 0;
}
