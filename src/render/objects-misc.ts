import {
  box, c, faceL, glow, nub, seg, WOOD_D, X, Y, type Painter,
} from './objkit';

/** The research laboratory and the training room. */

const BONE = '#ece6d6';

function board(x: number, y: number, face: string, frame: string): void {
  for (const px of [0.14, 0.82]) box(x + px, y + 0.42, x + px + 0.05, y + 0.5, 0, 12, '#6a727c'); // legs
  box(x + 0.08, y + 0.4, x + 0.92, y + 0.5, 10, 36, frame);
  faceL(x + 0.13, x + 0.87, y + 0.5, 12, 34, face);
  box(x + 0.1, y + 0.46, x + 0.9, y + 0.6, 10, 12, frame); // tray
}

export const miscPainters: Record<string, Painter> = {
  research_bench: (x, y, o) => {
    const run = o.active || o.used;
    box(x + 0.05, y + 0.18, x + 1.95, y + 0.82, 0, 13, '#565a96');
    faceL(x + 0.12, x + 0.95, y + 0.82, 2, 11, '#444880');
    faceL(x + 1.05, x + 1.88, y + 0.82, 2, 11, '#444880');
    nub(x + 0.5, y + 0.82, 7, 4, 2, '#d9d9e0');
    nub(x + 1.5, y + 0.82, 7, 4, 2, '#d9d9e0');
    box(x, y + 0.12, x + 2, y + 0.88, 13, 15, '#8a8ec8');
    // retort stand with a flask
    box(x + 0.2, y + 0.3, x + 0.5, y + 0.55, 15, 16, '#3c3f6a');
    box(x + 0.3, y + 0.38, x + 0.35, y + 0.43, 16, 38, '#c6c9d2');
    seg(x + 0.33, y + 0.42, 32, x + 0.5, y + 0.5, 32, '#c6c9d2', 2);
    nub(x + 0.5, y + 0.5, 20, 7, 10, '#bfe6f2');
    nub(x + 0.5, y + 0.5, 20, 7, 5, run ? '#7fe08a' : '#58b368');
    // microscope
    box(x + 0.9, y + 0.5, x + 1.2, y + 0.7, 15, 17, '#2c3640');
    box(x + 1.0, y + 0.55, x + 1.1, y + 0.62, 17, 27, '#cfd6dc');
    box(x + 0.96, y + 0.56, x + 1.04, y + 0.62, 27, 30, '#2c3640');
    // glowing orb on a stand
    box(x + 1.5, y + 0.4, x + 1.7, y + 0.6, 15, 18, '#3c3f6a');
    nub(x + 1.6, y + 0.5, 18, 9, 9, run ? '#d9a8ff' : '#9b6fd0');
    nub(x + 1.58, y + 0.5, 22, 3, 3, '#ffffff');
    if (run) glow(x + 1.6, y + 0.5, 22, 18, 14, '#d9a8ff', 0.18 + 0.08 * Math.sin(o.tick * 0.25));
    // bubbles from the flask
    if (run) nub(x + 0.5, y + 0.5, 28 + ((o.tick >> 2) % 5), 2, 2, '#ffffff');
  },

  whiteboard: (x, y) => {
    board(x, y, '#fafaf6', '#aab4bc');
    seg(x + 0.2, y + 0.5, 28, x + 0.45, y + 0.5, 30, '#4f8fd9', 1);
    seg(x + 0.45, y + 0.5, 30, x + 0.3, y + 0.5, 24, '#4f8fd9', 1);
    seg(x + 0.5, y + 0.5, 26, x + 0.78, y + 0.5, 27, '#e0625c', 1);
    seg(x + 0.2, y + 0.5, 20, x + 0.6, y + 0.5, 21, '#2c3640', 1);
    seg(x + 0.2, y + 0.5, 17, x + 0.7, y + 0.5, 17, '#2c3640', 1);
    seg(x + 0.25, y + 0.5, 14, x + 0.5, y + 0.5, 15, '#58b368', 1);
    nub(x + 0.7, y + 0.6, 12, 4, 1, '#d9322d'); // marker
  },

  lecture_board: (x, y) => {
    board(x, y, '#2f5a44', '#8a5c34');
    seg(x + 0.2, y + 0.5, 28, x + 0.5, y + 0.5, 29, '#f4f4ee', 1);
    seg(x + 0.2, y + 0.5, 24, x + 0.7, y + 0.5, 24, '#f4f4ee', 1);
    nub(x + 0.7, y + 0.5, 21, 5, 5, '#f4f4ee'); // chalk stick figure head
    seg(x + 0.7, y + 0.5, 16, x + 0.7, y + 0.5, 12, '#f4f4ee', 1);
    seg(x + 0.64, y + 0.5, 15, x + 0.76, y + 0.5, 15, '#f4f4ee', 1);
    seg(x + 0.22, y + 0.5, 19, x + 0.4, y + 0.5, 17, '#ffe27a', 1);
    nub(x + 0.3, y + 0.6, 12, 4, 1, '#ffffff');
  },

  training_desk: (x, y) => {
    for (const [lx, ly] of [[0.16, 0.26], [0.78, 0.26], [0.16, 0.72], [0.78, 0.72]]) box(x + lx, y + ly, x + lx + 0.06, y + ly + 0.06, 0, 10, WOOD_D);
    box(x + 0.1, y + 0.2, x + 0.9, y + 0.8, 10, 12.5, '#c49a5c');
    faceL(x + 0.1, x + 0.9, y + 0.8, 8, 10, '#a8803f'); // apron
    box(x + 0.3, y + 0.35, x + 0.6, y + 0.65, 12.5, 13.5, '#fdfdfd'); // book
    seg(x + 0.45, y + 0.35, 13.5, x + 0.45, y + 0.65, 13.5, '#9aa3ab', 1);
    seg(x + 0.34, y + 0.42, 13.6, x + 0.42, y + 0.42, 13.6, '#7b8fa8', 1);
    seg(x + 0.5, y + 0.42, 13.6, x + 0.57, y + 0.42, 13.6, '#7b8fa8', 1);
    seg(x + 0.68, y + 0.4, 13, x + 0.8, y + 0.6, 13, '#ffd24a', 2); // pencil
  },

  skeleton_model: (x, y, o) => {
    box(x + 0.3, y + 0.3, x + 0.7, y + 0.7, 0, 3, '#4a3a2a');
    box(x + 0.47, y + 0.47, x + 0.53, y + 0.53, 3, 36, '#6a727c');
    const dark = '#2b2118';
    const sway = o.active ? Math.round(Math.sin(o.tick * 0.2) * 1) : 0;
    // skull
    nub(x + 0.5, y + 0.5, 38, 9, 8, BONE);
    nub(x + 0.5, y + 0.5, 32, 5, 2, BONE); // jaw
    nub(x + 0.5 - 0.06, y + 0.5, 36, 2, 2, dark);
    nub(x + 0.5 + 0.06, y + 0.5, 36, 2, 2, dark);
    // spine and ribs
    nub(x + 0.5, y + 0.55, 30, 2, 12, BONE);
    for (let k = 0; k < 3; k++) nub(x + 0.5, y + 0.58, 28 - k * 3, 11 - k, 2, BONE);
    nub(x + 0.5, y + 0.58, 17, 9, 3, BONE); // pelvis
    // arms and legs
    c.fillStyle = BONE;
    const bx = X(x + 0.5, y + 0.58);
    const ty = Y(x + 0.5, y + 0.58, 28);
    c.fillRect(bx - 8 + sway, ty, 2, 10);
    c.fillRect(bx + 6 - sway, ty, 2, 10);
    c.fillRect(bx - 4, Y(x + 0.5, y + 0.58, 15), 2, 14);
    c.fillRect(bx + 2, Y(x + 0.5, y + 0.58, 15), 2, 14);
    nub(x + 0.5, y + 0.58, 1, 4, 1, dark);
  },
};

