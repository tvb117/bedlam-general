import type { DoctorSkill, StaffRole } from '../content/types';
import { DIRS, sideDelta } from './grid';
import { notice } from './economy';
import { releaseTask, stepHandyman } from './handyman';
import { discomfort, heatAt } from './heat';
import { machineDown, machineFactor } from './machines';
import { halt, moveToward } from './movement';
import { claimMap, objRot, staffTileOf } from './objects';
import { facingOf } from './furniture';
import { hasRoutine, routineRoom } from './routine';
import { releaseTraining, stepStudent } from './training';
import { stepVaccinator } from './epidemic';
import { MORALE_START, PRESTIGE_REST, STAFF_TEMP_FATIGUE } from './tuning';
import { traitMul, workFactor } from './work';
import { prestigeScore } from './prestige';
import type { Room, Staff, StaffCandidate, WorldObject } from './types';
import type { World } from './world';

export const REST_AT = 0.75;
export const REST_DONE = 0.1;
export const FATIGUE_UP = 0.0003;
export const FATIGUE_DOWN = 0.002;
const LOUNGE_SOFA = 'sofa';

export function getStaff(world: World, id: number): Staff | undefined {
  if (id === 0) return undefined;
  const p = world.getPerson(id);
  return p && p.kind === 'staff' ? p : undefined;
}

/** Objects in a room that patients use (desk, bed, ...), lowest id first. */
export function roomStations(world: World, room: Room): WorldObject[] {
  const out: WorldObject[] = [];
  for (const o of world.objects.values()) {
    if (o.roomId === room.id && world.content.objects[o.def]?.use) out.push(o);
  }
  return out;
}

/** Objects in a room with a spot for staff to stand, lowest id first. */
export function roomSpots(world: World, room: Room): WorldObject[] {
  const out: WorldObject[] = [];
  for (const o of world.objects.values()) {
    if (o.roomId === room.id && world.content.objects[o.def]?.staff) out.push(o);
  }
  return out;
}

/** The tile just inside the door. */
export function frontTile(world: World, room: Room): number {
  const { dx, dy } = sideDelta(room.door.side);
  const x = room.door.x - dx;
  const y = room.door.y - dy;
  const inside = x >= room.x && x < room.x + room.w && y >= room.y && y < room.y + room.h;
  return inside ? world.grid.idx(x, y) : world.grid.idx(room.door.x, room.door.y);
}

/** Where a member of staff should stand to work, or -1 if they have no post. */
export function staffTarget(world: World, s: Staff): number {
  if (s.objectId) {
    const o = world.objects.get(s.objectId);
    const def = o ? world.content.objects[o.def] : undefined;
    const t = o && def ? staffTileOf(def, o.x, o.y, objRot(o!)) : null;
    return t ? world.grid.idx(t.x, t.y) : -1;
  }
  if (s.roomId) {
    const room = world.rooms.get(s.roomId);
    if (!room) return -1;
    const k = matchedSlot(world, room, s.id);
    if (hasRoutine(world.content.rooms[room.def])) {
      const p = postTile(world, room, k < 0 ? 0 : k);
      if (p >= 0) return p;
    }
    const tiles = roomStaffTiles(world, room);
    if (k >= 0 && k < tiles.length) return tiles[k];
    return frontTile(world, room);
  }
  return -1;
}

/** Where a member of staff of a routine room waits for the first patient: the staff tile of the first object of their idle loop. */
function postTile(world: World, room: Room, slot: number): number {
  const def = world.content.rooms[room.def];
  const steps = (def.idle ?? def.routine ?? []).filter((st) => st.actor === 'staff' && (st.slot ?? 0) === slot && st.at);
  const grid = world.grid;
  for (const st of steps) {
    let best = -1;
    let bestD = Infinity;
    const front = frontTile(world, room);
    for (const o of world.objects.values()) {
      if (o.roomId !== room.id || o.def !== st.at) continue;
      const od = world.content.objects[o.def];
      const t = od ? staffTileOf(od, o.x, o.y, objRot(o)) : null;
      if (!t) continue;
      const i = grid.idx(t.x, t.y);
      const d = Math.abs(t.x - (front % grid.w)) + Math.abs(t.y - ((front / grid.w) | 0));
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) return best;
  }
  return -1;
}

