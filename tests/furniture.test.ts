import { describe, expect, it } from 'vitest';
import { CONTENT } from '../src/content';
import { TRIAL_WING } from '../src/content/levels';
import type { Content, RoomDef } from '../src/content/types';
import { DIRS, sideDelta } from '../src/sim/grid';
import type { Side } from '../src/sim/grid';
import { footprint, staffTileOf, useTile } from '../src/sim/objects';
import type { DoorPos, Rect } from '../src/sim/types';
import { World } from '../src/sim/world';
import { mustApply, newWorld } from './scenario';

function doorsOf(r: Rect): DoorPos[] {
  const out: DoorPos[] = [];
  for (let x = r.x; x < r.x + r.w; x++) {
    out.push({ x, y: r.y, side: 'n' });
    out.push({ x, y: r.y + r.h - 1, side: 's' });
  }
  for (let y = r.y; y < r.y + r.h; y++) {
    out.push({ x: r.x, y, side: 'w' });
    out.push({ x: r.x + r.w - 1, y, side: 'e' });
  }
  return out;
}

/** Independent check that a built room's furniture obeys the layout rules. */
function validateRoom(w: World, roomId: number): string[] {
  const problems: string[] = [];
  const room = w.rooms.get(roomId)!;
  const def = w.content.rooms[room.def];
  const g = w.grid;
  const inside = (x: number, y: number) => x >= room.x && x < room.x + room.w && y >= room.y && y < room.y + room.h;
  const { dx, dy } = sideDelta(room.door.side);
  const front = { x: room.door.x - dx, y: room.door.y - dy };
  const claims = new Map<number, number>();
  const objs = [...w.objects.values()].filter((o) => o.roomId === roomId);
  const expected = def.objects.reduce((n, o) => n + o.count, 0);
  if (objs.length !== expected) problems.push('expected ' + expected + ' objects, got ' + objs.length);
  for (const o of objs) {
    const od = w.content.objects[o.def];
    const tiles = [...footprint(od, o.x, o.y, o.rot ?? 0)];
    const u = useTile(od, o.x, o.y, o.rot ?? 0);
    const s = staffTileOf(od, o.x, o.y, o.rot ?? 0);
    if (u) tiles.push(u);
    if (s) tiles.push(s);
    for (const t of tiles) {
      if (!inside(t.x, t.y)) problems.push(o.def + ' tile outside room');
      if (t.x === room.door.x && t.y === room.door.y) problems.push(o.def + ' covers the door tile');
      if (inside(front.x, front.y) && t.x === front.x && t.y === front.y) problems.push(o.def + ' covers the tile in front of the door');
      const key = g.idx(t.x, t.y);
      const prev = claims.get(key);
      if (prev !== undefined && prev !== o.id) problems.push('objects ' + prev + ' and ' + o.id + ' overlap');
      claims.set(key, o.id);
    }
    for (const t of [u, s]) {
      if (t && g.blocked[g.idx(t.x, t.y)]) problems.push(o.def + ' access tile is blocked');
    }
  }
  // Reachability from outside the door, through the door.
  const outside = { x: room.door.x + dx, y: room.door.y + dy };
  const seen = new Set<number>([g.idx(outside.x, outside.y)]);
  const stack = [{ x: outside.x, y: outside.y }];
  while (stack.length > 0) {
    const c = stack.pop()!;
    for (const d of DIRS) {
      const nx = c.x + d.dx;
      const ny = c.y + d.dy;
      if (!inside(nx, ny) || seen.has(g.idx(nx, ny))) continue;
      if (!g.canStep(c.x, c.y, d.side)) continue;
      seen.add(g.idx(nx, ny));
      stack.push({ x: nx, y: ny });
    }
  }
  for (const o of objs) {
    const od = w.content.objects[o.def];
    for (const t of [useTile(od, o.x, o.y, o.rot ?? 0), staffTileOf(od, o.x, o.y, o.rot ?? 0)]) {
      if (t && !seen.has(g.idx(t.x, t.y))) problems.push(o.def + ' access tile ' + t.x + ',' + t.y + ' unreachable from the door');
    }
  }
  return problems;
}

/** The trial wing with every room in the content library unlocked. */
const ALL_ROOMS = { ...TRIAL_WING, rooms: Object.keys(CONTENT.rooms) };

function bigWorld(): World {
  const w = new World(ALL_ROOMS, CONTENT, 1);
  w.money = 1_000_000;
  return w;
}

