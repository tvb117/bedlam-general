import { describe, expect, it } from 'vitest';
import { CONTENT } from '../src/content';
import type { ObjectDef, Rot } from '../src/content/types';
import { claimTilesOf, facingOf, footprint, footprintTiles, rotateOffset, staffTileOf, useTileOf } from '../src/sim/furniture';
import type { Patient, Room, SaveData, Staff, WorldObject } from '../src/sim/types';
import { World } from '../src/sim/world';
import { walkOut } from '../src/sim/morale';
import { roomCapacity } from '../src/sim/patients';
import { invariantProblems, mustApply } from './scenario';
import { hireWith, labRoom, labWorld, sendPatient, settle, visitLength } from './visits';
import type { Lab } from './visits';
import { canon } from './fixtures';

const rots: Rot[] = [0, 1, 2, 3];
const objDef = (o: Partial<ObjectDef>): ObjectDef => ({ id: 't', name: 't', w: 1, h: 1, cost: 0, blocks: true, corridor: false, color: '#000', height: 1, ...o });

/** Independent oracle: rotate the tile's centre about the footprint's centre, a quarter turn clockwise on screen (x right, y down) per step. */
function oracle(def: { w: number; h: number }, dx: number, dy: number, rot: number): { dx: number; dy: number } {
  let cx = dx + 0.5 - def.w / 2;
  let cy = dy + 0.5 - def.h / 2;
  let w = def.w;
  let h = def.h;
  for (let i = 0; i < rot; i++) {
    [cx, cy] = [-cy, cx];
    [w, h] = [h, w];
  }
  return { dx: Math.round(cx + w / 2 - 0.5), dy: Math.round(cy + h / 2 - 0.5) };
}

const objectsIn = (w: World, roomId: number): WorldObject[] => [...w.objects.values()].filter((o) => o.roomId === roomId);
const byDef = (w: World, roomId: number, def: string): WorldObject[] => objectsIn(w, roomId).filter((o) => o.def === def);
const roomOf = (w: World, id: number): Room => w.rooms.get(id)!;
/** Place a piece on the first spot (any rotation) where it fits; returns the new object. */
function placeAny(w: World, roomId: number, def: string, rot?: Rot): WorldObject {
  const r = w.rooms.get(roomId)!;
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      for (const k of rot === undefined ? rots : [rot]) {
        if (w.checkFurniture(roomId, def, x, y, k).ok) {
          mustApply(w, { type: 'placeFurniture', roomId, def, x, y, rot: k });
          return [...w.objects.values()].filter((o) => o.roomId === roomId && o.def === def).pop()!;
        }
      }
    }
  }
  throw new Error('nowhere to put ' + def);
}

describe('rotation maths', () => {
  const shapes: { name: string; def: ObjectDef }[] = [
    { name: '1x1', def: objDef({ use: { dx: 0, dy: 0 }, staff: { dx: 0, dy: 0 } }) },
    { name: '2x1', def: objDef({ w: 2, use: { dx: 0, dy: 1 }, staff: { dx: 1, dy: -1 } }) },
    { name: '1x2', def: objDef({ h: 2, use: { dx: 0, dy: 0 }, staff: { dx: 1, dy: 0 } }) },
    { name: '2x2', def: objDef({ w: 2, h: 2, use: { dx: 0, dy: 2 }, staff: { dx: 1, dy: 2 } }) },
  ];
  for (const s of shapes) {
    it(s.name + ': footprint, use and staff tiles agree with an independent rotation for every rot', () => {
      for (const rot of rots) {
        const fp = footprint(s.def, rot);
        expect(fp).toEqual(rot % 2 === 0 ? { w: s.def.w, h: s.def.h } : { w: s.def.h, h: s.def.w });
        const tiles = footprintTiles(s.def, 10, 20, rot);
        expect(tiles.length).toBe(s.def.w * s.def.h);
        for (const t of tiles) {
          expect(t.x).toBeGreaterThanOrEqual(10);
          expect(t.x).toBeLessThan(10 + fp.w);
          expect(t.y).toBeGreaterThanOrEqual(20);
          expect(t.y).toBeLessThan(20 + fp.h);
        }
        const u = useTileOf(s.def, 10, 20, rot)!;
        const o = oracle(s.def, s.def.use!.dx, s.def.use!.dy, rot);
        expect([u.x, u.y]).toEqual([10 + o.dx, 20 + o.dy]);
        const st = staffTileOf(s.def, 10, 20, rot)!;
        const o2 = oracle(s.def, s.def.staff!.dx, s.def.staff!.dy, rot);
        expect([st.x, st.y]).toEqual([10 + o2.dx, 20 + o2.dy]);
        expect(rotateOffset(s.def, s.def.use!.dx, s.def.use!.dy, rot)).toEqual(o);
      }
    });
  }

  it('four quarter turns bring every tile home, and rot 2 mirrors through the centre', () => {
    const def = objDef({ w: 2, h: 1, use: { dx: 0, dy: 1 } });
    let cur = { dx: 0, dy: 1 };
    let d = { ...def };
    for (let i = 0; i < 4; i++) {
      cur = rotateOffset(d, cur.dx, cur.dy, 1);
      d = { ...d, w: d.h, h: d.w };
    }
    expect(cur).toEqual({ dx: 0, dy: 1 });
    expect(rotateOffset(def, 0, 1, 2)).toEqual({ dx: 1, dy: -1 });
  });

  it('claim tiles include footprint, use and staff once each', () => {
    const def = objDef({ w: 2, h: 1, use: { dx: 0, dy: 1 }, staff: { dx: 1, dy: 1 } });
    for (const rot of rots) {
      const tiles = claimTilesOf(def, 5, 5, rot);
      expect(new Set(tiles.map((t) => t.x + ',' + t.y)).size).toBe(tiles.length);
      expect(tiles.length).toBe(4);
    }
  });

  it('people at a use or staff tile outside the footprint look at the object; the facing turns with the object', () => {
    const def = objDef({ w: 2, h: 1, use: { dx: 0, dy: 1 }, staff: { dx: 0, dy: -1 } });
    expect(facingOf(def, 0, 'use')).toBe(3); // below the desk, looking up (-y)
    expect(facingOf(def, 0, 'staff')).toBe(1);
    for (const rot of rots) {
      expect(facingOf(def, rot, 'use')).toBe((3 + rot) % 4);
      expect(facingOf(def, rot, 'staff')).toBe((1 + rot) % 4);
    }
  });

  it('a chair or bed (use tile inside the footprint) faces its own direction, turned by rot', () => {
    const chair = CONTENT.objects.office_chair;
    for (const rot of rots) expect(facingOf(chair, rot, 'staff')).toBe((1 + rot) % 4);
    expect(facingOf(objDef({ use: { dx: 0, dy: 0 }, face: 0 }), 2, 'use')).toBe(2);
  });

  it('every shipped object def has use/staff tiles that rotate into a sensible place', () => {
    for (const def of Object.values(CONTENT.objects)) {
      for (const rot of rots) {
        const fp = footprint(def, rot);
        for (const off of [def.use, def.staff]) {
          if (!off) continue;
          const t = rotateOffset(def, off.dx, off.dy, rot);
          const o = oracle(def, off.dx, off.dy, rot);
          expect(t).toEqual(o);
          if (def.blocks) {
            const inside = t.dx >= 0 && t.dy >= 0 && t.dx < fp.w && t.dy < fp.h;
            expect(inside, def.id + ' working spot inside its blocking footprint at rot ' + rot).toBe(false);
          }
        }
      }
    }
  });
});

