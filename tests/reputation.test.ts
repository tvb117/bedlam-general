import { describe, expect, it } from 'vitest';
import { addReputation, repGainFactor } from '../src/sim/economy';
import { REP_MAX } from '../src/sim/tuning';
import { fixWorld } from './fixtures';

describe('reputation', () => {
  it('has diminishing returns: gains shrink as reputation rises and vanish at the cap', () => {
    expect(repGainFactor(500)).toBeCloseTo(1, 9);
    expect(repGainFactor(0)).toBeGreaterThan(repGainFactor(500));
    expect(repGainFactor(700)).toBeLessThan(repGainFactor(500));
    expect(repGainFactor(900)).toBeLessThan(0.1);
    expect(repGainFactor(REP_MAX)).toBe(0);
  });

  it('applies the factor to gains only, and never leaves 0..1000', () => {
    const w = fixWorld();
    w.stats.reputation = 800;
    addReputation(w, 10);
    expect(w.stats.reputation).toBeCloseTo(800 + 10 * repGainFactor(800), 9);
    expect(w.stats.reputation).toBeLessThan(803);
    w.stats.reputation = 800;
    addReputation(w, -20);
    expect(w.stats.reputation).toBe(780);
    w.stats.reputation = 999.9;
    addReputation(w, 500);
    expect(w.stats.reputation).toBeLessThanOrEqual(REP_MAX);
    w.stats.reputation = 5;
    addReputation(w, -500);
    expect(w.stats.reputation).toBe(0);
  });
});
