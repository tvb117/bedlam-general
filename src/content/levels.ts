import { ILLNESS_DEFS } from './illnesses';
import type { LevelDef } from './types';

/** Test map for phase 1. The campaign levels arrive with the content phase. */
export const TRIAL_WING: LevelDef = {
  id: 'trial-wing',
  name: 'Trial Wing',
  width: 40,
  height: 30,
  plots: [
    { id: 1, x: 5, y: 5, w: 22, h: 16, price: 0, owned: true },
    { id: 2, x: 27, y: 5, w: 8, h: 16, price: 15000, owned: false },
  ],
  entrance: { x: 15, y: 20, side: 's' },
  startMoney: 40000,
  goals: [{ kind: 'money', target: 100000, star2: 150000, star3: 250000 }],
  lose: { minMoney: -20000 },
  briefing: 'A test wing with everything unlocked.',
  rooms: ['consulting', 'dispensary', 'ward', 'lounge', 'restroom'],
  illnesses: ['spreadsheet_eyes', 'chronic_yawnitis', 'sock_static', 'hiccup_echo', 'wandering_elbow', 'monday_fever'],
  arrivalRate: 1,
};

// ---- Campaign --------------------------------------------------------------------------------------

const BASE_ROOMS = ['consulting', 'dispensary', 'lounge', 'restroom'];

/** Every illness whose diagnosis and cure rooms are all available in `rooms`. */
function illnessesFor(rooms: string[]): string[] {
  return Object.values(ILLNESS_DEFS)
    .filter((i) => rooms.includes(i.cure) && i.diagnosis.every((d) => rooms.includes(d)))
    .map((i) => i.id);
}

/** Rooms of each level are the previous level's plus a few new ones. */
function withRooms(prev: string[], added: string[]): string[] {
  return [...prev, ...added];
}

const R1 = BASE_ROOMS;
const R2 = withRooms(R1, ['ward']);
const R3 = withRooms(R2, ['psychiatry']);
const R4 = withRooms(R3, ['sample_lab', 'descaling_bay']);
const R5 = withRooms(R4, ['exam_room', 'oiling_bay']);
const R6 = withRooms(R5, ['warming_room', 'steam_press_clinic']);
const R7 = withRooms(R6, ['scan_suite', 'untangling_studio']);
const R8 = withRooms(R7, ['theatre']);
const R9 = withRooms(R8, ['resonance_chamber']);
const R10 = withRooms(R9, ['tumble_clinic']);
const R11 = withRooms(R10, ['research_lab']);
const R12 = withRooms(R11, ['training_room']);

function level(def: Omit<LevelDef, 'illnesses'> & { illnesses?: string[] }): LevelDef {
  return { ...def, illnesses: def.illnesses ?? illnessesFor(def.rooms) };
}

