/**
 * UI — title screen, HUD, hints, pause menu, win screen. Plain DOM + CSS inside `ctx.uiRoot`.
 * Only interactive elements take pointer events; the canvas stays reachable everywhere else.
 */
import type { GameContext, GameModule } from '../core/types';
import { isZombieWorld } from '../core/worlds';
import { inputBridge } from '../input/bridge';
import { h, SVG_DEFS } from './dom';
import { createTitle, type TitleScreen } from './title';
import { createHud, type Hud } from './hud';
import { createFx, type Fx } from './fx';
import { createHints } from './hints';
import { createPause, type PauseMenu } from './pause';
import { createWin, type WinScreen } from './win';
import { createShopUi, type ShopUi } from './shop';
import { createZombieHud, type ZombieHud } from './zombies/hud';
import { createZombieEnd, type ZombieEnd } from './zombies/end';
import { goToWorld } from './worlds';
import { broadcastMute, enterFullscreen, prefs } from './prefs';
import { rotateIcon } from './icons';
import './ui.css';
import './zombies/zombies.css'; // world picker (both worlds) + everything of « La Nuit des Zombies »

let root: HTMLElement;
let title: TitleScreen, hud: Hud, fx: Fx, pause: PauseMenu, win: WinScreen;
let shop: ShopUi;
let hints: ReturnType<typeof createHints>;
let rotateEl: HTMLElement;
// « La Nuit des Zombies » only (null in the Cité).
let zhud: ZombieHud | null = null;
let zend: ZombieEnd | null = null;
/** The arena: the record before the run that just ended, and whether it was beaten (from `zombies:lost`). */
let lastRecord: { best: number; newRecord: boolean } | null = null;
/** Pièces earned at night in this run (reason 'zombie': defeated zombies, wave bonuses, the dawn prize). */
let nightCoins = 0;
let endTimer = 0, endPhase = '', endTime = 0;

let started = false;
let lastIsland = '';
let pendingFlights = 0;
let shownCount = 0;
let lastTint = -1;
let lastDevice = '';
let wasLocked = false;
let portrait = false, rotateTimer = 0;
let winTime = -1;
const visited = new Set<string>();
let lastToastAt = -100;
let lastLabels: unknown = null;
let pausedAt = -1e9;
let paused = false;

/**
 * True while the pause menu is open. The UI cannot stop the simulation by itself (the loop belongs to main.ts):
 * it blocks gameplay input and announces the state here and through `window` `cite:pause` (detail: boolean).
 */
export const isGamePaused = (): boolean => paused;

/** Lerp between two rgb triplets, written into a CSS custom property. */
function mix(a: number[], b: number[], t: number, alpha: number): string {
  const c = (i: number) => Math.round(a[i] + (b[i] - a[i]) * t);
  return `rgba(${c(0)},${c(1)},${c(2)},${alpha})`;
}

function setPaused(ctx: GameContext, on: boolean): void {
  if (on === pause.isOpen) return;
  paused = on;
  if (on) {
    pausedAt = performance.now();
    // Captured now, or lost a moment ago because Esc is what opened this menu: capture again on resume.
    wasLocked = inputBridge.pointerLocked || pausedAt - inputBridge.lockLostAt < 300;
    inputBridge.blocked = true;
    inputBridge.exitPointerLock();
    pause.open(ctx.input.lastDevice);
  } else {
    pause.close();
    inputBridge.blocked = win.isOpen || shop.isOpen;
    if (wasLocked && ctx.input.lastDevice === 'keyboard') inputBridge.requestPointerLock();
  }
  root.classList.toggle('cp-paused', on);
  // Not part of the core contract: lets the loop / audio freeze if they want to.
  window.dispatchEvent(new CustomEvent<boolean>('cite:pause', { detail: on }));
}

