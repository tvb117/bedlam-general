import { audio, type UiSound } from '../audio';
import { CONTENT } from '../content';
import { LEVELS, TRIAL_WING } from '../content/levels';
import type { LevelDef } from '../content/types';
import { Renderer, tileToScreen, type Overlay } from '../render/renderer';
import { DAYS_PER_MONTH, doorFromOutside, TICKS_PER_DAY, TICKS_PER_SECOND, World } from '../sim/world';
import type { SaveData, YearReport } from '../sim/types';
import { createBuildBar, type BuildBar } from './build';
import { SKILL_NAME } from './describe';
import { createEventUi, type EventUi } from './events';
import { createFurnishPanel, furnishOverlay, type FurnishPanel } from './furnish';
import { createBankPanel, type BankPanel } from './finance';
import { createResearchPanel, type ResearchPanel } from './research';
import { createGoalsPanel, type GoalsPanel } from './goals';
import { createHud, type Hud } from './hud';
import { currentDragRect, forSalePlotAt, setupInput, type Input } from './input';
import { presetRect, toolOverlay } from './roomtools';
import { createInfoPanel, createStaffPanel, type InfoPanel, type StaffPanel } from './panels';
import { Screens } from './screens';
import { UiState, type Game } from './state';
import { createViews, type Views } from './views';
import { clearAutosave, loadAudioSettings, loadAutosave, loadProgress, recordStars, saveAudioSettings, writeAutosave } from './storage';

/** The sandbox: the trial wing with every room and illness unlocked. */
export const SANDBOX: LevelDef = {
  ...TRIAL_WING,
  name: 'Sandbox',
  briefing: 'Every room and every illness is unlocked. Build whatever you like.',
  rooms: Object.keys(CONTENT.rooms),
  illnesses: Object.keys(CONTENT.illnesses),
};

type Dock = 'staff' | 'research' | 'bank';
const DOCKS: Dock[] = ['staff', 'research', 'bank'];

const TICK_MS = 1000 / TICKS_PER_SECOND;
const MONTH_TICKS = TICKS_PER_DAY * DAYS_PER_MONTH;

function randomSeed(): number {
  return (Math.floor(Math.random() * 0x7fffffff) | 0) || 1;
}

function monthOf(tick: number): number {
  return Math.floor(tick / MONTH_TICKS);
}

/**
 * Owns the one `Game` on screen and everything around it: the renderer, input, HUD, panels, build bar and the full-screen
 * menus. The world is replaced on every start or load; the UI pieces are created once and re-read `game.world`, so no
 * listener is ever registered twice and nothing keeps an old world alive.
 */
export class App {
  readonly game: Game;
  private readonly screens: Screens;
  private readonly input: Input;
  private readonly hud: Hud;
  private readonly staffPanel: StaffPanel;
  private readonly infoPanel: InfoPanel;
  private readonly furnishPanel: FurnishPanel;
  private furnishWasOpen = false;
  private readonly buildBar: BuildBar;
  private readonly goals: GoalsPanel;
  private readonly views: Views;
  private readonly eventUi: EventUi;
  private readonly researchPanel: ResearchPanel;
  private readonly bankPanel: BankPanel;
  /** Full-screen reports waiting for the screen that is open now (or this frame's other report) to close. */
  private readonly queue: (() => void)[] = [];

  private level: LevelDef = LEVELS[0];
  /** False while a menu is the whole point of the screen: the HUD is hidden and nothing ticks. */
  private playing = false;
  private last = 0;
  private acc = 0;
  private lastMonth = 0;
  private lastAudioUpdate = 0;

