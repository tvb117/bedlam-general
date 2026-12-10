import { describe, expect, it } from 'vitest';
import { staffTileOf } from '../src/sim/objects';
import { requiredSkills } from '../src/sim/candidates';
import { assignStaff, matchSlots, roomEff, roomInPlace, roomStaffTiles, roomStaffed } from '../src/sim/staff';
import type { Room, Staff } from '../src/sim/types';
import { DAYS_PER_MONTH, TICKS_PER_DAY } from '../src/sim/world';
import { build, canon, fixLevel, fixWorld, hireCustom } from './fixtures';
import { mustApply, run } from './scenario';

const staffById = (w: ReturnType<typeof fixWorld>, id: number) => w.people.find((p) => p.id === id) as Staff;
const room = (w: ReturnType<typeof fixWorld>, def: string): Room => [...w.rooms.values()].find((r) => r.def === def)!;

describe('multi-staff rooms', () => {
  it('needs every post filled, each at their post, on distinct tiles', () => {
    const w = fixWorld();
    build(w, 'op', 5, 6, 6);
    const op = room(w, 'op');
    const plain = hireCustom(w, 'doctor');
    const nurse = hireCustom(w, 'nurse');
    run(w, 600);
    // A plain doctor cannot be the surgeon, so the room stays closed.
    expect(roomStaffed(w, op)).toBe(false);
    expect(op.staff).toEqual([nurse]);
    expect(staffById(w, plain).roomId).toBe(0);
    const log = { events: [] as { type: string; text?: string }[], moneyIn: 0 };
    run(w, 200, log as never);
    expect(log.events.some((e) => e.type === 'notice' && e.text === 'No surgeon for the Operating Theatre')).toBe(false); // rate limited, already shown earlier
    const surgeon = hireCustom(w, 'doctor', { skills: ['surgeon'] });
    expect(roomInPlace(w, op)).toBe(false);
    run(w, 600);
    expect(roomStaffed(w, op)).toBe(true);
    expect(roomInPlace(w, op)).toBe(true);
    expect([...op.staff].sort()).toEqual([nurse, surgeon].sort());
    const a = staffById(w, surgeon);
    const b = staffById(w, nurse);
    expect(w.grid.idx(a.x, a.y)).not.toBe(w.grid.idx(b.x, b.y));
    expect(w.grid.roomAt(a.x, a.y)).toBe(op.id);
    expect(w.grid.roomAt(b.x, b.y)).toBe(op.id);
    expect(staffById(w, plain).roomId).toBe(0); // the plain doctor is not needed
  });

  it('warns about the missing skilled post by name', () => {
    const w = fixWorld();
    build(w, 'op', 5, 6, 6);
    hireCustom(w, 'nurse');
    const log = { events: [] as { type: string; text?: string }[], moneyIn: 0 };
    run(w, 300, log as never);
    expect(log.events.some((e) => e.type === 'notice' && e.text === 'No surgeon for the Operating Theatre')).toBe(true);
  });

  it('gives every slot a distinct reachable tile, staff-tile objects first', () => {
    const w = fixWorld();
    build(w, 'op', 5, 6, 6);
    const op = room(w, 'op');
    const tiles = roomStaffTiles(w, op);
    expect(tiles.length).toBe(2);
    expect(new Set(tiles).size).toBe(2);
    const table = [...w.objects.values()].find((o) => o.def === 'table')!;
    const st = staffTileOf(w.content.objects.table, table.x, table.y, table.rot ?? 0)!;
    expect(tiles[0]).toBe(w.grid.idx(st.x, st.y)); // the table's staff tile
    for (const t of tiles) {
      expect(w.grid.roomAt(t % w.grid.w, (t / w.grid.w) | 0)).toBe(op.id);
      expect(w.grid.blocked[t]).toBe(0);
    }
  });

  it('stands two doctors of one room on different object tiles', () => {
    const w = fixWorld();
    build(w, 'duo', 5, 6, 6);
    const duo = room(w, 'duo');
    const tiles = roomStaffTiles(w, duo);
    expect(tiles.length).toBe(2);
    expect(tiles[0]).not.toBe(tiles[1]);
    const objs = [...w.objects.values()].filter((o) => o.roomId === duo.id && w.content.objects[o.def].staff);
    expect(objs.length).toBe(2);
  });

  it.each([['plain first'], ['surgeon first']])('fills a doctor + surgeon room whatever the hiring order (%s)', (order) => {
    const w = fixWorld();
    build(w, 'duo', 5, 6, 6);
    const duo = room(w, 'duo');
    let plain: number;
    let surg: number;
    if (order === 'plain first') {
      plain = hireCustom(w, 'doctor');
      surg = hireCustom(w, 'doctor', { skills: ['surgeon'] });
    } else {
      surg = hireCustom(w, 'doctor', { skills: ['surgeon'] });
      plain = hireCustom(w, 'doctor');
    }
    run(w, 800);
    expect(roomInPlace(w, duo)).toBe(true);
    // The matching puts the surgeon in the surgeon slot (slot 1) and the other in slot 0.
    expect(matchSlots(w, duo)).toEqual([plain, surg]);
  });

  it('two surgeons staff a doctor + surgeon room', () => {
    const w = fixWorld();
    build(w, 'duo', 5, 6, 6);
    hireCustom(w, 'doctor', { skills: ['surgeon'] });
    hireCustom(w, 'doctor', { skills: ['surgeon'] });
    run(w, 800);
    expect(roomInPlace(w, room(w, 'duo'))).toBe(true);
  });

  it('visit effectiveness is the average ability of the room staff', () => {
    const w = fixWorld();
    build(w, 'op', 5, 6, 6);
    hireCustom(w, 'doctor', { skills: ['surgeon'], ability: 0.2 });
    hireCustom(w, 'nurse', { ability: 0.8 });
    run(w, 800);
    const op = room(w, 'op');
    expect(roomInPlace(w, op)).toBe(true);
    for (const id of op.staff) staffById(w, id).fatigue = 0;
    expect(roomEff(w, op)).toBeCloseTo(0.5, 10);
  });

  it('staffs facility rooms that list staff, and nothing else happens', () => {
    const w = fixWorld();
    build(w, 'lab', 5);
    const lab = room(w, 'lab');
    const r = hireCustom(w, 'doctor', { skills: ['researcher'] });
    run(w, 600);
    expect(lab.staff).toEqual([r]);
    expect(roomInPlace(w, lab)).toBe(true);
    expect(w.stats.cured).toBe(0);
  });

  it('firing one member closes the room until replaced, without trouble', () => {
    const w = fixWorld();
    build(w, 'op', 5, 6, 6);
    const surgeon = hireCustom(w, 'doctor', { skills: ['surgeon'] });
    hireCustom(w, 'nurse');
    run(w, 800);
    const op = room(w, 'op');
    expect(roomInPlace(w, op)).toBe(true);
    mustApply(w, { type: 'fireStaff', staffId: surgeon });
    expect(roomStaffed(w, op)).toBe(false);
    run(w, 400);
    hireCustom(w, 'doctor', { skills: ['surgeon'] });
    run(w, 800);
    expect(roomInPlace(w, op)).toBe(true);
  });
});

