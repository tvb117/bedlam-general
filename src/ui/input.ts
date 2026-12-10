import type { Rot } from '../content/types';
import { covers, turn } from '../render/rot';
import type { Rect } from '../sim/types';
import { doorFromOutside } from '../sim/world';
import { applyTool, evalTool, handleAt, isEditMode, presetRect } from './roomtools';
import { buildFurnished, cancelHold, furnishClick, leaveFurnish, rotateHeld, sellHeld, startFurnish } from './furnish';
import { act, type Game } from './state';

export interface Input {
  /** Call once per frame: applies keyboard panning. */
  update(dtSeconds: number): void;
  /** Called when the mode changes through Esc, so the toolbar can re-highlight. */
  onCancel: (() => void) | null;
  /** Esc pressed with nothing to cancel: the game opens its pause menu. */
  onEscapeIdle: (() => void) | null;
  /** Esc pressed while a full-screen overlay is open. */
  onModalEscape: (() => void) | null;
}

const PAN_SPEED = 700;

/** F1..F4 switch the map overlays. */
const VIEW_KEYS: Record<string, 'heat' | 'happy' | 'clean' | 'maint'> = { f1: 'heat', f2: 'happy', f3: 'clean', f4: 'maint' };

export function setupInput(game: Game, canvas: HTMLCanvasElement): Input {
  const { renderer, ui } = game;

  let pan: { x: number; y: number; sx: number; sy: number; click: boolean; moved: boolean; rclick?: boolean } | null = null;
  const keys = new Set<string>();

  const api: Input = {
    onCancel: null,
    onEscapeIdle: null,
    onModalEscape: null,
    update(dt) {
      let dx = 0;
      let dy = 0;
      if (keys.has('a') || keys.has('arrowleft')) dx += 1;
      if (keys.has('d') || keys.has('arrowright')) dx -= 1;
      if (keys.has('w') || keys.has('arrowup')) dy += 1;
      if (keys.has('s') || keys.has('arrowdown')) dy -= 1;
      if (dx || dy) {
        renderer.camX += dx * PAN_SPEED * dt;
        renderer.camY += dy * PAN_SPEED * dt;
      }
    },
  };

  const dragRect = (): Rect | null => currentDragRect(game);

  function inspect(clientX: number, clientY: number): void {
    const pid = renderer.personAt(clientX, clientY);
    if (pid) {
      ui.selection = { kind: 'person', id: pid };
      return;
    }
    const sign = renderer.signAt(clientX, clientY);
    if (sign) {
      startFurnish(game, sign);
      return;
    }
    const t = renderer.pick(clientX, clientY);
    const world = game.world;
    const oid = inspectableAt(t.x, t.y);
    if (oid) {
      ui.selection = { kind: 'object', id: oid };
      return;
    }
    const rid = world.grid.roomAt(t.x, t.y);
    if (rid !== 0 && world.rooms.has(rid)) {
      ui.selection = { kind: 'room', id: rid };
      return;
    }
    const plot = forSalePlotAt(game, t.x, t.y);
    ui.selection = plot ? { kind: 'plot', id: plot } : null;
  }

  /**
   * A machine or corridor item under the cursor. Tall sprites stand above their footprint, so a click on the top of one
   * lands on the floor tile behind it: look one tile forward as well.
   */
  function inspectableAt(x: number, y: number): number {
    const world = game.world;
    for (const [tx, ty] of [[x, y], [x + 1, y + 1]]) {
      const id = objectAt(tx, ty);
      const o = id ? world.objects.get(id) : undefined;
      const def = o ? world.content.objects[o.def] : undefined;
      if (!o || !def) continue;
      if (tx !== x && def.height < 20) continue; // only tall sprites reach back onto the tile behind them
      // Any piece of furniture opens its info panel (turn, move, sell); the room itself is one click on the bare floor away.
      return o.id;
    }
    return 0;
  }

  /** In-room decoration the player placed (auto-furniture has no price or is not placeable in rooms). */
  function playerPlaced(roomId: number, def: { inRoom?: boolean; cost: number }): boolean {
    return roomId !== 0 && !!def.inRoom && def.cost > 0;
  }

  function objectAt(x: number, y: number): number {
    const world = game.world;
    for (const o of world.objects.values()) {
      const def = world.content.objects[o.def];
      if (covers(def, o.x, o.y, o.rot ?? 0, x, y)) return o.id;
    }
    return 0;
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('mousedown', (e) => {
    if (ui.modalOpen) return;
    const world = game.world;
    const t = renderer.pick(e.clientX, e.clientY);
    ui.hover = t;
    const m = ui.mode;
    if (m.kind === 'furnish' && e.button === 1) {
      e.preventDefault();
      rotateHeld(game, 1);
      return;
    }
    if (e.button !== 0 || m.kind === 'idle') {
      pan = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, click: e.button === 0, moved: false, rclick: e.button === 2 && (isEditMode(m) || m.kind === 'furnish') };
      return;
    }
    if (m.kind === 'furnish') {
      furnishClick(game, t);
      return;
    }
    if (isEditMode(m)) {
      if (m.kind === 'resizeRoom') {
        const edges = handleAt(m.rect, t.x, t.y);
        if (edges) m.drag = { x: t.x, y: t.y, edges, from: m.rect };
        else pan = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, click: false, moved: false };
      } else applyTool(game);
      return;
    }
    if (m.kind === 'rect') {
      m.start = t;
    } else if (m.kind === 'door') {
      const door = doorFromOutside(m.rect, t.x, t.y);
      if (!door) return ui.flash('Click a corridor tile right beside the room.');
      const res = buildFurnished(game, m.def, m.rect, door, m.layout);
      if (!res.ok) return ui.flash(res.reason ?? 'Cannot build there');
      if (ui.mode === m) ui.setMode({ kind: 'rect', def: m.def, start: null }); // furnish mode (if it opened) takes over
    } else if (m.kind === 'place') {
      const res = act(game, { type: 'placeObject', def: m.def, x: t.x, y: t.y, rot: m.rot ?? 0 });
      if (!res.ok) ui.flash(res.reason ?? 'Cannot place that there');
    } else if (m.kind === 'demolish') {
      const oid = objectAt(t.x, t.y);
      const obj = oid ? world.objects.get(oid) : undefined;
      const odef = obj ? world.content.objects[obj.def] : undefined;
      if (obj && (obj.roomId === 0 || (odef && playerPlaced(obj.roomId, odef)))) {
        const res = act(game, { type: 'removeObject', objectId: oid });
        if (!res.ok) ui.flash(res.reason ?? 'Cannot remove that');
        return;
      }
      const roomId = world.grid.roomAt(t.x, t.y);
      if (roomId !== 0) {
        const res = act(game, { type: 'demolishRoom', roomId });
        if (!res.ok) ui.flash(res.reason ?? 'Cannot demolish that');
      }
    }
  });

  window.addEventListener('mousemove', (e) => {
    const overCanvas = e.target === canvas;
    if (overCanvas || pan || (ui.mode.kind === 'rect' && ui.mode.start) || (ui.mode.kind === 'resizeRoom' && ui.mode.drag)) {
      ui.hover = renderer.pick(e.clientX, e.clientY);
    } else {
      ui.hover = null;
    }
    if (pan) {
      if (Math.abs(e.clientX - pan.sx) + Math.abs(e.clientY - pan.sy) > 4) pan.moved = true;
      renderer.camX += e.clientX - pan.x;
      renderer.camY += e.clientY - pan.y;
      pan.x = e.clientX;
      pan.y = e.clientY;
    }
  });

  window.addEventListener('mouseup', (e) => {
    const em = ui.mode;
    if (em.kind === 'resizeRoom' && em.drag) {
      const ev = evalTool(game);
      if (ev?.rect) em.rect = ev.rect;
      em.drag = null;
      return;
    }
    if (pan) {
      if (pan.rclick && !pan.moved && ui.mode.kind === 'furnish') {
        pan = null;
        cancelHold(game);
        return;
      }
      if (pan.rclick && !pan.moved && isEditMode(ui.mode)) {
        pan = null;
        ui.setMode({ kind: 'idle' });
        api.onCancel?.();
        return;
      }
      const wasClick = pan.click && !pan.moved && ui.mode.kind === 'idle';
      pan = null;
      if (wasClick && e.target === canvas) inspect(e.clientX, e.clientY);
      return;
    }
    const m = ui.mode;
    if (m.kind !== 'rect' || !m.start) return;
    const world = game.world;
    let rect = dragRect();
    if (rect && m.preset && rect.w === 1 && rect.h === 1) rect = presetRect(m.preset, rect);
    const def = m.def;
    m.start = null;
    if (!rect) return;
    const res = world.checkRoom(def, rect);
    if (!res.ok) return ui.flash(res.reason ?? 'Cannot build there');
    ui.setMode({ kind: 'door', def, rect, layout: m.layout });
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (ui.modalOpen) return;
      renderer.zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.1 : 1 / 1.1);
    },
    { passive: false },
  );

  window.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (ui.modalOpen) {
      if (k === 'escape') api.onModalEscape?.();
      return;
    }
    if (k === 'escape') {
      if (ui.mode.kind === 'furnish') {
        leaveFurnish(game);
        api.onCancel?.();
      } else if (ui.mode.kind !== 'idle') {
        ui.setMode({ kind: 'idle' });
        api.onCancel?.();
      } else if (ui.selection) {
        ui.selection = null;
      } else {
        api.onEscapeIdle?.();
      }
    } else if (k === 'r' && (ui.mode.kind === 'furnish' || ui.mode.kind === 'place')) {
      e.preventDefault();
      const dir = e.shiftKey ? -1 : 1;
      if (ui.mode.kind === 'furnish') rotateHeld(game, dir);
      else ui.mode.rot = turn(ui.mode.rot ?? 0, dir) as Rot;
    } else if ((k === 'delete' || k === 'backspace') && ui.mode.kind === 'furnish') {
      e.preventDefault();
      sellHeld(game);
    } else if (k === 'enter' && ui.mode.kind === 'resizeRoom') {
      e.preventDefault();
      applyTool(game);
    } else if (k === ' ') {
      e.preventDefault();
      ui.togglePause();
    } else if (k === 'f1' || k === 'f2' || k === 'f3' || k === 'f4') {
      e.preventDefault();
      ui.toggleView(VIEW_KEYS[k]);
    } else if (k === '1') ui.setSpeed(1);
    else if (k === '2') ui.setSpeed(2);
    else if (k === '3') ui.setSpeed(4);
    else if (k === 'w' || k === 'a' || k === 's' || k === 'd' || k.startsWith('arrow')) {
      if (k.startsWith('arrow')) e.preventDefault();
      keys.add(k);
    }
  });

  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());
  window.addEventListener('resize', () => renderer.resize());

  return api;
}

/** The rectangle being dragged out, for the overlay. Kept here so main does not need the mouse state. */
export function currentDragRect(game: Game): Rect | null {
  const m = game.ui.mode;
  const hover = game.ui.hover;
  if (m.kind !== 'rect' || !m.start || !hover) return null;
  const x = Math.min(m.start.x, hover.x);
  const y = Math.min(m.start.y, hover.y);
  return { x, y, w: Math.abs(m.start.x - hover.x) + 1, h: Math.abs(m.start.y - hover.y) + 1 };
}

/** Id of the for-sale plot covering a tile, 0 if there is none. */
export function forSalePlotAt(game: Game, x: number, y: number): number {
  const grid = game.world.grid;
  if (!grid.inBounds(x, y)) return 0;
  const id = grid.plot[grid.idx(x, y)];
  if (id === 0 || grid.owned[grid.idx(x, y)] === 1) return 0;
  return game.world.ownedPlots.includes(id) ? 0 : id;
}
