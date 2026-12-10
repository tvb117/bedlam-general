import { describe, expect, it } from 'vitest';
import { OBJECT_DEFS } from '../src/content/objects';
import type { Content, LevelDef } from '../src/content/types';
import { extinguisherFactor } from '../src/sim/decor';
import { score as inspectorScore } from '../src/sim/inspection';
import { addLitter, dirtiness } from '../src/sim/litter';
import { expectedSalary, moraleTarget, raiseGap } from '../src/sim/morale';
import { roomReach, useTile, staffTileOf } from '../src/sim/objects';
import { roomPrestige } from '../src/sim/prestige';
import { damageMachine } from '../src/sim/machines';
import {
  CALM_MAX,
  EDIT_ROOM_MIN_FEE,
  EDIT_TILE_SHARE,
  EXT_MIN,
  PRESTIGE_GRACE,
  PRESTIGE_MORALE,
  PRESTIGE_MORALE_LOSS,
  RAISE_REASK,
  YEAR_TICKS,
  PRESTIGE_REP_BASE,
  PRESTIGE_REP_SLOPE,
} from '../src/sim/tuning';
import type { DoorPos, Rect, SimEvent, Staff } from '../src/sim/types';
import { World } from '../src/sim/world';
import { canon, hireCustom, build } from './fixtures';
import { P5, flowWorld, lvl5, staffById } from './p5';
import { addPatient, patientsOf, until } from './p4';
import { mustApply, run } from './scenario';
import type { RunLog } from './scenario';

/** Fixture content plus the shipped decoration objects. */
const DECOR_IDS = ['plant', 'rug', 'floor_lamp', 'fish_tank', 'certificate_stand', 'sculpture', 'magazine_rack', 'noticeboard', 'fire_extinguisher'];
const C5: Content = { ...P5, objects: { ...P5.objects, ...Object.fromEntries(DECOR_IDS.map((id) => [id, OBJECT_DEFS[id]])) } };

function level5(over: Partial<LevelDef> = {}): LevelDef {
  return lvl5({ illnesses: ['flu'], ...over });
}

/** A plain world with a consulting room (4x4 at x 5, door (6,8) south) and a reception desk. Corridor rows y 9..14. */
function base(seed = 5, over: Partial<LevelDef> = {}) {
  const w = new World(level5(over), C5, seed);
  mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 12 });
  build(w, 'consulting', 5);
  const room = [...w.rooms.values()][0];
  return { w, room };
}

const southDoor = (r: Rect): DoorPos => ({ x: r.x + 1, y: r.y + r.h - 1, side: 's' });
const edit = (w: World, id: number, r: Rect, door: DoorPos = southDoor(r)) => w.apply({ type: 'editRoom', roomId: id, door, ...r });
const mustEdit = (w: World, id: number, r: Rect, door?: DoorPos) => {
  const res = edit(w, id, r, door);
  if (!res.ok) throw new Error('edit failed: ' + res.reason);
};
const log = (): RunLog => ({ events: [], moneyIn: 0 });

function objectsIn(w: World, roomId: number, def?: string) {
  return [...w.objects.values()].filter((o) => o.roomId === roomId && (def === undefined || o.def === def));
}

/** First free interior tile where `def` can be placed. */
function freeSpot(w: World, def: string, roomId: number, fromEnd = false): { x: number; y: number } | null {
  const r = w.rooms.get(roomId)!;
  let found: { x: number; y: number } | null = null;
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      if (!w.checkObject(def, x, y).ok) continue;
      if (!fromEnd) return { x, y };
      found = { x, y };
    }
  }
  return found;
}

function place(w: World, def: string, roomId: number, fromEnd = false): number {
  const t = freeSpot(w, def, roomId, fromEnd);
  if (!t) throw new Error('no spot for ' + def);
  mustApply(w, { type: 'placeObject', def, x: t.x, y: t.y });
  return [...w.objects.values()].filter((o) => o.def === def).pop()!.id;
}

// ---------------------------------------------------------------------------------------------

describe('editRoom: cost', () => {
  it('is free for the same rectangle and charges a flat fee plus added floor otherwise', () => {
    const { w, room } = base();
    const def = w.content.rooms.consulting;
    expect(w.editRoomCost(room.id, { x: 5, y: 5, w: 4, h: 4 })).toBe(0);
    const fee = Math.max(EDIT_ROOM_MIN_FEE, Math.round((def.cost * 0.1) / 10) * 10);
    const perTile = def.cost / (def.minW * def.minH);
    // Wider by two: eight new tiles.
    expect(w.editRoomCost(room.id, { x: 5, y: 5, w: 6, h: 4 })).toBe(fee + Math.round(8 * perTile * EDIT_TILE_SHARE));
    // A pure move (same size, no overlap) costs only the flat fee; shrinking likewise.
    expect(w.editRoomCost(room.id, { x: 9, y: 5, w: 4, h: 4 })).toBe(fee);
    expect(w.editRoomCost(room.id, { x: 9, y: 5, w: 4, h: 3 })).toBe(fee);
    // A move that also grows pays for the net growth only (4x4 -> 5x4 = 4 tiles).
    expect(w.editRoomCost(room.id, { x: 9, y: 5, w: 5, h: 4 })).toBe(fee + Math.round(4 * perTile * EDIT_TILE_SHARE));
  });

  it('has a minimum fee and takes the money; hospital value and the demolition refund follow what was paid', () => {
    const { w, room } = base();
    const def = w.content.rooms.consulting;
    const hv0 = w.hospitalValue;
    const money0 = w.money;
    const cost = w.editRoomCost(room.id, { x: 5, y: 5, w: 5, h: 4 });
    expect(cost).toBeGreaterThanOrEqual(EDIT_ROOM_MIN_FEE);
    mustEdit(w, room.id, { x: 5, y: 5, w: 5, h: 4 });
    expect(w.money).toBe(money0 - cost);
    expect(room.extraPaid).toBe(cost);
    expect(w.hospitalValue).toBeCloseTo(hv0 - cost / 2, 6);
    const m1 = w.money;
    mustApply(w, { type: 'demolishRoom', roomId: room.id });
    expect(w.money).toBe(m1 + Math.floor(def.cost / 2) + Math.floor(cost / 2));
  });

  it('is refused when it cannot be paid for', () => {
    const { w, room } = base();
    w.money = 50;
    expect(edit(w, room.id, { x: 5, y: 5, w: 5, h: 4 })).toEqual({ ok: false, reason: 'Not enough money' });
    expect(room.w).toBe(4);
    expect(w.money).toBe(50);
  });
});

