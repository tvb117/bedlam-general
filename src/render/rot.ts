import type { ObjectDef, Rot } from '../content/types';

/**
 * ALL rotation maths of the UI and renderer lives in this file. The sim agent exports its own helpers
 * (footprint / useTileOf / staffTileOf); the integrator can swap the bodies here for those, the rest of the UI only calls this module.
 *
 * Convention (must match the sim): rot is quarter turns clockwise seen from above. A piece at rot 0 has its footprint def.w x def.h
 * and is drawn facing +y (its use tile is at +y of it). (x, y) of a placed object is the MIN corner of the ROTATED footprint.
 * Rot 1 turns the footprint into h x w. A tile offset (dx, dy) inside the w x h footprint (or just outside it) rotates clockwise
 * around the footprint:
 *   rot 0: (dx, dy)           rot 1: (h-1-dy, dx)
 *   rot 2: (w-1-dx, h-1-dy)   rot 3: (dy, w-1-dx)
 * Facing of the piece (where its front points): rot 0 = +y, rot 1 = -x, rot 2 = -y, rot 3 = +x.
 */

export interface Off {
  dx: number;
  dy: number;
}

/** Width (along x) of the footprint at this rotation. */
export function footW(def: { w: number; h: number } | undefined, rot: number): number {
  const w = def?.w ?? 1;
  const h = def?.h ?? 1;
  return rot & 1 ? h : w;
}

/** Height (along y) of the footprint at this rotation. */
export function footH(def: { w: number; h: number } | undefined, rot: number): number {
  const w = def?.w ?? 1;
  const h = def?.h ?? 1;
  return rot & 1 ? w : h;
}

/** A tile offset of a w x h piece at rot 0, rotated. Allocates; for UI and ghost code only. */
export function rotOffset(w: number, h: number, dx: number, dy: number, rot: number): Off {
  switch (rot & 3) {
    case 1:
      return { dx: h - 1 - dy, dy: dx };
    case 2:
      return { dx: w - 1 - dx, dy: h - 1 - dy };
    case 3:
      return { dx: dy, dy: w - 1 - dx };
    default:
      return { dx, dy };
  }
}

/** Tile (relative to the rotated footprint's min corner) where a patient uses the piece, or null. */
export function useOffset(def: ObjectDef | undefined, rot: number): Off | null {
  return def?.use ? rotOffset(def.w, def.h, def.use.dx, def.use.dy, rot) : null;
}

/** Tile (relative to the rotated footprint's min corner) where staff stand, or null. */
export function staffOffset(def: ObjectDef | undefined, rot: number): Off | null {
  return def?.staff ? rotOffset(def.w, def.h, def.staff.dx, def.staff.dy, rot) : null;
}

/** Tiles covered by a piece at (x, y, rot) as a flat [x0, y0, x1, y1, ...] list (allocates). */
export function tilesOf(def: ObjectDef | undefined, x: number, y: number, rot: number): number[] {
  const w = footW(def, rot);
  const h = footH(def, rot);
  const out: number[] = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out.push(x + i, y + j);
  return out;
}

/** True if tile (tx, ty) is inside the piece's rotated footprint. */
export function covers(def: ObjectDef | undefined, x: number, y: number, rot: number, tx: number, ty: number): boolean {
  return tx >= x && ty >= y && tx < x + footW(def, rot) && ty < y + footH(def, rot);
}

/**
 * Where on screen a person's head points when lying on a bed or couch: 0 up-right (-y), 1 down-right (+x),
 * 2 down-left (+y), 3 up-left (-x). Beds have their head at the local -y end at rot 0, couches at the local -x end.
 */
export function lieHeadDir(defId: string, rot: number): 0 | 1 | 2 | 3 {
  const couch = defId === 'exam_couch' || defId === 'analysis_couch';
  // local head direction as a screen code at rot 0: -y = 0, -x = 3
  const base = couch ? 3 : 0;
  // A clockwise quarter turn moves -y -> +x -> +y -> -x -> -y, which is exactly the screen code order 0 -> 1 -> 2 -> 3.
  return ((base + rot) & 3) as 0 | 1 | 2 | 3;
}

/**
 * Person facing code (0 = +x, 1 = +y, 2 = -x, 3 = -y) of a seat. Pass rot + (def.face - 1) so that a def with its own `face`
 * (default 1 = +y) is honoured: rot 0 faces +y (1), rot 1 -x (2), rot 2 -y (3), rot 3 +x (0).
 */
export function seatFacing(turns: number): 0 | 1 | 2 | 3 {
  return ((1 + turns + 4) & 3) as 0 | 1 | 2 | 3;
}

export const ROT_NAMES = ['facing down-left', 'facing up-left', 'facing up-right', 'facing down-right'];

/** Next quarter turn clockwise (dir = 1) or counter-clockwise (dir = -1). */
export function turn(rot: number, dir: 1 | -1 = 1): Rot {
  return ((rot + dir + 4) & 3) as Rot;
}