export function staffInPlace(world: World, s: Staff): boolean {
  if (s.state !== 'working') return false;
  if (s.roomId && !s.objectId) {
    const room = world.rooms.get(s.roomId);
    if (room && routineRoom(world, room)) return world.grid.roomAt(s.x, s.y) === room.id;
  }
  const t = staffTarget(world, s);
  return t >= 0 && t === world.grid.idx(s.x, s.y);
}

export function hasFreeSofa(world: World): boolean {
  for (const o of world.objects.values()) if (o.def === LOUNGE_SOFA && o.roomId !== 0 && o.userId === 0 && !world.rooms.get(o.roomId)?.unfinished) return true;
  return false;
}

export function wantsRest(world: World, s: Staff): boolean {
  return s.fatigue >= REST_AT && hasFreeSofa(world);
}

interface Need {
  role: StaffRole;
  skill?: DoctorSkill;
}

/** Assigned staff of a room, in room.staff order. */
function assignedStaff(world: World, room: Room): Staff[] {
  const out: Staff[] = [];
  for (const id of room.staff) {
    const s = getStaff(world, id);
    if (s) out.push(s);
  }
  return out;
}

function canFill(s: Staff, r: Need): boolean {
  return s.role === r.role && (!r.skill || s.skills.includes(r.skill));
}

/**
 * Matches assigned staff to the room's requirement slots (maximum matching, skilled slots first so a
 * surgeon is never wasted on a plain post). Returns, per requirement slot, the staff id or 0.
 */
export function matchSlots(world: World, room: Room): number[] {
  const req = world.content.rooms[room.def]?.staff ?? [];
  const staff = assignedStaff(world, room);
  const order = req.map((_, i) => i).sort((a, b) => (req[a].skill ? 0 : 1) - (req[b].skill ? 0 : 1) || a - b);
  const slotOf = new Array<number>(staff.length).fill(-1); // staff index -> slot
  const holder = new Array<number>(req.length).fill(-1); // slot -> staff index
  const tryFill = (slot: number, seen: Set<number>): boolean => {
    for (let k = 0; k < staff.length; k++) {
      if (seen.has(k) || !canFill(staff[k], req[slot])) continue;
      seen.add(k);
      if (slotOf[k] < 0 || tryFill(slotOf[k], seen)) {
        slotOf[k] = slot;
        holder[slot] = k;
        return true;
      }
    }
    return false;
  };
  for (const slot of order) tryFill(slot, new Set());
  return holder.map((k) => (k >= 0 ? staff[k].id : 0));
}

/** Index of the requirement slot this staff member fills in the room, or -1. */
function matchedSlot(world: World, room: Room, staffId: number): number {
  return matchSlots(world, room).indexOf(staffId);
}

/**
 * Distinct standing tiles for the room's staff, one per requirement slot: the staff tiles of the room's
 * objects first, then free reachable tiles nearest to them. Cached per grid version.
 */
export function roomStaffTiles(world: World, room: Room): number[] {
  const key = 'staff:' + room.id;
  const c = world.slotCache.get(key);
  if (c && c.version === world.grid.version) return c.tiles;
  const grid = world.grid;
  const need = world.content.rooms[room.def]?.staff?.length ?? 0;
  const tiles: number[] = [];
  for (const o of roomSpots(world, room)) {
    const t = staffTileOf(world.content.objects[o.def], o.x, o.y, objRot(o))!;
    if (!grid.inBounds(t.x, t.y)) continue;
    const i = grid.idx(t.x, t.y);
    if (!tiles.includes(i)) tiles.push(i);
  }
  if (tiles.length < need) {
    const claims = claimMap(world);
    const front = frontTile(world, room);
    const doorTile = grid.idx(room.door.x, room.door.y);
    const dist = new Map<number, number>([[front, 0]]);
    const queue = [front];
    for (let h = 0; h < queue.length; h++) {
      const t = queue[h];
      const tx = t % grid.w;
      const ty = (t / grid.w) | 0;
      for (const d of DIRS) {
        const nx = tx + d.dx;
        const ny = ty + d.dy;
        if (!grid.inBounds(nx, ny) || grid.roomAt(nx, ny) !== room.id || !grid.walkable(nx, ny)) continue;
        const n = grid.idx(nx, ny);
        if (dist.has(n)) continue;
        dist.set(n, dist.get(t)! + 1);
        queue.push(n);
      }
    }
    const anchors = tiles.length > 0 ? [...tiles] : [front];
    const near = (i: number) => {
      let best = Infinity;
      for (const a of anchors) {
        best = Math.min(best, Math.abs((a % grid.w) - (i % grid.w)) + Math.abs(((a / grid.w) | 0) - ((i / grid.w) | 0)));
      }
      return best;
    };
    const extra = queue
      .filter((i) => i !== front && i !== doorTile && !claims.has(i) && !tiles.includes(i))
      .sort((a, b) => near(a) - near(b) || a - b);
    for (const i of extra) {
      if (tiles.length >= need) break;
      tiles.push(i);
    }
  }
  world.slotCache.set(key, { version: grid.version, tiles });
  return tiles;
}

