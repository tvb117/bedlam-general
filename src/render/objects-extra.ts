import { box, discH, flat, nub, seg, shade, WOOD, WOOD_D, type Painter } from './objkit';

/**
 * Sprites added in phase 6 (furnishing). To give a NEW furniture id its own sprite, add one entry to `extraPainters` below
 * (key = object def id). Painters are written for rot 0 in local tile coordinates (the piece faces +y, its back is at -y);
 * the kit rotates everything. Any id without an entry gets the generic fallback in objects.ts: a box of the def's colour and
 * height with a darker front panel and an arrow on top.
 */

export const extraPainters: Record<string, Painter> = {
  /** Swivel chair: star base on castors, gas column, padded seat, tall back at -y. Staff sit on this tile. */
  office_chair: (x, y, o) => {
    const turn = o.anim === 'talk' || o.anim === 'listen' ? Math.sin(o.tick * 0.15) * 0.04 : 0;
    box(x + 0.46, y + 0.46, x + 0.54, y + 0.54, 2, 6, '#4a5560'); // gas column
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + 0.3;
      const ex = x + 0.5 + Math.cos(a) * 0.3;
      const ey = y + 0.5 + Math.sin(a) * 0.3;
      seg(x + 0.5, y + 0.5, 3, ex, ey, 2, '#3a4048', 2);
      nub(ex, ey, 1, 3, 2, '#1d2227'); // castor
    }
    box(x + 0.2, y + 0.22 + turn, x + 0.8, y + 0.78 + turn, 6, 9, '#3f5a8a'); // seat
    box(x + 0.22, y + 0.24 + turn, x + 0.78, y + 0.76 + turn, 9, 10, '#5878b0'); // cushion
    box(x + 0.22, y + 0.16, x + 0.78, y + 0.26, 9, 26, '#3f5a8a'); // back
    box(x + 0.26, y + 0.26, x + 0.74, y + 0.3, 12, 24, '#5878b0'); // back cushion
    box(x + 0.14, y + 0.3, x + 0.2, y + 0.7, 9, 14, '#2c3640'); // arm rests
    box(x + 0.8, y + 0.3, x + 0.86, y + 0.7, 9, 14, '#2c3640');
  },

  /** Plain waiting-room chair: four legs, seat, upright back at -y. */
  patient_chair: (x, y) => {
    for (const [lx, ly] of [[0.2, 0.2], [0.76, 0.2], [0.2, 0.72], [0.76, 0.72]]) box(x + lx, y + ly, x + lx + 0.06, y + ly + 0.06, 0, 6, '#3f342a');
    box(x + 0.16, y + 0.16, x + 0.84, y + 0.82, 6, 8, WOOD); // seat
    flat(x + 0.2, y + 0.3, x + 0.8, y + 0.78, 8.1, '#7b8fa8'); // cushion
    box(x + 0.16, y + 0.12, x + 0.84, y + 0.2, 8, 24, WOOD_D); // back
    box(x + 0.22, y + 0.14, x + 0.78, y + 0.19, 13, 22, '#7b8fa8');
  },

  /** Round stool. Symmetric, so rotation only matters for the person sitting on it. */
  stool: (x, y) => {
    for (const [lx, ly] of [[0.3, 0.3], [0.7, 0.3], [0.5, 0.74]]) seg(x + 0.5, y + 0.5, 8, x + lx, y + ly, 0, '#3a4048', 2);
    discH(x + 0.5, y + 0.5, 8, 0.3, 0.3, shade('#8a5a34', -20), '#121a20');
    discH(x + 0.5, y + 0.5, 9, 0.26, 0.26, '#c98b4e');
  },
};