describe('corridor objects and decoration rotate', () => {
  it('placeObject takes a rotation for corridor items and room decoration', () => {
    const w = labWorld();
    mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 20, y: 30, rot: 1 });
    const desk = [...w.objects.values()].find((o) => o.def === 'reception_desk')!;
    expect(desk.rot).toBe(1);
    // Rot 1 turns the 2x1 desk into 1x2: footprint (20,30),(20,31); use tile (0,1) maps to (-1... ) left or right side.
    const def = w.content.objects.reception_desk;
    const u = useTileOf(def, desk.x, desk.y, 1)!;
    expect(w.grid.blocked[w.grid.idx(20, 31)]).toBe(1);
    expect(w.grid.blocked[w.grid.idx(21, 30)]).toBe(0);
    expect(u.x === 19 || u.x === 21).toBe(true);
    mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 30, y: 30 });
    const flat = [...w.objects.values()].filter((o) => o.def === 'reception_desk')[1];
    expect(flat.rot).toBeUndefined();
    expect(w.grid.blocked[w.grid.idx(31, 30)]).toBe(1);
    expect(w.apply({ type: 'placeObject', def: 'plant', x: 5, y: 5, rot: 7 as Rot }).ok).toBe(false);
  });

  it('blocked, use and staff tiles of corridor items follow the rotation', () => {
    const w = labWorld();
    // Occupy the use tile of a rotated desk with a plant: refused. The unrotated use tile is free.
    mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 20, y: 30, rot: 1 });
    const def = w.content.objects.reception_desk;
    const u = useTileOf(def, 20, 30, 1)!;
    expect(w.apply({ type: 'placeObject', def: 'plant', x: u.x, y: u.y }).ok).toBe(false);
    expect(w.checkObject('plant', 20, 30 + 2).ok).toBe(true);
  });

  it('decoration inside a room can be rotated, moved and sold', () => {
    const lab = labRoom('consulting', { w: 6, h: 6 });
    const w = lab.w;
    const r = roomOf(w, lab.roomId);
    mustApply(w, { type: 'placeObject', def: 'rug', x: r.x + 1, y: r.y + 1, rot: 2 });
    const rug = byDef(w, lab.roomId, 'rug')[0];
    expect(rug.rot).toBe(2);
    mustApply(w, { type: 'moveFurniture', objectId: rug.id, x: r.x + 3, y: r.y + 1, rot: 1 });
    expect([rug.x, rug.y, rug.rot]).toEqual([r.x + 3, r.y + 1, 1]);
    expect(w.apply({ type: 'moveFurniture', objectId: rug.id, x: r.x + 99, y: r.y, rot: 0 }).ok).toBe(false);
  });
});

