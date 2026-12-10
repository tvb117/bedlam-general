import type { AnimId, ObjectDef, Rot, RoomDef, RoutineStep } from '../content/types';
import type { Overlay, RouteLine, TileMark } from '../render/renderer';
import { footH, footW, staffOffset, turn, useOffset } from '../render/rot';
import type { CommandResult, DoorPos, Rect, Room, WorldObject } from '../sim/types';
import { TICKS_PER_SECOND, type World } from '../sim/world';
import { ROLE_NAME } from './describe';
import { act, h, money, setter, type FurnLayoutItem, type Game, type Mode } from './state';

/**
 * Furnish mode: the player places, turns, moves and sells the furniture of one room, guided by the room's routine.
 * All rules come from the sim (world.checkFurniture / world.roomNeeds); this file only turns clicks into commands.
 */

export type FurnishMode = Extract<Mode, { kind: 'furnish' }>;

/** Ticks a person needs to walk one tile (people move about 0.085 tiles per tick). Used for the visit estimate only. */
const WALK_TICKS_PER_TILE = 12;
const PATIENT_ROUTE = '#4fc9d9';
const STAFF_ROUTE = '#ff9a3c';

export function furnishMode(game: Game): FurnishMode | null {
  const m = game.ui.mode;
  return m.kind === 'furnish' ? m : null;
}

/** Enter furnish mode for a room. `def` puts a new piece of that kind on the cursor straight away. */
export function startFurnish(game: Game, roomId: number, def: string | null = null, rot: Rot = 0, movingId = 0): void {
  if (!game.world.rooms.has(roomId)) return;
  game.ui.selection = null;
  game.ui.setMode({ kind: 'furnish', roomId, def, rot, movingId });
}

// ---- looking at a room's furniture -------------------------------------------------------------

/** Pieces standing in a room (furniture and in-room decoration). Allocates: call on clicks and panel refreshes, not per frame. */
export function roomPieces(world: World, roomId: number): WorldObject[] {
  const out: WorldObject[] = [];
  for (const o of world.objects.values()) if (o.roomId === roomId) out.push(o);
  return out;
}

export function placedCount(world: World, roomId: number, def: string): number {
  let n = 0;
  for (const o of world.objects.values()) if (o.roomId === roomId && o.def === def) n++;
  return n;
}

/** Cheap number that changes whenever a piece of the room is added, removed, moved or turned. */
function layoutHash(world: World, roomId: number): number {
  let hsh = 17;
  for (const o of world.objects.values()) {
    if (o.roomId !== roomId) continue;
    hsh = (Math.imul(hsh, 31) + o.id * 7 + o.x * 131 + o.y * 313 + (o.rot ?? 0) * 17) | 0;
  }
  return hsh;
}

/** The piece standing on a tile of the room. Tall pieces win over flat floor pieces such as rugs. */
export function pieceAt(world: World, roomId: number, x: number, y: number): WorldObject | null {
  let flat: WorldObject | null = null;
  for (const o of world.objects.values()) {
    if (o.roomId !== roomId) continue;
    const def = world.content.objects[o.def];
    const r = o.rot ?? 0;
    if (x < o.x || y < o.y || x >= o.x + footW(def, r) || y >= o.y + footH(def, r)) continue;
    if (def && def.height <= 2 && !def.blocks) flat = o;
    else return o;
  }
  return flat;
}

/** Is this object one of the room's own pieces (listed in RoomDef.objects) rather than decoration? */
export function isRoomPiece(world: World, o: WorldObject): boolean {
  const room = world.rooms.get(o.roomId);
  const def = room ? world.content.rooms[room.def] : undefined;
  return !!def && def.objects.some((e) => e.def === o.def);
}

/** Origin tile of a piece so that the cursor tile sits in the middle of its footprint. */
export function anchor(def: ObjectDef | undefined, rot: number, hover: { x: number; y: number }): { x: number; y: number } {
  return { x: hover.x - ((footW(def, rot) - 1) >> 1), y: hover.y - ((footH(def, rot) - 1) >> 1) };
}

let checkKey = '';
let checkVal: CommandResult = { ok: false };