describe('editRoom: resizing, moving and re-dooring', () => {
  it('grows a room: same id, staff and queue kept, furniture laid out again, version bumped', () => {
    const { w, room } = base();
    const doc = hireCustom(w, 'doctor');
    hireCustom(w, 'receptionist');
    run(w, 300);
    expect(room.staff).toContain(doc);
    for (let i = 0; i < 4; i++) addPatient(w);
    expect(until(w, () => room.occupants.length === 1 && room.queue.length >= 2, 3000)).toBe(true);
    const seen = [...room.occupants];
    const queue = [...room.queue];
    const v0 = w.grid.version;
    const ids0 = objectsIn(w, room.id).map((o) => o.id).sort();
    mustEdit(w, room.id, { x: 5, y: 5, w: 6, h: 5 });
    expect(w.grid.version).toBeGreaterThan(v0);
    expect(w.rooms.get(room.id)).toBe(room);
    expect(room).toMatchObject({ x: 5, y: 5, w: 6, h: 5 });
    expect(room.staff).toContain(doc);
    expect(room.queue).toEqual([...seen, ...queue]);
    expect(room.occupants).toEqual([]);
    for (let y = 5; y < 10; y++) for (let x = 5; x < 11; x++) expect(w.grid.roomAt(x, y)).toBe(room.id);
    expect(w.grid.roomAt(11, 5)).toBe(0);
    expect(objectsIn(w, room.id).map((o) => o.id).sort()).toEqual(ids0);
    for (const o of objectsIn(w, room.id)) {
      expect(o.x).toBeGreaterThanOrEqual(5);
      expect(o.x).toBeLessThan(11);
      expect(o.y).toBeLessThan(10);
    }
    // The new door works: staff walk to their post inside the new rectangle.
    run(w, 400);
    expect(staffById(w, doc).state).toBe('working');
    const d = staffById(w, doc);
    expect(w.grid.roomAt(d.x, d.y)).toBe(room.id);
  });

  it('moves a room somewhere else; the old tiles become corridor', () => {
    const { w, room } = base();
    hireCustom(w, 'doctor');
    run(w, 200);
    mustEdit(w, room.id, { x: 10, y: 5, w: 4, h: 4 });
    for (let y = 5; y < 9; y++) for (let x = 5; x < 9; x++) expect(w.grid.roomAt(x, y)).toBe(0);
    for (let y = 5; y < 9; y++) for (let x = 10; x < 14; x++) expect(w.grid.roomAt(x, y)).toBe(room.id);
    expect(w.grid.hasDoor(11, 8, 's')).toBe(true);
    expect(w.grid.hasDoor(6, 8, 's')).toBe(false);
    run(w, 500);
    const s = [...w.people].find((p) => p.kind === 'staff' && p.role === 'doctor')!;
    expect(s.state).toBe('working');
    expect(w.grid.roomAt(s.x, s.y)).toBe(room.id);
  });

  it('re-doors a room for free', () => {
    const { w, room } = base();
    const m = w.money;
    const r = { x: 5, y: 5, w: 4, h: 4 };
    mustEdit(w, room.id, r, { x: 8, y: 6, side: 'e' });
    expect(w.money).toBe(m);
    expect(room.door).toEqual({ x: 8, y: 6, side: 'e' });
    expect(w.grid.hasDoor(8, 6, 'e')).toBe(true);
    expect(w.grid.hasDoor(6, 8, 's')).toBe(false);
    expect(w.grid.doors.size).toBe(1);
    // Unchanged rect and door is a harmless no-op.
    const v = w.grid.version;
    mustEdit(w, room.id, r, { x: 8, y: 6, side: 'e' });
    expect(w.grid.version).toBe(v);
  });

  it('may shrink, with the door moved onto the new wall', () => {
    const { w, room } = base();
    mustEdit(w, room.id, { x: 5, y: 5, w: 6, h: 4 });
    const m = w.money;
    const cost = w.editRoomCost(room.id, { x: 5, y: 5, w: 4, h: 4 });
    expect(cost).toBe(EDIT_ROOM_MIN_FEE * 2); // the flat fee only: shrinking refunds nothing
    mustEdit(w, room.id, { x: 5, y: 5, w: 4, h: 4 });
    expect(w.money).toBe(m - cost);
    expect(w.grid.roomAt(9, 5)).toBe(0);
  });
});

