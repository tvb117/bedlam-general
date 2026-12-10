import {
  blink, box, c, circL, faceL, flat, glow, nub, seg, shade, STEEL_L, WOOD, WOOD_D, WOOD_L, X, Y, type Painter,
} from './objkit';

/** Corridor extras, the examination room, the sample laboratory and the scanning suite. */

const CANS = ['#ffd24a', '#58b368', '#4f8fd9', '#e0625c', '#ffffff'];

/** A wheeled steel trolley with an instrument tray. */
export function trolley(x: number, y: number, cloth: string | null): void {
  for (const [lx, ly] of [[0.22, 0.28], [0.72, 0.28], [0.22, 0.7], [0.72, 0.7]]) {
    box(x + lx, y + ly, x + lx + 0.06, y + ly + 0.06, 2, 16, '#a9b3bb');
    nub(x + lx + 0.03, y + ly + 0.03, 0, 4, 2, '#2b2f36'); // wheel
  }
  box(x + 0.18, y + 0.24, x + 0.82, y + 0.76, 4, 6, '#b7c0c8'); // lower shelf
  box(x + 0.15, y + 0.2, x + 0.85, y + 0.8, 15, 17, STEEL_L); // tray
  box(x + 0.15, y + 0.2, x + 0.85, y + 0.24, 17, 18.5, '#a9b3bb'); // back rim
  if (cloth) {
    box(x + 0.2, y + 0.3, x + 0.8, y + 0.78, 17, 18, cloth);
    faceL(x + 0.2, x + 0.8, y + 0.78, 12, 18, shade(cloth, -22));
  }
  // instruments
  seg(x + 0.3, y + 0.45, 18, x + 0.62, y + 0.5, 18, '#f4f7fa', 2);
  seg(x + 0.34, y + 0.6, 18, x + 0.66, y + 0.58, 18, '#e0625c', 1);
  nub(x + 0.7, y + 0.42, 18, 4, 3, '#4f8fd9');
  nub(x + 0.4, y + 0.68, 18, 3, 2, '#d9d9e0');
}

