import type { Person } from '../sim/types';
import { shade } from './iso';

/** Pixel-art people, drawn from rectangles. (x, y) is the point between the feet on the floor. */

const SHIRTS = ['#d9534f', '#4f8fd9', '#58b368', '#e0a030', '#9b6fd0', '#3fb5b0', '#e07fa8', '#8a8f98'];
const SKINS = ['#f6d3b3', '#e8b98f', '#c68e62', '#9a6642', '#6f4628'];
const HAIRS = ['#2b2118', '#5a3b20', '#a8702c', '#d8c070', '#8c8c8c', '#b5432e'];
const TROUSERS = ['#39465a', '#5b4a3a', '#2f5d50', '#4a4a4a'];
const HATS = ['#d9534f', '#4f8fd9', '#e0a030', '#58b368'];

export const POSE_STAND = 0;
export const POSE_SIT = 1;
export const POSE_LIE = 2;
/** Lying along the x axis (couches): the lying sprite mirrored. */
export const POSE_LIE_X = 3;
/** Handyman crouched over a machine, hammering away. */
export const POSE_WORK = 4;
/** Handyman sweeping with a broom. */
export const POSE_SWEEP = 5;
/** Patient at a drinks machine: back to the viewer (the machine is behind them), cup raised. */
export const POSE_DRINK = 6;
/** A doctor studying at a training desk: seated on a stool. */
export const POSE_STUDY = 7;
export type Pose = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const SPRITE_HEIGHT = 38;

/** Set by the renderer each frame: an outbreak is known about, so infected patients wear a germ icon. */
export const personFx = { epidemic: false };

// Animation state filled in by setAnim() for one person per call (module level: no allocation in the hot path).
const A = { custom: false, lean: 0, dip: 0, hdx: 0, hdy: 0, fx: 0, fy: 0, bx: 0, by: 0, prop: 0, mouth: false, dots: false, tap: false, bubbles: 0 };

const P_NONE = 0;
const P_PEN = 1;
const P_CLIP = 2;
const P_INSTR = 3;
const P_SYRINGE = 4;
const P_BOTTLE = 5;
const P_FLASK = 6;
const P_POINTER = 7;
const P_CUP = 8;
const P_FOAM = 9;
const P_WASH = 10;
const P_CROSS = 11;

/**
 * Fills A for an animation. Hand offsets are relative to the shoulder line centre (x) and the torso top (ty), in the frame where the
 * person faces screen-right; the caller mirrors the canvas for left-facing people. Standing and sitting keep the old pose.
 */
function resetAnim(): void {
  A.custom = false;
  A.lean = 0;
  A.dip = 0;
  A.hdx = 0;
  A.hdy = 0;
  A.prop = P_NONE;
  A.mouth = false;
  A.dots = false;
  A.tap = false;
}

function setAnim(a: string, seated: boolean, tick: number, id: number): void {
  A.custom = true;
  A.lean = 0;
  A.dip = 0;
  A.hdx = 0;
  A.hdy = 0;
  A.fx = 0;
  A.fy = 0;
  A.bx = 0;
  A.by = 0;
  A.prop = P_NONE;
  A.mouth = false;
  A.dots = false;
  A.tap = false;
  const t = tick + id * 3;
  const s1 = Math.sin(t * 0.5);
  const s2 = Math.sin(t * 0.25);
  switch (a) {
    case 'talk':
      A.hdy = (t >> 2) % 3 === 0 ? -1 : 0;
      A.mouth = (t >> 1) % 2 === 0;
      A.dots = true;
      A.fx = 8;
      A.fy = 5 + Math.round(s2 * 3);
      A.bx = -6;
      A.by = 8;
      break;
    case 'listen':
      A.hdx = (t >> 5) % 2;
      A.hdy = (t >> 3) % 9 === 0 ? 1 : 0;
      A.fx = 3;
      A.fy = 8;
      A.bx = -2;
      A.by = 8;
      break;
    case 'write':
      A.lean = 3;
      A.dip = 1;
      A.hdy = 2;
      A.hdx = 1;
      A.fx = 9 + Math.round(s1 * 1.5);
      A.fy = 9;
      A.bx = 8;
      A.by = 10;
      A.prop = P_PEN;
      break;
    case 'type':
      A.lean = 2;
      A.hdy = 1;
      A.fx = 9;
      A.fy = 8 + ((t >> 1) & 1);
      A.bx = 7;
      A.by = 8 + (((t >> 1) + 1) & 1);
      break;
    case 'read':
      A.lean = 1;
      A.hdy = 1;
      A.fx = 10;
      A.fy = 9;
      A.bx = 5;
      A.by = 9;
      A.prop = P_CLIP;
      break;
    case 'rummage':
      A.lean = 5;
      A.dip = 3;
      A.hdy = 3;
      A.fx = 13;
      A.fy = 6 + Math.round(s1 * 2);
      A.bx = 12;
      A.by = 11 - Math.round(s1 * 2);
      break;
    case 'examine':
      A.lean = 4;
      A.dip = 2;
      A.hdy = 3;
      A.hdx = 1;
      A.fx = 11;
      A.fy = 8;
      A.bx = 9;
      A.by = 11;
      A.prop = P_INSTR;
      break;
    case 'operate':
      A.lean = 2;
      A.hdy = 1;
      A.fx = 10;
      A.fy = 8 + ((t >> 2) & 1) * 2;
      A.bx = 8;
      A.by = 8 + (((t >> 2) + 1) & 1) * 2;
      break;
    case 'wash':
      A.lean = 3;
      A.dip = 1;
      A.hdy = 2;
      A.fx = 8 + Math.round(s1 * 2);
      A.fy = 10;
      A.bx = 6 + Math.round(s1 * 2);
      A.by = 10;
      A.prop = P_WASH;
      break;
    case 'scrub':
      A.lean = 3;
      A.hdy = 2;
      A.fx = 9;
      A.fy = 5 + Math.round(s1 * 2);
      A.bx = 8;
      A.by = 7 - Math.round(s1 * 2);
      A.prop = P_FOAM;
      break;
    case 'dispense':
      A.lean = 1;
      A.fx = 7 + Math.round((s2 + 1) * 3);
      A.fy = 6;
      A.bx = 5;
      A.by = 9;
      A.prop = P_BOTTLE;
      break;
    case 'mix':
      A.lean = 1;
      A.hdy = 1;
      A.fx = 9 + Math.round(s1);
      A.fy = 5;
      A.bx = 6;
      A.by = 8;
      A.prop = P_FLASK;
      break;
    case 'inject':
      A.lean = 3;
      A.hdy = 2;
      A.fx = 11;
      A.fy = 6;
      A.bx = 9;
      A.by = 9;
      A.prop = P_SYRINGE;
      break;
    case 'lecture':
      A.mouth = (t >> 1) % 2 === 0;
      A.dots = true;
      A.fx = 9;
      A.fy = -2 + Math.round(s2 * 2);
      A.bx = -6;
      A.by = 8;
      A.prop = P_POINTER;
      break;
    case 'rest': {
      const sip = t % 44 < 12;
      A.hdy = sip ? -1 : 0;
      A.fx = 6;
      A.fy = sip ? 1 : 9;
      A.bx = -5;
      A.by = 9;
      A.prop = P_CUP;
      break;
    }
    case 'wait':
      A.hdx = (t >> 4) % 2 === 0 ? 1 : 0;
      A.fx = 2;
      A.fy = 7;
      A.bx = -2;
      A.by = 7;
      A.prop = P_CROSS;
      A.tap = !seated && (t >> 2) % 2 === 0;
      break;
    default: // stand, sit and anything unknown: the old pose
      A.custom = false;
      break;
  }
}

