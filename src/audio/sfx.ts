import { midiToHz, type AudioEngine } from './engine';

/** Sounds the UI can request by name. */
export type UiSound = 'click' | 'tab' | 'open' | 'close' | 'error' | 'place' | 'demolish' | 'door' | 'purchase' | 'hire' | 'fire' | 'none';

type SimSound = 'coin' | 'loss' | 'cured' | 'died' | 'gaveUp' | 'sentHome' | 'notice' | 'won' | 'stars' | 'lost';
export type SoundName = Exclude<UiSound, 'none'> | SimSound;

/** Minimum seconds between two instances of the same sound. */
const MIN_GAP: Partial<Record<SoundName, number>> = {
  click: 0.03,
  tab: 0.05,
  open: 0.08,
  close: 0.08,
  error: 0.15,
  place: 0.06,
  demolish: 0.12,
  door: 0.06,
  purchase: 0.15,
  hire: 0.12,
  fire: 0.12,
  coin: 0.08,
  loss: 0.12,
  cured: 0.14,
  died: 0.45,
  gaveUp: 0.3,
  sentHome: 0.3,
  notice: 0.2,
};

/** These always play, even when the voice pool is full. */
const PRIORITY: ReadonlySet<SoundName> = new Set<SoundName>(['won', 'lost', 'stars', 'error']);

/** Sound-effect recipes. Each plays its own short set of oscillator/noise voices at low volume. */
export class Sfx {
  private readonly last = new Map<SoundName, number>();

  constructor(private readonly e: AudioEngine) {}

  /** Returns true when the sound was started. `pan` is -1..1, `amount` only matters for coins. */
  play(name: SoundName, pan = 0, amount = 0): boolean {
    const e = this.e;
    if (!e.audible) return false;
    try {
      const t = e.now();
      const gap = MIN_GAP[name] ?? 0.04;
      const prev = this.last.get(name);
      if (prev !== undefined && t - prev < gap) return false;
      if (!e.hasRoom() && !PRIORITY.has(name)) return false;
      this.last.set(name, t);
      const v = e.crowdScale();
      const p = Math.max(-1, Math.min(1, pan)) * 0.7;
      this.recipe(name, t + 0.005, v, p, amount);
      return true;
    } catch {
      return false;
    }
  }

