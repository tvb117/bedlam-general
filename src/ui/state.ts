import { audio } from '../audio';
import { TRAIT_DEFS } from '../content/traits';
import type { Rot, TraitId } from '../content/types';
import type { Renderer, ViewMode } from '../render/renderer';
import { DAY_TICKS } from '../sim/tuning';
import type { Command, CommandResult, Rect } from '../sim/types';
import { loadAutoFurnish, saveAutoFurnish } from './storage';
import type { World } from '../sim/world';

/** A piece of furniture of a room being copied, relative to the room's top-left tile. */
export interface FurnLayoutItem {
  def: string;
  dx: number;
  dy: number;
  rot: Rot;
}

export type Mode =
  | { kind: 'idle' }
  /** Drag out a room. `preset` (Copy) shows a ready-sized ghost: click to set it down, or drag to size it yourself. `layout`: furniture to copy over. */
  | { kind: 'rect'; def: string; start: { x: number; y: number } | null; preset?: { w: number; h: number }; layout?: FurnLayoutItem[] }
  | { kind: 'door'; def: string; rect: Rect; layout?: FurnLayoutItem[] }
  | { kind: 'place'; def: string; rot?: Rot }
  /**
   * Furnish mode for one room. `def` is the piece on the cursor (null = none: clicking a placed piece picks it up),
   * `movingId` the placed piece it came from (0 when it is a new one), `rot` its rotation.
   */
  | { kind: 'furnish'; roomId: number; def: string | null; rot: Rot; movingId: number }
  | { kind: 'demolish' }
  /** Room editing: the room is held by its centre and follows the cursor. */
  | { kind: 'moveRoom'; roomId: number }
  /** Room editing: drag an edge (`drag` is the grab point and the rect when it started), then Confirm. */
  | { kind: 'resizeRoom'; roomId: number; rect: Rect; drag: { x: number; y: number; edges: number; from: Rect } | null }
  /** Room editing: click a tile beside the room's edge to put the door there. */
  | { kind: 'moveDoor'; roomId: number };

export type Selection = { kind: 'person' | 'room' | 'plot' | 'object'; id: number } | null;

/** Mutable UI state shared by the HUD, toolbar, panels and input handlers. */
export class UiState {
  mode: Mode = { kind: 'idle' };
  hover: { x: number; y: number } | null = null;
  speed = 1;
  private lastSpeed = 1;
  selection: Selection = null;
  /** The information overlay on the map (warmth, mood, cleanliness, maintenance), if any. */
  view: ViewMode = 'none';
  /** Why the object being placed cannot go under the cursor, empty if it can. */
  placeReason = '';
  /** Build new rooms with their furniture laid out automatically (persisted, default off). */
  autoFurnish = loadAutoFurnish();
  /** True while a full-screen overlay (menu, pause, briefing...) is open: the game freezes and ignores input. */
  modalOpen = false;
  private flashText = '';
  private flashUntil = 0;

  /** Back to a clean slate for a new game. */
  reset(): void {
    this.mode = { kind: 'idle' };
    this.hover = null;
    this.speed = 1;
    this.lastSpeed = 1;
    this.selection = null;
    this.view = 'none';
    this.placeReason = '';
    this.flashText = '';
    this.flashUntil = 0;
  }

  setMode(m: Mode): void {
    this.mode = m;
    this.placeReason = '';
  }

  setSpeed(s: number): void {
    this.speed = s;
    if (s > 0) this.lastSpeed = s;
  }

  /** Switch an overlay on, or off again if it is already showing. */
  toggleView(v: Exclude<ViewMode, 'none'>): void {
    this.view = this.view === v ? 'none' : v;
  }

  togglePause(): void {
    this.setSpeed(this.speed === 0 ? this.lastSpeed : 0);
  }

  setAutoFurnish(on: boolean): void {
    this.autoFurnish = on;
    saveAutoFurnish(on);
  }

  flash(text: string): void {
    this.flashText = text;
    this.flashUntil = performance.now() + 3000;
  }

  flashing(now: number): string {
    return now < this.flashUntil ? this.flashText : '';
  }
}

/** The game currently on screen. `world` is replaced on every start/load, so never keep a reference to it. */
export interface Game {
  world: World;
  renderer: Renderer;
  ui: UiState;
}