/** A 2px thick limb from (x0, y0) to (x1, y1) in sleeve colour, with a hand at the end. */
function limb(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, sleeve: string, skin: string): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const n = Math.max(1, Math.round(Math.max(Math.abs(dx), Math.abs(dy)) / 2));
  ctx.fillStyle = sleeve;
  for (let i = 0; i < n; i++) ctx.fillRect(Math.round(x0 + (dx * i) / n), Math.round(y0 + (dy * i) / n), 2, 2);
  ctx.fillStyle = skin;
  ctx.fillRect(Math.round(x1), Math.round(y1), 2, 2);
}

/** What a person holds or does with their hands, drawn over the front hand (hx, hy). */
function drawProp(ctx: CanvasRenderingContext2D, prop: number, hx: number, hy: number, sh: number, ty: number, tick: number, id: number): void {
  const t = tick + id * 3;
  switch (prop) {
    case P_PEN:
      ctx.fillStyle = '#fdf7e6'; // the sheet on the desk
      ctx.fillRect(sh + 5, ty + 11, 10, 3);
      ctx.fillStyle = '#7b8fa8';
      ctx.fillRect(sh + 6, ty + 12, 5, 1);
      ctx.fillStyle = '#2b3a8a';
      ctx.fillRect(hx + 1, hy - 2, 1, 4);
      break;
    case P_INSTR: {
      ctx.fillStyle = '#c5ccd3';
      for (let i = 0; i < 6; i++) ctx.fillRect(hx + 2 + i, hy + 1 + (i >> 1), 1, 1);
      ctx.fillStyle = (t >> 2) % 2 === 0 ? '#ffffff' : '#8fd8ff';
      ctx.fillRect(hx + 8, hy + 4, 2, 2);
      break;
    }
    case P_SYRINGE: {
      const push = Math.round((Math.sin(t * 0.2) + 1) * 1.5);
      ctx.fillStyle = '#e8eef2';
      ctx.fillRect(hx + 1, hy - 1, 6, 3);
      ctx.fillStyle = '#58b368';
      ctx.fillRect(hx + 2 + push, hy, 3 - push > 0 ? 3 - push : 1, 1);
      ctx.fillStyle = '#8d99a6';
      ctx.fillRect(hx + 7, hy, 3, 1); // needle
      ctx.fillRect(hx - 1 - push + 3, hy - 1, 1, 3); // plunger flange
      break;
    }
    case P_BOTTLE:
      ctx.fillStyle = '#58b368';
      ctx.fillRect(hx, hy - 5, 3, 5);
      ctx.fillStyle = '#d9453f';
      ctx.fillRect(hx, hy - 6, 3, 1);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(hx + 1, hy - 3, 1, 2);
      break;
    case P_FLASK: {
      ctx.fillStyle = '#cfeaf5';
      ctx.fillRect(hx - 2, hy - 4, 6, 5);
      ctx.fillRect(hx - 1, hy - 8, 3, 4);
      ctx.fillStyle = (t >> 3) % 2 === 0 ? '#9b6fd0' : '#58b368';
      ctx.fillRect(hx - 2, hy - 2, 6, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(hx - 1 + ((t >> 1) % 3), hy - 9 - (t % 5), 1, 1);
      break;
    }
    case P_POINTER:
      ctx.fillStyle = '#d9b84a';
      for (let i = 0; i < 8; i++) ctx.fillRect(hx + i, hy - i, 1, 1);
      ctx.fillStyle = '#d9453f';
      ctx.fillRect(hx + 8, hy - 9, 2, 2);
      break;
    case P_CUP:
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(hx - 1, hy - 5, 4, 5);
      ctx.fillStyle = '#d9453f';
      ctx.fillRect(hx - 1, hy - 3, 4, 1);
      if ((t >> 2) % 2 === 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.7)'; // steam
        ctx.fillRect(hx, hy - 8, 1, 2);
      }
      break;
    case P_FOAM:
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(hx + 1 + ((t >> 1) % 4), hy - 3 - (t % 3), 2, 2);
      ctx.fillRect(hx - 2 + ((t >> 2) % 3), hy + 2, 2, 2);
      ctx.fillStyle = '#cfeaf5';
      ctx.fillRect(hx + 3, hy + 1 + ((t >> 1) % 2), 1, 1);
      break;
    case P_WASH:
      ctx.fillStyle = '#8fd0f0';
      ctx.fillRect(hx + 1, hy + 3 + ((t >> 1) % 3), 1, 2);
      ctx.fillRect(hx - 2, hy + 4 + (((t >> 1) + 1) % 3), 1, 2);
      break;
    case P_CROSS:
      ctx.fillStyle = '#8d99a6';
      ctx.fillRect(sh - 4, ty + 6, 8, 2);
      break;
    default:
      break;
  }
}

