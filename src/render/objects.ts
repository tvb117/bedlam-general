import type { ObjectDef } from '../content/types';
import { shade } from './iso';
import {
  blink, box, faceL, faceR, flat, nub, quad, seg, setCtx, setXform, X, Y, WOOD, WOOD_D, WOOD_L, STEEL, RED,
  type Opts, type Painter,
} from './objkit';
import { footH, footW } from './rot';
import { extraPainters } from './objects-extra';
import { diagPainters } from './objects-diag';
import { treatPainters } from './objects-treat';
import { clinicPainters } from './objects-clinic';
import { miscPainters } from './objects-misc';
import { decorPainters } from './objects-decor';

/**
 * Hand-drawn isometric furniture. Every piece is built from boxes and flat faces in tile units
 * (x along the screen's down-right axis, y along down-left) with heights in pixels.
 * Pieces face +y (towards the bottom-left of the screen), where patients usually stand.
 * The drawing kit lives in objkit.ts; later pieces are in objects-*.ts.
 */

const shared: Opts = { used: false, active: false, broken: false, tick: 0, def: undefined, w: 1, h: 1, rot: 0, anim: '' };

function cubicleDoor(x: number, y: number): void {
  box(x + 0.1, y + 0.9, x + 0.95, y + 0.97, 0, 18, '#7aa6c2'); // half door
  faceL(x + 0.7, x + 0.82, y + 0.97, 8, 10, '#e8eef2');
}

/** The half door of a cubicle, drawn over whoever is sitting inside so only their head and shoulders show. */
export function drawCubicleDoor(ctx: CanvasRenderingContext2D, x: number, y: number, rot = 0): void {
  setCtx(ctx);
  setXform(rot, x, y, 1, 1);
  cubicleDoor(x, y);
  setXform(0, 0, 0, 1, 1);
}

