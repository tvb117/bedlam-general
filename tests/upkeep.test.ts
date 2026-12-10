import { describe, expect, it } from 'vitest';
import { addLitter, dirtiness, dropRubbish, litterTileOk, sweepTile } from '../src/sim/litter';
import { machineDown, replaceMachine } from '../src/sim/machines';
import { needsCheck } from '../src/sim/needs';
import { roomEff, roomInPlace } from '../src/sim/staff';
import { spawnPatient } from '../src/sim/patients';
import { NEED_CHECK, PEST_SIGHT_COST, PRESTIGE_REP_BASE, REPAIR_STRENGTH_LOSS } from '../src/sim/tuning';
import type { SimEvent, Staff } from '../src/sim/types';
import { World } from '../src/sim/world';
import { FIX_CONTENT, build, hireCustom } from './fixtures';
import { mustApply, run } from './scenario';
import type { RunLog } from './scenario';
import { SLOW, addPatient, calm, handymen, level, machWorld, objOf, patientsOf, until } from './p4';

const idx = (w: World, x: number, y: number) => w.grid.idx(x, y);

/** Patients who stand about near the entrance for `ticks` without ever getting ill or giving up. */
function loiterers(seed: number, n: number, ticks: number, setup?: (w: World) => void): World {
  const w = new World(level(), FIX_CONTENT, seed);
  setup?.(w);
  const ps = Array.from({ length: n }, () => addPatient(w));
  for (let t = 0; t < ticks; t++) {
    for (const p of ps) {
      p.health = 1;
      p.happiness = 1;
      p.thirst = 0;
      p.bladder = 0;
    }
    w.step();
    w.events = [];
  }
  return w;
}

const total = (w: World) => [...w.litter.values()].reduce((a, l) => a + l.amount, 0);

describe('litter', () => {
  it('is dropped by patients on corridor tiles only', () => {
    const w = loiterers(3, 25, 3000);
    expect(w.litter.size).toBeGreaterThan(0);
    for (const tile of w.litter.keys()) expect(litterTileOk(w, tile % w.grid.w, (tile / w.grid.w) | 0)).toBe(true);
    expect(dirtiness(w)).toBeGreaterThan(0);
    expect(dirtiness(w)).toBeLessThan(1);
  });

  it('is much rarer with bins close by', () => {
    const none = loiterers(5, 25, 4000);
    const bins = loiterers(5, 25, 4000, (w) => {
      for (const [x, y] of [[8, 12], [12, 12], [10, 11], [9, 13], [11, 13]]) mustApply(w, { type: 'placeObject', def: 'litter_bin', x, y });
    });
    expect(total(none)).toBeGreaterThanOrEqual(6);
    expect(total(bins)).toBeLessThan(total(none) * 0.5);
  });

  it('is only taken by a bin that is near', () => {
    const w = new World(level(), FIX_CONTENT, 9);
    mustApply(w, { type: 'placeObject', def: 'litter_bin', x: 8, y: 12 });
    const p = spawnPatient(w, 'flu');
    const drops = (x: number, y: number) => {
      p.x = x;
      p.y = y;
      let n = 0;
      for (let i = 0; i < 300; i++) if (dropRubbish(w, p)) n++;
      return n;
    };
    expect(drops(10, 12)).toBeLessThan(80); // two tiles from the bin
    expect(drops(15, 10)).toBe(300); // nowhere near it
  });

  it('caps a pile, and a mess outranks rubbish', () => {
    const w = new World(level(), FIX_CONTENT, 1);
    for (let i = 0; i < 10; i++) addLitter(w, 8, 12, 'rubbish');
    expect(w.litter.get(idx(w, 8, 12))).toEqual({ kind: 'rubbish', amount: 3 });
    addLitter(w, 8, 12, 'mess');
    expect(w.litter.get(idx(w, 8, 12))!.kind).toBe('mess');
    sweepTile(w, idx(w, 8, 12));
    sweepTile(w, idx(w, 8, 12));
    sweepTile(w, idx(w, 8, 12));
    expect(w.litter.size).toBe(0);
  });

  it('makes patients who walk past it unhappier', () => {
    const happinessAfter = (dirty: boolean) => {
      const w = new World(level(), FIX_CONTENT, 2);
      const p = addPatient(w);
      p.x = 10;
      p.y = 12;
      if (dirty) for (const [x, y] of [[10, 12], [9, 12], [11, 12], [10, 11], [10, 13]]) addLitter(w, x, y, 'rubbish', 3);
      const start = p.happiness;
      for (let i = 0; i < 20; i++) {
        p.x = 10;
        p.y = 12;
        p.path = [];
        w.step();
        w.events = [];
      }
      return start - p.happiness;
    };
    expect(happinessAfter(true)).toBeGreaterThan(happinessAfter(false));
  });

  it('slows reputation gain when the place is filthy', () => {
    const repGain = (filthy: boolean) => {
      const w = new World(level({ illnesses: ['flu'] }), FIX_CONTENT, 8);
      build(w, 'pharm', 5);
      hireCustom(w, 'nurse');
      const p = addPatient(w);
      p.diagnosed = true;
      p.diagnosis = 1;
      if (filthy) {
        for (let y = 10; y <= 13; y++) for (let x = 6; x <= 14; x++) addLitter(w, x, y, 'rubbish', 3);
        expect(dirtiness(w)).toBe(1);
      }
      expect(until(w, () => w.stats.cured >= 1, 4000)).toBe(true);
      return w.stats.reputation - 500;
    };
    const clean = repGain(false);
    const dirty = repGain(true);
    expect(clean).toBeCloseTo(3 * PRESTIGE_REP_BASE, 5); // a bare room (prestige 0) scales cure reputation by 0.95
    expect(dirty).toBeCloseTo(3 * PRESTIGE_REP_BASE * (1 - 0.35), 5);
  });

  it('is swept up by a handyman, messes included', () => {
    const w = new World(level(), FIX_CONTENT, 4);
    const id = hireCustom(w, 'handyman');
    addLitter(w, 8, 12, 'rubbish', 2);
    addLitter(w, 12, 11, 'mess', 1);
    addLitter(w, 6, 10, 'rubbish', 1);
    const kinds = new Set<string>();
    expect(
      until(
        w,
        () => {
          const t = (w.getPerson(id) as Staff).task;
          if (t) kinds.add(t.kind);
          return w.litter.size === 0;
        },
        3000,
      ),
    ).toBe(true);
    expect([...kinds]).toEqual(['sweep']);
    run(w, 100);
    expect((w.getPerson(id) as Staff).task).toBeUndefined();
  });

  it('is cleared from tiles that get built over', () => {
    const w = new World(level(), FIX_CONTENT, 4);
    addLitter(w, 12, 11, 'rubbish');
    expect(w.litter.size).toBe(1);
    mustApply(w, { type: 'placeObject', def: 'drinks_machine', x: 12, y: 11 });
    run(w, 25);
    expect(w.litter.size).toBe(0);
  });
});