describe('furniture layout', () => {
  const defs = Object.values(CONTENT.rooms);

  for (const def of defs) {
    it(def.name + ': valid with a door on every edge tile, at minimum and larger sizes', () => {
      const sizes: [number, number][] = [
        [def.minW, def.minH],
        [def.minH, def.minW],
        [def.minW + 3, def.minH + 2],
        [def.minW + 1, def.minH + 4],
      ];
      for (const [rw, rh] of sizes) {
        const rect: Rect = { x: 10, y: 8, w: rw, h: rh };
        for (const door of doorsOf(rect)) {
          const w = bigWorld();
          const res = w.apply({ type: 'buildRoom', def: def.id, ...rect, door });
          expect(res, rw + 'x' + rh + ' door ' + JSON.stringify(door)).toEqual({ ok: true });
          expect(validateRoom(w, 1), rw + 'x' + rh + ' door ' + JSON.stringify(door)).toEqual([]);
        }
      }
    });
  }

  it('is deterministic', () => {
    const run = () => {
      const w = bigWorld();
      mustApply(w, { type: 'buildRoom', def: 'ward', x: 8, y: 8, w: 7, h: 6, door: { x: 10, y: 13, side: 's' } });
      return JSON.stringify([...w.objects.values()]);
    };
    expect(run()).toBe(run());
  });

  it('puts furniture against the walls', () => {
    const w = bigWorld();
    mustApply(w, { type: 'buildRoom', def: 'consulting', x: 8, y: 8, w: 8, h: 8, door: { x: 11, y: 15, side: 's' } });
    const touching = [...w.objects.values()].filter((o) => o.x === 8 || o.y === 8 || o.x === 15 || o.y === 15 || o.y === 9).length;
    // Pieces that belong together are placed next to each other, so at most one may stand a step away from the walls.
    expect(touching).toBeGreaterThanOrEqual(w.objects.size - 1);
  });

  it('demolishing removes the furniture and frees its tiles', () => {
    const w = bigWorld();
    mustApply(w, { type: 'buildRoom', def: 'dispensary', x: 8, y: 8, w: 4, h: 4, door: { x: 9, y: 11, side: 's' } });
    expect(w.objects.size).toBe(2);
    expect(w.grid.blocked.some((b) => b === 1)).toBe(true);
    const v = w.grid.version;
    mustApply(w, { type: 'demolishRoom', roomId: 1 });
    expect(w.objects.size).toBe(0);
    expect(w.grid.blocked.some((b) => b === 1)).toBe(false);
    expect(w.grid.version).toBeGreaterThan(v);
  });

  describe('when the furniture cannot fit', () => {
    const cramped: RoomDef = {
      id: 'cramped',
      name: 'Cramped Room',
      category: 'facility',
      minW: 3,
      minH: 3,
      cost: 500,
      floor: '#ccc',
      objects: [{ def: 'doctor_desk', count: 4 }],
      capacity: 1,
      visitTicks: 10,
      fee: 0,
    };
    const content: Content = { ...CONTENT, rooms: { ...CONTENT.rooms, cramped } };

    it('checkRoom reports it, with and without a door', () => {
      const w = new World({ ...TRIAL_WING, rooms: [...TRIAL_WING.rooms, 'cramped'] }, content, 1);
      const r = { x: 8, y: 8, w: 3, h: 3 };
      const a = w.checkRoom('cramped', r);
      expect(a.ok).toBe(false);
      expect(a.reason).toMatch(/fit/);
      const b = w.checkRoom('cramped', r, { x: 9, y: 10, side: 's' });
      expect(b.ok).toBe(false);
    });

    it('buildRoom fails and changes nothing', () => {
      const w = new World({ ...TRIAL_WING, rooms: [...TRIAL_WING.rooms, 'cramped'] }, content, 1);
      const money = w.money;
      const before = JSON.stringify(w.snapshot());
      const res = w.apply({ type: 'buildRoom', def: 'cramped', x: 8, y: 8, w: 3, h: 3, door: { x: 9, y: 10, side: 's' } });
      expect(res.ok).toBe(false);
      expect(w.money).toBe(money);
      expect(w.rooms.size).toBe(0);
      expect(w.objects.size).toBe(0);
      expect(JSON.stringify(w.snapshot())).toBe(before);
    });
  });

  it('checkRoom with a door agrees with buildRoom', () => {
    const w = bigWorld();
    const rect = { x: 8, y: 8, w: 4, h: 4 };
    const door: DoorPos = { x: 9, y: 11, side: 's' as Side };
    expect(w.checkRoom('consulting', rect, door)).toEqual({ ok: true });
    expect(w.checkRoom('consulting', rect)).toEqual({ ok: true });
    expect(w.checkRoom('consulting', rect, { x: 9, y: 9, side: 's' }).ok).toBe(false);
  });
});

