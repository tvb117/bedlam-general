import { describe, expect, it } from 'vitest';
import { SAVE_VERSION } from '../src/sim/types';
import type { Command, SaveData } from '../src/sim/types';
import { World } from '../src/sim/world';
import { canon, FIX_CONTENT, fixLevel, fixWorld, hireCustom, FIX_LEVEL } from './fixtures';
import { hire, invariantProblems, mustApply, run } from './scenario';

/** A scripted game on the fixture content: commands keyed by tick. */
const SCRIPT: Record<number, Command[]> = {
  1: [
    { type: 'placeObject', def: 'reception_desk', x: 12, y: 12 },
    { type: 'placeObject', def: 'bench', x: 14, y: 12 },
  ],
  2: [{ type: 'buildRoom', def: 'consulting', x: 5, y: 5, w: 4, h: 4, door: { x: 6, y: 8, side: 's' } }],
  3: [{ type: 'buildRoom', def: 'pharm', x: 9, y: 5, w: 4, h: 4, door: { x: 10, y: 8, side: 's' } }],
  4: [{ type: 'buildRoom', def: 'scan', x: 13, y: 5, w: 4, h: 4, door: { x: 14, y: 8, side: 's' } }],
  5: [{ type: 'buyPlot', plotId: 2 }],
  1200: [{ type: 'buildRoom', def: 'lounge', x: 18, y: 5, w: 4, h: 4, door: { x: 19, y: 8, side: 's' } }],
  1800: [{ type: 'placeObject', def: 'bench', x: 16, y: 12 }],
  2600: [{ type: 'demolishRoom', roomId: 3 }],
  3400: [{ type: 'buildRoom', def: 'pharm', x: 9, y: 5, w: 4, h: 4, door: { x: 10, y: 8, side: 's' } }],
};

function freshGame(seed = 22): World {
  const w = fixWorld({}, seed);
  hire(w, 'receptionist');
  hireCustom(w, 'doctor');
  hireCustom(w, 'nurse');
  hireCustom(w, 'nurse');
  hireCustom(w, 'handyman');
  return w;
}

/** Steps `n` ticks applying the script, checking invariants. */
function play(w: World, n: number): void {
  for (let i = 0; i < n; i++) {
    const cmds = SCRIPT[w.tick + 1];
    if (cmds) for (const c of cmds) w.apply(c);
    run(w, 1);
  }
}

function isPlain(v: unknown, path = 'save'): string | null {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? null : path + ' is not finite';
  if (v === undefined) return path + ' is undefined';
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const r = isPlain(v[i], path + '[' + i + ']');
      if (r) return r;
    }
    return null;
  }
  if (typeof v === 'object') {
    if (Object.getPrototypeOf(v) !== Object.prototype) return path + ' is not a plain object';
    for (const [k, x] of Object.entries(v as object)) {
      const r = isPlain(x, path + '.' + k);
      if (r) return r;
    }
    return null;
  }
  return path + ' has type ' + typeof v;
}

const load = (data: SaveData, level = FIX_LEVEL) => World.load(data, level, FIX_CONTENT);

