import type { ObjectDef } from '../content/types';
import { clamp, notice, spend } from './economy';
import { MACHINE_MIN_FACTOR, MIN_STRENGTH, REPLACE_BELOW, WORN_BELOW } from './tuning';
import { machineWearMult } from './research';
import type { CommandResult, Room, WorldObject } from './types';
import { traitMul } from './work';
import type { World } from './world';

const OK: CommandResult = { ok: true };
const fail = (reason: string): CommandResult => ({ ok: false, reason });

export function machineDefOf(world: World, o: WorldObject): ObjectDef | undefined {
  const d = world.content.objects[o.def];
  return d && d.machine ? d : undefined;
}

/** Machine objects of a room, lowest id first; cached until the layout changes. */
export function roomMachines(world: World, roomId: number): WorldObject[] {
  let c = world.machineCache;
  if (!c || c.version !== world.grid.version) {
    c = { version: world.grid.version, byRoom: new Map() };
    for (const o of world.objects.values()) {
      if (!machineDefOf(world, o)) continue;
      const l = c.byRoom.get(o.roomId);
      if (l) l.push(o);
      else c.byRoom.set(o.roomId, [o]);
    }
    world.machineCache = c;
  }
  return c.byRoom.get(roomId) ?? [];
}

export function condition(o: WorldObject): number {
  return o.condition ?? 1;
}
export function strength(o: WorldObject): number {
  return o.strength ?? 1;
}

/** Is a handyman at work on it right now (and really there)? */
function beingFixed(world: World, o: WorldObject): boolean {
  if (!o.fixing) return false;
  const s = world.getPerson(o.fixing);
  return !!s && s.kind === 'staff' && !!s.task && s.task.objectId === o.id && s.task.phase === 'work';
}

/** Can the machine be used right now? */
export function machineUsable(world: World, o: WorldObject): boolean {
  return !o.broken && !beingFixed(world, o);
}

/** Does a broken machine or a handyman at work stop this room from operating? */
export function machineDown(world: World, room: Room): boolean {
  for (const o of roomMachines(world, room.id)) if (!machineUsable(world, o)) return true;
  return false;
}

/** Slowdown from wear: 1 while condition is at least WORN_BELOW, falling to MACHINE_MIN_FACTOR at 0. */
export function conditionFactor(cond: number): number {
  if (cond >= WORN_BELOW) return 1;
  return MACHINE_MIN_FACTOR + (1 - MACHINE_MIN_FACTOR) * (clamp(cond, 0, WORN_BELOW) / WORN_BELOW);
}

/** The room's effectiveness multiplier from its machines (the worst one counts). */
export function machineFactor(world: World, room: Room): number {
  let f = 1;
  for (const o of roomMachines(world, room.id)) f = Math.min(f, conditionFactor(condition(o)));
  return f;
}

function label(world: World, o: WorldObject): string {
  const def = world.content.objects[o.def];
  const room = o.roomId ? world.rooms.get(o.roomId) : undefined;
  const name = def?.name ?? o.def;
  return room ? 'The ' + name + ' in the ' + (world.content.rooms[room.def]?.name ?? room.def) : 'The ' + name;
}

/** Notice (rate limited) when a machine is weak enough that it ought to be replaced. */
export function checkWornOut(world: World, o: WorldObject): void {
  const def = machineDefOf(world, o);
  if (!def || def.replaceCost === undefined || strength(o) >= REPLACE_BELOW) return;
  notice(world, 'worn:' + o.id, label(world, o) + ' is worn out and should be replaced', 6000);
}

/** One use of a machine. At zero condition it breaks down. */
export function wearMachine(world: World, o: WorldObject, uses = 1): void {
  const def = machineDefOf(world, o);
  if (!def || o.broken) return;
  damageMachine(world, o, (uses * machineWearMult(world)) / Math.max(1, def.machine!.uses));
}

/** Takes `amount` (0..1) off a machine's condition; at zero it breaks down. Used by wear and by tremors. */
export function damageMachine(world: World, o: WorldObject, amount: number): void {
  const def = machineDefOf(world, o);
  if (!def || o.broken) return;
  const c = Math.max(0, condition(o) - amount);
  o.condition = c;
  if (o.strength === undefined) o.strength = 1;
  if (c <= 0) {
    o.condition = 0;
    o.broken = true;
    world.events.push({ type: 'machineBroke', objectId: o.id, x: o.x, y: o.y });
    notice(world, 'broke:' + o.id, label(world, o) + ' needs repair', 600);
  }
}

/** A finished visit wears every machine in the room. */
export function wearRoom(world: World, room: Room): void {
  let mult = 1;
  for (const id of room.staff) {
    const st = world.getPerson(id);
    if (st && st.kind === 'staff') mult = Math.max(mult, traitMul(st, 'wear'));
  }
  for (const o of roomMachines(world, room.id)) wearMachine(world, o, mult);
}

/** A handyman finished: restore the machine to its (reduced) strength. */
export function finishService(world: World, o: WorldObject, wasBroken: boolean, strengthLoss: number): void {
  o.strength = Math.max(MIN_STRENGTH, strength(o) - strengthLoss);
  o.condition = o.strength;
  o.broken = false;
  o.fixing = 0;
  if (wasBroken) world.events.push({ type: 'machineRepaired', objectId: o.id, x: o.x, y: o.y });
  checkWornOut(world, o);
}

export function replaceMachine(world: World, objectId: number): CommandResult {
  const o = world.objects.get(objectId);
  if (!o) return fail('No such object');
  const def = machineDefOf(world, o);
  if (!def) return fail('That is not a machine');
  if (def.replaceCost === undefined) return fail('That machine cannot be replaced');
  if (condition(o) >= 0.999 && strength(o) >= 0.999 && !o.broken) return fail('It is as good as new');
  if (world.money < def.replaceCost) return fail('Not enough money');
  o.condition = 1;
  o.strength = 1;
  o.broken = false;
  o.fixing = 0;
  spend(world, def.replaceCost);
  return OK;
}

/** Housekeeping: clear stale "being fixed" marks and nag about worn-out machines. */
export function stepMachines(world: World): void {
  for (const o of world.objects.values()) {
    if (o.fixing && !beingFixed(world, o)) o.fixing = 0;
    if (o.strength !== undefined && o.strength < REPLACE_BELOW) checkWornOut(world, o);
  }
}
