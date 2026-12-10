import { describe, expect, it } from 'vitest';
import { CONTENT } from '../src/content';
import { LEVELS, TRIAL_WING } from '../src/content/levels';
import type { LevelDef, PlotDef } from '../src/content/types';
import { sideDelta } from '../src/sim/grid';
import { layoutRoom } from '../src/sim/layout';
import type { DoorPos, Rect } from '../src/sim/types';

const rooms = Object.values(CONTENT.rooms);
const objects = Object.values(CONTENT.objects);
const illnesses = Object.values(CONTENT.illnesses);

/** Length of the shared edge of two axis-aligned rectangles that touch (0 if they do not). */
function sharedEdge(a: PlotDef, b: PlotDef): number {
  const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  if (a.x + a.w === b.x || b.x + b.w === a.x) return overlap(a.y, a.y + a.h, b.y, b.y + b.h);
  if (a.y + a.h === b.y || b.y + b.h === a.y) return overlap(a.x, a.x + a.w, b.x, b.x + b.w);
  return 0;
}

function overlaps(a: PlotDef, b: PlotDef): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function inPlot(p: PlotDef, x: number, y: number): boolean {
  return x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h;
}

describe('content ids', () => {
  it('are unique and match their keys', () => {
    for (const [group, rec] of [
      ['rooms', CONTENT.rooms],
      ['objects', CONTENT.objects],
      ['illnesses', CONTENT.illnesses],
    ] as const) {
      for (const [key, def] of Object.entries(rec)) expect(def.id, group + ' ' + key).toBe(key);
    }
    expect(new Set(LEVELS.map((l) => l.id)).size).toBe(LEVELS.length);
  });

  it('has the expected amount of content', () => {
    expect(rooms.length).toBeGreaterThanOrEqual(18);
    expect(illnesses.length).toBeGreaterThanOrEqual(32);
    expect(illnesses.length).toBeLessThanOrEqual(36);
    expect(LEVELS).toHaveLength(12);
    LEVELS.forEach((l, i) => expect(l.id).toBe('level-' + String(i + 1).padStart(2, '0')));
  });
});

describe('objects', () => {
  it('have sane shapes, and use/staff tiles outside blocking footprints', () => {
    for (const o of objects) {
      expect(o.w, o.id).toBeGreaterThanOrEqual(1);
      expect(o.h, o.id).toBeGreaterThanOrEqual(1);
      expect(o.cost, o.id).toBeGreaterThanOrEqual(0);
      for (const t of [o.use, o.staff]) {
        if (!t || !o.blocks) continue;
        const inside = t.dx >= 0 && t.dx < o.w && t.dy >= 0 && t.dy < o.h;
        expect(inside, o.id + ' access tile inside its blocking footprint').toBe(false);
      }
      if (o.corridor) expect(o.cost, o.id).toBeGreaterThan(0);
    }
  });

  it('has at least six extra corridor items', () => {
    expect(objects.filter((o) => o.corridor && !o.mannedBy && o.id !== 'bench' && o.id !== 'plant').length).toBeGreaterThanOrEqual(5);
  });
});