export function drawPerson(
  ctx: CanvasRenderingContext2D,
  p: Person,
  x: number,
  y: number,
  pose: Pose,
  moving: boolean,
  tick: number,
  selected: boolean,
  /** Facing code (0 = +x, 1 = +y, 2 = -x, 3 = -y) or -1 for the old front view. */
  facing = -1,
  /** AnimId of what the person is doing, '' for none. */
  anim = '',
  /** For lying people: where the head points on screen (0 up-right, 1 down-right, 2 down-left, 3 up-left), -1 = old default. */
  lieDir = -1,
): void {
  const phase = Math.sin(tick * 0.6 + p.id);
  const bob = moving ? Math.round(Math.abs(phase) * 2) : 0;
  const step = moving ? Math.round(phase * 2) : 0;
  x = Math.round(x);
  y = Math.round(y);

  const inspector = p.kind === 'patient' ? p.inspector : undefined;
  let skin = SKINS[(p.look >> 3) % SKINS.length];
  let hair = HAIRS[(p.look >> 6) % HAIRS.length];
  if (p.kind === 'patient' && p.contagious && !inspector) skin = SICK_SKIN[(p.look >> 3) % SICK_SKIN.length];

  let top: string;
  let legs: string;
  let hat: string | null = null;
  let hatKind = 0; // 1 beanie, 2 cap, 3 nurse cap
  let look = 0; // costume detail selector
  if (inspector) {
    // The visiting inspector: long charcoal coat, tall green hat with a gold band, monocle, clipboard.
    top = '#3b4252';
    legs = '#262b36';
    hat = '#2f5d50';
    hatKind = 4;
    look = 5;
    hair = '#b8bec6';
    skin = SKINS[0];
  } else if (p.kind === 'patient') {
    top = SHIRTS[p.look % SHIRTS.length];
    legs = TROUSERS[(p.look >> 9) % TROUSERS.length];
    const h = (p.look >> 12) % 6;
    if (h === 0) {
      hat = HATS[(p.look >> 15) % HATS.length];
      hatKind = 1;
    }
    look = (p.look >> 18) % 3 === 0 ? 1 : 0; // striped shirt
  } else {
    switch (p.role) {
      case 'doctor':
        top = '#f7f9fb';
        legs = '#3b4a5e';
        look = 2;
        break;
      case 'nurse':
        top = '#2fb3a6';
        legs = '#2a9488';
        hat = '#ffffff';
        hatKind = 3;
        break;
      case 'receptionist':
        top = '#8c3f6e';
        legs = '#2b2b3a';
        look = 3;
        break;
      default: // handyman
        top = '#e3b43c';
        legs = '#3a6ab5';
        hat = '#d9772b';
        hatKind = 2;
        look = 4;
        break;
    }
  }

  if (pose === POSE_LIE || pose === POSE_LIE_X) {
    const dir = lieDir >= 0 ? lieDir : pose === POSE_LIE_X ? 3 : 0;
    const breathe = (tick >> 4) % 2 === 0 ? 0 : -1;
    drawLying(ctx, x, y + breathe, top, skin, hair, p.kind === 'patient', dir === 0 || dir === 1 ? 1 : -1, dir === 0 || dir === 3 ? 1 : -1);
    if (selected) ring(ctx, x, y + 2, 18, 8);
    drawMarks(ctx, p, x, y - 22, tick);
    return;
  }

  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(x, y, 8, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  if (selected) ring(ctx, x, y, 11, 5.5);

  const away = pose === POSE_DRINK;
  const dirx = facing < 0 ? 0 : facing === 1 || facing === 2 ? -1 : 1; // which way the person looks on screen
  const back = away || facing >= 2; // turned away from the camera
  const mirror = dirx < 0;
  const seated = pose === POSE_SIT || pose === POSE_STUDY;
  const crouch = pose === POSE_WORK;
  if (anim !== '' && !moving && pose !== POSE_WORK && pose !== POSE_SWEEP && pose !== POSE_DRINK && pose !== POSE_STUDY) setAnim(anim, seated, tick, p.id);
  else resetAnim();
  const lean = A.custom ? A.lean : 0;
  const hc = x + lean + A.hdx; // head centre
  const sh = x + (lean >> 1); // centre of the shoulders

  if (mirror) {
    ctx.save();
    ctx.translate(x, 0);
    ctx.scale(-1, 1);
    ctx.translate(-x, 0);
  }

  let by = y - bob; // baseline of the body
  if (pose === POSE_STUDY) {
    ctx.fillStyle = '#121a20';
    ctx.fillRect(x - 9, y - 7, 13, 3);
    ctx.fillRect(x - 8, y - 4, 2, 4);
    ctx.fillRect(x + 1, y - 4, 2, 4);
    ctx.fillStyle = '#a8803f';
    ctx.fillRect(x - 8, y - 7, 11, 2);
  }

  if (crouch) {
    by = y - 5;
    ctx.fillStyle = legs;
    ctx.fillRect(x - 5, by - 3, 10, 4);
    ctx.fillStyle = shade(legs, -12);
    ctx.fillRect(x - 6, by + 1, 3, 4);
    ctx.fillRect(x + 3, by + 1, 3, 4);
    ctx.fillStyle = '#222';
    ctx.fillRect(x - 7, by + 4, 4, 1);
    ctx.fillRect(x + 3, by + 4, 4, 1);
  } else if (seated) {
    by = y - 7;
    // Thighs forward, shins down. Old (unfaced) people keep their legs to the left; faced people stretch them the way they look.
    const sg = dirx === 0 ? -1 : 1;
    const lx = (off: number, w: number): number => (sg > 0 ? x - off - w : x + off);
    ctx.fillStyle = legs;
    ctx.fillRect(lx(-7, 10), by - 3, 10, 4);
    ctx.fillStyle = shade(legs, -12);
    ctx.fillRect(lx(-8, 3), by + 1, 3, 6);
    ctx.fillRect(lx(-3, 3), by + 1, 3, 6);
    ctx.fillStyle = '#222';
    ctx.fillRect(lx(-9, 4), by + 6, 4, 2);
    ctx.fillRect(lx(-4, 4), by + 6, 4, 2);
  } else {
    const tapL = A.tap ? 1 : 0;
    ctx.fillStyle = legs;
    ctx.fillRect(x - 4, by - 9 + step / 2, 3, 9 - step / 2);
    ctx.fillRect(x + 1, by - 9 - step / 2 - tapL, 3, 9 + step / 2 + tapL);
    ctx.fillStyle = '#222';
    ctx.fillRect(x - 4, by - 1 + step / 2, 3, 1);
    ctx.fillRect(x + 1, by - 1 - step / 2 - tapL, 3, 1);
  }

  const ty = by - (seated || crouch ? 11 : 20) + (A.custom ? A.dip : 0); // torso top
  const th = 12;
  const handsBehind = back && A.custom; // turned away: the arms reach forward, hidden behind the body
  const sleeve = look === 2 ? '#f7f9fb' : look === 4 ? '#e3b43c' : top;
  if (handsBehind) {
    limb(ctx, sh + 4, ty + 2, sh + A.fx, ty + A.fy, sleeve, skin);
    limb(ctx, sh - 5, ty + 2, sh + A.bx, ty + A.by, sleeve, skin);
  }
  // Torso, leaning forward in three slices.
  ctx.fillStyle = top;
  ctx.fillRect(x - 5 + lean, ty, 10, 4);
  ctx.fillRect(x - 5 + (lean >> 1), ty + 4, 10, 4);
  ctx.fillRect(x - 5, ty + 8, 10, th - 8);
  ctx.fillStyle = shade(top, -25);
  ctx.fillRect(x - 5, ty + th - 2, 10, 2);

  if (look === 5) {
    // Coat tails to the knees, over the legs.
    ctx.fillStyle = top;
    ctx.fillRect(x - 6, ty + th, 12, 5);
    ctx.fillStyle = shade(top, -25);
    ctx.fillRect(x - 6, ty + th + 4, 12, 1);
    ctx.fillRect(x, ty + th - 1, 1, 6); // centre seam
  }

  const cx = sh; // costume details follow the lean
  if (back) {
    // Seen from behind: only what shows on a back.
    if (look === 4) {
      ctx.fillStyle = '#3a6ab5';
      ctx.fillRect(cx - 4, ty + 4, 8, th - 4);
    } else if (look === 2) {
      ctx.fillStyle = '#cfd8df';
      ctx.fillRect(cx, ty + 1, 1, th - 3); // coat seam
    } else if (look === 1) {
      ctx.fillStyle = shade(top, -35);
      for (let i = 2; i < th - 2; i += 4) ctx.fillRect(cx - 5, ty + i, 10, 1);
    }
  } else {
    switch (look) {
      case 5: // inspector: shirt front, red tie, gold buttons, green armband
        ctx.fillStyle = '#f4f4f0';
        ctx.fillRect(cx - 2, ty, 4, 6);
        ctx.fillStyle = '#d9453f';
        ctx.fillRect(cx, ty + 1, 1, 5);
        ctx.fillStyle = '#ffd24a';
        ctx.fillRect(cx - 3, ty + 7, 1, 1);
        ctx.fillRect(cx + 2, ty + 7, 1, 1);
        ctx.fillRect(cx - 3, ty + 10, 1, 1);
        ctx.fillRect(cx + 2, ty + 10, 1, 1);
        ctx.fillStyle = '#58b368';
        ctx.fillRect(cx - 5, ty + 5, 1, 3);
        break;
      case 1: // stripes
        ctx.fillStyle = shade(top, -35);
        for (let i = 2; i < th - 2; i += 4) ctx.fillRect(cx - 5, ty + i, 10, 1);
        break;
      case 2: // doctor: lapels, stethoscope
        ctx.fillStyle = '#6fa8dc';
        ctx.fillRect(cx - 1, ty + 1, 2, th - 3);
        ctx.fillStyle = '#cfd8df';
        ctx.fillRect(cx - 5, ty + 5, 1, th - 5);
        ctx.fillRect(cx + 4, ty + 5, 1, th - 5);
        ctx.fillStyle = '#2b3a46';
        ctx.fillRect(cx - 3, ty, 1, 5);
        ctx.fillRect(cx + 2, ty, 1, 5);
        ctx.fillRect(cx - 2, ty + 5, 4, 1);
        ctx.fillStyle = '#8d99a6';
        ctx.fillRect(cx - 3, ty + 6, 2, 2);
        break;
      case 3: // receptionist: blazer with white blouse
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(cx - 2, ty, 4, 7);
        ctx.fillStyle = shade(top, -30);
        ctx.fillRect(cx - 3, ty, 1, 7);
        ctx.fillRect(cx + 2, ty, 1, 7);
        ctx.fillStyle = '#ffd24a';
        ctx.fillRect(cx + 2, ty + 7, 2, 2); // name badge
        break;
      case 4: // handyman: overalls
        ctx.fillStyle = '#3a6ab5';
        ctx.fillRect(cx - 4, ty + 4, 8, th - 4);
        ctx.fillRect(cx - 4, ty, 1, 4);
        ctx.fillRect(cx + 3, ty, 1, 4);
        ctx.fillStyle = '#ffd24a';
        ctx.fillRect(cx - 4, ty + 4, 1, 1);
        ctx.fillRect(cx + 3, ty + 4, 1, 1);
        ctx.fillStyle = shade('#3a6ab5', 25);
        ctx.fillRect(cx - 2, ty + 6, 4, 3); // pocket
        break;
      default:
        break;
    }
  }

  // Arms.
  if (A.custom) {
    if (A.prop === P_CLIP) {
      const flip = (tick >> 5) % 2;
      ctx.fillStyle = '#121a20';
      ctx.fillRect(sh + 3, ty, 10, 13);
      ctx.fillStyle = '#a8703a';
      ctx.fillRect(sh + 4, ty + 1, 8, 11);
      ctx.fillStyle = '#fdf7e6';
      ctx.fillRect(sh + 5, ty + 3 + flip, 6, 8 - flip);
      ctx.fillStyle = '#8d99a6';
      ctx.fillRect(sh + 6, ty, 4, 3);
      ctx.fillStyle = '#7b8fa8';
      ctx.fillRect(sh + 6, ty + 5, 4, 1);
      ctx.fillRect(sh + 6, ty + 7, 3, 1);
    }
    if (!handsBehind) {
      limb(ctx, sh - 5, ty + 2, sh + A.bx, ty + A.by, sleeve, skin);
      limb(ctx, sh + 4, ty + 2, sh + A.fx, ty + A.fy, sleeve, skin);
    }
    if (A.prop !== P_NONE && A.prop !== P_CLIP) {
      if (back) ctx.globalAlpha = 0.75;
      drawProp(ctx, A.prop, sh + A.fx, ty + A.fy, sh, ty, tick, p.id);
      ctx.globalAlpha = 1;
    }
  } else if (crouch) {
    const up = (tick >> 2) % 2 === 0;
    ctx.fillStyle = sleeve;
    ctx.fillRect(x - 7, ty + 3, 2, 5);
    ctx.fillStyle = skin;
    ctx.fillRect(x - 7, ty + 8, 2, 2);
    ctx.fillStyle = sleeve;
    ctx.fillRect(x + 5, up ? ty - 1 : ty + 2, 2, 5);
    ctx.fillStyle = skin;
    ctx.fillRect(x + 5, up ? ty - 3 : ty + 7, 2, 2);
    ctx.fillStyle = '#c5ccd3'; // spanner
    if (up) {
      ctx.fillRect(x + 5, ty - 9, 2, 6);
      ctx.fillRect(x + 4, ty - 11, 4, 3);
      ctx.fillStyle = '#121a20';
      ctx.fillRect(x + 5, ty - 11, 2, 1);
    } else {
      ctx.fillRect(x + 7, ty + 8, 6, 2);
      ctx.fillRect(x + 12, ty + 7, 3, 4);
      ctx.fillStyle = '#121a20';
      ctx.fillRect(x + 14, ty + 8, 1, 2);
      ctx.fillStyle = '#ffe27a'; // spark
      ctx.fillRect(x + 15, ty + 6, 1, 1);
      ctx.fillRect(x + 16, ty + 10, 1, 1);
    }
  } else {
    const a = moving && !seated ? step : 0;
    ctx.fillStyle = sleeve;
    ctx.fillRect(x - 7, ty + 1 + (a > 0 ? 1 : 0), 2, 6);
    ctx.fillStyle = skin;
    ctx.fillRect(x - 7, ty + 7 + (a > 0 ? 1 : 0), 2, 2);
    if (away) {
      // Right arm bent up to the mouth with a paper cup.
      const lift = (tick >> 3) % 2;
      ctx.fillStyle = sleeve;
      ctx.fillRect(x + 5, ty + 1, 2, 4);
      ctx.fillRect(x + 6, ty - 3 - lift, 2, 5);
      ctx.fillStyle = skin;
      ctx.fillRect(x + 6, ty - 4 - lift, 2, 2);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + 5, ty - 9 - lift, 4, 5);
      ctx.fillStyle = '#d9453f';
      ctx.fillRect(x + 5, ty - 7 - lift, 4, 1);
    } else {
      ctx.fillStyle = sleeve;
      ctx.fillRect(x + 5, ty + 1 + (a < 0 ? 1 : 0), 2, 6);
      ctx.fillStyle = skin;
      ctx.fillRect(x + 5, ty + 7 + (a < 0 ? 1 : 0), 2, 2);
    }
  }

  if (inspector) {
    const scribble = inspector.look > 0 && !inspector.done;
    const cy0 = ty + 3 - (scribble ? 2 : 0);
    ctx.fillStyle = '#121a20';
    ctx.fillRect(x + 3, cy0 - 1, 10, 13);
    ctx.fillStyle = '#a8703a';
    ctx.fillRect(x + 4, cy0, 8, 11);
    ctx.fillStyle = '#fdf7e6';
    ctx.fillRect(x + 5, cy0 + 2, 6, 8);
    ctx.fillStyle = '#8d99a6';
    ctx.fillRect(x + 6, cy0 - 2, 4, 3);
    ctx.fillStyle = '#7b8fa8';
    ctx.fillRect(x + 6, cy0 + 4, 4, 1);
    ctx.fillRect(x + 6, cy0 + 6, 3, 1);
    ctx.fillStyle = '#58b368';
    ctx.fillRect(x + 6, cy0 + 8, 1, 1);
    ctx.fillRect(x + 7, cy0 + 9, 1, 1);
    ctx.fillStyle = skin;
    ctx.fillRect(x + 3, cy0 + 8, 2, 2);
    if (scribble) {
      ctx.fillStyle = '#ffd24a';
      ctx.fillRect(x + 8 + ((tick >> 2) % 3), cy0 + 5, 2, 1);
      ctx.fillRect(x + 10 + ((tick >> 2) % 3), cy0 + 4, 1, 1);
    }
  }

  if (pose === POSE_SWEEP) {
    const sw = Math.round(Math.sin(tick * 0.5 + p.id) * 3);
    const hx0 = x + 6;
    const hy0 = ty + 8;
    const hx1 = x + 11 + sw * 2;
    const hy1 = y - 3;
    ctx.fillStyle = '#8a5a34';
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      ctx.fillRect(Math.round(hx0 + (hx1 - hx0) * t), Math.round(hy0 + (hy1 - hy0) * t), 1, 2);
    }
    ctx.fillStyle = '#d9b84a'; // bristles
    ctx.fillRect(hx1 - 3, y - 3, 7, 3);
    ctx.fillStyle = '#a8842a';
    ctx.fillRect(hx1 - 3, y - 3, 7, 1);
    if (((tick >> 1) + p.id) % 3 === 0) {
      ctx.fillStyle = 'rgba(200,190,170,0.7)'; // dust
      ctx.fillRect(hx1 + (sw > 0 ? -5 : 5), y - 5, 2, 2);
    }
  }

  // Head.
  const hy = ty - 8 + A.hdy;
  ctx.fillStyle = skin;
  ctx.fillRect(hc - 4, hy, 8, 8);
  if (back) {
    ctx.fillStyle = hair; // back of the head
    ctx.fillRect(hc - 4, hy - 1, 8, 9);
  } else {
    const ex = dirx; // eyes slide towards the side the person looks at
    ctx.fillStyle = '#2b2118';
    ctx.fillRect(hc - 3 + ex, hy + 4, 1, 2);
    ctx.fillRect(hc + 1 + ex, hy + 4, 1, 2);
    if (A.custom && A.mouth) {
      ctx.fillStyle = '#7a2f2f';
      ctx.fillRect(hc - 1 + ex, hy + 6, 2, 1);
    }
  }

  if (inspector && !back) {
    ctx.fillStyle = '#8c929a';
    ctx.fillRect(hc - 3, hy + 6, 6, 1); // moustache
    ctx.fillStyle = '#ffd24a';
    ctx.fillRect(hc + 1, hy + 3, 3, 1); // monocle ring
    ctx.fillRect(hc + 1, hy + 5, 3, 1);
    ctx.fillRect(hc + 1, hy + 3, 1, 3);
    ctx.fillRect(hc + 3, hy + 3, 1, 3);
    ctx.fillRect(hc + 4, hy + 6, 1, 4); // chain
  }

  // Hair and hats.
  if (hatKind === 4) {
    ctx.fillStyle = hair;
    ctx.fillRect(hc - 5, hy + 1, 1, 4);
    ctx.fillRect(hc + 4, hy + 1, 1, 4);
    ctx.fillStyle = '#1f4a40';
    ctx.fillRect(hc - 6, hy - 1, 12, 2); // brim
    ctx.fillStyle = hat!;
    ctx.fillRect(hc - 4, hy - 10, 8, 9); // tall crown
    ctx.fillStyle = '#3f7d68';
    ctx.fillRect(hc - 4, hy - 10, 8, 1);
    ctx.fillRect(hc - 4, hy - 10, 1, 9);
    ctx.fillStyle = '#ffd24a';
    ctx.fillRect(hc - 4, hy - 4, 8, 2); // band
    ctx.fillStyle = '#d9453f';
    ctx.fillRect(hc + 4, hy - 9, 1, 6); // tassel
    ctx.fillRect(hc + 4, hy - 3, 2, 2);
  } else if (hatKind === 3) {
    ctx.fillStyle = hair;
    ctx.fillRect(hc - 5, hy + 1, 1, 5);
    ctx.fillRect(hc + 4, hy + 1, 1, 5);
    ctx.fillStyle = hat!;
    ctx.fillRect(hc - 5, hy - 3, 10, 4);
    ctx.fillStyle = '#d9453f';
    ctx.fillRect(hc - 1, hy - 2, 2, 2);
  } else if (hatKind === 2) {
    ctx.fillStyle = hat!;
    ctx.fillRect(hc - 5, hy - 2, 10, 4);
    if (!back) ctx.fillRect(hc - 6, hy + 1, 7, 2); // brim toward the viewer
    ctx.fillStyle = hair;
    ctx.fillRect(hc + 4, hy + 2, 1, 3);
  } else if (hatKind === 1) {
    ctx.fillStyle = hat!;
    ctx.fillRect(hc - 5, hy - 2, 10, 4);
    ctx.fillRect(hc - 4, hy - 4, 8, 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(hc - 1, hy - 5, 2, 2);
  } else {
    ctx.fillStyle = hair;
    ctx.fillRect(hc - 4, hy - 2, 8, 3);
    ctx.fillRect(hc - 5, hy - 1, 1, 4);
    ctx.fillRect(hc + 4, hy - 1, 1, 4);
    if (p.kind === 'staff' && p.role === 'receptionist') {
      ctx.fillRect(hc - 5, hy + 3, 1, 5); // longer hair
      ctx.fillStyle = '#2b2b3a';
      ctx.fillRect(hc - 5, hy + 3, 2, 1); // headset
      ctx.fillRect(hc - 6, hy + 3, 1, 3);
    }
  }

  if (mirror) ctx.restore();

  const headTop = hy - (hatKind === 4 ? 12 : hatKind ? 6 : 4);
  drawMarks(ctx, p, x, headTop, tick);
  const shown = drawIndicator(ctx, p, x, headTop, tick);
  if (A.custom && A.dots && !shown) drawTalkDots(ctx, x + (dirx < 0 ? -14 : 8) + (dirx < 0 ? -lean : lean), headTop + 6, tick + p.id);
}