describe('pests', () => {
  const heavy = (w: World) => {
    for (let y = 10; y <= 12; y++) for (let x = 8; x <= 11; x++) addLitter(w, x, y, 'rubbish', 3);
  };

  it('appear near heavy litter, stay on corridor tiles, and vanish when it is cleaned', () => {
    const w = new World(level(), FIX_CONTENT, 6);
    heavy(w);
    const log: RunLog = { events: [], moneyIn: 0 };
    expect(until(w, () => w.pests.length > 0, 1500, log)).toBe(true);
    run(w, 600, log);
    expect(w.pests.length).toBeGreaterThan(0);
    expect(w.pests.length).toBeLessThanOrEqual(6);
    expect(log.events.some((e) => e.type === 'notice' && /Pests/.test(e.text))).toBe(true);
    const moved = new Set(w.pests.map((p) => p.x + ',' + p.y));
    run(w, 300);
    for (const p of w.pests) {
      expect(litterTileOk(w, p.x, p.y)).toBe(true);
      moved.add(p.x + ',' + p.y);
    }
    expect(moved.size).toBeGreaterThan(1); // they scurry
    w.litter.clear();
    run(w, 25);
    expect(w.pests.length).toBe(0);
  });

  it('do not turn up for a little litter', () => {
    const w = new World(level(), FIX_CONTENT, 6);
    addLitter(w, 8, 12, 'rubbish', 3);
    addLitter(w, 14, 10, 'rubbish', 3);
    run(w, 1000);
    expect(w.pests.length).toBe(0);
  });

  it('cost a patient who sees one a little happiness, once in a while', () => {
    const w = new World(level(), FIX_CONTENT, 6);
    const p = addPatient(w);
    p.x = 10;
    p.y = 12;
    w.pests.push({ id: w.nextPestId++, x: 10, y: 12, tx: 10, ty: 12, progress: 0, look: 1 });
    while ((w.tick + p.id) % NEED_CHECK !== 0) w.tick++;
    const h = p.happiness;
    needsCheck(w, p);
    expect(p.happiness).toBeCloseTo(h - PEST_SIGHT_COST, 8);
    w.tick += NEED_CHECK;
    needsCheck(w, p);
    expect(p.happiness).toBeCloseTo(h - PEST_SIGHT_COST, 8); // not again so soon
    w.tick += 400;
    while ((w.tick + p.id) % NEED_CHECK !== 0) w.tick++;
    needsCheck(w, p);
    expect(p.happiness).toBeCloseTo(h - 2 * PEST_SIGHT_COST, 8);
  });
});