const painters: Record<string, Painter> = {
  reception_desk: (x, y) => {
    box(x + 0.05, y + 0.15, x + 1.95, y + 0.85, 0, 13, '#9a5f32');
    faceL(x + 0.15, x + 1.85, y + 0.85, 2, 11, WOOD_D);
    faceL(x + 0.15, x + 1.85, y + 0.85, 6, 8, '#4f8fd9');
    box(x, y + 0.1, x + 2, y + 0.9, 13, 16, WOOD_L);
    box(x + 0.25, y + 0.28, x + 0.62, y + 0.4, 16, 26, '#2c3640'); // monitor back
    faceR(x + 1.95, y + 0.25, y + 0.75, 3, 10, WOOD_D);
    box(x + 1.5, y + 0.5, x + 1.68, y + 0.68, 16, 19, '#ffd24a'); // bell
    box(x + 0.85, y + 0.55, x + 1.3, y + 0.62, 16, 32, '#fdfdfd'); // sign board
    faceL(x + 0.85, x + 1.3, y + 0.62, 29, 31, '#4f8fd9');
    faceL(x + 0.93, x + 1.22, y + 0.62, 21.5, 24.5, RED);
    faceL(x + 1.02, x + 1.12, y + 0.62, 17.5, 28, RED);
  },

  doctor_desk: (x, y, o) => {
    box(x + 0.08, y + 0.15, x + 1.92, y + 0.85, 10, 13, WOOD_L); // top
    box(x + 0.1, y + 0.18, x + 0.5, y + 0.82, 0, 10, WOOD); // left pedestal
    box(x + 1.5, y + 0.18, x + 1.9, y + 0.82, 0, 10, WOOD);
    faceL(x + 0.14, x + 0.46, y + 0.82, 5, 6, WOOD_D);
    nub(x + 0.3, y + 0.82, 3, 4, 2, '#e8d9a0');
    faceL(x + 1.54, x + 1.86, y + 0.82, 5, 6, WOOD_D);
    nub(x + 1.7, y + 0.82, 3, 4, 2, '#e8d9a0');
    box(x + 0.3, y + 0.3, x + 0.8, y + 0.4, 13, 25, '#2c3640'); // monitor
    faceL(x + 0.34, x + 0.76, y + 0.4, 15.5, 23, o.anim === 'type' ? (blink(o.tick, 4, 2) ? '#bfeaff' : '#5aa6d6') : o.used || (o.tick >> 4) % 6 !== 0 ? '#8fd8ff' : '#6ab6e6');
    box(x + 0.45, y + 0.4, x + 0.65, y + 0.5, 13, 15, '#4a5560'); // stand foot
    box(x + 0.35, y + 0.55, x + 0.8, y + 0.72, 13, 14, '#cfd6dc'); // keyboard
    box(x + 1.2, y + 0.4, x + 1.55, y + 0.65, 13, 14.5, '#ffffff'); // papers
    box(x + 1.25, y + 0.45, x + 1.6, y + 0.7, 14.5, 15.5, '#f4ecd0');
  },

  filing_cabinet: (x, y) => {
    box(x + 0.15, y + 0.15, x + 0.85, y + 0.85, 0, 26, STEEL);
    for (let i = 0; i < 3; i++) {
      faceL(x + 0.19, x + 0.81, y + 0.85, 2 + i * 8, 8 + i * 8, shade(STEEL, -22));
      faceL(x + 0.4, x + 0.6, y + 0.85, 5 + i * 8, 6.4 + i * 8, '#e8edf2');
    }
  },

  dispensing_counter: (x, y) => {
    box(x + 0.05, y + 0.2, x + 1.95, y + 0.8, 0, 14, '#cfe0d4');
    faceL(x + 0.12, x + 1.88, y + 0.8, 2, 12, '#b4cbbb');
    box(x, y + 0.12, x + 2, y + 0.88, 14, 16, '#7fa88f');
    faceL(x + 0.82, x + 1.18, y + 0.8, 4.5, 9.5, '#ffffff'); // cross plate
    faceL(x + 0.9, x + 1.1, y + 0.8, 6, 8, '#3fa65a');
    faceL(x + 0.97, x + 1.03, y + 0.8, 5, 9, '#3fa65a');
    nub(x + 0.35, y + 0.5, 16, 4, 7, '#e0a030'); // pill jars
    nub(x + 0.5, y + 0.45, 16, 4, 6, '#d9453f');
    nub(x + 1.5, y + 0.5, 16, 5, 5, '#4f8fd9');
    box(x + 1.1, y + 0.3, x + 1.35, y + 0.5, 16, 19, '#f4ecd0'); // paper stack
  },

  medicine_shelf: (x, y) => {
    box(x + 0.1, y + 0.2, x + 0.9, y + 0.8, 0, 30, '#5d8a73');
    faceL(x + 0.16, x + 0.84, y + 0.8, 2, 28, '#2e4a3c');
    const cols = ['#d9453f', '#4f8fd9', '#e0a030', '#9b6fd0', '#58b368'];
    for (let s = 0; s < 3; s++) {
      const z = 3 + s * 9;
      faceL(x + 0.16, x + 0.84, y + 0.8, z, z + 1.5, '#b9a487');
      for (let k = 0; k < 4; k++) {
        const tx = x + 0.24 + k * 0.17;
        nub(tx, y + 0.8, z + 1.5, 3, 4 + ((k + s) % 3), cols[(k + s * 2) % cols.length]);
      }
    }
  },

  ward_bed: (x, y, o) => {
    box(x + 0.1, y + 0.05, x + 0.9, y + 1.95, 0, 5, '#8a6a4a'); // frame
    box(x + 0.1, y + 0.02, x + 0.9, y + 0.1, 0, 15, '#6f4f33'); // head board
    box(x + 0.14, y + 0.1, x + 0.86, y + 1.9, 5, 8, '#f2f2f7'); // mattress
    box(x + 0.22, y + 0.14, x + 0.78, y + 0.5, 8, 11, '#ffffff'); // pillow
    if (!o.used) {
      box(x + 0.14, y + 0.85, x + 0.86, y + 1.9, 8, 9.5, '#4f8fd9'); // blanket
      faceL(x + 0.14, x + 0.86, y + 1.9, 8, 9.5, '#3c74b8');
    }
    box(x + 0.1, y + 1.9, x + 0.9, y + 1.97, 0, 9, '#6f4f33'); // foot board
  },

  nurse_station: (x, y) => {
    box(x + 0.1, y + 0.15, x + 0.9, y + 0.85, 0, 13, '#c98aa6');
    faceL(x + 0.16, x + 0.84, y + 0.85, 2, 11, '#a96d89');
    box(x + 0.05, y + 0.1, x + 0.95, y + 0.9, 13, 16, '#f0e0e8');
    box(x + 0.2, y + 0.25, x + 0.55, y + 0.34, 16, 24, '#2c3640');
    faceL(x + 0.23, x + 0.52, y + 0.34, 18, 23, '#8fd8ff');
    box(x + 0.62, y + 0.45, x + 0.8, y + 0.7, 16, 17, '#f4ecd0'); // clipboard
    nub(x + 0.3, y + 0.7, 16, 4, 3, RED); // phone
  },

  sofa: (x, y) => {
    box(x + 0.05, y + 0.05, x + 0.95, y + 0.3, 0, 18, '#a8402f'); // back
    box(x + 0.05, y + 0.28, x + 0.95, y + 0.95, 0, 8, '#c0503c'); // seat
    box(x + 0.15, y + 0.3, x + 0.85, y + 0.93, 8, 10, '#d9684f'); // cushion
    box(x + 0.0, y + 0.1, x + 0.12, y + 0.95, 0, 14, '#a8402f'); // arms
    box(x + 0.88, y + 0.1, x + 1.0, y + 0.95, 0, 14, '#a8402f');
  },

  coffee_table: (x, y) => {
    for (const [lx, ly] of [[0.2, 0.25], [0.72, 0.25], [0.2, 0.7], [0.72, 0.7]]) box(x + lx, y + ly, x + lx + 0.08, y + ly + 0.08, 0, 5, '#4a3320');
    box(x + 0.12, y + 0.18, x + 0.88, y + 0.82, 5, 8, '#8a5c34');
    box(x + 0.55, y + 0.4, x + 0.7, y + 0.55, 8, 11, '#ffffff'); // mug
    flat(x + 0.58, y + 0.43, x + 0.67, y + 0.52, 10.5, '#6b3f1f');
    box(x + 0.22, y + 0.35, x + 0.45, y + 0.6, 8, 9, '#4f8fd9'); // magazine
  },

  cubicle: (x, y, o) => {
    box(x, y, x + 1, y + 0.08, 0, 30, '#e8eef2'); // back wall
    box(x, y, x + 0.08, y + 1, 0, 30, '#dde6ec'); // side wall
    box(x + 0.3, y + 0.14, x + 0.7, y + 0.3, 8, 20, '#ffffff'); // cistern
    box(x + 0.3, y + 0.3, x + 0.7, y + 0.62, 0, 9, '#f7fafc'); // bowl
    flat(x + 0.36, y + 0.34, x + 0.64, y + 0.58, 9.1, '#bcd3e0');
    if (!o.used) cubicleDoor(x, y);
  },

  washbasin: (x, y) => {
    box(x + 0.15, y + 0.04, x + 0.85, y + 0.1, 15, 30, '#cfe6f2'); // mirror on the back wall
    box(x + 0.36, y + 0.3, x + 0.64, y + 0.6, 0, 9, '#e8eef2'); // pedestal
    box(x + 0.15, y + 0.15, x + 0.85, y + 0.75, 9, 14, '#ffffff'); // basin
    flat(x + 0.24, y + 0.22, x + 0.76, y + 0.68, 13.6, '#8fd0f0');
    box(x + 0.45, y + 0.14, x + 0.55, y + 0.22, 14, 20, '#b0bac2'); // tap
  },

  bench: (x, y) => {
    for (const [lx, ly] of [[0.14, 0.28], [0.8, 0.28], [0.14, 0.68], [0.8, 0.68]]) box(x + lx, y + ly, x + lx + 0.07, y + ly + 0.07, 0, 5, '#3f342a');
    box(x + 0.1, y + 0.24, x + 0.9, y + 0.76, 5, 8, '#7b8fa8'); // seat
    flat(x + 0.1, y + 0.5, x + 0.9, y + 0.52, 8, '#5d7189');
    box(x + 0.1, y + 0.22, x + 0.9, y + 0.29, 8, 17, '#6a7e96'); // back rest
  },

  plant: (x, y) => {
    box(x + 0.3, y + 0.3, x + 0.7, y + 0.7, 0, 9, '#b5653a'); // pot
    box(x + 0.26, y + 0.26, x + 0.74, y + 0.74, 8, 11, '#c9773f');
    flat(x + 0.32, y + 0.32, x + 0.68, y + 0.68, 11, '#4a3320');
    const greens = ['#2f7a3b', '#3f8f4a', '#58b368'];
    const blobs = [[0, 0, 15, 9], [-0.14, 0.06, 13, 7], [0.14, 0.04, 14, 7], [-0.06, -0.12, 19, 8], [0.08, 0.1, 21, 6], [0, -0.02, 25, 6]];
    for (let i = 0; i < blobs.length; i++) {
      const b = blobs[i];
      nub(x + 0.5 + b[0], y + 0.5 + b[1], b[2] - 4, b[3] + 2, b[3], greens[i % 3]);
    }
  },
};

