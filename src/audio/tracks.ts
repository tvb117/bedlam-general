/**
 * Original background tracks, written as data. Every part is a per-bar list of the same length (`bars`), 16 sixteenth-note
 * steps per bar, so a track loops seamlessly. Melodies are scale degrees (0 = tonic, 7 = octave up for 7-note scales),
 * so they always stay in key; chords give the harmony, bass and comping.
 */

export type Quality = 'maj' | 'min' | 'dom7' | 'maj7' | 'm7' | 'maj6' | 'sus';

export const CHORD_TONES: Record<Quality, number[]> = {
  maj: [0, 4, 7],
  min: [0, 3, 7],
  dom7: [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  maj6: [0, 4, 7, 9],
  sus: [0, 5, 7],
};

/** [root in semitones above the tonic, quality] */
export type Chord = [number, Quality];
/** [step 0..15, scale degree, length in steps] */
export type LeadNote = [number, number, number];
/** [step, interval above the chord root in semitones, length in steps] */
export type BassNote = [number, number, number];
/** [step, length in steps, chord-tone index (-1 = whole chord, otherwise cycles through the tones)] */
export type CompHit = [number, number, number];

export interface DrumPattern {
  /** 16 characters each. '.' = rest, 'x' = hit, 'X' = accent. */
  k: string;
  s: string;
  h: string;
}

export const DRUMS: Record<string, DrumPattern> = {
  none: { k: '................', s: '................', h: '................' },
  bounce: { k: 'x.....x.x.......', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.' },
  bounceFill: { k: 'x.....x.x.....x.', s: '....x.......x.xx', h: 'x.x.x.x.x.x.x.xx' },
  soft: { k: 'x.......x.......', s: '................', h: '..x...x...x...x.' },
  softEnd: { k: 'x.......x.....x.', s: '............x...', h: '..x...x...x...x.' },
  drive: { k: 'x...x...x...x...', s: '....x.......x...', h: 'XxxxXxxxXxxxXxxx' },
  driveFill: { k: 'x...x...x...x.x.', s: '....x.......x.xx', h: 'XxxxXxxxXxxxXxxx' },
};

export const BASS_PATTERNS: Record<string, BassNote[]> = {
  bounce: [[0, 0, 3], [4, 12, 1], [6, 7, 2], [8, 0, 3], [12, 12, 1], [14, 7, 2]],
  pulse: [[0, 0, 2], [2, 0, 2], [4, 12, 2], [6, 0, 2], [8, 0, 2], [10, 0, 2], [12, 12, 2], [14, 7, 2]],
  soft: [[0, 0, 8], [8, 7, 6]],
  long: [[0, 0, 16]],
};

export const COMP_PATTERNS: Record<string, CompHit[]> = {
  offbeat: [[2, 2, -1], [6, 2, -1], [10, 2, -1], [14, 2, -1]],
  pad: [[0, 16, -1]],
  arp8: [[0, 2, 0], [2, 2, 1], [4, 2, 2], [6, 2, 3], [8, 2, 2], [10, 2, 1], [12, 2, 2], [14, 2, 1]],
  arp4: [[0, 4, 0], [4, 4, 1], [8, 4, 2], [12, 4, 1]],
};

export type Mood = 'bouncy' | 'mellow' | 'urgent' | 'menu';

export interface LeadVoice {
  type: OscillatorType;
  lp: number;
  vol: number;
  attack: number;
}

export interface Track {
  id: string;
  name: string;
  mood: Mood;
  bpm: number;
  /** MIDI note of the tonic. */
  key: number;
  scale: number[];
  /** Semitones added to the lead line. */
  leadOct: number;
  /** Fraction of a step that odd sixteenths are delayed by. */
  swing: number;
  bars: number;
  chords: Chord[];
  bass: string[];
  comp: string[];
  drums: string[];
  lead: LeadNote[][];
  leadVoice: LeadVoice;
  /** 0..1 loudness of the drum kit. */
  drumVol: number;
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];

const c = (r: number, q: Quality): Chord => [r, q];
const rep = <T>(v: T, n: number): T[] => Array.from({ length: n }, () => v);
/** `n` copies of `v`, with the final entry replaced by `last`. */
const repEnd = <T>(v: T, n: number, last: T): T[] => {
  const a = rep(v, n);
  a[n - 1] = last;
  return a;
};

// ---- 1. "Sunny Rounds": light and bouncy, C major, 16 bars ------------------------------------------------------

const sunny: Track = {
  id: 'sunny',
  name: 'Sunny Rounds',
  mood: 'bouncy',
  bpm: 124,
  key: 60,
  scale: MAJOR,
  leadOct: 0,
  swing: 0.12,
  bars: 16,
  chords: [
    c(0, 'maj'), c(9, 'dom7'), c(2, 'min'), c(7, 'dom7'),
    c(0, 'maj'), c(9, 'min'), c(2, 'min'), c(7, 'dom7'),
    c(5, 'maj'), c(5, 'min'), c(0, 'maj'), c(9, 'dom7'),
    c(2, 'min'), c(7, 'dom7'), c(0, 'maj'), c(7, 'dom7'),
  ],
  bass: rep('bounce', 16),
  comp: rep('offbeat', 16),
  drums: [...rep('bounce', 3), 'bounceFill', ...rep('bounce', 3), 'bounceFill', ...rep('bounce', 3), 'bounceFill', ...rep('bounce', 3), 'bounceFill'],
  lead: [
    [[0, 4, 2], [2, 2, 1], [3, 4, 1], [4, 7, 3], [7, 6, 1], [8, 4, 2], [10, 2, 2], [12, 4, 4]],
    [[0, 5, 2], [2, 4, 1], [3, 2, 1], [4, 5, 2], [6, 2, 2], [8, 4, 3], [11, 2, 1], [12, 5, 4]],
    [[0, 5, 2], [2, 3, 1], [3, 1, 1], [4, 3, 2], [6, 5, 2], [8, 8, 4], [12, 7, 2], [14, 5, 2]],
    [[0, 6, 2], [2, 4, 2], [4, 6, 2], [6, 8, 2], [8, 6, 3], [11, 4, 1], [12, 1, 4]],
    [[0, 2, 2], [2, 4, 2], [4, 7, 2], [6, 9, 2], [8, 7, 3], [11, 6, 1], [12, 7, 4]],
    [[0, 5, 2], [2, 7, 2], [4, 9, 2], [6, 7, 2], [8, 5, 4], [12, 4, 2], [14, 2, 2]],
    [[0, 3, 2], [2, 5, 2], [4, 8, 2], [6, 5, 2], [8, 3, 3], [11, 5, 1], [12, 1, 4]],
    [[0, 1, 2], [2, 4, 2], [4, 6, 2], [6, 8, 2], [8, 6, 2], [10, 4, 2], [12, 6, 2], [14, 8, 2]],
    [[0, 7, 3], [4, 5, 2], [6, 7, 2], [8, 3, 4], [12, 5, 2], [14, 3, 2]],
    [[0, 7, 3], [4, 7, 2], [6, 3, 2], [8, 3, 4], [12, 7, 4]],
    [[0, 4, 2], [2, 7, 2], [4, 9, 2], [6, 7, 2], [8, 4, 4], [12, 2, 4]],
    [[0, 5, 3], [3, 4, 1], [4, 2, 2], [6, 5, 2], [8, 4, 2], [10, 2, 2], [12, 5, 4]],
    [[0, 5, 2], [2, 3, 2], [4, 5, 2], [6, 8, 2], [8, 7, 2], [10, 5, 2], [12, 3, 4]],
    [[0, 4, 2], [2, 6, 2], [4, 8, 2], [6, 6, 2], [8, 4, 4], [12, 6, 2], [14, 4, 2]],
    [[0, 7, 4], [4, 4, 2], [6, 2, 2], [8, 4, 2], [10, 7, 2], [12, 9, 4]],
    [[0, 8, 2], [2, 6, 2], [4, 4, 2], [6, 6, 2], [8, 4, 3], [11, 3, 1], [12, 1, 4]],
  ],
  leadVoice: { type: 'square', lp: 2400, vol: 0.032, attack: 0.01 },
  drumVol: 0.8,
};

// ---- 2. "Quiet Corridors": mellow, F major, 16 bars -------------------------------------------------------------

const quiet: Track = {
  id: 'quiet',
  name: 'Quiet Corridors',
  mood: 'mellow',
  bpm: 84,
  key: 53,
  scale: MAJOR,
  leadOct: 12,
  swing: 0.2,
  bars: 16,
  chords: [
    c(0, 'maj7'), c(4, 'm7'), c(5, 'maj7'), c(2, 'm7'),
    c(0, 'maj7'), c(9, 'm7'), c(2, 'm7'), c(7, 'dom7'),
    c(5, 'maj7'), c(5, 'min'), c(0, 'maj7'), c(9, 'm7'),
    c(2, 'm7'), c(7, 'dom7'), c(0, 'maj7'), c(7, 'dom7'),
  ],
  bass: rep('soft', 16),
  comp: rep('arp8', 16),
  drums: repEnd('soft', 16, 'softEnd'),
  lead: [
    [[0, 4, 4], [4, 2, 2], [6, 4, 2], [8, 7, 6], [14, 6, 2]],
    [[0, 6, 4], [4, 6, 2], [6, 4, 2], [8, 4, 4], [12, 2, 4]],
    [[0, 3, 3], [3, 5, 1], [4, 7, 4], [8, 5, 2], [10, 3, 2], [12, 2, 4]],
    [[0, 1, 4], [4, 3, 4], [8, 5, 4], [12, 3, 2], [14, 1, 2]],
    [[0, 4, 3], [3, 2, 1], [4, 4, 4], [8, 7, 4], [12, 9, 4]],
    [[0, 7, 4], [4, 5, 2], [6, 4, 2], [8, 2, 4], [12, 5, 4]],
    [[0, 3, 4], [4, 5, 2], [6, 3, 2], [8, 1, 4], [12, 3, 2], [14, 5, 2]],
    [[0, 4, 2], [2, 6, 2], [4, 4, 4], [8, 3, 4], [12, 6, 2], [14, 4, 2]],
    [[0, 5, 4], [4, 3, 4], [8, 7, 4], [12, 5, 2], [14, 3, 2]],
    [[0, 7, 4], [4, 7, 2], [6, 3, 2], [8, 7, 4], [12, 3, 4]],
    [[0, 2, 4], [4, 4, 4], [8, 7, 6], [14, 6, 2]],
    [[0, 5, 4], [4, 7, 4], [8, 5, 2], [10, 4, 2], [12, 2, 4]],
    [[0, 3, 4], [4, 1, 2], [6, 3, 2], [8, 5, 4], [12, 3, 4]],
    [[0, 4, 4], [4, 6, 2], [6, 4, 2], [8, 3, 4], [12, 4, 4]],
    [[0, 7, 6], [6, 6, 2], [8, 4, 4], [12, 2, 4]],
    [[0, 4, 2], [2, 3, 2], [4, 4, 4], [8, 6, 4], [12, 4, 4]],
  ],
  leadVoice: { type: 'triangle', lp: 2600, vol: 0.075, attack: 0.03 },
  drumVol: 0.5,
};

// ---- 3. "Rush Hour": slightly urgent, A minor, 16 bars ----------------------------------------------------------

const rush: Track = {
  id: 'rush',
  name: 'Rush Hour',
  mood: 'urgent',
  bpm: 140,
  key: 57,
  scale: MINOR,
  leadOct: 12,
  swing: 0,
  bars: 16,
  chords: [
    c(0, 'min'), c(0, 'min'), c(8, 'maj'), c(7, 'sus'),
    c(0, 'min'), c(5, 'min'), c(8, 'maj'), c(7, 'sus'),
    c(3, 'maj'), c(10, 'maj'), c(5, 'min'), c(0, 'min'),
    c(8, 'maj'), c(10, 'maj'), c(0, 'min'), c(7, 'sus'),
  ],
  bass: rep('pulse', 16),
  comp: rep('offbeat', 16),
  drums: [...rep('drive', 3), 'driveFill', ...rep('drive', 3), 'driveFill', ...rep('drive', 3), 'driveFill', ...rep('drive', 3), 'driveFill'],
  lead: [
    [[0, 4, 2], [2, 4, 1], [3, 7, 1], [4, 4, 2], [6, 2, 2], [8, 4, 2], [10, 2, 1], [11, 0, 1], [12, 2, 4]],
    [[0, 0, 2], [2, 2, 2], [4, 4, 2], [6, 2, 2], [8, 0, 2], [10, 1, 1], [11, 0, 1], [12, 4, 4]],
    [[0, 5, 2], [2, 7, 1], [3, 5, 1], [4, 2, 2], [6, 5, 2], [8, 7, 2], [10, 5, 1], [11, 2, 1], [12, 0, 4]],
    [[0, 4, 2], [2, 1, 1], [3, 4, 1], [4, 8, 2], [6, 4, 2], [8, 1, 2], [10, 4, 2], [12, 8, 2], [14, 4, 2]],
    [[0, 7, 2], [2, 4, 1], [3, 7, 1], [4, 9, 2], [6, 7, 2], [8, 4, 2], [10, 2, 1], [11, 4, 1], [12, 7, 4]],
    [[0, 3, 2], [2, 5, 1], [3, 7, 1], [4, 5, 2], [6, 3, 2], [8, 7, 2], [10, 5, 2], [12, 3, 4]],
    [[0, 5, 2], [2, 7, 2], [4, 9, 2], [6, 7, 2], [8, 5, 2], [10, 2, 2], [12, 5, 2], [14, 2, 2]],
    [[0, 4, 2], [2, 8, 2], [4, 4, 2], [6, 1, 2], [8, 4, 4], [12, 1, 1], [13, 4, 1], [14, 8, 2]],
    [[0, 2, 2], [2, 4, 2], [4, 6, 2], [6, 9, 2], [8, 6, 2], [10, 4, 2], [12, 2, 4]],
    [[0, 6, 2], [2, 8, 2], [4, 10, 2], [6, 8, 2], [8, 6, 2], [10, 3, 2], [12, 1, 2], [14, 3, 2]],
    [[0, 3, 2], [2, 5, 2], [4, 7, 2], [6, 5, 2], [8, 3, 2], [10, 5, 1], [11, 7, 1], [12, 10, 4]],
    [[0, 7, 2], [2, 4, 2], [4, 2, 2], [6, 4, 2], [8, 7, 4], [12, 4, 2], [14, 2, 2]],
    [[0, 5, 2], [2, 7, 2], [4, 9, 2], [6, 12, 2], [8, 9, 2], [10, 7, 2], [12, 5, 4]],
    [[0, 6, 2], [2, 8, 2], [4, 10, 2], [6, 8, 2], [8, 6, 2], [10, 8, 2], [12, 10, 4]],
    [[0, 7, 2], [2, 9, 2], [4, 11, 4], [8, 9, 2], [10, 7, 2], [12, 4, 4]],
    [[0, 4, 2], [2, 8, 2], [4, 4, 2], [6, 1, 2], [8, 4, 2], [10, 8, 2], [12, 4, 2], [14, 1, 2]],
  ],
  leadVoice: { type: 'square', lp: 2000, vol: 0.028, attack: 0.008 },
  drumVol: 0.9,
};

// ---- 4. "Waiting Room": calm menu music, G major, 16 bars -------------------------------------------------------

const waiting: Track = {
  id: 'waiting',
  name: 'Waiting Room',
  mood: 'menu',
  bpm: 76,
  key: 55,
  scale: MAJOR,
  leadOct: 12,
  swing: 0,
  bars: 16,
  chords: [
    c(0, 'maj7'), c(9, 'm7'), c(5, 'maj7'), c(7, 'maj6'),
    c(0, 'maj7'), c(4, 'm7'), c(2, 'm7'), c(7, 'dom7'),
    c(5, 'maj7'), c(5, 'min'), c(0, 'maj7'), c(9, 'm7'),
    c(2, 'm7'), c(7, 'dom7'), c(0, 'maj7'), c(7, 'sus'),
  ],
  bass: rep('long', 16),
  comp: rep('arp4', 16),
  drums: rep('none', 16),
  lead: [
    [[0, 4, 6], [6, 2, 2], [8, 4, 4], [12, 7, 4]],
    [[0, 5, 6], [6, 4, 2], [8, 2, 8]],
    [[0, 3, 4], [4, 5, 4], [8, 4, 4], [12, 2, 4]],
    [[0, 4, 6], [6, 5, 2], [8, 6, 4], [12, 4, 4]],
    [[0, 2, 4], [4, 4, 4], [8, 7, 6], [14, 6, 2]],
    [[0, 4, 4], [4, 6, 4], [8, 4, 4], [12, 2, 4]],
    [[0, 3, 6], [6, 5, 2], [8, 4, 4], [12, 3, 4]],
    [[0, 4, 4], [4, 6, 4], [8, 3, 6], [14, 1, 2]],
    [[0, 7, 4], [4, 5, 4], [8, 4, 4], [12, 3, 4]],
    [[0, 4, 6], [6, 3, 2], [8, 4, 8]],
    [[0, 2, 4], [4, 4, 4], [8, 5, 4], [12, 4, 4]],
    [[0, 5, 6], [6, 4, 2], [8, 2, 4], [12, 4, 4]],
    [[0, 3, 4], [4, 5, 4], [8, 4, 6], [14, 3, 2]],
    [[0, 4, 4], [4, 3, 4], [8, 1, 4], [12, 3, 4]],
    [[0, 2, 6], [6, 4, 2], [8, 7, 8]],
    [[0, 4, 8], [8, 3, 4], [12, 1, 4]],
  ],
  leadVoice: { type: 'triangle', lp: 2200, vol: 0.065, attack: 0.05 },
  drumVol: 0,
};

export const GAME_TRACKS: Track[] = [sunny, quiet, rush];
export const MENU_TRACK: Track = waiting;
export const ALL_TRACKS: Track[] = [...GAME_TRACKS, MENU_TRACK];

/** Semitone offset of a scale degree (may be negative or beyond the octave). */
export function degreeToSemitones(scale: number[], degree: number): number {
  const n = scale.length;
  const oct = Math.floor(degree / n);
  const idx = ((degree % n) + n) % n;
  return scale[idx] + 12 * oct;
}

/** Checks that every part has `bars` entries and every note fits in its bar. Returns a list of problems (empty = fine). */
export function validateTrack(t: Track): string[] {
  const bad: string[] = [];
  const parts: [string, number][] = [
    ['chords', t.chords.length], ['bass', t.bass.length], ['comp', t.comp.length], ['drums', t.drums.length], ['lead', t.lead.length],
  ];
  for (const [n, len] of parts) if (len !== t.bars) bad.push(`${t.id}: ${n} has ${len} bars, expected ${t.bars}`);
  t.lead.forEach((bar, i) => {
    for (const [s, , len] of bar) if (s < 0 || s > 15 || len < 1 || s + len > 16) bad.push(`${t.id}: lead bar ${i + 1} note at step ${s} len ${len} overflows`);
  });
  for (const k of t.bass) if (!BASS_PATTERNS[k]) bad.push(`${t.id}: unknown bass pattern ${k}`);
  for (const k of t.comp) if (!COMP_PATTERNS[k]) bad.push(`${t.id}: unknown comp pattern ${k}`);
  for (const k of t.drums) {
    const d = DRUMS[k];
    if (!d) bad.push(`${t.id}: unknown drum pattern ${k}`);
    else if (d.k.length !== 16 || d.s.length !== 16 || d.h.length !== 16) bad.push(`${t.id}: drum pattern ${k} is not 16 steps`);
  }
  return bad;
}
