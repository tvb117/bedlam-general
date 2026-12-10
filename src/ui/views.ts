import type { ViewMode } from '../render/renderer';
import { warmthWord } from './describe';
import { bar, gauge, h, setter, type Game } from './state';

export interface Views {
  /** Forget cached readings when a new game starts. */
  rebind(): void;
  update(now: number): void;
}

type View = Exclude<ViewMode, 'none'>;

const VIEWS: { id: View; label: string; key: string; tip: string }[] = [
  { id: 'heat', label: 'Warmth', key: 'F1', tip: 'Tint the floor by temperature (F1)' },
  { id: 'happy', label: 'Mood', key: 'F2', tip: 'Ring each patient by how happy they are (F2)' },
  { id: 'clean', label: 'Clean', key: 'F3', tip: 'Highlight litter and messes (F3)' },
  { id: 'maint', label: 'Repairs', key: 'F4', tip: 'Show the condition of every machine (F4)' },
];

const LEGEND: Record<View, string> = {
  heat: '',
  happy: 'Rings under patients: green happy, yellow waiting, orange fed up, red about to leave.',
  clean: 'Yellow: rubbish. Red: messes. Handymen sweep when they have nothing to repair; a bin nearby cuts down litter.',
  maint: 'Bars show machine condition; the pale part is how far repairs can still restore it. Red outline: broken. Flag: worn out, replace it.',
};

/** The "Views" panel under the goals: overlay toggles, a legend, and the hospital's temperature and cleanliness read-outs. */
export function createViews(game: Game): Views {
  const { ui, renderer } = game;
  const root = document.getElementById('env')!;
  root.textContent = '';

  const title = h('div', 'ptitle small-title');
  title.appendChild(h('span', '', 'Views'));
  root.appendChild(title);
  const btnRow = h('div', 'viewbtns');
  const btns = new Map<View, HTMLButtonElement>();
  for (const v of VIEWS) {
    const b = h('button', 'viewbtn', v.label);
    b.title = v.tip;
    b.addEventListener('click', () => ui.toggleView(v.id));
    const k = h('span', 'key', v.key);
    b.appendChild(k);
    btnRow.appendChild(b);
    btns.set(v.id, b);
  }
  root.appendChild(btnRow);

  const legend = h('div', 'legend hidden');
  const heatLegend = h('div');
  heatLegend.appendChild(h('div', 'hl-bar'));
  const labels = h('div', 'hl-labels');
  labels.append(h('span', '', 'cold'), h('span', '', 'comfortable'), h('span', '', 'hot'));
  heatLegend.appendChild(labels);
  heatLegend.appendChild(h('div', 'small', 'Radiators are outlined in yellow.'));
  const legendText = h('div', 'small');
  legend.append(heatLegend, legendText);
  root.appendChild(legend);

  const tempRow = h('div', 'line');
  tempRow.appendChild(h('span', 'lbl', 'Temperature'));
  const tempVal = h('span', 'val small');
  const tempGauge = gauge();
  tempRow.append(tempVal, tempGauge.el);
  root.appendChild(tempRow);
  const setTemp = setter(tempVal);

  const cleanRow = h('div', 'line');
  cleanRow.appendChild(h('span', 'lbl', 'Cleanliness'));
  const cleanVal = h('span', 'val small');
  const cleanBar = bar('clean');
  cleanRow.append(cleanVal, cleanBar.el);
  root.appendChild(cleanRow);
  const setClean = setter(cleanVal);

  let lastView: ViewMode | '' = '';
  let last = 0;
  let avgSrc: Float32Array | null = null;
  let avgOwned = -1;
  let avg = 0.5;
  let tempClass = '';
  let cleanClass = '';

  function averageWarmth(): number {
    const world = game.world;
    const data = world.heatMap();
    const owned = world.ownedPlots.length;
    if (data !== avgSrc || owned !== avgOwned) {
      avgSrc = data;
      avgOwned = owned;
      const own = world.grid.owned;
      let sum = 0;
      let n = 0;
      for (let i = 0; i < data.length; i++) {
        if (own[i] === 1) {
          sum += data[i];
          n++;
        }
      }
      avg = n > 0 ? sum / n : 0.5;
    }
    return avg;
  }

  return {
    rebind() {
      avgSrc = null;
      avgOwned = -1;
      last = 0;
      lastView = '';
    },
    update(now) {
      renderer.view = ui.view;
      if (ui.view !== lastView) {
        lastView = ui.view;
        for (const [v, b] of btns) b.classList.toggle('active', v === ui.view);
        legend.classList.toggle('hidden', ui.view === 'none');
        heatLegend.style.display = ui.view === 'heat' ? '' : 'none';
        legendText.style.display = ui.view === 'heat' || ui.view === 'none' ? 'none' : '';
        if (ui.view !== 'none' && ui.view !== 'heat') legendText.textContent = LEGEND[ui.view];
      }
      if (now - last < 250) return;
      last = now;
      const world = game.world;
      const t = averageWarmth();
      const word = warmthWord(t);
      setTemp(word);
      tempGauge.set(t);
      const tc = t < 0.4 ? 'cold' : t > 0.7 ? 'hot' : 'ok';
      if (tc !== tempClass) {
        tempClass = tc;
        tempVal.className = 'val small temp-' + tc;
      }
      const dirt = world.dirtiness;
      cleanBar.set(1 - dirt);
      const cw = dirt < 0.1 ? 'Spotless' : dirt < 0.3 ? 'Tidy' : dirt < 0.6 ? 'Messy' : 'Filthy';
      setClean(cw);
      if (cw !== cleanClass) {
        cleanClass = cw;
        cleanBar.el.classList.toggle('dirty', cw === 'Messy');
        cleanBar.el.classList.toggle('filthy', cw === 'Filthy');
      }
    },
  };
}