describe('save and load', () => {
  it('produces plain JSON data with a version and level id', () => {
    const w = freshGame();
    play(w, 2000);
    const save = w.save();
    expect(save.version).toBe(SAVE_VERSION);
    expect(save.levelId).toBe('fixture');
    expect(isPlain(save)).toBeNull();
    expect(JSON.parse(JSON.stringify(save))).toEqual(save);
    expect(save.people.length).toBeGreaterThan(5);
    expect(save.ownedPlots).toEqual([1, 2]);
  });

  it('shares nothing with the live world', () => {
    const w = freshGame();
    play(w, 800);
    const save = w.save();
    const frozen = JSON.stringify(save);
    play(w, 400);
    expect(JSON.stringify(save)).toBe(frozen);
    const copy = load(save);
    copy.money = 1;
    expect(JSON.stringify(save)).toBe(frozen);
  });

  it.each([0, 1, 5, 333, 1300, 2999, 3000, 3700])('a world saved at tick %i continues identically (direct and via JSON)', (n) => {
    const orig = freshGame();
    play(orig, n);
    const save = orig.save();
    const direct = load(save);
    const viaJson = load(JSON.parse(JSON.stringify(save)) as SaveData);
    expect(canon(direct.snapshot())).toBe(canon(orig.snapshot()));
    expect(canon(viaJson.snapshot())).toBe(canon(orig.snapshot()));
    // Same commands from here on, for all three.
    const M = 2500;
    for (const w of [orig, direct, viaJson]) play(w, M);
    expect(canon(direct.snapshot())).toBe(canon(orig.snapshot()));
    expect(canon(viaJson.snapshot())).toBe(canon(orig.snapshot()));
    expect(invariantProblems(viaJson)).toEqual([]);
  });

  it('actually had something going on', () => {
    const w = freshGame();
    play(w, 5500);
    expect(w.stats.cured).toBeGreaterThan(0);
    expect(w.rooms.size).toBeGreaterThanOrEqual(3);
    expect(w.ownedPlots).toEqual([1, 2]);
  });

  it('restores land, rooms, objects, counters and queues exactly', () => {
    const w = freshGame();
    play(w, 3500);
    const l = load(w.save());
    expect(l.ownedPlots).toEqual(w.ownedPlots);
    expect(Array.from(l.grid.owned)).toEqual(Array.from(w.grid.owned));
    expect(Array.from(l.grid.room)).toEqual(Array.from(w.grid.room));
    expect(Array.from(l.grid.blocked)).toEqual(Array.from(w.grid.blocked));
    expect([...l.grid.doors].sort()).toEqual([...w.grid.doors].sort());
    expect(l.grid.version).toBe(w.grid.version);
    expect(l.tick).toBe(w.tick);
    expect(l.money).toBe(w.money);
    expect(l.rng.state).toBe(w.rng.state);
    expect(l.stats).toEqual(w.stats);
    expect(l.people.length).toBe(w.people.length);
    for (const p of l.people) expect(l.getPerson(p.id)).toBe(p);
    // The loaded world can take further commands.
    mustApply(l, { type: 'placeObject', def: 'bench', x: 7, y: 12 });
  });

  it('keeps status and stars, and a lost game stays frozen after loading', () => {
    const won = fixWorld({ goals: [{ kind: 'cured', target: 1, star2: 5, star3: 9 }] });
    won.stats.cured = 6;
    for (let i = 0; i < 100; i++) won.step();
    expect([won.status, won.stars]).toEqual(['won', 2]);
    const w2 = load(won.save(), won.level);
    expect([w2.status, w2.stars]).toEqual(['won', 2]);

    const lost = fixWorld();
    lost.money = -99999;
    for (let i = 0; i < 100; i++) lost.step();
    expect(lost.status).toBe('lost');
    const l2 = load(lost.save());
    expect(l2.status).toBe('lost');
    const t = l2.tick;
    l2.step();
    expect(l2.tick).toBe(t);
  });

  it('keeps hospital value bookkeeping (bought plots) across a save', () => {
    const w = fixWorld();
    mustApply(w, { type: 'buyPlot', plotId: 2 });
    const l = load(w.save());
    expect(l.hospitalValue).toBe(w.hospitalValue);
    expect(l.checkPlot(3).ok).toBe(true);
  });
});