  constructor(canvas: HTMLCanvasElement) {
    audio.init(loadAudioSettings());
    audio.onSettingsChange(saveAudioSettings);
    // Browsers only allow sound after a user gesture; the first one unlocks audio.
    const unlock = () => audio.unlock();
    for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, unlock, { capture: true });
    // One delegated listener gives every button a click sound; data-sound="name" picks another, data-sound="none" silences it.
    document.addEventListener('click', (ev) => {
      const b = (ev.target as HTMLElement | null)?.closest?.('button');
      if (b && !b.disabled) audio.ui((b.dataset.sound as UiSound | undefined) ?? 'click');
    });

    const renderer = new Renderer(canvas);
    const ui = new UiState();
    this.game = { world: new World(LEVELS[0], CONTENT, 1), renderer, ui };
    this.screens = new Screens(ui);
    this.input = setupInput(this.game, canvas);
    this.buildBar = createBuildBar(this.game);
    this.staffPanel = createStaffPanel(this.game, (open) => this.hud.setPanelOpen('staff', open));
    this.researchPanel = createResearchPanel(this.game, (open) => this.hud.setPanelOpen('research', open));
    this.bankPanel = createBankPanel(this.game, (open) => this.hud.setPanelOpen('bank', open));
    this.hud = createHud(this.game, {
      onStaff: () => this.toggleDock('staff'),
      onResearch: () => this.toggleDock('research'),
      onBank: () => this.toggleDock('bank'),
      onMenu: () => this.openPause(),
    });
    this.eventUi = createEventUi(this.game);
    this.infoPanel = createInfoPanel(this.game);
    this.furnishPanel = createFurnishPanel(this.game);
    this.goals = createGoalsPanel(this.game);
    this.views = createViews(this.game);

    this.input.onCancel = () => this.buildBar.sync();
    this.input.onEscapeIdle = () => this.openPause();
    this.input.onModalEscape = () => this.screens.onEscape();