describe('skilled doctors and posts', () => {
  it('a surgeon goes to the surgeon post and a plain doctor to the plain post', () => {
    const w = fixWorld();
    build(w, 'consulting', 5);
    build(w, 'op', 10, 6, 6);
    const plain = hireCustom(w, 'doctor');
    const surgeon = hireCustom(w, 'doctor', { skills: ['surgeon'] });
    hireCustom(w, 'nurse');
    run(w, 800);
    expect(staffById(w, surgeon).roomId).toBe(room(w, 'op').id);
    expect(staffById(w, plain).roomId).toBe(room(w, 'consulting').id);
  });

  it('skilled preference does not depend on who is nearer or hired first', () => {
    const w = fixWorld();
    build(w, 'op', 5, 6, 6);
    build(w, 'consulting', 12); // nearer the entrance side than the theatre
    const surgeon = hireCustom(w, 'doctor', { skills: ['surgeon'] });
    hireCustom(w, 'nurse');
    run(w, 800);
    expect(staffById(w, surgeon).roomId).toBe(room(w, 'op').id);
  });

  it('plain posts are not starved: an idle skilled doctor staffs them when no skilled post is open', () => {
    const w = fixWorld();
    build(w, 'consulting', 5);
    const surgeon = hireCustom(w, 'doctor', { skills: ['surgeon'] });
    run(w, 600);
    expect(staffById(w, surgeon).roomId).toBe(room(w, 'consulting').id);
    expect(roomInPlace(w, room(w, 'consulting'))).toBe(true);
  });

  it('with one surgeon and two open posts the surgeon takes the skilled post and the plain post waits for a plain doctor', () => {
    const w = fixWorld();
    build(w, 'consulting', 5);
    build(w, 'psych', 10);
    const shrink = hireCustom(w, 'doctor', { skills: ['psychiatrist'] });
    const plain = hireCustom(w, 'doctor');
    run(w, 800);
    expect(staffById(w, shrink).roomId).toBe(room(w, 'psych').id);
    expect(staffById(w, plain).roomId).toBe(room(w, 'consulting').id);
  });

  it('prefers the less skilled doctor for a plain post when both are free', () => {
    const w = fixWorld();
    const multi = hireCustom(w, 'doctor', { skills: ['surgeon', 'psychiatrist'] });
    const plain = hireCustom(w, 'doctor');
    build(w, 'consulting', 5);
    run(w, 800);
    expect(staffById(w, plain).roomId).toBe(room(w, 'consulting').id);
    expect(staffById(w, multi).roomId).toBe(0);
  });
});

