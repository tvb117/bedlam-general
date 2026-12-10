import type { ObjectDef } from '../content/types';
import { shade, tri } from './iso';

/**
 * Drawing kit shared by the furniture painters (objects*.ts). Everything is built from boxes and flat faces in
 * tile units (x along the screen's down-right axis, y along down-left) with heights in pixels. Pieces face +y.
 */

export let c!: CanvasRenderingContext2D;

export function setCtx(ctx: CanvasRenderingContext2D): void {
  c = ctx;
}

export const EDGE = 'rgba(20,14,10,0.32)';

/**
 * Rotation transform of the piece being drawn. Painters are written for rot 0 (facing +y) in local tile coordinates; setXform
 * maps every point they emit into world tiles for the real rotation (see rot.ts for the convention). (ox, oy) is the min corner of
 * the rotated footprint, (w, h) the UNROTATED footprint size.
 */
let R = 0;
let OX = 0;
let OY = 0;
let LW = 1;
let LH = 1;

export function setXform(rot: number, ox: number, oy: number, w: number, h: number): void {
  R = rot & 3;
  OX = ox;
  OY = oy;
  LW = w;
  LH = h;
}

function wx(x: number, y: number): number {
  switch (R) {
    case 1:
      return OX + LH - (y - OY);
    case 2:
      return OX + LW - (x - OX);
    case 3:
      return OX + (y - OY);
    default:
      return x;
  }
}

function wy(x: number, y: number): number {
  switch (R) {
    case 1:
      return OY + (x - OX);
    case 2:
      return OY + LH - (y - OY);
    case 3:
      return OY + LW - (x - OX);
    default:
      return y;
  }
}

export const X = (x: number, y: number): number => Math.round((wx(x, y) - wy(x, y)) * 32);
export const Y = (x: number, y: number, z: number): number => Math.round((wx(x, y) + wy(x, y)) * 16 - z);
/** Current rotation of the piece being drawn (0..3). */
export const rotNow = (): number => R;

export function quad(
  ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number,
  fill: string, edge: boolean,
): void {
  c.fillStyle = fill;
  c.beginPath();
  c.moveTo(ax, ay);
  c.lineTo(bx, by);
  c.lineTo(cx, cy);
  c.lineTo(dx, dy);
  c.closePath();
  c.fill();
  if (edge) {
    c.strokeStyle = EDGE;
    c.lineWidth = 1;
    c.stroke();
  }
}

/** Projection without the rotation transform (world tiles straight to screen). */
function RX(x: number, y: number): number {
  return Math.round((x - y) * 32);
}
function RY(x: number, y: number, z: number): number {
  return Math.round((x + y) * 16 - z);
}

/** Axis-aligned box from (x0,y0,z0) to (x1,y1,z1) in local coordinates. Faces are lit by their WORLD side, so rotation keeps the shading. */
export function box(x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, base: string): void {
  let ax = x0;
  let ay = y0;
  let bx = x1;
  let by = y1;
  if (R !== 0) {
    const p = wx(x0, y0);
    const q = wy(x0, y0);
    const r = wx(x1, y1);
    const s = wy(x1, y1);
    ax = Math.min(p, r);
    bx = Math.max(p, r);
    ay = Math.min(q, s);
    by = Math.max(q, s);
  }
  const t = tri(base);
  quad(RX(ax, by), RY(ax, by, z0), RX(bx, by), RY(bx, by, z0), RX(bx, by), RY(bx, by, z1), RX(ax, by), RY(ax, by, z1), t.left, true);
  quad(RX(bx, ay), RY(bx, ay, z0), RX(bx, by), RY(bx, by, z0), RX(bx, by), RY(bx, by, z1), RX(bx, ay), RY(bx, ay, z1), t.right, true);
  quad(RX(ax, ay), RY(ax, ay, z1), RX(bx, ay), RY(bx, ay, z1), RX(bx, by), RY(bx, by, z1), RX(ax, by), RY(ax, by, z1), t.top, true);
}

/** Flat rectangle on the plane y = y (the left-facing side). */
export function faceL(x0: number, x1: number, y: number, z0: number, z1: number, fill: string): void {
  if (R === 1 || R === 2) return; // its normal (local +y) points away from the camera
  quad(X(x0, y), Y(x0, y, z0), X(x1, y), Y(x1, y, z0), X(x1, y), Y(x1, y, z1), X(x0, y), Y(x0, y, z1), fill, false);
}

/** Flat rectangle on the plane x = x (the right-facing side). */
export function faceR(x: number, y0: number, y1: number, z0: number, z1: number, fill: string): void {
  if (R === 2 || R === 3) return; // its normal (local +x) points away from the camera
  quad(X(x, y0), Y(x, y0, z0), X(x, y1), Y(x, y1, z0), X(x, y1), Y(x, y1, z1), X(x, y0), Y(x, y0, z1), fill, false);
}