/** world.checkFurniture, remembered while nothing changes (the sim may do a reachability search). */
export function checkHeld(game: Game, m: FurnishMode, x: number, y: number): CommandResult {
  const world = game.world;
  if (!m.def) return { ok: false, reason: 'Nothing selected' };
  const key = m.roomId + '|' + m.def + '|' + x + '|' + y + '|' + m.rot + '|' + m.movingId + '|' + layoutHash(world, m.roomId) + '|' + world.grid.version;
  if (key === checkKey) return checkVal;
  checkKey = key;
  checkVal = world.checkFurniture(m.roomId, m.def, x, y, m.rot, m.movingId || undefined);
  return checkVal;
}

// ---- the routine, in words, as a route on the floor, and how long a visit takes ---------------------

const VERBS: Record<AnimId, [string, string]> = {
  stand: ['stands', 'at'],
  sit: ['sits', 'on'],
  talk: ['talks', 'at'],
  listen: ['listens', 'at'],
  write: ['writes notes', 'at'],
  type: ['types', 'at'],
  read: ['reads the file', 'at'],
  rummage: ['looks through', ''],
  examine: ['examines the patient', 'at'],
  operate: ['operates', ''],
  lie: ['lies', 'on'],
  wash: ['washes their hands', 'at'],
  scrub: ['scrubs up', 'at'],
  dispense: ['hands out medicine', 'at'],
  mix: ['mixes a remedy', 'at'],
  inject: ['gives an injection', 'at'],
  lecture: ['lectures', 'at'],
  rest: ['rests', 'on'],
  wait: ['waits', 'at'],
};

function actorName(room: RoomDef, step: RoutineStep): string {
  if (step.actor === 'patient') return 'Patient';
  const role = room.staff?.[step.slot ?? 0]?.role;
  return role ? ROLE_NAME[role] : 'Staff';
}

/** "Doctor talks at the Office Chair" */
export function stepText(world: World, room: RoomDef, step: RoutineStep): string {
  const [verb, prep] = VERBS[step.anim] ?? [step.anim, 'at'];
  const obj = step.at ? world.content.objects[step.at]?.name : undefined;
  let text = actorName(room, step) + ' ' + verb;
  if (obj) text += ' ' + (prep ? prep + ' ' : '') + 'the ' + obj;
  return text;
}

export interface RoomInfo {
  /** Numbered routine lines. */
  lines: string[];
  routes: RouteLine[];
  marks: TileMark[];
  /** Estimated ticks of one visit with the pieces as placed, null while something the routine needs is missing. */
  ticks: number | null;
}

interface Pos {
  x: number;
  y: number;
}

function tileOf(world: World, o: WorldObject, staff: boolean): Pos {
  const def = world.content.objects[o.def];
  const r = o.rot ?? 0;
  const off = staff ? staffOffset(def, r) : useOffset(def, r);
  if (off) return { x: o.x + off.dx, y: o.y + off.dy };
  return { x: o.x + ((footW(def, r) - 1) >> 1), y: o.y + ((footH(def, r) - 1) >> 1) };
}

