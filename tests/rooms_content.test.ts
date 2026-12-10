import { describe, expect, it } from 'vitest';
import { CONTENT } from '../src/content';
import { stagesOf } from '../src/sim/routine';
import { researchRate } from '../src/sim/research';
import { invariantProblems } from './scenario';
import { hireWith, labRoom, sendPatient, settle, visitLength } from './visits';

const ids = Object.keys(CONTENT.rooms);
const isPatientRoom = (id: string): boolean => !['lounge', 'research_lab', 'training_room'].includes(id) && !!CONTENT.rooms[id].routine?.some((s) => s.actor === 'patient');

describe('content: every room has a routine that its own furniture can perform', () => {
  for (const id of ids) {
    const def = CONTENT.rooms[id];
    it(id + ': 3-8 steps, an idle loop, only pieces of the room, fits its minimum size', () => {
      expect(def.routine, 'routine').toBeDefined();
      expect(def.routine!.length).toBeGreaterThanOrEqual(id === 'lounge' || id === 'restroom' ? 1 : 3);
      expect(def.routine!.length).toBeLessThanOrEqual(8);
      const own = new Set(def.objects.map((o) => o.def));
      for (const s of [...def.routine!, ...(def.idle ?? [])]) {
        if (s.at) expect(own.has(s.at), id + ' step uses ' + s.at).toBe(true);
        expect(s.ticks).toBeGreaterThan(0);
      }
      expect(stagesOf(def.routine!).length).toBeGreaterThan(0);
      // Every extra offered costs money and has a limit that is at least the required count.
      for (const o of def.objects) {
        const max = o.max ?? o.count ?? 1;
        expect(max).toBeGreaterThanOrEqual(o.count ?? 1);
        if (max > (o.count ?? 1)) expect(CONTENT.objects[o.def].cost).toBeGreaterThan(0);
      }
      const lab = labRoom(id);
      expect(lab.w.rooms.get(lab.roomId)!.unfinished).toBe(false);
      expect(lab.w.roomNeeds(lab.roomId).ready).toBe(true);
      expect(settle(lab)).toBe(true);
      expect(invariantProblems(lab.w)).toEqual([]);
    });
  }

  for (const id of ids.filter(isPatientRoom)) {
    it(id + ': a simulated visit completes, and the visit takes roughly the reference time', () => {
      const lab = labRoom(id);
      expect(settle(lab)).toBe(true);
      const p = sendPatient(lab, undefined, { toilet: id === 'restroom' });
      const len = visitLength(lab, p);
      const ref = CONTENT.rooms[id].visitTicks;
      expect(len).toBeGreaterThan(ref * 0.7);
      expect(len).toBeLessThan(ref * 2.2 + 120);
      expect(invariantProblems(lab.w)).toEqual([]);
    });
  }
});

describe('content: lounge, research lab, training room', () => {
  it('research rate counts while the researcher is in the lab', () => {
    const lab = labRoom('research_lab');
    expect(settle(lab)).toBe(true);
    expect(researchRate(lab.w)).toBeGreaterThan(0);
    const fired = lab.staff[0];
    lab.w.apply({ type: 'fireStaff', staffId: fired.id });
    for (let t = 0; t < 30; t++) lab.w.step();
    expect(researchRate(lab.w)).toBe(0);
  });

  it('students sit and listen in the training room', () => {
    const lab = labRoom('training_room');
    const w = lab.w;
    expect(settle(lab)).toBe(true);
    const doc = hireWith(w, 'doctor');
    const res = w.apply({ type: 'sendToTraining', staffId: doc.id });
    expect(res.ok).toBe(true);
    const seen = new Set<string>();
    for (let t = 0; t < 1500; t++) {
      w.step();
      w.events = [];
      if (doc.anim) seen.add(doc.anim);
    }
    expect(seen.has('listen')).toBe(true); // sits at a desk and listens once the teacher is in place
    expect(invariantProblems(w)).toEqual([]);
  });

  it('a tired member of staff rests on a sofa in the lounge, then goes back to work', () => {
    const work = labRoom('consulting');
    const w = work.w;
    labRoom('lounge', { world: w, x: 22, y: 10 });
    expect(settle(work)).toBe(true);
    const doc = work.staff[0];
    doc.fatigue = 0.95;
    const seen = new Set<string>();
    for (let t = 0; t < 900; t++) {
      w.step();
      w.events = [];
      if (doc.anim) seen.add(doc.anim);
    }
    expect(seen.has('rest')).toBe(true);
    expect(doc.fatigue).toBeLessThan(0.5);
    expect(doc.roomId).toBe(work.roomId);
    expect(invariantProblems(w)).toEqual([]);
  });
});