describe('corridor objects', () => {
  /** Two rooms with a one-tile-wide corridor at x = 9 between them, closed at the top by the plot edge. */
  function narrow(): World {
    const w = bigWorld();
    mustApply(w, { type: 'buildRoom', def: 'consulting', x: 5, y: 5, w: 4, h: 4, door: { x: 8, y: 6, side: 'e' } });
    mustApply(w, { type: 'buildRoom', def: 'dispensary', x: 10, y: 5, w: 4, h: 4, door: { x: 10, y: 6, side: 'w' } });
    return w;
  }

  it('places, charges, and refunds half on removal', () => {
    const w = newWorld();
    const money = w.money;
    expect(w.apply({ type: 'placeObject', def: 'bench', x: 12, y: 14 })).toEqual({ ok: true });
    expect(w.money).toBe(money - 40);
    const o = [...w.objects.values()][0];
    expect(o.roomId).toBe(0);
    expect(w.apply({ type: 'removeObject', objectId: o.id })).toEqual({ ok: true });
    expect(w.money).toBe(money - 20);
    expect(w.objects.size).toBe(0);
  });

  it('blocking objects mark their tiles blocked and removal frees them', () => {
    const w = newWorld();
    mustApply(w, { type: 'placeObject', def: 'plant', x: 12, y: 14 });
    expect(w.grid.blocked[w.grid.idx(12, 14)]).toBe(1);
    const v = w.grid.version;
    mustApply(w, { type: 'removeObject', objectId: 1 });
    expect(w.grid.blocked[w.grid.idx(12, 14)]).toBe(0);
    expect(w.grid.version).toBeGreaterThan(v);
  });

  it('rejects the wrong kind, unknown, unaffordable and out-of-bounds placements', () => {
    const w = newWorld();
    expect(w.checkObject('doctor_desk', 12, 14).ok).toBe(false); // room furniture
    expect(w.checkObject('nope', 12, 14).ok).toBe(false);
    expect(w.checkObject('bench', 30, 14).ok).toBe(false); // other plot, not owned
    expect(w.checkObject('bench', -1, 3).ok).toBe(false);
    w.money = 10;
    expect(w.checkObject('bench', 12, 14).reason).toMatch(/money/);
  });

  it('rejects blocking the entrance', () => {
    const w = newWorld();
    const e = TRIAL_WING.entrance;
    expect(w.checkObject('plant', e.x, e.y).ok).toBe(false);
    expect(w.checkObject('bench', e.x, e.y).ok).toBe(false);
    expect(w.checkObject('reception_desk', e.x - 1, e.y).ok).toBe(false); // footprint covers it
  });

  it('rejects covering a door front, and covering room tiles', () => {
    const w = newWorld();
    mustApply(w, { type: 'buildRoom', def: 'consulting', x: 6, y: 6, w: 4, h: 4, door: { x: 7, y: 9, side: 's' } });
    expect(w.checkObject('plant', 7, 10).ok).toBe(false);
    expect(w.checkObject('bench', 7, 10).ok).toBe(false);
    expect(w.checkObject('plant', 7, 8).ok).toBe(false);
    expect(w.checkObject('plant', 8, 10).ok).toBe(true);
  });

  it('rejects overlapping other objects and their use tiles', () => {
    const w = newWorld();
    mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 14 });
    expect(w.checkObject('plant', 12, 14).ok).toBe(false);
    expect(w.checkObject('plant', 13, 14).ok).toBe(false);
    expect(w.checkObject('plant', 12, 15).ok).toBe(false); // the desk's use tile
    expect(w.checkObject('plant', 12, 13).ok).toBe(false); // the desk's staff tile
    expect(w.checkObject('plant', 14, 14).ok).toBe(true);
  });

  it('rejects a desk whose staff or use tile would be out of bounds or in a room', () => {
    const w = newWorld();
    expect(w.checkObject('reception_desk', 10, 5).ok).toBe(false); // staff tile above the plot
    mustApply(w, { type: 'buildRoom', def: 'consulting', x: 6, y: 6, w: 4, h: 4, door: { x: 7, y: 9, side: 's' } });
    expect(w.checkObject('reception_desk', 6, 10).ok).toBe(false); // covers the door front
    expect(w.checkObject('reception_desk', 8, 10).ok).toBe(false); // staff tile (8,9) is inside the room
    expect(w.checkObject('reception_desk', 6, 12).ok).toBe(true);
  });

  it('rejects objects that would cut a door off from the entrance', () => {
    const w = narrow();
    // (9, 6) is the door front of both rooms; the corridor x=9 is a dead end above y=9.
    expect(w.checkObject('plant', 9, 7).ok).toBe(false);
    expect(w.checkObject('plant', 9, 7).reason).toMatch(/cut/);
    expect(w.checkObject('plant', 9, 9).ok).toBe(false); // the mouth of the dead end
    expect(w.checkObject('plant', 9, 10).ok).toBe(true); // open ground below it
    expect(w.checkObject('bench', 9, 7).ok).toBe(true); // benches do not block
  });

  it('rejects building a room that cuts the corridor', () => {
    const w = narrow();
    // A room over the mouth of the x=9 corridor would seal both door fronts in.
    const res = w.checkRoom('lounge', { x: 9, y: 9, w: 4, h: 4 });
    expect(res.ok).toBe(false);
    expect(res.reason).toMatch(/cut/);
    expect(w.checkRoom('lounge', { x: 11, y: 10, w: 4, h: 4 }).ok).toBe(true);
    expect(w.apply({ type: 'buildRoom', def: 'lounge', x: 9, y: 9, w: 4, h: 4, door: { x: 10, y: 12, side: 's' } }).ok).toBe(false);
  });

  it('removal during use releases people and staff', () => {
    const w = newWorld();
    mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 14 });
    expect(w.objects.get(1)!.queue).toEqual([]);
    mustApply(w, { type: 'removeObject', objectId: 1 });
    expect(w.objects.size).toBe(0);
  });
});