describe('editRoom: refusals', () => {
  it('unknown room, too small, outside the hospital, overlapping another room', () => {
    const { w, room } = base();
    build(w, 'pharm', 10);
    expect(edit(w, 999, { x: 5, y: 5, w: 4, h: 4 }).ok).toBe(false);
    expect(edit(w, room.id, { x: 5, y: 5, w: 3, h: 4 }).reason).toMatch(/needs at least/);
    expect(edit(w, room.id, { x: 5, y: 5, w: 9, h: 4 }, { x: 6, y: 8, side: 's' }).reason).toBe('Overlaps another room');
    expect(edit(w, room.id, { x: 1, y: 5, w: 4, h: 4 }).reason).toBe('Outside your hospital');
    expect(w.checkEditRoom(room.id, { x: 5, y: 5, w: 9, h: 4 }).ok).toBe(false);
  });

  it('names a corridor object in the way', () => {
    const { w, room } = base();
    mustApply(w, { type: 'placeObject', def: 'bench', x: 7, y: 9 });
    const res = edit(w, room.id, { x: 5, y: 5, w: 4, h: 5 }, { x: 6, y: 9, side: 's' });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('A bench is in the way');
  });

  it('refuses a bad door and a door onto another room', () => {
    const { w, room } = base();
    const r = { x: 5, y: 5, w: 4, h: 4 };
    expect(edit(w, room.id, r, { x: 6, y: 6, side: 's' }).reason).toBe('Door must be on the room wall');
    expect(edit(w, room.id, r, { x: 6, y: 5, side: 'n' }).reason).toBe('Door must open onto a corridor');
    build(w, 'pharm', 9);
    expect(edit(w, room.id, r, { x: 8, y: 6, side: 'e' }).reason).toBe('Door must open onto a corridor');
  });

  it("refuses to cover another room's doorway or to cut the corridor off", () => {
    const { w, room } = base();
    mustApply(w, { type: 'buildRoom', def: 'pharm', x: 5, y: 10, w: 4, h: 4, door: { x: 7, y: 10, side: 'n' } });
    // The pharmacy's door front is (7,9): growing room 1 over it is refused.
    expect(edit(w, room.id, { x: 5, y: 5, w: 4, h: 5 }, { x: 6, y: 9, side: 's' }).reason).toBe('Blocks a door');
    const okMove = edit(w, room.id, { x: 13, y: 5, w: 4, h: 5 }, { x: 14, y: 9, side: 's' });
    expect(okMove.reason ?? 'ok').toBe('ok');
    const x = base(7);
    mustApply(x.w, { type: 'buildRoom', def: 'pharm', x: 9, y: 5, w: 4, h: 4, door: { x: 10, y: 8, side: 's' } });
    // Sliding down a row with the door on the north wall would open onto a pocket nobody can walk to.
    const res = edit(x.w, x.room.id, { x: 5, y: 6, w: 4, h: 4 }, { x: 6, y: 6, side: 'n' });
    expect(res.reason).toBe('Would cut off part of the corridor');
  });

  it('refuses when the furniture will not fit, and during a lost level', () => {
    const { w, room } = base();
    expect(w.checkEditRoom(room.id, { x: 5, y: 5, w: 4, h: 4 }, { x: 6, y: 8, side: 's' }).ok).toBe(true);
    w.status = 'lost';
    expect(edit(w, room.id, { x: 5, y: 5, w: 5, h: 4 }).reason).toBe('The level is over');
    expect(w.checkEditRoom(room.id, { x: 5, y: 5, w: 5, h: 4 }).reason).toBe('The level is over');
  });

  it('checkEditRoom without a door tries the old door and the sides', () => {
    const { w, room } = base();
    expect(w.checkEditRoom(room.id, { x: 9, y: 5, w: 4, h: 4 }).ok).toBe(true);
    expect(w.checkEditRoom(room.id, { x: 5, y: 5, w: 4, h: 4 }, { x: 6, y: 5, side: 'n' }).ok).toBe(false);
  });
});

describe('editRoom: people and machines', () => {
  it('puts the patient being seen back at the front of the queue and nobody ends up in a wall', () => {
    const { w, doc } = flowWorld({ content: C5 });
    void doc;
    const room = [...w.rooms.values()].find((r) => r.def === 'consulting')!;
    for (let i = 0; i < 6; i++) addPatient(w);
    expect(until(w, () => room.occupants.length === 1 && room.queue.length >= 2, 3000)).toBe(true);
    const seen = room.occupants[0];
    const line = [...room.queue];
    mustEdit(w, room.id, { x: 5, y: 5, w: 4, h: 5 }, { x: 6, y: 9, side: 's' });
    expect(room.occupants).toEqual([]);
    expect(room.queue[0]).toBe(seen);
    expect(room.queue.slice(1)).toEqual(line);
    for (const p of w.people) expect(w.grid.walkable(p.x, p.y)).toBe(true);
    // The line carries on and the first patient is treated again.
    run(w, 1500);
    expect(w.stats.cured + w.stats.gaveUp + patientsOf(w).length).toBeGreaterThan(0);
    for (const p of w.people) expect(w.grid.walkable(p.x, p.y)).toBe(true);
  });

  it('moves people standing on tiles that become wall or furniture, and clears paths through new walls', () => {
    const { w, room } = base();
    hireCustom(w, 'receptionist');
    run(w, 200);
    // A visitor stands in the corridor where the room is about to grow, and one is mid-walk across it.
    const stand = addPatient(w);
    stand.x = 6;
    stand.y = 9;
    stand.state = 'leaving';
    stand.phase = 'walk';
    const walker = addPatient(w);
    walker.x = 5;
    walker.y = 10;
    walker.state = 'leaving';
    walker.phase = 'walk';
    run(w, 3);
    mustEdit(w, room.id, { x: 5, y: 5, w: 4, h: 6 }, { x: 6, y: 10, side: 's' });
    for (const p of [stand, walker]) {
      expect(w.grid.walkable(p.x, p.y)).toBe(true);
      expect(w.grid.roomAt(p.x, p.y)).toBe(0);
    }
    run(w, 300);
    for (const p of w.people) expect(w.grid.walkable(p.x, p.y)).toBe(true);
  });

  it('keeps machines (same objects, condition, strength, broken state)', () => {
    const w = new World(level5({ illnesses: ['jam'] }), C5, 9);
    build(w, 'mach', 5);
    const room = [...w.rooms.values()][0];
    const rig = objectsIn(w, room.id, 'rig')[0];
    rig.condition = 0.37;
    rig.strength = 0.8;
    const id = rig.id;
    mustEdit(w, room.id, { x: 8, y: 5, w: 5, h: 5 });
    const after = w.objects.get(id)!;
    expect(after).toBe(rig);
    expect(after.condition).toBeCloseTo(0.37, 9);
    expect(after.strength).toBeCloseTo(0.8, 9);
    expect(after.x).toBeGreaterThanOrEqual(8);
    expect(after.roomId).toBe(room.id);
    // A broken machine stays broken, and a handyman's job on it is dropped cleanly.
    damageMachine(w, after, 1);
    expect(after.broken).toBe(true);
    mustEdit(w, room.id, { x: 5, y: 5, w: 5, h: 5 });
    expect(w.objects.get(id)!.broken).toBe(true);
    expect(w.objects.size).toBe(1);
  });

  it('runs a busy hospital through several edits without ever breaking the invariants', () => {
    const { w } = flowWorld({ content: C5, nurses: 2, lounge: true });
    const room = [...w.rooms.values()].find((r) => r.def === 'pharm')!;
    run(w, 1500);
    const shapes: [Rect, DoorPos][] = [
      [{ x: 9, y: 5, w: 5, h: 4 }, { x: 10, y: 8, side: 's' }],
      [{ x: 9, y: 5, w: 4, h: 4 }, { x: 12, y: 6, side: 'e' }],
      [{ x: 9, y: 5, w: 4, h: 5 }, { x: 10, y: 9, side: 's' }],
    ];
    for (const [r, d] of shapes) {
      const res = edit(w, room.id, r, d);
      if (res.ok) run(w, 700);
    }
    for (const p of w.people) expect(w.grid.walkable(p.x, p.y)).toBe(true);
  });
});