export const diagPainters: Record<string, Painter> = {
  drinks_machine: (x, y, o) => {
    box(x + 0.14, y + 0.2, x + 0.86, y + 0.8, 0, 34, '#c23a34');
    faceL(x + 0.14, x + 0.86, y + 0.8, 0, 3, '#7e1f1c'); // plinth
    faceL(x + 0.2, x + 0.8, y + 0.8, 31, 33.5, '#ffe27a'); // sign strip
    faceL(x + 0.2, x + 0.8, y + 0.8, 12, 29, '#26202a'); // window
    const lit = !o.broken && blink(o.tick, 60, 52, 7);
    faceL(x + 0.22, x + 0.78, y + 0.8, 14, 28, o.broken ? '#6a6258' : lit ? '#ffe9a0' : '#f0d27a'); // glowing panel
    for (let r = 0; r < 3; r++) {
      for (let k = 0; k < 4; k++) nub(x + 0.28 + k * 0.14, y + 0.8, 15 + r * 5, 4, 4, CANS[(r + k * 2) % CANS.length]);
    }
    faceL(x + 0.62, x + 0.78, y + 0.8, 4, 10, '#4a3f46'); // coin panel
    nub(x + 0.7, y + 0.8, 8, 2, 2, '#7fe08a');
    faceL(x + 0.24, x + 0.56, y + 0.8, 4, 9, '#17131a'); // tray
    if (lit) glow(x + 0.5, y + 0.9, 22, 22, 18, '#ffe9a0', 0.12);
  },

  radiator: (x, y) => {
    box(x + 0.1, y + 0.38, x + 0.9, y + 0.6, 3, 14, '#efe9dc');
    for (let k = 0; k < 6; k++) faceL(x + 0.14 + k * 0.13, x + 0.17 + k * 0.13, y + 0.6, 4, 13, '#c9c1ae');
    faceL(x + 0.1, x + 0.9, y + 0.6, 12.5, 13.5, '#fffaf0');
    box(x + 0.14, y + 0.42, x + 0.2, y + 0.46, 0, 3, '#9aa3ab');
    box(x + 0.8, y + 0.42, x + 0.86, y + 0.46, 0, 3, '#9aa3ab');
    box(x + 0.84, y + 0.56, x + 0.94, y + 0.62, 6, 10, '#d9453f'); // valve
  },

  litter_bin: (x, y) => {
    box(x + 0.28, y + 0.28, x + 0.72, y + 0.72, 0, 13, '#6a727c');
    faceL(x + 0.28, x + 0.72, y + 0.72, 8, 9.5, '#8d96a0'); // band
    box(x + 0.25, y + 0.25, x + 0.75, y + 0.75, 13, 16, '#4c535c');
    faceL(x + 0.36, x + 0.64, y + 0.75, 13.5, 15.5, '#14181c'); // flap opening
    nub(x + 0.6, y + 0.45, 16, 4, 3, '#f4f7fa'); // litter
  },

  fire_extinguisher: (x, y) => {
    box(x + 0.3, y + 0.3, x + 0.7, y + 0.7, 0, 2, '#3f4650'); // stand
    box(x + 0.38, y + 0.38, x + 0.62, y + 0.62, 2, 13, '#d9322d');
    faceL(x + 0.38, x + 0.62, y + 0.62, 5, 10, '#fdfdfd'); // label
    faceL(x + 0.43, x + 0.57, y + 0.62, 6.5, 8.5, '#d9322d');
    box(x + 0.42, y + 0.42, x + 0.58, y + 0.58, 13, 15.5, '#2e343c'); // neck
    box(x + 0.36, y + 0.45, x + 0.5, y + 0.55, 15.5, 17, '#ffd24a'); // handle
    seg(x + 0.56, y + 0.5, 15, x + 0.7, y + 0.62, 6, '#1d2024', 2); // hose
  },

  magazine_rack: (x, y) => {
    box(x + 0.1, y + 0.22, x + 0.9, y + 0.3, 0, 20, WOOD_D);
    for (const lx of [0.1, 0.86]) box(x + lx, y + 0.22, x + lx + 0.04, y + 0.62, 0, 18, WOOD);
    const cols = ['#e0625c', '#4f8fd9', '#ffd24a', '#58b368', '#9b6fd0', '#ffffff'];
    for (let s = 0; s < 3; s++) {
      const z = 2 + s * 6;
      box(x + 0.1, y + 0.3, x + 0.9, y + 0.62, z, z + 1, WOOD_L);
      for (let k = 0; k < 5; k++) faceL(x + 0.15 + k * 0.145, x + 0.27 + k * 0.145, y + 0.62, z + 1, z + 6.5, cols[(k + s * 2) % cols.length]);
    }
  },

  noticeboard: (x, y) => {
    box(x + 0.16, y + 0.42, x + 0.22, y + 0.5, 0, 11, WOOD_D);
    box(x + 0.78, y + 0.42, x + 0.84, y + 0.5, 0, 11, WOOD_D);
    box(x + 0.08, y + 0.42, x + 0.92, y + 0.5, 10, 24, WOOD);
    faceL(x + 0.13, x + 0.87, y + 0.5, 11.5, 22.5, '#c9955a');
    const notes: [number, number, number, number, string][] = [
      [0.17, 14, 0.2, 7, '#ffffff'], [0.42, 15, 0.18, 6, '#ffe27a'], [0.64, 13.5, 0.2, 7, '#a9d8f0'],
      [0.28, 6, 0.16, 5, '#f4b6c2'],
    ];
    // Upper notes sit high on the board; lower note below.
    for (const [nx, nz, nw, nh, col] of notes) {
      faceL(x + nx, x + nx + nw, y + 0.5, nz + 3, nz + 3 + nh, col);
      nub(x + nx + nw / 2, y + 0.5, nz + 3 + nh - 1, 2, 2, '#d9322d');
    }
    faceL(x + 0.55, x + 0.82, y + 0.5, 13, 14, '#fdfdfd');
  },

  // ---- examination room ---
  exam_couch: (x, y) => {
    for (const [lx, ly] of [[0.12, 0.2], [1.82, 0.2], [0.12, 0.76], [1.82, 0.76]]) box(x + lx, y + ly, x + lx + 0.07, y + ly + 0.07, 0, 6, '#9aa6b0');
    box(x + 0.08, y + 0.14, x + 1.92, y + 0.86, 5, 8, '#4f84a0'); // frame/skirt
    box(x + 0.06, y + 0.12, x + 1.94, y + 0.88, 8, 11, '#6fa8c8'); // pad
    box(x + 0.06, y + 0.12, x + 0.55, y + 0.88, 11, 13, '#7fb8d8'); // raised head end
    flat(x + 0.62, y + 0.16, x + 1.88, y + 0.84, 11.1, '#f6f6f0'); // paper sheet
    box(x + 1.82, y + 0.16, x + 1.9, y + 0.84, 11, 12.5, '#ffffff'); // paper roll end
    seg(x + 0.9, y + 0.2, 11.1, x + 0.9, y + 0.8, 11.1, '#dcdcd2', 1);
    seg(x + 1.4, y + 0.2, 11.1, x + 1.4, y + 0.8, 11.1, '#dcdcd2', 1);
  },

  exam_trolley: (x, y) => trolley(x, y, null),

  // ---- sample laboratory ---
  lab_bench: (x, y, o) => {
    box(x + 0.05, y + 0.18, x + 1.95, y + 0.82, 0, 13, '#767b87');
    faceL(x + 0.12, x + 0.95, y + 0.82, 2, 11, '#62666f');
    faceL(x + 1.05, x + 1.88, y + 0.82, 2, 11, '#62666f');
    nub(x + 0.5, y + 0.82, 7, 4, 2, '#d9d9e0');
    nub(x + 1.5, y + 0.82, 7, 4, 2, '#d9d9e0');
    box(x, y + 0.12, x + 2, y + 0.88, 13, 15, '#b8bcc6');
    // Glassware
    nub(x + 0.3, y + 0.5, 15, 5, 11, '#bfe6f2');
    nub(x + 0.3, y + 0.5, 15, 5, 6, '#58b8d8');
    nub(x + 0.55, y + 0.4, 15, 3, 8, '#bfe6f2');
    nub(x + 0.55, y + 0.4, 15, 3, 4, '#e0625c');
    // round flask
    nub(x + 1.0, y + 0.55, 15, 9, 5, '#9be0c8');
    nub(x + 1.0, y + 0.55, 19, 3, 5, '#d4f0e8');
    // test-tube rack
    box(x + 1.35, y + 0.3, x + 1.8, y + 0.5, 15, 16, WOOD);
    const tubes = ['#e0625c', '#ffd24a', '#58b368', '#4f8fd9'];
    for (let k = 0; k < 4; k++) nub(x + 1.42 + k * 0.1, y + 0.4, 16, 2, 8, tubes[k]);
    if (o.active || o.used) {
      const t = o.tick >> 2;
      nub(x + 1.0 + ((t % 3) - 1) * 0.02, y + 0.55, 24 + (t % 4), 2, 2, '#ffffff');
    }
  },

  sample_analyser: (x, y, o) => {
    box(x + 0.12, y + 0.15, x + 0.88, y + 0.85, 0, 22, '#6d63a8');
    box(x + 0.1, y + 0.13, x + 0.9, y + 0.87, 22, 24, '#8c82c8');
    faceL(x + 0.18, x + 0.82, y + 0.85, 11, 20, '#10141f'); // screen
    const run = o.active || o.used;
    // scrolling trace
    c.strokeStyle = '#7fe08a';
    c.lineWidth = 1;
    c.beginPath();
    for (let k = 0; k <= 6; k++) {
      const px = x + 0.2 + k * 0.1;
      const amp = run ? Math.sin((o.tick >> 1) * 0.6 + k * 1.3) * 3 : 0;
      const fx = X(px, y + 0.85);
      const fy = Y(px, y + 0.85, 15.5 + amp);
      if (k === 0) c.moveTo(fx, fy);
      else c.lineTo(fx, fy);
    }
    c.stroke();
    faceL(x + 0.22, x + 0.78, y + 0.85, 4, 8, '#3c3670'); // sample slot
    faceL(x + 0.3, x + 0.7, y + 0.85, 5, 6.5, '#12101c');
    nub(x + 0.24, y + 0.85, 10, 2, 2, blink(o.tick, 20, 10) || !run ? '#7fe08a' : '#2c6a3a');
    nub(x + 0.76, y + 0.85, 10, 2, 2, run && blink(o.tick, 14, 7) ? '#e0625c' : '#6a2a2a');
  },

  specimen_fridge: (x, y, o) => {
    box(x + 0.12, y + 0.15, x + 0.88, y + 0.85, 0, 34, '#e8eff2');
    faceL(x + 0.12, x + 0.88, y + 0.85, 21.5, 22.5, '#aab6bc'); // seam
    faceL(x + 0.16, x + 0.3, y + 0.85, 24, 32, '#aab6bc'); // handle
    faceL(x + 0.16, x + 0.3, y + 0.85, 7, 17, '#aab6bc');
    faceL(x + 0.38, x + 0.82, y + 0.85, 25, 32, '#9fd0e8'); // window
    for (let k = 0; k < 4; k++) nub(x + 0.45 + k * 0.1, y + 0.85, 25, 3, 5 + (k % 2) * 2, ['#e0625c', '#ffd24a', '#7fe08a', '#d9b4f0'][k]);
    nub(x + 0.78, y + 0.85, 20, 2, 2, blink(o.tick, 40, 30) ? '#58d8ff' : '#2a6a80'); // status LED
    box(x + 0.12, y + 0.15, x + 0.88, y + 0.85, 34, 36, '#cfdbe0');
    if (o.active) glow(x + 0.6, y + 0.85, 28, 10, 8, '#9fe8ff', 0.18);
  },

  // ---- scanning suite ---
  scanner_ring: (x, y, o) => {
    const run = o.active || o.used;
    box(x + 0.3, y + 0.3, x + 1.7, y + 1.0, 0, 3, '#8d99a6'); // plinth
    box(x + 0.3, y + 0.4, x + 1.7, y + 0.95, 3, 36, '#e4e8ec'); // gantry block
    const fy = y + 0.95;
    circL(x + 1, fy, 19, 0.5, 15, '#f4f6f8', '#9aa6b0'); // outer doughnut
    circL(x + 1, fy, 19, 0.42, 12.5, run && blink(o.tick, 16, 8) ? '#58d8ff' : '#4fa8d0');
    circL(x + 1, fy, 19, 0.36, 10.5, '#1b2330'); // hole
    if (run) glow(x + 1, fy, 19, 16, 14, '#58d8ff', 0.12 + 0.08 * Math.sin(o.tick * 0.3));
    nub(x + 0.45, fy, 30, 3, 3, run && blink(o.tick, 10, 5) ? '#e0625c' : '#6a2a2a');
    nub(x + 1.55, fy, 30, 3, 3, run && blink(o.tick, 10, 5, 5) ? '#7fe08a' : '#2c6a3a');
    // Slide-in bed
    const slide = run ? 0.3 * (0.5 + 0.5 * Math.sin(o.tick * 0.08)) : 0;
    box(x + 0.85, y + 1.3, x + 1.15, y + 1.8, 0, 6, '#8d99a6'); // pedestal
    box(x + 0.72, y + 0.95 + slide * 0, x + 1.28, y + 1.9 - slide, 6, 8.5, '#bcd0e0'); // bed
    box(x + 0.8, y + 1.55 - slide, x + 1.2, y + 1.88 - slide, 8.5, 10, '#6f9ec4'); // pad
  },

  scan_console: (x, y, o) => {
    box(x + 0.12, y + 0.2, x + 0.88, y + 0.8, 0, 12, '#4f6d86');
    faceL(x + 0.18, x + 0.82, y + 0.8, 2, 10, '#3d566b');
    box(x + 0.1, y + 0.18, x + 0.9, y + 0.82, 12, 14, '#6f8fa8');
    box(x + 0.2, y + 0.24, x + 0.8, y + 0.34, 14, 27, '#2c3640'); // monitor
    faceL(x + 0.24, x + 0.76, y + 0.34, 16, 25, '#0e1a26');
    const run = o.active || o.used;
    const sc = run ? ((o.tick >> 1) % 8) : 4;
    for (let k = 0; k < 8; k++) faceL(x + 0.27, x + 0.73, y + 0.34, 16.5 + k, 17.2 + k, k <= sc ? '#58d8ff' : '#1d4a60');
    for (let k = 0; k < 4; k++) nub(x + 0.24 + k * 0.1, y + 0.7, 14, 3, 2, ['#e0625c', '#ffd24a', '#7fe08a', '#4f8fd9'][k]);
  },

  equipment_cart: (x, y) => {
    for (const [lx, ly] of [[0.2, 0.25], [0.72, 0.25], [0.2, 0.7], [0.72, 0.7]]) nub(x + lx + 0.04, y + ly + 0.04, 0, 4, 3, '#2b2f36');
    box(x + 0.15, y + 0.2, x + 0.85, y + 0.8, 3, 5, '#7e8a94');
    box(x + 0.15, y + 0.2, x + 0.85, y + 0.8, 13, 15, '#b0bac2');
    for (const lx of [0.17, 0.8]) for (const ly of [0.22, 0.75]) box(x + lx, y + ly, x + lx + 0.04, y + ly + 0.04, 5, 14, '#8d99a6');
    box(x + 0.15, y + 0.18, x + 0.85, y + 0.24, 15, 24, '#8d99a6'); // push handle back
    box(x + 0.3, y + 0.35, x + 0.7, y + 0.65, 5, 12, '#5d7a94'); // case
    faceL(x + 0.3, x + 0.7, y + 0.65, 7, 10, '#3d566b');
    box(x + 0.25, y + 0.4, x + 0.6, y + 0.7, 15, 19, '#e0a030'); // box on top
    nub(x + 0.72, y + 0.55, 15, 3, 7, '#d9453f');
  },
};
