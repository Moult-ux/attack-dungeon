/**
 * Shop & purse UI: the coin counter of the HUD, the « Boutique » prompt near the stall (and Madame Chouette's
 * bubble above her head), the shop screen « Chez Chouette » (Voiles · Sillages · Pouvoirs · Carnet), the purchase
 * feedback, the treasure toasts, the coins line of the win card and « Mon sac » in the pause menu.
 * Design: docs/design/boutique.md § Interface. State and rules live in `ctx.economy` — this is only a view.
 * Owner: the « boutique-ui » builder (src/ui/shop/**).
 *
 * The shop is not a pause: while it is open the world keeps living, ui/index.ts blocks gameplay input through
 * `setBlocked`, game/ stops the clock and player/ poses the hero in the fitting room.
 */
import * as THREE from 'three/webgpu';
import type { GameContext } from '../../core/types';
import { isZombieWorld } from '../../core/worlds';
import { itemById } from '../../core/catalogue';
import { button, h } from '../dom';
import type { Hud } from '../hud';
import { bagIcon, chestIcon, coinIcon, colored } from './art';
import { createPurse } from './purse';
import { createShopScreen } from './screen';
import './shop.css';

export interface ShopUiDeps {
  /** `.cp-root`: append your elements here. */
  root: HTMLElement;
  hud: Hud;
  /** Call with true while the shop screen is open: gameplay input then reads as neutral (ui/index.ts owns inputBridge). */
  setBlocked(on: boolean): void;
}

export interface ShopUi {
  /** The shop screen (« Chez Chouette ») is open. */
  readonly isOpen: boolean;
  /** E / gamepad Y / the on-screen prompt: opens the shop when the hero stands on the rug (closes it when open). True when consumed. */
  interact(): boolean;
  /** Close the shop screen (Esc, ×, « Au revoir ! », gamepad B). */
  close(): void;
  /** Every frame, also while the game is paused. */
  update(dt: number): void;
  /** « Mon sac » (opened from the pause menu, wear-only, no fitting room) is open on top of the pause menu. */
  readonly bagOpen: boolean;
  closeBag(): void;
}

/** Seconds between `shop:near` and the prompt coming up (players run past the stage all the time). */
const PROMPT_DELAY = 0.25;

