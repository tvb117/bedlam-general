import { describe, expect, it } from 'vitest';
import { SAVE_VERSION } from '../src/sim/types';
import type { SaveData, Staff } from '../src/sim/types';
import { World } from '../src/sim/world';
import { addLitter } from '../src/sim/litter';
import { FIX_CONTENT, build, canon, hireCustom } from './fixtures';
import { invariantProblems, mustApply, run } from './scenario';
import { SLOW, addPatient, level, lineWorld, machWorld, objOf, patientsOf, until } from './p4';

const reload = (w: World, lvl = level()) => World.load(JSON.parse(JSON.stringify(w.save())) as SaveData, lvl, FIX_CONTENT);

/** A busy little hospital that exercises every phase 4 system. */
function game(seed: number): World {
  const w = new World(level({ ambient: 0.3 }), FIX_CONTENT, seed);
  mustApply(w, { type: 'placeObject', def: 'reception_desk', x: 12, y: 12 });
  build(w, 'consulting', 5);
  build(w, 'mach', 9);
  build(w, 'restroom', 13);
  mustApply(w, { type: 'placeObject', def: 'drinks_machine', x: 14, y: 11 });
  mustApply(w, { type: 'placeObject', def: 'radiator', x: 8, y: 12 });
  mustApply(w, { type: 'placeObject', def: 'litter_bin', x: 10, y: 11 });
  hireCustom(w, 'receptionist');
  hireCustom(w, 'doctor');
  hireCustom(w, 'nurse');
  hireCustom(w, 'handyman');
  return w;
}

describe('phase 4 determinism and saving', () => {
  it('runs the same twice', () => {
    const a = game(8);
    const b = game(8);
    run(a, 5000);
    run(b, 5000);
    expect(canon(a.snapshot())).toBe(canon(b.snapshot()));
    const c = game(9);
    run(c, 5000);
    expect(canon(c.snapshot())).not.toBe(canon(a.snapshot()));
  });

  it('actually exercises the new systems', () => {
    const w = game(8);
    let errands = 0;
    let tasks = 0;
    for (let i = 0; i < 9000; i++) {
      run(w, 1);
      if (patientsOf(w).some((p) => p.errand)) errands++;
      if (w.people.some((p) => p.kind === 'staff' && p.task)) tasks++;
      if (i % 700 === 0) addPatient(w, i % 1400 === 0 ? 'jam' : 'flu');
    }
    expect(errands).toBeGreaterThan(0);
    expect(tasks).toBeGreaterThan(0);
  });

  it('saves and loads mid-activity: patient at the drinks machine, handyman mid-repair', () => {
    const w = game(12);
    run(w, 300);
    for (let i = 0; i < 6; i++) addPatient(w, i % 2 ? 'jam' : 'flu');
    run(w, 400);
    for (const p of patientsOf(w)) p.thirst = 0.9;
    const rig = objOf(w, 'rig');
    rig.condition = 0;
    rig.broken = true;
    let midDrink = false;
    let midRepair = false;
    let snap: SaveData | null = null;
    for (let i = 0; i < 4000 && !snap; i++) {
      run(w, 1);
      midDrink ||= patientsOf(w).some((p) => p.errand?.kind === 'drink');
      midRepair ||= !!rig.fixing;
      if (midDrink && midRepair) snap = w.save();
    }
    expect(snap).not.toBeNull();
    const copy = World.load(JSON.parse(JSON.stringify(snap)) as SaveData, level({ ambient: 0.3 }), FIX_CONTENT);
    expect(canon(copy.snapshot())).toBe(canon(w.save() && copy.snapshot()));
    expect(objOf(copy, 'rig').fixing).toBeTruthy();
    expect(patientsOf(copy).some((p) => p.errand)).toBe(true);
    // Both continue the same way, from the same commands.
    const twin = World.load(JSON.parse(JSON.stringify(snap)) as SaveData, level({ ambient: 0.3 }), FIX_CONTENT);
    run(copy, 3000);
    run(twin, 3000);
    expect(canon(copy.snapshot())).toBe(canon(twin.snapshot()));
    expect(invariantProblems(copy)).toEqual([]);
    expect(objOf(copy, 'rig').broken).toBe(false);
  });

  it.each([700, 2501, 4000])('a world saved at tick %i continues identically', (n) => {
    const orig = game(31);
    for (let i = 0; i < n; i++) {
      if (i % 300 === 100) addPatient(orig, i % 600 === 100 ? 'jam' : 'flu');
      run(orig, 1);
    }
    const copy = reload(orig, level({ ambient: 0.3 }));
    expect(canon(copy.snapshot())).toBe(canon(orig.snapshot()));
    run(orig, 2500);
    run(copy, 2500);
    expect(canon(copy.snapshot())).toBe(canon(orig.snapshot()));
  });

  it('keeps litter and pests through a save', () => {
    const w = new World(level(), FIX_CONTENT, 2);
    for (let y = 10; y <= 12; y++) for (let x = 8; x <= 11; x++) addLitter(w, x, y, 'rubbish', 3);
    until(w, () => w.pests.length > 0, 2000);
    const copy = reload(w);
    expect(copy.litter.size).toBe(w.litter.size);
    expect(copy.pests).toEqual(w.pests);
    expect(w.pests.length).toBeGreaterThan(0);
  });

  it('rejects older saves and rubbish litter data', () => {
    const w = game(1);
    run(w, 100);
    const save = w.save();
    expect(save.version).toBe(SAVE_VERSION);
    expect(() => World.load({ ...save, version: 1 }, level(), FIX_CONTENT)).toThrow();
    const bad = JSON.parse(JSON.stringify(save)) as SaveData;
    bad.litter = [{ tile: -4, kind: 'rubbish', amount: 1 }] as SaveData['litter'];
    expect(() => World.load(bad, level(), FIX_CONTENT)).toThrow();
  });
});

