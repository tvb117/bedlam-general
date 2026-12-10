import type { Content, Rot } from '../content/types';
import { footprintTiles, staffTileOf, useTileOf } from './furniture';
import { DIRS, sideDelta } from './grid';
import type { DoorPos, Rect } from './types';

/** An object to create, in absolute tile coordinates. */
export interface Placement {
  def: string;
  x: number;
  y: number;
  rot: Rot;
}

/** Extra inputs for layoutRoom: pieces already standing (absolute tile coordinates) and which pieces still need a place. */
export interface LayoutOpts {
  fixed?: Placement[];
  /** Defs still to place (default: every required piece of the room). */
  items?: string[];
}

const NODE_LIMIT = 20000;

interface Candidate {
  /** Local origin. */
  x: number;
  y: number;
  rot: Rot;
  /** How many room walls its claim touches. */
  walls: number;
  /** Local tile indices of the blocking footprint (empty if the object does not block). */
  blocking: number[];
  /** Everything the object occupies or needs free: footprint, use tile and staff tile. */
  claim: number[];
  /** Tiles people must be able to reach (use and staff tiles). */
  access: number[];
}

/**
 * Deterministically lays out the furniture of a room inside `rect`, with the door on `door`.
 * Objects hug the walls, keep the door tile and the tile in front of it clear, and every use and
 * staff tile stays reachable from the door. Returns null if everything cannot fit.
 */