export function createShopUi(ctx: GameContext, { root, hud, setBlocked }: ShopUiDeps): ShopUi {
  const eco = ctx.economy;
  const level = ctx.level;

  // ---------------------------------------------------------------- purse (HUD)
  const purse = createPurse(ctx);
  hud.el.appendChild(purse.el);

  // « La Nuit des Zombies »: no shop, no chests, no Carnet — only the purse (coins are earned at night). A wave bonus
  // or the dawn prize lets a « +n » chip float off it.
  if (isZombieWorld(ctx.world)) {
    ctx.events.on('coins:changed', (e) => { if (e.reason === 'zombie' && e.delta >= 5) purse.gain(e.delta); });
    return { isOpen: false, bagOpen: false, interact: () => false, close() {}, closeBag() {}, update(dt) { purse.update(dt); } };
  }

  // ---------------------------------------------------------------- prompt: a real button, one thumb away from the jump button
  const prompt = button('cp-btn cp-shop-prompt',
    `<span class="cp-shop-prompt-ico">${colored(bagIcon)}</span><span class="cp-shop-prompt-label">Boutique</span><kbd class="cp-key cp-shop-glyph g-key">E</kbd><i class="cp-shop-pad g-pad k-y">Y</i>`,
    () => { ui.interact(); }, 'Ouvrir la boutique');
  prompt.tabIndex = -1;
  root.appendChild(prompt);
  // Madame Chouette's bubble, projected above her head each frame while the prompt is up. Tappable too.
  const bubble = button('cp-shop-bubble', '<span>Hou hou ! Viens voir !</span>', () => { ui.interact(); }, 'Ouvrir la boutique');
  bubble.tabIndex = -1;
  root.appendChild(bubble);

  // ---------------------------------------------------------------- the screen
  const screen = createShopScreen(ctx, () => { if (screen.mode === 'bag') closeBag(); else eco.closeShop(); });
  // Under the pause menu and the win card (they must win if they open while shopping); « Mon sac » rises above
  // the pause menu through its own class (see shop.css).
  const pauseEl = root.querySelector('.cp-pause');
  root.insertBefore(screen.el, pauseEl);

  // ---------------------------------------------------------------- « Mon sac » in the pause menu (one button, appended last)
  let bagOpen = false;
  const bagBtn = button('cp-btn cp-btn-ghost cp-shop-bagbtn', `${bagIcon}<span>Mon sac</span>`, () => openBag());
  const pauseFoot = root.querySelector('.cp-pause .cp-row-foot');
  pauseFoot?.appendChild(bagBtn);
  function openBag(): void {
    if (screen.isOpen) return;
    bagOpen = true;
    screen.open('bag');
  }
  function closeBag(): void {
    if (!bagOpen) return;
    bagOpen = false;
    screen.close();
    // Back to the pause menu: give the focus back to its first button for keyboard / gamepad players.
    if (ctx.input.lastDevice !== 'touch') { try { (root.querySelector('.cp-pause .cp-btn-big') as HTMLElement | null)?.focus({ preventScroll: true }); } catch { /* ignore */ } }
  }
  // The pause menu closing for any reason takes « Mon sac » with it.
  addEventListener('cite:pause', (e) => { if (!(e as CustomEvent<boolean>).detail) closeBag(); });

  // ---------------------------------------------------------------- toasts (one at a time, queued)
  const queue: { cap: string; text: string; ms: number }[] = [];
  let toastBusyUntil = 0, toastTimer = 0;
  const pump = () => {
    clearTimeout(toastTimer);
    const now = performance.now();
    if (now < toastBusyUntil) { toastTimer = window.setTimeout(pump, toastBusyUntil - now + 20); return; }
    const t = queue.shift();
    if (!t) return;
    hud.toast(t.cap, t.text, t.ms);
    toastBusyUntil = now + t.ms + 250;
    if (queue.length) toastTimer = window.setTimeout(pump, t.ms + 270);
  };
  const toast = (cap: string, text: string, ms = 2600) => { queue.push({ cap, text, ms }); pump(); };
  const perchChests = new Set(level.chests.filter((c) => level.perches.some((p) => Math.hypot(p.position[0] - c.position[0], p.position[2] - c.position[2]) < 3)).map((c) => c.id));
  let needleHintShown = false;

  // « Des pièces d'or ! » for the very first coin ever (the save remembers the purse, so only once per family).
  let everEarned = eco.earned > 0;
  ctx.events.on('chest:opened', (e) => {
    const chest = level.chests.find((c) => c.id === e.id);
    const first = !everEarned;
    everEarned = true;
    if (first) toast('Des pièces d’or !', `Madame Chouette t’attend au Marché`, 3600);
    else toast(`Trésor ${e.count}/${e.total}`, `${chest?.name ?? ''} · +${e.coins}`, 2600);
    purse.gain(e.coins);
    if (e.reward) {
      const item = itemById(e.reward);
      if (item) toast('Coffre royal !', `Tu gagnes ${item.kind === 'voile' ? 'la' : 'le'} ${item.name}`, 3200);
    }
    if (perchChests.has(e.id) && !needleHintShown) { needleHintShown = true; toast('', 'Pour repartir : saute dans les nuages !', 3200); }
    if (e.count === e.total) toast('Tous les trésors !', `${e.total}/${e.total}`, 3600);
    screen.refresh();
  });
  ctx.events.on('coins:changed', (e) => {
    if (e.reason === 'loose' && !everEarned) { everEarned = true; toast('Des pièces d’or !', `Madame Chouette t’attend au Marché`, 3600); }
    if (e.reason === 'sync' || e.reason === 'debug') everEarned ||= eco.earned > 0;
    if (e.reason === 'finale') { purse.gain(e.delta); toast('Le Trésor de la Cité', `+${e.delta} pièces`, 3000); }
    screen.refresh();
  });
  ctx.events.on('save:merged', () => { toast('', 'Sauvegarde retrouvée !', 2600); screen.refresh(); });
  ctx.events.on('item:owned', () => screen.refresh());
  ctx.events.on('loadout:changed', () => screen.refresh());
  ctx.events.on('shop:bought', (e) => screen.celebrate(e.id));

  // ---------------------------------------------------------------- win card: coins and chests of the run
  const winStats = root.querySelector('.cp-win .cp-win-stats');
  const winLine = h('div', 'cp-win-treasure');
  winStats?.after(winLine);
  ctx.events.on('game:win', () => {
    const opened = eco.opened.size, total = level.chests.length;
    const left = total - opened;
    winLine.innerHTML =
      `<div class="cp-win-tr"><span class="cp-win-tr-ico">${coinIcon()}</span><small>Pièces</small><b>+${eco.runCoins}</b></div>
       <div class="cp-win-tr"><span class="cp-win-tr-ico">${chestIcon('dore')}</span><small>Coffres</small><b>${opened}/${total}</b></div>
       <div class="cp-win-tr-note">Le Trésor de la Cité <b>+${level.finalePrize}</b>${left > 0 ? ` · Il reste ${left} coffre${left > 1 ? 's' : ''} !` : ''}</div>`;
  });

  // ---------------------------------------------------------------- open / close
  let open = false;
  let nearT = -1;      // seconds since shop:near (−1 = not near)
  let promptShown = false;
  let lastDev = '';
  const v = new THREE.Vector3();
  let bx = -1e4, by = -1e4, bubbleShown = false;

  const ui: ShopUi = {
    get isOpen() { return open; },
    get bagOpen() { return bagOpen; },
    interact() {
      if (open) { eco.closeShop(); return true; }
      if (!eco.shop.near || !eco.openShop()) return false;
      return true;
    },
    close() { if (bagOpen) closeBag(); else eco.closeShop(); },
    closeBag,
    update(dt) {
      purse.update(dt);
      screen.update(dt);
      // Prompt: up 0.25 s after stepping on the rug, never while a screen is open.
      const can = eco.shop.near && !open && !bagOpen && (ctx.game.phase === 'playing' || (ctx.game.phase === 'won' && ctx.game.freeRoam));
      if (can) { if (nearT < 0) nearT = 0; else nearT += dt; } else nearT = -1;
      const want = can && nearT >= PROMPT_DELAY && !root.classList.contains('cp-paused');
      if (want !== promptShown) { promptShown = want; prompt.classList.toggle('show', want); root.classList.toggle('cp-shop-near', want); }
      const dev = ctx.input.lastDevice;
      if (dev !== lastDev) { lastDev = dev; prompt.dataset.dev = dev; bubble.dataset.dev = dev; }
      // Owl bubble: follow her head on screen (style written only when it moves by a pixel or more).
      let showBubble = false;
      if (want) {
        const m = level.shop.merchant.position;
        v.set(m[0], m[1] + 1.35, m[2]).project(ctx.camera);
        if (v.z < 1 && v.x > -0.95 && v.x < 0.95 && v.y > -0.8 && v.y < 0.9) {
          showBubble = true;
          const x = Math.round((v.x * 0.5 + 0.5) * innerWidth), y = Math.round((-v.y * 0.5 + 0.5) * innerHeight);
          if (Math.abs(x - bx) >= 1 || Math.abs(y - by) >= 1) { bx = x; by = y; bubble.style.transform = `translate3d(${x}px,${y}px,0)`; }
        }
      }
      if (showBubble !== bubbleShown) { bubbleShown = showBubble; bubble.classList.toggle('show', showBubble); }
    },
  };

  ctx.events.on('shop:opened', () => {
    if (bagOpen) closeBag();
    open = true;
    setBlocked(true);
    root.classList.add('cp-shop-open');
    screen.open('shop');
  });
  ctx.events.on('shop:closed', () => {
    open = false;
    setBlocked(false);
    root.classList.remove('cp-shop-open');
    screen.close();
    nearT = eco.shop.near ? PROMPT_DELAY : -1;
    toast('Madame Chouette', 'Au revoir ! Reviens vite !', 2000);
  });
  ctx.events.on('shop:refused', () => { /* the screen already answered (owl line + wobble) */ });
  return ui;
}