describe('machine wear', () => {
  it('loses condition with every finished visit', () => {
    const { w, rig } = machWorld({ handyman: false });
    expect(rig.condition).toBe(1);
    expect(rig.strength).toBe(1);
    addPatient(w, 'jam');
    expect(until(w, () => rig.condition! < 1, 3000)).toBe(true);
    expect(rig.condition).toBeCloseTo(0.75, 5);
    expect(rig.broken).toBe(false);
  });

  it('slows visits and weakens effects when worn', () => {
    const { w, rig } = machWorld();
    const room = w.rooms.get(rig.roomId)!;
    const fresh = roomEff(w, room);
    rig.condition = 0.4;
    const worn = roomEff(w, room);
    rig.condition = 0.05;
    const wrecked = roomEff(w, room);
    expect(worn).toBeLessThan(fresh);
    expect(wrecked).toBeLessThan(worn);
    rig.condition = 0.6;
    expect(roomEff(w, room)).toBeCloseTo(fresh, 8); // no penalty above the wear line
  });

  it('breaks down at zero: a notice, an event, smoke, and the room stops operating', () => {
    const { w, rig } = machWorld({ handyman: false });
    const room = w.rooms.get(rig.roomId)!;
    rig.condition = 0.2;
    for (let i = 0; i < 3; i++) addPatient(w, 'jam');
    const log: RunLog = { events: [], moneyIn: 0 };
    expect(until(w, () => !!rig.broken, 3000, log)).toBe(true);
    expect(rig.condition).toBe(0);
    const broke = log.events.filter((e): e is Extract<SimEvent, { type: 'machineBroke' }> => e.type === 'machineBroke');
    expect(broke).toHaveLength(1);
    expect(broke[0].objectId).toBe(rig.id);
    expect(log.events.some((e) => e.type === 'notice' && e.text === 'The Rig in the Machine Room needs repair')).toBe(true);
    expect(machineDown(w, room)).toBe(true);
    expect(roomInPlace(w, room)).toBe(false);
    // Patients wait: nobody is admitted and nobody is treated for as long as it stays broken.
    const cured = w.stats.cured;
    run(w, 600);
    expect(room.occupants).toHaveLength(0);
    expect(w.stats.cured).toBe(cured);
    expect(rig.condition).toBe(0);
    expect(patientsOf(w).length).toBeGreaterThan(0);
  });

  it('is repaired by a handyman, who weakens it a little, after which the room works again', () => {
    const { w, rig } = machWorld({ handyman: false });
    rig.condition = 0.2;
    for (let i = 0; i < 2; i++) addPatient(w, 'jam');
    until(w, () => !!rig.broken, 3000);
    const id = hireCustom(w, 'handyman');
    const log: RunLog = { events: [], moneyIn: 0 };
    let sawFixing = false;
    expect(
      until(
        w,
        () => {
          if (rig.fixing) {
            sawFixing = true;
            expect(rig.fixing).toBe(id);
            expect(machineDown(w, w.rooms.get(rig.roomId)!)).toBe(true);
          }
          return !rig.broken;
        },
        3000,
        log,
      ),
    ).toBe(true);
    expect(sawFixing).toBe(true);
    expect(log.events.filter((e) => e.type === 'machineRepaired')).toHaveLength(1);
    expect(rig.strength).toBeCloseTo(1 - REPAIR_STRENGTH_LOSS, 8);
    expect(rig.condition).toBeCloseTo(rig.strength!, 8);
    expect(rig.fixing).toBe(0);
    const cured = w.stats.cured;
    expect(until(w, () => w.stats.cured > cured, 3000)).toBe(true);
  });

  it('gets weaker with every repair, nags when it should be replaced, and is restored by replaceMachine', () => {
    const { w, rig } = machWorld({ handyman: true });
    const log: RunLog = { events: [], moneyIn: 0 };
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) {
      rig.broken = true;
      rig.condition = 0;
      expect(until(w, () => !rig.broken, 3000, log)).toBe(true);
      seen.push(Math.round(rig.strength! * 100) / 100);
    }
    expect(seen).toEqual([0.9, 0.8, 0.7, 0.6, 0.5, 0.4]);
    expect(log.events.some((e) => e.type === 'notice' && e.text === 'The Rig in the Machine Room is worn out and should be replaced')).toBe(true);

    const money = w.money;
    w.money = 100;
    expect(w.apply({ type: 'replaceMachine', objectId: rig.id })).toEqual({ ok: false, reason: 'Not enough money' });
    expect(rig.strength).toBeCloseTo(0.4, 8);
    w.money = money;
    mustApply(w, { type: 'replaceMachine', objectId: rig.id });
    expect(w.money).toBe(money - 700);
    expect(rig.strength).toBe(1);
    expect(rig.condition).toBe(1);
    expect(rig.broken).toBe(false);
    expect(w.apply({ type: 'replaceMachine', objectId: rig.id }).ok).toBe(false); // as good as new
    expect(w.apply({ type: 'replaceMachine', objectId: 99999 }).ok).toBe(false);
    const cab = [...w.objects.values()].find((o) => o.def !== 'rig');
    if (cab) expect(w.apply({ type: 'replaceMachine', objectId: cab.id }).ok).toBe(false);
    expect(replaceMachine(w, rig.id).ok).toBe(false);
  });

  it('repairs a broken machine for good measure only down to the minimum strength', () => {
    const { w, rig } = machWorld({ handyman: true });
    for (let i = 0; i < 12; i++) {
      rig.broken = true;
      rig.condition = 0;
      until(w, () => !rig.broken, 3000);
    }
    expect(rig.strength).toBeCloseTo(0.2, 8);
    expect(rig.condition).toBeCloseTo(0.2, 8);
  });

  it('wears the drinks machine too, and a broken one sells nothing', () => {
    const w = new World(level(), FIX_CONTENT, 3);
    mustApply(w, { type: 'placeObject', def: 'drinks_machine', x: 14, y: 11 });
    const m = objOf(w, 'drinks_machine');
    expect(m.condition).toBe(1);
    m.broken = true;
    m.condition = 0;
    const p = addPatient(w);
    p.thirst = 0.95;
    run(w, 200);
    expect(p.errand).toBeUndefined();
    expect(p.blocked! & 1).toBe(1);
  });
});

