import { Ambience } from './ambience';
import { AudioEngine, DEFAULT_SETTINGS, type AudioSettings } from './engine';
import { Music } from './music';
import { Sfx, type UiSound } from './sfx';

export type { AudioSettings } from './engine';
export type { UiSound } from './sfx';

export type Scene = 'menu' | 'game' | 'paused';

/** The subset of the sim's events the audio layer understands; anything else (including future variants) is ignored. */
interface EventLike {
  type: string;
  amount?: number;
  stars?: number;
}

const engine = new AudioEngine();
const sfx = new Sfx(engine);
const music = new Music(engine);
const ambience = new Ambience(engine);

let scene: Scene = 'menu';

function reconcile(): void {
  try {
    const playing = scene === 'game';
    const on = engine.unlocked && !engine.settings.muted;
    music.setMode(scene === 'menu' ? 'menu' : playing ? 'game' : 'off');
    ambience.setActive(on && playing);
  } catch {
    // audio must never break the game
  }
}
engine.onState = reconcile;

function safe(fn: () => void): void {
  try {
    fn();
  } catch {
    // audio must never break the game
  }
}

/** The one audio object the game talks to. Every method is safe to call at any time and never throws. */
export const audio = {
  /** Load saved settings (call once at startup, before unlock). */
  init(saved: Partial<AudioSettings> | null): void {
    safe(() => {
      const s = engine.settings;
      const d = DEFAULT_SETTINGS;
      const num = (v: unknown, def: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : def);
      s.master = num(saved?.master, d.master);
      s.sfx = num(saved?.sfx, d.sfx);
      s.music = num(saved?.music, d.music);
      s.muted = typeof saved?.muted === 'boolean' ? saved.muted : d.muted;
    });
  },

  /** Call from a user gesture (pointer/key). Cheap to call repeatedly. */
  unlock(): void {
    safe(() => engine.unlock());
  },

  /** Play a UI sound by name. */
  ui(name: UiSound): void {
    if (name === 'none') return;
    safe(() => void sfx.play(name));
  },

  /** React to a sim event. `pan` is -1..1 (left..right), default centre. Unknown event types are ignored. */
  onSimEvent(event: EventLike, pan = 0): void {
    safe(() => {
      switch (event.type) {
        case 'money': {
          const a = event.amount ?? 0;
          if (a > 0) sfx.play('coin', pan, a);
          else if (a < 0) sfx.play('loss', pan);
          break;
        }
        case 'cured':
          sfx.play('cured', pan);
          break;
        case 'died':
          sfx.play('died', pan);
          break;
        case 'gaveUp':
          sfx.play('gaveUp', pan);
          break;
        case 'sentHome':
          sfx.play('sentHome', pan);
          break;
        case 'notice':
          sfx.play('notice');
          break;
        case 'levelWon':
          sfx.play('won');
          break;
        case 'stars':
          sfx.play('stars');
          break;
        case 'levelLost':
          sfx.play('lost');
          break;
        default:
          break;
      }
    });
  },

  /** Result of a player command (from ui/state.ts act): plays the matching build/hire/denied sound. */
  onCommand(type: string, ok: boolean): void {
    safe(() => {
      if (!ok) return void sfx.play('error');
      switch (type) {
        case 'buildRoom':
          sfx.play('place');
          sfx.play('door');
          break;
        case 'placeObject':
          sfx.play('place');
          break;
        case 'demolishRoom':
        case 'removeObject':
          sfx.play('demolish');
          break;
        case 'buyPlot':
          sfx.play('purchase');
          break;
        case 'hireStaff':
          sfx.play('hire');
          break;
        case 'fireStaff':
          sfx.play('fire');
          break;
        default:
          break;
      }
    });
  },

  setScene(s: Scene): void {
    if (s === scene) return;
    scene = s;
    reconcile();
  },

  /** About once a second: patient count drives the murmur level; `trouble` prefers the urgent music. */
  update(state: { patients: number; trouble: boolean }): void {
    safe(() => {
      ambience.setPatients(state.patients);
      music.setTrouble(state.trouble);
    });
  },

  setVolumes(v: { master?: number; sfx?: number; music?: number }): void {
    safe(() => engine.setSettings(v));
  },

  setMuted(muted: boolean): void {
    safe(() => engine.setSettings({ muted }));
  },

  getSettings(): AudioSettings {
    return { ...engine.settings };
  },

  /** Called after any settings change, e.g. to persist them. */
  onSettingsChange(cb: (s: AudioSettings) => void): void {
    engine.onChange = () => safe(() => cb({ ...engine.settings }));
  },
};