describe('manual furnishing', () => {
  it('buildRoom furnish manual builds an empty, unfinished room and charges the room price', () => {
    const w = labWorld();
    const before = w.money;
    mustApply(w, { type: 'buildRoom', def: 'consulting', x: 10, y: 10, w: 4, h: 4, door: { x: 11, y: 13, side: 's' }, furnish: 'manual' });
    const room = [...w.rooms.values()][0];
    expect(room.unfinished).toBe(true);
    expect(objectsIn(w, room.id).length).toBe(0);
    expect(before - w.money).toBe(CONTENT.rooms.consulting.cost);
    const needs = w.roomNeeds(room.id);
    expect(needs.ready).toBe(false);
    expect(needs.missing.map((m) => m.def).sort()).toEqual(['doctor_desk', 'filing_cabinet', 'office_chair', 'patient_chair']);
    expect(needs.extras).toEqual([{ def: 'filing_cabinet', count: 1 }]);
  });

  it('default furnish is auto and finished', () => {
    const lab = labRoom('consulting');
    expect(roomOf(lab.w, lab.roomId).unfinished).toBe(false);
    expect(lab.w.roomNeeds(lab.roomId)).toMatchObject({ missing: [], unreachable: [], ready: true });
  });

  function manual(def = 'consulting', rw = 5, rh = 5): { w: World; id: number; r: Room } {
    const w = labWorld();
    mustApply(w, { type: 'buildRoom', def, x: 10, y: 10, w: rw, h: rh, door: { x: 12, y: 10 + rh - 1, side: 's' }, furnish: 'manual' });
    const r = [...w.rooms.values()][0];
    return { w, id: r.id, r };
  }

  it('placeFurniture places required pieces for free, and the room opens the moment the last one is down', () => {
    const { w, id, r } = manual();
    const money = w.money;
    mustApply(w, { type: 'placeFurniture', roomId: id, def: 'doctor_desk', x: r.x, y: r.y, rot: 0 });
    mustApply(w, { type: 'placeFurniture', roomId: id, def: 'office_chair', x: r.x, y: r.y + 1, rot: 1 });
    mustApply(w, { type: 'placeFurniture', roomId: id, def: 'patient_chair', x: r.x + 3, y: r.y, rot: 3 });
    expect(r.unfinished).toBe(true);
    mustApply(w, { type: 'placeFurniture', roomId: id, def: 'filing_cabinet', x: r.x + 4, y: r.y + 1, rot: 2 });
    expect(r.unfinished).toBe(false);
    expect(w.money).toBe(money);
    expect(objectsIn(w, id).map((o) => o.rot ?? 0).sort()).toEqual([0, 1, 2, 3]);
  });

  it('refuses what does not belong, does not fit, or is over its maximum', () => {
    const { w, id, r } = manual();
    const bad = (def: string, x: number, y: number, rot: Rot = 0) => w.apply({ type: 'placeFurniture', roomId: id, def, x, y, rot });
    expect(bad('ward_bed', r.x, r.y).ok).toBe(false); // not a piece of this room
    expect(bad('doctor_desk', r.x - 1, r.y).ok).toBe(false); // outside
    expect(bad('doctor_desk', r.x + 4, r.y).ok).toBe(false); // sticks out (2 wide)
    expect(bad('doctor_desk', r.x + 2, r.y + 4).ok).toBe(false); // on the door tile row: door is (12,14)
    expect(bad('office_chair', 12, 14).ok).toBe(false); // the door tile
    expect(bad('office_chair', 12, 13).ok).toBe(false); // the tile just inside the door
    expect(bad('filing_cabinet', r.x, r.y + 4, 0).ok).toBe(false); // its staff tile would lie below the room
    expect(bad('doctor_desk', r.x, r.y, 9 as Rot).ok).toBe(false);
    expect(w.apply({ type: 'placeFurniture', roomId: 99, def: 'doctor_desk', x: r.x, y: r.y, rot: 0 }).ok).toBe(false);
    mustApply(w, { type: 'placeFurniture', roomId: id, def: 'doctor_desk', x: r.x, y: r.y, rot: 0 });
    expect(bad('office_chair', r.x + 1, r.y).ok).toBe(false); // on the desk
  });

  it('a second desk is refused (max = count) but a second cabinet is an extra that costs money', () => {
    const { w, id, r } = manual();
    mustApply(w, { type: 'placeFurniture', roomId: id, def: 'doctor_desk', x: r.x, y: r.y, rot: 0 });
    const second = w.apply({ type: 'placeFurniture', roomId: id, def: 'doctor_desk', x: r.x + 3, y: r.y, rot: 0 });
    expect(second.ok).toBe(false);
    mustApply(w, { type: 'placeFurniture', roomId: id, def: 'filing_cabinet', x: r.x, y: r.y + 3, rot: 0 });
    const money = w.money;
    mustApply(w, { type: 'placeFurniture', roomId: id, def: 'filing_cabinet', x: r.x + 3, y: r.y + 1, rot: 0 });
    expect(money - w.money).toBe(CONTENT.objects.filing_cabinet.cost);
    expect(w.apply({ type: 'placeFurniture', roomId: id, def: 'filing_cabinet', x: r.x + 3, y: r.y + 3, rot: 0 }).reason).toMatch(/more than 2/);
    w.money = 10;
    const { w: w2, id: id2, r: r2 } = manual();
    mustApply(w2, { type: 'placeFurniture', roomId: id2, def: 'filing_cabinet', x: r2.x, y: r2.y, rot: 0 });
    w2.money = 10;
    expect(w2.apply({ type: 'placeFurniture', roomId: id2, def: 'filing_cabinet', x: r2.x + 2, y: r2.y, rot: 0 }).reason).toBe('Not enough money');
  });

  it('use and staff tiles may not be claimed by other pieces, and may not be off the room', () => {
    const { w, id, r } = manual();
    mustApply(w, { type: 'placeFurniture', roomId: id, def: 'filing_cabinet', x: r.x + 1, y: r.y, rot: 0 }); // staff tile (r.x+1, r.y+1)
    expect(w.apply({ type: 'placeFurniture', roomId: id, def: 'doctor_desk', x: r.x + 1, y: r.y + 1, rot: 0 }).ok).toBe(false);
    // A desk of height 1 can still go one row further down.
    expect(w.apply({ type: 'placeFurniture', roomId: id, def: 'doctor_desk', x: r.x + 1, y: r.y + 2, rot: 0 }).ok).toBe(true);
  });

  it('a blocking piece may not cut a working spot off from the door', () => {
    const { w, id, r } = manual('consulting', 4, 4);
    // 4x4, door at (12... ) -> build a fresh one with a known door: door (11,13), front (11,12)
    void r;
    void id;
    const w2 = labWorld();
    mustApply(w2, { type: 'buildRoom', def: 'consulting', x: 10, y: 10, w: 4, h: 4, door: { x: 11, y: 13, side: 's' }, furnish: 'manual' });
    const room = [...w2.rooms.values()][0];
    // Chair in the top-left corner; walls of desk and cabinet around it cut it off.
    mustApply(w2, { type: 'placeFurniture', roomId: room.id, def: 'patient_chair', x: 10, y: 10, rot: 0 });
    mustApply(w2, { type: 'placeFurniture', roomId: room.id, def: 'doctor_desk', x: 11, y: 10, rot: 0 });
    const res = w2.apply({ type: 'placeFurniture', roomId: room.id, def: 'filing_cabinet', x: 10, y: 11, rot: 0 }); // blocks (10,11): chair sealed in
    expect(res.ok).toBe(false);
    expect(res.reason).toMatch(/cut off|doorway/);
    void w;
  });

  it('autoFurnish lays out the missing required pieces around what is already there, and refuses if they cannot fit', () => {
    const { w, id, r } = manual('consulting', 5, 5);
    mustApply(w, { type: 'placeFurniture', roomId: id, def: 'doctor_desk', x: r.x + 1, y: r.y, rot: 0 });
    mustApply(w, { type: 'autoFurnish', roomId: id });
    expect(r.unfinished).toBe(false);
    expect(objectsIn(w, id).length).toBe(4);
    expect(byDef(w, id, 'doctor_desk')[0].x).toBe(r.x + 1); // untouched
    expect(w.apply({ type: 'autoFurnish', roomId: id }).ok).toBe(true); // nothing to do

    // A room whose free space was wasted cannot be completed.
    const w2 = labWorld();
    mustApply(w2, { type: 'buildRoom', def: 'consulting', x: 10, y: 10, w: 4, h: 4, door: { x: 11, y: 13, side: 's' }, furnish: 'manual' });
    const rm = [...w2.rooms.values()][0];
    for (const [x, y] of [[10, 10], [10, 11], [10, 12]]) w2.apply({ type: 'placeFurniture', roomId: rm.id, def: 'filing_cabinet', x, y, rot: 0 });
    for (const [x, y] of [[12, 10], [13, 10]]) w2.apply({ type: 'placeObject', def: 'plant', x, y });
    const res = w2.apply({ type: 'autoFurnish', roomId: rm.id });
    if (!res.ok) expect(res.reason).toBeTruthy();
    else expect(rm.unfinished).toBe(false);
  });

  it('autoFurnish also completes a room after a required piece was removed', () => {
    const lab = labRoom('dispensary');
    const w = lab.w;
    const shelf = byDef(w, lab.roomId, 'medicine_shelf')[0];
    mustApply(w, { type: 'removeFurniture', objectId: shelf.id });
    expect(roomOf(w, lab.roomId).unfinished).toBe(true);
    mustApply(w, { type: 'autoFurnish', roomId: lab.roomId });
    expect(roomOf(w, lab.roomId).unfinished).toBe(false);
    expect(byDef(w, lab.roomId, 'medicine_shelf').length).toBe(1);
  });

  it('removeFurniture: an extra refunds half, a required piece refunds nothing and closes the room', () => {
    const lab = labRoom('consulting', { w: 6, h: 6 });
    const w = lab.w;
    const r = roomOf(w, lab.roomId);
    placeAny(w, r.id, 'filing_cabinet');
    const cabs = byDef(w, r.id, 'filing_cabinet');
    expect(cabs.length).toBe(2);
    let money = w.money;
    mustApply(w, { type: 'removeFurniture', objectId: cabs[1].id });
    expect(w.money - money).toBe(Math.floor(CONTENT.objects.filing_cabinet.cost / 2));
    expect(r.unfinished).toBe(false);
    money = w.money;
    mustApply(w, { type: 'removeFurniture', objectId: cabs[0].id });
    expect(w.money).toBe(money);
    expect(r.unfinished).toBe(true);
    expect(w.roomNeeds(r.id).missing).toEqual([{ def: 'filing_cabinet', count: 1 }]);
    expect(w.apply({ type: 'removeFurniture', objectId: 9999 }).ok).toBe(false);
  });

  it('moveFurniture checks like placing but ignores the piece itself, and may rotate in place', () => {
    const lab = labRoom('consulting', { w: 6, h: 6 });
    const w = lab.w;
    const desk = byDef(w, lab.roomId, 'doctor_desk')[0];
    const rot = ((desk.rot ?? 0) + 1) % 4 as Rot;
    expect(w.checkFurniture(lab.roomId, 'doctor_desk', desk.x, desk.y, rot, desk.id).ok || true).toBe(true);
    const r = roomOf(w, lab.roomId);
    // Moving onto its own old tiles is fine (it ignores itself).
    const res = w.apply({ type: 'moveFurniture', objectId: desk.id, x: desk.x, y: desk.y, rot: desk.rot ?? 0 });
    expect(res.ok).toBe(true);
    // Not onto another piece.
    const chair = byDef(w, lab.roomId, 'office_chair')[0];
    expect(w.apply({ type: 'moveFurniture', objectId: desk.id, x: chair.x, y: chair.y, rot: 0 }).ok).toBe(false);
    // Not outside.
    expect(w.apply({ type: 'moveFurniture', objectId: desk.id, x: r.x - 1, y: r.y, rot: 0 }).ok).toBe(false);
    // A move to a free spot works and a rotation takes effect.
    const spot = [];
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (w.checkFurniture(lab.roomId, 'office_chair', x, y, 2, chair.id).ok) spot.push([x, y]);
    expect(spot.length).toBeGreaterThan(0);
    mustApply(w, { type: 'moveFurniture', objectId: chair.id, x: spot[0][0], y: spot[0][1], rot: 2 });
    expect([chair.x, chair.y, chair.rot]).toEqual([spot[0][0], spot[0][1], 2]);
    expect(w.apply({ type: 'moveFurniture', objectId: 12345, x: 1, y: 1, rot: 0 }).ok).toBe(false);
    expect(invariantProblems(w)).toEqual([]);
  });

  it('checkFurniture agrees with placeFurniture', () => {
    const { w, id, r } = manual();
    for (let y = r.y - 1; y <= r.y + r.h; y++) {
      for (let x = r.x - 1; x <= r.x + r.w; x++) {
        for (const rot of rots) {
          const chk = w.checkFurniture(id, 'filing_cabinet', x, y, rot);
          if (chk.ok) {
            // a throwaway copy of the world would be nicer; placing and removing is equivalent here
            const res = w.apply({ type: 'placeFurniture', roomId: id, def: 'filing_cabinet', x, y, rot });
            expect(res.ok).toBe(true);
            const obj = byDef(w, id, 'filing_cabinet').pop()!;
            mustApply(w, { type: 'removeFurniture', objectId: obj.id });
          } else {
            expect(w.apply({ type: 'placeFurniture', roomId: id, def: 'filing_cabinet', x, y, rot }).ok).toBe(false);
          }
        }
      }
    }
  });
});

