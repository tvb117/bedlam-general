import { h } from './state';

/** Small pixel icons for cards and screens, drawn from rectangles on a 16x16 grid and scaled up with crisp edges. */

type Rect = [number, number, number, number, string];

function make(rects: Rect[], scale: number, cls = ''): HTMLCanvasElement {
  const cv = h('canvas', 'pxicon' + (cls ? ' ' + cls : ''));
  cv.width = 16;
  cv.height = 16;
  cv.style.width = 16 * scale + 'px';
  cv.style.height = 16 * scale + 'px';
  const c = cv.getContext('2d')!;
  for (const [x, y, w, hh, col] of rects) {
    c.fillStyle = col;
    c.fillRect(x, y, w, hh);
  }
  return cv;
}

const INK = '#121a20';

const SIREN: Rect[] = [
  [2, 13, 12, 2, INK],
  [3, 12, 10, 2, '#6b7a88'],
  [3, 5, 10, 8, INK],
  [4, 6, 8, 6, '#e0453f'],
  [5, 5, 6, 1, '#e0453f'],
  [6, 7, 2, 3, '#ffb4a8'],
  [7, 1, 2, 2, '#ffd24a'],
  [1, 5, 2, 1, '#ffd24a'],
  [13, 5, 2, 1, '#ffd24a'],
  [3, 2, 2, 1, '#ffd24a'],
  [11, 2, 2, 1, '#ffd24a'],
];

const GERM: Rect[] = [
  [7, 0, 2, 3, '#4f8f2a'],
  [7, 13, 2, 3, '#4f8f2a'],
  [0, 7, 3, 2, '#4f8f2a'],
  [13, 7, 3, 2, '#4f8f2a'],
  [2, 2, 2, 2, '#4f8f2a'],
  [12, 2, 2, 2, '#4f8f2a'],
  [2, 12, 2, 2, '#4f8f2a'],
  [12, 12, 2, 2, '#4f8f2a'],
  [4, 2, 8, 12, '#4f8f2a'],
  [2, 4, 12, 8, '#4f8f2a'],
  [4, 3, 8, 10, '#8fd05a'],
  [3, 4, 10, 8, '#8fd05a'],
  [5, 4, 3, 2, '#d4f09a'],
  [5, 7, 2, 3, INK],
  [9, 7, 2, 3, INK],
  [5, 11, 6, 1, INK],
];

const CLIPBOARD: Rect[] = [
  [3, 2, 10, 14, INK],
  [4, 3, 8, 12, '#a8703a'],
  [5, 5, 6, 9, '#fdf7e6'],
  [6, 0, 4, 4, INK],
  [7, 1, 2, 2, '#8d99a6'],
  [6, 7, 4, 1, '#7b8fa8'],
  [6, 9, 3, 1, '#7b8fa8'],
  [6, 11, 1, 1, '#58b368'],
  [7, 12, 1, 1, '#58b368'],
  [8, 11, 1, 1, '#58b368'],
];

const RUMBLE: Rect[] = [
  [1, 13, 14, 2, '#8a6a4a'],
  [7, 2, 2, 3, INK],
  [6, 5, 2, 3, INK],
  [8, 8, 2, 3, INK],
  [6, 11, 2, 3, INK],
  [2, 9, 3, 2, '#c9b88a'],
  [11, 8, 3, 2, '#c9b88a'],
  [3, 6, 2, 2, '#e8dcc0'],
  [12, 4, 2, 2, '#e8dcc0'],
];

const COIN: Rect[] = [
  [5, 1, 6, 14, INK],
  [2, 4, 12, 8, INK],
  [3, 3, 10, 10, INK],
  [5, 2, 6, 12, '#ffd24a'],
  [3, 4, 10, 8, '#ffd24a'],
  [4, 3, 8, 10, '#ffd24a'],
  [5, 4, 3, 2, '#fff3b0'],
  [7, 5, 2, 6, '#a8842a'],
  [6, 6, 4, 1, '#a8842a'],
  [6, 9, 4, 1, '#a8842a'],
];

const SYRINGE: Rect[] = [
  [11, 1, 4, 2, INK],
  [12, 3, 2, 3, INK],
  [4, 5, 9, 4, INK],
  [5, 6, 7, 2, '#ffffff'],
  [7, 6, 4, 2, '#7fe08a'],
  [1, 6, 4, 2, '#8d99a6'],
  [0, 7, 2, 1, '#8d99a6'],
  [12, 4, 2, 1, '#8d99a6'],
  [10, 4, 1, 6, INK],
];

export type EventIcon = 'emergency' | 'epidemic' | 'inspection' | 'quake' | 'raise' | 'research' | 'quit';