/** The painter registry. To give a new furniture id its own sprite, add one entry to extraPainters in objects-extra.ts. */
const all: Record<string, Painter> = { ...painters, ...diagPainters, ...treatPainters, ...clinicPainters, ...miscPainters, ...decorPainters, ...extraPainters };

function fallback(x: number, y: number, o: Opts): void {
  const color = o.def?.color ?? '#b07a50';
  const hgt = o.def?.height ?? 14;
  if (o.def && !o.def.blocks && hgt <= 2) {
    flat(x + 0.06, y + 0.06, x + o.w - 0.06, y + o.h - 0.06, 0.6, color); // a flat floor piece
    return;
  }
  box(x + 0.1, y + 0.1, x + o.w - 0.1, y + o.h - 0.1, 0, hgt, color);
  // A darker front panel and an arrow on top, so the facing is readable for any unknown piece.
  faceL(x + 0.18, x + o.w - 0.18, y + o.h - 0.1, 1, Math.max(2, hgt - 2), shade(color, -30));
  const cx = x + o.w / 2;
  const ay = y + o.h - 0.5;
  const z = hgt + 0.2;
  const fill = shade(color, 60);
  quad(X(cx - 0.2, ay), Y(cx - 0.2, ay, z), X(cx + 0.2, ay), Y(cx + 0.2, ay, z), X(cx, ay + 0.3), Y(cx, ay + 0.3, z), X(cx, ay + 0.3), Y(cx, ay + 0.3, z), fill, false);
}