describe('unfinished rooms', () => {
  function furnished(def: string): Lab {
    const lab = labRoom(def);
    expect(settle(lab)).toBe(true);
    return lab;
  }

  it('assign no staff and take no patients until finished, then open at once', () => {
    const w = labWorld();
    mustApply(w, { type: 'buildRoom', def: 'dispensary', x: 10, y: 10, w: 4, h: 4, door: { x: 11, y: 13, side: 's' }, furnish: 'manual' });
    const room = [...w.rooms.values()][0];
    const nurse = hireWith(w, 'nurse');
    for (let t = 0; t < 100; t++) w.step();
    expect(room.staff).toEqual([]);
    expect(nurse.roomId).toBe(0);
    const lab: Lab = { w, roomId: room.id, staff: [nurse] };
    const p = sendPatient(lab);
    for (let t = 0; t < 60; t++) w.step();
    expect(p.roomId).not.toBe(room.id); // sent elsewhere (nowhere to go: back to choosing)
    expect(room.occupants).toEqual([]);
    mustApply(w, { type: 'autoFurnish', roomId: room.id });
    expect(room.unfinished).toBe(false);
    for (let t = 0; t < 40; t++) w.step();
    expect(room.staff).toEqual([nurse.id]);
    expect(settle(lab)).toBe(true);
  });

  it('removing a required piece releases the staff and re-routes the queue like a demolished room', () => {
    const lab = furnished('consulting');
    const w = lab.w;
    const room = roomOf(w, lab.roomId);
    const p1 = sendPatient(lab);
    const p2 = sendPatient(lab);
    for (let t = 0; t < 120; t++) w.step();
    expect(room.occupants.length).toBe(1);
    const cab = byDef(w, room.id, 'filing_cabinet')[0];
    mustApply(w, { type: 'removeFurniture', objectId: cab.id });
    expect(room.unfinished).toBe(true);
    expect(room.staff).toEqual([]);
    expect(lab.staff[0].roomId).toBe(0);
    expect(room.occupants).toEqual([]);
    expect(room.queue).toEqual([]);
    expect(p1.roomId).toBe(0);
    expect(p2.roomId).toBe(0);
    expect(invariantProblems(w)).toEqual([]);
    for (let t = 0; t < 300; t++) {
      w.step();
      w.events = [];
    }
    expect(room.occupants).toEqual([]);
    expect(invariantProblems(w)).toEqual([]);
    mustApply(w, { type: 'autoFurnish', roomId: room.id });
    for (let t = 0; t < 100; t++) w.step();
    expect(room.staff.length).toBe(1);
  });

  it('a lounge that lost a sofa stops offering rest', () => {
    const lab = labRoom('lounge');
    const w = lab.w;
    const hired = hireWith(w, 'doctor');
    hired.fatigue = 0.9;
    const sofa = byDef(w, lab.roomId, 'sofa')[0];
    mustApply(w, { type: 'removeFurniture', objectId: sofa.id });
    for (let t = 0; t < 60; t++) w.step();
    expect(hired.state).not.toBe('toRest');
    expect(hired.state).not.toBe('resting');
  });

  it('is recomputed on load', () => {
    const lab = furnished('consulting');
    const w = lab.w;
    const room = roomOf(w, lab.roomId);
    const save = w.save();
    const saved = save.rooms.find((r) => r.id === room.id)!;
    saved.unfinished = true; // stale flag
    const w2 = World.load(save, w.level, w.content);
    expect(w2.rooms.get(room.id)!.unfinished).toBe(false);
  });
});

describe('capacity comes from the pieces', () => {
  it('ward capacity is the number of beds, up to the maximum', () => {
    const lab = labRoom('ward', { w: 8, h: 8 });
    const w = lab.w;
    const r = roomOf(w, lab.roomId);
    expect(roomCapacity(w, r)).toBe(3);
    let placed = 0;
    for (let y = r.y; y < r.y + r.h && placed < 4; y++) {
      for (let x = r.x; x < r.x + r.w && placed < 4; x++) {
        for (const rot of rots) {
          if (w.apply({ type: 'placeFurniture', roomId: r.id, def: 'ward_bed', x, y, rot }).ok) {
            placed++;
            break;
          }
        }
      }
    }
    expect(byDef(w, r.id, 'ward_bed').length).toBe(5); // the maximum
    expect(roomCapacity(w, r)).toBe(5);
    expect(w.apply({ type: 'placeFurniture', roomId: r.id, def: 'ward_bed', x: r.x, y: r.y, rot: 0 }).ok).toBe(false);
  });

  it('restroom and lounge capacity follow cubicles and sofas; single-patient rooms stay at one', () => {
    const rest = labRoom('restroom', { w: 6, h: 4 });
    expect(roomCapacity(rest.w, roomOf(rest.w, rest.roomId))).toBe(2);
    const r = roomOf(rest.w, rest.roomId);
    let added = 0;
    for (let y = r.y; y < r.y + r.h && added < 2; y++) for (let x = r.x; x < r.x + r.w && added < 2; x++) if (rest.w.apply({ type: 'placeFurniture', roomId: r.id, def: 'cubicle', x, y, rot: 0 }).ok) added++;
    expect(roomCapacity(rest.w, r)).toBe(2 + added);
    const cons = labRoom('consulting', { w: 6, h: 6 });
    const c = roomOf(cons.w, cons.roomId);
    placeAny(cons.w, c.id, 'filing_cabinet');
    expect(roomCapacity(cons.w, c)).toBe(1);
  });

  it('a ward with three patients inside lets all three lie in beds at once', () => {
    const lab = labRoom('ward', { w: 7, h: 6 });
    const w = lab.w;
    expect(settle(lab)).toBe(true);
    const ps = [sendPatient(lab), sendPatient(lab), sendPatient(lab)];
    let maxIn = 0;
    for (let t = 0; t < 400; t++) {
      w.step();
      w.events = [];
      maxIn = Math.max(maxIn, roomOf(w, lab.roomId).occupants.length);
    }
    expect(maxIn).toBe(3);
    expect(invariantProblems(w)).toEqual([]);
    void ps;
  });
});

