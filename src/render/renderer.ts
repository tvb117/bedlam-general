import type { Side } from '../sim/grid';
import type { DoorPos, Person, Pest, Rect, WorldObject } from '../sim/types';
import { BIN_DEF, BIN_RANGE, QUAKE_SHAKE_TICKS, RADIATOR_DEF, RADIATOR_RADIUS, REPLACE_BELOW } from '../sim/tuning';
import type { World } from '../sim/world';
import { drawPest } from './critters';
import { Effects } from './effects';
import { screenToTile, shade, tileToScreen, TH, TW } from './iso';
import { drawCubicleDoor, drawObject, isLooseSeat, objectDepth, seatKind } from './objects';
import { footH, footW, lieHeadDir, seatFacing, staffOffset, useOffset } from './rot';
import {
  drawPerson,
  POSE_DRINK,
  POSE_LIE,
  POSE_SIT,
  personFx,
  POSE_STAND,
  POSE_STUDY,
  POSE_SWEEP,
  POSE_WORK,
  type Pose,
} from './sprites';

export { screenToTile, tileToScreen, TH, TW };

const WALL_TALL = 44;
const WALL_LOW = 9;

export interface Ghost {
  def: string;
  x: number;
  y: number;
  valid: boolean;
  /** Quarter turns clockwise (see rot.ts). */
  rot?: number;
  /** Show the use tile and staff tile of the piece (furnishing). */
  marks?: boolean;
}

/** A dotted walking route over the floor, in tile coordinates (x0, y0, x1, y1, ...). */
export interface RouteLine {
  color: string;
  pts: number[];
  /** Routine step number shown at each point (defaults to 1, 2, 3...). */
  labels?: number[];
}

/** A use tile (kind 0, where patients stand) or staff tile (kind 1) of a placed piece. */
export interface TileMark {
  x: number;
  y: number;
  kind: 0 | 1;
}

export interface Overlay {
  hover: { x: number; y: number } | null;
  rect: Rect | null;
  rectValid: boolean;
  door: DoorPos | null;
  doorValid: boolean;
  ghost?: Ghost | null;
  /** Id of the for-sale plot under the cursor, 0 if none. */
  plotHover?: number;
  /** Id of the for-sale plot whose purchase panel is open, 0 if none. */
  plotSelected?: number;
  /** Furnish mode: the room being furnished, the piece held (drawn faint at its old spot) and the piece under the cursor. */
  furnishRoom?: number;
  heldId?: number;
  pickId?: number;
  /** Furnish mode: routine walking routes and the use/staff tiles of the room pieces. */
  routes?: RouteLine[];
  marks?: TileMark[];
}

/** Which information overlay is on, if any. Only one at a time. */
export type ViewMode = 'none' | 'heat' | 'happy' | 'clean' | 'maint';

const K_WALL = 0;
const K_OBJECT = 1;
const K_PERSON = 2;
const K_SIGN = 3;
const K_PEST = 4;

/** Tile temperature (0..1) quantised to this many palette steps for the warmth overlay. */
const HEAT_STEPS = 32;
const HEAT_PAL: string[] = [];
for (let i = 0; i < HEAT_STEPS; i++) {
  const t = i / (HEAT_STEPS - 1);
  let r: number;
  let g: number;
  let b: number;
  let a: number;
  if (t < 0.4) {
    const k = (0.4 - t) / 0.4; // 0 just below comfortable, 1 freezing
    r = 127 + (42 - 127) * k;
    g = 182 + (90 - 182) * k;
    b = 255 + (214 - 255) * k;
    a = 0.22 + 0.34 * k;
  } else if (t <= 0.7) {
    r = 170;
    g = 228;
    b = 140;
    a = 0.16;
  } else {
    const k = (t - 0.7) / 0.3;
    r = 255 + (224 - 255) * k;
    g = 179 + (48 - 179) * k;
    b = 71 + (42 - 71) * k;
    a = 0.26 + 0.32 * k;
  }
  HEAT_PAL.push('rgba(' + Math.round(r) + ',' + Math.round(g) + ',' + Math.round(b) + ',' + a.toFixed(2) + ')');
}
const RADIUS_PAL = [0.5, 0.42, 0.35, 0.28, 0.22, 0.16, 0.12].map((a) => 'rgba(255,150,60,' + a + ')');

