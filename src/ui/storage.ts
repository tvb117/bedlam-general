import type { AudioSettings } from '../audio';
import type { SaveData } from '../sim/types';

/**
 * All localStorage access lives here. Every call is wrapped so a full, blocked or disabled storage never crashes the game:
 * reads fall back to "nothing saved", writes report whether they worked.
 */

export const PROGRESS_KEY = 'bedlam-general/progress';
export const AUTOSAVE_KEY = 'bedlam-general/autosave';
export const AUDIO_KEY = 'bedlam-general/audio';

/** Best stars earned per level id. */
export type Progress = Record<string, number>;

export interface AutoSave {
  levelId: string;
  save: SaveData;
  /** Date.now() when written. */
  savedAt: number;
}

function read(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function remove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // nothing to do
  }
}

export function loadProgress(): Progress {
  const raw = read(PROGRESS_KEY);
  const out: Progress = {};
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === 'number' && v >= 0 && v <= 3) out[k] = Math.floor(v);
    }
  }
  return out;
}

/** Raises a level's best star count. Returns false when nothing was written. */
export function recordStars(levelId: string, stars: number): boolean {
  const progress = loadProgress();
  if ((progress[levelId] ?? 0) >= stars) return true;
  progress[levelId] = stars;
  return write(PROGRESS_KEY, progress);
}

export function loadAutosave(): AutoSave | null {
  const raw = read(AUTOSAVE_KEY) as Partial<AutoSave> | null;
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.levelId !== 'string' || !raw.save || typeof raw.save !== 'object') return null;
  return { levelId: raw.levelId, save: raw.save, savedAt: typeof raw.savedAt === 'number' ? raw.savedAt : 0 };
}

export function hasAutosave(): boolean {
  return loadAutosave() !== null;
}

/** Returns false when the browser refused (storage full or disabled). */
export function writeAutosave(levelId: string, save: SaveData): boolean {
  const entry: AutoSave = { levelId, save, savedAt: Date.now() };
  return write(AUTOSAVE_KEY, entry);
}

export function clearAutosave(): void {
  remove(AUTOSAVE_KEY);
}

/** Saved sound settings, or null when nothing valid is stored (the audio layer then uses its defaults). */
export function loadAudioSettings(): Partial<AudioSettings> | null {
  const raw = read(AUDIO_KEY);
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const out: Partial<AudioSettings> = {};
  if (typeof r.muted === 'boolean') out.muted = r.muted;
  for (const k of ['master', 'sfx', 'music'] as const) {
    const v = r[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.min(1, Math.max(0, v));
  }
  return out;
}

export function saveAudioSettings(s: AudioSettings): boolean {
  return write(AUDIO_KEY, { muted: s.muted, master: s.master, sfx: s.sfx, music: s.music });
}

export const AUTOFURNISH_KEY = 'bedlam-general/autofurnish';

/** Should new rooms be furnished automatically instead of by hand? Default off. */
export function loadAutoFurnish(): boolean {
  return read(AUTOFURNISH_KEY) === true;
}

export function saveAutoFurnish(on: boolean): boolean {
  return write(AUTOFURNISH_KEY, on);
}