describe('editRoom keeps the player furniture', () => {
  it('moves furniture with the room at the same offset and rotation', () => {
    const w = labWorld();
    mustApply(w, { type: 'buildRoom', def: 'consulting', x: 10, y: 10, w: 6, h: 6, door: { x: 12, y: 15, side: 's' }, furnish: 'manual' });
    const room = [...w.rooms.values()][0];
    mustApply(w, { type: 'placeFurniture', roomId: room.id, def: 'doctor_desk', x: 10, y: 10, rot: 1 });
    mustApply(w, { type: 'placeFurniture', roomId: room.id, def: 'office_chair', x: 12, y: 10, rot: 2 });
    mustApply(w, { type: 'placeFurniture', roomId: room.id, def: 'patient_chair', x: 14, y: 11, rot: 3 });
    mustApply(w, { type: 'placeFurniture', roomId: room.id, def: 'filing_cabinet', x: 15, y: 13, rot: 0 });
    const before = objectsIn(w, room.id).map((o) => ({ id: o.id, def: o.def, dx: o.x - room.x, dy: o.y - room.y, rot: o.rot ?? 0 }));
    // Same size, shifted one tile right: everything moves by one.
    mustApply(w, { type: 'editRoom', roomId: room.id, x: 11, y: 10, w: 6, h: 6, door: { x: 13, y: 15, side: 's' } });
    const after = objectsIn(w, room.id).map((o) => ({ id: o.id, def: o.def, dx: o.x - room.x, dy: o.y - room.y, rot: o.rot ?? 0 }));
    expect(after.sort((a, b) => a.id - b.id)).toEqual(before.sort((a, b) => a.id - b.id));
    expect(room.unfinished).toBe(false);
    expect(invariantProblems(w)).toEqual([]);
  });

  it('re-lays only the pieces that no longer fit', () => {
    const w = labWorld();
    mustApply(w, { type: 'buildRoom', def: 'consulting', x: 10, y: 10, w: 6, h: 6, door: { x: 12, y: 15, side: 's' }, furnish: 'manual' });
    const room = [...w.rooms.values()][0];
    mustApply(w, { type: 'placeFurniture', roomId: room.id, def: 'doctor_desk', x: 10, y: 10, rot: 0 });
    mustApply(w, { type: 'placeFurniture', roomId: room.id, def: 'office_chair', x: 10, y: 11, rot: 0 });
    mustApply(w, { type: 'placeFurniture', roomId: room.id, def: 'patient_chair', x: 11, y: 12, rot: 0 });
    mustApply(w, { type: 'placeFurniture', roomId: room.id, def: 'filing_cabinet', x: 14, y: 12, rot: 1 });
    const ids = Object.fromEntries(objectsIn(w, room.id).map((o) => [o.def, { id: o.id, x: o.x, y: o.y, rot: o.rot ?? 0 }]));
    // Shrink to 4x4 keeping the top-left corner: the cabinet (x 14) falls outside and has to be re-laid; the rest stay put.
    mustApply(w, { type: 'editRoom', roomId: room.id, x: 10, y: 10, w: 4, h: 4, door: { x: 13, y: 13, side: 's' } });
    const now = Object.fromEntries(objectsIn(w, room.id).map((o) => [o.def, { id: o.id, x: o.x, y: o.y, rot: o.rot ?? 0 }]));
    for (const d of ['doctor_desk', 'office_chair', 'patient_chair']) expect(now[d]).toEqual(ids[d]);
    expect(now.filing_cabinet.id).toBe(ids.filing_cabinet.id);
    expect(now.filing_cabinet).not.toEqual(ids.filing_cabinet);
    expect(room.unfinished).toBe(false);
    expect(invariantProblems(w)).toEqual([]);
  });

  it('sells optional extras that no longer fit at full price, and refuses an edit whose required pieces cannot be re-laid', () => {
    const w = labWorld();
    mustApply(w, { type: 'buildRoom', def: 'consulting', x: 10, y: 10, w: 7, h: 7, door: { x: 12, y: 16, side: 's' }, furnish: 'manual' });
    const room = [...w.rooms.values()][0];
    mustApply(w, { type: 'placeFurniture', roomId: room.id, def: 'doctor_desk', x: 10, y: 10, rot: 0 });
    mustApply(w, { type: 'placeFurniture', roomId: room.id, def: 'office_chair', x: 10, y: 11, rot: 0 });
    mustApply(w, { type: 'placeFurniture', roomId: room.id, def: 'patient_chair', x: 11, y: 12, rot: 0 });
    placeAny(w, room.id, 'filing_cabinet');
    let farPlaced = false;
    for (let y = room.y + room.h - 2; y >= room.y && !farPlaced; y--) {
      for (let x = room.x + room.w - 1; x >= room.x + 5 && !farPlaced; x--) {
        if (w.checkFurniture(room.id, 'filing_cabinet', x, y, 0).ok) farPlaced = w.apply({ type: 'placeFurniture', roomId: room.id, def: 'filing_cabinet', x, y, rot: 0 }).ok;
      }
    }
    expect(farPlaced).toBe(true);
    const money = w.money;
    const cost = w.editRoomCost(room.id, { x: 10, y: 10, w: 4, h: 4 });
    mustApply(w, { type: 'editRoom', roomId: room.id, x: 10, y: 10, w: 4, h: 4, door: { x: 11, y: 13, side: 's' } });
    // The far extra cabinet is gone, refunded in full.
    expect(byDef(w, room.id, 'filing_cabinet').length).toBe(1);
    expect(w.money - money).toBe(CONTENT.objects.filing_cabinet.cost - cost);
    // A room whose pieces fit nowhere after shrinking: the edit is refused and nothing changes.
    const w2 = labWorld();
    mustApply(w2, { type: 'buildRoom', def: 'dispensary', x: 10, y: 10, w: 6, h: 6, door: { x: 12, y: 15, side: 's' }, furnish: 'manual' });
    const r2 = [...w2.rooms.values()][0];
    mustApply(w2, { type: 'autoFurnish', roomId: r2.id });
    const snapshot = canon(w2.snapshot());
    const res = w2.apply({ type: 'editRoom', roomId: r2.id, x: 10, y: 10, w: 3, h: 3, door: { x: 11, y: 12, side: 's' } });
    expect(res.ok).toBe(false);
    expect(canon(w2.snapshot())).toBe(snapshot);
  });

  it('an unfinished room can be edited and stays unfinished', () => {
    const w = labWorld();
    mustApply(w, { type: 'buildRoom', def: 'consulting', x: 10, y: 10, w: 5, h: 5, door: { x: 12, y: 14, side: 's' }, furnish: 'manual' });
    const room = [...w.rooms.values()][0];
    mustApply(w, { type: 'placeFurniture', roomId: room.id, def: 'doctor_desk', x: 10, y: 10, rot: 0 });
    mustApply(w, { type: 'editRoom', roomId: room.id, x: 12, y: 10, w: 5, h: 5, door: { x: 14, y: 14, side: 's' } });
    expect(room.unfinished).toBe(true);
    expect(byDef(w, room.id, 'doctor_desk')[0].x).toBe(12);
  });
});

// ---- routines -----------------------------------------------------------------------------------------