/** Staff requirements of a room that no assigned member of staff covers. */
export function unmatchedNeeds(world: World, room: Room): Need[] {
  const req = world.content.rooms[room.def]?.staff ?? [];
  const holders = matchSlots(world, room);
  const out: Need[] = [];
  for (let i = 0; i < req.length; i++) if (holders[i] === 0) out.push({ role: req[i].role, skill: req[i].skill });
  return out;
}

export function roomStaffed(world: World, room: Room): boolean {
  if (room.unfinished) return false;
  return unmatchedNeeds(world, room).length === 0;
}

/** Everyone the room needs is at their post. */
export function roomInPlace(world: World, room: Room): boolean {
  if (!roomStaffed(world, room) || machineDown(world, room)) return false;
  for (const id of room.staff) {
    const s = getStaff(world, id);
    if (!s || !staffInPlace(world, s)) return false;
  }
  return true;
}

/** Ready for another patient: staff in place and nobody about to go on a break. */
export function roomCanAdmit(world: World, room: Room): boolean {
  if (!roomInPlace(world, room)) return false;
  for (const id of room.staff) {
    const s = getStaff(world, id);
    if (s && wantsRest(world, s)) return false;
  }
  return true;
}

/** 0..1 effectiveness of the room's staff right now. */
export function roomEff(world: World, room: Room): number {
  let sum = 0;
  let n = 0;
  for (const s of assignedStaff(world, room)) {
    sum += s.ability * (1 - 0.35 * s.fatigue) * workFactor(world, s);
    n++;
  }
  return (n === 0 ? 0.5 : sum / n) * machineFactor(world, room);
}

/** Can the desk register a new patient right now? */
export function deskCanServe(world: World, desk: WorldObject): boolean {
  const s = getStaff(world, desk.staffId);
  return !!s && staffInPlace(world, s) && !wantsRest(world, s);
}

/** Is the receptionist at the desk? */
export function deskInPlace(world: World, desk: WorldObject): boolean {
  const s = getStaff(world, desk.staffId);
  return !!s && staffInPlace(world, s);
}

/** A desk someone is assigned to and who is not off on a break. */
export function deskManned(world: World, desk: WorldObject): boolean {
  const s = getStaff(world, desk.staffId);
  return !!s && s.state !== 'resting' && s.state !== 'toRest' && !s.leaving;
}

// ---- assignment ---------------------------------------------------------------

export function releaseRest(world: World, s: Staff): void {
  if (s.restObjectId) {
    const sofa = world.objects.get(s.restObjectId);
    if (sofa && sofa.userId === s.id) sofa.userId = 0;
  }
  s.restObjectId = 0;
}

/** Takes the member of staff off whatever they were assigned to. */
export function unassign(world: World, s: Staff): void {
  if (s.roomId) {
    const room = world.rooms.get(s.roomId);
    if (room) room.staff = room.staff.filter((id) => id !== s.id);
    s.roomId = 0;
  }
  if (s.objectId) {
    const o = world.objects.get(s.objectId);
    if (o && o.staffId === s.id) o.staffId = 0;
    s.objectId = 0;
  }
  for (const o of world.objects.values()) if (o.roomId !== 0 && o.staffId === s.id) o.staffId = 0;
  s.servingId = 0;
  s.idleRun = undefined;
  s.anim = undefined;
  s.animObject = undefined;
  releaseRest(world, s);
  if (s.task) releaseTask(world, s);
  if (s.trainRoom) releaseTraining(world, s);
  s.vaccinate = undefined;
  if (s.state !== 'idle') {
    s.state = 'idle';
    halt(s);
  }
  s.stuck = 0;
}