/** Everything the panel and the floor overlay show about the room's routine. Allocates; cached by the callers. */
export function analyse(world: World, room: Room): RoomInfo {
  const def = world.content.rooms[room.def];
  const pieces = roomPieces(world, room.id);
  const info: RoomInfo = { lines: [], routes: [], marks: [], ticks: 0 };
  if (!def) return info;
  const byDef = new Map<string, WorldObject[]>();
  for (const o of pieces) {
    const od = world.content.objects[o.def];
    const list = byDef.get(o.def);
    if (list) list.push(o);
    else byDef.set(o.def, [o]);
    if (od?.use) {
      const t = tileOf(world, o, false);
      info.marks.push({ x: t.x, y: t.y, kind: 0 });
    }
    if (od?.staff) {
      const t = tileOf(world, o, true);
      info.marks.push({ x: t.x, y: t.y, kind: 1 });
    }
  }
  const steps = def.routine ?? [];
  const cur = new Map<string, Pos>();
  const routes = new Map<string, RouteLine>();
  const door = doorInside(room);
  cur.set('p', { x: door.x, y: door.y });
  const walk: number[] = [];
  let complete = steps.length > 0;
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    info.lines.push(i + 1 + '. ' + stepText(world, def, st) + (st.with ? ' (at the same time as the next step)' : ''));
    const who = st.actor === 'patient' ? 'p' : 's' + (st.slot ?? 0);
    walk.push(0);
    if (!st.at) continue;
    const cands = byDef.get(st.at);
    if (!cands || cands.length === 0) {
      complete = false;
      continue;
    }
    const here = cur.get(who);
    let best: Pos | null = null;
    let bestD = Infinity;
    for (const o of cands) {
      const t = tileOf(world, o, st.actor === 'staff');
      const d = here ? Math.abs(t.x - here.x) + Math.abs(t.y - here.y) : 0;
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    if (!best) continue;
    walk[i] = here ? bestD : 0;
    cur.set(who, best);
    let rt = routes.get(who);
    if (!rt) {
      rt = { color: st.actor === 'patient' ? PATIENT_ROUTE : STAFF_ROUTE, pts: [], labels: [] };
      if (st.actor === 'patient') rt.pts.push(door.x + 0.5, door.y + 0.5);
      if (st.actor === 'patient') rt.labels!.push(0);
      routes.set(who, rt);
    }
    rt.pts.push(best.x + 0.5, best.y + 0.5);
    rt.labels!.push(i + 1);
  }
  for (const rt of routes.values()) info.routes.push(rt);
  if (!complete) {
    info.ticks = null;
    return info;
  }
  // Group steps that run together: time = longest step + longest walk of the group.
  let total = 0;
  let i = 0;
  while (i < steps.length) {
    let j = i;
    while (j < steps.length - 1 && steps[j].with) j++;
    let t = 0;
    let w = 0;
    for (let k = i; k <= j; k++) {
      t = Math.max(t, steps[k].ticks);
      w = Math.max(w, walk[k]);
    }
    total += t + w * WALK_TICKS_PER_TILE;
    i = j + 1;
  }
  const last = cur.get('p');
  if (last) total += (Math.abs(last.x - door.x) + Math.abs(last.y - door.y)) * WALK_TICKS_PER_TILE;
  info.ticks = total;
  return info;
}

/** The room tile just inside the door. */
function doorInside(room: Room): Pos {
  const d: DoorPos = room.door;
  return { x: d.x, y: d.y };
}

let anaKey = '';
let anaRoom = 0;
let anaVal: RoomInfo | null = null;

/** analyse(), remembered while the room's furniture does not change. */
export function roomInfo(world: World, room: Room): RoomInfo {
  const key = layoutHash(world, room.id) + '|' + room.def;
  if (anaVal && anaRoom === room.id && anaKey === key) return anaVal;
  anaRoom = room.id;
  anaKey = key;
  anaVal = analyse(world, room);
  return anaVal;
}

/** "Step 2: Doctor writes at the Desk" lines for the routine steps that use a kind of piece. */
export function stepsUsing(world: World, roomDefId: string, objDef: string): string[] {
  const def = world.content.rooms[roomDefId];
  const out: string[] = [];
  if (!def?.routine) return out;
  def.routine.forEach((st, i) => {
    if (st.at === objDef) out.push('Step ' + (i + 1) + ': ' + stepText(world, def, st));
  });
  return out;
}

/** "about 14 seconds" for a tick count at normal game speed. */
export function aboutSeconds(ticks: number): string {
  return 'about ' + Math.max(1, Math.round(ticks / TICKS_PER_SECOND)) + ' seconds';
}

// ---- actions -----------------------------------------------------------------------------------

/** Put a new piece on the cursor. */
export function selectDef(game: Game, def: string): void {
  const m = furnishMode(game);
  if (!m) return;
  m.def = def;
  m.movingId = 0;
}

/** Turn the piece on the cursor a quarter turn (dir 1 clockwise, -1 the other way). */
export function rotateHeld(game: Game, dir: 1 | -1 = 1): void {
  const m = furnishMode(game);
  if (m && m.def) m.rot = turn(m.rot, dir);
  else if (m) game.ui.flash('Pick a piece first, then press R to turn it');
}

/** Drop what is on the cursor (a moved piece stays where it was). */
export function cancelHold(game: Game): void {
  const m = furnishMode(game);
  if (!m) return;
  m.def = null;
  m.movingId = 0;
}

