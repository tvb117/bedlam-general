import { describe, expect, it } from 'vitest';
import { TRIAL_WING } from '../src/content/levels';
import { CONTENT } from '../src/content';
import { Grid } from '../src/sim/grid';
import { findPath } from '../src/sim/pathfinding';
import type { Command } from '../src/sim/types';
import { doorFromOutside, World } from '../src/sim/world';

function openGrid(w: number, h: number): Grid {
  const g = new Grid(w, h);
  g.owned.fill(1);
  return g;
}

describe('pathfinding', () => {
  it('finds a shortest path on open floor', () => {
    const g = openGrid(10, 10);
    const path = findPath(g, 0, 0, 5, 3)!;
    expect(path.length).toBe(8);
    expect(path[path.length - 1]).toBe(g.idx(5, 3));
  });

  it('returns an empty path when already there', () => {
    expect(findPath(openGrid(4, 4), 2, 2, 2, 2)).toEqual([]);
  });

  it('cannot enter a room without a door, and uses the door when there is one', () => {
    const g = openGrid(10, 10);
    for (let y = 3; y < 6; y++) for (let x = 3; x < 6; x++) g.room[g.idx(x, y)] = 1;
    expect(findPath(g, 0, 0, 4, 4)).toBeNull();

    g.doors.add(g.edgeKey(5, 4, 'e'));
    const path = findPath(g, 0, 0, 4, 4)!;
    expect(path).not.toBeNull();
    // Must come in through (6,4) -> (5,4).
    const i = path.indexOf(g.idx(5, 4));
    expect(path[i - 1]).toBe(g.idx(6, 4));
  });

  it('does not leave the hospital', () => {
    const g = openGrid(6, 6);
    for (let y = 0; y < 6; y++) g.owned[g.idx(3, y)] = 0;
    expect(findPath(g, 0, 0, 5, 0)).toBeNull();
  });

  it('gives both tiles of an edge the same key', () => {
    const g = openGrid(6, 6);
    expect(g.edgeKey(2, 2, 'n')).toBe(g.edgeKey(2, 1, 's'));
    expect(g.edgeKey(2, 2, 'w')).toBe(g.edgeKey(1, 2, 'e'));
    expect(g.edgeKey(0, 2, 'w')).not.toBe(g.edgeKey(5, 1, 'e'));
  });
});

describe('world', () => {
  const build: Command = { type: 'buildRoom', def: 'consulting', x: 6, y: 6, w: 4, h: 4, door: { x: 9, y: 7, side: 'e' } };

  it('builds a room, charges for it, and refunds half on demolition', () => {
    const w = new World(TRIAL_WING, CONTENT);
    expect(w.apply(build).ok).toBe(true);
    expect(w.money).toBe(TRIAL_WING.startMoney - 2500);
    expect(w.grid.roomAt(7, 7)).toBe(1);
    expect(w.grid.canStep(9, 7, 'e')).toBe(true);
    expect(w.grid.canStep(9, 8, 'e')).toBe(false);

    expect(w.apply({ type: 'demolishRoom', roomId: 1 }).ok).toBe(true);
    expect(w.money).toBe(TRIAL_WING.startMoney - 1250);
    expect(w.grid.canStep(9, 8, 'e')).toBe(true);
  });

  it('rejects bad rooms', () => {
    const w = new World(TRIAL_WING, CONTENT);
    expect(w.apply({ ...build, w: 2 }).ok).toBe(false); // too small
    expect(w.apply({ ...build, x: 2, door: { x: 5, y: 7, side: 'e' } }).ok).toBe(false); // off the plot
    expect(w.apply({ ...build, door: { x: 7, y: 7, side: 'e' } }).ok).toBe(false); // door not on the wall
    expect(w.apply({ ...build, door: { x: 6, y: 6, side: 'n' } }).ok).toBe(true);
    expect(w.apply(build).ok).toBe(false); // overlap
    expect(w.money).toBe(TRIAL_WING.startMoney - 2500);
  });

  it('maps an outside tile to a door position', () => {
    const r = { x: 6, y: 6, w: 4, h: 4 };
    expect(doorFromOutside(r, 10, 7)).toEqual({ x: 9, y: 7, side: 'e' });
    expect(doorFromOutside(r, 7, 5)).toEqual({ x: 7, y: 6, side: 'n' });
    expect(doorFromOutside(r, 5, 5)).toBeNull(); // corner
    expect(doorFromOutside(r, 7, 7)).toBeNull(); // inside
  });

  it('is deterministic for a given seed and command list', () => {
    const run = () => {
      const w = new World(TRIAL_WING, CONTENT, 99);
      for (let t = 0; t < 3000; t++) {
        if (t === 500) w.apply({ ...build, x: 20, door: { x: 20, y: 7, side: 'w' } });
        if (t === 1500) w.apply({ type: 'demolishRoom', roomId: 1 });
        w.step();
      }
      return JSON.stringify(w.snapshot());
    };
    const a = run();
    expect(run()).toBe(a);
    expect(a.length).toBeGreaterThan(100);
  });

  it('keeps people inside the hospital and treated patients leave', () => {
    const w = new World(TRIAL_WING, CONTENT, 7);
    w.apply({ type: 'placeObject', def: 'reception_desk', x: 12, y: 15 });
    w.apply(build);
    w.apply({ type: 'buildRoom', def: 'dispensary', x: 11, y: 6, w: 4, h: 4, door: { x: 12, y: 9, side: 's' } });
    for (const role of ['receptionist', 'doctor', 'nurse'] as const) {
      w.apply({ type: 'hireStaff', candidateId: w.candidates.find((c) => c.role === role)!.id });
    }
    let maxSeen = 0;
    for (let t = 0; t < 8000; t++) {
      w.step();
      maxSeen = Math.max(maxSeen, w.people.length);
      for (const p of w.people) expect(w.grid.isOwned(p.x, p.y)).toBe(true);
    }
    expect(maxSeen).toBeGreaterThan(3);
    expect(w.stats.cured).toBeGreaterThan(5);
    // Patients who were cured have left, so the population stays small.
    expect(w.people.length).toBeLessThan(25);
  });
});