interface Post {
  kind: 'room' | 'desk';
  id: number;
  role: StaffRole;
  skill?: DoctorSkill;
  tile: number;
  label: string;
}

function gatherPosts(world: World): Post[] {
  const posts: Post[] = [];
  const grid = world.grid;
  for (const room of world.rooms.values()) {
    room.staff = room.staff.filter((id) => getStaff(world, id) !== undefined);
    if (room.unfinished) continue;
    const def = world.content.rooms[room.def];
    for (const n of unmatchedNeeds(world, room)) {
      posts.push({ kind: 'room', id: room.id, role: n.role, skill: n.skill, tile: frontTile(world, room), label: def.name });
    }
  }
  for (const o of world.objects.values()) {
    const def = world.content.objects[o.def];
    if (o.roomId !== 0 || !def || !def.mannedBy) continue;
    if (o.staffId !== 0 && !getStaff(world, o.staffId)) o.staffId = 0;
    if (o.staffId !== 0) continue;
    const t = staffTileOf(def, o.x, o.y, objRot(o));
    posts.push({ kind: 'desk', id: o.id, role: def.mannedBy, tile: t ? grid.idx(t.x, t.y) : grid.idx(o.x, o.y), label: def.name });
  }
  return posts;
}

function placeStaff(world: World, p: Staff, post: Post): void {
  p.state = 'toWork';
  p.stuck = 0;
  if (post.kind === 'room') {
    p.roomId = post.id;
    world.rooms.get(post.id)!.staff.push(p.id);
  } else {
    p.objectId = post.id;
    world.objects.get(post.id)!.staffId = p.id;
  }
}

function postLabel(post: Post): string {
  return (post.skill ?? post.role) + ' for the ' + post.label;
}

/**
 * A skilled doctor working a plain post is moved off it when a post needing their skill is open and no
 * idle doctor can fill it. Only done between patients (nobody inside their room). The vacated plain post
 * is re-filled by the normal pass if another doctor is idle. Returns true if anyone was moved.
 */
function freeSkilledFromPlainPosts(world: World, posts: Post[]): boolean {
  let moved = false;
  for (const post of posts) {
    if (post.kind !== 'room' || !post.skill || post.role !== 'doctor') continue;
    const skill = post.skill;
    const idleAble = world.people.some(
      (p) =>
        p.kind === 'staff' && p.state === 'idle' && !p.leaving && p.roomId === 0 && p.objectId === 0 && p.role === 'doctor' && p.skills.includes(skill),
    );
    if (idleAble) continue;
    for (const p of world.people) {
      if (p.kind !== 'staff' || p.leaving || p.role !== 'doctor' || !p.skills.includes(skill) || p.roomId === 0) continue;
      const room = world.rooms.get(p.roomId);
      if (!room || room.occupants.length > 0 || room.id === post.id) continue;
      const req = world.content.rooms[room.def]?.staff ?? [];
      const slot = matchSlots(world, room).indexOf(p.id);
      if (slot < 0 || req[slot].skill) continue; // not on a plain post
      unassign(world, p);
      moved = true;
      break;
    }
  }
  return moved;
}

/**
 * Sends idle staff to unstaffed posts and warns about posts nobody can fill. Posts that need a skill are
 * filled first (preferring the least-skilled able person, nearest on ties); remaining posts then take
 * anyone of the right role, so skilled doctors never sit idle while a plain post is empty, and plain
 * doctors are preferred for plain posts.
 */
