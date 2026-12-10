import {
  box, faceL, flat, glow, nub, seg, WOOD, WOOD_D, WOOD_L, GLASS, type Painter,
} from './objkit';

/** Decoration the player places in rooms and corridors. */

export const decorPainters: Record<string, Painter> = {
  // Flat on the floor: people walk over it, so it is drawn first (see objectDepth).
  rug: (x, y) => {
    flat(x + 0.04, y + 0.04, x + 0.96, y + 0.96, 0.6, '#7a2f45');
    flat(x + 0.1, y + 0.1, x + 0.9, y + 0.9, 0.8, '#c25b63');
    flat(x + 0.18, y + 0.18, x + 0.82, y + 0.82, 1, '#e9c37a');
    flat(x + 0.26, y + 0.26, x + 0.74, y + 0.74, 1.2, '#3f6f8f');
    flat(x + 0.4, y + 0.4, x + 0.6, y + 0.6, 1.4, '#e9c37a');
    // tassels
    for (let i = 0; i < 4; i++) {
      const t = 0.2 + i * 0.2;
      flat(x + t, y + 0.96, x + t + 0.05, y + 1.03, 0.6, '#e9c37a');
    }
  },

  floor_lamp: (x, y, o) => {
    box(x + 0.34, y + 0.34, x + 0.66, y + 0.66, 0, 2, '#3a3f46'); // foot
    box(x + 0.47, y + 0.47, x + 0.53, y + 0.53, 2, 34, '#8d99a6'); // pole
    box(x + 0.3, y + 0.3, x + 0.7, y + 0.7, 34, 48, '#f3dfa0'); // shade
    box(x + 0.36, y + 0.36, x + 0.64, y + 0.64, 48, 50, '#fff3c0');
    glow(x + 0.5, y + 0.5, 40, 22, 16, '#ffe9a0', 0.16 + 0.03 * Math.sin(o.tick * 0.1));
  },

  fish_tank: (x, y, o) => {
    box(x + 0.08, y + 0.15, x + 0.92, y + 0.85, 0, 10, WOOD); // cabinet
    faceL(x + 0.14, x + 0.86, y + 0.85, 2, 8, WOOD_D);
    nub(x + 0.5, y + 0.85, 5, 4, 2, '#e8d9a0');
    box(x + 0.1, y + 0.18, x + 0.9, y + 0.82, 10, 11, WOOD_L);
    box(x + 0.14, y + 0.22, x + 0.86, y + 0.78, 11, 30, GLASS); // tank
    faceL(x + 0.16, x + 0.84, y + 0.78, 12, 26, '#4aa8d8'); // water
    faceL(x + 0.16, x + 0.84, y + 0.78, 12, 14, '#e8d9a0'); // sand
    nub(x + 0.3, y + 0.78, 14, 3, 7, '#3f8f4a'); // weed
    nub(x + 0.7, y + 0.78, 14, 3, 5, '#58b368');
    const t = o.tick * 0.05;
    const fx = 0.5 + 0.28 * Math.sin(t);
    nub(x + fx, y + 0.78, 20 + Math.round(2 * Math.sin(t * 1.7)), 5, 3, '#ff9a3c'); // fish
    nub(x + 0.5 - 0.25 * Math.sin(t * 0.8), y + 0.78, 23, 4, 2, '#ffe27a');
    box(x + 0.12, y + 0.2, x + 0.88, y + 0.8, 30, 32, '#4a5560'); // lid
    nub(x + 0.5, y + 0.78, 33 + ((o.tick >> 3) % 3), 2, 2, '#ffffff'); // bubble
  },

  certificate_stand: (x, y) => {
    for (const px of [0.2, 0.74]) box(x + px, y + 0.4, x + px + 0.06, y + 0.5, 0, 14, WOOD_D); // legs
    box(x + 0.1, y + 0.4, x + 0.9, y + 0.5, 12, 38, '#c9a24a'); // gold frame
    faceL(x + 0.16, x + 0.84, y + 0.5, 15, 35, '#fbf6e4'); // paper
    seg(x + 0.26, y + 0.5, 31, x + 0.74, y + 0.5, 31, '#2b2118', 1);
    seg(x + 0.3, y + 0.5, 27, x + 0.7, y + 0.5, 27, '#7b8fa8', 1);
    seg(x + 0.3, y + 0.5, 24, x + 0.7, y + 0.5, 24, '#7b8fa8', 1);
    nub(x + 0.5, y + 0.5, 21, 6, 6, '#d9453f'); // seal
    nub(x + 0.5, y + 0.5, 16, 2, 4, '#d9453f');
  },

  sculpture: (x, y) => {
    box(x + 0.25, y + 0.25, x + 0.75, y + 0.75, 0, 14, '#cfd0d4'); // plinth
    box(x + 0.22, y + 0.22, x + 0.78, y + 0.78, 14, 16, '#eceef0');
    // a twisting abstract figure stacked in bronze
    const cols = ['#a8642a', '#c9803a', '#e0a050', '#c9803a'];
    const offs = [0, 0.06, -0.05, 0.04];
    for (let i = 0; i < 4; i++) nub(x + 0.5 + offs[i], y + 0.5, 16 + i * 8, 14 - i * 3, 9, cols[i]);
    nub(x + 0.5, y + 0.5, 50, 7, 7, '#e0a050');
  },
};