    this.begin(LEVELS[0], this.game.world); // a quiet backdrop for the main menu
    this.setPlaying(false);
  }

  /** Start the loop and open the main menu. */
  run(): void {
    this.showMenu();
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  // ---- lifecycle ------------------------------------------------------------

  /** Debugging helper, also reachable as window.game.start(levelId). */
  start(levelId: string): boolean {
    const level = this.levelById(levelId);
    if (!level) return false;
    this.startLevel(level);
    return true;
  }

  private levelById(id: string): LevelDef | undefined {
    if (id === SANDBOX.id) return SANDBOX;
    return LEVELS.find((l) => l.id === id);
  }

  private campaignIndex(): number {
    return LEVELS.findIndex((l) => l.id === this.level.id);
  }

  /** A brand-new game. Starting one replaces the autosave, which is the only time it is cleared. */
  private startLevel(level: LevelDef): void {
    clearAutosave();
    this.begin(level, new World(level, CONTENT, randomSeed()));
  }

  private continueGame(): void {
    const saved = loadAutosave();
    if (!saved) return this.showMenu();
    try {
      const level = this.levelById(saved.levelId);
      if (!level) throw new Error('Cannot load save: unknown level ' + saved.levelId);
      const world = World.load(saved.save as SaveData, level, CONTENT);
      this.begin(level, world);
    } catch {
      clearAutosave();
      this.screens.message(
        'Saved game problem',
        'Your saved game could not be loaded (it may be from an older version), so it has been discarded.',
        () => this.showMenu(),
      );
    }
  }

  /** Swap in a world (new or loaded) and point every UI piece at it. */
  private begin(level: LevelDef, world: World): void {
    const g = this.game;
    this.level = level;
    g.world = world;
    g.ui.reset();
    g.renderer.reset();
    const e = level.entrance;
    g.renderer.lookAt(e.x + 0.5, e.y + 0.5);
    this.hud.reset();
    this.buildBar.rebind();
    this.staffPanel.rebind();
    this.researchPanel.rebind();
    this.bankPanel.rebind();
    this.eventUi.rebind();
    this.queue.length = 0;
    this.screens.clearToasts();
    this.goals.rebind();
    this.views.rebind();
    this.acc = 0;
    this.lastMonth = monthOf(world.tick);
    this.screens.close();
    this.setPlaying(true);
    Object.assign(window, { game: { world, renderer: g.renderer, start: (id: string) => this.start(id) } });
  }

  /** The side panels share one spot: opening one closes the others. */
  private dock(name: Dock): { isOpen(): boolean; open(): void; close(): void } {
    return name === 'staff' ? this.staffPanel : name === 'research' ? this.researchPanel : this.bankPanel;
  }

  private toggleDock(name: Dock): void {
    const d = this.dock(name);
    if (d.isOpen()) return d.close();
    for (const other of DOCKS) if (other !== name) this.dock(other).close();
    d.open();
  }

  /** Show a full-screen report now, or as soon as the open screen has been closed. */
  private present(show: () => void): void {
    if (this.screens.isOpen()) this.queue.push(show);
    else show();
  }

  private showYear(report: YearReport, doneLabel: string, onDone: () => void): void {
    this.screens.yearReport({ report, doneLabel, onDone });
  }

  private setPlaying(v: boolean): void {
    this.playing = v;
    document.body.classList.toggle('menu', !v);
  }

  /** Writes the autosave. Returns false when the browser refused. */
  private autosave(): boolean {
    const w = this.game.world;
    if (!this.playing || w.status === 'lost') return true; // keep the last good save
    const ok = writeAutosave(this.level.id, w.save());
    if (!ok) this.game.ui.flash('Could not save: browser storage is full or disabled.');
    return ok;
  }

  // ---- screens --------------------------------------------------------------

  private showMenu(): void {
    this.setPlaying(false);
    const saved = loadAutosave();
    let info: string | null = null;
    if (saved) {
      const lv = this.levelById(saved.levelId);
      const tick = (saved.save as Partial<SaveData>).tick;
      info = (lv?.name ?? 'Saved game') + (typeof tick === 'number' ? ', month ' + (monthOf(tick) + 1) : '');
    }
    this.screens.mainMenu({
      continueInfo: info,
      onContinue: () => this.continueGame(),
      onCampaign: () => this.showCampaign(),
      onSandbox: () => this.startLevel(SANDBOX),
      onHow: () => this.screens.howToPlay(() => this.showMenu()),
    });
  }

  private isUnlocked(index: number): boolean {
    if (index <= 0) return true;
    return (loadProgress()[LEVELS[index - 1].id] ?? 0) >= 1;
  }

  private showCampaign(): void {
    this.setPlaying(false);
    this.screens.campaign({
      levels: LEVELS,
      progress: loadProgress(),
      isUnlocked: (i) => this.isUnlocked(i),
      onPick: (i) => this.showBriefing(i),
      onBack: () => this.showMenu(),
    });
  }

  private showBriefing(index: number): void {
    const level = LEVELS[index];
    if (!level) return this.showCampaign();
    this.setPlaying(false);
    this.screens.briefing({
      level,
      number: index + 1,
      total: LEVELS.length,
      previous: index > 0 ? LEVELS[index - 1] : null,
      roomDefs: CONTENT.rooms,
      onStart: () => this.startLevel(level),
      onBack: () => this.showCampaign(),
    });
  }

  private openPause(): void {
    if (!this.playing || this.screens.isOpen() || this.game.world.status === 'lost') return;
    const last = this.game.world.lastYear;
    this.screens.pause({
      onResume: () => this.screens.close(),
      onLastYear: last
        ? () =>
            this.showYear(last, 'Back', () => {
              this.screens.close();
              this.openPause();
            })
        : null,
      onSave: () => this.autosave(),
      onRestart: () => this.startLevel(this.level),
      onQuit: () => {
        this.autosave();
        this.showMenu();
      },
    });
  }

  private leaveToSelect(): void {
    this.autosave();
    if (this.campaignIndex() >= 0) this.showCampaign();
    else this.showMenu();
  }

  private onWon(): void {
    const w = this.game.world;
    const idx = this.campaignIndex();
    if (idx >= 0) recordStars(this.level.id, Math.max(1, w.stars));
    this.autosave();
    this.present(() =>
      this.screens.won({
        level: this.level,
        stats: w.stats,
        money: w.money,
        stars: Math.max(1, w.stars),
        onKeep: () => this.screens.close(),
        onNext: idx >= 0 && idx + 1 < LEVELS.length ? () => this.showBriefing(idx + 1) : null,
        onSelect: () => this.leaveToSelect(),
        selectLabel: idx >= 0 ? 'Level select' : 'Main menu',
      }),
    );
  }

  private onStars(stars: number): void {
    if (this.campaignIndex() >= 0) recordStars(this.level.id, stars);
    this.screens.toast(stars === 3 ? 'Third star earned!' : 'Second star earned!');
  }

  private onLost(reason: string): void {
    const w = this.game.world;
    const idx = this.campaignIndex();
    this.screens.lost({
      level: this.level,
      stats: w.stats,
      money: w.money,
      reason,
      onRetry: () => this.startLevel(this.level),
      onSelect: () => (idx >= 0 ? this.showCampaign() : this.showMenu()),
      selectLabel: idx >= 0 ? 'Level select' : 'Main menu',
    });
  }

  // ---- frame ----------------------------------------------------------------

  private overlay(): Overlay {
    const { ui } = this.game;
    const world = this.game.world;
    const hover = ui.hover;
    const o: Overlay = { hover, rect: null, rectValid: false, door: null, doorValid: false, ghost: null, plotHover: 0, plotSelected: 0 };
    const m = ui.mode;
    if (m.kind === 'rect') {
      o.rect = currentDragRect(this.game);
      if (m.preset && o.rect && o.rect.w === 1 && o.rect.h === 1) o.rect = presetRect(m.preset, o.rect);
      else if (m.preset && !o.rect && !m.start && hover) o.rect = presetRect(m.preset, hover);
      if (o.rect) o.rectValid = world.checkRoom(m.def, o.rect).ok;
    } else if (m.kind === 'door') {
      o.rect = m.rect;
      o.rectValid = true;
      if (hover) {
        o.door = doorFromOutside(m.rect, hover.x, hover.y);
        if (o.door) o.doorValid = world.checkDoor(m.rect, o.door).ok;
      }
    } else if (m.kind === 'place') {
      if (hover) {
        // checkObject takes the rotation as an optional 4th argument once the sim knows about it; older versions ignore it.
        const check = world.checkObject as (def: string, x: number, y: number, rot?: number) => { ok: boolean; reason?: string };
        const res = check.call(world, m.def, hover.x, hover.y, m.rot ?? 0);
        ui.placeReason = res.ok ? '' : (res.reason ?? '');
        o.ghost = { def: m.def, x: hover.x, y: hover.y, valid: res.ok, rot: m.rot ?? 0, marks: true };
        o.hover = null;
      } else {
        ui.placeReason = '';
      }
    } else if (m.kind === 'furnish') {
      furnishOverlay(this.game, o);
    } else if (m.kind === 'moveRoom' || m.kind === 'resizeRoom' || m.kind === 'moveDoor') {
      toolOverlay(this.game, o);
    } else if (m.kind === 'idle' && hover) {
      o.plotHover = forSalePlotAt(this.game, hover.x, hover.y);
    }
    if (ui.selection?.kind === 'plot') o.plotSelected = ui.selection.id;
    return o;
  }

  /** -1..1 from an event's tile position, relative to the screen; 0 when it has none. */
  private panOf(e: { type: string }): number {
    const ev = e as { x?: unknown; y?: unknown };
    if (typeof ev.x !== 'number' || typeof ev.y !== 'number') return 0;
    const r = this.game.renderer;
    const sx = r.camX + tileToScreen(ev.x + 0.5, ev.y + 0.5).sx * r.zoom;
    return Math.max(-1, Math.min(1, (sx / Math.max(1, window.innerWidth)) * 2 - 1));
  }

  /** Scene changes every frame (cheap, no-op when unchanged); patient count and trouble flag about once a second. */
  private updateAudio(now: number): void {
    audio.setScene(!this.playing ? 'menu' : this.screens.current() === 'pause' ? 'paused' : 'game');
    if (!this.playing || now - this.lastAudioUpdate < 1000) return;
    this.lastAudioUpdate = now;
    const w = this.game.world;
    let patients = 0;
    let waiting = 0;
    for (const p of w.people) {
      if (p.kind !== 'patient' || p.inspector) continue;
      patients++;
      if (p.state === 'queueing') waiting++;
    }
    audio.update({ patients, trouble: w.stats.reputation < 300 || waiting >= 8 });
  }

  private readonly frame = (now: number): void => {
    const { ui, renderer } = this.game;
    const world = this.game.world;
    const dt = Math.min(250, now - this.last);
    this.last = now;
    const frozen = !this.playing || this.screens.isOpen();

    if (!frozen) {
      this.input.update(dt / 1000);
      this.acc += dt * ui.speed;
      let seen = world.events.length;
      while (this.acc >= TICK_MS) {
        world.step();
        this.acc -= TICK_MS;
        // A year-end report stops the clock at once rather than a few ticks later.
        if (world.events.length > seen) {
          let stop = false;
          for (let i = seen; i < world.events.length; i++) if (world.events[i].type === 'yearEnd') stop = true;
          seen = world.events.length;
          if (stop) {
            this.acc = 0;
            break;
          }
        }
      }
      const month = monthOf(world.tick);
      if (month !== this.lastMonth) {
        this.lastMonth = month;
        this.autosave();
      }
    } else {
      this.acc = 0;
    }

    this.updateAudio(now);

    // Drain the sim's one-off events.
    const events = world.events;
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      audio.onSimEvent(e, this.panOf(e));
      switch (e.type) {
        case 'notice':
          this.hud.log(e.text);
          break;
        case 'levelWon':
          this.onWon();
          break;
        case 'stars':
          this.onStars(e.stars);
          break;
        case 'levelLost':
          this.onLost(e.reason);
          break;
        case 'researchComplete':
          this.screens.toast(e.text);
          break;
        case 'skillLearned': {
          const who = world.getPerson(e.staffId);
          this.screens.toast((who && who.kind === 'staff' ? who.name : 'A doctor') + ' has learned ' + (SKILL_NAME[e.skill] ?? e.skill));
          break;
        }
        case 'staffQuit':
          this.screens.toast(e.name + ' has quit over pay and is walking out');
          break;
        case 'yearEnd': {
          const report = e.report;
          this.present(() => this.showYear(report, 'Continue', () => this.screens.close()));
          break;
        }
        case 'emergencyEnded':
        case 'epidemicEnded':
        case 'inspectionEnded':
          this.eventUi.handle(e);
          break;
        default:
          renderer.effects.handle(e);
      }
    }
    events.length = 0;
    if (this.playing && !this.screens.isOpen() && this.queue.length > 0) this.queue.shift()!();

    if (this.playing) {
      this.infoPanel.update(now);
      this.furnishPanel.update(now);
      const fo = this.furnishPanel.isOpen();
      if (fo && !this.furnishWasOpen) for (const d of DOCKS) this.dock(d).close(); // the furnish panel takes the docks' place
      this.furnishWasOpen = fo;
      this.hud.update(now);
      this.staffPanel.update(now);
      this.researchPanel.update(now);
      this.bankPanel.update(now);
      this.eventUi.update(now);
      this.goals.update(now);
      this.views.update(now);
      this.buildBar.update(now);
    }
    renderer.draw(world, this.overlay(), frozen ? 0 : dt / 1000);
    requestAnimationFrame(this.frame);
  };
}