export function layoutRoom(content: Content, defId: string, rect: Rect, door: DoorPos, opts: LayoutOpts = {}): Placement[] | null {
  const roomDef = content.rooms[defId];
  if (!roomDef) return null;
  const { w, h } = rect;
  const lx = door.x - rect.x;
  const ly = door.y - rect.y;
  if (lx < 0 || ly < 0 || lx >= w || ly >= h) return null;
  const { dx, dy } = sideDelta(door.side);

  const reserved = new Uint8Array(w * h);
  reserved[ly * w + lx] = 1;
  const fx = lx - dx;
  const fy = ly - dy;
  if (fx >= 0 && fy >= 0 && fx < w && fy < h) reserved[fy * w + fx] = 1;
  const doorTile = ly * w + lx;

  const items: string[] = [];
  if (opts.items) items.push(...opts.items);
  else for (const o of roomDef.objects) for (let i = 0; i < o.count; i++) items.push(o.def);

  const candCache = new Map<string, Candidate[]>();
  const candidates = (id: string): Candidate[] => {
    const cached = candCache.get(id);
    if (cached) return cached;
    const od = content.objects[id];
    const list: { c: Candidate; score: number }[] = [];
    if (od) {
      const rots: Rot[] = od.w === od.h && !od.use && !od.staff ? [0] : [0, 1, 2, 3];
      for (const rot of rots) {
        for (let oy = 0; oy < h; oy++) {
          for (let ox = 0; ox < w; ox++) {
            const claim: number[] = [];
            const access: number[] = [];
            const blocking: number[] = [];
            let ok = true;
            const add = (tx: number, ty: number, isAccess: boolean, isFoot: boolean) => {
              if (tx < 0 || ty < 0 || tx >= w || ty >= h || reserved[ty * w + tx]) {
                ok = false;
                return;
              }
              const tt = ty * w + tx;
              if (!claim.includes(tt)) claim.push(tt);
              if (isAccess && !access.includes(tt)) access.push(tt);
              if (isFoot && od.blocks) blocking.push(tt);
            };
            for (const f of footprintTiles(od, ox, oy, rot)) add(f.x, f.y, false, true);
            const u = useTileOf(od, ox, oy, rot);
            const s = staffTileOf(od, ox, oy, rot);
            if (u) add(u.x, u.y, true, false);
            if (s) add(s.x, s.y, true, false);
            if (!ok) continue;
            let minX = w;
            let maxX = -1;
            let minY = h;
            let maxY = -1;
            for (const tt of claim) {
              const tx = tt % w;
              const ty = (tt / w) | 0;
              minX = Math.min(minX, tx);
              maxX = Math.max(maxX, tx);
              minY = Math.min(minY, ty);
              maxY = Math.max(maxY, ty);
            }
            const walls = (minX === 0 ? 1 : 0) + (maxX === w - 1 ? 1 : 0) + (minY === 0 ? 1 : 0) + (maxY === h - 1 ? 1 : 0);
            const dist = Math.abs(ox - lx) + Math.abs(oy - ly);
            list.push({ c: { x: ox, y: oy, rot, walls, blocking, claim, access }, score: walls * 1000 + dist });
          }
        }
      }
    }
    list.sort((a, b) => b.score - a.score || a.c.y - b.c.y || a.c.x - b.c.x || a.c.rot - b.c.rot);
    const out = list.map((e) => e.c);
    candCache.set(id, out);
    return out;
  };

  const taken = new Uint8Array(w * h);
  const blocked = new Uint8Array(w * h);
  const chosen: Candidate[] = [];
  for (const f of opts.fixed ?? []) {
    const od = content.objects[f.def];
    if (!od) return null;
    const claim: number[] = [];
    const access: number[] = [];
    const blocking: number[] = [];
    const put = (tx: number, ty: number, isAccess: boolean, isFoot: boolean) => {
      if (tx < 0 || ty < 0 || tx >= w || ty >= h) return;
      const tt = ty * w + tx;
      if (!claim.includes(tt)) claim.push(tt);
      if (isAccess && !access.includes(tt)) access.push(tt);
      if (isFoot && od.blocks) blocking.push(tt);
    };
    const gx = f.x - rect.x;
    const gy = f.y - rect.y;
    for (const t2 of footprintTiles(od, gx, gy, f.rot)) put(t2.x, t2.y, false, true);
    const u = useTileOf(od, gx, gy, f.rot);
    const s = staffTileOf(od, gx, gy, f.rot);
    if (u) put(u.x, u.y, true, false);
    if (s) put(s.x, s.y, true, false);
    for (const tt of claim) taken[tt] = 1;
    for (const tt of blocking) blocked[tt] = 1;
    chosen.push({ x: gx, y: gy, rot: f.rot, walls: 0, blocking, claim, access });
  }
  const fixedCount = chosen.length;

  const accessible = (): boolean => {
    const seen = new Uint8Array(w * h);
    const stack = [doorTile];
    seen[doorTile] = 1;
    while (stack.length > 0) {
      const t = stack.pop()!;
      const tx = t % w;
      const ty = (t / w) | 0;
      for (const d of DIRS) {
        const nx = tx + d.dx;
        const ny = ty + d.dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (seen[n] || blocked[n]) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }
    for (const c of chosen) for (const t of c.access) if (!seen[t]) return false;
    return true;
  };

  /**
   * After the first piece, prefer spots close to what already stands (staff and patients walk less), still liking walls:
   * lower key is better, ties keep the static order (far from the door first).
   */
  const clustered = (list: Candidate[]): Candidate[] => {
    if (chosen.length === 0) return list;
    const spots = (c: Candidate): number[] => (c.access.length > 0 ? c.access : c.claim);
    const key = (c: Candidate): number => {
      // Distance between the working spots (use / staff tiles) of this piece and of the pieces already placed.
      let near = Infinity;
      for (const a of spots(c)) {
        for (const o of chosen) {
          for (const b of spots(o)) near = Math.min(near, Math.abs((a % w) - (b % w)) + Math.abs(((a / w) | 0) - ((b / w) | 0)));
        }
      }
      return near - 0.4 * c.walls;
    };
    const keyed = list.map((c, i) => ({ c, i, k: key(c) }));
    keyed.sort((a, b) => a.k - b.k || a.i - b.i);
    return keyed.map((e) => e.c);
  };

  let nodes = 0;
  const dfs = (i: number): boolean => {
    if (i === items.length) return true;
    for (const c of clustered(candidates(items[i]))) {
      if (++nodes > NODE_LIMIT) return false;
      if (c.claim.some((t) => taken[t])) continue;
      for (const t of c.claim) taken[t] = 1;
      for (const t of c.blocking) blocked[t] = 1;
      chosen.push(c);
      if (accessible() && dfs(i + 1)) return true;
      chosen.pop();
      for (const t of c.blocking) blocked[t] = 0;
      for (const t of c.claim) taken[t] = 0;
    }
    return false;
  };

  for (const id of items) if (!content.objects[id]) return null;
  if (!dfs(0)) return null;
  return chosen.slice(fixedCount).map((c, i) => ({ def: items[i], x: rect.x + c.x, y: rect.y + c.y, rot: c.rot }));
}
