import type { ObjectDef, Rot } from '../content/types';

/**
 * Rotation helpers shared by the sim and the renderer. Rot is the number of quarter turns clockwise seen from
 * above (x right, y down). A tile (tx, ty) of a w x h footprint at rot 0 lands, relative to the origin of the
 * rotated footprint (its top-left corner), at:
 *   rot 0: (tx, ty)          rot 1: (h-1-ty, tx)
 *   rot 2: (w-1-tx, h-1-ty)  rot 3: (ty, w-1-tx)
 * Offsets of use/staff tiles that lie outside the footprint rotate with the same formulas.
 * Facing: 0 = +x, 1 = +y, 2 = -x, 3 = -y.
 */

export interface TileXY {
  x: number;
  y: number;
}

export function normRot(rot: number | undefined): Rot {
  return ((((rot ?? 0) % 4) + 4) % 4) as Rot;
}

/** Width and height of the footprint after `rot` quarter turns. */
export function footprint(def: Pick<ObjectDef, 'w' | 'h'>, rot: Rot = 0): { w: number; h: number } {
  return rot % 2 === 0 ? { w: def.w, h: def.h } : { w: def.h, h: def.w };
}

/** Rotates a local offset (relative to the rot 0 origin) to an offset from the rotated origin. */
export function rotateOffset(def: Pick<ObjectDef, 'w' | 'h'>, dx: number, dy: number, rot: Rot = 0): { dx: number; dy: number } {
  switch (normRot(rot)) {
    case 1:
      return { dx: def.h - 1 - dy, dy: dx };
    case 2:
      return { dx: def.w - 1 - dx, dy: def.h - 1 - dy };
    case 3:
      return { dx: dy, dy: def.w - 1 - dx };
    default:
      return { dx, dy };
  }
}

/** Every tile of the footprint for an object with origin (x, y). */
export function footprintTiles(def: Pick<ObjectDef, 'w' | 'h'>, x: number, y: number, rot: Rot = 0): TileXY[] {
  const { w, h } = footprint(def, rot);
  const out: TileXY[] = [];
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) out.push({ x: x + dx, y: y + dy });
  return out;
}

export function useTileOf(def: ObjectDef, x: number, y: number, rot: Rot = 0): TileXY | null {
  if (!def.use) return null;
  const o = rotateOffset(def, def.use.dx, def.use.dy, rot);
  return { x: x + o.dx, y: y + o.dy };
}

export function staffTileOf(def: ObjectDef, x: number, y: number, rot: Rot = 0): TileXY | null {
  if (!def.staff) return null;
  const o = rotateOffset(def, def.staff.dx, def.staff.dy, rot);
  return { x: x + o.dx, y: y + o.dy };
}

const STEP: { dx: number; dy: number }[] = [
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: -1 },
];
export const FACING_DELTA = STEP;

/**
 * The way a person standing on the object's use ('use') or staff ('staff') tile faces to look at it.
 * Tiles inside the footprint (chairs, beds, stools) face `def.face` (default +y) turned by `rot`.
 * Tiles outside face the nearest footprint tile. Returns 1 if the object has no such tile.
 */
export function facingOf(def: ObjectDef, rot: Rot, kind: 'use' | 'staff'): Rot {
  const off = kind === 'use' ? def.use : def.staff;
  if (!off) return 1;
  const r = normRot(rot);
  const t = rotateOffset(def, off.dx, off.dy, r);
  const { w, h } = footprint(def, r);
  if (t.dx >= 0 && t.dy >= 0 && t.dx < w && t.dy < h) return ((((def.face ?? 1) + r) % 4) as Rot);
  const cx = Math.min(w - 1, Math.max(0, t.dx));
  const cy = Math.min(h - 1, Math.max(0, t.dy));
  const vx = cx - t.dx;
  const vy = cy - t.dy;
  if (Math.abs(vx) >= Math.abs(vy)) return (vx > 0 ? 0 : 2) as Rot;
  return (vy > 0 ? 1 : 3) as Rot;
}

/** Facing from tile (ax, ay) towards tile (bx, by), by the larger axis. */
export function facingTowards(ax: number, ay: number, bx: number, by: number): Rot {
  const vx = bx - ax;
  const vy = by - ay;
  if (vx === 0 && vy === 0) return 1;
  if (Math.abs(vx) >= Math.abs(vy)) return (vx > 0 ? 0 : 2) as Rot;
  return (vy > 0 ? 1 : 3) as Rot;
}

/** Everything an object occupies or needs free: footprint, use tile, staff tile. */
export function claimTilesOf(def: ObjectDef, x: number, y: number, rot: Rot = 0): TileXY[] {
  const out = footprintTiles(def, x, y, rot);
  const u = useTileOf(def, x, y, rot);
  const s = staffTileOf(def, x, y, rot);
  if (u && !out.some((t) => t.x === u.x && t.y === u.y)) out.push(u);
  if (s && !out.some((t) => t.x === s.x && t.y === s.y)) out.push(s);
  return out;
}
