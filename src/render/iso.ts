/** Isometric projection helpers and colour utilities shared by the render modules. */

export const TW = 64;
export const TH = 32;

/** Screen position (before camera) of the top corner of tile (x, y). Accepts fractional tiles. */
export function tileToScreen(x: number, y: number): { sx: number; sy: number } {
  return { sx: ((x - y) * TW) / 2, sy: ((x + y) * TH) / 2 };
}

/** Inverse of tileToScreen. Floor the result to get the tile under a point. */
export function screenToTile(px: number, py: number): { x: number; y: number } {
  const a = px / (TW / 2);
  const b = py / (TH / 2);
  return { x: (a + b) / 2, y: (b - a) / 2 };
}

/** Lighten (+) or darken (-) a #rrggbb colour. */
export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.min(255, Math.max(0, v + amount));
  const r = c(n >> 16);
  const g = c((n >> 8) & 255);
  const b = c(n & 255);
  return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
}

export interface Tri {
  top: string;
  left: string;
  right: string;
}

const triCache = new Map<string, Tri>();

/** Top / left-face / right-face colours for a base colour (cached, no per-call allocation after warm-up). */
export function tri(base: string): Tri {
  let t = triCache.get(base);
  if (!t) {
    t = { top: shade(base, 22), left: base, right: shade(base, -28) };
    triCache.set(base, t);
  }
  return t;
}