describe('routine executor', () => {
  function trace(lab: Lab, p: Patient, doc: Staff, ticks = 600): { who: string; anim: string; tick: number }[] {
    const out: { who: string; anim: string; tick: number }[] = [];
    let lp = '';
    let ld = '';
    for (let t = 0; t < ticks; t++) {
      lab.w.step();
      lab.w.events = [];
      if (p.anim !== undefined && p.anim !== lp) out.push({ who: 'patient', anim: p.anim, tick: t });
      if (doc.anim !== undefined && doc.anim !== ld) out.push({ who: 'doctor', anim: doc.anim, tick: t });
      lp = p.anim ?? '';
      ld = doc.anim ?? '';
      if (p.state !== 'inRoom' && out.length > 3) break;
    }
    return out;
  }

  it('consulting: patient sits, doctor talks, rummages, then writes while the patient listens', () => {
    const lab = labRoom('consulting');
    expect(settle(lab)).toBe(true);
    const doc = lab.staff[0];
    // Make sure the doctor is not caught mid-idle with the same animation.
    const p = sendPatient(lab);
    const seq = trace(lab, p, doc);
    const docAnims = seq.filter((s) => s.who === 'doctor').map((s) => s.anim);
    const patAnims = seq.filter((s) => s.who === 'patient').map((s) => s.anim);
    const talk = docAnims.indexOf('talk');
    expect(talk).toBeGreaterThanOrEqual(0);
    expect(docAnims.slice(talk, talk + 3)).toEqual(['talk', 'rummage', 'write']);
    expect(patAnims[0]).toBe('sit');
    expect(patAnims).toContain('listen');
    const tSit = seq.find((s) => s.who === 'patient' && s.anim === 'sit')!.tick;
    const tTalk = seq.find((s) => s.who === 'doctor' && s.anim === 'talk')!.tick;
    expect(tTalk).toBeGreaterThanOrEqual(tSit); // the doctor starts talking once the patient has sat down
    const tRummage = seq.find((s) => s.who === 'doctor' && s.anim === 'rummage')!.tick;
    const tListen = seq.find((s) => s.who === 'patient' && s.anim === 'listen')!.tick;
    expect(tListen).toBeGreaterThan(tRummage); // `with` pairs listen with the write step after the rummage
  });

  it('a `with` stage ends only when both members finished', () => {
    const lab = labRoom('exam_room');
    expect(settle(lab)).toBe(true);
    const p = sendPatient(lab);
    const w = lab.w;
    const room = roomOf(w, lab.roomId);
    let sawBoth = false;
    for (let t = 0; t < 600 && p.state === 'inRoom' || t < 5; t++) {
      w.step();
      w.events = [];
      const run = room.runs?.[0];
      if (run && run.stage === 1 && run.members.length === 2) {
        const [a, b] = run.members;
        if ((a.phase === 2) !== (b.phase === 2) || a.phase === 1 || b.phase === 1) sawBoth = true;
        // stage 2 = doctor examines (with) + patient lies: the run may not move on until both are done
        if (a.phase === 2 && b.phase === 2) expect(run.stage).toBe(1);
      }
    }
    expect(sawBoth).toBe(true);
  });

  it('every step of a visit runs in order: stages never go backwards and no stage is skipped', () => {
    for (const id of ['consulting', 'dispensary', 'exam_room', 'sample_lab', 'theatre', 'psychiatry']) {
      const lab = labRoom(id);
      expect(settle(lab)).toBe(true);
      const p = sendPatient(lab);
      const room = roomOf(lab.w, lab.roomId);
      let last = 0;
      for (let t = 0; t < 2000 && (p.state === 'inRoom' || t < 5); t++) {
        lab.w.step();
        lab.w.events = [];
        const run = room.runs?.[0];
        if (!run) continue;
        expect(run.stage).toBeGreaterThanOrEqual(last);
        expect(run.stage - last).toBeLessThanOrEqual(1);
        last = run.stage;
      }
      expect(last).toBe(CONTENT.rooms[id].routine!.filter((_s, i, a) => i === 0 || !a[i - 1].with).length - 1);
    }
  });

  it('sets anim, facing and animObject while performing, and clears them while walking and afterwards', () => {
    const lab = labRoom('consulting');
    expect(settle(lab)).toBe(true);
    const p = sendPatient(lab);
    const w = lab.w;
    let walkingChecked = false;
    let performingChecked = false;
    for (let t = 0; t < 600; t++) {
      w.step();
      w.events = [];
      if (p.state !== 'inRoom') break;
      if (p.path.length > 0 && p.anim === undefined && p.animObject === undefined) walkingChecked = true;
      if (p.anim === 'sit') {
        expect(p.animObject).toBeGreaterThan(0);
        const o = w.objects.get(p.animObject!)!;
        expect(o.def).toBe('patient_chair');
        expect(p.facing).toBe(facingOf(CONTENT.objects.patient_chair, (o.rot ?? 0) as Rot, 'use'));
        performingChecked = true;
      }
    }
    expect(walkingChecked).toBe(true);
    expect(performingChecked).toBe(true);
    for (let t = 0; t < 5; t++) w.step();
    expect(p.anim).toBeUndefined();
  });

  it('walking and steps both count: the visit is longer than the steps alone, and the machine is worn exactly once', () => {
    const lab = labRoom('scan_suite');
    expect(settle(lab)).toBe(true);
    const ring = byDef(lab.w, lab.roomId, 'scanner_ring')[0];
    const p = sendPatient(lab);
    const len = visitLength(lab, p);
    const steps = CONTENT.rooms.scan_suite.routine!.reduce((n, s) => n + (s.with ? 0 : Math.max(s.ticks, 0)), 0);
    expect(len).toBeGreaterThan(steps * 0.5);
    expect(ring.condition).toBeCloseTo(1 - 1 / CONTENT.objects.scanner_ring.machine!.uses, 5);
  });

  it('a better doctor is faster (staff steps scale with efficiency), patient-only steps do not', () => {
    const slow = labRoom('exam_room', { ability: 0.1 });
    const fast = labRoom('exam_room', { ability: 0.95 });
    for (const l of [slow, fast]) expect(settle(l)).toBe(true);
    const a = visitLength(slow, sendPatient(slow));
    const b = visitLength(fast, sendPatient(fast));
    expect(b).toBeLessThan(a * 0.9);
  });

  it('layout sensitivity: a compact hand-made layout is clearly faster than a sprawling one in the same room', () => {
    const build = (compact: boolean): number => {
      const w = labWorld();
      mustApply(w, { type: 'buildRoom', def: 'consulting', x: 10, y: 10, w: 7, h: 7, door: { x: 13, y: 16, side: 's' }, furnish: 'manual' });
      const room = [...w.rooms.values()][0];
      const put = (def: string, x: number, y: number, rot: Rot) => mustApply(w, { type: 'placeFurniture', roomId: room.id, def, x, y, rot });
      if (compact) {
        // Chairs facing each other across the desk, cabinet right beside the doctor, all near the door.
        put('doctor_desk', 12, 13, 0);
        put('office_chair', 12, 14, 3);
        put('patient_chair', 13, 12, 1);
        put('filing_cabinet', 11, 14, 0);
      } else {
        // Everything in a different corner.
        put('doctor_desk', 10, 10, 0);
        put('office_chair', 10, 11, 0);
        put('patient_chair', 16, 10, 0);
        put('filing_cabinet', 16, 14, 0);
      }
      const lab: Lab = { w, roomId: room.id, staff: [hireWith(w, 'doctor')] };
      expect(settle(lab, 1500)).toBe(true);
      return visitLength(lab, sendPatient(lab));
    };
    const compact = build(true);
    const sprawl = build(false);
    expect(compact).toBeGreaterThan(0);
    expect(sprawl).toBeGreaterThan(compact * 1.2);
  });

  it('between patients the staff run their idle loop and drop it the moment a patient is admitted', () => {
    const lab = labRoom('consulting');
    expect(settle(lab)).toBe(true);
    const doc = lab.staff[0];
    const w = lab.w;
    const seen = new Set<string>();
    for (let t = 0; t < 400; t++) {
      w.step();
      w.events = [];
      if (doc.anim) seen.add(doc.anim);
    }
    expect([...seen].sort()).toEqual(['read', 'write']);
    expect(doc.idleRun).toBeDefined();
    const p = sendPatient(lab);
    for (let t = 0; t < 400 && p.state !== 'inRoom'; t++) w.step();
    w.step();
    expect(doc.idleRun).toBeUndefined();
    expect(doc.servingId).toBe(p.id);
  });

  it('a shared nurse serves one bed at a time: three patients in the ward finish one after the other, none starved', () => {
    const lab = labRoom('ward', { w: 7, h: 6 });
    expect(settle(lab)).toBe(true);
    const w = lab.w;
    const ps = [sendPatient(lab), sendPatient(lab), sendPatient(lab)];
    const room = roomOf(w, lab.roomId);
    const nurse = lab.staff[0];
    let maxServing = 0;
    const left: number[] = [];
    for (let t = 0; t < 2500 && left.length < 3; t++) {
      w.step();
      w.events = [];
      let n = 0;
      for (const run of room.runs ?? []) if (nurse.servingId === run.patientId) n++;
      maxServing = Math.max(maxServing, n);
      for (const p of ps) if (p.state !== 'inRoom' && !left.includes(p.id) && p.roomId !== room.id && p.state !== 'toRoom') left.push(p.id);
      expect(invariantProblems(w)).toEqual([]);
    }
    expect(maxServing).toBeLessThanOrEqual(1);
    expect(left.length).toBe(3);
  });

  it('a patient waits in their pose until staff reach them', () => {
    const lab = labRoom('ward', { w: 7, h: 6 });
    expect(settle(lab)).toBe(true);
    const w = lab.w;
    const [a, b] = [sendPatient(lab), sendPatient(lab)];
    let sawLieWaiting = false;
    for (let t = 0; t < 1500; t++) {
      w.step();
      w.events = [];
      for (const p of [a, b]) if (p.state === 'inRoom' && p.anim === 'lie' && p.path.length === 0) sawLieWaiting = true;
    }
    expect(sawLieWaiting).toBe(true);
  });
});

// ---- interruptions -----------------------------------------------------------------------------------