/** Small deterministic hash: litter is scattered from its tile index so it never shimmers between frames. */
function hash(n: number): number {
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

const WRAPPERS = ['#e0625c', '#4f8fd9', '#ffd24a', '#58b368', '#e07fa8'];
const WRAPPERS_L = WRAPPERS.map((c) => shade(c, 50));
const RUBBISH_HL = ['', 'rgba(255,214,74,0.38)', 'rgba(255,200,60,0.52)', 'rgba(255,184,40,0.68)'];
const MESS_HL = ['', 'rgba(224,98,60,0.42)', 'rgba(224,80,50,0.56)', 'rgba(210,60,40,0.7)'];

interface DrawItem {
  depth: number;
  kind: number;
  /** wall: x, y, flags (bit0 west side, bit1 tall, bit2 door). person: pose. */
  a: number;
  b: number;
  c: number;
  obj: WorldObject | null;
  person: Person | null;
  pest: Pest | null;
  px: number;
  py: number;
}

interface HitBox {
  id: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export class Renderer {
  camX = 0;
  camY = 0;
  zoom = 1;
  readonly effects = new Effects();
  selectedPerson = 0;
  selectedRoom = 0;
  selectedObject = 0;
  /** Information overlay; set by the views panel. */
  view: ViewMode = 'none';

  private readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private readonly pool: DrawItem[] = [];
  private readonly list: DrawItem[] = [];
  private poolUsed = 0;
  private readonly hits: HitBox[] = [];
  private hitCount = 0;
  private readonly users = new Map<number, WorldObject>();
  private readonly staffSeats = new Map<number, WorldObject>();
  /** Chairs and stools people sit on by tile (tile index -> object). */
  private readonly looseSeats = new Map<number, WorldObject>();
  /** Object id -> AnimId of the person working at it this frame. */
  private readonly animObj = new Map<number, string>();
  /** Clickable "Needs furniture" signs drawn last frame. */
  private readonly signs: { id: number; x0: number; y0: number; x1: number; y1: number }[] = [];
  private signCount = 0;
  private heldObject = 0;
  private readonly floorCache = new Map<string, [string, string]>();
  /** Machines in view this frame, for smoke, warning markers and the maintenance overlay. */
  private readonly mach: WorldObject[] = [];
  private vx0 = 0;
  private vy0 = 0;
  private vx1 = 0;
  private vy1 = 0;
  /** Warmth overlay: palette index per tile, rebuilt only when the sim hands out a new heat map. */
  private heatSrc: Float32Array | null = null;
  private heatIdx = new Uint8Array(0);
  /** Preview of an item's reach while placing it (radiator warmth, bin catchment). */
  private reach = { key: '', tiles: [] as number[], dist: [] as number[] };
  private reachQueue = new Int32Array(0);
  private reachSeen = new Int16Array(0);
  /** Tremor: the camera jitter of this frame, and how strong the shaking is (0 when still). */
  private shakeX = 0;
  private shakeY = 0;
  private quakeK = 0;
  private shakeTick = -1;
  private shakeSeen = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.resize();
  }

  resize(): void {
    this.dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.floor(window.innerWidth * this.dpr);
    this.canvas.height = Math.floor(window.innerHeight * this.dpr);
  }

  /** Centre the camera on a tile. */
  lookAt(x: number, y: number): void {
    const { sx, sy } = tileToScreen(x, y);
    this.camX = window.innerWidth / 2 - sx * this.zoom;
    this.camY = window.innerHeight / 2 - sy * this.zoom;
  }

  /** Centre the camera on a point given in world-screen space (see tileToScreen). */
  lookAtScreen(sx: number, sy: number): void {
    this.camX = window.innerWidth / 2 - sx * this.zoom;
    this.camY = window.innerHeight / 2 - sy * this.zoom;
  }

  /** Forget everything tied to the previous game: selection, floating effects, zoom. */
  reset(): void {
    this.selectedPerson = 0;
    this.selectedRoom = 0;
    this.selectedObject = 0;
    this.view = 'none';
    this.heatSrc = null;
    this.reach.key = '';
    this.zoom = 1;
    this.effects.clear();
    this.hitCount = 0;
    this.users.clear();
    this.staffSeats.clear();
    this.looseSeats.clear();
    this.animObj.clear();
    this.signCount = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.quakeK = 0;
    this.shakeTick = -1;
    personFx.epidemic = false;
  }

  /** Tile under a point given in CSS pixels. */
  pick(clientX: number, clientY: number): { x: number; y: number } {
    const t = screenToTile((clientX - this.camX) / this.zoom, (clientY - this.camY) / this.zoom);
    return { x: Math.floor(t.x), y: Math.floor(t.y) };
  }

  /** Id of the front-most person whose sprite is under a point (CSS pixels), or 0. Uses the last drawn frame. */
  personAt(clientX: number, clientY: number): number {
    const wx = (clientX - Math.round(this.camX)) / this.zoom;
    const wy = (clientY - Math.round(this.camY)) / this.zoom;
    for (let i = this.hitCount - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (wx >= h.x0 && wx <= h.x1 && wy >= h.y0 && wy <= h.y1) return h.id;
    }
    return 0;
  }

  /** Id of the unfinished room whose "Needs furniture" sign is under a point (CSS pixels), or 0. Uses the last drawn frame. */
  signAt(clientX: number, clientY: number): number {
    const wx = (clientX - Math.round(this.camX)) / this.zoom;
    const wy = (clientY - Math.round(this.camY)) / this.zoom;
    for (let i = this.signCount - 1; i >= 0; i--) {
      const g = this.signs[i];
      if (wx >= g.x0 && wx <= g.x1 && wy >= g.y0 && wy <= g.y1) return g.id;
    }
    return 0;
  }

  zoomAt(clientX: number, clientY: number, factor: number): void {
    const next = Math.min(3, Math.max(0.5, this.zoom * factor));
    const k = next / this.zoom;
    this.camX = clientX - (clientX - this.camX) * k;
    this.camY = clientY - (clientY - this.camY) * k;
    this.zoom = next;
  }

  private item(depth: number, kind: number): DrawItem {
    let it = this.pool[this.poolUsed];
    if (!it) {
      it = { depth: 0, kind: 0, a: 0, b: 0, c: 0, obj: null, person: null, pest: null, px: 0, py: 0 };
      this.pool.push(it);
    }
    this.poolUsed++;
    it.depth = depth;
    it.kind = kind;
    it.obj = null;
    it.person = null;
    it.pest = null;
    this.list.push(it);
    return it;
  }

  private box(i: number): HitBox {
    let h = this.hits[i];
    if (!h) {
      h = { id: 0, x0: 0, y0: 0, x1: 0, y1: 0 };
      this.hits.push(h);
    }
    return h;
  }

  draw(world: World, overlay: Overlay, dt = 0): void {
    const ctx = this.ctx;
    const grid = world.grid;
    const W = window.innerWidth;
    const H = window.innerHeight;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#24303a';
    ctx.fillRect(0, 0, W, H);
    this.updateShake(world);
    const cx = Math.round(this.camX);
    const cy = Math.round(this.camY);
    const ev = world.activeEvent;
    personFx.epidemic = !!ev && ev.kind === 'epidemic' && (ev.stage === 'detected' || ev.stage === 'declared' || ev.stage === 'coverUp');
    ctx.translate(cx + this.shakeX, cy + this.shakeY);
    ctx.scale(this.zoom, this.zoom);
    ctx.imageSmoothingEnabled = false;

    // Visible window in world-screen space.
    const vx0 = -cx / this.zoom;
    const vy0 = -cy / this.zoom;
    const vx1 = vx0 + W / this.zoom;
    const vy1 = vy0 + H / this.zoom;
    this.vx0 = vx0;
    this.vy0 = vy0;
    this.vx1 = vx1;
    this.vy1 = vy1;
    const heat = this.view === 'heat';
    if (heat) this.syncHeat(world);

    // Pass 1: ground. Flat, so order does not matter.
    for (let y = 0; y < grid.h; y++) {
      for (let x = 0; x < grid.w; x++) {
        const sx = (x - y) * (TW / 2);
        const sy = (x + y) * (TH / 2);
        if (sx < vx0 - TW || sx > vx1 + TW || sy < vy0 - TH || sy > vy1 + TH) continue;
        this.diamond(x, y, this.floorColor(world, x, y));
        if (heat) {
          const i = y * grid.w + x;
          if (grid.owned[i]) this.diamond(x, y, HEAT_PAL[this.heatIdx[i]]);
        }
      }
    }
    this.drawEntranceMat(world);
    this.drawUnfinished(world);
    this.drawViewFloor(world);
    this.drawLitter(world);
    this.drawPlots(world, overlay);
    this.drawOverlayFloor(world, overlay);

    // Pass 2: walls, furniture and people, back to front.
    this.list.length = 0;
    this.poolUsed = 0;
    const e = world.level.entrance;
    const entranceKey = grid.edgeKey(e.x, e.y, e.side);
    for (let y = 0; y <= grid.h; y++) {
      for (let x = 0; x <= grid.w; x++) {
        const sx = (x - y) * (TW / 2);
        const sy = (x + y) * (TH / 2);
        if (sx < vx0 - TW || sx > vx1 + TW || sy < vy0 - TH || sy > vy1 + WALL_TALL) continue;
        for (let s = 0; s < 2; s++) {
          const west = s === 1;
          const px = west ? x - 1 : x;
          const py = west ? y : y - 1;
          const kind = this.wallKind(world, px, py, x, y);
          if (kind === 0) continue;
          const key = grid.edgeKey(x, y, west ? 'w' : 'n');
          if (key === entranceKey) continue;
          const door = grid.doors.has(key);
          const it = this.item(x + y + 0.5, K_WALL);
          it.a = x;
          it.b = y;
          it.c = (west ? 1 : 0) | (kind === 2 ? 2 : 0) | (door ? 4 : 0);
        }
      }
    }

    for (let i = 0; i < world.level.plots.length; i++) {
      const pl = world.level.plots[i];
      if (world.ownedPlots.includes(pl.id)) continue;
      const cx2 = pl.x + pl.w / 2;
      const cy2 = pl.y + pl.h / 2;
      const sx = (cx2 - cy2) * (TW / 2);
      const sy = (cx2 + cy2) * (TH / 2);
      if (sx < vx0 - 60 || sx > vx1 + 60 || sy < vy0 - 20 || sy > vy1 + 80) continue;
      const it = this.item(cx2 + cy2, K_SIGN);
      it.a = i;
      it.obj = null;
      it.person = null;
    }

    // Who is sitting or lying where.
    const users = this.users;
    const staffSeats = this.staffSeats;
    users.clear();
    staffSeats.clear();
    this.looseSeats.clear();
    this.animObj.clear();
    this.heldObject = overlay.heldId ?? 0;
    this.mach.length = 0;
    for (const o of world.objects.values()) {
      const sk = seatKind(o.def);
      if (sk === 3) staffSeats.set(world.grid.idx(o.x, o.y), o);
      else if ((sk !== 0 || o.def === 'cubicle') && o.userId > 0) users.set(o.userId, o);
      if (isLooseSeat(o.def)) this.looseSeats.set(world.grid.idx(o.x, o.y), o);
    }
    for (const p of world.people) if (p.anim && p.animObject && p.path.length === 0) this.animObj.set(p.animObject, p.anim);
    for (const o of world.objects.values()) {
      const def = world.content.objects[o.def];
      const w = footW(def, o.rot ?? 0);
      const h = footH(def, o.rot ?? 0);
      const sx = (o.x + w / 2 - (o.y + h / 2)) * (TW / 2);
      const sy = (o.x + w / 2 + o.y + h / 2) * (TH / 2);
      if (sx < vx0 - 120 || sx > vx1 + 120 || sy < vy0 - 60 || sy > vy1 + 120) continue;
      const it = this.item(objectDepth(def, o.x, o.y, o.rot ?? 0), K_OBJECT);
      it.obj = o;
      if (def?.machine) this.mach.push(o);
    }
    for (const p of world.people) {
      const pos = personPos(world, p);
      const sx = (pos.fx - pos.fy) * (TW / 2);
      const sy = (pos.fx + pos.fy) * (TH / 2);
      if (sx < vx0 - 40 || sx > vx1 + 40 || sy < vy0 - 20 || sy > vy1 + 70) continue;
      let depth = pos.fx + pos.fy;
      let pose: Pose = POSE_STAND;
      let ax = pos.fx;
      let ay = pos.fy;
      let cubicle: WorldObject | null = null;
      let lieDir = -1;
      let facing = -1;
      const standing = p.path.length === 0;
      let seat = users.get(p.id);
      if (!seat && standing) {
        const ti = world.grid.idx(p.x, p.y);
        if (p.kind === 'staff' && staffSeats.size > 0) seat = staffSeats.get(ti);
        if (!seat && this.looseSeats.size > 0) seat = this.looseSeats.get(ti);
        if (!seat && p.animObject) {
          const ao = world.objects.get(p.animObject);
          if (ao && seatKind(ao.def) !== 0) seat = ao;
        }
      }
      if (seat && standing) {
        const def = world.content.objects[seat.def];
        const sr = seat.rot ?? 0;
        const w = footW(def, sr);
        const h = footH(def, sr);
        if (p.x >= seat.x && p.y >= seat.y && p.x < seat.x + w && p.y < seat.y + h) {
          const kind = seatKind(seat.def);
          if (seat.def === 'cubicle') cubicle = seat;
          if (kind === 2) {
            pose = POSE_LIE;
            lieDir = lieHeadDir(seat.def, sr);
          } else {
            pose = POSE_SIT;
            facing = seatFacing(sr + ((def?.face ?? 1) - 1));
          }
          depth = objectDepth(def, seat.x, seat.y, sr) + 0.05;
          if (kind === 2) {
            ax = seat.x + w / 2;
            ay = seat.y + h / 2;
          }
        }
      }
      if (pose === POSE_STAND) {
        if (p.kind === 'staff') {
          if (p.trainRoom && p.state === 'working' && p.path.length === 0) pose = POSE_STUDY;
          const t = p.task;
          if (t && t.phase === 'work' && p.path.length === 0) pose = t.kind === 'sweep' ? POSE_SWEEP : POSE_WORK;
        } else if (p.errand && p.errand.phase === 'drinking') {
          pose = POSE_DRINK;
        }
      }
      // Which way they look: where they walk, else what the sim says, else the way their seat faces.
      if (!standing) {
        const nx = p.path[0] % world.grid.w;
        const ny = (p.path[0] / world.grid.w) | 0;
        facing = nx > p.x ? 0 : nx < p.x ? 2 : ny > p.y ? 1 : ny < p.y ? 3 : -1;
      } else if (p.facing !== undefined) facing = p.facing;
      else if (facing < 0 && p.anim) facing = 1;
      const it = this.item(depth, K_PERSON);
      it.person = p;
      it.obj = cubicle;
      it.a = pose;
      it.b = facing;
      it.c = lieDir;
      it.px = ax;
      it.py = ay;
    }
    const pests = world.pests;
    for (let i = 0; i < pests.length; i++) {
      const pe = pests[i];
      const fx = pe.x + 0.5 + (pe.tx - pe.x) * pe.progress;
      const fy = pe.y + 0.5 + (pe.ty - pe.y) * pe.progress;
      const sx = (fx - fy) * (TW / 2);
      const sy = (fx + fy) * (TH / 2);
      if (sx < vx0 - 30 || sx > vx1 + 30 || sy < vy0 - 20 || sy > vy1 + 40) continue;
      const it = this.item(fx + fy, K_PEST);
      it.pest = pe;
      it.px = fx;
      it.py = fy;
    }
    const list = this.list;
    list.sort((a, b) => a.depth - b.depth || a.kind - b.kind);

    this.hitCount = 0;
    const tick = world.tick;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (it.kind === K_WALL) {
        this.wall(it.a, it.b, (it.c & 1) === 1 ? 'w' : 'n', (it.c & 2) !== 0, (it.c & 4) !== 0);
      } else if (it.kind === K_OBJECT) {
        const o = it.obj!;
        const def = world.content.objects[o.def];
        const dead = !!def?.machine && (!!o.broken || !!o.fixing);
        const held = o.id === this.heldObject;
        if (held) ctx.globalAlpha = 0.35;
        drawObject(ctx, o.def, def, o.x, o.y, !dead && o.userId > 0, !dead && this.roomActive(world, o), tick, dead, o.rot ?? 0, this.animObj.get(o.id) ?? '');
        if (held) ctx.globalAlpha = 1;
      } else if (it.kind === K_SIGN) {
        this.sign(world, it.a, overlay);
      } else if (it.kind === K_PEST) {
        const pe = it.pest!;
        const ddx = pe.tx - pe.x - (pe.ty - pe.y);
        const dir = ddx > 0 ? 1 : ddx < 0 ? -1 : (pe.look & 1) === 0 ? 1 : -1;
        drawPest(ctx, (it.px - it.py) * (TW / 2), (it.px + it.py) * (TH / 2), dir, pe.tx !== pe.x || pe.ty !== pe.y, tick, pe.look);
      } else {
        const p = it.person!;
        const sx = (it.px - it.py) * (TW / 2);
        const sy = (it.px + it.py) * (TH / 2);
        const moving = p.path.length > 0 && p.wait === 0;
        if (this.view === 'happy' && p.kind === 'patient' && !p.inspector) this.moodRing(Math.round(sx), Math.round(sy), p.happiness);
        drawPerson(ctx, p, sx, sy, it.a as Pose, moving, tick, p.id === this.selectedPerson, it.b, p.path.length === 0 && p.anim ? p.anim : '', it.c);
        if (it.obj) drawCubicleDoor(ctx, it.obj.x, it.obj.y, it.obj.rot ?? 0);
        const hb = this.box(this.hitCount++);
        hb.id = p.id;
        hb.x0 = sx - 9;
        hb.x1 = sx + 9;
        hb.y0 = sy - (p.kind === 'patient' && p.inspector ? 50 : 40);
        hb.y1 = sy + 3;
      }
    }

    this.drawOverlayDoor(overlay);
    this.drawGhost(world, overlay);
    this.drawMachineFx(world);
    this.drawRoomSigns(world, overlay);

    // Screen-space effects.
    this.effects.update(dt);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.effects.draw(ctx, this.camX + this.shakeX, this.camY + this.shakeY, this.zoom);
  }

  /**
   * Tremor: while the world's quake is shaking, jitter the camera by a few pixels that fade out over its duration (scaled by its
   * intensity). The jitter only runs while sim ticks are passing, so a paused game holds still.
   */
  private updateShake(world: World): void {
    const a = world.activeEvent;
    const now = performance.now();
    if (world.tick !== this.shakeTick) {
      this.shakeTick = world.tick;
      this.shakeSeen = now;
    }
    if (!a || a.kind !== 'quake' || a.stage !== 'shaking') {
      this.shakeX = 0;
      this.shakeY = 0;
      this.quakeK = 0;
      return;
    }
    this.quakeK = Math.max(0, Math.min(1, (a.until - world.tick) / Math.max(1, QUAKE_SHAKE_TICKS)));
    if (now - this.shakeSeen > 150) {
      this.shakeX = 0;
      this.shakeY = 0;
      return;
    }
    const amp = (3 + 9 * Math.min(1, a.intensity)) * (0.25 + 0.75 * this.quakeK);
    this.shakeX = Math.round((Math.random() * 2 - 1) * amp);
    this.shakeY = Math.round((Math.random() * 2 - 1) * amp * 0.6);
  }

  /** Is somebody being treated (or, in staff-only rooms, working) in the room this object belongs to? */
  private roomActive(world: World, o: WorldObject): boolean {
    if (o.roomId === 0) return false;
    const r = world.rooms.get(o.roomId);
    if (!r) return false;
    if (r.occupants.length > 0) return true;
    const def = world.content.rooms[r.def];
    return !!def && def.category === 'facility' && r.staff.length > 0 && (def.staff?.length ?? 0) > 0;
  }

  // ---- ground -------------------------------------------------------------

  private floorColor(world: World, x: number, y: number): string {
    const grid = world.grid;
    const i = grid.idx(x, y);
    const alt = (x + y) % 2 === 0;
    if (grid.owned[i]) {
      const room = world.rooms.get(grid.room[i]);
      if (room) {
        const def = world.content.rooms[room.def];
        let pair = this.floorCache.get(def.floor);
        if (!pair) {
          pair = [def.floor, shade(def.floor, -8)];
          this.floorCache.set(def.floor, pair);
        }
        return alt ? pair[0] : pair[1];
      }
      return alt ? '#ded6c2' : '#d3cab4';
    }
    if (grid.plot[i]) return alt ? '#a9c39a' : '#a1bb92';
    return alt ? '#6fae5a' : '#68a554';
  }

  private diamond(x: number, y: number, color: string): void {
    const ctx = this.ctx;
    const sx = (x - y) * (TW / 2);
    const sy = (x + y) * (TH / 2);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + TW / 2, sy + TH / 2);
    ctx.lineTo(sx, sy + TH);
    ctx.lineTo(sx - TW / 2, sy + TH / 2);
    ctx.closePath();
    ctx.fill();
  }

  /** Dashed outlines of the plots that are still for sale, plus hover and selection highlights. */
  private drawPlots(world: World, o: Overlay): void {
    const ctx = this.ctx;
    const plots = world.level.plots;
    for (let i = 0; i < plots.length; i++) {
      const pl = plots[i];
      if (world.ownedPlots.includes(pl.id)) continue;
      const a = tileToScreen(pl.x, pl.y);
      const b = tileToScreen(pl.x + pl.w, pl.y);
      const c = tileToScreen(pl.x + pl.w, pl.y + pl.h);
      const d = tileToScreen(pl.x, pl.y + pl.h);
      const hot = o.plotHover === pl.id || o.plotSelected === pl.id;
      if (hot) {
        ctx.globalAlpha = o.plotSelected === pl.id ? 0.3 : 0.22;
        ctx.fillStyle = '#ffe27a';
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.lineTo(c.sx, c.sy);
        ctx.lineTo(d.sx, d.sy);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.setLineDash([10, 7]);
      ctx.lineWidth = hot ? 3 : 2;
      ctx.strokeStyle = hot ? '#ffe27a' : '#f4f0d8';
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.lineTo(c.sx, c.sy);
      ctx.lineTo(d.sx, d.sy);
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  /** A little "FOR SALE" signpost standing in the middle of a plot. */
  private sign(world: World, plotIndex: number, o: Overlay): void {
    const pl = world.level.plots[plotIndex];
    const ctx = this.ctx;
    const t = tileToScreen(pl.x + pl.w / 2, pl.y + pl.h / 2);
    const x = Math.round(t.sx);
    const y = Math.round(t.sy + TH / 2);
    const hot = o.plotHover === pl.id || o.plotSelected === pl.id;
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.ellipse(x, y, 12, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6a4424'; // post
    ctx.fillRect(x - 2, y - 30, 4, 30);
    ctx.fillStyle = '#8a5a34';
    ctx.fillRect(x - 2, y - 30, 2, 30);
    const bw = 58;
    const bh = 26;
    const bx = x - bw / 2;
    const by = y - 30 - bh + 8;
    ctx.fillStyle = '#121a20';
    ctx.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
    ctx.fillStyle = hot ? '#fff3b0' : '#f7efd6';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = '#d9453f';
    ctx.fillRect(bx, by, bw, 11);
    ctx.font = 'bold 9px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('FOR SALE', x, by + 9);
    ctx.fillStyle = '#2b2118';
    ctx.font = 'bold 10px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('$' + Math.round(pl.price).toLocaleString('en-US'), x, by + 22);
    ctx.textAlign = 'start';
  }

  private drawEntranceMat(world: World): void {
    const e = world.level.entrance;
    this.diamond(e.x, e.y, '#c9803a');
  }

  private drawOverlayFloor(world: World, o: Overlay): void {
    const ctx = this.ctx;
    const room = this.selectedRoom ? world.rooms.get(this.selectedRoom) : undefined;
    if (room) {
      const a = tileToScreen(room.x, room.y);
      const b = tileToScreen(room.x + room.w, room.y);
      const c = tileToScreen(room.x + room.w, room.y + room.h);
      const d = tileToScreen(room.x, room.y + room.h);
      ctx.strokeStyle = '#ffe27a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.lineTo(c.sx, c.sy);
      ctx.lineTo(d.sx, d.sy);
      ctx.closePath();
      ctx.stroke();
    }
    const so = this.selectedObject ? world.objects.get(this.selectedObject) : undefined;
    if (so) {
      const sd = world.content.objects[so.def];
      this.outlineRect(so.x, so.y, footW(sd, so.rot ?? 0), footH(sd, so.rot ?? 0), '#ffe27a');
    }
    this.drawFurnishFloor(world, o);
    if (o.rect) {
      ctx.globalAlpha = 0.55;
      const color = o.rectValid ? '#7fe08a' : '#e0625c';
      for (let y = o.rect.y; y < o.rect.y + o.rect.h; y++) {
        for (let x = o.rect.x; x < o.rect.x + o.rect.w; x++) this.diamond(x, y, color);
      }
      ctx.globalAlpha = 1;
    } else if (o.ghost) {
      const g = o.ghost;
      const def = world.content.objects[g.def];
      if (g.def === RADIATOR_DEF) this.drawReach(world, g.x, g.y, true);
      else if (g.def === BIN_DEF) this.drawReach(world, g.x, g.y, false);
      const gr = g.rot ?? 0;
      ctx.globalAlpha = 0.6;
      for (let y = g.y; y < g.y + footH(def, gr); y++) {
        for (let x = g.x; x < g.x + footW(def, gr); x++) this.diamond(x, y, g.valid ? '#7fe08a' : '#e0625c');
      }
      ctx.globalAlpha = 1;
      this.drawFacingArrow(g.x, g.y, footW(def, gr), footH(def, gr), gr);
      if (g.marks && def) {
        const u = useOffset(def, gr);
        const st = staffOffset(def, gr);
        if (u) this.tileMark(g.x + u.dx, g.y + u.dy, 0, true);
        if (st) this.tileMark(g.x + st.dx, g.y + st.dy, 1, true);
      }
    } else if (o.hover) {
      ctx.globalAlpha = 0.35;
      this.diamond(o.hover.x, o.hover.y, '#ffffff');
      ctx.globalAlpha = 1;
    }
  }

  private drawGhost(world: World, o: Overlay): void {
    const g = o.ghost;
    if (!g) return;
    const ctx = this.ctx;
    ctx.globalAlpha = g.valid ? 0.7 : 0.45;
    drawObject(ctx, g.def, world.content.objects[g.def], g.x, g.y, false, false, world.tick, false, g.rot ?? 0);
    ctx.globalAlpha = 1;
  }

  /** Hatched, dimmed floor over rooms that still need furniture. */
  private drawUnfinished(world: World): void {
    const ctx = this.ctx;
    for (const r of world.rooms.values()) {
      if (!r.unfinished) continue;
      const a = tileToScreen(r.x, r.y);
      const c = tileToScreen(r.x + r.w, r.y + r.h);
      if (c.sx < this.vx0 - 2 * TW * r.w || a.sx > this.vx1 + 2 * TW * r.w || c.sy < this.vy0 - TH || a.sy > this.vy1 + TH) continue;
      ctx.globalAlpha = 0.34;
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) this.diamond(x, y, '#2b2630');
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = '#ffd24a';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let y = r.y; y < r.y + r.h; y++) {
        for (let x = r.x; x < r.x + r.w; x++) {
          const p = tileToScreen(x, y);
          // two diagonal strokes across the diamond: hatching
          ctx.moveTo(p.sx - TW / 4, p.sy + TH / 4);
          ctx.lineTo(p.sx + TW / 4, p.sy + (3 * TH) / 4);
          ctx.moveTo(p.sx - TW / 4 + 2, p.sy + TH / 4 - 1);
          ctx.lineTo(p.sx + TW / 4 - 2, p.sy + (3 * TH) / 4 + 1);
        }
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  /** A "Needs furniture" plaque floating over the door of every unfinished room (clickable, see signAt). */
  private drawRoomSigns(world: World, o: Overlay): void {
    const ctx = this.ctx;
    this.signCount = 0;
    for (const r of world.rooms.values()) {
      // No sign over the room being furnished: it would cover the floor the player is working on.
      if (!r.unfinished || o.furnishRoom === r.id) continue;
      const [a, b] = edgePoints(r.door.x, r.door.y, r.door.side);
      const mx = Math.round((a.sx + b.sx) / 2);
      const my = Math.round((a.sy + b.sy) / 2);
      if (mx < this.vx0 - 80 || mx > this.vx1 + 80 || my < this.vy0 - 20 || my > this.vy1 + 120) continue;
      const bob = Math.round(Math.sin(world.tick * 0.15 + r.id) * 1.5);
      const w = 92;
      const h = 15;
      const x0 = mx - (w >> 1);
      const y0 = my - WALL_TALL - 30 + bob;
      const hot = o.furnishRoom === r.id;
      ctx.fillStyle = '#121a20';
      ctx.fillRect(x0 - 2, y0 - 2, w + 4, h + 4);
      ctx.fillRect(mx - 2, y0 + h + 2, 4, 5);
      ctx.fillStyle = hot ? '#7fe08a' : '#ffd24a';
      ctx.fillRect(x0, y0, w, h);
      ctx.fillStyle = '#121a20';
      for (let i = 0; i < w; i += 12) ctx.fillRect(x0 + i, y0, 6, 2); // hazard stripe
      ctx.font = 'bold 9px ui-monospace, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#2b2118';
      ctx.fillText(hot ? 'Furnishing' : 'Needs furniture', mx, y0 + 11);
      ctx.textAlign = 'start';
      let g = this.signs[this.signCount];
      if (!g) {
        g = { id: 0, x0: 0, y0: 0, x1: 0, y1: 0 };
        this.signs.push(g);
      }
      this.signCount++;
      g.id = r.id;
      g.x0 = x0;
      g.y0 = y0;
      g.x1 = x0 + w;
      g.y1 = y0 + h + 6;
    }
  }

  /** An arrow on the floor just outside the front edge of a footprint, so the facing of a piece is obvious. */
  private drawFacingArrow(x: number, y: number, w: number, h: number, rot: number): void {
    const ctx = this.ctx;
    // front direction: rot 0 +y, 1 -x, 2 -y, 3 +x
    const fx = rot === 1 ? -1 : rot === 3 ? 1 : 0;
    const fy = rot === 0 ? 1 : rot === 2 ? -1 : 0;
    const cx = x + w / 2 + fx * (w / 2 + 0.15);
    const cy = y + h / 2 + fy * (h / 2 + 0.15);
    const tip = tileToScreen(cx + fx * 0.3, cy + fy * 0.3);
    const l = tileToScreen(cx - fy * 0.25, cy + fx * 0.25);
    const r = tileToScreen(cx + fy * 0.25, cy - fx * 0.25);
    ctx.fillStyle = '#ffe27a';
    ctx.strokeStyle = '#121a20';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tip.sx, tip.sy);
    ctx.lineTo(l.sx, l.sy);
    ctx.lineTo(r.sx, r.sy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  /** A coloured tile with a tiny glyph: footprints where a patient stands or sits (kind 0), a figure where staff stand (kind 1). */
  private tileMark(x: number, y: number, kind: 0 | 1, strong: boolean): void {
    const ctx = this.ctx;
    ctx.globalAlpha = strong ? 0.5 : 0.28;
    this.diamond(x, y, kind === 0 ? '#4fc9d9' : '#ff9a3c');
    ctx.globalAlpha = 1;
    const c = tileToScreen(x + 0.5, y + 0.5);
    const cx = Math.round(c.sx);
    const cy = Math.round(c.sy);
    ctx.fillStyle = strong ? '#ffffff' : 'rgba(255,255,255,0.75)';
    if (kind === 0) {
      // two footprints
      ctx.fillRect(cx - 5, cy - 3, 3, 5);
      ctx.fillRect(cx - 5, cy + 3, 3, 1);
      ctx.fillRect(cx + 2, cy - 1, 3, 5);
      ctx.fillRect(cx + 2, cy + 5, 3, 1);
    } else {
      // a head and shoulders
      ctx.fillRect(cx - 2, cy - 6, 4, 4);
      ctx.fillRect(cx - 4, cy - 1, 8, 5);
    }
  }

  /** Furnish mode floor: the room outline, the use/staff tile marks of its pieces, the routine routes and the piece under the cursor. */
  private drawFurnishFloor(world: World, o: Overlay): void {
    if (!o.furnishRoom) return;
    const ctx = this.ctx;
    const room = world.rooms.get(o.furnishRoom);
    if (!room) return;
    ctx.setLineDash([8, 6]);
    this.outlineRect(room.x, room.y, room.w, room.h, '#7fe08a', 3);
    ctx.setLineDash([]);
    const marks = o.marks;
    if (marks) for (let i = 0; i < marks.length; i++) this.tileMark(marks[i].x, marks[i].y, marks[i].kind, false);
    const routes = o.routes;
    if (routes) {
      ctx.lineCap = 'round';
      ctx.lineWidth = 3;
      for (let i = 0; i < routes.length; i++) {
        const rt = routes[i];
        ctx.strokeStyle = rt.color;
        ctx.globalAlpha = 0.8;
        ctx.setLineDash([1, 7]);
        ctx.beginPath();
        for (let k = 0; k < rt.pts.length; k += 2) {
          const p = tileToScreen(rt.pts[k], rt.pts[k + 1]);
          if (k === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = rt.color;
        ctx.font = 'bold 9px ui-monospace, Menlo, Consolas, monospace';
        ctx.textAlign = 'center';
        for (let k = 0; k < rt.pts.length; k += 2) {
          const p = tileToScreen(rt.pts[k], rt.pts[k + 1]);
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#121a20';
          const lb = rt.labels ? rt.labels[k / 2] : k / 2 + 1;
          if (lb > 0) ctx.fillText(String(lb), p.sx, p.sy + 3);
          ctx.fillStyle = rt.color;
        }
        ctx.textAlign = 'start';
      }
      ctx.globalAlpha = 1;
      ctx.lineCap = 'butt';
    }
    if (o.pickId) {
      const po = world.objects.get(o.pickId);
      if (po) this.outlineRect(po.x, po.y, footW(world.content.objects[po.def], po.rot ?? 0), footH(world.content.objects[po.def], po.rot ?? 0), '#ffffff', 2);
    }
  }

  private drawOverlayDoor(o: Overlay): void {
    if (!o.door) return;
    const ctx = this.ctx;
    const [a, b] = edgePoints(o.door.x, o.door.y, o.door.side);
    ctx.strokeStyle = o.doorValid ? '#ffe27a' : '#e0625c';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy);
    ctx.lineTo(b.sx, b.sy);
    ctx.lineTo(b.sx, b.sy - WALL_TALL * 0.8);
    ctx.lineTo(a.sx, a.sy - WALL_TALL * 0.8);
    ctx.closePath();
    ctx.stroke();
  }

  // ---- overlays and decoration ---------------------------------------------

  private visible(x: number, y: number): boolean {
    const sx = (x - y) * (TW / 2);
    const sy = (x + y) * (TH / 2);
    return !(sx < this.vx0 - TW || sx > this.vx1 + TW || sy < this.vy0 - TH || sy > this.vy1 + TH);
  }

  /** Rebuild the warmth palette indices when the sim hands out a new heat map (it only does so after a layout change). */
  private syncHeat(world: World): void {
    const data = world.heatMap();
    if (data === this.heatSrc) return;
    this.heatSrc = data;
    if (this.heatIdx.length !== data.length) this.heatIdx = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) {
      const v = data[i];
      this.heatIdx[i] = Math.round((v < 0 ? 0 : v > 1 ? 1 : v) * (HEAT_STEPS - 1));
    }
  }

  private outlineRect(x: number, y: number, w: number, h: number, color: string, width = 3): void {
    const ctx = this.ctx;
    const a = tileToScreen(x, y);
    const b = tileToScreen(x + w, y);
    const c = tileToScreen(x + w, y + h);
    const d = tileToScreen(x, y + h);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy);
    ctx.lineTo(b.sx, b.sy);
    ctx.lineTo(c.sx, c.sy);
    ctx.lineTo(d.sx, d.sy);
    ctx.closePath();
    ctx.stroke();
  }

  /** Floor marks of the current overlay: radiators in the warmth view, litter tiles in the cleanliness view. */
  private drawViewFloor(world: World): void {
    const grid = world.grid;
    if (this.view === 'clean') {
      for (const [tile, l] of world.litter) {
        const x = tile % grid.w;
        const y = (tile / grid.w) | 0;
        if (!this.visible(x, y)) continue;
        this.diamond(x, y, (l.kind === 'mess' ? MESS_HL : RUBBISH_HL)[l.amount] || MESS_HL[3]);
      }
    } else if (this.view === 'heat') {
      for (const o of world.objects.values()) {
        if (o.def === RADIATOR_DEF && this.visible(o.x, o.y)) this.outlineRect(o.x, o.y, 1, 1, '#fff3a0');
      }
    }
  }

  /** Scattered rubbish and puddles. Positions come from a hash of the tile, so they are stable between frames. */
  private drawLitter(world: World): void {
    if (world.litter.size === 0) return;
    const ctx = this.ctx;
    const gw = world.grid.w;
    for (const [tile, l] of world.litter) {
      const x = tile % gw;
      const y = (tile / gw) | 0;
      if (!this.visible(x, y)) continue;
      if (l.kind === 'mess') {
        const jx = (hash(tile * 3 + 1) - 0.5) * 0.2;
        const jy = (hash(tile * 3 + 2) - 0.5) * 0.2;
        const cx = Math.round((x + 0.5 + jx - (y + 0.5 + jy)) * (TW / 2));
        const cy = Math.round((x + 0.5 + jx + (y + 0.5 + jy)) * (TH / 2)) + 1;
        const rx = 8 + 5 * l.amount;
        const ry = rx >> 1;
        ctx.fillStyle = '#6f8a2a';
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx + 1, ry + 1, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#9bb840';
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#c3d96a';
        ctx.beginPath();
        ctx.ellipse(cx - (rx >> 2), cy - (ry >> 2), rx >> 2, Math.max(1, ry >> 2), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e8d070';
        for (let k = 0; k < 2 + l.amount; k++) {
          const dx = Math.round((hash(tile * 7 + k * 13 + 5) - 0.5) * rx * 1.2);
          const dy = Math.round((hash(tile * 7 + k * 17 + 9) - 0.5) * ry * 1.1);
          ctx.fillRect(cx + dx, cy + dy, 2, 1);
        }
        continue;
      }
      const n = l.amount <= 1 ? 1 : l.amount === 2 ? 3 : 5;
      for (let k = 0; k < n; k++) {
        const u = 0.2 + 0.6 * hash(tile * 11 + k * 3 + 1);
        const v = 0.2 + 0.6 * hash(tile * 11 + k * 3 + 2);
        const kind = Math.floor(hash(tile * 11 + k * 3 + 3) * 3);
        const px = Math.round((x + u - (y + v)) * (TW / 2));
        const py = Math.round((x + u + (y + v)) * (TH / 2));
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(px - 3, py, 6, 1);
        if (kind === 0) {
          ctx.fillStyle = '#f4f4f0'; // paper cup
          ctx.fillRect(px - 2, py - 4, 4, 4);
          ctx.fillStyle = '#d9453f';
          ctx.fillRect(px - 2, py - 3, 4, 1);
          ctx.fillStyle = '#c4c4bc';
          ctx.fillRect(px - 2, py - 4, 4, 1);
        } else if (kind === 1) {
          const ci = (tile + k) % WRAPPERS.length;
          ctx.fillStyle = WRAPPERS[ci]; // sweet wrapper
          ctx.fillRect(px - 3, py - 2, 6, 2);
          ctx.fillStyle = WRAPPERS_L[ci];
          ctx.fillRect(px - 2, py - 2, 2, 1);
        } else {
          ctx.fillStyle = '#f4efe0'; // scrunched paper
          ctx.fillRect(px - 2, py - 3, 4, 3);
          ctx.fillStyle = '#cfc8b4';
          ctx.fillRect(px - 1, py - 2, 3, 1);
        }
      }
    }
  }

  /** A coloured ring on the floor under a patient: green content, red about to storm out. */
  private moodRing(x: number, y: number, happiness: number): void {
    const ctx = this.ctx;
    const color = happiness > 0.7 ? '#58d068' : happiness > 0.45 ? '#ffd24a' : happiness > 0.25 ? '#ff9a3c' : '#e0302a';
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, 12, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y, 12, 6, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  /**
   * Floor preview of what an item about to be placed would reach: a radiator's warmth (spreading through the same room and
   * its doors, as the sim does) or a litter bin's catchment (corridor tiles within BIN_RANGE).
   */
  private drawReach(world: World, hx: number, hy: number, radiator: boolean): void {
    const grid = world.grid;
    if (!grid.inBounds(hx, hy)) return;
    const key = (radiator ? 'r' : 'b') + hx + ',' + hy + ',' + grid.version;
    const r = this.reach;
    if (r.key !== key) {
      r.key = key;
      r.tiles.length = 0;
      r.dist.length = 0;
      if (radiator) {
        if (grid.isOwned(hx, hy)) this.spreadHeat(world, hx, hy);
      } else {
        for (let dy = -BIN_RANGE; dy <= BIN_RANGE; dy++) {
          for (let dx = -BIN_RANGE; dx <= BIN_RANGE; dx++) {
            if (Math.abs(dx) + Math.abs(dy) > BIN_RANGE) continue;
            const x = hx + dx;
            const y = hy + dy;
            if (!grid.inBounds(x, y) || !grid.owned[grid.idx(x, y)] || grid.room[grid.idx(x, y)] !== 0) continue;
            r.tiles.push(grid.idx(x, y));
            r.dist.push(0);
          }
        }
      }
    }
    for (let i = 0; i < r.tiles.length; i++) {
      const t = r.tiles[i];
      this.diamond(t % grid.w, (t / grid.w) | 0, radiator ? RADIUS_PAL[Math.min(RADIUS_PAL.length - 1, r.dist[i])] : 'rgba(80,208,192,0.32)');
    }
    this.outlineRect(hx, hy, 1, 1, radiator ? '#ff9a3c' : '#50d0c0', 2);
  }

  /** Breadth-first spread of a radiator's heat, the way heat.ts does it. */
  private spreadHeat(world: World, hx: number, hy: number): void {
    const grid = world.grid;
    const n = grid.w * grid.h;
    if (this.reachSeen.length !== n) {
      this.reachSeen = new Int16Array(n);
      this.reachQueue = new Int32Array(n);
    }
    const seen = this.reachSeen;
    const queue = this.reachQueue;
    seen.fill(-1);
    const start = grid.idx(hx, hy);
    seen[start] = 0;
    queue[0] = start;
    let head = 0;
    let tail = 1;
    const r = this.reach;
    const dirs: [number, number, 'n' | 'e' | 's' | 'w'][] = [
      [0, -1, 'n'],
      [1, 0, 'e'],
      [0, 1, 's'],
      [-1, 0, 'w'],
    ];
    while (head < tail) {
      const t = queue[head++];
      const d = seen[t];
      r.tiles.push(t);
      r.dist.push(d);
      if (d + 1 >= RADIATOR_RADIUS) continue;
      const tx = t % grid.w;
      const ty = (t / grid.w) | 0;
      for (const [dx, dy, side] of dirs) {
        const nx = tx + dx;
        const ny = ty + dy;
        if (!grid.isOwned(nx, ny)) continue;
        const ni = grid.idx(nx, ny);
        if (seen[ni] !== -1) continue;
        if (grid.room[t] !== grid.room[ni] && !grid.hasDoor(tx, ty, side)) continue;
        seen[ni] = d + 1;
        queue[tail++] = ni;
      }
    }
  }

  /** Smoke, sparks and markers over machines, drawn on top of everything; plus the maintenance overlay's bars. */
  private drawMachineFx(world: World): void {
    const ctx = this.ctx;
    const tick = world.tick;
    const maint = this.view === 'maint';
    for (let i = 0; i < this.mach.length; i++) {
      const o = this.mach[i];
      const def = world.content.objects[o.def];
      if (!def) continue;
      const cond = o.condition ?? 1;
      const str = o.strength ?? 1;
      const fixing = (o.fixing ?? 0) > 0;
      const c = tileToScreen(o.x + footW(def, o.rot ?? 0) / 2, o.y + footH(def, o.rot ?? 0) / 2);
      const sx = Math.round(c.sx);
      const top = Math.round(c.sy) - def.height;
      const smoky = !fixing && (o.broken || cond < 0.35);
      if (smoky) this.smoke(sx, top, tick, o.id, !!o.broken);
      if (this.quakeK > 0) this.dust(sx, top, o.id, this.quakeK);
      const lift = maint ? 12 : 0;
      if (fixing) this.wrench(sx, top - 22 - lift, tick);
      else if (o.broken) this.warning(sx, top - 24 - lift, tick);
      if (maint) {
        const W = 30;
        const by = top - 10;
        ctx.fillStyle = o.broken ? '#e0302a' : '#121a20';
        ctx.fillRect(sx - W / 2 - 2, by - 2, W + 4, 8);
        ctx.fillStyle = '#34444f';
        ctx.fillRect(sx - W / 2, by, W, 4);
        ctx.fillStyle = '#6b8396'; // how high repairs can still take it
        ctx.fillRect(sx - W / 2, by, Math.round(W * str), 4);
        ctx.fillStyle = cond > 0.5 ? '#58b368' : cond > 0.25 ? '#e0a030' : '#d9453f';
        ctx.fillRect(sx - W / 2, by, Math.round(W * cond), 4);
        if (str < REPLACE_BELOW && def.replaceCost !== undefined) {
          ctx.fillStyle = '#ffe27a';
          ctx.fillRect(sx + W / 2 + 4, by - 2, 5, 8); // a flag: worn out, replace it
          ctx.fillStyle = '#121a20';
          ctx.fillRect(sx + W / 2 + 6, by, 1, 4);
        }
      }
    }
  }

  /** Puffs of dust shaken loose from a machine during a tremor. */
  private dust(sx: number, top: number, id: number, k: number): void {
    const ctx = this.ctx;
    const t = performance.now() / 45;
    for (let j = 0; j < 5; j++) {
      const ph = ((t + j * 5 + id * 3) % 26) / 26;
      const px = Math.round(sx + (j - 2) * 6 + Math.sin(t * 0.3 + j + id) * 2);
      const py = Math.round(top + 10 - ph * 20);
      const sz = 3 + Math.floor(ph * 4);
      ctx.globalAlpha = Math.max(0, 0.75 * (1 - ph) * (0.35 + 0.65 * k));
      ctx.fillStyle = j % 2 === 0 ? '#c9b88a' : '#e8dcc0';
      ctx.fillRect(px - (sz >> 1), py - (sz >> 1), sz, sz);
    }
    ctx.globalAlpha = 1;
  }

  private smoke(sx: number, top: number, tick: number, id: number, heavy: boolean): void {
    const ctx = this.ctx;
    if (heavy) {
      for (let k = 0; k < 5; k++) {
        const ph = ((tick * 0.5 + k * 8 + id * 5) % 40) / 40;
        const px = Math.round(sx + Math.sin(tick * 0.12 + k * 2 + id) * 3 + (k - 2) * 2 + ph * 4);
        const py = Math.round(top - ph * 28);
        const sz = 3 + Math.floor(ph * 5);
        ctx.globalAlpha = 0.8 * (1 - ph);
        ctx.fillStyle = k % 2 === 0 ? '#44444a' : '#6a6a72';
        ctx.fillRect(px - (sz >> 1), py - (sz >> 1), sz, sz);
      }
      ctx.globalAlpha = 1;
      if ((tick + id) % 9 < 2) {
        ctx.fillStyle = '#ffe27a';
        ctx.fillRect(sx - 6 + ((tick + id) % 5) * 3, top + 2 + (tick % 3) * 3, 2, 2);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(sx + 4 - ((tick * 3) % 7), top + 6, 1, 1);
      }
      return;
    }
    // Worn: an occasional wisp and a spark.
    const t = (tick + id * 7) % 70;
    if (t < 24) {
      const ph = t / 24;
      const px = Math.round(sx + Math.sin(tick * 0.2 + id) * 2 + ph * 2);
      const py = Math.round(top - ph * 18);
      const sz = 2 + Math.floor(ph * 3);
      ctx.globalAlpha = 0.65 * (1 - ph);
      ctx.fillStyle = '#8a8a92';
      ctx.fillRect(px - (sz >> 1), py - (sz >> 1), sz, sz);
      ctx.globalAlpha = 1;
    }
    if ((tick + id * 3) % 53 < 2) {
      ctx.fillStyle = '#ffe27a';
      ctx.fillRect(sx - 4 + ((tick + id) % 4) * 3, top + 4, 2, 2);
    }
  }

  /** A red warning triangle with an exclamation mark, bobbing above a broken machine. */
  private warning(sx: number, y0: number, tick: number): void {
    const ctx = this.ctx;
    y0 -= (tick >> 2) % 2;
    ctx.fillStyle = '#121a20';
    for (let r = -1; r <= 11; r++) {
      const w = 4 + r;
      ctx.fillRect(sx - (w >> 1) - 1, y0 + r, w + 2, 1);
    }
    ctx.fillStyle = (tick >> 3) % 2 === 0 ? '#e0453f' : '#ff7a6a';
    for (let r = 0; r <= 10; r++) {
      const w = 2 + r;
      ctx.fillRect(sx - (w >> 1), y0 + r, w, 1);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(sx - 1, y0 + 4, 2, 4);
    ctx.fillRect(sx - 1, y0 + 9, 2, 1);
  }

  /** A little spanner badge over a machine somebody is fixing. */
  private wrench(sx: number, y0: number, tick: number): void {
    const ctx = this.ctx;
    const bx = sx - 6;
    const by = y0 - ((tick >> 2) % 2);
    ctx.fillStyle = '#121a20';
    ctx.fillRect(bx - 1, by - 1, 14, 14);
    ctx.fillRect(sx - 1, by + 13, 3, 2);
    ctx.fillStyle = '#fdf7e6';
    ctx.fillRect(bx, by, 12, 12);
    ctx.fillRect(sx - 1, by + 12, 2, 2);
    ctx.fillStyle = '#6a727c';
    for (let i = 0; i < 5; i++) ctx.fillRect(bx + 7 - i, by + 4 + i, 2, 2);
    ctx.fillStyle = '#8d99a6';
    ctx.fillRect(bx + 6, by + 1, 4, 4);
    ctx.fillRect(bx + 5, by + 2, 1, 2);
    ctx.fillRect(bx + 10, by + 2, 1, 2);
    ctx.fillStyle = '#fdf7e6';
    ctx.fillRect(bx + 8, by + 1, 2, 2);
  }

  // ---- walls --------------------------------------------------------------

  /**
   * Wall on the edge between P (behind) and Q (in front). 0 = none, 1 = low, 2 = tall.
   * Walls in front of a room, or along the front of the building, are low so interiors stay visible.
   */
  private wallKind(world: World, px: number, py: number, qx: number, qy: number): 0 | 1 | 2 {
    const grid = world.grid;
    const po = grid.isOwned(px, py);
    const qo = grid.isOwned(qx, qy);
    if (!po && !qo) return 0;
    if (po && qo && grid.roomAt(px, py) === grid.roomAt(qx, qy)) return 0;
    if (!qo) return 1;
    if (po && grid.roomAt(px, py) !== 0) return 1;
    return 2;
  }

  private wall(x: number, y: number, side: Side, tall: boolean, door: boolean): void {
    const ctx = this.ctx;
    const [a, b] = edgePoints(x, y, side);
    const h = tall ? WALL_TALL : WALL_LOW;
    const face = side === 'n' ? '#f4eddc' : '#d9cfb8';

    if (door) {
      // Leave the opening clear: two posts, plus a lintel on tall walls.
      const post = (p: { sx: number; sy: number }) => {
        ctx.fillStyle = '#8a5a34';
        ctx.fillRect(p.sx - 2, p.sy - Math.max(h, 14), 4, Math.max(h, 14));
      };
      post(a);
      post(b);
      if (tall) {
        ctx.strokeStyle = '#8a5a34';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy - h + 2);
        ctx.lineTo(b.sx, b.sy - h + 2);
        ctx.stroke();
      }
      return;
    }

    ctx.fillStyle = face;
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy);
    ctx.lineTo(b.sx, b.sy);
    ctx.lineTo(b.sx, b.sy - h);
    ctx.lineTo(a.sx, a.sy - h);
    ctx.closePath();
    ctx.fill();

    // Cap and skirting.
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#7d8f9c';
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy - h);
    ctx.lineTo(b.sx, b.sy - h);
    ctx.stroke();
    ctx.strokeStyle = '#a89c80';
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy);
    ctx.lineTo(b.sx, b.sy);
    ctx.stroke();
  }
}

/** Fractional tile position of a person's feet (tile centres are at +0.5). */
export function personPos(world: World, p: Person): { fx: number; fy: number } {
  let fx = p.x + 0.5;
  let fy = p.y + 0.5;
  if (p.path.length > 0) {
    const next = p.path[0];
    fx += ((next % world.grid.w) - p.x) * p.progress;
    fy += (((next / world.grid.w) | 0) - p.y) * p.progress;
  }
  return { fx, fy };
}

/** Screen endpoints of the `side` edge of tile (x, y). */
function edgePoints(x: number, y: number, side: Side): [{ sx: number; sy: number }, { sx: number; sy: number }] {
  switch (side) {
    case 'n':
      return [tileToScreen(x, y), tileToScreen(x + 1, y)];
    case 'w':
      return [tileToScreen(x, y), tileToScreen(x, y + 1)];
    case 's':
      return [tileToScreen(x, y + 1), tileToScreen(x + 1, y + 1)];
    case 'e':
      return [tileToScreen(x + 1, y), tileToScreen(x + 1, y + 1)];
  }
}