/** Flat rectangle on the horizontal plane z. */
export function flat(x0: number, y0: number, x1: number, y1: number, z: number, fill: string): void {
  quad(X(x0, y0), Y(x0, y0, z), X(x1, y0), Y(x1, y0, z), X(x1, y1), Y(x1, y1, z), X(x0, y1), Y(x0, y1, z), fill, false);
}

/** A small upright pixel block (bottle, bulb) standing at a tile position. */
export function nub(x: number, y: number, z: number, w: number, h: number, fill: string): void {
  c.fillStyle = fill;
  c.fillRect(X(x, y) - (w >> 1), Y(x, y, z) - h, w, h);
}

/** Straight line between two points in tile/height space. */
export function seg(
  x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, stroke: string, width = 1,
): void {
  c.strokeStyle = stroke;
  c.lineWidth = width;
  c.beginPath();
  c.moveTo(X(x0, y0), Y(x0, y0, z0));
  c.lineTo(X(x1, y1), Y(x1, y1, z1));
  c.stroke();
}

function fillPoly(pts: number[], fill: string, stroke?: string): void {
  c.fillStyle = fill;
  c.beginPath();
  c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.closePath();
  c.fill();
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = 1;
    c.stroke();
  }
}

const SEGS = 18;

/** Ellipse on the left-facing plane y = y, centred at (xc, zc) with radii rx (tiles) and rz (pixels). */
export function circL(xc: number, y: number, zc: number, rx: number, rz: number, fill: string, stroke?: string): void {
  if (R === 1 || R === 2) return;
  const pts: number[] = [];
  for (let i = 0; i < SEGS; i++) {
    const a = (i / SEGS) * Math.PI * 2;
    pts.push(X(xc + Math.cos(a) * rx, y), Y(xc + Math.cos(a) * rx, y, zc + Math.sin(a) * rz));
  }
  fillPoly(pts, fill, stroke);
}

/** Ellipse on the right-facing plane x = x, centred at (yc, zc). */
export function circR(x: number, yc: number, zc: number, ry: number, rz: number, fill: string, stroke?: string): void {
  if (R === 2 || R === 3) return;
  const pts: number[] = [];
  for (let i = 0; i < SEGS; i++) {
    const a = (i / SEGS) * Math.PI * 2;
    pts.push(X(x, yc + Math.cos(a) * ry), Y(x, yc + Math.cos(a) * ry, zc + Math.sin(a) * rz));
  }
  fillPoly(pts, fill, stroke);
}

/** Horizontal ellipse (a round footprint) at height z. */
export function discH(xc: number, yc: number, z: number, rx: number, ry: number, fill: string, stroke?: string): void {
  const pts: number[] = [];
  for (let i = 0; i < SEGS; i++) {
    const a = (i / SEGS) * Math.PI * 2;
    pts.push(X(xc + Math.cos(a) * rx, yc + Math.sin(a) * ry), Y(xc + Math.cos(a) * rx, yc + Math.sin(a) * ry, z));
  }
  fillPoly(pts, fill, stroke);
}

/** A translucent glow blob in screen space around a tile position. */
export function glow(x: number, y: number, z: number, rx: number, ry: number, color: string, alpha: number): void {
  c.globalAlpha = alpha;
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(X(x, y), Y(x, y, z), rx, ry, 0, 0, Math.PI * 2);
  c.fill();
  c.globalAlpha = 1;
}

export const WOOD = '#a06a38';
export const WOOD_D = '#7a4c26';
export const WOOD_L = '#d9a066';
export const STEEL = '#8d99a6';
export const STEEL_L = '#c5ccd3';
export const RED = '#d9453f';
export const GLASS = '#cfeaf5';
export const SCREEN = '#8fd8ff';

export interface Opts {
  /** Someone is using this very object right now. */
  used: boolean;
  /** Somebody is being treated or worked on in this object's room. */
  active: boolean;
  tick: number;
  /** A machine that is broken or being repaired: it stands dead, with no idle animation. */
  broken: boolean;
  def: ObjectDef | undefined;
  w: number;
  h: number;
  /** Rotation of this piece (the kit already applies it to every point; painters only need it for odd cases). */
  rot: number;
  /** Animation of the person using or working at this object right now (AnimId), empty if none. */
  anim: string;
}

export type Painter = (x: number, y: number, o: Opts) => void;

/** True for `on` ticks out of every `period`, offset by `phase`. */
export function blink(tick: number, period: number, on: number, phase = 0): boolean {
  return (tick + phase) % period < on;
}

export { shade };
