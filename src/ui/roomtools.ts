import type { DoorPos, Rect } from '../sim/types';
import { doorFromOutside } from '../sim/world';
import type { Overlay } from '../render/renderer';
import { captureLayout } from './furnish';
import { act, money, type Game, type Mode } from './state';

/** Room editing tools: move, resize, move door. Shared by the input handlers, the overlay and the hint bar. */

export const EDGE_N = 1;
export const EDGE_E = 2;
export const EDGE_S = 4;
export const EDGE_W = 8;

export interface ToolEval {
  /** The room's would-be footprint, null while the cursor is not on the map. */
  rect: Rect | null;
  door: DoorPos | null;
  ok: boolean;
  reason: string;
  cost: number;
  /** Hint line for the build bar. */
  text: string;
}

type EditMode = Extract<Mode, { kind: 'moveRoom' | 'resizeRoom' | 'moveDoor' }>;

export function isEditMode(m: Mode): m is EditMode {
  return m.kind === 'moveRoom' || m.kind === 'resizeRoom' || m.kind === 'moveDoor';
}

export function doorOnPerimeter(r: Rect, d: DoorPos): boolean {
  switch (d.side) {
    case 'n':
      return d.y === r.y && d.x >= r.x && d.x < r.x + r.w;
    case 's':
      return d.y === r.y + r.h - 1 && d.x >= r.x && d.x < r.x + r.w;
    case 'w':
      return d.x === r.x && d.y >= r.y && d.y < r.y + r.h;
    default:
      return d.x === r.x + r.w - 1 && d.y >= r.y && d.y < r.y + r.h;
  }
}

