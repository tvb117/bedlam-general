import { findPath } from './pathfinding';
import type { Person } from './types';
import type { World } from './world';

export type MoveResult = 'arrived' | 'moving' | 'blocked';

/**
 * Advances `p` one tick towards tile `tile`, planning (or re-planning after a layout change) as
 * needed. Failed plans set a short cooldown in `p.wait` and count towards `p.stuck`.
 */
export function moveToward(world: World, p: Person, tile: number): MoveResult {
  const grid = world.grid;
  if (p.wait > 0) {
    p.wait--;
    return 'blocked';
  }
  const at = grid.idx(p.x, p.y);
  if (at === tile && p.path.length === 0) {
    p.goal = tile;
    p.progress = 0;
    p.pathVersion = grid.version;
    return 'arrived';
  }
  if (p.goal !== tile || p.pathVersion !== grid.version || p.path.length === 0) {
    const firstBefore = p.path.length > 0 ? p.path[0] : -1;
    const versionChanged = p.pathVersion !== grid.version;
    const path = tile < 0 ? null : findPath(grid, p.x, p.y, tile % grid.w, (tile / grid.w) | 0);
    p.pathVersion = grid.version;
    if (path === null) {
      p.goal = -1;
      p.path = [];
      p.progress = 0;
      p.wait = 20;
      p.stuck = (p.stuck ?? 0) + 1;
      return 'blocked';
    }
    p.stuck = 0;
    p.goal = tile;
    p.path = path;
    if (versionChanged || path.length === 0 || path[0] !== firstBefore) p.progress = 0;
    if (path.length === 0) return 'arrived';
  }
  p.progress += p.speed;
  if (p.progress >= 1) {
    const next = p.path.shift()!;
    p.x = next % grid.w;
    p.y = (next / grid.w) | 0;
    p.progress = p.path.length > 0 ? p.progress - 1 : 0;
    if (p.path.length === 0) return 'arrived';
  }
  return 'moving';
}

/** Stops a person where they are. */
export function halt(p: Person): void {
  p.path = [];
  p.goal = -1;
  p.progress = 0;
}
