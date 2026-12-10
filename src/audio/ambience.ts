import { midiToHz, type AudioEngine } from './engine';

interface Bed {
  src: AudioBufferSourceNode;
  lfo: OscillatorNode;
  gain: GainNode;
  nodes: AudioNode[];
}

/** Quiet hospital murmur (filtered noise whose level follows the patient count) plus occasional incidental sounds. */
export class Ambience {
  private bed: Bed | null = null;
  private timer = 0;
  private patients = 0;
  private nextChime = 0;
  private nextCough = 0;
  private nextSteps = 0;
  private stopTimer = 0;

  constructor(private readonly e: AudioEngine) {}

  setPatients(n: number): void {
    this.patients = Math.max(0, n);
    this.updateLevel();
  }

  /** Start or stop to match `want`. Safe to call repeatedly. */
  setActive(want: boolean): void {
    if (want && !this.bed) this.start();
    else if (!want && this.bed) this.stop();
  }

  private level(): number {
    return 0.006 + 0.05 * Math.min(1, this.patients / 40);
  }

  private updateLevel(): void {
    const ctx = this.e.ctx;
    if (!ctx || !this.bed) return;
    this.bed.gain.gain.setTargetAtTime(this.level(), ctx.currentTime, 0.8);
  }

  private start(): void {
    const e = this.e;
    const ctx = e.ctx;
    const dest = e.ambDest;
    if (!ctx || !dest) return;
    try {
      window.clearTimeout(this.stopTimer);
      const src = e.loopingNoise();
      if (!src) return;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 420;
      bp.Q.value = 0.6;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1100;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, ctx.currentTime);
      // A very slow wobble on the band centre gives the murmur some life.
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.11;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 90;
      lfo.connect(lfoGain);
      lfoGain.connect(bp.frequency);
      src.connect(bp);
      bp.connect(lp);
      lp.connect(gain);
      gain.connect(dest);
      src.start(ctx.currentTime, Math.random() * 1.5);
      lfo.start();
      this.bed = { src, lfo, gain, nodes: [src, bp, lp, gain, lfo, lfoGain] };
      this.updateLevel();
      const t = ctx.currentTime;
      this.nextChime = t + 25 + Math.random() * 40;
      this.nextCough = t + 6 + Math.random() * 10;
      this.nextSteps = t + 5 + Math.random() * 8;
      this.timer = window.setInterval(() => this.tick(), 400);
    } catch {
      this.bed = null;
    }
  }

  private stop(): void {
    const bed = this.bed;
    const ctx = this.e.ctx;
    this.bed = null;
    window.clearInterval(this.timer);
    if (!bed || !ctx) return;
    try {
      bed.gain.gain.cancelScheduledValues(ctx.currentTime);
      bed.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
    } catch {
      // ignore
    }
    this.stopTimer = window.setTimeout(() => {
      try {
        bed.src.stop();
        bed.lfo.stop();
      } catch {
        // already stopped
      }
      for (const n of bed.nodes) {
        try {
          n.disconnect();
        } catch {
          // ignore
        }
      }
    }, 900);
  }

  private tick(): void {
    const e = this.e;
    if (!e.audible) return;
    const t = e.now();
    if (!e.hasRoom()) return;
    const pan = Math.random() * 1.6 - 0.8;
    if (t >= this.nextChime) {
      this.nextChime = t + 45 + Math.random() * 60;
      this.chime(t + 0.05, pan * 0.5);
    }
    if (t >= this.nextCough) {
      const busy = Math.max(0.15, Math.min(1, this.patients / 25));
      this.nextCough = t + (5 + Math.random() * 15) / busy;
      if (this.patients > 0) this.cough(t + 0.05, pan);
    }
    if (t >= this.nextSteps) {
      const busy = Math.max(0.15, Math.min(1, this.patients / 25));
      this.nextSteps = t + (6 + Math.random() * 14) / busy;
      if (this.patients > 0) this.steps(t + 0.05, pan);
    }
  }

  /** Distant tannoy: three soft bell notes (D5, A5, F#5) with inharmonic overtones, a little muffled. */
  private chime(t: number, pan: number): void {
    const e = this.e;
    const dest = e.ambDest ?? undefined;
    const notes: [number, number, number][] = [
      [74, 0, 0.9],
      [81, 0.42, 0.9],
      [78, 0.84, 1.6],
    ];
    for (const [m, at, dur] of notes) {
      const f = midiToHz(m);
      e.tone({ dest, type: 'sine', f0: f, t: t + at, dur, vol: 0.05, attack: 0.01, pan, lp: 2500 });
      e.tone({ dest, type: 'sine', f0: f * 2.76, t: t + at, dur: dur * 0.4, vol: 0.012, attack: 0.01, pan, lp: 2500 });
    }
  }

  /** Two shaped noise bursts, like a muffled cough. */
  private cough(t: number, pan: number): void {
    const e = this.e;
    const dest = e.ambDest ?? undefined;
    const base = 900 + Math.random() * 500;
    e.noiseBurst({ dest, t, dur: 0.11, vol: 0.12, filter: 'bandpass', f0: base * 1.3, f1: base * 0.7, q: 2.5, attack: 0.012, pan });
    e.noiseBurst({ dest, t: t + 0.16, dur: 0.15, vol: 0.09, filter: 'bandpass', f0: base * 1.1, f1: base * 0.6, q: 2.5, attack: 0.012, pan });
    e.tone({ dest, type: 'triangle', f0: 190, f1: 120, t, dur: 0.12, vol: 0.03, pan, lp: 600 });
  }

  /** A short walk of soft heel taps that drifts across the stereo field. */
  private steps(t: number, pan: number): void {
    const e = this.e;
    const dest = e.ambDest ?? undefined;
    const n = 4 + Math.floor(Math.random() * 4);
    const dir = Math.random() < 0.5 ? -1 : 1;
    const gap = 0.3 + Math.random() * 0.08;
    for (let i = 0; i < n; i++) {
      const p = Math.max(-1, Math.min(1, pan * 0.5 + dir * (i / n - 0.5) * 0.6));
      e.noiseBurst({ dest, t: t + i * gap, dur: 0.05, vol: 0.09, filter: 'lowpass', f0: 650 + (i % 2) * 150, q: 0.8, attack: 0.002, pan: p });
    }
  }
}
