import {
  blink, box, c, circL, circR, discH, faceL, flat, glow, nub, seg, X, Y, type Painter,
} from './objkit';

/** The clinic contraptions: descaler, oil rig, warming lamps, steam press, untangler, resonance dome, tumble drum. */

export const clinicPainters: Record<string, Painter> = {
  descaler_tank: (x, y, o) => {
    const run = o.active || o.used;
    box(x + 0.2, y + 0.2, x + 1.8, y + 1.8, 0, 6, '#3a7f7b'); // base
    box(x + 0.32, y + 0.32, x + 1.68, y + 1.68, 6, 32, '#8ed3cf'); // glass body
    faceL(x + 0.4, x + 1.6, y + 1.68, 8, 28, '#4fb4c4'); // water
    faceL(x + 0.4, x + 1.6, y + 1.68, 26, 28, '#9fe0ea');
    faceL(x + 0.42, x + 0.5, y + 1.68, 9, 27, '#d8f6f8'); // glass highlight
    // limescale lumps
    for (const [lx, lz, w, h] of [[0.5, 8, 7, 5], [0.9, 8, 9, 7], [1.3, 8, 6, 4], [0.65, 13, 5, 4], [1.45, 12, 6, 5]] as const) {
      nub(x + lx + 0.3, y + 1.68, lz, w, h, '#f4f1e6');
      nub(x + lx + 0.3, y + 1.68, lz, w - 3, h - 2, '#ffffff');
    }
    // bubbles
    const n = run ? 7 : 3;
    for (let k = 0; k < n; k++) {
      const per = 26 + k * 3;
      const t = ((o.tick * (run ? 0.9 : 0.4)) + k * 11) % per;
      const bz = 12 + (t / per) * 15;
      nub(x + 0.55 + (k * 0.17) % 1.0 + Math.sin(t * 0.4) * 0.03, y + 1.68, bz, 2, 2, '#e8ffff');
    }
    box(x + 0.26, y + 0.26, x + 1.74, y + 1.74, 32, 36, '#3a7f7b'); // lid
    box(x + 1.4, y + 1.4, x + 1.6, y + 1.6, 36, 41, '#2e6663'); // vent pipe
    if (run) glow(x + 1, y + 1.6, 18, 30, 18, '#8ff0ff', 0.1);
  },

  oil_dispenser: (x, y, o) => {
    const run = o.active || o.used;
    box(x + 0.1, y + 0.2, x + 1.9, y + 0.8, 0, 6, '#a8852f'); // base
    box(x + 0.15, y + 0.25, x + 0.85, y + 0.75, 6, 30, '#d9b84a'); // tank
    box(x + 0.15, y + 0.25, x + 0.85, y + 0.75, 30, 32, '#b8982f');
    faceL(x + 0.22, x + 0.78, y + 0.75, 20, 28, '#fff2b0'); // sight glass
    faceL(x + 0.22, x + 0.78, y + 0.75, 20, 24 + (run ? Math.sin(o.tick * 0.1) * 1.5 : 0), '#e0a030'); // oil level
    circL(x + 0.5, y + 0.75, 13, 0.14, 4.5, '#fdfdfd', '#3a3a3a'); // gauge
    seg(x + 0.5, y + 0.75, 13, x + 0.5 + 0.06, y + 0.75, 16, '#d9322d', 1);
    box(x + 1.05, y + 0.3, x + 1.6, y + 0.7, 6, 22, '#e0c25c'); // pump head
    box(x + 1.05, y + 0.3, x + 1.6, y + 0.7, 22, 24, '#b8982f');
    faceL(x + 1.12, x + 1.52, y + 0.7, 10, 18, '#6f5a1f');
    // hose and nozzle
    seg(x + 0.85, y + 0.5, 20, x + 1.0, y + 0.55, 12, '#2b2f36', 2);
    seg(x + 1.0, y + 0.55, 12, x + 1.2, y + 0.78, 8, '#2b2f36', 2);
    box(x + 1.7, y + 0.35, x + 1.84, y + 0.5, 4, 22, '#8d99a6'); // nozzle holster post
    box(x + 1.64, y + 0.62, x + 1.9, y + 0.7, 14, 17, '#2b2f36'); // nozzle
    box(x + 1.7, y + 0.7, x + 1.76, y + 0.76, 8, 14, '#cfd6dc');
    if (run && blink(o.tick, 18, 7)) nub(x + 1.73, y + 0.76, 7 - ((o.tick % 6)), 2, 3, '#ffd24a');
  },

  warming_lamps: (x, y, o) => {
    const run = o.active || o.used;
    box(x + 0.1, y + 0.3, x + 1.9, y + 0.7, 0, 3, '#b45f2e'); // base mat
    flat(x + 0.2, y + 0.35, x + 1.8, y + 0.65, 3.1, '#e8b48a');
    for (const px of [0.1, 1.82]) box(x + px, y + 0.35, x + px + 0.08, y + 0.43, 3, 38, '#e8894a'); // posts
    box(x + 0.05, y + 0.3, x + 1.95, y + 0.5, 34, 40, '#c96f34'); // gantry bar
    const flick = run ? 0.5 + 0.5 * Math.sin(o.tick * 0.3) : 0.2;
    for (let k = 0; k < 3; k++) {
      const lx = x + 0.4 + k * 0.6;
      box(lx - 0.1, y + 0.36, lx + 0.1, y + 0.56, 28, 34, '#8d4f26'); // lamp shade
      discH(lx, y + 0.46, 28, 0.13, 0.13, run ? '#ffd48a' : '#c98a4a');
      if (run) {
        c.globalAlpha = 0.1 + 0.08 * flick;
        c.fillStyle = '#ffb060';
        c.beginPath();
        c.moveTo(X(lx - 0.1, y + 0.46), Y(lx - 0.1, y + 0.46, 28));
        c.lineTo(X(lx + 0.1, y + 0.46), Y(lx + 0.1, y + 0.46, 28));
        c.lineTo(X(lx + 0.3, y + 0.9), Y(lx + 0.3, y + 0.9, 3));
        c.lineTo(X(lx - 0.3, y + 0.9), Y(lx - 0.3, y + 0.9, 3));
        c.closePath();
        c.fill();
        c.globalAlpha = 1;
      }
    }
    nub(x + 1.9, y + 0.5, 30, 2, 2, blink(o.tick, 16, 9) ? '#ffe27a' : '#8a5a20');
  },

  towel_rail: (x, y) => {
    for (const px of [0.12, 0.84]) box(x + px, y + 0.42, x + px + 0.05, y + 0.5, 0, 24, '#cfd6dc');
    box(x + 0.1, y + 0.42, x + 0.9, y + 0.5, 22, 24, '#e8edf2');
    box(x + 0.1, y + 0.42, x + 0.9, y + 0.5, 12, 14, '#cfd6dc');
    faceL(x + 0.18, x + 0.44, y + 0.5, 8, 22, '#fdfdfd'); // towels
    faceL(x + 0.18, x + 0.44, y + 0.5, 15, 16, '#d9322d');
    faceL(x + 0.5, x + 0.8, y + 0.5, 13, 22, '#f4b6c2');
    faceL(x + 0.5, x + 0.8, y + 0.5, 17, 18, '#ffffff');
    faceL(x + 0.5, x + 0.8, y + 0.5, 4, 12, '#8fc8e8'); // lower towel
  },

  steam_press: (x, y, o) => {
    const run = o.active || o.used;
    box(x + 0.2, y + 0.3, x + 1.8, y + 1.7, 0, 14, '#7e889c'); // base
    faceL(x + 0.3, x + 1.7, y + 1.7, 2, 12, '#6a7388');
    flat(x + 0.3, y + 0.4, x + 1.7, y + 1.6, 14.1, '#eef0f4'); // pressing pad
    circL(x + 0.55, y + 1.7, 7, 0.1, 3.5, '#fdfdfd', '#3a3a3a'); // gauge
    nub(x + 1.1, y + 1.7, 5, 3, 3, '#e0625c');
    nub(x + 1.3, y + 1.7, 5, 3, 3, '#7fe08a');
    const lift = run ? 8 + 8 * Math.sin(o.tick * 0.12) : 5;
    const lift2 = Math.max(0, lift);
    // back hinge bar and the lid hovering above the pad
    box(x + 0.2, y + 0.3, x + 1.8, y + 0.42, 14, 26 + lift2 * 0.3, '#5d667a');
    box(x + 0.25, y + 0.45, x + 1.75, y + 1.65, 15 + lift2, 22 + lift2, '#b4bccd');
    faceL(x + 0.3, x + 1.7, y + 1.65, 16 + lift2, 21 + lift2, '#9aa3b6');
    // steam vent + puffs
    box(x + 1.5, y + 0.5, x + 1.7, y + 0.7, 22 + lift2, 28 + lift2, '#8d99a6');
    const puffs = run ? 4 : 1;
    for (let k = 0; k < puffs; k++) {
      const per = 40;
      const t = (o.tick * (run ? 1 : 0.5) + k * (per / puffs)) % per;
      const k2 = t / per;
      c.globalAlpha = 0.8 * (1 - k2);
      c.fillStyle = '#ffffff';
      const s = 3 + Math.round(k2 * 5);
      c.fillRect(X(x + 1.6, y + 0.6) - (s >> 1) + Math.round(Math.sin(t * 0.3) * 3), Y(x + 1.6, y + 0.6, 30 + lift2 + k2 * 22), s, s);
      c.globalAlpha = 1;
    }
  },

  untangler_rack: (x, y, o) => {
    const run = o.active || o.used;
    flat(x + 0.15, y + 0.2, x + 1.85, y + 1.85, 0.1, '#b04860');
    for (const [px, py] of [[0.2, 0.2], [1.72, 0.2], [0.2, 1.72], [1.72, 1.72]]) box(x + px, y + py, x + px + 0.08, y + py + 0.08, 0, 36, '#d4647e');
    box(x + 0.2, y + 0.2, x + 1.8, y + 0.28, 32, 36, '#e88aa0'); // back top bar
    box(x + 0.2, y + 1.72, x + 1.8, y + 1.8, 32, 36, '#e88aa0'); // front top bar
    box(x + 0.2, y + 0.2, x + 0.28, y + 1.8, 32, 36, '#c04c68');
    box(x + 1.72, y + 0.2, x + 1.8, y + 1.8, 32, 36, '#c04c68');
    // pulleys on the front bar and cords down to weights
    const cords = ['#ffd24a', '#58b368', '#4f8fd9', '#9b6fd0'];
    for (let k = 0; k < 4; k++) {
      const px = x + 0.5 + k * 0.34;
      circL(px, y + 1.72, 30, 0.07, 3.5, '#fdfdfd', '#5a2a38');
      const sway = run ? Math.sin(o.tick * 0.1 + k * 1.2) * 4 : 0;
      const wz = 12 + sway;
      seg(px, y + 1.72, 28, px, y + 1.72, wz + 5, cords[k], 1);
      nub(px, y + 1.72, wz, 4, 5, '#6a6f7a');
    }
    // tangled cords between the side bars
    c.strokeStyle = '#ffd24a';
    c.lineWidth = 1;
    c.beginPath();
    const wob = run ? Math.sin(o.tick * 0.15) * 2 : 0;
    for (let k = 0; k <= 10; k++) {
      const px = x + 0.4 + k * 0.12;
      const pz = 20 + (k % 2 ? 5 : -4) + wob;
      if (k === 0) c.moveTo(X(px, y + 1.0), Y(px, y + 1.0, pz));
      else c.lineTo(X(px, y + 1.0), Y(px, y + 1.0, pz));
    }
    c.stroke();
  },

  cable_drum: (x, y, o) => {
    const run = o.active || o.used;
    circR(x + 0.2, y + 0.5, 11, 0.32, 10, '#c97f1f', '#7a4c14'); // back flange
    box(x + 0.2, y + 0.3, x + 0.8, y + 0.7, 4, 17, '#b8761c');
    faceL(x + 0.2, x + 0.8, y + 0.7, 5, 16, '#9a621a');
    for (let k = 0; k < 5; k++) faceL(x + 0.2, x + 0.8, y + 0.7, 6 + k * 2, 6.7 + k * 2, '#2b2f36'); // wound cable
    circR(x + 0.8, y + 0.5, 11, 0.32, 10, '#e0a23c', '#7a4c14'); // front flange
    circR(x + 0.8, y + 0.5, 11, 0.1, 3, '#5a3a14');
    const a = run ? o.tick * 0.15 : 0.6;
    seg(x + 0.8, y + 0.5 + Math.cos(a) * 0.08, 11 + Math.sin(a) * 3, x + 0.8, y + 0.5 + Math.cos(a) * 0.28, 11 + Math.sin(a) * 8, '#7a4c14', 1);
    seg(x + 0.8, y + 0.5 - Math.cos(a) * 0.08, 11 - Math.sin(a) * 3, x + 0.8, y + 0.5 - Math.cos(a) * 0.28, 11 - Math.sin(a) * 8, '#7a4c14', 1);
    seg(x + 0.5, y + 0.7, 6, x + 0.75, y + 0.9, 0, '#2b2f36', 2); // loose end
  },

  resonance_dome: (x, y, o) => {
    const run = o.active || o.used;
    discH(x + 1, y + 1, 0, 0.85, 0.85, '#3d4f8f', '#242f58');
    box(x + 0.7, y + 0.7, x + 1.3, y + 1.3, 0, 5, '#5870b8');
    discH(x + 1, y + 1, 7, 0.8, 0.8, '#6f86cf', '#3d4f8f');
    const cx = X(x + 1, y + 1);
    const by = Y(x + 1, y + 1, 7);
    // glass dome
    c.fillStyle = '#9db8ec';
    c.beginPath();
    c.ellipse(cx, by, 27, 13.5, 0, 0, Math.PI);
    c.ellipse(cx, by, 27, 36, 0, Math.PI, Math.PI * 2, false);
    c.closePath();
    c.fill();
    c.strokeStyle = '#3d4f8f';
    c.lineWidth = 1;
    c.stroke();
    c.fillStyle = '#c4d6f6';
    c.beginPath();
    c.ellipse(cx - 4, by - 8, 14, 22, 0, Math.PI, Math.PI * 2, false);
    c.closePath();
    c.fill();
    // sound-wave rings
    const rings = run ? 3 : 1;
    for (let k = 0; k < rings; k++) {
      const per = 50;
      const t = ((o.tick * (run ? 1 : 0.4)) + k * (per / rings)) % per;
      const f = t / per;
      c.globalAlpha = 0.9 * (1 - f);
      c.strokeStyle = '#f4faff';
      c.lineWidth = 2;
      c.beginPath();
      c.ellipse(cx, by - 4, 6 + f * 22, 3 + f * 11, 0, 0, Math.PI * 2);
      c.stroke();
      c.globalAlpha = 1;
    }
    nub(x + 1, y + 1, 12, 5, 5, run ? '#ffffff' : '#e4eeff'); // emitter
    if (run) glow(x + 1, y + 1, 18, 30, 24, '#b0d0ff', 0.12);
  },

  tuning_rack: (x, y, o) => {
    const run = o.active || o.used;
    box(x + 0.2, y + 0.35, x + 0.8, y + 0.65, 0, 7, '#7a8090'); // base
    box(x + 0.16, y + 0.32, x + 0.84, y + 0.68, 7, 9, '#a9b0c0');
    for (let k = 0; k < 5; k++) {
      const hgt = 10 + (k % 3) * 4;
      const px = x + 0.24 + k * 0.13;
      const wob = run ? Math.round(Math.sin(o.tick * 0.9 + k) * 1) : 0;
      nub(px - 0.02 + wob / 32, y + 0.5, 9, 1, hgt + 6, '#c6c9d2');
      nub(px + 0.03 + wob / 32, y + 0.5, 9, 1, hgt + 6, '#aab0bc');
      nub(px + 0.005 + wob / 32, y + 0.5, 9 + hgt + 6, 4, 1, '#e8ecf4');
    }
  },

  tumble_drum: (x, y, o) => {
    const run = o.active || o.used;
    box(x + 0.2, y + 0.3, x + 1.8, y + 1.7, 0, 34, '#6fb05a');
    box(x + 0.15, y + 0.25, x + 1.85, y + 1.75, 34, 37, '#8fcf72');
    faceL(x + 0.22, x + 1.78, y + 1.7, 25, 33, '#4f8a40'); // control strip
    for (let k = 0; k < 4; k++) nub(x + 0.4 + k * 0.2, y + 1.7, 27, 4, 4, ['#ffd24a', '#e0625c', '#58d8ff', '#ffffff'][k]);
    nub(x + 1.55, y + 1.7, 29, 3, 3, run && blink(o.tick, 12, 6) ? '#7fe08a' : '#2c6a3a');
    const fy = y + 1.7;
    circL(x + 1, fy, 13, 0.52, 14, '#3f6e34', '#2a4a22'); // door frame
    circL(x + 1, fy, 13, 0.44, 12, '#cfe8f4');
    circL(x + 1, fy, 13, 0.36, 9.5, '#8ec4e0');
    // tumbling laundry
    const a0 = run ? o.tick * 0.2 : 0.4;
    const cols = ['#ffd24a', '#e0625c', '#ffffff', '#9b6fd0'];
    for (let k = 0; k < 4; k++) {
      const a = a0 + k * 1.6;
      const r = 0.6;
      nub(x + 1 + Math.cos(a) * 0.22 * r * 1.5, fy, 13 + Math.sin(a) * 6 * r + 4, 5, 5, cols[k]);
    }
    for (const lx of [0.3, 1.5]) box(x + lx, y + 1.5, x + lx + 0.2, y + 1.7, 0, 2, '#2b2f36');
  },

  lint_trap: (x, y, o) => {
    box(x + 0.25, y + 0.25, x + 0.75, y + 0.75, 0, 12, '#8d8f98');
    faceL(x + 0.25, x + 0.75, y + 0.75, 3, 5, '#6a6c76');
    box(x + 0.22, y + 0.22, x + 0.78, y + 0.78, 12, 14, '#a5a7b0');
    const sway = Math.round(Math.sin(o.tick * 0.1) * (o.active ? 1.5 : 0.6));
    nub(x + 0.5, y + 0.5, 14, 11, 5, '#ebe6da');
    nub(x + 0.38, y + 0.55, 15, 6, 6, '#f5f1e6');
    nub(x + 0.62 + sway / 32, y + 0.45, 16, 6, 7, '#e0dbce');
    nub(x + 0.5 + sway / 32, y + 0.5, 21, 4, 3, '#f9f6ec');
  },
};