/** Three dots over a talking head, lighting up one after the other. */
function drawTalkDots(ctx: CanvasRenderingContext2D, x: number, y: number, tick: number): void {
  const n = ((tick >> 3) % 4) + 0;
  ctx.fillStyle = '#121a20';
  ctx.fillRect(x - 1, y - 2, 14, 7);
  ctx.fillStyle = '#fdf7e6';
  ctx.fillRect(x, y - 1, 12, 5);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < n ? '#2b2118' : '#c4bca8';
    ctx.fillRect(x + 2 + i * 3, y + 1, 2, 2);
  }
}

/** Skin tones with a sickly green cast, for patients carrying the outbreak strain. */
const SICK_SKIN = ['#c8dc9a', '#b4d080', '#98bc66', '#82a860', '#6a9050'];

/**
 * Status marks over a patient's head: a green cloud of germs (contagious), a tick (vaccinated) and a flashing red siren (emergency).
 * `headTop` is the y of the top of the head or hat.
 */
function drawMarks(ctx: CanvasRenderingContext2D, p: Person, x: number, headTop: number, tick: number): void {
  if (p.kind !== 'patient' || p.inspector) return;
  if (p.contagious) {
    ctx.fillStyle = 'rgba(140,210,60,0.22)';
    ctx.beginPath();
    ctx.ellipse(x, headTop + 18, 13, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 6; i++) {
      const a = tick * 0.07 + i * 1.05 + p.id;
      const px = Math.round(x + Math.cos(a) * 11);
      const py = Math.round(headTop + 13 + Math.sin(a * 1.3) * 12);
      const sz = 3 + (i % 3);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(150,220,70,0.75)' : 'rgba(205,240,120,0.7)';
      ctx.fillRect(px - (sz >> 1), py - (sz >> 1), sz, sz);
    }
  }
  if (p.vaccinated) {
    const bx = x + 6;
    const by = headTop + 2;
    ctx.fillStyle = '#121a20';
    ctx.fillRect(bx - 1, by - 1, 9, 9);
    ctx.fillStyle = '#58b368';
    ctx.fillRect(bx, by, 7, 7);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(bx + 1, by + 3, 1, 2);
    ctx.fillRect(bx + 2, by + 4, 1, 2);
    ctx.fillRect(bx + 3, by + 3, 1, 1);
    ctx.fillRect(bx + 4, by + 2, 1, 1);
    ctx.fillRect(bx + 5, by + 1, 1, 1);
  }
  if (p.emergency && p.state !== 'leaving') {
    const iconOn = patientIcon(p) !== 0;
    const sy = headTop - (iconOn ? 28 : 12);
    const on = (tick >> 2) % 2 === 0;
    ctx.fillStyle = '#121a20';
    ctx.fillRect(x - 5, sy - 1, 10, 9);
    ctx.fillStyle = '#4a5560';
    ctx.fillRect(x - 4, sy + 5, 8, 2);
    ctx.fillStyle = on ? '#ff4a3f' : '#a82a25';
    ctx.fillRect(x - 3, sy, 6, 5);
    ctx.fillStyle = on ? '#ffd0c8' : '#d9453f';
    ctx.fillRect(x - 2, sy + 1, 2, 2);
    if (on) {
      ctx.fillStyle = '#ffe27a';
      ctx.fillRect(x - 8, sy + 1, 2, 1);
      ctx.fillRect(x + 6, sy + 1, 2, 1);
      ctx.fillRect(x - 1, sy - 4, 2, 2);
      ctx.fillRect(x - 7, sy - 2, 1, 1);
      ctx.fillRect(x + 6, sy - 2, 1, 1);
    }
  }
}