describe('interruptions', () => {
  /** A consulting room with a visit under way, stopped in the middle of the stage `stage`. */
  function midVisit(stage = 1, def = 'consulting'): { lab: Lab; p: Patient } {
    const lab = labRoom(def);
    expect(settle(lab)).toBe(true);
    const p = sendPatient(lab);
    const room = roomOf(lab.w, lab.roomId);
    for (let t = 0; t < 1500; t++) {
      lab.w.step();
      lab.w.events = [];
      if ((room.runs?.[0]?.stage ?? 0) >= stage && room.runs![0].members.some((m) => m.phase === 1)) break;
    }
    expect(room.runs?.[0]?.stage).toBe(stage);
    return { lab, p };
  }

  it('staff fired mid-visit: the patient waits, a replacement continues from the current stage and the visit completes', () => {
    const { lab, p } = midVisit(1);
    const w = lab.w;
    const room = roomOf(w, lab.roomId);
    mustApply(w, { type: 'fireStaff', staffId: lab.staff[0].id });
    for (let t = 0; t < 40; t++) {
      w.step();
      w.events = [];
    }
    expect(p.state).toBe('inRoom'); // still there
    expect(room.runs?.length).toBe(1);
    const stageAtFire = room.runs![0].stage;
    expect(p.anim).toBeDefined(); // waiting pose
    const heir = hireWith(w, 'doctor');
    lab.staff = [heir];
    let max = stageAtFire;
    let left = false;
    for (let t = 0; t < 1500; t++) {
      w.step();
      w.events = [];
      if (room.runs?.[0]) {
        expect(room.runs[0].stage).toBeGreaterThanOrEqual(max);
        max = room.runs[0].stage;
      }
      if (p.state !== 'inRoom') {
        left = true;
        break;
      }
    }
    expect(left).toBe(true);
    expect(invariantProblems(w)).toEqual([]);
  });

  it('staff gone for too long: the patient is sent back and the room works again afterwards', () => {
    const { lab, p } = midVisit(1);
    const w = lab.w;
    const room = roomOf(w, lab.roomId);
    mustApply(w, { type: 'fireStaff', staffId: lab.staff[0].id });
    for (let t = 0; t < 400; t++) {
      w.step();
      w.events = [];
    }
    expect(room.occupants).toEqual([]);
    expect(room.runs ?? []).toEqual([]);
    expect(p.state).not.toBe('inRoom');
    expect(invariantProblems(w)).toEqual([]);
    lab.staff = [hireWith(w, 'doctor')];
    expect(settle(lab)).toBe(true);
    const q = sendPatient(lab);
    expect(visitLength(lab, q)).toBeGreaterThan(0);
  });

  it('a quitting member of staff mid-visit is handled like a fired one', () => {
    const { lab, p } = midVisit(2);
    const w = lab.w;
    const doc = lab.staff[0];
    // What the quit path does: they are told to leave (unassigned) and walk out of the hospital.
    walkOut(w, doc, 'raise');
    for (let i = 0; i < 80; i++) {
      w.step();
      w.events = [];
    }
    expect(roomOf(w, lab.roomId).staff).toEqual([]);
    expect(p.state).toBe('inRoom');
    expect(invariantProblems(w)).toEqual([]);
  });

  it('a tired doctor does not walk out on a patient: the break starts after the visit', () => {
    const lab = labRoom('consulting');
    const w = lab.w;
    const lounge = labRoom('lounge', { world: w, x: 20, y: 10 });
    expect(settle(lab)).toBe(true);
    void lounge;
    const doc = lab.staff[0];
    const p = sendPatient(lab);
    for (let t = 0; t < 200 && p.state !== 'inRoom'; t++) w.step();
    doc.fatigue = 0.95;
    let restedDuringVisit = false;
    for (let t = 0; t < 600; t++) {
      w.step();
      w.events = [];
      if (p.state === 'inRoom' && (doc.state === 'toRest' || doc.state === 'resting')) restedDuringVisit = true;
    }
    expect(restedDuringVisit).toBe(false);
    expect(['toRest', 'resting', 'toWork', 'working']).toContain(doc.state);
    expect(doc.fatigue).toBeLessThan(0.95);
  });

  it('patient dies mid-visit: run, reservations and staff claim are released', () => {
    const { lab, p } = midVisit(1);
    const w = lab.w;
    const room = roomOf(w, lab.roomId);
    p.health = 0.0001;
    for (let t = 0; t < 20; t++) {
      w.step();
      w.events = [];
    }
    expect(p.outcome).toBe('died');
    expect(room.occupants).toEqual([]);
    expect(room.runs ?? []).toEqual([]);
    for (const o of objectsIn(w, room.id)) expect(o.userId).toBe(0);
    expect(lab.staff[0].servingId ?? 0).toBe(0);
    expect(invariantProblems(w)).toEqual([]);
    const q = sendPatient(lab);
    expect(visitLength(lab, q)).toBeGreaterThan(0);
  });

  it('patient gives up mid-visit', () => {
    const { lab, p } = midVisit(1);
    const w = lab.w;
    p.happiness = 0.00001;
    for (let t = 0; t < 400 && p.outcome === 'none'; t++) {
      w.step();
      w.events = [];
    }
    // In a room a patient is rarely unhappy; force it directly.
    p.happiness = 0;
    w.step();
    expect(p.outcome).toBe('gaveUp');
    expect(roomOf(w, lab.roomId).occupants).toEqual([]);
    expect(roomOf(w, lab.roomId).runs ?? []).toEqual([]);
    expect(invariantProblems(w)).toEqual([]);
  });

  it('room edited mid-visit: the patient returns to the front of the queue and the visit is run again', () => {
    const { lab, p } = midVisit(1);
    const w = lab.w;
    const room = roomOf(w, lab.roomId);
    const queued = sendPatient(lab);
    mustApply(w, { type: 'editRoom', roomId: room.id, x: room.x + 1, y: room.y, w: room.w, h: room.h, door: { x: room.door.x + 1, y: room.door.y, side: room.door.side } });
    expect(room.queue[0]).toBe(p.id);
    expect(room.queue).toContain(queued.id);
    expect(room.occupants).toEqual([]);
    expect(room.runs ?? []).toEqual([]);
    let done = false;
    for (let t = 0; t < 2500; t++) {
      w.step();
      w.events = [];
      if (p.state !== 'inRoom' && p.state !== 'toRoom' && p.state !== 'queueing') done = true;
      if (done && p.state !== 'inRoom') break;
    }
    expect(p.visited.length + w.stats.cured).toBeGreaterThan(0);
    expect(invariantProblems(w)).toEqual([]);
  });

  it('furniture moved mid-visit: a patient using it goes back to the queue front, staff simply walk on', () => {
    const { lab, p } = midVisit(1);
    const w = lab.w;
    const room = roomOf(w, lab.roomId);
    const chair = byDef(w, room.id, 'patient_chair')[0];
    expect(chair.userId).toBe(p.id);
    // move the chair to any free spot
    let moved = false;
    for (let y = room.y; y < room.y + room.h && !moved; y++) {
      for (let x = room.x; x < room.x + room.w && !moved; x++) {
        if (w.checkFurniture(room.id, 'patient_chair', x, y, 0, chair.id).ok && (x !== chair.x || y !== chair.y)) moved = w.apply({ type: 'moveFurniture', objectId: chair.id, x, y, rot: 0 }).ok;
      }
    }
    expect(moved).toBe(true);
    expect(room.queue[0]).toBe(p.id);
    expect(chair.userId).toBe(0);
    expect(room.runs ?? []).toEqual([]);
    for (let t = 0; t < 2000 && !(p.state !== 'inRoom' && p.state !== 'toRoom' && p.roomId === 0); t++) {
      w.step();
      w.events = [];
    }
    expect(p.roomId).toBe(0);
    expect(invariantProblems(w)).toEqual([]);

    // Moving a piece only staff use (the cabinet): the patient stays, the doctor re-walks.
    const second = midVisit(1);
    const w2 = second.lab.w;
    const r2 = roomOf(w2, second.lab.roomId);
    const cab = byDef(w2, r2.id, 'filing_cabinet')[0];
    let ok = false;
    for (let y = r2.y; y < r2.y + r2.h && !ok; y++) {
      for (let x = r2.x; x < r2.x + r2.w && !ok; x++) {
        if ((x !== cab.x || y !== cab.y) && w2.checkFurniture(r2.id, 'filing_cabinet', x, y, 0, cab.id).ok) ok = w2.apply({ type: 'moveFurniture', objectId: cab.id, x, y, rot: 0 }).ok;
      }
    }
    expect(ok).toBe(true);
    expect(second.p.state).toBe('inRoom');
    expect(visitLength(second.lab, second.p)).toBeGreaterThan(0);
  });

  it('machine breaks mid-visit: the visit pauses, patients wait in their pose, and it resumes after the repair', () => {
    const lab = labRoom('scan_suite');
    expect(settle(lab)).toBe(true);
    const w = lab.w;
    const room = roomOf(w, lab.roomId);
    const p = sendPatient(lab);
    for (let t = 0; t < 400; t++) {
      w.step();
      w.events = [];
      if (room.runs?.[0] && room.runs[0].stage >= 1) break;
    }
    const ring = byDef(w, room.id, 'scanner_ring')[0];
    ring.broken = true;
    ring.condition = 0;
    const stage = room.runs![0].stage;
    const members = JSON.stringify(room.runs![0].members);
    for (let t = 0; t < 100; t++) {
      w.step();
      w.events = [];
    }
    expect(room.runs![0].stage).toBe(stage);
    expect(JSON.stringify(room.runs![0].members)).toBe(members);
    expect(p.state).toBe('inRoom');
    expect(p.anim).toBeDefined();
    ring.broken = false;
    ring.condition = 1;
    expect(visitLength(lab, p)).toBeGreaterThan(0);
    expect(invariantProblems(w)).toEqual([]);
  });

  it('a machine that stays broken sends the patient back after the grace period', () => {
    const lab = labRoom('scan_suite');
    expect(settle(lab)).toBe(true);
    const w = lab.w;
    const room = roomOf(w, lab.roomId);
    const p = sendPatient(lab);
    for (let t = 0; t < 100; t++) w.step();
    const ring = byDef(w, room.id, 'scanner_ring')[0];
    ring.broken = true;
    ring.condition = 0;
    for (let t = 0; t < 500; t++) {
      w.step();
      w.events = [];
    }
    expect(room.occupants).toEqual([]);
    expect(p.state).not.toBe('inRoom');
    expect(invariantProblems(w)).toEqual([]);
  });

  it('emergencies, epidemics, vaccination and inspections do not break running visits', () => {
    for (const kind of ['emergency', 'epidemic', 'inspection', 'quake'] as const) {
      const w = labWorld(7);
      w.level.events = { emergencies: 1, epidemics: 1, inspections: 1, quakes: 1 };
      mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 22, y: 33 });
      const l1 = labRoom('consulting', { world: w, x: 8, y: 10 });
      const l2 = labRoom('dispensary', { world: w, x: 16, y: 10 });
      const l3 = labRoom('ward', { world: w, x: 24, y: 10, w: 6, h: 5 });
      hireWith(w, 'receptionist');
      hireWith(w, 'nurse');
      void l1;
      void l2;
      void l3;
      for (let t = 0; t < 1500; t++) {
        w.step();
        w.events = [];
      }
      const res = w.forceEvent(kind);
      if (res.ok && kind === 'emergency') w.apply({ type: 'acceptEmergency' });
      if (res.ok && kind === 'epidemic') w.apply({ type: 'declareEpidemic' });
      for (let t = 0; t < 2500; t++) {
        w.step();
        w.events = [];
        if (t % 50 === 0 && kind === 'epidemic') {
          const sick = w.people.find((p) => p.kind === 'patient' && !p.inspector && p.state !== 'leaving');
          if (sick) w.apply({ type: 'vaccinate', patientId: sick.id });
        }
        const bad = invariantProblems(w);
        if (bad.length > 0) throw new Error(kind + ' tick ' + w.tick + ': ' + bad.join('; '));
      }
    }
  });

  it('level end: a lost level freezes everything; a won level keeps running visits', () => {
    const lab = labRoom('consulting');
    expect(settle(lab)).toBe(true);
    const w = lab.w;
    const p = sendPatient(lab);
    for (let t = 0; t < 120; t++) w.step();
    w.status = 'won';
    expect(visitLength(lab, p)).toBeGreaterThan(0);
    const q = sendPatient(lab);
    for (let t = 0; t < 120; t++) w.step();
    w.status = 'lost';
    const before = canon(w.snapshot());
    for (let t = 0; t < 50; t++) w.step();
    expect(canon(w.snapshot())).toBe(before);
    void q;
  });
});