/** Returns a function that sets an element's text only when it changed. */
export function setter(el: HTMLElement): (s: string) => void {
  let last = '\u0000';
  return (s) => {
    if (s !== last) {
      last = s;
      el.textContent = s;
    }
  };
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** A 0..1 bar. Returns the element and an updater that only touches the DOM on change. */
export function bar(kind: string): { el: HTMLElement; set: (v: number) => void } {
  const el = h('span', 'bar ' + kind);
  const fill = h('i');
  el.appendChild(fill);
  let last = -1;
  return {
    el,
    set(v) {
      const pct = Math.round(Math.min(1, Math.max(0, v)) * 100);
      if (pct !== last) {
        last = pct;
        fill.style.width = pct + '%';
      }
    },
  };
}

/** A centred comfort gauge for 0..1 values where the middle is best: a marker on a cold-to-hot track with the comfortable band lit. */
export function gauge(): { el: HTMLElement; set: (v: number) => void } {
  const el = h('span', 'gauge');
  const band = h('i');
  const mark = h('b');
  el.append(band, mark);
  let last = -1;
  return {
    el,
    set(v) {
      const pct = Math.round(Math.min(1, Math.max(0, v)) * 100);
      if (pct !== last) {
        last = pct;
        mark.style.left = pct + '%';
      }
    },
  };
}

export function pips(value: number, total = 5): HTMLElement {
  const el = h('span', 'pips');
  const on = Math.max(1, Math.min(total, Math.round(value * total)));
  for (let i = 0; i < total; i++) el.appendChild(h('span', i < on ? 'on' : ''));
  return el;
}

export function money(n: number): string {
  const r = Math.round(n);
  return (r < 0 ? '-$' : '$') + Math.abs(r).toLocaleString('en-US');
}

/** Applies a command unless the level has been lost: after a loss the sim still accepts commands, the UI must not. */
export function act(game: Game, cmd: Command): CommandResult {
  if (game.world.status === 'lost') return { ok: false, reason: 'The level is over' };
  const res = game.world.apply(cmd);
  audio.onCommand(cmd.type, res.ok);
  return res;
}

/** Three star icons; `set(n)` lights the first n. */
export function starIcons(): { el: HTMLElement; set: (n: number) => void } {
  const el = h('span', 'stars');
  const items = [h('span', 'star'), h('span', 'star'), h('span', 'star')];
  el.append(...items);
  let last = -1;
  return {
    el,
    set(n) {
      if (n === last) return;
      last = n;
      items.forEach((s, i) => s.classList.toggle('on', i < n));
    },
  };
}

export function starRow(n: number): HTMLElement {
  const s = starIcons();
  s.set(n);
  return s.el;
}

/** A pips row whose lit count is updated in place. */
export function pipsLive(total = 5, minOn = 1): { el: HTMLElement; set: (v: number) => void } {
  const el = h('span', 'pips');
  const items: HTMLElement[] = [];
  for (let i = 0; i < total; i++) {
    const p = h('span');
    items.push(p);
    el.appendChild(p);
  }
  let last = -1;
  return {
    el,
    set(v) {
      const on = Math.max(minOn, Math.min(total, Math.round(v * total)));
      if (on === last) return;
      last = on;
      items.forEach((p, i) => p.classList.toggle('on', i < on));
    },
  };
}

/** "3 days", "under a day": a tick count in the game's own time, so it follows pause and speed. */
export function daysText(ticks: number): string {
  if (ticks <= 0) return 'no time';
  if (ticks < DAY_TICKS) return 'under a day';
  const d = Math.ceil(ticks / DAY_TICKS);
  return d + (d === 1 ? ' day' : ' days');
}

/** Personality quirks as small chips; hovering shows the name and what it does. */
export function traitChips(ids: readonly TraitId[] | undefined): HTMLElement {
  const wrap = h('span', 'trait-row');
  if (!ids || ids.length === 0) {
    wrap.appendChild(h('span', 'trait none', 'no quirks'));
    return wrap;
  }
  for (const id of ids) {
    const d = (TRAIT_DEFS as Record<string, { name: string; description: string } | undefined>)[id];
    const c = h('span', 'trait', d ? d.name : id);
    c.title = d ? d.name + ': ' + d.description : id;
    wrap.appendChild(c);
  }
  return wrap;
}

/** A small "- value +" control. The buttons call back with -1 or +1; `set` updates the shown text. */
export function stepper(onStep: (dir: -1 | 1) => void): {
  el: HTMLElement;
  set: (text: string) => void;
  minus: HTMLButtonElement;
  plus: HTMLButtonElement;
} {
  const el = h('span', 'stepper');
  const minus = h('button', 'x', '−');
  const plus = h('button', 'x', '+');
  const val = h('span', 'val');
  minus.addEventListener('click', () => onStep(-1));
  plus.addEventListener('click', () => onStep(1));
  el.append(minus, val, plus);
  return { el, set: setter(val), minus, plus };
}