/** Click on the floor in furnish mode: place, drop or pick up. */
export function furnishClick(game: Game, tile: { x: number; y: number }): void {
  const { world, ui } = game;
  const m = furnishMode(game);
  if (!m) return;
  if (!m.def) {
    const p = pieceAt(world, m.roomId, tile.x, tile.y);
    if (!p) return;
    m.def = p.def;
    m.rot = (p.rot ?? 0) as Rot;
    m.movingId = p.id;
    return;
  }
  const def = world.content.objects[m.def];
  const at = anchor(def, m.rot, tile);
  const res = checkHeld(game, m, at.x, at.y);
  if (!res.ok) return ui.flash(res.reason ?? 'It does not fit there');
  if (m.movingId) {
    const r = act(game, { type: 'moveFurniture', objectId: m.movingId, x: at.x, y: at.y, rot: m.rot });
    if (!r.ok) return ui.flash(r.reason ?? 'Cannot move that');
    m.def = null;
    m.movingId = 0;
    return;
  }
  const r = act(game, { type: 'placeFurniture', roomId: m.roomId, def: m.def, x: at.x, y: at.y, rot: m.rot });
  if (!r.ok) return ui.flash(r.reason ?? 'Cannot place that');
  // Keep placing the same kind while the room still needs more of it, or the player wants more of the same.
  const room = world.content.rooms[world.rooms.get(m.roomId)?.def ?? ''];
  const def0 = m.def;
  const entry = room?.objects.find((e) => e.def === def0);
  if (!entry || placedCount(world, m.roomId, def0) >= entry.count) m.def = null;
}

let sellArmed = 0;
let sellArmedFor = 0;

/** Sell the piece that was picked up. A piece the room cannot open without asks for a second press. */
export function sellHeld(game: Game): void {
  const { world, ui } = game;
  const m = furnishMode(game);
  if (!m) return;
  const o = m.movingId ? world.objects.get(m.movingId) : undefined;
  if (!o) return ui.flash('Click a placed piece first, then sell it');
  const room = world.rooms.get(o.roomId);
  const rd = room ? world.content.rooms[room.def] : undefined;
  const entry = rd?.objects.find((e) => e.def === o.def);
  const required = !!entry && placedCount(world, o.roomId, o.def) <= entry.count;
  const now = performance.now();
  if (required && !(sellArmedFor === o.id && now - sellArmed < 4000)) {
    sellArmed = now;
    sellArmedFor = o.id;
    ui.flash('Selling the ' + (world.content.objects[o.def]?.name ?? 'piece') + ' closes the room until it is replaced. Press Sell again to confirm');
    return;
  }
  const r = entry ? act(game, { type: 'removeFurniture', objectId: o.id }) : act(game, { type: 'removeObject', objectId: o.id });
  if (!r.ok) return ui.flash(r.reason ?? 'Cannot sell that');
  m.def = null;
  m.movingId = 0;
  sellArmedFor = 0;
}

/** Is the sell button's second press pending for the piece in hand? */
export function sellPending(game: Game): boolean {
  const m = furnishMode(game);
  return !!m && m.movingId !== 0 && sellArmedFor === m.movingId && performance.now() - sellArmed < 4000;
}

/** Leave furnish mode. Leaving a room that is not ready is allowed: it just stays closed. */
export function leaveFurnish(game: Game, quiet = false): void {
  const { world, ui } = game;
  const m = furnishMode(game);
  if (!m) return;
  const room = world.rooms.get(m.roomId);
  ui.setMode({ kind: 'idle' });
  if (!room || quiet) return;
  const name = world.content.rooms[room.def]?.name ?? 'room';
  if (world.roomNeeds(room.id).ready) ui.flash('The ' + name + ' is ready for staff and patients');
  else ui.flash('The ' + name + ' stays closed until it is furnished. Open its panel and press Furniture to carry on');
}

export function autoArrange(game: Game): void {
  const m = furnishMode(game);
  if (!m) return;
  const r = act(game, { type: 'autoFurnish', roomId: m.roomId });
  if (!r.ok) game.ui.flash(r.reason ?? 'Cannot arrange that automatically');
  else {
    m.def = null;
    m.movingId = 0;
  }
}