export const LEVELS: LevelDef[] = [
  level({
    id: 'level-01',
    name: 'Cherry Tree Surgery',
    width: 40,
    height: 30,
    plots: [
      { id: 1, x: 6, y: 6, w: 20, h: 16, price: 0, owned: true },
      { id: 2, x: 26, y: 6, w: 8, h: 16, price: 12000, owned: false },
    ],
    entrance: { x: 14, y: 21, side: 's' },
    startMoney: 40000,
    goals: [
      { kind: 'money', target: 50000, star2: 72000, star3: 105000 },
      { kind: 'cured', target: 100, star2: 230, star3: 420 },
    ],
    lose: { minMoney: -10000 },
    briefing:
      'Welcome to your first practice: a cheerful bungalow, a kettle, and a queue of people whose eyes have gone square. Nothing here will kill anybody, which is the whole point. Tip: start with a reception desk, a consulting room, a dispensary and a lounge, and hire staff for each. When the queue outside the consulting room grows, build a second one.',
    rooms: R1,
    arrivalRate: 1,
  }),
  level({
    id: 'level-02',
    name: 'Marrow Lane Clinic',
    width: 44,
    height: 32,
    plots: [
      { id: 1, x: 6, y: 6, w: 18, h: 14, price: 0, owned: true },
      { id: 2, x: 24, y: 6, w: 10, h: 14, price: 9000, owned: false },
      { id: 3, x: 24, y: 20, w: 10, h: 8, price: 7000, owned: false },
    ],
    entrance: { x: 14, y: 19, side: 's' },
    startMoney: 28000,
    goals: [
      { kind: 'money', target: 45000, star2: 85000, star3: 135000 },
      { kind: 'cured', target: 130, star2: 270, star3: 480 },
    ],
    lose: { minMoney: -8000 },
    briefing:
      'The council has found you a smaller building and a tighter budget, and has added a ward for patients who need a lie-down and a good think. Twist: money is short, so every room has to earn its keep. Tip: the ward diagnoses the sneaky cases, so build it before you buy more land.',
    rooms: R2,
    arrivalRate: 1,
  }),
  level({
    id: 'level-03',
    name: 'Hushwick Hall',
    width: 48,
    height: 34,
    plots: [
      { id: 1, x: 6, y: 6, w: 20, h: 10, price: 0, owned: true },
      { id: 2, x: 6, y: 16, w: 12, h: 12, price: 0, owned: true },
      { id: 3, x: 26, y: 6, w: 12, h: 10, price: 10000, owned: false },
      { id: 4, x: 18, y: 16, w: 20, h: 12, price: 12000, owned: false },
    ],
    entrance: { x: 10, y: 27, side: 's' },
    startMoney: 35000,
    goals: [
      { kind: 'cured', target: 120, star2: 270, star3: 480 },
      { kind: 'reputation', target: 600, star2: 700, star3: 780 },
    ],
    lose: { minMoney: -8000, minReputation: 250, maxDeaths: 8 },
    briefing:
      'A creaky old hall with an L-shaped footprint and a lot of draughty corners. The new Psychiatry Room needs a doctor with the right training, and talk is slow, so expect queues. Tip: patients arrive faster than usual, so keep the corridor clear and the benches stocked.',
    rooms: R3,
    events: { emergencies: 0.6, inspections: 0.8 },
    arrivalRate: 1.2,
    ambient: 0.34,
  }),
  level({
    id: 'level-04',
    name: 'Dribble Gate Works',
    width: 48,
    height: 36,
    plots: [
      { id: 1, x: 6, y: 6, w: 18, h: 14, price: 0, owned: true },
      { id: 2, x: 24, y: 6, w: 10, h: 14, price: 8000, owned: false },
      { id: 3, x: 24, y: 20, w: 10, h: 8, price: 6000, owned: false },
      { id: 4, x: 34, y: 6, w: 8, h: 22, price: 9000, owned: false },
    ],
    entrance: { x: 14, y: 19, side: 's' },
    startMoney: 20000,
    goals: [
      { kind: 'money', target: 28000, star2: 90000, star3: 170000 },
      { kind: 'curePercent', target: 75, star2: 86, star3: 93 },
    ],
    lose: { minMoney: -6000, minReputation: 300 },
    briefing:
      'A converted kettle factory, hard water and all. You start almost broke on a plot just big enough for a decent clinic, with three expensive neighbours for sale. Tip: the Sample Laboratory and Descaling Bay pay for themselves quickly; do not buy land until you have to.',
    rooms: R4,
    events: { emergencies: 0.6, inspections: 0.6 },
    arrivalRate: 1.2,
  }),
  level({
    id: 'level-05',
    name: 'Tiptoe Heights',
    width: 52,
    height: 36,
    plots: [
      { id: 1, x: 6, y: 6, w: 22, h: 14, price: 0, owned: true },
      { id: 2, x: 28, y: 6, w: 12, h: 14, price: 12000, owned: false },
      { id: 3, x: 28, y: 20, w: 12, h: 10, price: 10000, owned: false },
    ],
    entrance: { x: 16, y: 19, side: 's' },
    startMoney: 40000,
    goals: [
      { kind: 'money', target: 70000, star2: 160000, star3: 300000 },
      { kind: 'cured', target: 250, star2: 470, star3: 780 },
    ],
    lose: { minMoney: -10000, minReputation: 250, maxDeaths: 10 },
    briefing:
      'A hill town that is busy all year round, with pensioners who creak when they climb it. Twist: a steady flood of patients, many with joint trouble. Tip: an Examination Room and an Oiling Bay will take the pressure off the consulting room.',
    rooms: R5,
    events: { emergencies: 1, epidemics: 0.6, inspections: 0.8 },
    arrivalRate: 1.5,
    ambient: 0.36,
  }),
  level({
    id: 'level-06',
    name: 'Grumbleton General',
    width: 52,
    height: 38,
    plots: [
      { id: 1, x: 6, y: 4, w: 14, h: 14, price: 0, owned: true },
      { id: 2, x: 20, y: 4, w: 14, h: 14, price: 0, owned: true },
      { id: 3, x: 34, y: 6, w: 10, h: 12, price: 9000, owned: false },
      { id: 4, x: 34, y: 18, w: 10, h: 10, price: 8000, owned: false },
    ],
    entrance: { x: 26, y: 17, side: 's' },
    startMoney: 45000,
    goals: [
      { kind: 'money', target: 50000, star2: 125000, star3: 200000 },
      { kind: 'curePercent', target: 72, star2: 80, star3: 86 },
      { kind: 'reputation', target: 650, star2: 760, star3: 840 },
    ],
    lose: { minMoney: -8000, minReputation: 250, maxDeaths: 8 },
    briefing:
      'Grumbleton has a long memory and a short temper, and the Inspectorate is watching. Twist: only eight deaths are tolerated, so do not let anyone queue for too long. Tip: put a warm Warming Room next to the Steam Press Clinic and keep a nurse for each.',
    rooms: R6,
    events: { emergencies: 0.8, epidemics: 0.8, inspections: 1.6 },
    arrivalRate: 1.3,
  }),
  level({
    id: 'level-07',
    name: 'Lantern Quay',
    width: 56,
    height: 40,
    plots: [
      { id: 1, x: 8, y: 8, w: 24, h: 16, price: 0, owned: true },
      { id: 2, x: 32, y: 8, w: 16, h: 16, price: 24000, owned: false },
      { id: 3, x: 32, y: 24, w: 16, h: 10, price: 18000, owned: false },
    ],
    entrance: { x: 18, y: 23, side: 's' },
    startMoney: 60000,
    goals: [
      { kind: 'money', target: 30000, star2: 90000, star3: 230000 },
      { kind: 'cured', target: 215, star2: 430, star3: 750 },
      { kind: 'reputation', target: 680, star2: 780, star3: 850 },
    ],
    lose: { minMoney: -10000, minReputation: 300 },
    briefing:
      'Seafront property, seafront prices. You have plenty of cash and a posh clientele who will not tolerate a scruffy ward. Tip: the Scanning Suite diagnoses most of the odd cases, and the Untangling Studio solves the knottiest, so build both before the rush.',
    rooms: R7,
    events: { emergencies: 0.8, epidemics: 0.6, inspections: 1.2, quakes: 0.8 },
    arrivalRate: 1.3,
  }),
  level({
    id: 'level-08',
    name: 'Saint Pyrrhus Infirmary',
    width: 56,
    height: 40,
    plots: [
      { id: 1, x: 6, y: 4, w: 30, h: 14, price: 0, owned: true },
      { id: 2, x: 36, y: 6, w: 12, h: 22, price: 15000, owned: false },
      { id: 3, x: 24, y: 18, w: 12, h: 10, price: 12000, owned: false },
    ],
    entrance: { x: 20, y: 17, side: 's' },
    startMoney: 50000,
    goals: [
      { kind: 'money', target: 55000, star2: 190000, star3: 350000 },
      { kind: 'curePercent', target: 62, star2: 72, star3: 79 },
      { kind: 'hospitalValue', target: 105000, star2: 225000, star3: 380000 },
    ],
    lose: { minMoney: -8000, minReputation: 320, maxDeaths: 12 },
    briefing:
      'A long, thin Victorian corridor of a building, with an operating theatre that is only too happy to see you. Twist: demanding targets and a narrow plot. Tip: surgery needs a trained surgeon and a nurse, and both are expensive, so cure the easy cases first.',
    rooms: R8,
    events: { emergencies: 1, epidemics: 1, inspections: 1, quakes: 0.8 },
    arrivalRate: 1.4,
  }),
  level({
    id: 'level-09',
    name: 'Cobweb Crescent',
    width: 56,
    height: 42,
    plots: [
      { id: 1, x: 6, y: 6, w: 18, h: 14, price: 0, owned: true },
      { id: 2, x: 24, y: 6, w: 14, h: 14, price: 9000, owned: false },
      { id: 3, x: 24, y: 20, w: 14, h: 12, price: 9000, owned: false },
      { id: 4, x: 38, y: 6, w: 10, h: 26, price: 10000, owned: false },
    ],
    entrance: { x: 14, y: 19, side: 's' },
    startMoney: 42000,
    goals: [
      { kind: 'money', target: 30000, star2: 85000, star3: 220000 },
      { kind: 'cured', target: 200, star2: 430, star3: 800 },
      { kind: 'reputation', target: 640, star2: 720, star3: 770 },
    ],
    lose: { minMoney: -6000, minReputation: 300, maxDeaths: 12 },
    briefing:
      'A crescent of haunted-looking townhouses, with a small starting plot and a very full waiting list. Twist: you begin cramped and cash-poor but the patients arrive in a crowd. Tip: the Resonance Chamber cures three illnesses at once, so it is worth buying land for.',
    rooms: R9,
    events: { emergencies: 1, epidemics: 1.4, inspections: 0.8, quakes: 1 },
    arrivalRate: 1.6,
  }),
  level({
    id: 'level-10',
    name: 'Gizzard Heights',
    width: 60,
    height: 44,
    plots: [
      { id: 1, x: 6, y: 6, w: 26, h: 18, price: 0, owned: true },
      { id: 2, x: 32, y: 6, w: 16, h: 18, price: 15000, owned: false },
      { id: 3, x: 32, y: 24, w: 16, h: 14, price: 14000, owned: false },
    ],
    entrance: { x: 18, y: 23, side: 's' },
    startMoney: 50000,
    goals: [
      { kind: 'money', target: 40000, star2: 120000, star3: 330000 },
      { kind: 'curePercent', target: 60, star2: 68, star3: 70 },
      { kind: 'hospitalValue', target: 105000, star2: 200000, star3: 390000 },
      { kind: 'reputation', target: 600, star2: 680, star3: 750 },
    ],
    lose: { minMoney: -8000, minReputation: 300, maxDeaths: 14 },
    briefing:
      'The towers of Gizzard Heights have run out of lift capacity and patience. Twist: a relentless stream of patients and a limit on how many you may lose. Tip: build the Tumble Clinic early, then add a second consulting room to keep the corridors moving.',
    rooms: R10,
    events: { emergencies: 1.2, epidemics: 1, inspections: 1, quakes: 1.4 },
    arrivalRate: 1.8,
  }),
  level({
    id: 'level-11',
    name: "Professor Plumb's Folly",
    width: 60,
    height: 44,
    plots: [
      { id: 1, x: 6, y: 6, w: 20, h: 16, price: 0, owned: true },
      { id: 2, x: 26, y: 6, w: 14, h: 16, price: 0, owned: true },
      { id: 3, x: 40, y: 6, w: 12, h: 28, price: 22000, owned: false },
      { id: 4, x: 26, y: 22, w: 14, h: 12, price: 20000, owned: false },
    ],
    entrance: { x: 12, y: 21, side: 's' },
    startMoney: 60000,
    goals: [
      { kind: 'money', target: 45000, star2: 160000, star3: 340000 },
      { kind: 'cured', target: 280, star2: 560, star3: 950 },
      { kind: 'hospitalValue', target: 140000, star2: 270000, star3: 440000 },
      { kind: 'curePercent', target: 70, star2: 79, star3: 83 },
    ],
    lose: { minMoney: -8000, minReputation: 350, maxDeaths: 14 },
    briefing:
      'The late professor left you his folly of a laboratory and a great many framed certificates. Twist: your reputation must stay high or the benefactors walk. Tip: the Research Laboratory needs a doctor with the researcher skill, and takes time to pay off, so hire one early.',
    rooms: R11,
    research: ['tumble_clinic', 'resonance_chamber'],
    events: { emergencies: 1, epidemics: 1, inspections: 1, quakes: 1.2 },
    arrivalRate: 1.7,
    ambient: 0.76,
  }),
  level({
    id: 'level-12',
    name: 'Bedlam General',
    width: 64,
    height: 48,
    plots: [
      { id: 1, x: 8, y: 8, w: 24, h: 18, price: 0, owned: true },
      { id: 2, x: 32, y: 8, w: 12, h: 18, price: 0, owned: true },
      { id: 3, x: 44, y: 8, w: 12, h: 30, price: 28000, owned: false },
      { id: 4, x: 32, y: 26, w: 12, h: 12, price: 25000, owned: false },
    ],
    entrance: { x: 16, y: 25, side: 's' },
    startMoney: 80000,
    goals: [
      { kind: 'money', target: 110000, star2: 330000, star3: 650000 },
      { kind: 'reputation', target: 700, star2: 780, star3: 820 },
      { kind: 'curePercent', target: 76, star2: 87, star3: 91 },
      { kind: 'hospitalValue', target: 240000, star2: 460000, star3: 760000 },
    ],
    lose: { minMoney: -10000, minReputation: 300, maxDeaths: 18 },
    briefing:
      'The big one: every room, every illness, and a board of governors with clipboards. Twist: limits on deaths and reputation, plus a rush that never ends. Tip: train your staff in the new Training Room before the queue builds, and spend land money before you spend glory.',
    rooms: R12,
    research: ['tumble_clinic', 'resonance_chamber'],
    events: { emergencies: 1.3, epidemics: 1.2, inspections: 1.2, quakes: 1.2 },
    arrivalRate: 2,
  }),
];
