import type { SimEvent } from '../sim/types';
import { tileToScreen } from './iso';

interface FloatText {
  text: string;
  sx: number;
  sy: number;
  age: number;
  life: number;
  color: string;
}

interface Particle {
  sx: number;
  sy: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  color: string;
}

interface Marker {
  kind: 'died' | 'gaveUp' | 'sentHome' | 'broke';
  sx: number;
  sy: number;
  age: number;
  life: number;
}

const SPARK = ['#ffe27a', '#7fe08a', '#ffffff', '#7fd0ff'];

/** Short-lived floating text, bursts and markers. Positions are stored in world-screen space and drawn in CSS pixels. */
export class Effects {
  private texts: FloatText[] = [];
  private parts: Particle[] = [];
  private marks: Marker[] = [];

  clear(): void {
    this.texts.length = 0;
    this.parts.length = 0;
    this.marks.length = 0;
  }

  handle(e: SimEvent): void {
    switch (e.type) {
      case 'money': {
        const { sx, sy } = tileToScreen(e.x + 0.5, e.y + 0.5);
        const amt = Math.round(e.amount);
        if (amt === 0) return;
        const text = (amt > 0 ? '+$' : '-$') + Math.abs(amt).toLocaleString('en-US');
        this.texts.push({ text, sx, sy: sy - 34, age: 0, life: 1.6, color: amt > 0 ? '#9bf08a' : '#ff8a80' });
        break;
      }
      case 'cured': {
        const { sx, sy } = tileToScreen(e.x + 0.5, e.y + 0.5);
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2 + Math.random() * 0.4;
          const sp = 30 + Math.random() * 40;
          this.parts.push({
            sx,
            sy: sy - 20,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp * 0.7 - 30,
            age: 0,
            life: 0.7 + Math.random() * 0.4,
            color: SPARK[i % SPARK.length],
          });
        }
        this.texts.push({ text: 'Cured!', sx, sy: sy - 44, age: 0, life: 1.2, color: '#ffe27a' });
        break;
      }
      case 'died':
      case 'gaveUp':
      case 'sentHome': {
        const { sx, sy } = tileToScreen(e.x + 0.5, e.y + 0.5);
        this.marks.push({ kind: e.type, sx, sy: sy - 24, age: 0, life: 2.4 });
        break;
      }
      case 'machineBroke': {
        const { sx, sy } = tileToScreen(e.x + 0.5, e.y + 0.5);
        this.marks.push({ kind: 'broke', sx, sy: sy - 44, age: 0, life: 2.4 });
        this.texts.push({ text: 'Broke down!', sx, sy: sy - 62, age: 0, life: 1.6, color: '#ff8a80' });
        break;
      }
      case 'machineRepaired': {
        const { sx, sy } = tileToScreen(e.x + 0.5, e.y + 0.5);
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2 + Math.random() * 0.4;
          const sp = 20 + Math.random() * 30;
          this.parts.push({
            sx,
            sy: sy - 26,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp * 0.7 - 24,
            age: 0,
            life: 0.5 + Math.random() * 0.4,
            color: i % 3 === 0 ? '#ffffff' : i % 3 === 1 ? '#ffe27a' : '#9bf08a',
          });
        }
        this.texts.push({ text: 'Repaired', sx, sy: sy - 50, age: 0, life: 1.2, color: '#9bf08a' });
        break;
      }
      default:
        break;
    }
  }

  update(dt: number): void {
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.age += dt;
      if (t.age >= t.life) this.texts.splice(i, 1);
    }
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.age += dt;
      p.sx += p.vx * dt;
      p.sy += p.vy * dt;
      p.vy += 90 * dt;
      if (p.age >= p.life) this.parts.splice(i, 1);
    }
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i];
      m.age += dt;
      if (m.age >= m.life) this.marks.splice(i, 1);
    }
  }

  draw(ctx: CanvasRenderingContext2D, camX: number, camY: number, zoom: number): void {
    const cx = Math.round(camX);
    const cy = Math.round(camY);
    for (const p of this.parts) {
      ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
      ctx.fillStyle = p.color;
      const s = Math.max(2, Math.round(3 * zoom));
      ctx.fillRect(Math.round(cx + p.sx * zoom), Math.round(cy + p.sy * zoom), s, s);
    }
    for (const m of this.marks) {
      const k = m.age / m.life;
      ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
      const x = Math.round(cx + m.sx * zoom);
      const y = Math.round(cy + (m.sy - k * 14) * zoom);
      const u = Math.max(1, Math.round(zoom * 2));
      if (m.kind === 'died') {
        ctx.fillStyle = '#121a20';
        ctx.fillRect(x - 4 * u, y - 6 * u, 8 * u, 12 * u);
        ctx.fillStyle = '#b8c2cc';
        ctx.fillRect(x - 3 * u, y - 5 * u, 6 * u, 10 * u);
        ctx.fillStyle = '#4a5560';
        ctx.fillRect(x - u, y - 4 * u, 2 * u, 7 * u);
        ctx.fillRect(x - 2 * u, y - 3 * u, 4 * u, 2 * u);
      } else if (m.kind === 'broke') {
        // A dark tag with a yellow lightning bolt.
        ctx.fillStyle = '#121a20';
        ctx.fillRect(x - 5 * u, y - 6 * u, 10 * u, 12 * u);
        ctx.fillStyle = '#d9453f';
        ctx.fillRect(x - 4 * u, y - 5 * u, 8 * u, 10 * u);
        ctx.fillStyle = '#ffd24a';
        ctx.fillRect(x, y - 4 * u, 2 * u, 3 * u);
        ctx.fillRect(x - 2 * u, y - u, 4 * u, 2 * u);
        ctx.fillRect(x - 2 * u, y + u, 2 * u, 3 * u);
      } else if (m.kind === 'sentHome') {
        // A little house with a door, on a blue tag.
        ctx.fillStyle = '#121a20';
        ctx.fillRect(x - 5 * u, y - 5 * u, 10 * u, 10 * u);
        ctx.fillStyle = '#4f8fd9';
        ctx.fillRect(x - 4 * u, y - 4 * u, 8 * u, 8 * u);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x - 3 * u, y - u, 6 * u, 4 * u); // walls
        ctx.fillRect(x - 2 * u, y - 2 * u, 4 * u, u); // roof steps
        ctx.fillRect(x - u, y - 3 * u, 2 * u, u);
        ctx.fillStyle = '#d9453f';
        ctx.fillRect(x - u, y + u, 2 * u, 2 * u); // door
      } else {
        ctx.fillStyle = '#121a20';
        ctx.fillRect(x - 4 * u, y - 4 * u, 8 * u, 8 * u);
        ctx.fillStyle = '#e0625c';
        ctx.fillRect(x - 3 * u, y - 3 * u, 6 * u, 6 * u);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x - u, y - 2 * u, 2 * u, 3 * u);
        ctx.fillRect(x - u, y + u, 2 * u, u);
      }
    }
    ctx.font = 'bold 13px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#121a20';
    for (const t of this.texts) {
      const k = t.age / t.life;
      ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      const x = Math.round(cx + t.sx * zoom);
      const y = Math.round(cy + (t.sy - k * 30) * zoom);
      ctx.strokeText(t.text, x, y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, x, y);
    }
    ctx.textAlign = 'start';
    ctx.globalAlpha = 1;
  }
}