function ring(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number): void {
  ctx.strokeStyle = '#ffe27a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();
}

/**
 * Lying on a bed or couch. (cx, cy) is the centre of the bed on the floor. hsx / hv say where the head is on screen:
 * horizontally right (1) or left (-1), vertically up (1) or down (-1). The body runs from the head to the feet along a diagonal.
 */
function drawLying(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  top: string,
  skin: string,
  hair: string,
  patient: boolean,
  hsx: number,
  hv: number,
): void {
  const mx = cx; // body centre
  const my = cy - 11; // mattress surface
  const hx = mx + 10 * hsx;
  const hy = my - 5 * hv;
  // Torso and legs: a diagonal run of blocks from head to feet.
  for (let s = 0; s < 30; s += 3) {
    const bx = hx - hsx * (1 + s) - 3;
    const bY = hy + 3 + hv * (4 + (s >> 1)) - 3;
    ctx.fillStyle = s < 9 ? (patient ? '#e8eef2' : top) : '#4f8fd9'; // gown, then blanket
    ctx.fillRect(bx, bY, 6, 6);
    if (s >= 9) {
      ctx.fillStyle = '#3c74b8';
      ctx.fillRect(bx, bY + 5, 6, 1);
    }
  }
  const hcx = hx + hsx;
  ctx.fillStyle = skin;
  ctx.fillRect(hcx - 4, hy - 1, 8, 8);
  ctx.fillStyle = hair;
  ctx.fillRect(hcx - 4, hy - 2, 8, 3);
  ctx.fillStyle = '#2b2118';
  ctx.fillRect(hcx - 2, hy + 3, 1, 2);
  ctx.fillRect(hcx + 1, hy + 3, 1, 2);
}