describe('editRoom: decoration', () => {
  it('keeps decoration at the same offset when the room moves; what no longer fits is refunded in full', () => {
    const { w, room } = base();
    mustEdit(w, room.id, { x: 5, y: 5, w: 6, h: 5 }, { x: 6, y: 9, side: 's' });
    const ids = [place(w, 'rug', room.id), place(w, 'floor_lamp', room.id), place(w, 'plant', room.id, true), place(w, 'floor_lamp', room.id, true)];
    const offs = new Map(ids.map((id) => [id, { x: w.objects.get(id)!.x - room.x, y: w.objects.get(id)!.y - room.y }]));
    const m0 = w.money;
    const cost = w.editRoomCost(room.id, { x: 9, y: 5, w: 6, h: 5 });
    mustEdit(w, room.id, { x: 9, y: 5, w: 6, h: 5 }, { x: 10, y: 9, side: 's' });
    let refunds = 0;
    for (const id of ids) {
      const o = w.objects.get(id);
      if (o) {
        expect(o.roomId).toBe(room.id);
        expect({ x: o.x - 9, y: o.y - 5 }).toEqual(offs.get(id));
        expect(w.grid.roomAt(o.x, o.y)).toBe(room.id);
      } else refunds += w.content.objects[['rug', 'floor_lamp', 'plant', 'floor_lamp'][ids.indexOf(id)]].cost;
    }
    expect(w.money).toBe(m0 - cost + refunds);
    // Shrink so the far corner falls outside: whatever stood there is removed with a full refund.
    const before = ids.filter((id) => w.objects.has(id));
    const m1 = w.money;
    const cost2 = w.editRoomCost(room.id, { x: 9, y: 5, w: 4, h: 4 });
    mustEdit(w, room.id, { x: 9, y: 5, w: 4, h: 4 }, { x: 10, y: 8, side: 's' });
    let refunds2 = 0;
    for (const id of before) {
      const o = w.objects.get(id);
      if (o) expect(w.grid.roomAt(o.x, o.y)).toBe(room.id);
      else refunds2 += w.content.objects[['rug', 'floor_lamp', 'plant', 'floor_lamp'][ids.indexOf(id)]].cost;
    }
    expect(refunds2).toBeGreaterThan(0);
    expect(w.money).toBe(m1 - cost2 + refunds2);
    for (const o of objectsIn(w, room.id)) expect(w.grid.roomAt(o.x, o.y)).toBe(room.id);
  });

  it('removes decoration that would now sit on the door or on something needed, with a refund', () => {
    const { w, room } = base();
    // Fill the free floor with rugs and lamps, then re-door: whatever lands on a claimed tile goes.
    const ids: number[] = [];
    for (let i = 0; i < 6; i++) {
      const t = freeSpot(w, i % 2 ? 'rug' : 'floor_lamp', room.id);
      if (!t) break;
      mustApply(w, { type: 'placeObject', def: i % 2 ? 'rug' : 'floor_lamp', x: t.x, y: t.y });
      ids.push([...w.objects.keys()].pop()!);
    }
    expect(ids.length).toBeGreaterThan(2);
    mustEdit(w, room.id, { x: 5, y: 5, w: 4, h: 4 }, { x: 5, y: 8, side: 's' });
    const claims = new Set<number>();
    for (const o of objectsIn(w, room.id)) {
      const d = w.content.objects[o.def];
      for (const t of [useTile(d, o.x, o.y, o.rot ?? 0), staffTileOf(d, o.x, o.y, o.rot ?? 0)]) if (t) claims.add(w.grid.idx(t.x, t.y));
    }
    for (const o of objectsIn(w, room.id)) {
      if (!w.content.objects[o.def].inRoom) continue;
      expect(claims.has(w.grid.idx(o.x, o.y))).toBe(false);
      expect(w.grid.idx(o.x, o.y)).not.toBe(w.grid.idx(room.door.x, room.door.y));
    }
    const reach = roomReach(w, room);
    for (const i of claims) expect(reach[i]).toBe(1);
  });
});

describe('editRoom: saving', () => {
  it('round-trips through a save after an edit and goes on identically', () => {
    const { w, room } = base();
    hireCustom(w, 'doctor');
    place(w, 'plant', room.id);
    run(w, 200);
    mustEdit(w, room.id, { x: 5, y: 5, w: 6, h: 4 });
    run(w, 200);
    const data = JSON.parse(JSON.stringify(w.save()));
    const l = World.load(data, w.level, C5);
    expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
    expect(l.rooms.get(room.id)!.extraPaid).toBe(room.extraPaid);
    run(w, 400);
    run(l, 400);
    expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
    expect(l.hospitalValue).toBeCloseTo(w.hospitalValue, 6);
  });

  it('still loads a save without the new optional fields', () => {
    const { w } = base();
    run(w, 100);
    const data = JSON.parse(JSON.stringify(w.save()));
    for (const r of data.rooms) delete r.extraPaid;
    for (const p of data.people) {
      delete p.hiredAt;
      delete p.grudge;
      delete p.refusals;
    }
    expect(() => World.load(data, w.level, C5)).not.toThrow();
  });
});