/**
 * Extra drawing while somebody works at an object: a drawer pulled out, lights blinking, water running. Drawn after the
 * object itself, in the same rotated frame. Cheap: a handful of calls, only while `anim` is set.
 */
function reactions(defId: string, x: number, y: number, o: Opts): void {
  const a = o.anim;
  if (a === '') return;
  const t = o.tick;
  if (a === 'rummage') {
    switch (defId) {
      case 'filing_cabinet':
        box(x + 0.2, y + 0.84, x + 0.8, y + 1.3, 10, 17, '#cdd5dc'); // the middle drawer, pulled right out
        flat(x + 0.26, y + 0.9, x + 0.74, y + 1.24, 17.1, '#4a5560');
        flat(x + 0.3, y + 0.94 + 0.04 * Math.sin(t * 0.5), x + 0.7, y + 1.2, 17.3, '#f4ecd0');
        break;
      case 'medicine_shelf':
      case 'tall_bookcase':
        box(x + 0.4, y + 0.8, x + 0.55, y + 1.12, 14, 19, '#e8d9a0'); // an item slid halfway out
        break;
      case 'supply_crate':
        box(x + 0.1, y + 0.1, x + 0.9, y + 0.4, 14, 16, '#c9ad7a'); // lid lifted at the back
        break;
      case 'specimen_fridge':
        box(x + 0.1, y + 0.9, x + 0.16, y + 1.45, 2, 30, '#eef3f5'); // the door swung open
        break;
      default:
        break;
    }
    return;
  }
  if (a === 'operate' || a === 'type') {
    const spots = blink(t, 6, 3) ? 1 : 0;
    nub(x + 0.3, y + 0.5, o.def?.height ?? 18, 3, 2, spots ? '#7fe08a' : '#2f6b3a');
    nub(x + 0.5, y + 0.5, o.def?.height ?? 18, 3, 2, blink(t, 9, 4, 3) ? '#ff9a3c' : '#7a4a1c');
    nub(x + 0.7, y + 0.5, o.def?.height ?? 18, 3, 2, blink(t, 5, 2, 1) ? '#8fd8ff' : '#3a5f78');
    return;
  }
  if ((a === 'wash' || a === 'scrub') && (defId === 'washbasin' || defId === 'scrub_sink')) {
    const h = o.def?.height ?? 16;
    seg(x + 0.5, y + 0.2, h + 4, x + 0.5, y + 0.4, h - 1, '#8fd0f0', 2); // the tap runs
    const k = (t >> 1) % 3;
    nub(x + 0.5, y + 0.4, h - 2 - k, 2, 2, '#cfeaf5');
    return;
  }
}

