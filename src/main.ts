import { App } from './ui/app';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const app = new App(canvas);
app.run();

// Toasts sit just above the build bar, whatever height it has.
const bottom = document.getElementById('bottom');
if (bottom) {
  const place = () => {
    document.documentElement.style.setProperty('--bottom-h', `${bottom.offsetHeight}px`);
    // Everything that hangs from the top stops this far above the screen's bottom edge (bar height, its margin and a gap).
    document.documentElement.style.setProperty('--above-bottom', `${bottom.offsetHeight + 16}px`);
  };
  new ResizeObserver(place).observe(bottom);
  window.addEventListener('resize', place);
  place();
}

// The HUD wraps onto more rows in narrow windows; keep the side panels just below it.
const hud = document.getElementById('hud');
if (hud) {
  const place = () => document.documentElement.style.setProperty('--below-hud', `${hud.offsetTop + hud.offsetHeight + 6}px`);
  new ResizeObserver(place).observe(hud);
  place();
}
