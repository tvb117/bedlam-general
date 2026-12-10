import { midiToHz, type AudioEngine } from './engine';
import { BASS_PATTERNS, CHORD_TONES, COMP_PATTERNS, DRUMS, GAME_TRACKS, MENU_TRACK, degreeToSemitones, type Track } from './tracks';

export type MusicMode = 'off' | 'menu' | 'game';

const LOOKAHEAD = 0.2;
const TICK_MS = 50;
/** In-game tracks play this many times before the next one is chosen. */
const LOOPS_PER_TRACK = 2;
const GAP_SECONDS = 2.5;

interface Session {
  mode: Exclude<MusicMode, 'off'>;
  gain: GainNode;
  track: Track;
  bar: number;
  step: number;
  loops: number;
  /** Time of the next step (ctx time). */
  next: number;
}

/** Lookahead step sequencer for the looping tracks in tracks.ts. */
export class Music {
  private session: Session | null = null;
  private mode: MusicMode = 'off';
  private trouble = false;
  private timer = 0;
  private lastGameIdx = -1;

  constructor(private readonly e: AudioEngine) {}

  setMode(m: MusicMode): void {
    this.mode = m;
    this.reconcile();
  }

  setTrouble(t: boolean): void {
    this.trouble = t;
  }

  /** Start, switch or stop the session so it matches the wanted mode and the engine state. */
  reconcile(): void {
    const e = this.e;
    const want = this.mode !== 'off' && e.unlocked && !e.settings.muted && e.settings.music > 0.001;
    const s = this.session;
    if (!want) {
      if (s) this.stopSession();
      return;
    }
    if (s && s.mode === this.mode) return;
    if (s) this.stopSession();
    this.startSession(this.mode as Exclude<MusicMode, 'off'>);
  }

  private pickGameTrack(): Track {
    const urgent = GAME_TRACKS.find((t) => t.mood === 'urgent');
    if (this.trouble && urgent) {
      this.lastGameIdx = GAME_TRACKS.indexOf(urgent);
      return urgent;
    }
    const n = GAME_TRACKS.length;
    for (let k = 1; k <= n; k++) {
      const idx = (this.lastGameIdx + k + n * 2) % n;
      if (GAME_TRACKS[idx].mood !== 'urgent' || !urgent) {
        this.lastGameIdx = idx;
        return GAME_TRACKS[idx];
      }
    }
    return GAME_TRACKS[0];
  }

  private startSession(mode: Exclude<MusicMode, 'off'>): void {
    const e = this.e;
    const ctx = e.ctx;
    const dest = e.musicDest;
    if (!ctx || !dest) return;
    try {
      const gain = ctx.createGain();
      const t = ctx.currentTime;
      gain.gain.setValueAtTime(0, t);
      gain.gain.setTargetAtTime(1, t + 0.05, 0.3);
      gain.connect(dest);
      const track = mode === 'menu' ? MENU_TRACK : this.pickGameTrack();
      this.session = { mode, gain, track, bar: 0, step: 0, loops: 0, next: t + 0.15 };
      window.clearInterval(this.timer);
      this.timer = window.setInterval(() => this.pump(), TICK_MS);
    } catch {
      this.session = null;
    }
  }

  private stopSession(): void {
    const s = this.session;
    this.session = null;
    window.clearInterval(this.timer);
    const ctx = this.e.ctx;
    if (!s || !ctx) return;
    try {
      const t = ctx.currentTime;
      s.gain.gain.cancelScheduledValues(t);
      s.gain.gain.setTargetAtTime(0, t, 0.12);
    } catch {
      // ignore
    }
    window.setTimeout(() => {
      try {
        s.gain.disconnect();
      } catch {
        // ignore
      }
    }, 1500);
  }

  private pump(): void {
    const s = this.session;
    const ctx = this.e.ctx;
    if (!s || !ctx) return;
    try {
      const now = ctx.currentTime;
      if (s.next < now - 0.25) s.next = now + 0.05; // fell far behind (stalled timer): resync rather than burst
      let guard = 0;
      while (s.next < now + LOOKAHEAD && guard++ < 16) {
        this.playStep(s, s.next);
        this.advance(s);
      }
    } catch {
      // never throw into the game
    }
  }