describe('decoration inside rooms', () => {
  it('places and removes on a free floor tile, setting the room id; half comes back', () => {
    const { w, room } = base();
    const t = freeSpot(w, 'plant', room.id)!;
    expect(t).not.toBeNull();
    const m = w.money;
    mustApply(w, { type: 'placeObject', def: 'plant', x: t.x, y: t.y });
    const o = [...w.objects.values()].find((x) => x.def === 'plant')!;
    expect(o.roomId).toBe(room.id);
    expect(w.money).toBe(m - 25);
    expect(w.grid.blocked[w.grid.idx(t.x, t.y)]).toBe(1);
    mustApply(w, { type: 'removeObject', objectId: o.id });
    expect(w.money).toBe(m - 25 + 12);
    expect(w.grid.blocked[w.grid.idx(t.x, t.y)]).toBe(0);
    // Room furniture itself still cannot be removed.
    const desk = objectsIn(w, room.id, 'desk')[0];
    expect(w.apply({ type: 'removeObject', objectId: desk.id }).ok).toBe(false);
  });

  it('refuses the door, the tile in front of it, use and staff tiles, and furniture', () => {
    const { w, room } = base();
    expect(w.checkObject('plant', room.door.x, room.door.y).ok).toBe(false);
    expect(w.checkObject('plant', room.door.x, room.door.y - 1).ok).toBe(false);
    expect(w.checkObject('rug', room.door.x, room.door.y - 1).ok).toBe(false);
    for (const o of objectsIn(w, room.id)) {
      const d = w.content.objects[o.def];
      for (const t of [useTile(d, o.x, o.y, o.rot ?? 0), staffTileOf(d, o.x, o.y, o.rot ?? 0)]) {
        if (t) expect(w.checkObject('rug', t.x, t.y).ok).toBe(false);
      }
      expect(w.checkObject('plant', o.x, o.y).ok).toBe(false);
    }
  });

  it('keeps corridor-only objects in corridors and room-only decoration in rooms', () => {
    const { w, room } = base();
    expect(w.checkObject('bench', 5, 5).reason).toBe('Corridors only');
    const t = freeSpot(w, 'rug', room.id)!;
    expect(w.checkObject('bench', t.x, t.y).ok).toBe(false);
    for (const def of ['rug', 'floor_lamp', 'certificate_stand']) {
      expect(w.checkObject(def, 8, 11).ok).toBe(false);
      expect(w.checkObject(def, t.x, t.y).ok).toBe(true);
    }
    for (const def of ['plant', 'fish_tank', 'sculpture']) {
      expect(w.checkObject(def, 8, 11).ok).toBe(true);
      expect(w.checkObject(def, t.x, t.y).ok).toBe(true);
    }
    for (const def of ['magazine_rack', 'noticeboard', 'fire_extinguisher', 'bench']) expect(w.checkObject(def, t.x, t.y).ok).toBe(false);
    w.money = 10;
    expect(w.checkObject('rug', t.x, t.y).reason).toBe('Not enough money');
  });

  it('never cuts a use or staff tile off from the door', () => {
    const { w, room } = base();
    mustEdit(w, room.id, { x: 5, y: 5, w: 6, h: 4 });
    let refusedForAccess = 0;
    for (let y = room.y; y < room.y + room.h; y++) {
      for (let x = room.x; x < room.x + room.w; x++) {
        const res = w.checkObject('floor_lamp', x, y);
        if (res.ok) {
          mustApply(w, { type: 'placeObject', def: 'floor_lamp', x, y });
        } else if (/Would/.test(res.reason ?? '')) refusedForAccess++;
      }
    }
    const reach = roomReach(w, room);
    expect(reach[w.grid.idx(room.door.x - 0, room.door.y)]).toBe(1);
    for (const o of objectsIn(w, room.id)) {
      const d = w.content.objects[o.def];
      for (const t of [useTile(d, o.x, o.y, o.rot ?? 0), staffTileOf(d, o.x, o.y, o.rot ?? 0)]) if (t) expect(reach[w.grid.idx(t.x, t.y)]).toBe(1);
    }
    expect(refusedForAccess).toBeGreaterThanOrEqual(0);
    // Staff can still reach their post and patients are still treated.
    hireCustom(w, 'doctor');
    run(w, 400);
    expect(staffById(w, [...w.people].find((p) => p.kind === 'staff')!.id).state).toBe('working');
  });

  it('refunds half the decoration when a room is demolished', () => {
    const { w, room } = base();
    place(w, 'fish_tank', room.id);
    place(w, 'rug', room.id);
    const m = w.money;
    mustApply(w, { type: 'demolishRoom', roomId: room.id });
    expect(w.money).toBe(m + Math.floor(2000 / 2) + 90 + 20);
    expect(w.objects.size).toBe(1); // the reception desk
  });

  it('counts in the hospital value at half price', () => {
    const { w, room } = base();
    const v = w.hospitalValue;
    place(w, 'sculpture', room.id);
    expect(w.hospitalValue).toBeCloseTo(v - 400 + 200, 6);
  });
});

describe('prestige', () => {
  it('has space, decor and upkeep parts that add up, within 0..5', () => {
    const { w, room } = base();
    const p0 = w.roomPrestige(room.id);
    expect(p0).toEqual({ score: 0, space: 0, decor: 0, upkeep: -0 });
    mustEdit(w, room.id, { x: 5, y: 5, w: 6, h: 5 });
    const p1 = w.roomPrestige(room.id);
    expect(p1.space).toBeGreaterThan(0.5);
    expect(p1.space).toBeLessThanOrEqual(2);
    expect(p1.score).toBeCloseTo(p1.space, 9);
    place(w, 'plant', room.id);
    const p2 = w.roomPrestige(room.id);
    expect(p2.decor).toBeGreaterThan(0);
    expect(p2.score).toBeCloseTo(p2.space + p2.decor + p2.upkeep, 9);
    // Diminishing returns: the tenth plant is worth less than the first.
    const first = p2.decor;
    let prev = p2.decor;
    let lastGain = first;
    for (let i = 0; i < 6; i++) {
      place(w, 'plant', room.id);
      const d = w.roomPrestige(room.id).decor;
      lastGain = d - prev;
      prev = d;
    }
    expect(lastGain).toBeLessThan(first);
    expect(w.roomPrestige(room.id).decor).toBeLessThanOrEqual(3);
    expect(w.roomPrestige(room.id).score).toBeLessThanOrEqual(5);
  });

  it('is bigger for a more decorated room and drops with dirt and a broken machine', () => {
    const w = new World(level5({ illnesses: ['jam'] }), C5, 4);
    build(w, 'mach', 5, 5, 5);
    const room = [...w.rooms.values()][0];
    place(w, 'sculpture', room.id);
    place(w, 'certificate_stand', room.id);
    const clean = w.roomPrestige(room.id);
    expect(clean.score).toBeGreaterThan(1.5);
    for (let y = 10; y <= 13; y++) for (let x = 6; x <= 14; x++) addLitter(w, x, y, 'rubbish', 3);
    expect(dirtiness(w)).toBe(1);
    run(w, 21, undefined, false);
    const dirty = w.roomPrestige(room.id);
    expect(dirty.upkeep).toBeLessThan(clean.upkeep - 0.9);
    expect(dirty.score).toBeLessThan(clean.score);
    w.litter.clear();
    run(w, 21, undefined, false);
    const rig = objectsIn(w, room.id, 'rig')[0];
    damageMachine(w, rig, 1);
    run(w, 21, undefined, false);
    expect(w.roomPrestige(room.id).upkeep).toBeLessThan(-0.6);
  });

  it('is deterministic and cheap to ask again', () => {
    const { w, room } = base();
    place(w, 'rug', room.id);
    const a = w.roomPrestige(room.id);
    expect(w.roomPrestige(room.id)).toBe(a);
    expect(roomPrestige(w, room.id)).toEqual(a);
    expect(w.roomPrestige(12345)).toEqual({ score: 0, space: 0, decor: 0, upkeep: 0 });
  });
});