describe('loading bad data', () => {
  const good = () => {
    const w = freshGame();
    play(w, 1500);
    return JSON.parse(JSON.stringify(w.save())) as SaveData;
  };
  const edit = (f: (d: any) => void, level = FIX_LEVEL): unknown => {
    const d = good() as any;
    f(d);
    return () => World.load(d, level, FIX_CONTENT);
  };

  it('rejects a version mismatch', () => {
    expect(edit((d) => (d.version = 99))).toThrow(/version/);
    expect(edit((d) => (d.version = 1))).toThrow(/version/);
  });

  it('rejects a save for another level', () => {
    expect(() => World.load(good(), fixLevel({ id: 'other' }), FIX_CONTENT)).toThrow(/level "fixture"/);
  });

  it('rejects unknown room, object and illness ids', () => {
    expect(edit((d) => (d.rooms[0].def = 'gone'))).toThrow(/unknown room type "gone"/);
    expect(edit((d) => (d.objects[0].def = 'gone'))).toThrow(/unknown object type "gone"/);
    expect(
      edit((d) => {
        d.people.find((p: any) => p.kind === 'patient').illness = 'gone';
      }),
    ).toThrow(/unknown illness "gone"/);
    expect(
      edit((d) => {
        const p = d.people.find((q: any) => q.kind === 'patient');
        p.visited = ['gone'];
      }),
    ).toThrow(/unknown room "gone"/);
  });

  it('rejects content that no longer has what the save uses', () => {
    const smaller = { ...FIX_CONTENT, rooms: { ...FIX_CONTENT.rooms } };
    delete (smaller.rooms as Record<string, unknown>).consulting;
    expect(() => World.load(good(), FIX_LEVEL, smaller)).toThrow(/unknown room type "consulting"/);
  });

  it('rejects structurally broken saves with clear errors', () => {
    for (const bad of [null, undefined, 5, 'x', [], {}]) {
      expect(() => World.load(bad as never, FIX_LEVEL, FIX_CONTENT)).toThrow(Error);
    }
    expect(edit((d) => delete d.people)).toThrow(/people/);
    expect(edit((d) => (d.rooms = {}))).toThrow(/rooms/);
    expect(edit((d) => (d.money = 'lots'))).toThrow(/money/);
    expect(edit((d) => (d.status = 'drawn'))).toThrow(/status/);
    expect(edit((d) => (d.ownedPlots = [1, 77]))).toThrow(/plot 77/);
    expect(edit((d) => (d.ownedPlots = []))).toThrow(/plot 1/);
    expect(edit((d) => (d.rooms[0].x = 500))).toThrow(/outside the map/);
    expect(edit((d) => (d.people[0].x = -3))).toThrow(/outside the map/);
    expect(edit((d) => (d.people[1].id = d.people[0].id))).toThrow(/duplicate person/);
    expect(edit((d) => (d.people[0].roomId = 999))).toThrow(/missing room/);
    expect(edit((d) => (d.objects[0].roomId = 999))).toThrow(/missing room/);
    expect(edit((d) => (d.people[0].path = [1e9]))).toThrow(/path/);
  });

  it('fails with an Error (never a crash) over many random corruptions, and survivors still run', () => {
    let seed = 12345;
    const rnd = (n: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed % n;
    };
    const junk: unknown[] = [null, 'x', -1, 1e12, [], {}, true, 0.5];
    let loaded = 0;
    let rejected = 0;
    for (let k = 0; k < 150; k++) {
      const d = good() as any;
      // Pick a random leaf and replace it.
      const paths: (string | number)[][] = [];
      const walk = (v: any, path: (string | number)[]) => {
        if (v && typeof v === 'object') for (const key of Object.keys(v)) walk(v[key], [...path, Array.isArray(v) ? Number(key) : key]);
        else paths.push(path);
      };
      walk(d, []);
      const path = paths[rnd(paths.length)];
      let at: any = d;
      for (let i = 0; i < path.length - 1; i++) at = at[path[i]];
      at[path[path.length - 1]] = junk[rnd(junk.length)];
      let w: World;
      try {
        w = World.load(d, FIX_LEVEL, FIX_CONTENT);
      } catch (e) {
        expect(e).toBeInstanceOf(Error);
        expect((e as Error).message).toMatch(/Cannot load save/);
        rejected++;
        continue;
      }
      loaded++;
      for (let t = 0; t < 40; t++) w.step();
    }
    expect(rejected).toBeGreaterThan(20);
    expect(loaded).toBeGreaterThan(20);
  }, 30000);
});