describe('handyman jobs', () => {
  /** A broken rig in the machine room and a pile of rubbish near the entrance, with a handyman at the entrance. */
  function jobs(priorities?: { repair: number; clean: number }) {
    const { w, rig } = machWorld({ handyman: false });
    rig.broken = true;
    rig.condition = 0;
    addLitter(w, 10, 12, 'rubbish', 1);
    const id = hireCustom(w, 'handyman');
    if (priorities) mustApply(w, { type: 'setHandymanPriorities', staffId: id, ...priorities });
    const first: string[] = [];
    const log: RunLog = { events: [], moneyIn: 0 };
    for (let i = 0; i < 4000; i++) {
      run(w, 1, log);
      const t = (w.getPerson(id) as Staff).task;
      if (t && first[first.length - 1] !== t.kind) first.push(t.kind);
      if (!rig.broken && w.litter.size === 0 && !t) break;
    }
    return { w, rig, first };
  }

  it('repairs before sweeping by default', () => {
    const { first, rig, w } = jobs();
    expect(first).toEqual(['repair', 'sweep']);
    expect(rig.broken).toBe(false);
    expect(w.litter.size).toBe(0);
  });

  it('sweeps first when cleaning is weighted heavily', () => {
    const { first } = jobs({ repair: 1, clean: 6 });
    expect(first).toEqual(['sweep', 'repair']);
  });

  it('never repairs with a repair weight of zero, and never sweeps with a clean weight of zero', () => {
    const a = jobs({ repair: 0, clean: 1 });
    expect(a.first).toEqual(['sweep']);
    expect(a.rig.broken).toBe(true);
    const b = jobs({ repair: 1, clean: 0 });
    expect(b.first).toEqual(['repair']);
    expect(b.w.litter.size).toBe(1);
  });

  it('validates priorities', () => {
    const { w } = machWorld({ handyman: true });
    const h = handymen(w)[0];
    expect(w.apply({ type: 'setHandymanPriorities', staffId: h.id, repair: 3, clean: 0.5 }).ok).toBe(true);
    expect(h.priorities).toEqual({ repair: 3, clean: 0.5 });
    expect(w.apply({ type: 'setHandymanPriorities', staffId: h.id, repair: 99, clean: 1 }).ok).toBe(true);
    expect(h.priorities).toEqual({ repair: 10, clean: 1 });
    for (const bad of [{ repair: -1, clean: 1 }, { repair: NaN, clean: 1 }, { repair: 1, clean: Infinity }]) {
      expect(w.apply({ type: 'setHandymanPriorities', staffId: h.id, ...bad }).ok).toBe(false);
    }
    expect(h.priorities).toEqual({ repair: 10, clean: 1 });
    expect(w.apply({ type: 'setHandymanPriorities', staffId: 12345, repair: 1, clean: 1 }).ok).toBe(false);
    const nurse = w.people.find((p) => p.kind === 'staff' && p.role === 'nurse')!;
    expect(w.apply({ type: 'setHandymanPriorities', staffId: nurse.id, repair: 1, clean: 1 }).ok).toBe(false);
  });

  it('maintains a worn machine when nobody is mid-visit, pausing the room while they work', () => {
    const { w, rig } = machWorld({ handyman: false });
    rig.condition = 0.3;
    const id = hireCustom(w, 'handyman');
    const room = w.rooms.get(rig.roomId)!;
    const log: RunLog = { events: [], moneyIn: 0 };
    let kind = '';
    let paused = false;
    expect(
      until(
        w,
        () => {
          const t = (w.getPerson(id) as Staff).task;
          if (t) kind = t.kind;
          if (rig.fixing) paused = machineDown(w, room);
          return rig.condition! > 0.9;
        },
        3000,
        log,
      ),
    ).toBe(true);
    expect(kind).toBe('maintain');
    expect(paused).toBe(true);
    expect(rig.strength).toBeCloseTo(0.97, 8);
    expect(log.events.some((e) => e.type === 'machineRepaired')).toBe(false);
    expect(until(w, () => !(w.getPerson(id) as Staff).task, 200)).toBe(true);
    expect(machineDown(w, room)).toBe(false);
  });

  it('leaves a machine alone while a patient is being treated on it', () => {
    const lvl = level({ illnesses: ['jam'] });
    const w = new World(lvl, SLOW, 5);
    build(w, 'mach', 5);
    hireCustom(w, 'nurse');
    run(w, 300);
    addPatient(w, 'jam');
    const room = [...w.rooms.values()][0];
    expect(until(w, () => patientsOf(w).some((p) => p.phase === 'visit'), 3000)).toBe(true);
    expect(room.occupants).toHaveLength(1);
    const rig = objOf(w, 'rig');
    rig.condition = 0.3;
    const id = hireCustom(w, 'handyman');
    const kinds = new Set<string>();
    for (let i = 0; i < 600; i++) {
      run(w, 1);
      const t = (w.getPerson(id) as Staff).task;
      if (t) kinds.add(t.kind);
    }
    expect(kinds.has('maintain')).toBe(false);
    expect(rig.condition).toBe(0.3);
  });

  it('does not maintain machines that are only a little worn', () => {
    const { w, rig } = machWorld({ handyman: true });
    rig.condition = 0.5;
    run(w, 600);
    expect(rig.condition).toBe(0.5);
  });

  it('shows what each handyman is doing, rests when tired, and can have several at work', () => {
    const w = new World(level(), FIX_CONTENT, 4);
    build(w, 'consulting', 5);
    mustApply(w, { type: 'buildRoom', def: 'lounge', x: 9, y: 5, w: 4, h: 4, door: { x: 10, y: 8, side: 's' } });
    const a = hireCustom(w, 'handyman');
    const b = hireCustom(w, 'handyman');
    for (let i = 0; i < 6; i++) addLitter(w, 6 + i, 11, 'rubbish', 2);
    const tasks = new Set<string>();
    for (let i = 0; i < 400; i++) {
      run(w, 1);
      const ta = (w.getPerson(a) as Staff).task;
      const tb = (w.getPerson(b) as Staff).task;
      if (ta && tb) {
        expect(ta.tile === tb.tile).toBe(false); // they split the work
        tasks.add('both');
      }
    }
    expect(tasks.has('both')).toBe(true);
    (w.getPerson(a) as Staff).fatigue = 0.95;
    expect(until(w, () => (w.getPerson(a) as Staff).state === 'toRest' || (w.getPerson(a) as Staff).state === 'resting', 1500)).toBe(true);
    expect(until(w, () => (w.getPerson(a) as Staff).fatigue < 0.15, 2500)).toBe(true);
  });
});

describe('calm patients stay calm', () => {
  it('a patient with no needs asks for nothing', () => {
    const w = new World(level(), FIX_CONTENT, 1);
    const p = addPatient(w);
    calm(p);
    run(w, 50);
    expect(p.errand).toBeUndefined();
  });
});