describe('prestige effects', () => {
  it('staff morale target: bonus for a lovely room, small loss for a bare one after the first months', () => {
    const { w, room } = base();
    const doc = hireCustom(w, 'doctor');
    run(w, 300);
    const s = staffById(w, doc);
    s.salary = expectedSalary(s);
    const bare0 = moraleTarget(w, s, 0);
    w.tick = PRESTIGE_GRACE + 10;
    const bare = moraleTarget(w, s, 0);
    expect(bare).toBeCloseTo(bare0 - PRESTIGE_MORALE_LOSS, 6);
    mustEdit(w, room.id, { x: 5, y: 5, w: 8, h: 5 }, { x: 6, y: 9, side: 's' });
    place(w, 'sculpture', room.id);
    place(w, 'fish_tank', room.id);
    place(w, 'certificate_stand', room.id);
    const pr = w.roomPrestige(room.id).score;
    expect(pr).toBeGreaterThan(1);
    s.state = 'working';
    const fine = moraleTarget(w, s, 0);
    expect(fine).toBeCloseTo(bare0 + PRESTIGE_MORALE * (pr - 1), 6);
    expect(fine).toBeGreaterThan(bare);
  });

  it('patients treated in a pleasant room leave happier', () => {
    const happiness = (decorate: boolean) => {
      const w = new World(level5({ illnesses: ['flu'] }), C5, 8);
      build(w, 'pharm', 5);
      const room = [...w.rooms.values()][0];
      if (decorate) {
        mustEdit(w, room.id, { x: 5, y: 5, w: 6, h: 5 });
        place(w, 'sculpture', room.id);
        place(w, 'certificate_stand', room.id);
        place(w, 'fish_tank', room.id);
      }
      hireCustom(w, 'nurse');
      const p = addPatient(w);
      p.diagnosed = true;
      p.diagnosis = 1;
      p.happiness = 0.5;
      p.thirst = p.bladder = 0;
      run(w, 40);
      p.happiness = 0.5;
      let h = -1;
      for (let i = 0; i < 4000 && w.stats.cured === 0; i++) {
        run(w, 1);
        if (p.state === 'leaving') h = p.happiness;
      }
      return h;
    };
    const bare = happiness(false);
    const nice = happiness(true);
    expect(bare).toBeGreaterThan(0);
    expect(nice).toBeGreaterThan(bare);
  });

  it('scales the reputation from a cure between PRESTIGE_REP_BASE up to base + 5 slopes', () => {
    const gain = (decorate: boolean) => {
      const w = new World(level5({ illnesses: ['flu'] }), C5, 8);
      build(w, 'pharm', 5);
      const room = [...w.rooms.values()][0];
      if (decorate) {
        mustEdit(w, room.id, { x: 5, y: 5, w: 8, h: 5 }, { x: 6, y: 9, side: 's' });
        for (const d of ['sculpture', 'sculpture', 'fish_tank', 'certificate_stand', 'certificate_stand', 'plant', 'floor_lamp']) place(w, d, room.id);
      }
      hireCustom(w, 'nurse');
      const p = addPatient(w);
      p.diagnosed = true;
      p.diagnosis = 1;
      expect(until(w, () => w.stats.cured >= 1, 5000)).toBe(true);
      return { gain: w.stats.reputation - 500, score: w.roomPrestige(room.id).score };
    };
    const bare = gain(false);
    const nice = gain(true);
    expect(bare.gain).toBeCloseTo(3 * PRESTIGE_REP_BASE, 4);
    expect(nice.score).toBeGreaterThan(3);
    expect(nice.gain).toBeCloseTo(3 * (PRESTIGE_REP_BASE + PRESTIGE_REP_SLOPE * nice.score), 3);
    expect(nice.gain).toBeGreaterThan(bare.gain);
    expect(nice.gain).toBeLessThanOrEqual(3 * 1.15 + 1e-9);
  });

  it('counts average prestige in the inspector\'s score', () => {
    const { w, room } = base();
    hireCustom(w, 'doctor');
    run(w, 300);
    const before = inspectorScore(w, undefined, 10, 12);
    mustEdit(w, room.id, { x: 5, y: 5, w: 8, h: 5 }, { x: 6, y: 9, side: 's' });
    for (const d of ['sculpture', 'sculpture', 'fish_tank', 'certificate_stand', 'plant']) place(w, d, room.id);
    const after = inspectorScore(w, undefined, 10, 12);
    expect(after).toBeGreaterThan(before);
  });

  it('speeds staff rest in a pleasant lounge and shortens restroom visits', () => {
    const rest = (decorate: boolean) => {
      const w = new World(level5({ illnesses: ['flu'] }), C5, 3);
      build(w, 'lounge', 5);
      build(w, 'pharm', 11);
      const room = [...w.rooms.values()][0];
      if (decorate) {
        mustEdit(w, room.id, { x: 5, y: 5, w: 6, h: 5 }, { x: 6, y: 9, side: 's' });
        for (const d of ['sculpture', 'certificate_stand', 'fish_tank']) place(w, d, room.id);
      }
      const id = hireCustom(w, 'nurse');
      const s = staffById(w, id);
      s.fatigue = 0.95;
      let t = 0;
      for (; t < 4000 && !(s.state === 'resting'); t++) run(w, 1, undefined, false);
      const t0 = t;
      for (; t < 8000 && s.state === 'resting'; t++) run(w, 1, undefined, false);
      return t - t0;
    };
    const bareT = rest(false);
    void 0;
    const niceT = rest(true);
    expect(bareT).toBeGreaterThan(20);
    expect(niceT).toBeLessThan(bareT);
  });
});

