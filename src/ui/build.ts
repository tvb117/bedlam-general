import type { RoomCategory, RoomDef } from '../content/types';
import { tileToScreen } from '../render/iso';
import type { ObjectDef } from '../content/types';
import { objectEffect } from './describe';
import { furnishHint } from './furnish';
import { applyTool, evalTool, isEditMode } from './roomtools';
import { h, money, type Game } from './state';

type Tab = 'rooms' | 'corridor' | 'decor' | 'land' | 'demolish';

/** Decoration: anything that raises prestige or can stand inside a room. The rest of the placeable items are useful corridor items. */
const isDecor = (d: ObjectDef): boolean => d.decor !== undefined || !!d.inRoom;

export interface BuildBar {
  update(now: number): void;
  /** Re-sync tab/button highlighting after the mode changed from elsewhere (e.g. Esc). */
  sync(): void;
  /** Rebuild everything for the game's current level. */
  rebind(): void;
}

const CATEGORIES: [RoomCategory, string][] = [
  ['diagnosis', 'Diagnosis'],
  ['treatment', 'Treatment'],
  ['clinic', 'Clinics'],
  ['facility', 'Facilities'],
];

const TAB_DEFS: [Tab, string][] = [
  ['rooms', 'Rooms'],
  ['corridor', 'Corridor items'],
  ['decor', 'Decoration'],
  ['land', 'Land'],
  ['demolish', 'Demolish'],
];

function list(names: string[], max = 4): string {
  if (names.length <= max) return names.join(', ');
  return names.slice(0, max).join(', ') + ' +' + (names.length - max) + ' more';
}