export function assignStaff(world: World): void {
  let posts = gatherPosts(world);
  if (posts.length === 0) return;
  if (freeSkilledFromPlainPosts(world, posts)) posts = gatherPosts(world);
  const grid = world.grid;
  const idle: Staff[] = [];
  for (const p of world.people) {
    if (p.kind === 'staff' && p.state === 'idle' && !p.leaving && p.roomId === 0 && p.objectId === 0) idle.push(p);
  }
  const dist = (post: Post, p: Staff) => Math.abs((post.tile % grid.w) - p.x) + Math.abs(((post.tile / grid.w) | 0) - p.y);
  const left: Post[] = [];
  const fill = (post: Post, skilledPass: boolean): boolean => {
    let best = -1;
    let bestKey: [number, number, number] = [Infinity, Infinity, Infinity];
    for (let i = 0; i < idle.length; i++) {
      const p = idle[i];
      if (p.role !== post.role) continue;
      if (post.skill && !p.skills.includes(post.skill)) continue;
      const key: [number, number, number] = [skilledPass ? 0 : p.skills.length, dist(post, p), p.id];
      if (key[0] < bestKey[0] || (key[0] === bestKey[0] && (key[1] < bestKey[1] || (key[1] === bestKey[1] && key[2] < bestKey[2])))) {
        bestKey = key;
        best = i;
      }
    }
    if (best < 0) return false;
    placeStaff(world, idle.splice(best, 1)[0], post);
    return true;
  };
  for (const post of posts) if (post.skill && !fill(post, true)) left.push(post);
  for (const post of posts) if (!post.skill && !fill(post, false)) left.push(post);
  for (const post of left) {
    notice(world, 'post:' + post.kind + post.id + ':' + (post.skill ?? post.role), 'No ' + postLabel(post));
  }
}

// ---- hiring ------------------------------------------------------------------

export function createStaff(world: World, c: StaffCandidate): Staff {
  const e = world.level.entrance;
  return {
    id: world.nextPersonId++,
    kind: 'staff',
    x: e.x,
    y: e.y,
    path: [],
    progress: 0,
    speed: 0.08 + world.rng.next() * 0.02,
    goal: -1,
    pathVersion: world.grid.version,
    wait: 0,
    look: c.look,
    stuck: 0,
    role: c.role,
    name: c.name,
    ability: c.ability,
    skills: [...c.skills],
    salary: c.salary,
    fatigue: 0,
    state: 'idle',
    roomId: 0,
    objectId: 0,
    restObjectId: 0,
    leaving: false,
    morale: MORALE_START,
    hiredAt: world.tick,
    traits: c.traits ? [...c.traits] : [],
  };
}

// ---- behaviour ---------------------------------------------------------------

export function randomCorridorTile(world: World): number {
  const grid = world.grid;
  for (let tries = 0; tries < 30; tries++) {
    const i = world.rng.int(grid.w * grid.h);
    if (grid.owned[i] === 1 && grid.blocked[i] === 0 && grid.room[i] === 0) return i;
  }
  return -1;
}

function canRestNow(world: World, s: Staff): boolean {
  if (s.roomId) {
    const room = world.rooms.get(s.roomId);
    return !room || room.occupants.length === 0;
  }
  if (s.objectId) {
    for (const p of world.people) {
      if (p.kind === 'patient' && p.phase === 'serve' && p.objectId === s.objectId) return false;
    }
  }
  return true;
}