const ICON_HEALTH = 1;
const ICON_SAD = 2;
const ICON_QUEUE = 3;
const ICON_THIRST = 4;
const ICON_BLADDER = 5;
const ICON_COLD = 6;
const ICON_HOT = 7;
const ICON_GERM = 8;
const ICON_SYRINGE = 9;

/** At most one overhead icon, by priority: health, then happiness, then needs. 0 = none. */
export function patientIcon(p: Person): number {
  if (p.kind !== 'patient' || p.inspector) return 0;
  if (personFx.epidemic && p.contagious) return ICON_GERM;
  if (p.health < 0.3) return ICON_HEALTH;
  if (p.happiness < 0.3) return ICON_SAD;
  if ((p.state === 'queueing' || p.state === 'atReception') && p.happiness < 0.55) return ICON_QUEUE;
  if (p.errand || p.state === 'inRoom' || p.state === 'leaving') return 0;
  let best = 0;
  let sev = 0;
  if (p.thirst > 0.8 && (p.thirst - 0.8) / 0.2 > sev) {
    sev = (p.thirst - 0.8) / 0.2;
    best = ICON_THIRST;
  }
  if (p.bladder > 0.8 && (p.bladder - 0.8) / 0.2 > sev) {
    sev = (p.bladder - 0.8) / 0.2;
    best = ICON_BLADDER;
  }
  if (p.warmth < 0.33 && (0.33 - p.warmth) / 0.33 > sev) {
    sev = (0.33 - p.warmth) / 0.33;
    best = ICON_COLD;
  }
  if (p.warmth > 0.8 && (p.warmth - 0.8) / 0.2 > sev) {
    best = ICON_HOT;
  }
  return best;
}