export const uiModule: GameModule = {
  init(ctx) {
    const ui = ctx.uiRoot;
    ui.classList.add('cp-ui');
    ui.classList.toggle('cp-is-touch', ctx.quality.isTouch);
    root = h('div', `cp-root cp-monde-${ctx.world}${ctx.world === 'arene' ? ' cp-monde-zombies' : ''}`, SVG_DEFS);
    ui.appendChild(root);
    const zombieWorld = isZombieWorld(ctx.world);

    // ---------------------------------------------------------------- start
    const play = (fromGesture: boolean) => {
      if (started || ctx.game.phase !== 'title') return false;
      if (fromGesture) {
        // The tap/click on "Jouer" is the user gesture: fullscreen on phones, mouse capture on desktop.
        if (ctx.quality.isTouch || ctx.input.lastDevice === 'touch') enterFullscreen(true);
        else if (ctx.input.lastDevice === 'keyboard') inputBridge.requestPointerLock();
      }
      ctx.game.start(); // emits game:start synchronously → audio unlocks inside the gesture
      return true;
    };
    title = createTitle(ctx, () => play(true));
    inputBridge.onConfirm = (fromGesture) => {
      if (ctx.game.phase === 'title' && !started) return play(fromGesture);
      if (shop?.bagOpen) return false; // « Mon sac » over the pause menu: A / Enter act on its focused card
      if (pause.isOpen) { setPaused(ctx, false); return true; }
      return false;
    };

    // ---------------------------------------------------------------- hud & friends
    hud = createHud(ctx, () => setPaused(ctx, true));
    root.appendChild(hud.el);
    // Zombie world: hearts, waves, banners, weapon bar, cache hint (the Cité's crystal counter and clock are hidden by CSS).
    if (zombieWorld) { zhud = createZombieHud(ctx); hud.el.appendChild(zhud.el); }
    hints = createHints(ctx, root);
    rotateEl = h('div', 'cp-rotate', `${rotateIcon}<span>Tourne ton téléphone pour mieux voir</span>`);
    root.appendChild(rotateEl);
    fx = createFx(ctx, root);
    root.appendChild(title.el);

    pause = createPause(ctx, () => setPaused(ctx, false), () => title.syncMute());
    // "Admirer la vue": the card goes away and so do the counters — a clean view of the lit city. From then on the
    // player roams freely under the dusk sky (chests and the shop still work): see GameState.freeRoam.
    win = createWin(ctx, () => { win.close(); root.classList.remove('cp-win-open'); root.classList.add('cp-admire'); inputBridge.blocked = pause.isOpen; ctx.game.freeRoam = true; });
    root.append(pause.el, win.el);

    // Zombie world: the end-of-night cards. « Rejouer » / « Réessayer » start a new night on the same page.
    if (zombieWorld) {
      zend = createZombieEnd(ctx, {
        retry: () => {
          clearTimeout(endTimer); endTimer = 0; endPhase = '';
          zend!.close();
          root.classList.remove('cp-win-open');
          zhud?.reset();
          ctx.zombies?.restart();
          nightCoins = 0;
          inputBridge.blocked = pause.isOpen;
          // The tap on the button is the user gesture: capture the mouse again for desktop players.
          if (ctx.input.lastDevice === 'keyboard') inputBridge.requestPointerLock();
        },
        home: () => goToWorld(ctx, 'cite'),
      });
      root.appendChild(zend.el);
      ctx.events.on('coins:changed', (e) => { if (e.reason === 'zombie' && e.delta > 0) nightCoins += e.delta; });
      ctx.events.on('zombies:lost', (e) => { lastRecord = { best: e.best ?? 0, newRecord: !!e.newRecord }; });
      ctx.events.on('game:start', () => { lastRecord = null; });
    }

    // Purse, « Boutique » prompt and shop screen (src/ui/shop/). The shop is not a pause: the world keeps living.
    shop = createShopUi(ctx, { root, hud, setBlocked: (on) => { inputBridge.blocked = on || pause.isOpen || win.isOpen; if (on) inputBridge.exitPointerLock(); } });
    inputBridge.onInteract = () => !pause.isOpen && !win.isOpen && shop.interact();

    inputBridge.onPause = () => {
      if (ctx.game.phase !== 'playing' && ctx.game.phase !== 'won') return;
      if (win.isOpen || zend?.isOpen) return;
      if (shop.bagOpen) { shop.closeBag(); return; } // Esc closes « Mon sac », back to the pause menu
      // Esc closes the shop first (never both the shop and the pause menu).
      if (shop.isOpen && !pause.isOpen) { shop.close(); return; }
      // Esc with the mouse captured can arrive twice (lost capture, then the key): never let the pair cancel out.
      if (pause.isOpen && performance.now() - pausedAt < 400) return;
      setPaused(ctx, !pause.isOpen);
    };
    // Leaving the tab / app mid-run opens the menu, so the player comes back to a calm screen.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && ctx.game.phase === 'playing' && !win.isOpen && !zend?.isOpen) setPaused(ctx, true);
    });

    // ---------------------------------------------------------------- events
    ctx.events.on('game:start', () => {
      started = true;
      title.hide();
      hud.show(true);
      root.classList.add('cp-playing');
      lastIsland = ctx.player.lastIsland;
      visited.add(lastIsland);
      const island = ctx.level.islands.find((i) => i.id === lastIsland);
      nightCoins = 0;
      const objective = ctx.world === 'arene' ? 'Tiens le plus longtemps possible !' : zombieWorld ? 'Survis jusqu’à l’aube !' : `Retrouve les ${ctx.game.total} cristaux`;
      window.setTimeout(() => hud.toast(island ? island.name : 'Objectif', objective, 4200), 500);
    });
    ctx.events.on('crystal:collected', (e) => {
      fx.flash();
      pendingFlights++;
      const count = e.count;
      fx.flyGem(e.position, hud.gemEl, () => {
        pendingFlights--;
        shownCount = Math.max(shownCount, count);
        hud.setCount(shownCount, true);
      });
      if (e.count === e.total - 1) window.setTimeout(() => hud.toast('Presque', 'Plus qu’un cristal !', 3000), 900);
      if (e.count >= e.total) {
        // The run is over: stop the clock where it is (game:win brings the official time after the finale).
        hud.freezeTime(ctx.game.runTime);
        hints.announce('finale', 7);
      }
    });
    ctx.events.on('player:fall', () => fx.fadeOut());
    ctx.events.on('player:respawn', (e) => {
      fx.fadeIn();
      // Say where the clouds dropped us back (the first visit keeps its "Découverte" banner).
      const island = ctx.level.islands.find((i) => i.id === e.island);
      if (island && island.theme !== 'rock' && visited.has(island.id) && ctx.game.phase === 'playing') {
        window.setTimeout(() => hud.toast('', island.name, 2200), 450);
        lastToastAt = ctx.elapsed;
      }
    });
    ctx.events.on('game:win', (e) => {
      winTime = e.time;
      hud.finish(e.time);
      // Let the last firework land before the card comes up.
      window.setTimeout(() => {
        if (pause.isOpen) setPaused(ctx, false);
        inputBridge.blocked = true;
        inputBridge.exitPointerLock();
        root.classList.add('cp-win-open');
        win.open(e.time);
      }, 900);
    });
  },

  start() {
    // Audio initialises after the UI: repeat the stored mute state once everyone is listening.
    if (prefs.muted) broadcastMute();
  },

  update(dt, ctx) {
    const phase = ctx.game.phase;
    const device = ctx.input.lastDevice;

    if (device !== lastDevice || inputBridge.keyLabels !== lastLabels) {
      lastDevice = device;
      lastLabels = inputBridge.keyLabels;
      title.setDevice(device);
      hud.setKeyboardHint(device === 'keyboard');
      root.classList.toggle('cp-dev-touch', device === 'touch');
    }

    // A debug/auto start that skipped our button still has to bring the HUD in (game:start does it);
    // a phase that jumped without the event is caught here.
    if (!started && (phase === 'playing' || phase === 'won')) {
      started = true; title.hide(); hud.show(true); root.classList.add('cp-playing');
      lastIsland = ctx.player.lastIsland;
      visited.add(lastIsland);
    }

    if (started) {
      // Counter: pickups arrive through the fly-in; anything else (debug, load) is synced silently.
      const n = ctx.game.collected.size;
      if (pendingFlights === 0 && n !== shownCount) { shownCount = n; hud.setCount(n, false); }
      if (winTime < 0) hud.setTime(ctx.game.runTime);

      // Island name when the player sets foot on a new one (stepping stones stay anonymous).
      const isl = ctx.player.lastIsland;
      if (isl !== lastIsland) {
        lastIsland = isl;
        const island = ctx.level.islands.find((i) => i.id === isl);
        if (island && island.theme !== 'rock' && phase === 'playing') {
          // First visit: a proper "discovered" banner. Coming back: a short reminder, not too often.
          if (!visited.has(isl)) { visited.add(isl); hud.toast('Découverte', island.name); lastToastAt = ctx.elapsed; }
          else if (ctx.elapsed - lastToastAt > 12) { hud.toast('', island.name, 2000); lastToastAt = ctx.elapsed; }
        }
      }
      hints.update(dt, phase === 'playing' && !inputBridge.blocked);
      shop.update(dt);
      if (zhud) {
        zhud.update(dt, phase === 'playing' && !inputBridge.blocked);
        // End of the night (dawn or no heart left): the card comes up once the moment has been seen.
        if ((phase === 'won' || phase === 'lost') && endPhase !== phase && !zend!.isOpen) {
          endPhase = phase;
          endTime = ctx.game.runTime;
          clearTimeout(endTimer);
          endTimer = window.setTimeout(() => {
            endTimer = 0;
            const z = ctx.zombies;
            if (!z || ctx.game.phase !== endPhase) return;
            if (pause.isOpen) setPaused(ctx, false);
            inputBridge.blocked = true;
            inputBridge.exitPointerLock();
            root.classList.add('cp-win-open');
            zend!.open(endPhase as 'won' | 'lost', {
              defeated: z.defeated, time: endTime, coins: nightCoins,
              weapons: z.weapons, wave: z.wave, waves: z.waves,
              best: lastRecord?.best, newRecord: lastRecord?.newRecord, difficulty: z.difficulty,
            });
          }, phase === 'won' ? 3600 : 1400);
        } else if (phase === 'playing' && endPhase) {
          // A new night began some other way (debug, restart from elsewhere).
          endPhase = '';
          if (zend!.isOpen) { zend!.close(); root.classList.remove('cp-win-open'); inputBridge.blocked = pause.isOpen; }
        }
      }
    }

    // Portrait on a phone: a discreet nudge that fades by itself.
    const isPortrait = (ctx.quality.isTouch || device === 'touch') && innerHeight > innerWidth * 1.15;
    if (isPortrait !== portrait) {
      portrait = isPortrait;
      rotateTimer = isPortrait ? 8 : 0;
      rotateEl.classList.toggle('show', isPortrait);
      root.classList.toggle('cp-nudging', isPortrait);
    } else if (rotateTimer > 0) {
      rotateTimer -= dt;
      if (rotateTimer <= 0) { rotateEl.classList.remove('show'); root.classList.remove('cp-nudging'); }
    }

    // The whole UI warms up with the sky: indigo glass at noon, plum at dusk.
    const tod = Math.min(1, Math.max(0, ctx.env.timeOfDay));
    if (Math.abs(tod - lastTint) > 0.02) {
      lastTint = tod;
      const s = ctx.uiRoot.style;
      s.setProperty('--g1', mix([70, 104, 214], [126, 74, 168], tod, 0.62));
      s.setProperty('--g2', mix([34, 44, 128], [58, 30, 104], tod, 0.72));
      s.setProperty('--ink', mix([27, 25, 70], [30, 16, 58], tod, 1));
      s.setProperty('--card1', mix([64, 84, 196], [116, 66, 160], tod, 1));
      s.setProperty('--card2', mix([38, 44, 132], [60, 32, 110], tod, 1));
    }
  },
};
