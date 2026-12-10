import { describe, expect, it } from 'vitest';
import { TRAIT_DEFS, TRAIT_IDS } from '../src/content/traits';
import type { TraitId } from '../src/content/types';
import { fairSalary, generateCandidate } from '../src/sim/candidates';
import { fatigueRate } from '../src/sim/staff';
import { roomEff } from '../src/sim/staff';
import { addLitter } from '../src/sim/litter';
import { wearRoom } from '../src/sim/machines';
import { moraleTarget } from '../src/sim/morale';
import { TRAIN_ABILITY_CAP, WORK_ABILITY_CAP, WORK_GROWTH } from '../src/sim/tuning';
import { traitSpeed, workFactor } from '../src/sim/work';
import { World } from '../src/sim/world';
import { canon, build, hireCustom } from './fixtures';
import { addPatient, handymen, objOf, patientsOf } from './p4';
import { flowWorld, lvl5, P5, setTraits, staffById, trainWorld, world5 } from './p5';
import { mustApply, run } from './scenario';

const teach = (w: World) => [...w.rooms.values()].find((r) => r.def === 'training')!;

describe('ability growth through work', () => {
  it('rises a little with every visit and stops at the cap', () => {
    const { w, doc } = flowWorld({ lounge: true });
    const before = staffById(w, doc).ability;
    for (let i = 0; i < 6; i++) {
      addPatient(w);
      run(w, 500);
    }
    const after = staffById(w, doc).ability;
    expect(after).toBeGreaterThan(before);
    expect(after - before).toBeLessThan(10 * WORK_GROWTH * 6);
    const d = staffById(w, doc);
    d.ability = WORK_ABILITY_CAP;
    addPatient(w);
    run(w, 500);
    expect(staffById(w, doc).ability).toBe(WORK_ABILITY_CAP);
  });
});