const RESEARCH: Rect[] = [
  [5, 1, 6, 3, INK],
  [6, 2, 4, 1, '#cfe9f5'],
  [6, 4, 4, 4, INK],
  [3, 8, 10, 7, INK],
  [4, 9, 8, 5, '#8fd8ff'],
  [6, 4, 1, 4, '#cfe9f5'],
  [9, 4, 1, 4, '#cfe9f5'],
  [5, 11, 2, 1, '#ffffff'],
  [9, 10, 1, 1, '#ffffff'],
  [4, 13, 8, 1, '#4f8fd9'],
];

const QUIT: Rect[] = [
  [2, 1, 6, 14, INK],
  [3, 2, 4, 12, '#a8703a'],
  [6, 8, 1, 1, '#ffd24a'],
  [8, 6, 3, 4, INK],
  [10, 4, 2, 8, INK],
  [12, 6, 2, 4, INK],
  [9, 7, 5, 2, '#ffe27a'],
  [10, 5, 2, 6, '#ffe27a'],
  [12, 7, 2, 2, '#ffe27a'],
];

const ICONS: Record<EventIcon, Rect[]> = {
  emergency: SIREN,
  epidemic: GERM,
  inspection: CLIPBOARD,
  quake: RUMBLE,
  raise: COIN,
  research: RESEARCH,
  quit: QUIT,
};

export function eventIcon(kind: EventIcon, scale = 2): HTMLCanvasElement {
  return make(ICONS[kind], scale);
}

/** A little syringe, for the vaccination hints. */
export function syringeIcon(scale = 2): HTMLCanvasElement {
  return make(SYRINGE, scale);
}

// ---- awards -------------------------------------------------------------------------

function trophy(cup: string, shine: string, base: string): Rect[] {
  return [
    [3, 1, 10, 9, INK],
    [1, 2, 3, 6, INK],
    [12, 2, 3, 6, INK],
    [4, 2, 8, 7, cup],
    [2, 3, 2, 4, cup],
    [12, 3, 2, 4, cup],
    [3, 4, 1, 2, INK],
    [12, 4, 1, 2, INK],
    [5, 3, 1, 4, shine],
    [7, 4, 2, 2, '#d9453f'],
    [5, 9, 6, 1, cup],
    [7, 10, 2, 3, INK],
    [7, 10, 2, 2, cup],
    [3, 13, 10, 3, INK],
    [4, 13, 8, 2, base],
    [4, 13, 8, 1, shine],
  ];
}

function rosette(body: string, ring: string, ribA: string, ribB: string): Rect[] {
  return [
    [3, 11, 4, 5, INK],
    [9, 11, 4, 5, INK],
    [4, 11, 2, 4, ribA],
    [10, 11, 2, 4, ribB],
    [5, 0, 6, 12, INK],
    [2, 3, 12, 6, INK],
    [3, 2, 10, 8, INK],
    [5, 1, 6, 10, ring],
    [3, 3, 10, 6, ring],
    [4, 2, 8, 8, ring],
    [5, 3, 6, 6, body],
    [7, 5, 2, 2, '#ffd24a'],
    [5, 3, 2, 1, '#ffffff'],
  ];
}

function wilted(): Rect[] {
  return [
    [2, 10, 4, 6, INK],
    [10, 10, 4, 6, INK],
    [3, 10, 2, 5, '#6f5a3a'],
    [11, 10, 2, 5, '#6f5a3a'],
    [5, 1, 6, 11, INK],
    [2, 3, 12, 7, INK],
    [3, 2, 10, 9, INK],
    [5, 2, 6, 9, '#8a7a5a'],
    [3, 4, 10, 5, '#8a7a5a'],
    [4, 3, 8, 7, '#8a7a5a'],
    [5, 5, 2, 2, INK],
    [9, 5, 2, 2, INK],
    [6, 9, 4, 1, INK],
    [5, 10, 1, 1, INK],
    [10, 10, 1, 1, INK],
    [9, 3, 2, 1, '#a89a78'],
  ];
}

const PRIZE_LOOKS: Rect[][] = [
  trophy('#ffd24a', '#fff3b0', '#a8642a'),
  rosette('#4f8fd9', '#cfe9f5', '#3c74b8', '#d9453f'),
  trophy('#cfd8df', '#ffffff', '#6b7a88'),
  rosette('#58b368', '#d6f2d2', '#3f8f4a', '#e0a030'),
];

/** A trophy or rosette for an award; the look depends on the award id, so each prize keeps its own. */
export function awardIcon(id: string, kind: 'prize' | 'booby', scale = 3): HTMLCanvasElement {
  if (kind === 'booby') return make(wilted(), scale, 'booby');
  let n = 0;
  for (let i = 0; i < id.length; i++) n = (n * 31 + id.charCodeAt(i)) >>> 0;
  return make(PRIZE_LOOKS[n % PRIZE_LOOKS.length], scale, 'prize');
}