/** Rotate a placed piece in place (from its info panel). */
export function rotatePlaced(game: Game, objectId: number): void {
  const { world, ui } = game;
  const o = world.objects.get(objectId);
  if (!o) return;
  const rot = turn(o.rot ?? 0, 1);
  const chk = world.checkFurniture(o.roomId, o.def, o.x, o.y, rot, o.id);
  if (!chk.ok) return ui.flash(chk.reason ?? 'It does not fit when turned');
  const r = act(game, { type: 'moveFurniture', objectId: o.id, x: o.x, y: o.y, rot });
  if (!r.ok) ui.flash(r.reason ?? 'Cannot turn that');
}

// ---- building rooms with or without furniture --------------------------------------------------

/** The furniture of a room as offsets from its top-left tile, for Copy. Only pieces the room itself lists. */
export function captureLayout(world: World, roomId: number): FurnLayoutItem[] {
  const room = world.rooms.get(roomId);
  const rd = room ? world.content.rooms[room.def] : undefined;
  if (!room || !rd) return [];
  const out: FurnLayoutItem[] = [];
  for (const o of world.objects.values()) {
    if (o.roomId !== roomId || !rd.objects.some((e) => e.def === o.def)) continue;
    out.push({ def: o.def, dx: o.x - room.x, dy: o.y - room.y, rot: (o.rot ?? 0) as Rot });
  }
  return out;
}

/**
 * Build a room the way the player has chosen: furnished automatically, or empty with furnish mode opened. With a `layout`
 * (Copy) every piece is set down at the same offset, then whatever is still missing is furnished by hand (or automatically).
 */
export function buildFurnished(game: Game, def: string, rect: Rect, door: DoorPos, layout?: FurnLayoutItem[]): CommandResult {
  const { world, ui } = game;
  const auto = ui.autoFurnish && !layout;
  const res = act(game, { type: 'buildRoom', def, ...rect, door, furnish: auto ? 'auto' : 'manual' });
  if (!res.ok || auto) return res;
  const roomId = world.grid.roomAt(rect.x, rect.y);
  if (!roomId || !world.rooms.has(roomId)) return res;
  if (layout) {
    for (const it of layout) act(game, { type: 'placeFurniture', roomId, def: it.def, x: rect.x + it.dx, y: rect.y + it.dy, rot: it.rot });
    if (ui.autoFurnish) act(game, { type: 'autoFurnish', roomId });
  }
  const needs = world.roomNeeds(roomId);
  if (!needs.ready) {
    startFurnish(game, roomId, needs.missing[0]?.def ?? null);
    if (layout) ui.flash('Furniture copied where it fits. Place the rest by hand');
  }
  return res;
}

// ---- hint line ---------------------------------------------------------------------------------

export function furnishHint(game: Game): string {
  const { world, ui } = game;
  const m = furnishMode(game);
  if (!m) return '';
  const room = world.rooms.get(m.roomId);
  const name = room ? (world.content.rooms[room.def]?.name ?? 'room') : 'room';
  if (m.def) {
    const od = world.content.objects[m.def];
    const nm = od?.name ?? m.def;
    if (ui.placeReason) return nm + ': ' + ui.placeReason + ' (R turns it, right-click puts it down)';
    return (m.movingId ? 'Move the ' : 'Place the ') + nm + ': click the floor to set it down, R turns it, right-click puts it down, Esc leaves' + (m.movingId ? ', Del sells it' : '');
  }
  return 'Furnishing the ' + name + ': pick a piece from the list, or click one in the room to move or sell it. Esc leaves';
}

// ---- floor overlay -----------------------------------------------------------------------------

export function furnishOverlay(game: Game, o: Overlay): void {
  const { world, ui } = game;
  const m = furnishMode(game);
  if (!m) return;
  const room = world.rooms.get(m.roomId);
  if (!room) return;
  o.furnishRoom = m.roomId;
  o.heldId = m.movingId || 0;
  const info = roomInfo(world, room);
  o.routes = info.routes;
  o.marks = info.marks;
  o.hover = null;
  const hv = ui.hover;
  if (!hv) {
    ui.placeReason = '';
    return;
  }
  if (m.def) {
    const def = world.content.objects[m.def];
    const at = anchor(def, m.rot, hv);
    const res = checkHeld(game, m, at.x, at.y);
    ui.placeReason = res.ok ? '' : (res.reason ?? 'It does not fit there');
    o.ghost = { def: m.def, x: at.x, y: at.y, valid: res.ok, rot: m.rot, marks: true };
  } else {
    ui.placeReason = '';
    const p = pieceAt(world, m.roomId, hv.x, hv.y);
    o.pickId = p ? p.id : 0;
  }
}

