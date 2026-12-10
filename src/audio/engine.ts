/**
 * Web Audio engine: one lazily created AudioContext behind a master chain
 *   buses (sfx / music / ambience) -> master gain -> compressor -> destination.
 * Every public method is a no-op when Web Audio is missing, and nothing here throws into the game loop.
 */

export interface AudioSettings {
  muted: boolean;
  master: number;
  sfx: number;
  music: number;
}

export const DEFAULT_SETTINGS: AudioSettings = { muted: false, master: 0.7, sfx: 0.8, music: 0.5 };

export type Bus = 'sfx' | 'music' | 'amb';

export interface ToneOpts {
  /** Destination node. Defaults to the sfx bus. */
  dest?: AudioNode;
  type?: OscillatorType;
  /** Start frequency in Hz. */
  f0: number;
  /** End frequency (exponential glide over the duration). */
  f1?: number;
  /** Absolute start time (ctx.currentTime based). */
  t: number;
  /** Duration in seconds, including the release. */
  dur: number;
  vol: number;
  attack?: number;
  pan?: number;
  /** Low-pass cutoff in Hz; omitted = no filter. */
  lp?: number;
  detune?: number;
  /** When set, the note sustains at full level and releases over this many seconds at the end (instead of decaying). */
  hold?: number;
  /** False for music voices: they do not count towards the SFX voice limit. Default true. */
  count?: boolean;
}

export interface NoiseOpts {
  dest?: AudioNode;
  t: number;
  dur: number;
  vol: number;
  attack?: number;
  pan?: number;
  filter?: BiquadFilterType;
  f0: number;
  f1?: number;
  q?: number;
  count?: boolean;
}