  private advance(s: Session): void {
    const tr = s.track;
    const stepDur = 60 / tr.bpm / 4;
    s.next += stepDur;
    s.step++;
    if (s.step < 16) return;
    s.step = 0;
    s.bar++;
    if (s.bar < tr.bars) return;
    s.bar = 0;
    s.loops++;
    if (s.mode === 'menu') return;
    const urgentNow = tr.mood === 'urgent';
    const switchForMood = s.loops >= 1 && this.trouble !== urgentNow;
    if (s.loops >= LOOPS_PER_TRACK || switchForMood) {
      const next = this.pickGameTrack();
      s.loops = 0;
      if (next !== tr) s.next += GAP_SECONDS;
      s.track = next;
    }
  }

  private playStep(s: Session, t: number): void {
    const e = this.e;
    const tr = s.track;
    const bar = s.bar;
    const step = s.step;
    const stepDur = 60 / tr.bpm / 4;
    const when = t + (step % 2 === 1 ? tr.swing * stepDur : 0);
    const dest = s.gain;
    const [rootRaw, quality] = tr.chords[bar];
    const root = rootRaw > 6 ? rootRaw - 12 : rootRaw;
    const tones = CHORD_TONES[quality];

    // Lead
    const lead = tr.lead[bar];
    for (let i = 0; i < lead.length; i++) {
      const n = lead[i];
      if (n[0] !== step) continue;
      const midi = tr.key + tr.leadOct + degreeToSemitones(tr.scale, n[1]);
      const dur = Math.max(0.08, n[2] * stepDur * 0.94);
      const lv = tr.leadVoice;
      e.tone({ dest, type: lv.type, f0: midiToHz(midi), t: when, dur, vol: lv.vol, lp: lv.lp, attack: lv.attack, hold: Math.min(0.08, dur * 0.4), count: false });
    }

    // Bass
    const bp = BASS_PATTERNS[tr.bass[bar]];
    for (let i = 0; i < bp.length; i++) {
      const n = bp[i];
      if (n[0] !== step) continue;
      const midi = tr.key - 12 + root + n[1];
      const dur = Math.max(0.1, n[2] * stepDur * 0.9);
      e.tone({ dest, type: 'triangle', f0: midiToHz(midi), t: when, dur, vol: 0.13, attack: 0.012, hold: Math.min(0.06, dur * 0.4), lp: 700, count: false });
    }

    // Comping
    const cp = COMP_PATTERNS[tr.comp[bar]];
    for (let i = 0; i < cp.length; i++) {
      const [st, len, idx] = cp[i];
      if (st !== step) continue;
      const base = tr.key + root;
      const dur = len * stepDur * (len >= 8 ? 0.98 : 0.9);
      const long = len >= 8;
      if (idx < 0) {
        for (let k = 0; k < tones.length; k++) {
          e.tone({ dest, type: 'triangle', f0: midiToHz(base + tones[k]), t: when, dur, vol: long ? 0.022 : 0.026, lp: 1800, attack: long ? 0.12 : 0.008, hold: long ? 0.25 : undefined, count: false });
        }
      } else {
        const m = base + 12 + tones[idx % tones.length];
        e.tone({ dest, type: 'triangle', f0: midiToHz(m), t: when, dur: dur * 1.4, vol: 0.04, lp: 2200, attack: 0.008, count: false });
      }
    }

    // Drums
    if (tr.drumVol > 0) {
      const d = DRUMS[tr.drums[bar]];
      const dv = tr.drumVol;
      if (d.k[step] !== '.') e.tone({ dest, type: 'sine', f0: 140, f1: 42, t, dur: 0.2, vol: 0.22 * dv, attack: 0.002, count: false });
      if (d.s[step] !== '.') {
        e.noiseBurst({ dest, t, dur: 0.13, vol: 0.06 * dv, filter: 'bandpass', f0: 1900, q: 0.9, attack: 0.002, count: false });
        e.tone({ dest, type: 'triangle', f0: 200, f1: 120, t, dur: 0.09, vol: 0.05 * dv, attack: 0.002, count: false });
      }
      const h = d.h[step];
      if (h !== '.') e.noiseBurst({ dest, t: when, dur: 0.045, vol: (h === 'X' ? 0.022 : 0.014) * dv, filter: 'highpass', f0: 7000, q: 0.5, attack: 0.002, count: false });
    }
  }
}