describe('candidate pool', () => {
  const skillLevel = fixLevel({ rooms: ['consulting', 'op', 'psych', 'lab', 'pharm'] });

  const check = (w: ReturnType<typeof fixWorld>) => {
    for (const skill of requiredSkills(w)) {
      expect(w.candidates.some((c) => c.role === 'doctor' && c.skills.includes(skill))).toBe(true);
    }
    const ids = w.candidates.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const role of ['doctor', 'nurse', 'receptionist', 'handyman'] as const) {
      expect(w.candidates.filter((c) => c.role === role).length).toBeGreaterThanOrEqual(3);
    }
  };

  it('reports the skills the level needs', () => {
    expect(requiredSkills(fixWorld(skillLevel))).toEqual(['surgeon', 'psychiatrist', 'researcher']);
    expect(requiredSkills(fixWorld({ rooms: ['consulting', 'lab'] }))).toEqual(['researcher']);
    expect(requiredSkills(fixWorld({ rooms: ['consulting', 'pharm'] }))).toEqual([]);
  });

  it('always holds a candidate per needed skill, for many seeds, hires and months', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const w = fixWorld(skillLevel, seed);
      check(w);
      for (let i = 0; i < 6; i++) {
        // Hire every skilled candidate there is.
        for (const c of [...w.candidates]) if (c.skills.length > 0) mustApply(w, { type: 'hireStaff', candidateId: c.id });
        check(w);
        run(w, TICKS_PER_DAY * DAYS_PER_MONTH, undefined, false);
        check(w);
      }
    }
  });

  it('keeps the pool near three per role (a forced candidate replaces a spare doctor)', () => {
    const w = fixWorld(skillLevel, 4);
    for (let i = 0; i < 24; i++) run(w, TICKS_PER_DAY * DAYS_PER_MONTH, undefined, false);
    const docs = w.candidates.filter((c) => c.role === 'doctor').length;
    expect(docs).toBeGreaterThanOrEqual(3);
    expect(docs).toBeLessThanOrEqual(6);
  });

  it('is deterministic', () => {
    const a = fixWorld(skillLevel, 9);
    const b = fixWorld(skillLevel, 9);
    for (const w of [a, b]) {
      for (const c of [...w.candidates]) if (c.skills.length > 0) mustApply(w, { type: 'hireStaff', candidateId: c.id });
      run(w, TICKS_PER_DAY * DAYS_PER_MONTH * 3, undefined, false);
    }
    expect(canon(a.candidates)).toBe(canon(b.candidates));
  });
});

describe('skilled doctors on plain posts', () => {
  it('moves a surgeon off a plain post when the surgeon post opens, and refills the plain post', () => {
    const w = fixWorld();
    build(w, 'consulting', 5);
    const cons = room(w, 'consulting');
    const surgeon = hireCustom(w, 'doctor', { skills: ['surgeon'] });
    run(w, 400);
    expect(cons.staff).toEqual([surgeon]); // the only doctor takes the plain post
    build(w, 'op', 10, 6, 6);
    const op = room(w, 'op');
    const nurse = hireCustom(w, 'nurse');
    run(w, 600);
    expect(op.staff).toContain(surgeon);
    expect(op.staff).toContain(nurse);
    expect(roomStaffed(w, op)).toBe(true);
    expect(cons.staff).toEqual([]); // no other doctor yet
    const plain = hireCustom(w, 'doctor');
    run(w, 400);
    expect(cons.staff).toEqual([plain]);
    expect(op.staff).toContain(surgeon);
  });

  it('does not move a surgeon who is mid-visit', () => {
    const w = fixWorld();
    build(w, 'consulting', 5);
    const cons = room(w, 'consulting');
    const surgeon = hireCustom(w, 'doctor', { skills: ['surgeon'] });
    run(w, 400);
    cons.occupants = [999]; // pretend a patient is being seen
    build(w, 'op', 10, 6, 6);
    hireCustom(w, 'nurse');
    for (let i = 0; i < 20; i++) assignStaff(w); // occupants are purged by step(), so call the assignment directly
    expect(cons.staff).toEqual([surgeon]);
  });
});