/** Equal-tempered frequency of a MIDI note. */
export function midiToHz(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

const MAX_VOICES = 48;

type Listener = () => void;

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private ambBus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private failed = false;
  private hidden = false;
  private active = 0;
  settings: AudioSettings = { ...DEFAULT_SETTINGS };
  /** Called whenever something that should be persisted changed. */
  onChange: Listener | null = null;
  /** Called after the context starts, resumes or the mute state changes, so music/ambience can reconcile. */
  onState: Listener | null = null;

  constructor() {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => this.onVisibility());
    }
  }

  get available(): boolean {
    return !this.failed && typeof window !== 'undefined' && !!(window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext);
  }

  /** True once a running context exists. */
  get ready(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** True once the context exists (it may still be suspended). */
  get unlocked(): boolean {
    return !!this.ctx;
  }

  /** True when sound should actually be produced right now. */
  get audible(): boolean {
    return this.ready && !this.settings.muted && !this.hidden;
  }

  get voices(): number {
    return this.active;
  }

  now(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  /** Create (first call) and resume the context. Call from a user gesture. */
  unlock(): void {
    if (this.failed) return;
    try {
      if (!this.ctx) this.build();
      const ctx = this.ctx;
      if (ctx && ctx.state === 'suspended' && !this.hidden) void ctx.resume().then(() => this.onState?.(), () => undefined);
      this.onState?.();
    } catch {
      this.failed = true;
      this.ctx = null;
    }
  }

  private build(): void {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) {
      this.failed = true;
      return;
    }
    const ctx = new Ctor();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 14;
    comp.ratio.value = 8;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(comp);
    comp.connect(ctx.destination);
    const mk = () => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(master);
      return g;
    };
    this.ctx = ctx;
    this.master = master;
    this.sfxBus = mk();
    this.musicBus = mk();
    this.ambBus = mk();
    // Two seconds of white noise, shared by every noise voice.
    const len = Math.floor(ctx.sampleRate * 2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    this.applyGains(true);
    ctx.onstatechange = () => this.onState?.();
  }

  // ---- settings -------------------------------------------------------------

  private applyGains(immediate = false): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.sfxBus || !this.musicBus || !this.ambBus) return;
    const s = this.settings;
    const t = ctx.currentTime;
    const set = (g: GainNode, v: number) => {
      if (immediate) g.gain.setValueAtTime(v, t);
      else g.gain.setTargetAtTime(v, t, 0.04);
    };
    set(this.master, s.muted ? 0 : 0.8 * s.master * s.master);
    set(this.sfxBus, s.sfx * s.sfx);
    set(this.musicBus, 0.55 * s.music * s.music);
    set(this.ambBus, 0.9 * s.sfx * s.sfx);
  }

  setSettings(p: Partial<AudioSettings>): void {
    const clamp = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
    const s = this.settings;
    if (p.master !== undefined) s.master = clamp(p.master);
    if (p.sfx !== undefined) s.sfx = clamp(p.sfx);
    if (p.music !== undefined) s.music = clamp(p.music);
    if (p.muted !== undefined) s.muted = !!p.muted;
    try {
      this.applyGains();
    } catch {
      // ignore
    }
    this.onState?.();
    this.onChange?.();
  }

  private onVisibility(): void {
    const ctx = this.ctx;
    this.hidden = document.hidden;
    if (!ctx) return;
    try {
      if (this.hidden) void ctx.suspend().catch(() => undefined);
      else void ctx.resume().catch(() => undefined);
    } catch {
      // ignore
    }
    this.onState?.();
  }

  // ---- buses and voices -----------------------------------------------------

  bus(b: Bus): AudioNode | null {
    return b === 'sfx' ? this.sfxBus : b === 'music' ? this.musicBus : this.ambBus;
  }

  /** Master destination for music sessions. */
  get musicDest(): AudioNode | null {
    return this.musicBus;
  }

  get ambDest(): AudioNode | null {
    return this.ambBus;
  }

  /** Gain factor that shrinks as more voices play at once. */
  crowdScale(): number {
    return 1 / (1 + this.active * 0.045);
  }

  hasRoom(): boolean {
    return this.active < MAX_VOICES;
  }

  /** One enveloped oscillator. Fully disconnects itself when it ends. */
  tone(o: ToneOpts): void {
    const ctx = this.ctx;
    const dest = o.dest ?? this.sfxBus;
    if (!ctx || !dest) return;
    try {
      const dur = Math.max(0.03, o.dur);
      const t = Math.max(o.t, ctx.currentTime);
      const osc = ctx.createOscillator();
      osc.type = o.type ?? 'sine';
      osc.frequency.setValueAtTime(o.f0, t);
      if (o.f1 !== undefined && o.f1 > 0 && o.f1 !== o.f0) osc.frequency.exponentialRampToValueAtTime(o.f1, t + dur);
      if (o.detune) osc.detune.value = o.detune;
      const g = ctx.createGain();
      const atk = Math.min(o.attack ?? 0.006, dur * 0.5);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(o.vol, t + atk);
      if (o.hold !== undefined) {
        const rel = Math.min(o.hold, Math.max(0.01, dur - atk));
        g.gain.setValueAtTime(o.vol, t + dur - rel);
        g.gain.linearRampToValueAtTime(0, t + dur);
      } else {
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        g.gain.linearRampToValueAtTime(0, t + dur + 0.01);
      }
      const nodes: AudioNode[] = [osc, g];
      let head: AudioNode = osc;
      if (o.lp) {
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = o.lp;
        f.Q.value = 0.5;
        head.connect(f);
        head = f;
        nodes.push(f);
      }
      head.connect(g);
      this.finish(ctx, g, dest, o.pan, nodes, osc, t, dur, 0, o.count !== false);
    } catch {
      // never throw into the game
    }
  }

  /** One enveloped burst of filtered noise. */
  noiseBurst(o: NoiseOpts): void {
    const ctx = this.ctx;
    const dest = o.dest ?? this.sfxBus;
    if (!ctx || !dest || !this.noise) return;
    try {
      const dur = Math.min(1.9, Math.max(0.02, o.dur));
      const t = Math.max(o.t, ctx.currentTime);
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      const f = ctx.createBiquadFilter();
      f.type = o.filter ?? 'bandpass';
      f.frequency.setValueAtTime(o.f0, t);
      if (o.f1 !== undefined && o.f1 > 0) f.frequency.exponentialRampToValueAtTime(o.f1, t + dur);
      f.Q.value = o.q ?? 0.8;
      const g = ctx.createGain();
      const atk = Math.min(o.attack ?? 0.004, dur * 0.5);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(o.vol, t + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      g.gain.linearRampToValueAtTime(0, t + dur + 0.01);
      src.connect(f);
      f.connect(g);
      this.finish(ctx, g, dest, o.pan, [src, f, g], src, t, dur, Math.random() * 0.1, o.count !== false);
    } catch {
      // never throw into the game
    }
  }

  private finish(
    ctx: AudioContext,
    tail: AudioNode,
    dest: AudioNode,
    pan: number | undefined,
    nodes: AudioNode[],
    source: OscillatorNode | AudioBufferSourceNode,
    t: number,
    dur: number,
    offset: number,
    counted: boolean,
  ): void {
    if (pan !== undefined && pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      tail.connect(p);
      p.connect(dest);
      nodes.push(p);
    } else {
      tail.connect(dest);
    }
    if (counted) this.active++;
    source.onended = () => {
      if (counted) this.active = Math.max(0, this.active - 1);
      for (const n of nodes) {
        try {
          n.disconnect();
        } catch {
          // already gone
        }
      }
    };
    if (source instanceof AudioBufferSourceNode) source.start(t, offset);
    else source.start(t);
    source.stop(t + dur + 0.05);
  }

  /** A looping noise source (for the ambience bed). Caller owns it. */
  loopingNoise(): AudioBufferSourceNode | null {
    const ctx = this.ctx;
    if (!ctx || !this.noise) return null;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    return src;
  }
}