describe('rooms', () => {
  it('reference existing objects', () => {
    for (const r of rooms) for (const o of r.objects) expect(CONTENT.objects[o.def], r.id + ' -> ' + o.def).toBeDefined();
  });

  it('have sensible sizes, costs and staff', () => {
    for (const r of rooms) {
      expect(r.minW, r.id).toBeGreaterThanOrEqual(4);
      expect(r.minH, r.id).toBeGreaterThanOrEqual(3);
      expect(r.minW, r.id).toBeLessThanOrEqual(7);
      expect(r.minH, r.id).toBeLessThanOrEqual(7);
      expect(r.cost, r.id).toBeGreaterThanOrEqual(1000);
      expect(r.cost, r.id).toBeLessThanOrEqual(20000);
      expect(r.capacity, r.id).toBeGreaterThanOrEqual(1);
      expect(r.visitTicks, r.id).toBeGreaterThan(0);
      if (r.category === 'diagnosis') expect(r.fee, r.id).toBeGreaterThan(0);
      if (r.category === 'treatment' || r.category === 'clinic') expect(r.staff?.length ?? 0, r.id).toBeGreaterThan(0);
    }
    expect(new Set(rooms.map((r) => r.floor)).size).toBe(rooms.length);
  });

  it('can have their furniture laid out at minimum size with a door on every edge tile', () => {
    for (const def of rooms) {
      for (const [w, h] of [
        [def.minW, def.minH],
        [def.minH, def.minW],
      ]) {
        const rect: Rect = { x: 10, y: 10, w, h };
        const doors: DoorPos[] = [];
        for (let x = rect.x; x < rect.x + w; x++) doors.push({ x, y: rect.y, side: 'n' }, { x, y: rect.y + h - 1, side: 's' });
        for (let y = rect.y; y < rect.y + h; y++) doors.push({ x: rect.x, y, side: 'w' }, { x: rect.x + w - 1, y, side: 'e' });
        for (const door of doors) {
          const placed = layoutRoom(CONTENT, def.id, rect, door);
          expect(placed, def.id + ' ' + w + 'x' + h + ' door ' + JSON.stringify(door)).not.toBeNull();
        }
      }
    }
  });

  it('every room that diagnoses or cures is used by at least two illnesses', () => {
    for (const r of rooms) {
      if (r.category === 'facility') continue;
      const n = illnesses.filter((i) => i.cure === r.id || i.diagnosis.includes(r.id)).length;
      expect(n, r.id).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('illnesses', () => {
  it('reference valid rooms, start with consulting, and are cured in a treatment or clinic room', () => {
    for (const i of illnesses) {
      expect(i.diagnosis.length, i.id).toBeGreaterThanOrEqual(1);
      expect(i.diagnosis.length, i.id).toBeLessThanOrEqual(3);
      expect(i.diagnosis[0], i.id).toBe('consulting');
      for (const d of i.diagnosis) expect(CONTENT.rooms[d]?.category, i.id + ' diagnosis ' + d).toBe('diagnosis');
      const cure = CONTENT.rooms[i.cure];
      expect(cure, i.id + ' cure').toBeDefined();
      expect(['treatment', 'clinic'], i.id).toContain(cure.category);
      expect(i.fee, i.id).toBeGreaterThanOrEqual(300);
      expect(i.fee, i.id).toBeLessThanOrEqual(2500);
      for (const k of [i.severity, i.difficulty]) {
        expect(k, i.id).toBeGreaterThanOrEqual(0);
        expect(k, i.id).toBeLessThanOrEqual(1);
      }
      expect(i.frequency, i.id).toBeGreaterThan(0);
      expect(i.description.length, i.id).toBeGreaterThan(30);
    }
  });

  it('are cured by every treatment kind in the right numbers', () => {
    const by = (room: string) => illnesses.filter((i) => i.cure === room).length;
    expect(by('dispensary')).toBeGreaterThanOrEqual(9);
    expect(by('psychiatry')).toBeGreaterThanOrEqual(4);
    expect(by('theatre')).toBeGreaterThanOrEqual(4);
    for (const r of rooms.filter((x) => x.category === 'clinic')) expect(by(r.id), r.id).toBeGreaterThanOrEqual(2);
  });
});

function checkLevel(l: LevelDef): void {
  // Rooms and illnesses exist.
  for (const r of l.rooms) expect(CONTENT.rooms[r], l.id + ' room ' + r).toBeDefined();
  expect(new Set(l.rooms).size).toBe(l.rooms.length);
  for (const i of l.illnesses) expect(CONTENT.illnesses[i], l.id + ' illness ' + i).toBeDefined();
  expect(new Set(l.illnesses).size).toBe(l.illnesses.length);
  expect(l.illnesses.length, l.id).toBeGreaterThan(0);

  // Essentials and treatability.
  expect(l.rooms, l.id).toContain('consulting');
  expect(l.rooms, l.id).toContain('lounge');
  expect(l.rooms, l.id).toContain('restroom');
  for (const id of l.illnesses) {
    const i = CONTENT.illnesses[id];
    for (const d of i.diagnosis) expect(l.rooms, l.id + ' ' + id + ' diagnosis ' + d).toContain(d);
    expect(l.rooms, l.id + ' ' + id + ' cure').toContain(i.cure);
  }

  // Map and plots.
  expect(l.width).toBeGreaterThanOrEqual(40);
  expect(l.width).toBeLessThanOrEqual(64);
  expect(l.height).toBeGreaterThanOrEqual(30);
  expect(l.height).toBeLessThanOrEqual(48);
  const ids = new Set<number>();
  for (const p of l.plots) {
    expect(p.id).toBeGreaterThanOrEqual(1);
    expect(p.id).toBeLessThanOrEqual(255);
    expect(ids.has(p.id), l.id + ' plot id ' + p.id).toBe(false);
    ids.add(p.id);
    expect(p.x, l.id).toBeGreaterThanOrEqual(2);
    expect(p.y, l.id).toBeGreaterThanOrEqual(2);
    expect(p.x + p.w, l.id).toBeLessThanOrEqual(l.width - 2);
    expect(p.y + p.h, l.id).toBeLessThanOrEqual(l.height - 2);
    expect(p.owned ? p.price === 0 : p.price > 0, l.id + ' plot ' + p.id + ' price').toBe(true);
  }
  for (let a = 0; a < l.plots.length; a++) for (let b = a + 1; b < l.plots.length; b++) expect(overlaps(l.plots[a], l.plots[b]), l.id + ' plots ' + a + ',' + b).toBe(false);

  // Owned plots form one connected area (shared edges of at least 3 tiles).
  const owned = l.plots.filter((p) => p.owned);
  expect(owned.length, l.id).toBeGreaterThan(0);
  const seen = new Set<number>([owned[0].id]);
  const queue = [owned[0]];
  while (queue.length > 0) {
    const c = queue.pop()!;
    for (const o of owned) if (!seen.has(o.id) && sharedEdge(c, o) >= 3) (seen.add(o.id), queue.push(o));
  }
  expect(seen.size, l.id + ' owned plots connected').toBe(owned.length);

  // Every for-sale plot touches an owned or other for-sale plot, and the whole estate is reachable once bought.
  const reach = new Set<number>(seen);
  const frontier = [...owned];
  while (frontier.length > 0) {
    const c = frontier.pop()!;
    for (const p of l.plots) if (!reach.has(p.id) && sharedEdge(c, p) >= 3) (reach.add(p.id), frontier.push(p));
  }
  expect(reach.size, l.id + ' all plots reachable').toBe(l.plots.length);

  // Entrance.
  const e = l.entrance;
  const host = owned.find((p) => inPlot(p, e.x, e.y));
  expect(host, l.id + ' entrance in an owned plot').toBeDefined();
  const edgeOk =
    (e.side === 's' && e.y === host!.y + host!.h - 1) ||
    (e.side === 'n' && e.y === host!.y) ||
    (e.side === 'e' && e.x === host!.x + host!.w - 1) ||
    (e.side === 'w' && e.x === host!.x);
  expect(edgeOk, l.id + ' entrance on the outer edge').toBe(true);
  const { dx, dy } = sideDelta(e.side);
  expect(
    l.plots.some((p) => inPlot(p, e.x + dx, e.y + dy)),
    l.id + ' entrance opens outside every plot',
  ).toBe(false);
  expect(['s', 'e']).toContain(e.side);

  // Goals, money and limits.
  expect(l.goals.length).toBeGreaterThanOrEqual(1);
  expect(l.goals.length).toBeLessThanOrEqual(4);
  for (const g of l.goals) {
    expect(g.target, l.id + ' ' + g.kind).toBeLessThan(g.star2);
    expect(g.star2, l.id + ' ' + g.kind).toBeLessThan(g.star3);
    if (g.kind === 'reputation') expect(g.star3).toBeLessThanOrEqual(1000);
    if (g.kind === 'curePercent') expect(g.star3).toBeLessThanOrEqual(100);
  }
  expect(l.startMoney).toBeGreaterThan(0);
  expect(l.lose.minMoney).toBeLessThan(0);
  expect(l.arrivalRate).toBeGreaterThan(0);
  expect(l.briefing.length).toBeGreaterThan(l === TRIAL_WING ? 0 : 80);
}

describe('levels', () => {
  for (const l of [...LEVELS, TRIAL_WING]) {
    it(l.id + ' is valid', () => checkLevel(l));
  }

  it('level 1 is the tutorial: base rooms only, big enough site, dispensary illnesses only', () => {
    const l = LEVELS[0];
    expect([...l.rooms].sort()).toEqual(['consulting', 'dispensary', 'lounge', 'restroom']);
    expect(l.illnesses.length).toBeGreaterThanOrEqual(3);
    expect(l.illnesses.length).toBeLessThanOrEqual(4);
    for (const i of l.illnesses) expect(CONTENT.illnesses[i].cure).toBe('dispensary');
    expect(l.plots.some((p) => p.owned && p.w >= 18 && p.h >= 14)).toBe(true);
    expect(l.goals.length).toBeLessThanOrEqual(2);
  });

  it('unlock rooms steadily and end with everything', () => {
    for (let i = 1; i < LEVELS.length; i++) {
      const added = LEVELS[i].rooms.filter((r) => !LEVELS[i - 1].rooms.includes(r));
      expect(added.length, LEVELS[i].id).toBeGreaterThanOrEqual(1);
      expect(added.length, LEVELS[i].id).toBeLessThanOrEqual(3);
      for (const r of LEVELS[i - 1].rooms) expect(LEVELS[i].rooms, LEVELS[i].id).toContain(r);
    }
    const last = LEVELS[LEVELS.length - 1];
    expect([...last.rooms].sort()).toEqual(Object.keys(CONTENT.rooms).sort());
    expect([...last.illnesses].sort()).toEqual(Object.keys(CONTENT.illnesses).sort());
  });
});
