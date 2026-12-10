import { trolley } from './objects-diag';
import {
  blink, box, circL, discH, faceL, flat, glow, nub, seg, STEEL_L, WOOD, WOOD_D, type Painter,
} from './objkit';

/** Psychiatry, the operating theatre and the shared clinic fittings. */

const SPINES = ['#d9453f', '#4f8fd9', '#e0a030', '#58b368', '#9b6fd0', '#f4ecd0', '#c9773f'];

export const treatPainters: Record<string, Painter> = {
  analysis_couch: (x, y) => {
    for (const [lx, ly] of [[0.1, 0.18], [1.84, 0.18], [0.1, 0.78], [1.84, 0.78]]) box(x + lx, y + ly, x + lx + 0.06, y + ly + 0.06, 0, 3, WOOD_D);
    box(x + 0.06, y + 0.14, x + 1.94, y + 0.86, 3, 8, '#6f4f82'); // base
    box(x + 0.08, y + 0.16, x + 1.92, y + 0.84, 8, 11, '#8d6e9f'); // cushion
    box(x + 0.06, y + 0.14, x + 0.5, y + 0.86, 11, 18, '#a283b6'); // raised back end
    box(x + 0.5, y + 0.14, x + 0.58, y + 0.86, 11, 15, '#7f5f92');
    for (let k = 0; k < 4; k++) nub(x + 0.8 + k * 0.28, y + 0.5, 11, 2, 1, '#6f4f82'); // buttons
    for (let k = 0; k < 3; k++) nub(x + 0.28, y + 0.3 + k * 0.2, 18, 2, 1, '#7f5f92');
  },

  therapist_chair: (x, y) => {
    for (const [lx, ly] of [[0.24, 0.26], [0.7, 0.26], [0.24, 0.7], [0.7, 0.7]]) box(x + lx, y + ly, x + lx + 0.06, y + ly + 0.06, 0, 4, WOOD_D);
    box(x + 0.2, y + 0.24, x + 0.8, y + 0.8, 4, 8, '#4a6a50'); // seat base
    box(x + 0.24, y + 0.3, x + 0.76, y + 0.76, 8, 10, '#78a07e'); // cushion
    box(x + 0.18, y + 0.18, x + 0.82, y + 0.32, 4, 26, '#4a6a50'); // back
    box(x + 0.22, y + 0.3, x + 0.78, y + 0.34, 12, 24, '#5e8466');
    box(x + 0.12, y + 0.26, x + 0.22, y + 0.8, 4, 15, '#3f5c45'); // arms
    box(x + 0.78, y + 0.26, x + 0.88, y + 0.8, 4, 15, '#3f5c45');
    nub(x + 0.5, y + 0.34, 20, 2, 2, '#ffe27a');
  },

  tall_bookcase: (x, y) => {
    box(x + 0.1, y + 0.2, x + 0.9, y + 0.8, 0, 40, '#6d4b2e');
    faceL(x + 0.15, x + 0.85, y + 0.8, 2, 38, '#2e1f12');
    for (let s = 0; s < 4; s++) {
      const z = 2 + s * 9.2;
      faceL(x + 0.15, x + 0.85, y + 0.8, z, z + 1.5, '#8a6a44');
      let px = 0.17;
      for (let k = 0; k < 7; k++) {
        const w = 0.06 + ((k + s) % 3) * 0.02;
        const hgt = 5 + ((k * 3 + s * 2) % 4);
        faceL(x + px, x + px + w, y + 0.8, z + 1.5, z + 1.5 + hgt, SPINES[(k + s * 3) % SPINES.length]);
        px += w + 0.01;
        if (px > 0.8) break;
      }
    }
    box(x + 0.07, y + 0.17, x + 0.93, y + 0.83, 38, 40, '#8a6a44');
  },

  operating_table: (x, y, o) => {
    discH(x + 1, y + 1, 0, 0.5, 0.5, '#6f7a85');
    box(x + 0.86, y + 0.86, x + 1.14, y + 1.14, 1, 9, '#8d99a6'); // column
    box(x + 0.3, y + 0.12, x + 1.7, y + 1.88, 9, 12.5, '#cfe3de'); // top
    box(x + 0.45, y + 0.14, x + 1.55, y + 0.5, 12.5, 14.5, '#e8f2ef'); // headrest
    box(x + 0.34, y + 0.62, x + 1.66, y + 1.84, 12.5, 14, '#7cc4a8'); // drape
    faceL(x + 0.34, x + 1.66, y + 1.84, 9, 14, '#5aa085');
    box(x + 1.66, y + 0.2, x + 1.72, y + 1.8, 10, 14, '#aab6bc'); // side rail
    if (o.active || o.used) nub(x + 1.0, y + 0.34, 14, 3, 2, blink(o.tick, 20, 10) ? '#e0625c' : '#7e2f2f');
  },

  surgical_trolley: (x, y) => trolley(x, y, '#6fb59a'),

  scrub_sink: (x, y, o) => {
    box(x + 0.08, y + 0.3, x + 0.92, y + 0.78, 0, 12, '#b8c4cc');
    faceL(x + 0.14, x + 0.86, y + 0.78, 2, 10, '#9aa8b2');
    box(x + 0.05, y + 0.26, x + 0.95, y + 0.82, 12, 15, '#e9eff1'); // rim
    flat(x + 0.12, y + 0.32, x + 0.88, y + 0.76, 14.8, '#7fbfd8'); // trough
    box(x + 0.05, y + 0.2, x + 0.95, y + 0.28, 15, 26, '#cfd6dc'); // back splash
    box(x + 0.44, y + 0.28, x + 0.56, y + 0.36, 15, 27, STEEL_L);
    box(x + 0.44, y + 0.28, x + 0.56, y + 0.5, 25, 27, STEEL_L); // spout
    if (o.active && blink(o.tick, 24, 14)) nub(x + 0.5, y + 0.5, 22 - ((o.tick % 6) * 1.2), 2, 3, '#bfe8ff');
  },

  theatre_lamp: (x, y, o) => {
    box(x + 0.3, y + 0.3, x + 0.7, y + 0.7, 0, 3, '#6f7a85');
    box(x + 0.46, y + 0.46, x + 0.54, y + 0.54, 3, 38, '#aab4bc');
    box(x + 0.46, y + 0.46, x + 0.54, y + 0.8, 36, 38, '#aab4bc'); // arm towards the front
    box(x + 0.4, y + 0.78, x + 0.6, y + 0.84, 33, 39, '#8d99a6');
    const on = o.active || o.used;
    circL(x + 0.5, y + 0.86, 38, 0.3, 9, '#e8e0a0', '#9a9060'); // head, facing the front
    circL(x + 0.5, y + 0.86, 38, 0.22, 6.5, on ? '#fffbe0' : '#f4e9a8');
    if (on) glow(x + 0.5, y + 0.9, 36, 26, 20, '#fff4b0', 0.16 + 0.05 * Math.sin(o.tick * 0.2));
  },

  control_panel: (x, y, o) => {
    box(x + 0.1, y + 0.2, x + 0.9, y + 0.8, 0, 22, '#3f4a5c');
    box(x + 0.08, y + 0.18, x + 0.92, y + 0.82, 22, 24, '#59667c');
    faceL(x + 0.14, x + 0.86, y + 0.8, 4, 20, '#2e3745');
    const cols = ['#e0625c', '#ffd24a', '#7fe08a', '#58d8ff'];
    const run = o.active || o.used;
    for (let r = 0; r < 2; r++) {
      for (let k = 0; k < 5; k++) {
        const on = run ? blink(o.tick, 12 + k * 3, 6, r * 4 + k) : (k + r) % 3 === 0;
        nub(x + 0.22 + k * 0.14, y + 0.8, 8 + r * 6, 4, 3, on ? cols[(k + r) % 4] : '#4a566a');
      }
    }
    faceL(x + 0.2, x + 0.5, y + 0.8, 16, 19, '#10141f'); // little display
    faceL(x + 0.22, x + 0.2 + 0.28 * (run ? 0.3 + 0.7 * ((o.tick >> 2) % 5) / 4 : 0.5), y + 0.8, 17, 18, '#7fe08a');
  },

  supply_crate: (x, y) => {
    box(x + 0.12, y + 0.12, x + 0.88, y + 0.88, 0, 14, '#a58b5e');
    for (let k = 0; k < 3; k++) faceL(x + 0.12, x + 0.88, y + 0.88, 2 + k * 4, 3 + k * 4, '#876f46');
    faceL(x + 0.12, x + 0.2, y + 0.88, 0, 14, WOOD);
    faceL(x + 0.8, x + 0.88, y + 0.88, 0, 14, WOOD);
    seg(x + 0.2, y + 0.88, 1, x + 0.8, y + 0.88, 13, '#7a5a30', 1);
    seg(x + 0.2, y + 0.88, 13, x + 0.8, y + 0.88, 1, '#7a5a30', 1);
    box(x + 0.1, y + 0.1, x + 0.9, y + 0.9, 14, 15, '#c0a66e');
    faceL(x + 0.55, x + 0.78, y + 0.88, 6, 10, '#f4ecd0'); // label
    nub(x + 0.62, y + 0.88, 9, 6, 1, '#4f8fd9');
  },
};

