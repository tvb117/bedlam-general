export type Side = 'n' | 'e' | 's' | 'w';

export const DIRS: readonly { dx: number; dy: number; side: Side }[] = [
  { dx: 0, dy: -1, side: 'n' },
  { dx: 1, dy: 0, side: 'e' },
  { dx: 0, dy: 1, side: 's' },
  { dx: -1, dy: 0, side: 'w' },
];

export function sideDelta(side: Side): { dx: number; dy: number } {
  return DIRS.find((d) => d.side === side)!;
}

/**
 * Tile map. Walls are not tiles: they sit on the edges between tiles whose
 * room ids differ, and a door is an edge that may be crossed anyway.
 */
export class Grid {
  /** Plot id per tile, 0 = not part of any plot. */
  readonly plot: Uint8Array;
  /** 1 if the tile belongs to the player's hospital. */
  readonly owned: Uint8Array;
  /** Room id per tile, 0 = corridor. */
  readonly room: Uint16Array;
  /** 1 if furniture or equipment blocks the tile. */
  readonly blocked: Uint8Array;
  /** Edge keys (see edgeKey) that hold a door. */
  readonly doors = new Set<number>();
  /** Bumped on every layout change so cached paths can be invalidated. */
  version = 0;

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    const n = w * h;
    this.plot = new Uint8Array(n);
    this.owned = new Uint8Array(n);
    this.room = new Uint16Array(n);
    this.blocked = new Uint8Array(n);
  }

  idx(x: number, y: number): number {
    return y * this.w + x;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  isOwned(x: number, y: number): boolean {
    return this.inBounds(x, y) && this.owned[this.idx(x, y)] === 1;
  }

  roomAt(x: number, y: number): number {
    return this.inBounds(x, y) ? this.room[this.idx(x, y)] : 0;
  }

  walkable(x: number, y: number): boolean {
    if (!this.inBounds(x, y)) return false;
    const i = this.idx(x, y);
    return this.owned[i] === 1 && this.blocked[i] === 0;
  }

  /** Canonical key for the edge on `side` of tile (x, y). Both tiles sharing an edge give the same key. */
  edgeKey(x: number, y: number, side: Side): number {
    if (side === 'n') {
      y -= 1;
      side = 's';
    } else if (side === 'w') {
      x -= 1;
      side = 'e';
    }
    return ((y + 1) * (this.w + 2) + (x + 1)) * 2 + (side === 's' ? 1 : 0);
  }

  hasDoor(x: number, y: number, side: Side): boolean {
    return this.doors.has(this.edgeKey(x, y, side));
  }

  /** Can a person walk from (x, y) to the neighbouring tile on `side`? */
  canStep(x: number, y: number, side: Side): boolean {
    const { dx, dy } = sideDelta(side);
    const nx = x + dx;
    const ny = y + dy;
    if (!this.walkable(x, y) || !this.walkable(nx, ny)) return false;
    if (this.room[this.idx(x, y)] === this.room[this.idx(nx, ny)]) return true;
    return this.hasDoor(x, y, side);
  }
}