function perimeter(r: Rect): DoorPos[] {
  const out: DoorPos[] = [];
  for (let x = r.x; x < r.x + r.w; x++) {
    out.push({ x, y: r.y, side: 'n' }, { x, y: r.y + r.h - 1, side: 's' });
  }
  for (let y = r.y; y < r.y + r.h; y++) {
    out.push({ x: r.x, y, side: 'w' }, { x: r.x + r.w - 1, y, side: 'e' });
  }
  return out;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** The door as close as possible to `door` that sits on the edge of `r`; if the sim refuses it, the nearest one it accepts. */
function fitDoor(game: Game, roomId: number, r: Rect, door: DoorPos): DoorPos {
  let want = door;
  if (!doorOnPerimeter(r, door)) {
    switch (door.side) {
      case 'n':
        want = { x: clamp(door.x, r.x, r.x + r.w - 1), y: r.y, side: 'n' };
        break;
      case 's':
        want = { x: clamp(door.x, r.x, r.x + r.w - 1), y: r.y + r.h - 1, side: 's' };
        break;
      case 'w':
        want = { x: r.x, y: clamp(door.y, r.y, r.y + r.h - 1), side: 'w' };
        break;
      default:
        want = { x: r.x + r.w - 1, y: clamp(door.y, r.y, r.y + r.h - 1), side: 'e' };
    }
  }
  const world = game.world;
  if (r.w < 1 || r.h < 1 || world.checkEditRoom(roomId, r, want).ok) return want;
  let best: DoorPos | null = null;
  let bestD = Infinity;
  for (const p of perimeter(r)) {
    const d = Math.abs(p.x - want.x) + Math.abs(p.y - want.y) + (p.side === want.side ? 0 : 0.5);
    if (d >= bestD) continue;
    if (world.checkEditRoom(roomId, r, p).ok) {
      best = p;
      bestD = d;
    }
  }
  return best ?? want;
}

/** The rectangle a resize drag produces: the grabbed edges move by the cursor's distance from where the drag began. */
function resized(from: Rect, edges: number, dx: number, dy: number): Rect {
  let { x, y, w, h } = from;
  if (edges & EDGE_W) {
    x += dx;
    w -= dx;
  }
  if (edges & EDGE_E) w += dx;
  if (edges & EDGE_N) {
    y += dy;
    h -= dy;
  }
  if (edges & EDGE_S) h += dy;
  if (w < 1) {
    if (edges & EDGE_W) x -= 1 - w;
    w = 1;
  }
  if (h < 1) {
    if (edges & EDGE_N) y -= 1 - h;
    h = 1;
  }
  return { x, y, w, h };
}

/** Which edges of `r` a click on tile (tx, ty) grabs: the ring of tiles on and just outside the boundary. 0 if none. */
export function handleAt(r: Rect, tx: number, ty: number): number {
  if (tx < r.x - 1 || tx > r.x + r.w || ty < r.y - 1 || ty > r.y + r.h) return 0;
  let w = tx === r.x - 1 || tx === r.x;
  let e = tx === r.x + r.w || tx === r.x + r.w - 1;
  if (w && e) {
    w = tx <= r.x;
    e = !w;
  }
  let n = ty === r.y - 1 || ty === r.y;
  let s = ty === r.y + r.h || ty === r.y + r.h - 1;
  if (n && s) {
    n = ty <= r.y;
    s = !n;
  }
  return (n ? EDGE_N : 0) | (e ? EDGE_E : 0) | (s ? EDGE_S : 0) | (w ? EDGE_W : 0);
}

/** The ready-sized ghost for Copy, centred on a tile. */
export function presetRect(p: { w: number; h: number }, at: { x: number; y: number }): Rect {
  return { x: at.x - Math.floor(p.w / 2), y: at.y - Math.floor(p.h / 2), w: p.w, h: p.h };
}

let cacheKey = '';
let cacheVal: ToolEval | null = null;

/** Validity, price and hint text for the room tool in use, or null if none is. Cached for the frame. */
export function evalTool(game: Game): ToolEval | null {
  const { ui, world } = game;
  const m = ui.mode;
  if (!isEditMode(m)) return null;
  const room = world.rooms.get(m.roomId);
  if (!room) return null;
  const hv = ui.hover;
  const key = [m.kind, m.roomId, hv ? hv.x + ',' + hv.y : '-', m.kind === 'resizeRoom' ? JSON.stringify([m.rect, m.drag]) : '', world.tick, world.money].join('|');
  if (key === cacheKey) return cacheVal;
  cacheKey = key;
  const name = world.content.rooms[room.def]?.name ?? 'room';
  const old: Rect = { x: room.x, y: room.y, w: room.w, h: room.h };
  const res: ToolEval = { rect: null, door: null, ok: false, reason: '', cost: 0, text: '' };
  const verdict = (rect: Rect, door: DoorPos): void => {
    const c = world.checkEditRoom(room.id, rect, door);
    res.rect = rect;
    res.door = door;
    res.ok = c.ok;
    res.reason = c.ok ? '' : (c.reason ?? 'Cannot do that');
    res.cost = world.editRoomCost(room.id, rect);
  };
  if (m.kind === 'moveRoom') {
    if (hv) {
      const rect = { x: hv.x - Math.floor(old.w / 2), y: hv.y - Math.floor(old.h / 2), w: old.w, h: old.h };
      verdict(rect, { ...room.door, x: room.door.x + rect.x - old.x, y: room.door.y + rect.y - old.y });
      res.text = res.ok
        ? 'Move the ' + name + ' here for ' + money(res.cost) + '. Click to confirm, Esc or right-click cancels.'
        : 'Move the ' + name + ': ' + res.reason + ' (' + money(res.cost) + '). Esc cancels.';
    } else res.text = 'Move the ' + name + ': point at where it should go. Click to set it down, Esc cancels.';
  } else if (m.kind === 'resizeRoom') {
    const rect = m.drag && hv ? resized(m.drag.from, m.drag.edges, hv.x - m.drag.x, hv.y - m.drag.y) : m.rect;
    const door = fitDoor(game, room.id, rect, room.door);
    verdict(rect, door);
    const size = rect.w + '×' + rect.h;
    res.text = res.ok
      ? 'Resize the ' + name + ' to ' + size + ' for ' + money(res.cost) + '. Drag an edge to change it; Enter or Confirm applies, Esc cancels.'
      : 'Resize the ' + name + ' to ' + size + ': ' + res.reason + ' (' + money(res.cost) + '). Drag an edge; Esc cancels.';
  } else {
    const d = hv ? doorFromOutside(old, hv.x, hv.y) : null;
    if (d) {
      verdict(old, d);
      res.text = res.ok
        ? 'Put the ' + name + ' door here for ' + money(res.cost) + '. Click to confirm, Esc cancels.'
        : 'Door here: ' + res.reason + '. Esc cancels.';
    } else {
      res.text = 'Click a corridor tile beside the ' + name + ' to put its door there. Esc or right-click cancels.';
    }
  }
  cacheVal = res;
  return res;
}

/** Fills in the map overlay for the room tool in use. */
export function toolOverlay(game: Game, o: Overlay): void {
  const m = game.ui.mode;
  const ev = evalTool(game);
  if (!ev) return;
  if (m.kind !== 'moveDoor') {
    o.rect = ev.rect;
    o.rectValid = ev.ok;
  }
  o.door = ev.door;
  o.doorValid = ev.ok;
}

/** Applies the pending edit. Resets the mode on success. */
export function applyTool(game: Game): void {
  const { ui } = game;
  const m = ui.mode;
  const ev = evalTool(game);
  if (!isEditMode(m) || !ev || !ev.rect || !ev.door) return;
  if (!ev.ok) return ui.flash(ev.reason);
  const res = act(game, { type: 'editRoom', roomId: m.roomId, ...ev.rect, door: ev.door });
  if (!res.ok) return ui.flash(res.reason ?? 'Cannot do that');
  ui.setMode({ kind: 'idle' });
  ui.flash(ev.cost > 0 ? 'Done: ' + money(ev.cost) + ' spent' : 'Done');
}

/** Starts one of the tools from the room panel. */
export function startTool(game: Game, kind: 'move' | 'resize' | 'door', roomId: number): void {
  const room = game.world.rooms.get(roomId);
  if (!room) return;
  if (kind === 'move') game.ui.setMode({ kind: 'moveRoom', roomId });
  else if (kind === 'door') game.ui.setMode({ kind: 'moveDoor', roomId });
  else game.ui.setMode({ kind: 'resizeRoom', roomId, rect: { x: room.x, y: room.y, w: room.w, h: room.h }, drag: null });
}

/** Copy: the normal build flow for the same room kind, with a ready-sized ghost. The furniture arrangement is copied too (where it fits). */
export function startCopy(game: Game, roomId: number): void {
  const { world, ui } = game;
  const room = world.rooms.get(roomId);
  if (!room) return;
  const def = world.content.rooms[room.def];
  if (!def || !world.level.rooms.includes(room.def)) return ui.flash('This level does not let you build another one');
  if (world.roomLocked(room.def)) return ui.flash('Not researched yet: research the ' + def.name + ' first');
  ui.setMode({ kind: 'rect', def: room.def, start: null, preset: { w: room.w, h: room.h }, layout: captureLayout(world, roomId) });
}