// ---- the panel ---------------------------------------------------------------------------------

export interface FurnishPanel {
  update(now: number): void;
  /** True while the panel is on screen (the dock panels step aside for it). */
  isOpen(): boolean;
}

export function createFurnishPanel(game: Game): FurnishPanel {
  const { ui } = game;
  const root = document.getElementById('furnish')!;
  let shown = 0;
  let last = 0;
  let refresh: (() => void) | null = null;

  function close(): void {
    root.classList.add('hidden');
    root.textContent = '';
    shown = 0;
    refresh = null;
  }

  function build(roomId: number): void {
    const world = game.world;
    const room = world.rooms.get(roomId)!;
    const def = world.content.rooms[room.def];
    root.textContent = '';
    root.classList.remove('hidden');
    shown = roomId;

    const title = h('div', 'ptitle');
    title.appendChild(h('span', '', 'Furnish: ' + (def?.name ?? 'room')));
    const x = h('button', 'x', '×');
    x.title = 'Leave furnish mode (Esc). The room stays closed until it is furnished';
    x.addEventListener('click', () => leaveFurnish(game));
    title.appendChild(x);
    root.appendChild(title);
    root.appendChild(h('div', 'small desc', 'Pick a piece, then click the floor. R turns it, right-click puts it down. Click a placed piece to move it'));

    const rows: { def: string; btn: HTMLButtonElement; label: (placed: number) => string; extra: boolean }[] = [];
    const addRow = (parent: HTMLElement, od: string, extra: boolean, label: (placed: number) => string) => {
      const b = h('button', 'furn-item');
      b.addEventListener('click', () => {
        selectDef(game, od);
        const mm = furnishMode(game);
        if (mm && !mm.def) mm.def = od;
      });
      const o = game.world.content.objects[od];
      b.title = o ? o.name + (o.effect ? ': ' + o.effect : '') : od;
      parent.appendChild(b);
      rows.push({ def: od, btn: b, label, extra });
    };

    const nameOf = (id: string): string => world.content.objects[id]?.name ?? id;
    const req = (def?.objects ?? []).filter((e) => e.count > 0);
    const opt = (def?.objects ?? []).filter((e) => (e.max ?? e.count) > e.count);
    const reqHeading = h('div', 'heading', 'Required');
    root.appendChild(reqHeading);
    const reqBox = h('div', 'furn-list');
    for (const e of req) addRow(reqBox, e.def, false, (n) => nameOf(e.def) + ' ' + Math.min(n, e.count) + '/' + e.count + (n >= e.count ? ' ✓' : ''));
    root.appendChild(reqBox);
    if (opt.length) {
      root.appendChild(h('div', 'heading', 'Optional extras'));
      const optBox = h('div', 'furn-list');
      for (const e of opt) {
        const cost = world.content.objects[e.def]?.cost ?? 0;
        addRow(optBox, e.def, true, (n) => {
          const left = (e.max ?? e.count) - Math.max(n, e.count);
          return nameOf(e.def) + ' ' + (cost > 0 ? money(cost) : 'free') + ' · ' + (left > 0 ? left + ' more allowed' : 'none left');
        });
      }
      root.appendChild(optBox);
    }

    const lines = def?.routine ? def.routine.map((st, i) => i + 1 + '. ' + stepText(world, def, st) + (st.with ? ' (at the same time as the next step)' : '')) : [];
    root.appendChild(h('div', 'heading', 'What happens in a visit'));
    if (lines.length) {
      const ol = h('div', 'furn-routine');
      for (const l of lines) ol.appendChild(h('div', 'small', l));
      root.appendChild(ol);
      const legend = h('div', 'small furn-legend');
      legend.append(h('span', 'dot p', ''), document.createTextNode(' patient route  '), h('span', 'dot s', ''), document.createTextNode(' staff route'));
      root.appendChild(legend);
    } else root.appendChild(h('div', 'small', 'This room has no set routine: a visit takes ' + (def ? def.visitTicks : 0) + ' ticks wherever things stand'));
    const est = h('div', 'small furn-est');
    root.appendChild(est);
    const setEst = setter(est);

    const problems = h('div', 'small warn');
    root.appendChild(problems);
    const setProblems = setter(problems);

    const acts = h('div', 'room-tools');
    const mkBtn = (label: string, tip: string, fn: () => void): HTMLButtonElement => {
      const b = h('button', '', label);
      b.title = tip;
      b.addEventListener('click', fn);
      acts.appendChild(b);
      return b;
    };
    const rotBtn = mkBtn('Turn (R)', 'Turn the piece in your hand a quarter turn; Shift+R turns it back', () => rotateHeld(game, 1));
    const sellBtn = mkBtn('Sell (Del)', 'Sell the piece you picked up', () => sellHeld(game));
    mkBtn('Auto-arrange', 'Lay out every missing required piece for you', () => autoArrange(game));
    const done = mkBtn('Done', 'Finish furnishing', () => leaveFurnish(game));
    done.classList.add('primary');
    // Above the lists, so the buttons stay visible when the panel has to scroll.
    root.insertBefore(acts, reqHeading);

    const lab = h('label', 'furn-auto');
    const cb = h('input');
    cb.type = 'checkbox';
    cb.checked = ui.autoFurnish;
    cb.addEventListener('change', () => ui.setAutoFurnish(cb.checked));
    lab.append(cb, document.createTextNode(' Auto-furnish new rooms'));
    lab.title = 'New rooms are laid out for you and this mode is skipped';
    root.appendChild(lab);

    refresh = () => {
      const w = game.world;
      const r = w.rooms.get(roomId);
      const m = furnishMode(game);
      if (!r || !m) return;
      const needs = w.roomNeeds(roomId);
      for (const row of rows) {
        const n = placedCount(w, roomId, row.def);
        const t = row.label(n);
        if (row.btn.textContent !== t) row.btn.textContent = t;
        row.btn.classList.toggle('active', m.def === row.def);
        const e = def?.objects.find((q) => q.def === row.def);
        const left = e ? (e.max ?? e.count) - n : 0;
        row.btn.classList.toggle('done', !row.extra && !!e && n >= e.count);
        row.btn.disabled = row.extra ? left <= 0 : false;
      }
      rotBtn.disabled = !m.def;
      sellBtn.disabled = !m.movingId;
      sellBtn.textContent = sellPending(game) ? 'Sell again to confirm' : 'Sell (Del)';
      done.disabled = !needs.ready;
      done.title = needs.ready ? 'Finish furnishing: the room opens' : 'The room cannot open yet. Leave with × and it stays closed';
      cb.checked = ui.autoFurnish;
      const info = roomInfo(w, r);
      if (info.ticks === null) setEst(lines.length ? 'Place every piece the routine uses to see how long a visit takes' : '');
      else if (lines.length) setEst('A visit takes ' + aboutSeconds(info.ticks) + ' at normal speed, walking included (an estimate)');
      else setEst('');
      const probs: string[] = [];
      for (const mm of needs.missing) probs.push('Missing: ' + (mm.count > 1 ? mm.count + ' × ' : '') + nameOf(mm.def));
      for (const id of needs.unreachable) {
        const o = w.objects.get(id);
        probs.push('Cannot be reached from the door: ' + (o ? nameOf(o.def) : 'a piece'));
      }
      setProblems(probs.join('\n'));
    };
    refresh();
  }

  return {
    isOpen: () => shown !== 0,
    update(now) {
      const m = ui.mode;
      if (m.kind !== 'furnish') {
        if (shown) close();
        return;
      }
      if (!game.world.rooms.has(m.roomId)) {
        ui.setMode({ kind: 'idle' });
        close();
        return;
      }
      if (m.roomId !== shown) build(m.roomId);
      if (now - last >= 100 && refresh) {
        last = now;
        refresh();
      }
    },
  };
}