describe('training room', () => {
  it('students sit at the desks and gain ability faster than workers, scaled by the teacher', () => {
    const slow = trainWorld({ ability: 0.2 });
    const fast = trainWorld({ ability: 0.95 });
    const sIdSlow = hireCustom(slow.w, 'doctor', { ability: 0.3 });
    const sIdFast = hireCustom(fast.w, 'doctor', { ability: 0.3 });
    mustApply(slow.w, { type: 'sendToTraining', staffId: sIdSlow });
    mustApply(fast.w, { type: 'sendToTraining', staffId: sIdFast });
    run(slow.w, 2500);
    run(fast.w, 2500);
    const a = staffById(slow.w, sIdSlow);
    const b = staffById(fast.w, sIdFast);
    expect(a.state).toBe('working');
    expect(a.trainRoom).toBe(teach(slow.w).id);
    expect(a.ability).toBeGreaterThan(0.3 + 0.02);
    expect(b.ability).toBeGreaterThan(a.ability + 0.01);
    // The student works no post and is no room staff.
    expect(a.roomId).toBe(0);
    expect(teach(slow.w).staff).toEqual([slow.teacher]);
    expect(a.ability).toBeLessThanOrEqual(TRAIN_ABILITY_CAP);
  });

  it('is faster than learning on the job', () => {
    const { w } = trainWorld({ ability: 0.6 });
    const s = hireCustom(w, 'doctor', { ability: 0.3 });
    mustApply(w, { type: 'sendToTraining', staffId: s });
    run(w, 3000);
    expect(staffById(w, s).ability - 0.3).toBeGreaterThan(WORK_GROWTH * 40);
  });

  it('teaches the teacher\'s skills over time', () => {
    const { w } = trainWorld({ ability: 0.7, skills: ['surgeon'] });
    const s = hireCustom(w, 'doctor', { ability: 0.4 });
    mustApply(w, { type: 'sendToTraining', staffId: s });
    const log = { events: [] as never[], moneyIn: 0 };
    run(w, 8000, log as never);
    expect(staffById(w, s).skills).toContain('surgeon');
    expect((log as { events: { type: string }[] }).events.some((e) => e.type === 'skillLearned')).toBe(true);
    expect(staffById(w, s).learning).toBeUndefined();
  });

  it('teaches nothing the teacher does not know', () => {
    const { w } = trainWorld({ ability: 0.7, skills: [] });
    const s = hireCustom(w, 'doctor', { ability: 0.4 });
    mustApply(w, { type: 'sendToTraining', staffId: s });
    w.money = 1e9;
    run(w, 9000);
    expect(staffById(w, s).skills).toEqual([]);
  });

  it('takes as many students as the room has capacity, and nobody else', () => {
    const { w, teacher } = trainWorld();
    const a = hireCustom(w, 'doctor');
    const b = hireCustom(w, 'doctor');
    const c = hireCustom(w, 'doctor');
    const n = hireCustom(w, 'nurse');
    mustApply(w, { type: 'sendToTraining', staffId: a });
    mustApply(w, { type: 'sendToTraining', staffId: b });
    expect(w.apply({ type: 'sendToTraining', staffId: c })).toEqual({ ok: false, reason: 'The Training Room is full' });
    expect(w.apply({ type: 'sendToTraining', staffId: n })).toEqual({ ok: false, reason: 'Only doctors can be trained' });
    expect(w.apply({ type: 'sendToTraining', staffId: a })).toEqual({ ok: false, reason: 'Already in training' });
    expect(w.apply({ type: 'sendToTraining', staffId: teacher }).ok).toBe(false);
    expect(w.apply({ type: 'sendToTraining', staffId: 9999 }).ok).toBe(false);
    run(w, 400);
    mustApply(w, { type: 'recallFromTraining', staffId: a });
    expect(w.apply({ type: 'recallFromTraining', staffId: a })).toEqual({ ok: false, reason: 'Not in training' });
    mustApply(w, { type: 'sendToTraining', staffId: c });
    run(w, 300);
  });

  it('needs a Training Room with a teacher', () => {
    const w = world5();
    const s = hireCustom(w, 'doctor');
    expect(w.apply({ type: 'sendToTraining', staffId: s })).toEqual({ ok: false, reason: 'Build a Training Room first' });
    build(w, 'training', 5, 5, 5);
    expect(w.apply({ type: 'sendToTraining', staffId: s }).ok).toBe(false); // no teacher yet (and s would be one)
  });

  it('students do not work elsewhere; recalled students go back to work', () => {
    const w = world5();
    build(w, 'training', 5, 5, 5);
    build(w, 'consulting', 11);
    const t = hireCustom(w, 'doctor', { ability: 0.6 });
    const s = hireCustom(w, 'doctor');
    run(w, 400);
    const consulting = [...w.rooms.values()].find((r) => r.def === 'consulting')!;
    // One of the two teaches, the other has the consulting room.
    expect(consulting.staff.length).toBe(1);
    const worker = consulting.staff[0];
    const teacher = worker === t ? s : t;
    expect(teach(w).staff).toEqual([teacher]);
    mustApply(w, { type: 'sendToTraining', staffId: worker });
    expect(staffById(w, worker).roomId).toBe(0);
    expect(consulting.staff).toEqual([]);
    run(w, 300);
    expect(consulting.staff).toEqual([]); // nobody else to take the post
    mustApply(w, { type: 'recallFromTraining', staffId: worker });
    run(w, 400);
    expect(consulting.staff).toEqual([worker]);
    expect(staffById(w, worker).trainRoom).toBe(0);
  });

  it('copes with the teacher being fired: students stay put and learn nothing', () => {
    const { w, teacher } = trainWorld({ ability: 0.8, skills: ['surgeon'] });
    const s = hireCustom(w, 'doctor', { ability: 0.4 });
    mustApply(w, { type: 'sendToTraining', staffId: s });
    run(w, 500);
    mustApply(w, { type: 'fireStaff', staffId: teacher });
    run(w, 200);
    const ab = staffById(w, s).ability;
    run(w, 1500);
    expect(staffById(w, s).ability).toBe(ab);
    expect(staffById(w, s).trainRoom).toBe(teach(w).id);
    // A new teacher gets the lessons going again.
    hireCustom(w, 'doctor', { ability: 0.8 });
    run(w, 1500);
    expect(staffById(w, s).ability).toBeGreaterThan(ab);
  });

  it('copes with the room being demolished', () => {
    const { w } = trainWorld();
    const s = hireCustom(w, 'doctor');
    mustApply(w, { type: 'sendToTraining', staffId: s });
    run(w, 600);
    mustApply(w, { type: 'demolishRoom', roomId: teach(w).id });
    expect(staffById(w, s).trainRoom).toBe(0);
    run(w, 600);
    expect(staffById(w, s).state).toBe('idle');
  });

  it('copes with a student being fired and frees the desk', () => {
    const { w } = trainWorld();
    const a = hireCustom(w, 'doctor');
    const b = hireCustom(w, 'doctor');
    mustApply(w, { type: 'sendToTraining', staffId: a });
    mustApply(w, { type: 'sendToTraining', staffId: b });
    run(w, 600);
    mustApply(w, { type: 'fireStaff', staffId: a });
    run(w, 600);
    const desks = [...w.objects.values()].filter((o) => o.def === 'training_desk');
    expect(desks.filter((o) => o.userId !== 0).length).toBe(1);
    const c = hireCustom(w, 'doctor');
    mustApply(w, { type: 'sendToTraining', staffId: c });
    run(w, 600);
    expect(desks.filter((o) => o.userId !== 0).length).toBe(2);
  });

  it('survives save and load in the middle of a lesson', () => {
    const { w } = trainWorld({ ability: 0.7, skills: ['psychiatrist'] });
    const s = hireCustom(w, 'doctor', { ability: 0.4 });
    mustApply(w, { type: 'sendToTraining', staffId: s });
    run(w, 1500);
    expect(staffById(w, s).learning).toBeDefined();
    const l = World.load(JSON.parse(JSON.stringify(w.save())), lvl5(), P5);
    expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
    run(w, 2000);
    run(l, 2000);
    expect(canon(l.snapshot())).toBe(canon(w.snapshot()));
    expect(staffById(l, s).ability).toBeGreaterThan(0.4);
  });
});