/**
 * Draw one object. Coordinates are in the world-screen space (the caller has set the camera transform).
 * (x, y) is the min corner of the rotated footprint; `rot` is quarter turns clockwise (see rot.ts).
 * `used` is true when someone is using it right now; `active` when its room has somebody inside;
 * `anim` is the AnimId of the person working at it right now ('' if none).
 */
export function drawObject(
  ctx: CanvasRenderingContext2D,
  defId: string,
  def: ObjectDef | undefined,
  x: number,
  y: number,
  used: boolean,
  active: boolean,
  tick: number,
  broken = false,
  rot = 0,
  anim = '',
): void {
  setCtx(ctx);
  shared.broken = broken;
  shared.used = used;
  shared.active = active;
  shared.tick = tick;
  shared.def = def;
  shared.w = def?.w ?? 1;
  shared.h = def?.h ?? 1;
  shared.rot = rot;
  shared.anim = anim;
  setXform(rot, x, y, shared.w, shared.h);
  (all[defId] ?? fallback)(x, y, shared);
  reactions(defId, x, y, shared);
  setXform(0, 0, 0, 1, 1);
}

/** Depth for the painter's sort: the front-most point of the footprint, nudged so users on adjacent tiles sort right. */
export function objectDepth(def: ObjectDef | undefined, x: number, y: number, rot = 0): number {
  const w = footW(def, rot);
  const h = footH(def, rot);
  if (def && !def.blocks && (def.id === 'rug' || def.height <= 2)) return x + y - 0.4; // flat on the floor: under everyone
  if (def && !def.blocks) return x + y + 0.9;
  return x + y + w + h - 1 - 0.01;
}

/** What a person does on an object: 0 nothing, 1 sits (patient), 2 lies, 3 staff sit when standing on it. */
export function seatKind(defId: string): 0 | 1 | 2 | 3 {
  if (defId === 'bench' || defId === 'sofa' || defId === 'patient_chair' || defId === 'stool') return 1;
  if (defId === 'ward_bed' || defId === 'exam_couch' || defId === 'analysis_couch') return 2;
  if (defId === 'therapist_chair' || defId === 'office_chair') return 3;
  return 0;
}

/** Chairs the renderer seats people on by tile, without the sim having to mark them as used. */
export function isLooseSeat(defId: string): boolean {
  return defId === 'patient_chair' || defId === 'stool' || defId === 'office_chair';
}