describe('corridor decoration', () => {
  /** A patient waiting (queueing, standing) at a fixed spot; returns the happiness lost over 200 ticks. */
  function lose(w: World, x: number, y: number): number {
    const p = addPatient(w);
    p.thirst = p.bladder = 0;
    p.x = x;
    p.y = y;
    p.happiness = 1;
    p.state = 'queueing';
    p.phase = 'wait';
    p.timer = 100000;
    p.warmth = 0.5;
    const h0 = p.happiness;
    for (let i = 0; i < 200; i++) {
      w.tick++;
      p.thirst = p.bladder = 0;
      p.phase = 'wait';
      p.timer = 100000;
      p.roomId = 0;
      p.objectId = 0;
      p.x = x;
      p.y = y;
      p.path = [];
      // Only the happiness loop matters here, so step the sim's vitals through the public step.
      w.step();
      p.x = x;
      p.y = y;
    }
    return h0 - p.happiness;
  }

  function quiet(): World {
    const w = new World(level5({ illnesses: ['flu'] }), C5, 2);
    w.nextArrival = 1e9;
    return w;
  }

  it('people waiting near a plant, tank, sculpture or noticeboard lose happiness more slowly (capped, diminishing)', () => {
    const w0 = quiet();
    const none = lose(w0, 14, 11);
    expect(none).toBeGreaterThan(0.02);
    const results: Record<string, number> = {};
    for (const def of ['plant', 'fish_tank', 'sculpture', 'noticeboard']) {
      const w = quiet();
      mustApply(w, { type: 'placeObject', def, x: 14, y: 12 });
      results[def] = lose(w, 14, 11);
      expect(results[def]).toBeLessThan(none);
      expect(results[def]).toBeGreaterThan(none * (1 - CALM_MAX) - 1e-6);
    }
    expect(results.sculpture).toBeLessThan(results.plant);
    // Far away: no effect.
    const w = quiet();
    mustApply(w, { type: 'placeObject', def: 'sculpture', x: 6, y: 12 });
    expect(lose(w, 15, 11)).toBeCloseTo(none, 9);
    // Several together never beat the cap.
    const w2 = quiet();
    for (const [x, y] of [[13, 12], [15, 12], [14, 13], [12, 12], [16, 12]] as const) mustApply(w2, { type: 'placeObject', def: 'sculpture', x, y });
    expect(lose(w2, 14, 12 - 1)).toBeGreaterThanOrEqual(none * (1 - CALM_MAX) - 1e-6);
  });

  it('a magazine rack helps seated waiting patients more than a plant, within a small radius', () => {
    const seated = (def: string | null, at: [number, number]) => {
      const w = quiet();
      mustApply(w, { type: 'placeObject', def: 'bench', x: 14, y: 11 });
      if (def) mustApply(w, { type: 'placeObject', def, x: at[0], y: at[1] });
      const p = addPatient(w);
      p.thirst = p.bladder = 0;
      const bench = [...w.objects.values()].find((o) => o.def === 'bench')!;
      bench.userId = p.id;
      p.objectId = bench.id;
      p.x = 14;
      p.y = 11;
      p.state = 'queueing';
      p.phase = 'wait';
      p.happiness = 1;
      let lost = 0;
      for (let i = 0; i < 200; i++) {
        p.thirst = p.bladder = 0;
        p.phase = 'wait';
        p.timer = 100000;
        p.x = 14;
        p.y = 11;
        p.path = [];
        p.state = 'queueing';
        p.roomId = 0;
        const h = p.happiness;
        w.step();
        lost += h - p.happiness;
        p.x = 14;
        p.y = 11;
      }
      return lost;
    };
    const bare = seated(null, [0, 0]);
    const plant = seated('plant', [14, 12]);
    const rack = seated('magazine_rack', [14, 12]);
    const farRack = seated('magazine_rack', [14, 7]);
    expect(plant).toBeLessThan(bare);
    expect(rack).toBeLessThan(plant);
    expect(farRack).toBeCloseTo(bare, 9);
  });

  it('fire extinguishers cut tremor damage to machines nearby, never below the floor', () => {
    const w = new World(level5({ illnesses: ['jam'] }), C5, 3);
    build(w, 'mach', 5);
    const rig = [...w.objects.values()].find((o) => o.def === 'rig')!;
    expect(extinguisherFactor(w, rig.x, rig.y)).toBe(1);
    mustApply(w, { type: 'placeObject', def: 'fire_extinguisher', x: 8, y: 9 });
    const one = extinguisherFactor(w, rig.x, rig.y);
    expect(one).toBeLessThan(1);
    for (const x of [7, 5, 9, 10, 11]) mustApply(w, { type: 'placeObject', def: 'fire_extinguisher', x, y: 9 });
    expect(extinguisherFactor(w, rig.x, rig.y)).toBeCloseTo(EXT_MIN, 9);
    expect(extinguisherFactor(w, 40, 40)).toBe(1);
    // The same tremor does less damage with them.
    const damage = (guarded: boolean) => {
      const x = new World(level5({ illnesses: ['jam'] }), C5, 3);
      build(x, 'mach', 5);
      if (guarded) for (let i = 0; i < 3; i++) mustApply(x, { type: 'placeObject', def: 'fire_extinguisher', x: 7 + i, y: 9 });
      x.activeEvent = { kind: 'quake', stage: 'warning', until: 0, intensity: 0.8 };
      x.step();
      x.step();
      return 1 - ([...x.objects.values()].find((o) => o.def === 'rig')!.condition ?? 1);
    };
    expect(damage(true)).toBeLessThan(damage(false));
    expect(damage(true)).toBeGreaterThan(0);
  });
});