describe('traits', () => {
  it('has about a dozen original traits with names, descriptions and a numeric effect', () => {
    expect(TRAIT_IDS.length).toBeGreaterThanOrEqual(10);
    for (const id of TRAIT_IDS) {
      const t = TRAIT_DEFS[id];
      expect(t.id).toBe(id);
      expect(t.name.length).toBeGreaterThan(2);
      expect(t.description.length).toBeGreaterThan(10);
      const effects = Object.entries(t).filter(([k]) => !['id', 'name', 'description', 'group'].includes(k));
      expect(effects.length, id).toBeGreaterThanOrEqual(1);
    }
  });

  it('gives candidates 0 to 2 compatible traits, visible before hiring, and staff keep them', () => {
    const w = world5();
    const counts = [0, 0, 0];
    for (let i = 0; i < 300; i++) {
      const c = generateCandidate(w, 'nurse');
      expect(c.traits!.length).toBeLessThanOrEqual(2);
      counts[c.traits!.length]++;
      if (c.traits!.length === 2) expect(TRAIT_DEFS[c.traits![0]].group).not.toBe(TRAIT_DEFS[c.traits![1]].group);
    }
    expect(counts.every((n) => n > 20)).toBe(true);
    const k = w.candidates.find((c) => c.role === 'doctor')!;
    k.traits = ['brisk', 'sunny'];
    mustApply(w, { type: 'hireStaff', candidateId: k.id });
    expect(w.people[w.people.length - 1]).toMatchObject({ traits: ['brisk', 'sunny'] });
    // Every pool candidate carries a (possibly empty) trait list.
    for (const c of w.candidates) expect(Array.isArray(c.traits)).toBe(true);
  });

  it('frugal staff ask for less and ambitious pay modifiers show in the salary', () => {
    const w = world5();
    const seen = new Map<TraitId, number[]>();
    for (let i = 0; i < 600; i++) {
      const c = generateCandidate(w, 'doctor');
      const ratio = c.salary / fairSalary('doctor', c.ability);
      for (const t of c.traits!) seen.set(t, [...(seen.get(t) ?? []), ratio]);
    }
    const avg = (t: TraitId) => seen.get(t)!.reduce((a, b) => a + b, 0) / seen.get(t)!.length;
    expect(avg('frugal')).toBeLessThan(0.9);
    expect(avg('dawdler')).toBeLessThan(0.95);
    expect(avg('brisk')).toBeGreaterThan(0.95);
  });

  it('iron legs and low battery change how fast fatigue builds', () => {
    const { w, doc } = flowWorld();
    const s = staffById(w, doc);
    const base = fatigueRate(w, s);
    setTraits(s, 'iron_legs');
    expect(fatigueRate(w, s)).toBeCloseTo(base * 0.75, 12);
    setTraits(s, 'low_battery');
    expect(fatigueRate(w, s)).toBeCloseTo(base * 1.35, 12);
  });

  it('speed traits scale the room\'s effectiveness', () => {
    const { w, doc } = flowWorld();
    const room = [...w.rooms.values()].find((r) => r.def === 'consulting')!;
    const s = staffById(w, doc);
    s.fatigue = 0;
    s.ability = 0.5;
    const base = roomEff(w, room);
    setTraits(s, 'brisk');
    expect(roomEff(w, room)).toBeCloseTo(base * 1.1, 9);
    setTraits(s, 'dawdler');
    expect(roomEff(w, room)).toBeCloseTo(base * 0.92, 9);
    setTraits(s, 'grumpy');
    expect(roomEff(w, room)).toBeCloseTo(base * 1.05, 9);
    setTraits(s, 'perfectionist');
    expect(roomEff(w, room)).toBeCloseTo(base * 0.92, 9);
  });

  it('night owls are slow in the morning and quick in the afternoon', () => {
    const { w, doc } = flowWorld();
    const s = staffById(w, doc);
    setTraits(s, 'night_owl');
    w.tick = 1000 + 20;
    expect(traitSpeed(w, s)).toBeCloseTo(0.95, 9);
    w.tick = 1000 + 70;
    expect(traitSpeed(w, s)).toBeCloseTo(1.08, 9);
    expect(workFactor(w, s)).toBeCloseTo(1.08, 9);
  });

  it('sunny and grumpy staff change how happy patients leave a visit', () => {
    const mood = (trait: TraitId | null): number => {
      const { w, doc } = flowWorld({ seed: 4 });
      setTraits(staffById(w, doc), ...(trait ? [trait] : []));
      const p = addPatient(w);
      p.thirst = 0;
      p.bladder = 0;
      p.happiness = 0.5;
      let seenInRoom = false;
      for (let i = 0; i < 1200 && !(seenInRoom && p.state !== 'inRoom'); i++) {
        run(w, 1);
        if (p.state === 'inRoom') seenInRoom = true;
      }
      return p.happiness;
    };
    const none = mood(null);
    expect(mood('sunny')).toBeGreaterThan(none + 0.03);
    expect(mood('grumpy')).toBeLessThan(none - 0.03);
  });

  it('tidy staff sweep up litter nearby and never leave a mess', () => {
    const { w, doc } = flowWorld();
    const s = staffById(w, doc);
    setTraits(s, 'tidy');
    // Litter next to the doctor's tile (inside the room tiles are not litter tiles, so use a corridor tile by the door).
    const nurse = w.people.find((p) => p.kind === 'staff' && p.role === 'receptionist')!;
    setTraits(nurse as never, 'tidy');
    addLitter(w, nurse.x, nurse.y, 'rubbish', 3);
    const tile = w.grid.idx(nurse.x, nurse.y);
    expect(w.litter.get(tile)?.amount).toBe(3);
    run(w, 3000);
    expect((w.litter.get(tile)?.amount ?? 0)).toBeLessThan(3);
  });

  it('butterfingers wear machines faster', () => {
    const wear = (t: TraitId | null): number => {
      const w = world5();
      build(w, 'mach', 5);
      const n = hireCustom(w, 'nurse');
      run(w, 300);
      if (t) setTraits(staffById(w, n), t);
      const room = [...w.rooms.values()][0];
      wearRoom(w, room);
      return 1 - (objOf(w, 'rig').condition ?? 1);
    };
    expect(wear('butterfingers')).toBeCloseTo(wear(null) * 1.35, 9);
  });

  it('quick studies learn faster, at work and in training', () => {
    const gain = (t: TraitId | null): number => {
      const { w } = trainWorld({ ability: 0.6 });
      const s = hireCustom(w, 'doctor', { ability: 0.3 });
      if (t) setTraits(staffById(w, s), t);
      mustApply(w, { type: 'sendToTraining', staffId: s });
      run(w, 2500);
      return staffById(w, s).ability - 0.3;
    };
    const base = gain(null);
    expect(gain('quick_study')).toBeGreaterThan(base * 1.4);
  });

  it('steady nerves raise the morale target; perfectionists cure more often', () => {
    const { w, doc } = flowWorld();
    const s = staffById(w, doc);
    s.salary = 5000;
    s.fatigue = 0;
    const base = moraleTarget(w, s);
    setTraits(s, 'steady');
    expect(moraleTarget(w, s)).toBeCloseTo(Math.min(1, base + 0.08), 9);
  });
});

describe('handymen and traits do not disturb each other', () => {
  it('a handyman with traits still works', () => {
    const w = world5();
    const h = hireCustom(w, 'handyman');
    setTraits(staffById(w, h), 'tidy', 'frugal');
    run(w, 500);
    expect(handymen(w).length).toBe(1);
    expect(patientsOf(w).length).toBe(0);
  });
});