export function createBuildBar(game: Game): BuildBar {
  const ui = game.ui;
  const rootEl = document.getElementById('build')!;
  const tabsEl = document.getElementById('tabs')!;
  const itemsEl = document.getElementById('items')!;
  const hintEl = document.getElementById('hint')!;
  const toolbarEl = document.getElementById('toolbar')!;
  const toolOk = document.getElementById('tool-ok') as HTMLButtonElement;
  const toolCancel = document.getElementById('tool-cancel') as HTMLButtonElement;
  toolOk.addEventListener('click', () => applyTool(game));
  toolCancel.addEventListener('click', () => ui.setMode({ kind: 'idle' }));
  let toolbarShown = false;

  let tab: Tab = 'rooms';
  let category: RoomCategory = 'diagnosis';
  let hoverInfo = '';
  let locked = false;
  let landSig = '';
  const tabBtns = new Map<Tab, HTMLButtonElement>();
  const catBtns = new Map<RoomCategory, HTMLButtonElement>();
  const catGroups = new Map<RoomCategory, HTMLElement>();
  const itemBtns = new Map<string, HTMLButtonElement>();
  /** Room buttons by room id, to grey out the ones that still need researching. */
  const roomBtns = new Map<string, HTMLButtonElement>();
  let lockSig = '';
  const groups = new Map<Tab, HTMLElement>();
  let landGroup: HTMLElement | null = null;
  let autoCb: HTMLInputElement | null = null;
  let roomCategoryOf = new Map<string, RoomCategory>();
  let objTab = new Map<string, Tab>();

  // Hover info for the buttons: one delegated pair of listeners per rebuilt container, so nothing leaks.
  function hoverable(b: HTMLElement, info: string | (() => string)): void {
    const text = () => (typeof info === 'string' ? info : info());
    b.title = text();
    let shown = '';
    b.addEventListener('mouseenter', () => {
      shown = text();
      b.title = shown;
      hoverInfo = shown;
    });
    b.addEventListener('mouseleave', () => {
      if (hoverInfo === shown) hoverInfo = '';
    });
  }

  function roomInfo(def: RoomDef): string {
    const world = game.world;
    const parts: string[] = [def.name + ' ' + money(def.cost)];
    const needs = (def.staff ?? []).map((s) => s.skill ?? s.role);
    parts.push(needs.length ? 'Needs: ' + needs.join(' + ') : 'No staff needed');
    const treats: string[] = [];
    const diagnoses: string[] = [];
    for (const id of world.level.illnesses) {
      const ill = world.content.illnesses[id];
      if (!ill) continue;
      if (ill.cure === def.id) treats.push(ill.name);
      else if (ill.diagnosis.includes(def.id)) diagnoses.push(ill.name);
    }
    if (treats.length) parts.push('Treats: ' + list(treats));
    if (diagnoses.length) parts.push('Diagnoses: ' + list(diagnoses));
    return parts.join('. ');
  }

  function lockedHint(def: RoomDef): string {
    return 'build a Research Laboratory, staff it, and choose the ' + def.name + ' as the target in the Research panel.';
  }

  /** Grey out and lock the rooms the level makes you research. Cheap: only touches the DOM when the set changes. */
  function syncLocks(): void {
    const world = game.world;
    let sig = '';
    for (const id of roomBtns.keys()) if (world.roomLocked(id)) sig += id + ',';
    if (sig === lockSig) return;
    lockSig = sig;
    for (const [id, b] of roomBtns) {
      const locked = world.roomLocked(id);
      b.classList.toggle('locked', locked);
      b.setAttribute('aria-disabled', String(locked));
      if (locked && ui.mode.kind !== 'idle' && (ui.mode.kind === 'rect' || ui.mode.kind === 'door') && ui.mode.def === id) ui.setMode({ kind: 'idle' });
    }
  }

  function rebind(): void {
    const world = game.world;
    tabsEl.textContent = '';
    itemsEl.textContent = '';
    tabBtns.clear();
    catBtns.clear();
    catGroups.clear();
    itemBtns.clear();
    roomBtns.clear();
    lockSig = '';
    groups.clear();
    roomCategoryOf = new Map();
    hoverInfo = '';
    landSig = '';
    tab = 'rooms';

    for (const [t, label] of TAB_DEFS) {
      if (t === 'land' && world.level.plots.every((p) => p.owned)) continue; // nothing is ever for sale here
      const b = h('button', '', label);
      b.addEventListener('click', () => {
        tab = t;
        if (t === 'demolish') ui.setMode({ kind: 'demolish' });
        else if (ui.mode.kind !== 'idle') ui.setMode({ kind: 'idle' });
        sync();
      });
      tabsEl.appendChild(b);
      tabBtns.set(t, b);
    }

    // Rooms: category sub-tabs, then a grid per category. Only rooms this level allows.
    const roomGroup = h('div', 'rooms-group');
    const subTabs = h('div', 'subtabs');
    roomGroup.appendChild(subTabs);
    const autoLab = h('label', 'furn-auto');
    autoCb = h('input');
    autoCb.type = 'checkbox';
    autoCb.checked = ui.autoFurnish;
    autoCb.addEventListener('change', () => ui.setAutoFurnish(autoCb!.checked));
    autoLab.append(autoCb, document.createTextNode(' Auto-furnish new rooms'));
    autoLab.title = 'Off: you place each desk and chair yourself to design the flow. On: rooms are laid out for you';
    subTabs.appendChild(autoLab);
    const wanted = new Set(world.level.rooms);
    const present: RoomCategory[] = [];
    for (const [cat, label] of CATEGORIES) {
      const defs = Object.values(world.content.rooms).filter((r) => r.category === cat && wanted.has(r.id));
      if (defs.length === 0) continue;
      present.push(cat);
      const sb = h('button', 'sub', label + ' (' + defs.length + ')');
      sb.addEventListener('click', () => {
        category = cat;
        sync();
      });
      subTabs.appendChild(sb);
      catBtns.set(cat, sb);
      const grid = h('div', 'group');
      for (const def of defs) {
        const b = h('button', 'item');
        const sw = h('span', 'swatch');
        sw.style.background = def.floor;
        b.appendChild(sw);
        b.appendChild(document.createTextNode(def.name + ' ' + money(def.cost)));
        b.appendChild(h('span', 'lockicon'));
        b.addEventListener('click', () => {
          if (game.world.roomLocked(def.id)) {
            ui.flash('Not researched yet: ' + lockedHint(def));
            return;
          }
          ui.setMode({ kind: 'rect', def: def.id, start: null });
          sync();
        });
        hoverable(b, () => (game.world.roomLocked(def.id) ? 'Not researched yet. ' + lockedHint(def) + ' ' : '') + roomInfo(def));
        grid.appendChild(b);
        itemBtns.set('room:' + def.id, b);
        roomBtns.set(def.id, b);
        roomCategoryOf.set(def.id, cat);
      }
      roomGroup.appendChild(grid);
      catGroups.set(cat, grid);
    }
    category = present[0] ?? 'diagnosis';
    groups.set('rooms', roomGroup);

    const corridorGroup = h('div', 'group');
    const decorGroup = h('div', 'group');
    objTab = new Map();
    for (const def of Object.values(world.content.objects)) {
      const decor = isDecor(def);
      if (!def.corridor && !def.inRoom) continue;
      const b = h('button', 'item');
      const sw = h('span', 'swatch');
      sw.style.background = def.color;
      b.appendChild(sw);
      b.appendChild(document.createTextNode(def.name + ' ' + money(def.cost)));
      b.addEventListener('click', () => {
        ui.setMode({ kind: 'place', def: def.id });
        sync();
      });
      const effect = objectEffect(def);
      const where = def.inRoom ? (def.corridor ? 'Goes in rooms or corridors.' : 'Goes inside rooms only.') : '';
      hoverable(b, def.name + ' ' + money(def.cost) + (effect ? '. ' + effect : '') + (where ? ' ' + where : ''));
      (decor ? decorGroup : corridorGroup).appendChild(b);
      objTab.set(def.id, decor ? 'decor' : 'corridor');
      itemBtns.set('obj:' + def.id, b);
    }
    if (!decorGroup.firstChild) decorGroup.appendChild(h('span', 'note', 'No decoration is available yet.'));
    groups.set('corridor', corridorGroup);
    groups.set('decor', decorGroup);

    landGroup = h('div', 'group');
    groups.set('land', landGroup);

    const demolishGroup = h('div', 'group');
    demolishGroup.appendChild(h('span', 'note', 'Click a room, a corridor item or a piece of decoration to remove it.'));
    groups.set('demolish', demolishGroup);

    for (const g of groups.values()) itemsEl.appendChild(g);
    sync();
  }

  function renderLand(): void {
    const world = game.world;
    const g = landGroup!;
    g.textContent = '';
    let any = false;
    for (const p of world.level.plots) {
      if (world.ownedPlots.includes(p.id)) continue;
      any = true;
      const b = h('button', 'item', 'Plot ' + p.id + ' · ' + p.w + '×' + p.h + ' · ' + money(p.price));
      b.addEventListener('click', () => {
        ui.selection = { kind: 'plot', id: p.id };
        const t = tileToScreen(p.x + p.w / 2, p.y + p.h / 2);
        game.renderer.lookAtScreen(t.sx, t.sy);
      });
      hoverable(b, 'Click to look at the plot and see whether you can buy it.');
      g.appendChild(b);
    }
    if (!any) g.appendChild(h('span', 'note', 'There is no more land for sale.'));
  }

  function sync(): void {
    const m = ui.mode;
    if (m.kind === 'demolish') tab = 'demolish';
    else if (m.kind === 'place') tab = objTab.get(m.def) ?? 'corridor';
    else if (m.kind === 'rect' || m.kind === 'door') {
      tab = 'rooms';
      category = roomCategoryOf.get(m.def) ?? category;
    }
    if (!tabBtns.has(tab)) tab = 'rooms';
    for (const [t, b] of tabBtns) b.classList.toggle('active', t === tab);
    for (const [t, g] of groups) g.style.display = t === tab ? '' : 'none';
    for (const [cat, b] of catBtns) b.classList.toggle('active', cat === category);
    for (const [cat, g] of catGroups) g.style.display = cat === category ? '' : 'none';
    const key =
      m.kind === 'rect' || m.kind === 'door' ? 'room:' + m.def : m.kind === 'place' ? 'obj:' + m.def : '';
    for (const [k, b] of itemBtns) b.classList.toggle('active', k === key);
    if (tab === 'land') landSig = '';
    if (autoCb) autoCb.checked = ui.autoFurnish;
  }

  let lastHint = '\u0000';
  let lastMode = ui.mode;
  return {
    sync,
    rebind,
    update(now) {
      const world = game.world;
      const m = ui.mode;
      if (m !== lastMode) {
        lastMode = m;
        sync();
      }
      syncLocks();
      if (autoCb && autoCb.checked !== ui.autoFurnish) autoCb.checked = ui.autoFurnish;
      const isLocked = world.status === 'lost';
      if (isLocked !== locked) {
        locked = isLocked;
        rootEl.classList.toggle('locked', locked);
      }
      if (locked && m.kind !== 'idle') {
        ui.setMode({ kind: 'idle' });
        sync();
      }
      if (tab === 'land' && landGroup) {
        const sig = world.ownedPlots.join(',');
        if (sig !== landSig) {
          landSig = sig;
          renderLand();
        }
      }
      let hint = locked ? 'The level is over, so building is closed.' : ui.flashing(now);
      if (!hint) {
        if (m.kind === 'furnish') {
          hint = furnishHint(game);
        } else if (isEditMode(m)) {
          hint = evalTool(game)?.text ?? '';
        } else if (m.kind === 'rect') {
          const d = world.content.rooms[m.def];
          hint = m.preset
            ? 'Click to set down the ' + d.name + ' at ' + m.preset.w + '×' + m.preset.h + ', or drag out a different size. Esc cancels.'
            : 'Drag out the ' + d.name + ' (at least ' + d.minW + '×' + d.minH + '). Esc cancels.';
        } else if (m.kind === 'door') {
          hint = 'Click a corridor tile beside the room to place the door. Esc cancels.';
        } else if (m.kind === 'place') {
          const d = world.content.objects[m.def];
          const effect = d ? objectEffect(d) : '';
          hint =
            (d?.name ?? m.def) +
            ' ' +
            money(d?.cost ?? 0) +
            (ui.placeReason ? ' – ' + ui.placeReason + '.' : effect ? ': ' + effect : '.') +
            ' Click to place, R turns it, Esc to stop.';
        } else if (m.kind === 'demolish') {
          hint = 'Click a room, a corridor item or a piece of decoration to remove it. Esc cancels.';
        } else if (hoverInfo) {
          hint = hoverInfo;
        }
      }
      const wantBar = !locked && m.kind === 'resizeRoom';
      if (wantBar !== toolbarShown) {
        toolbarShown = wantBar;
        toolbarEl.classList.toggle('hidden', !wantBar);
      }
      if (wantBar) toolOk.disabled = !evalTool(game)?.ok;
      if (hint !== lastHint) {
        lastHint = hint;
        hintEl.textContent = hint;
      }
    },
  };
}