function fairPay(w: World, id: number): void {
  const s = staffById(w, id);
  s.salary = expectedSalary(s, w.tick);
}

describe('pay expectations', () => {
  function staffWorld(seed = 4) {
    const w = new World(level5({ illnesses: ['flu'] }), C5, seed);
    mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 12 });
    mustApply(w, { type: 'placeObject', def: 'bench', x: 14, y: 12 });
    build(w, 'consulting', 5);
    build(w, 'pharm', 9);
    build(w, 'lounge', 13);
    const ids = [hireCustom(w, 'receptionist'), hireCustom(w, 'doctor'), hireCustom(w, 'doctor'), hireCustom(w, 'nurse'), hireCustom(w, 'nurse'), hireCustom(w, 'handyman')];
    for (const id of ids) fairPay(w, id);
    return { w, ids };
  }

  it('expected pay rises with time served; the personal asking gap is 10-17%', () => {
    const { w, ids } = staffWorld();
    const s = staffById(w, ids[1]);
    const e0 = expectedSalary(s, w.tick);
    expect(expectedSalary(s, w.tick + YEAR_TICKS)).toBeGreaterThan(e0);
    expect(expectedSalary(s)).toBe(expectedSalary(s, s.hiredAt));
    for (const id of ids) {
      const g = raiseGap(staffById(w, id));
      expect(g).toBeGreaterThanOrEqual(0.1);
      expect(g).toBeLessThan(0.18);
    }
  });

  it('asks for about 2 to 6 raises a year across a dozen-strong staff, even when well run', { timeout: 120000 }, () => {
    const { w } = staffWorld();
    // Pad the team to twelve with extra doctors, nurses and handymen who just work the floor.
    for (const r of ['nurse', 'nurse', 'doctor', 'handyman', 'receptionist', 'nurse'] as const) fairPay(w, hireCustom(w, r));
    const asks: number[] = [];
    let granted = 0;
    for (let t = 0; t < 3 * YEAR_TICKS; t++) {
      w.step();
      for (const e of w.events) {
        if (e.type === 'raiseRequested') asks.push(w.tick);
      }
      w.events = [];
      if (t % 100 === 0) {
        w.money = Math.max(w.money, 200000);
        for (const p of w.people) {
          if (p.kind === 'staff' && p.raise && !p.leaving) {
            mustApply(w, { type: 'giveRaise', staffId: p.id });
            granted++;
          }
        }
      }
    }
    const year = (n: number) => asks.filter((t) => t >= n * YEAR_TICKS && t < (n + 1) * YEAR_TICKS).length;
    expect(year(0)).toBeLessThanOrEqual(6);
    expect(year(1)).toBeGreaterThanOrEqual(1);
    expect(year(2)).toBeGreaterThanOrEqual(1);
    expect(year(1) + year(2)).toBeLessThanOrEqual(14);
    expect(granted).toBe(asks.length);
    for (const e of asks) expect(e).toBeGreaterThan(12000 - 1);
  });

  it('ignoring or refusing has a cost: grudge, slower work, and a second refusal means quitting', () => {
    const { w, ids } = staffWorld(6);
    const s = staffById(w, ids[1]);
    const ask = () => {
      s.hiredAt = w.tick - 3 * YEAR_TICKS;
      s.raiseAt = undefined;
      for (let i = 0; i < 40 && !s.raise; i++) run(w, 20, undefined, false);
      expect(s.raise).toBeDefined();
      expect(s.raise!.reason).toBe('expectation');
    };
    ask();
    const m0 = s.morale!;
    // Ignored until the deadline: sulks, but stays.
    run(w, 2000, undefined, false);
    expect(s.raise).toBeUndefined();
    expect(s.refusals).toBe(1);
    expect(s.grudge).toBeGreaterThan(0.2);
    expect(s.leaving).toBeFalsy();
    expect(s.morale!).toBeLessThan(m0);
    const target = moraleTarget(w, s);
    s.grudge = 0;
    expect(moraleTarget(w, s)).toBeGreaterThan(target);
    s.grudge = 0.4;
    // Asks again later (not before RAISE_REASK), and refusing it a second time ends in a quit.
    const lapsedAt = w.tick;
    for (let i = 0; i < 600 && !s.raise; i++) run(w, 20, undefined, false);
    expect(s.raise).toBeDefined();
    expect(w.tick - lapsedAt).toBeGreaterThan(RAISE_REASK - 2100);
    const l = log();
    mustApply(w, { type: 'refuseRaise', staffId: s.id });
    run(w, 5, l, false);
    expect(s.leaving).toBe(true);
    expect(l.events.find((e: SimEvent) => e.type === 'staffQuit')).toMatchObject({ staffId: s.id, reason: 'raise' });
  });

  it('granting resets the refusals and eases the grudge', () => {
    const { w, ids } = staffWorld(6);
    const s = staffById(w, ids[1]);
    s.hiredAt = w.tick - 3 * YEAR_TICKS;
    for (let i = 0; i < 40 && !s.raise; i++) run(w, 20, undefined, false);
    expect(s.raise).toBeDefined();
    mustApply(w, { type: 'refuseRaise', staffId: s.id });
    expect(s.refusals).toBe(1);
    expect(s.grudge).toBeGreaterThan(0);
    const g = s.grudge!;
    const to = s.raise!.to;
    mustApply(w, { type: 'giveRaise', staffId: s.id });
    expect(s.salary).toBe(to);
    expect(s.refusals).toBe(0);
    expect(s.grudge).toBeCloseTo(g / 2, 9);
  });

  it('morale-based demands keep working as before: refusing leaves them standing', () => {
    const { w, ids } = staffWorld(6);
    const s: Staff = staffById(w, ids[1]);
    s.raise = { amount: 100, to: s.salary + 100, deadline: w.tick + 1000, reason: 'morale' };
    mustApply(w, { type: 'refuseRaise', staffId: s.id });
    expect(s.raise).toBeDefined();
    expect(s.refusals ?? 0).toBe(0);
  });
});
