/** Pests: little original scuttlebugs that come when the floors get filthy. Drawn from rectangles like the people. */

const BODIES = ['#7a5a8a', '#9a6a3a', '#5f8a4a', '#9a4a4a'];

function lighten(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.min(255, Math.max(0, v + amount));
  return '#' + ((c(n >> 16) << 16) | (c((n >> 8) & 255) << 8) | c(n & 255)).toString(16).padStart(6, '0');
}

/** (x, y) is the point on the floor under the critter. `dir` is +1 when it faces right, -1 when left. */
export function drawPest(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: number,
  moving: boolean,
  tick: number,
  look: number,
): void {
  x = Math.round(x);
  y = Math.round(y);
  const body = BODIES[look % BODIES.length];
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(x, y, 6, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Six legs in two alternating sets: the wiggle.
  ctx.fillStyle = '#2b2118';
  for (let i = 0; i < 3; i++) {
    const lx = x - 4 + i * 3;
    const w1 = moving ? (tick + i) % 2 : 0;
    const w2 = moving ? (tick + i + 1) % 2 : 0;
    ctx.fillRect(lx, y - 3, 1, 3 - w1);
    ctx.fillRect(lx + 1, y - 3, 1, 3 - w2);
  }

  // Fuzzy back, belly, highlight.
  ctx.fillStyle = body;
  ctx.fillRect(x - 5, y - 7, 10, 4);
  ctx.fillRect(x - 4, y - 8, 8, 1);
  ctx.fillStyle = lighten(body, -35);
  ctx.fillRect(x - 4, y - 4, 8, 1);
  ctx.fillStyle = lighten(body, 40);
  ctx.fillRect(x - 3, y - 7, 3, 1);
  ctx.fillStyle = lighten(body, -20);
  ctx.fillRect(dir > 0 ? x - 5 : x + 4, y - 9, 1, 2); // bristles on the back
  ctx.fillRect(dir > 0 ? x - 3 : x + 2, y - 9, 1, 1);

  // Head, eye and feelers on the leading end.
  const hx = dir > 0 ? x + 4 : x - 8;
  ctx.fillStyle = body;
  ctx.fillRect(hx, y - 8, 4, 5);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(dir > 0 ? hx + 2 : hx, y - 7, 2, 2);
  ctx.fillStyle = '#121a20';
  ctx.fillRect(dir > 0 ? hx + 3 : hx, y - 7, 1, 2);
  ctx.fillStyle = '#2b2118';
  const wig = moving ? (tick >> 1) % 2 : 0;
  ctx.fillRect(hx + (dir > 0 ? 3 : 0), y - 11 + wig, 1, 3);
  ctx.fillRect(hx + (dir > 0 ? 1 : 2), y - 10 - wig + 1, 1, 2);
}
