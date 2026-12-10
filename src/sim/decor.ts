import {
  CALM_MAX,
  CALM_RADIUS,
  CALM_SCALE,
  EXT_DEF,
  EXT_FACTOR,
  EXT_MIN,
  EXT_RADIUS,
  MAG_CALM,
  MAG_CALM_CAP,
  MAG_DEF,
  MAG_RADIUS,
} from './tuning';
import type { World } from './world';

/**
 * Effects of corridor decoration, looked up per tile. The maps are rebuilt when the layout changes:
 * `calm` sums decor * falloff of plants, tanks, sculptures and noticeboards in reach; `mag` counts magazine racks.
 */
export interface DecorMaps {
  version: number;
  calm: Float32Array;
  mag: Uint8Array;
}

function build(world: World): DecorMaps {
  const g = world.grid;
  const calm = new Float32Array(g.w * g.h);
  const mag = new Uint8Array(g.w * g.h);
  for (const o of world.objects.values()) {
    if (o.roomId !== 0) continue;
    const def = world.content.objects[o.def];
    if (!def) continue;
    const decor = def.decor ?? 0;
    const isMag = o.def === MAG_DEF;
    if (decor <= 0 && !isMag) continue;
    const r = isMag ? MAG_RADIUS : CALM_RADIUS;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const d = Math.abs(dx) + Math.abs(dy);
        if (d > r) continue;
        const x = o.x + dx;
        const y = o.y + dy;
        if (!g.inBounds(x, y) || g.roomAt(x, y) !== 0) continue;
        const i = g.idx(x, y);
        if (isMag) mag[i] = Math.min(255, mag[i] + 1);
        else calm[i] += decor * (1 - d / (r + 1));
      }
    }
  }
  return { version: g.version, calm, mag };
}

export function decorMaps(world: World): DecorMaps {
  let c = world.decorCache;
  if (!c || c.version !== world.grid.version) {
    c = build(world);
    world.decorCache = c;
  }
  return c;
}

/** Share by which a waiting person at (x, y) loses happiness more slowly thanks to corridor decoration, 0..CALM_MAX. */
export function calmAt(world: World, x: number, y: number): number {
  if (!world.grid.inBounds(x, y)) return 0;
  const w = decorMaps(world).calm[world.grid.idx(x, y)];
  return w <= 0 ? 0 : CALM_MAX * (1 - Math.exp(-w / CALM_SCALE));
}

/** The same for a seated patient with magazine racks in reach, 0..MAG_CALM_CAP. */
export function magazineCalmAt(world: World, x: number, y: number): number {
  if (!world.grid.inBounds(x, y)) return 0;
  const n = decorMaps(world).mag[world.grid.idx(x, y)];
  return n === 0 ? 0 : Math.min(MAG_CALM_CAP, 1 - Math.pow(1 - MAG_CALM, n));
}

/** Multiplier (EXT_MIN..1) on tremor damage to a machine at (x, y): each extinguisher within EXT_RADIUS tiles cuts it by EXT_FACTOR. */
export function extinguisherFactor(world: World, x: number, y: number): number {
  let f = 1;
  for (const o of world.objects.values()) {
    if (o.def !== EXT_DEF || o.roomId !== 0) continue;
    if (Math.abs(o.x - x) + Math.abs(o.y - y) <= EXT_RADIUS) f *= EXT_FACTOR;
  }
  return Math.max(EXT_MIN, f);
}