/** Draws the overhead icon (if any). Returns true if something was drawn. */
function drawIndicator(ctx: CanvasRenderingContext2D, p: Person, x: number, headTop: number, tick: number): boolean {
  if (p.kind === 'staff') {
    if (p.vaccinate) {
      bubble(ctx, x, headTop, tick, ICON_SYRINGE);
      return true;
    }
    if (p.state === 'resting') {
      ctx.font = 'bold 10px ui-monospace, Menlo, monospace';
      ctx.fillStyle = '#e8f4ff';
      ctx.strokeStyle = '#121a20';
      ctx.lineWidth = 2;
      const n = 1 + ((tick >> 3) % 3);
      const s = 'zzz'.slice(0, n);
      ctx.strokeText(s, x + 5, headTop - 2 - n * 2);
      ctx.fillText(s, x + 5, headTop - 2 - n * 2);
      return true;
    }
    return false;
  }
  const icon = patientIcon(p);
  if (icon === 0) return false;
  bubble(ctx, x, headTop, tick, icon);
  return true;
}

/** A speech bubble over a head with one of the ICON_ pictures in it. */
function bubble(ctx: CanvasRenderingContext2D, x: number, headTop: number, tick: number, icon: number): void {
  const bob = (tick >> 2) % 2;
  const bx = x - 6;
  const by = headTop - 15 - bob;
  ctx.fillStyle = '#121a20';
  ctx.fillRect(bx - 1, by - 1, 14, 14);
  ctx.fillRect(x - 1, by + 13, 3, 2);
  ctx.fillStyle = '#fdf7e6';
  ctx.fillRect(bx, by, 12, 12);
  ctx.fillRect(x - 1, by + 12, 2, 2);
  switch (icon) {
    case ICON_HEALTH:
      ctx.fillStyle = (tick >> 3) % 2 === 0 ? '#e0453f' : '#a82a25';
      ctx.fillRect(bx + 5, by + 2, 2, 8);
      ctx.fillRect(bx + 2, by + 5, 8, 2);
      break;
    case ICON_SAD:
      ctx.fillStyle = '#e0a030';
      ctx.fillRect(bx + 2, by + 2, 8, 8);
      ctx.fillStyle = '#121a20';
      ctx.fillRect(bx + 4, by + 4, 1, 2);
      ctx.fillRect(bx + 7, by + 4, 1, 2);
      ctx.fillRect(bx + 4, by + 8, 4, 1);
      ctx.fillRect(bx + 3, by + 9, 1, 1);
      ctx.fillRect(bx + 8, by + 9, 1, 1);
      break;
    case ICON_QUEUE:
      ctx.fillStyle = '#c9803a';
      ctx.fillRect(bx + 4, by + 2, 4, 2);
      ctx.fillRect(bx + 7, by + 3, 2, 3);
      ctx.fillRect(bx + 5, by + 6, 2, 1);
      ctx.fillRect(bx + 5, by + 8, 2, 2);
      break;
    case ICON_THIRST: // droplet
      ctx.fillStyle = '#3f8fe0';
      ctx.fillRect(bx + 5, by + 1, 2, 2);
      ctx.fillRect(bx + 4, by + 3, 4, 2);
      ctx.fillRect(bx + 3, by + 5, 6, 4);
      ctx.fillRect(bx + 4, by + 9, 4, 1);
      ctx.fillStyle = '#bfe6ff';
      ctx.fillRect(bx + 4, by + 6, 1, 2);
      break;
    case ICON_BLADDER: // a little figure, legs crossed
      ctx.fillStyle = '#4f8fd9';
      ctx.fillRect(bx + 5, by + 1, 2, 2);
      ctx.fillRect(bx + 4, by + 3, 4, 3);
      ctx.fillStyle = (tick >> 2) % 2 === 0 ? '#e0453f' : '#3a4d5c';
      ctx.fillRect(bx + 4, by + 6, 1, 1);
      ctx.fillRect(bx + 7, by + 6, 1, 1);
      ctx.fillRect(bx + 5, by + 7, 2, 1);
      ctx.fillRect(bx + 4, by + 8, 1, 1);
      ctx.fillRect(bx + 7, by + 8, 1, 1);
      ctx.fillRect(bx + 3, by + 9, 1, 1);
      ctx.fillRect(bx + 8, by + 9, 1, 1);
      break;
    case ICON_COLD: // snowflake
      ctx.fillStyle = '#4fb8e8';
      ctx.fillRect(bx + 5, by + 1, 2, 10);
      ctx.fillRect(bx + 1, by + 5, 10, 2);
      ctx.fillRect(bx + 2, by + 2, 2, 2);
      ctx.fillRect(bx + 8, by + 2, 2, 2);
      ctx.fillRect(bx + 2, by + 8, 2, 2);
      ctx.fillRect(bx + 8, by + 8, 2, 2);
      break;
    case ICON_GERM: // a round green germ with spikes
      ctx.fillStyle = '#4f8f2a';
      ctx.fillRect(bx + 5, by + 1, 2, 2);
      ctx.fillRect(bx + 5, by + 9, 2, 2);
      ctx.fillRect(bx + 1, by + 5, 2, 2);
      ctx.fillRect(bx + 9, by + 5, 2, 2);
      ctx.fillRect(bx + 2, by + 2, 1, 1);
      ctx.fillRect(bx + 9, by + 2, 1, 1);
      ctx.fillRect(bx + 2, by + 9, 1, 1);
      ctx.fillRect(bx + 9, by + 9, 1, 1);
      ctx.fillStyle = (tick >> 3) % 2 === 0 ? '#8fd05a' : '#b4e47a';
      ctx.fillRect(bx + 3, by + 3, 6, 6);
      ctx.fillStyle = '#121a20';
      ctx.fillRect(bx + 4, by + 5, 1, 2);
      ctx.fillRect(bx + 7, by + 5, 1, 2);
      ctx.fillRect(bx + 5, by + 8, 2, 1);
      break;
    case ICON_SYRINGE:
      ctx.fillStyle = '#8d99a6';
      ctx.fillRect(bx + 1, by + 5, 3, 1); // needle
      ctx.fillStyle = '#121a20';
      ctx.fillRect(bx + 3, by + 3, 6, 5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(bx + 4, by + 4, 4, 3);
      ctx.fillStyle = '#58b368';
      ctx.fillRect(bx + 4, by + 5, 3, 1);
      ctx.fillStyle = '#8d99a6';
      ctx.fillRect(bx + 9, by + 5, 2, 1); // plunger
      ctx.fillRect(bx + 10, by + 3, 1, 5);
      break;
    default: // thermometer
      ctx.fillStyle = '#9aa3ab';
      ctx.fillRect(bx + 5, by + 1, 2, 7);
      ctx.fillStyle = '#e0302a';
      ctx.fillRect(bx + 5, by + 4, 2, 4);
      ctx.fillRect(bx + 4, by + 7, 4, 4);
      ctx.fillRect(bx + 3, by + 8, 6, 2);
      ctx.fillRect(bx + 8, by + 2, 2, 1);
      ctx.fillRect(bx + 8, by + 4, 2, 1);
      break;
  }
}