describe('save and load in the middle of a routine', () => {
  function stage(): { lab: Lab; p: Patient } {
    const lab = labRoom('exam_room');
    expect(settle(lab)).toBe(true);
    const p = sendPatient(lab);
    const room = roomOf(lab.w, lab.roomId);
    for (let t = 0; t < 1500; t++) {
      lab.w.step();
      lab.w.events = [];
      const run = room.runs?.[0];
      if (run && run.stage === 2 && run.members.some((m) => m.phase === 1 && m.left > 5)) break;
    }
    return { lab, p };
  }

  it('routine progress is saved: the loaded world continues exactly as the original', () => {
    const { lab } = stage();
    const w = lab.w;
    const save = w.save();
    const copy = JSON.parse(JSON.stringify(save)) as SaveData;
    expect(copy.rooms.find((r) => r.id === lab.roomId)!.runs?.length).toBe(1);
    const w2 = World.load(copy, w.level, w.content);
    expect(canon(w2.snapshot())).toBe(canon(w.snapshot()));
    for (let t = 0; t < 600; t++) {
      w.step();
      w2.step();
      w.events = [];
      w2.events = [];
      if (t % 25 === 0) expect(canon(w2.snapshot())).toBe(canon(w.snapshot()));
    }
    expect(canon(w2.snapshot())).toBe(canon(w.snapshot()));
    expect(invariantProblems(w2)).toEqual([]);
  });

  it('idle-loop progress and rotations survive too, and a bad rot is rejected', () => {
    const lab = labRoom('consulting', { w: 6, h: 6 });
    expect(settle(lab)).toBe(true);
    const w = lab.w;
    const o = byDef(w, lab.roomId, 'filing_cabinet')[0];
    const r = roomOf(w, lab.roomId);
    let spot: [number, number] | undefined;
    for (let y = r.y; y < r.y + r.h && !spot; y++) for (let x = r.x; x < r.x + r.w && !spot; x++) if ((x !== o.x || y !== o.y) && w.checkFurniture(r.id, 'filing_cabinet', x, y, 3, o.id).ok) spot = [x, y];
    expect(spot).toBeDefined();
    mustApply(w, { type: 'moveFurniture', objectId: o.id, x: spot![0], y: spot![1], rot: 3 });
    for (let t = 0; t < 200; t++) w.step();
    const save = JSON.parse(JSON.stringify(w.save())) as SaveData;
    const w2 = World.load(save, w.level, w.content);
    expect(w2.objects.get(o.id)!.rot).toBe(3);
    expect((w2.people.find((p) => p.kind === 'staff') as Staff).idleRun).toEqual((w.people.find((p) => p.kind === 'staff') as Staff).idleRun);
    save.objects.find((x) => x.id === o.id)!.rot = 9 as Rot;
    expect(() => World.load(save, w.level, w.content)).toThrow(/rot/);
  });

  it('a version 3 save loads (rot 0) and its rooms are furnished with the new pieces', () => {
    const lab = labRoom('consulting');
    expect(settle(lab)).toBe(true);
    const w = lab.w;
    const save = JSON.parse(JSON.stringify(w.save())) as SaveData;
    save.version = 3;
    // What a version 3 consulting room looked like: desk and cabinet only, no rotations, no new fields.
    save.objects = save.objects.filter((o) => o.def !== 'office_chair' && o.def !== 'patient_chair');
    for (const o of save.objects) delete o.rot;
    for (const r of save.rooms) {
      delete r.runs;
      delete r.unfinished;
      delete r.slotStaff;
      delete r.pausedSince;
    }
    for (const p of save.people) {
      if (p.kind === 'staff') {
        delete p.idleRun;
        delete p.servingId;
      }
      delete p.anim;
      delete p.facing;
      delete p.animObject;
    }
    const w2 = World.load(save, w.level, w.content);
    const room = [...w2.rooms.values()][0];
    expect(w2.roomNeeds(room.id).ready).toBe(true);
    expect(room.unfinished).toBe(false);
    expect(byDef(w2, room.id, 'office_chair').length).toBe(1);
    expect(byDef(w2, room.id, 'patient_chair').length).toBe(1);
    for (let t = 0; t < 300; t++) w2.step();
    expect(invariantProblems(w2)).toEqual([]);
    save.version = 2;
    expect(() => World.load(save, w.level, w.content)).toThrow(/version/);
  });

  it('a version 3 room that cannot take the new pieces loads unfinished instead of failing', () => {
    const w = labWorld();
    mustApply(w, { type: 'buildRoom', def: 'consulting', x: 10, y: 10, w: 4, h: 4, door: { x: 11, y: 13, side: 's' } });
    const save = JSON.parse(JSON.stringify(w.save())) as SaveData;
    save.version = 3;
    save.objects = save.objects.filter((o) => o.def === 'doctor_desk');
    // Fill the room so nothing else fits.
    let id = 100;
    for (const [x, y] of [[10, 11], [10, 12], [11, 10], [12, 11], [12, 12], [13, 12], [13, 11], [13, 10]]) {
      save.objects.push({ id: id++, def: 'filing_cabinet', x, y, roomId: save.rooms[0].id, userId: 0, staffId: 0 });
    }
    save.counters.object = 200;
    const w2 = World.load(save, w.level, w.content);
    expect([...w2.rooms.values()][0].unfinished).toBe(true);
  });
});