  private recipe(name: SoundName, t: number, v: number, pan: number, amount: number): void {
    const e = this.e;
    const tri = (f0: number, at: number, dur: number, vol: number, f1?: number, lp?: number) =>
      e.tone({ type: 'triangle', f0, f1, t: t + at, dur, vol: vol * v, pan, lp });
    const sine = (f0: number, at: number, dur: number, vol: number, f1?: number) =>
      e.tone({ type: 'sine', f0, f1, t: t + at, dur, vol: vol * v, pan });
    const midiTri = (m: number, at: number, dur: number, vol: number) => tri(midiToHz(m), at, dur, vol, undefined, 3000);

    switch (name) {
      case 'click':
        sine(640, 0, 0.05, 0.1);
        e.noiseBurst({ t, dur: 0.02, vol: 0.03 * v, filter: 'highpass', f0: 3000, pan });
        break;
      case 'tab':
        sine(520, 0, 0.06, 0.09);
        sine(700, 0.045, 0.07, 0.09);
        break;
      case 'open':
        tri(380, 0, 0.12, 0.1, 760);
        break;
      case 'close':
        tri(760, 0, 0.12, 0.09, 380);
        break;
      case 'error':
        e.tone({ type: 'square', f0: 150, f1: 130, t, dur: 0.1, vol: 0.07 * v, lp: 700, pan });
        e.tone({ type: 'square', f0: 140, f1: 120, t: t + 0.12, dur: 0.14, vol: 0.07 * v, lp: 700, pan });
        break;
      case 'place':
        sine(170, 0, 0.14, 0.2, 60);
        e.noiseBurst({ t, dur: 0.07, vol: 0.1 * v, filter: 'lowpass', f0: 900, pan });
        break;
      case 'demolish':
        e.noiseBurst({ t, dur: 0.45, vol: 0.16 * v, filter: 'lowpass', f0: 1100, f1: 180, q: 0.7, attack: 0.01, pan });
        for (let i = 0; i < 4; i++) {
          e.noiseBurst({ t: t + 0.05 + i * 0.07 + Math.random() * 0.03, dur: 0.06, vol: 0.09 * v, filter: 'bandpass', f0: 500 + Math.random() * 900, q: 1.5, pan });
        }
        sine(110, 0, 0.25, 0.14, 45);
        break;
      case 'door':
        e.noiseBurst({ t, dur: 0.03, vol: 0.12 * v, filter: 'bandpass', f0: 2600, q: 2, pan });
        e.noiseBurst({ t: t + 0.07, dur: 0.035, vol: 0.1 * v, filter: 'bandpass', f0: 1800, q: 2, pan });
        sine(300, 0.07, 0.06, 0.06, 220);
        break;
      case 'purchase': {
        e.noiseBurst({ t, dur: 0.03, vol: 0.06 * v, filter: 'highpass', f0: 4000, pan });
        for (const [f, at] of [[1568, 0.03], [2093, 0.11]] as const) {
          sine(f, at, 0.45, 0.09);
          sine(f * 2.41, at, 0.25, 0.03);
        }
        break;
      }
      case 'hire':
        midiTri(72, 0, 0.12, 0.1);
        midiTri(79, 0.09, 0.2, 0.1);
        break;
      case 'fire':
        midiTri(69, 0, 0.12, 0.09);
        midiTri(62, 0.1, 0.22, 0.09);
        break;
      case 'coin': {
        const f = 1100 * (1 + 0.14 * Math.log10(Math.max(1, Math.abs(amount))));
        sine(f, 0, 0.12, 0.07);
        sine(f * 1.5, 0.045, 0.18, 0.06);
        break;
      }
      case 'loss':
        sine(300, 0, 0.14, 0.09, 220);
        break;
      case 'cured': {
        const notes = [79, 83, 88, 86, 91];
        notes.forEach((m, i) => {
          const last = i === notes.length - 1;
          midiTri(m, i * 0.065, last ? 0.4 : 0.12, 0.08);
        });
        e.tone({ type: 'sine', f0: midiToHz(103), t: t + 0.3, dur: 0.3, vol: 0.02 * v, pan });
        break;
      }
      case 'died':
        tri(330, 0, 0.3, 0.1, 262, 1200);
        tri(262, 0.28, 0.5, 0.1, 196, 1000);
        break;
      case 'gaveUp':
        e.tone({ type: 'sawtooth', f0: 150, f1: 95, t, dur: 0.35, vol: 0.07 * v, lp: 380, pan, detune: -8 });
        e.tone({ type: 'sawtooth', f0: 152, f1: 97, t, dur: 0.35, vol: 0.07 * v, lp: 380, pan, detune: 8 });
        e.noiseBurst({ t, dur: 0.3, vol: 0.04 * v, filter: 'lowpass', f0: 500, pan });
        break;
      case 'sentHome':
        tri(520, 0, 0.1, 0.09);
        tri(415, 0.1, 0.16, 0.09);
        break;
      case 'notice':
        sine(880, 0, 0.09, 0.07);
        sine(1175, 0.07, 0.12, 0.06);
        break;
      case 'stars': {
        const scale = [84, 88, 91, 93, 96, 100];
        scale.forEach((m, i) => {
          e.tone({ type: 'sine', f0: midiToHz(m), t: t + i * 0.06, dur: 0.35, vol: 0.06 * v });
          e.tone({ type: 'sine', f0: midiToHz(m + 12), t: t + i * 0.06 + 0.02, dur: 0.2, vol: 0.02 * v });
        });
        break;
      }
      case 'won': {
        // Own fanfare: a leaping run, a lydian turn, then a held G major chord with a sparkle on top.
        const lead: [number, number, number][] = [
          [67, 0, 0.12],
          [74, 0.14, 0.12],
          [71, 0.28, 0.12],
          [78, 0.42, 0.16],
          [76, 0.64, 0.12],
          [79, 0.78, 0.12],
          [83, 0.92, 0.2],
          [86, 1.2, 1.4],
        ];
        for (const [m, at, d] of lead) {
          e.tone({ type: 'square', f0: midiToHz(m), t: t + at, dur: d, vol: 0.05, lp: 2400, attack: 0.01 });
          e.tone({ type: 'triangle', f0: midiToHz(m - 12), t: t + at, dur: d, vol: 0.08, attack: 0.01 });
        }
        for (const m of [55, 62, 67, 71]) {
          e.tone({ type: 'triangle', f0: midiToHz(m), t: t + 1.2, dur: 1.5, vol: 0.06, attack: 0.03, lp: 2200 });
        }
        for (let i = 0; i < 5; i++) e.tone({ type: 'sine', f0: midiToHz(91 + (i % 3) * 4), t: t + 1.5 + i * 0.12, dur: 0.3, vol: 0.03 });
        break;
      }
      case 'lost': {
        const phrase: [number, number, number][] = [
          [67, 0, 0.3],
          [64, 0.34, 0.3],
          [62, 0.68, 0.3],
          [55, 1.02, 0.9],
        ];
        for (const [m, at, d] of phrase) {
          e.tone({ type: 'triangle', f0: midiToHz(m), f1: midiToHz(m) * 0.96, t: t + at, dur: d, vol: 0.12, lp: 1400, attack: 0.02 });
        }
        e.tone({ type: 'sine', f0: midiToHz(43), f1: midiToHz(40), t: t + 1.02, dur: 1.1, vol: 0.12, attack: 0.04 });
        break;
      }
    }
  }
}