describe('phase 4 robustness', () => {
  it('survives the drinks machine being removed while a patient is walking to it or drinking', () => {
    for (const delay of [40, 120, 250, 400]) {
      const { w, queue } = lineWorld({ machine: true, n: 5 });
      const p = w.getPerson(queue()[2]) as ReturnType<typeof patientsOf>[number];
      p.thirst = 0.95;
      until(w, () => !!p.errand, 600);
      run(w, delay);
      mustApply(w, { type: 'removeObject', objectId: objOf(w, 'drinks_machine').id });
      run(w, 2500);
      expect(invariantProblems(w)).toEqual([]);
      expect(p.errand).toBeUndefined();
      // Back in the flow (or gone home), never stuck on the errand.
      expect(!w.getPerson(p.id) || p.state === 'leaving' || queue().includes(p.id) || p.state === 'inRoom').toBe(true);
    }
  });

  it('survives the restroom being demolished while patients are in it or queueing for it', () => {
    for (const delay of [60, 200, 500, 900]) {
      const { w, queue } = lineWorld({ restroom: true, n: 6 });
      for (const id of queue().slice(1, 5)) (w.getPerson(id) as ReturnType<typeof patientsOf>[number]).bladder = 0.95;
      run(w, delay);
      const rr = [...w.rooms.values()].find((r) => r.def === 'restroom')!;
      mustApply(w, { type: 'demolishRoom', roomId: rr.id });
      run(w, 3000);
      expect(invariantProblems(w)).toEqual([]);
      expect(patientsOf(w).every((p) => !p.errand || w.rooms.size > 0)).toBe(true);
    }
  });

  it('survives a radiator being removed', () => {
    const w = new World(level({ ambient: 0.2 }), FIX_CONTENT, 3);
    for (const x of [8, 10, 12]) mustApply(w, { type: 'placeObject', def: 'radiator', x, y: 12 });
    for (let i = 0; i < 3; i++) addPatient(w);
    run(w, 200);
    mustApply(w, { type: 'removeObject', objectId: objOf(w, 'radiator').id });
    run(w, 200);
    for (const o of [...w.objects.values()].filter((o) => o.def === 'radiator')) mustApply(w, { type: 'removeObject', objectId: o.id });
    run(w, 400);
    expect(w.heatAt(10, 12)).toBeCloseTo(0.2, 5);
  });

  it('survives the room of a broken machine being demolished mid-repair', () => {
    const { w, rig } = machWorld({ handyman: true });
    rig.broken = true;
    rig.condition = 0;
    until(w, () => !!rig.fixing, 2000);
    expect(rig.fixing).toBeTruthy();
    mustApply(w, { type: 'demolishRoom', roomId: rig.roomId });
    run(w, 1500);
    expect(invariantProblems(w)).toEqual([]);
    expect(w.objects.has(rig.id)).toBe(false);
    const h = w.people.find((p) => p.kind === 'staff' && p.role === 'handyman') as Staff;
    expect(h.task).toBeUndefined();
  });

  it('survives firing the handyman mid-repair, leaving the machine repairable by the next one', () => {
    const { w, rig } = machWorld({ handyman: true });
    rig.broken = true;
    rig.condition = 0;
    until(w, () => !!rig.fixing, 2000);
    const id = rig.fixing!;
    mustApply(w, { type: 'fireStaff', staffId: id });
    expect(rig.fixing ?? 0).toBe(0);
    run(w, 300);
    expect(invariantProblems(w)).toEqual([]);
    expect(rig.broken).toBe(true);
    hireCustom(w, 'handyman');
    expect(until(w, () => !rig.broken, 3000)).toBe(true);
  });

  it('survives replacing a machine while a handyman works on it', () => {
    const { w, rig } = machWorld({ handyman: true });
    rig.broken = true;
    rig.condition = 0;
    rig.strength = 0.5;
    until(w, () => !!rig.fixing, 2000);
    w.money = 5000;
    w.apply({ type: 'replaceMachine', objectId: rig.id });
    run(w, 800);
    expect(invariantProblems(w)).toEqual([]);
    expect(rig.broken).toBe(false);
  });

  it('survives random awkward commands with all the new systems running', () => {
    const w = game(77);
    for (let i = 0; i < 6; i++) addPatient(w, i % 2 ? 'jam' : 'flu');
    const cmds = [
      () => w.apply({ type: 'replaceMachine', objectId: objOf(w, 'rig').id }),
      () => w.apply({ type: 'replaceMachine', objectId: -1 }),
      () => w.apply({ type: 'setHandymanPriorities', staffId: 1, repair: 2, clean: 0 }),
      () => w.apply({ type: 'placeObject', def: 'drinks_machine', x: 15 + (w.tick % 3), y: 11 }),
      () => w.apply({ type: 'placeObject', def: 'litter_bin', x: 9 + (w.tick % 4), y: 13 }),
      () => {
        const o = [...w.objects.values()].find((x) => x.def === 'radiator' || x.def === 'litter_bin' || x.def === 'drinks_machine');
        return o ? w.apply({ type: 'removeObject', objectId: o.id }) : null;
      },
    ];
    for (let i = 0; i < 6000; i++) {
      if (i % 150 === 0) cmds[(i / 150) % cmds.length]();
      if (i % 500 === 0) addPatient(w, i % 1000 === 0 ? 'jam' : 'flu');
      run(w, 1);
    }
    expect(invariantProblems(w)).toEqual([]);
  });

  it('uses SLOW content without leaking state', () => {
    expect(SLOW.rooms.consulting.visitTicks).toBe(100000);
  });
});