function nearestFreeSofa(world: World, s: Staff): WorldObject | null {
  let best: WorldObject | null = null;
  let bestD = Infinity;
  for (const o of world.objects.values()) {
    if (o.def !== LOUNGE_SOFA || o.roomId === 0 || o.userId !== 0 || world.rooms.get(o.roomId)?.unfinished) continue;
    const d = Math.abs(o.x - s.x) + Math.abs(o.y - s.y);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

function afterRest(s: Staff): void {
  s.state = s.roomId || s.objectId ? 'toWork' : 'idle';
  s.stuck = 0;
}

/** Fatigue gained per tick of work: faster when the tile they stand on is too cold or too hot. */
export function fatigueRate(world: World, s: Staff): number {
  return FATIGUE_UP * (1 + STAFF_TEMP_FATIGUE * discomfort(heatAt(world, s.x, s.y))) * traitMul(s, 'fatigue');
}

/** Starts a break if one is due and a sofa is free. */
export function tryRest(world: World, s: Staff): boolean {
  if (!wantsRest(world, s) || !canRestNow(world, s)) return false;
  const sofa = nearestFreeSofa(world, s);
  if (!sofa) return false;
  sofa.userId = s.id;
  s.restObjectId = sofa.id;
  s.state = 'toRest';
  s.stuck = 0;
  return true;
}

/** Patrol: stroll between random corridor tiles with pauses. */
export function wander(world: World, s: Staff): void {
  if (s.wait > 0) {
    s.wait--;
    return;
  }
  if (s.goal < 0) {
    const t = randomCorridorTile(world);
    if (t < 0) {
      s.wait = 40;
      return;
    }
    s.goal = t;
    s.stuck = 0;
  }
  const r = moveToward(world, s, s.goal);
  if (r === 'arrived') {
    s.goal = -1;
    s.wait = 40 + world.rng.int(120);
  }
}

/** One tick of staff behaviour. Staff that leave the hospital are added to `remove`. */
export function stepStaff(world: World, s: Staff, remove: Set<number>): void {
  const grid = world.grid;
  if (s.leaving) {
    const e = world.level.entrance;
    const r = moveToward(world, s, grid.idx(e.x, e.y));
    if (r === 'arrived' || (s.stuck ?? 0) > 60) remove.add(s.id);
    return;
  }
  if (s.trainRoom) {
    stepStudent(world, s);
    return;
  }
  if (s.vaccinate) {
    stepVaccinator(world, s);
    return;
  }
  if (s.role === 'handyman' && (s.state === 'idle' || s.state === 'toWork' || s.state === 'working')) {
    stepHandyman(world, s);
    return;
  }
  switch (s.state) {
    case 'idle': {
      wander(world, s);
      return;
    }
    case 'toWork': {
      const t = staffTarget(world, s);
      if (t < 0) {
        unassign(world, s);
        return;
      }
      const r = moveToward(world, s, t);
      if (r === 'arrived') s.state = 'working';
      else if ((s.stuck ?? 0) > 30) unassign(world, s);
      return;
    }
    case 'working': {
      const t = staffTarget(world, s);
      if (t < 0) {
        unassign(world, s);
        return;
      }
      const inRoutine = !!s.roomId && !s.objectId && routineRoom(world, world.rooms.get(s.roomId)!);
      if (inRoutine) {
        if (world.grid.roomAt(s.x, s.y) !== s.roomId) {
          s.state = 'toWork';
          return;
        }
      } else if (t !== grid.idx(s.x, s.y)) {
        s.state = 'toWork';
        return;
      }
      if (s.objectId) {
        const desk = world.objects.get(s.objectId);
        if (desk) {
          let serving = false;
          for (const q of world.people) if (q.kind === 'patient' && q.phase === 'serve' && q.objectId === desk.id) serving = true;
          s.anim = serving ? 'type' : 'sit';
          s.animObject = desk.id;
          s.facing = facingOf(world.content.objects[desk.def], objRot(desk), 'staff');
        }
      }
      s.fatigue = Math.min(1, s.fatigue + fatigueRate(world, s));
      tryRest(world, s);
      return;
    }
    case 'toRest': {
      const sofa = s.restObjectId ? world.objects.get(s.restObjectId) : undefined;
      if (!sofa || sofa.userId !== s.id) {
        s.restObjectId = 0;
        afterRest(s);
        return;
      }
      const r = moveToward(world, s, grid.idx(sofa.x, sofa.y));
      if (r === 'arrived') s.state = 'resting';
      else if ((s.stuck ?? 0) > 30) {
        releaseRest(world, s);
        afterRest(s);
      }
      return;
    }
    case 'resting': {
      const sofa = s.restObjectId ? world.objects.get(s.restObjectId) : undefined;
      if (!sofa || sofa.userId !== s.id) {
        s.restObjectId = 0;
        afterRest(s);
        return;
      }
      s.anim = 'rest';
      s.animObject = sofa.id;
      s.facing = facingOf(world.content.objects[sofa.def], objRot(sofa), 'use');
      s.fatigue = Math.max(0, s.fatigue - FATIGUE_DOWN * (1 + PRESTIGE_REST * prestigeScore(world, sofa.roomId)));
      if (s.fatigue <= REST_DONE) {
        releaseRest(world, s);
        afterRest(s);
      }
      return;
    }
  }
}
