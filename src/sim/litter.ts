import { clamp, notice } from './economy';
import { DIRS } from './grid';
import {
  BIN_DEF,
  BIN_RANGE,
  BIN_USE_P,
  DIRT_FULL,
  LITTER_MAX_AMOUNT,
  PEST_DENSITY,
  PEST_MAX,
  PEST_RADIUS,
  PEST_SPAWN_P,
  PEST_SPEED,
  PEST_STAY_RADIUS,
} from './tuning';
import type { LitterKind, Patient, Pest } from './types';
import type { World } from './world';

/** Is this tile a corridor tile litter may lie on (owned, unblocked, not inside a room)? */
export function litterTileOk(world: World, x: number, y: number): boolean {
  const g = world.grid;
  return g.inBounds(x, y) && g.owned[g.idx(x, y)] === 1 && g.blocked[g.idx(x, y)] === 0 && g.room[g.idx(x, y)] === 0;
}

/** Adds litter on a tile (corridor tiles only). A mess turns rubbish into a mess. Returns false if it could not lie there. */
export function addLitter(world: World, x: number, y: number, kind: LitterKind, amount = 1): boolean {
  if (!litterTileOk(world, x, y)) return false;
  const i = world.grid.idx(x, y);
  const cur = world.litter.get(i);
  if (cur) {
    cur.amount = Math.min(LITTER_MAX_AMOUNT, cur.amount + amount);
    if (kind === 'mess') cur.kind = 'mess';
  } else world.litter.set(i, { kind, amount: Math.min(LITTER_MAX_AMOUNT, amount) });
  return true;
}

/** One sweep of a tile: takes one off the pile, removing it when empty. */
export function sweepTile(world: World, tile: number): void {
  const l = world.litter.get(tile);
  if (!l) return;
  l.amount--;
  if (l.amount <= 0) world.litter.delete(tile);
}

/** Total litter on the floor. */
export function litterTotal(world: World): number {
  let n = 0;
  for (const l of world.litter.values()) n += l.amount;
  return n;
}

/** 0 (spotless) .. 1 (filthy). Dirt slows reputation gains. */
export function dirtiness(world: World): number {
  return world.litter.size === 0 ? 0 : clamp(litterTotal(world) / DIRT_FULL, 0, 1);
}

/** Litter on the patient's tile and its four neighbours. */
export function litterNear(world: World, x: number, y: number): number {
  if (world.litter.size === 0) return 0;
  const g = world.grid;
  let n = 0;
  const here = world.litter.get(g.idx(x, y));
  if (here) n += here.amount;
  for (const d of DIRS) {
    const nx = x + d.dx;
    const ny = y + d.dy;
    if (!g.inBounds(nx, ny)) continue;
    const l = world.litter.get(g.idx(nx, ny));
    if (l) n += l.amount;
  }
  return n;
}

/** Is there a litter bin within BIN_RANGE tiles? */
export function nearBin(world: World, x: number, y: number): boolean {
  for (const o of world.objects.values()) {
    if (o.def === BIN_DEF && Math.abs(o.x - x) + Math.abs(o.y - y) <= BIN_RANGE) return true;
  }
  return false;
}

/**
 * The patient is about to drop rubbish where they stand. With a bin close by they usually use it instead.
 * Returns true if litter was left.
 */
export function dropRubbish(world: World, p: Patient): boolean {
  if (!litterTileOk(world, p.x, p.y)) return false;
  if (nearBin(world, p.x, p.y) && world.rng.next() < BIN_USE_P) return false;
  return addLitter(world, p.x, p.y, 'rubbish');
}

// ---- pests --------------------------------------------------------------------------------------

function litterWithin(world: World, x: number, y: number, r: number): number {
  const g = world.grid;
  let n = 0;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > r) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (!g.inBounds(nx, ny)) continue;
      const l = world.litter.get(g.idx(nx, ny));
      if (l) n += l.amount;
    }
  }
  return n;
}

/** Does any litter lie within `r` tiles? */
function anyLitterWithin(world: World, x: number, y: number, r: number): boolean {
  return litterWithin(world, x, y, r) > 0;
}

function pickTarget(world: World, pest: Pest): void {
  const options: { x: number; y: number }[] = [];
  for (const d of DIRS) {
    const nx = pest.x + d.dx;
    const ny = pest.y + d.dy;
    if (litterTileOk(world, nx, ny)) options.push({ x: nx, y: ny });
  }
  // One in four moves is a pause.
  if (options.length === 0 || world.rng.next() < 0.25) {
    pest.tx = pest.x;
    pest.ty = pest.y;
    return;
  }
  const o = options[world.rng.int(options.length)];
  pest.tx = o.x;
  pest.ty = o.y;
}

function movePests(world: World): void {
  for (const pest of world.pests) {
    if (pest.tx === pest.x && pest.ty === pest.y) {
      // Pausing: a short beat, then pick somewhere to go.
      pest.progress += PEST_SPEED;
      if (pest.progress >= 1) {
        pest.progress = 0;
        pickTarget(world, pest);
      }
      continue;
    }
    pest.progress += PEST_SPEED;
    if (pest.progress >= 1) {
      pest.x = pest.tx;
      pest.y = pest.ty;
      pest.progress = 0;
      pickTarget(world, pest);
    }
  }
}

/** Is a pest within `range` tiles of this spot? */
export function pestNear(world: World, x: number, y: number, range: number): boolean {
  for (const p of world.pests) if (Math.abs(p.x - x) + Math.abs(p.y - y) <= range) return true;
  return false;
}

function spawnPests(world: World): void {
  if (world.litter.size === 0 || world.pests.length >= PEST_MAX) return;
  // The heaviest pile area draws them.
  let bestTile = -1;
  let bestN = 0;
  const g = world.grid;
  for (const tile of world.litter.keys()) {
    const n = litterWithin(world, tile % g.w, (tile / g.w) | 0, PEST_RADIUS);
    if (n > bestN || (n === bestN && bestTile >= 0 && tile < bestTile)) {
      bestN = n;
      bestTile = tile;
    }
  }
  if (bestTile < 0 || bestN < PEST_DENSITY) return;
  if (world.rng.next() >= PEST_SPAWN_P) return;
  const x = bestTile % g.w;
  const y = (bestTile / g.w) | 0;
  const pest: Pest = { id: world.nextPestId++, x, y, tx: x, ty: y, progress: 0, look: world.rng.int(1 << 16) };
  world.pests.push(pest);
  notice(world, 'pests', 'Pests are scurrying about. Keep the floors clean', 3000);
}

// ---- upkeep of the whole environment -----------------------------------------------------------------

/** Removes litter and pests from tiles that stopped being open corridor (a room or object was built over them). */
function purge(world: World): void {
  for (const tile of [...world.litter.keys()]) {
    const g = world.grid;
    if (!litterTileOk(world, tile % g.w, (tile / g.w) | 0)) world.litter.delete(tile);
  }
  if (world.pests.length > 0) {
    world.pests = world.pests.filter((p) => litterTileOk(world, p.x, p.y) && litterTileOk(world, p.tx, p.ty));
  }
}

/** Per tick: pests scurry. Every 20 ticks: purge bad tiles, pests come and go. */
export function stepEnvironment(world: World): void {
  if (world.envVersion !== world.grid.version) {
    world.envVersion = world.grid.version;
    purge(world);
  }
  if (world.pests.length > 0) movePests(world);
  if (world.tick % 20 !== 0) return;
  if (world.pests.length > 0) {
    world.pests = world.pests.filter((p) => anyLitterWithin(world, p.x, p.y, PEST_STAY_RADIUS));
  }
  spawnPests(world);
}
