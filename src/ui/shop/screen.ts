/**
 * The shop screen « Chez Chouette » (and « Mon sac », its wear-only twin opened from the pause menu).
 * Landscape: the 3D fitting room stays visible on the left 54 % (Madame Chouette's line, « Au revoir ! »), the panel
 * sits on the right. Portrait: the panel is a bottom sheet with a horizontal carousel.
 * Flow (docs/design/boutique.md § 4): tap a card = select + try on (or wear, if owned); one big action button
 * (« Acheter · 40 », « Encore 12 pièces », « Porter », « Porté ✓ », a switch for powers, « Lancer · 10 »), armed
 * 350 ms after a selection against double taps; no confirmation dialog, nothing red, no buzzer.
 * This is a view: every change goes through `ctx.economy`.
 */
import * as THREE from 'three/webgpu';
import type { GameContext } from '../../core/types';
import { heroHasWings } from '../../core/wings';
import { CATALOGUE, DEFAULT_SILLAGE, DEFAULT_VOILE, RARITIES, type Item, type ItemId, type PowerItem } from '../../core/catalogue';
import { CHEST_TIERS } from '../../core/level';
import { button, displayText, h } from '../dom';
import { checkIcon, chestIcon, closeIcon, coinIcon, colored, itemColors, owlIcon, swatch, tabIcons } from './art';

const BTN_COIN = colored(coinIcon('cp-act-coin'));
import { createCelebrate } from './celebrate';
import { createNav } from './nav';

export type ShopMode = 'shop' | 'bag';
type Tab = 'voile' | 'sillage' | 'pouvoir' | 'carnet';
const TABS: { tab: Tab; label: string }[] = [
  { tab: 'voile', label: 'Voiles' }, { tab: 'sillage', label: 'Sillages' }, { tab: 'pouvoir', label: 'Pouvoirs' }, { tab: 'carnet', label: 'Carnet' },
];
const tabOf = (item: Item): Tab => (item.kind === 'fete' ? 'pouvoir' : item.kind);
/** The action button is armed this long after a selection (a double tap never buys by accident). */
const ARM_MS = 350;

/** Madame Chouette's lines (docs/design/boutique.md § 8). */
export const LINES = {
  hello: 'Bonjour ! Moi, c’est Madame Chouette. Tu as des pièces ?',
  welcome: 'Hou hou ! Regarde mes trésors !',
  tryOn: 'Tu peux l’essayer !',
  bought: 'Chouette ! C’est à toi.',
  suitsF: 'Elle te va trop bien !',
  suitsM: 'Il te va trop bien !',
  missing: (n: number) => `Il te manque ${n} pièce${n > 1 ? 's' : ''}. Va ouvrir des coffres !`,
  all: 'Tu as tout ! Un petit feu d’artifice ?',
  bye: 'Au revoir ! Reviens vite !',
  hidden: 'Celui-là se cache dans un coffre royal !',
  feu: 'Ferme la boutique et regarde le ciel !',
  off: 'D’accord, je le range.',
  wings: 'Toi, tu voles avec tes ailes ! Cette voile servira à tes autres héros.',
  bag: 'Choisis ce que tu portes.',
};

interface Card {
  item: Item;
  el: HTMLButtonElement;
  price: HTMLElement;
  bar: HTMLElement;
  state: HTMLElement;
  stamp: HTMLElement;
  /** Last rendered state key (DOM written only when it changes). */
  key: string;
}

export interface ShopScreen {
  el: HTMLElement;
  readonly isOpen: boolean;
  readonly mode: ShopMode | null;
  open(mode: ShopMode): void;
  close(): void;
  /** Re-read the economy (purse, owned, worn, Carnet). */
  refresh(): void;
  update(dt: number): void;
  say(text: string, mood?: 'happy' | 'tilt'): void;
  /** A purchase went through: the joyful moment. */
  celebrate(id: ItemId): void;
}

export function createShopScreen(ctx: GameContext, onClose: () => void): ShopScreen {
  const eco = ctx.economy;
  const level = ctx.level;

  // ---------------------------------------------------------------- skeleton
  const el = h('div', 'cp-modal cp-shop');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', level.shop.name);
  el.innerHTML =
    `<div class="cp-shop-stage">
       <div class="cp-shop-owl"><span class="cp-shop-owl-pic">${owlIcon}</span><div class="cp-shop-say"><b>${level.shop.merchantName}</b><span></span></div></div>
     </div>
     <div class="cp-shop-panel">
       <div class="cp-shop-head">
         <div class="cp-shop-awning"></div>
         <div class="cp-shop-title t-shop">${displayText('CHEZ CHOUETTE', { size: 100, width: 760 })}</div>
         <div class="cp-shop-title t-bag">${displayText('MON SAC', { size: 100, width: 430 })}</div>
         <div class="cp-shop-wallet"><span class="cp-shop-wallet-ico">${coinIcon()}</span><b>0</b></div>
       </div>
       <div class="cp-shop-tabs" role="tablist"></div>
       <div class="cp-shop-body"></div>
       <div class="cp-shop-bar">
         <div class="cp-shop-info"><span class="cp-shop-rar"></span><b class="cp-shop-name"></b><small class="cp-shop-desc"></small></div>
         <div class="cp-shop-acts"></div>
       </div>
     </div>
     <div class="cp-shop-fx"></div>`;
  const stage = el.querySelector('.cp-shop-stage') as HTMLElement;
  const owl = el.querySelector('.cp-shop-owl') as HTMLElement;
  const owlPic = el.querySelector('.cp-shop-owl-pic') as HTMLElement;
  const sayBox = el.querySelector('.cp-shop-say') as HTMLElement;
  const sayText = el.querySelector('.cp-shop-say span') as HTMLElement;
  const panel = el.querySelector('.cp-shop-panel') as HTMLElement;
  const head = el.querySelector('.cp-shop-head') as HTMLElement;
  const walletEl = el.querySelector('.cp-shop-wallet') as HTMLElement;
  const walletNum = el.querySelector('.cp-shop-wallet b') as HTMLElement;
  const walletIco = el.querySelector('.cp-shop-wallet-ico') as HTMLElement;
  const tabsEl = el.querySelector('.cp-shop-tabs') as HTMLElement;
  const body = el.querySelector('.cp-shop-body') as HTMLElement;
  const rarEl = el.querySelector('.cp-shop-rar') as HTMLElement;
  const nameEl = el.querySelector('.cp-shop-name') as HTMLElement;
  const descEl = el.querySelector('.cp-shop-desc') as HTMLElement;
  const acts = el.querySelector('.cp-shop-acts') as HTMLElement;
  const fxLayer = el.querySelector('.cp-shop-fx') as HTMLElement;
  const fx = createCelebrate(fxLayer);
  const canAnimate = typeof el.animate === 'function';

  const closeBtn = button('cp-round cp-shop-x', `${closeIcon}<i class="cp-shop-pad g-pad k-b">B</i>`, () => onClose(), 'Fermer');
  head.appendChild(closeBtn);
  const byeBtn = button('cp-btn cp-btn-blue cp-shop-bye', '<span>Au revoir !</span><kbd class="cp-key cp-shop-glyph g-key">Échap</kbd><i class="cp-shop-pad g-pad k-b">B</i>', () => onClose());
  stage.appendChild(byeBtn);

  // ---------------------------------------------------------------- drag across the 3D area: spin the hero (fitting room)
  // One finger or the mouse; a tap does nothing (closing is ×, « Au revoir ! », Échap, B). The 3D area is the stage
  // element itself (it covers the canvas next to / above the panel), so the game's own touch input never sees it.
  let dragId = -1, dragX = 0;
  stage.addEventListener('pointerdown', (e) => {
    if (e.target !== stage || dragId >= 0) return;
    dragId = e.pointerId; dragX = e.clientX;
    try { stage.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    e.preventDefault();
  });
  stage.addEventListener('pointermove', (e) => {
    if (e.pointerId !== dragId) return;
    const dx = e.clientX - dragX;
    dragX = e.clientX;
    if (dx) ctx.player.spinFitting(dx * 0.012);
  });
  const dragEnd = (e: PointerEvent) => { if (e.pointerId === dragId) dragId = -1; };
  stage.addEventListener('pointerup', dragEnd);
  stage.addEventListener('pointercancel', dragEnd);
  stage.addEventListener('lostpointercapture', dragEnd);

  // ---------------------------------------------------------------- tabs
  const tabBtns = new Map<Tab, { b: HTMLButtonElement; badge: HTMLElement }>();
  for (const { tab, label } of TABS) {
    const b = button('cp-shop-tab', `<span class="cp-shop-tab-ico">${tabIcons[tab]}</span><span class="cp-shop-tab-label">${label}</span><i class="cp-shop-badge"></i>`, () => setTab(tab, true), label);
    b.setAttribute('role', 'tab');
    b.dataset.tab = tab;
    tabsEl.appendChild(b);
    tabBtns.set(tab, { b, badge: b.querySelector('.cp-shop-badge') as HTMLElement });
  }

  // ---------------------------------------------------------------- cards
  const cards = new Map<ItemId, Card>();
  const grids = new Map<Tab, HTMLElement>();
  for (const { tab } of TABS) {
    const g = h('div', tab === 'carnet' ? 'cp-shop-carnet' : 'cp-shop-grid');
    g.dataset.tab = tab;
    g.setAttribute('role', 'tabpanel');
    body.appendChild(g);
    grids.set(tab, g);
  }
  const emptyPowers = h('p', 'cp-shop-empty', 'Pas encore de pouvoir.<br>Madame Chouette en vend au Marché !');
  grids.get('pouvoir')!.appendChild(emptyPowers);

  const hiddenArt = new Map<ItemId, string>();
  for (const item of CATALOGUE) {
    const rar = RARITIES[item.rarity];
    const b = button('cp-item', '', (e) => onCard(item, e.detail === 0));
    b.dataset.id = item.id;
    b.style.setProperty('--rar', rar.color);
    b.innerHTML =
      `<span class="cp-item-art">${swatch(item, item.source === 'coffre')}</span>
       <span class="cp-item-rar">${rar.label}</span>
       <span class="cp-item-name">${item.name}</span>
       <span class="cp-item-foot"><span class="cp-item-price">${coinIcon()}<b>${item.price}</b></span><span class="cp-item-state"></span></span>
       <i class="cp-item-bar"><i></i></i>
       <span class="cp-item-stamp">À toi !</span>
       <i class="cp-item-shine"></i>`;
    if (item.source === 'coffre') hiddenArt.set(item.id, swatch(item));
    grids.get(tabOf(item))!.insertBefore(b, item.kind === 'pouvoir' || item.kind === 'fete' ? emptyPowers : null);
    cards.set(item.id, {
      item, el: b, key: '',
      price: b.querySelector('.cp-item-price') as HTMLElement,
      bar: b.querySelector('.cp-item-bar i') as HTMLElement,
      state: b.querySelector('.cp-item-state') as HTMLElement,
      stamp: b.querySelector('.cp-item-stamp') as HTMLElement,
    });
  }

  // ---------------------------------------------------------------- Carnet (the 18 riddles, grouped by place)
  const carnet = grids.get('carnet')!;
  const carnetHead = h('div', 'cp-carnet-head',
    `<span class="cp-carnet-ico">${chestIcon('dore')}</span><div><b class="cp-carnet-count">0/${level.chests.length}</b><small>coffres trouvés</small></div><i class="cp-carnet-bar"><i></i></i>`);
  carnet.appendChild(carnetHead);
  const carnetCount = carnetHead.querySelector('.cp-carnet-count') as HTMLElement;
  const carnetBar = carnetHead.querySelector('.cp-carnet-bar i') as HTMLElement;
  const places = ['citadel', 'market', 'mill', 'garden', 'mage', 'watch', 'ciel'];
  const lines = new Map<string, { el: HTMLElement; text: HTMLElement; key: string }>();
  const groups: { el: HTMLElement; count: HTMLElement; ids: string[] }[] = [];
  for (const place of places) {
    const chests = level.chests.filter((c) => c.place === place);
    if (!chests.length) continue;
    const name = place === 'ciel' ? 'Dans le ciel' : level.islands.find((i) => i.id === place)?.name ?? place;
    const g = h('div', 'cp-carnet-group', `<div class="cp-carnet-place"><span>${name}</span><i></i></div>`);
    const count = g.querySelector('.cp-carnet-place i') as HTMLElement;
    for (const c of chests) {
      const line = h('div', `cp-carnet-line t-${c.tier}`,
        `<span class="cp-carnet-chest">${chestIcon(c.tier)}</span><span class="cp-carnet-text"></span><span class="cp-carnet-val">${coinIcon()}<b>${CHEST_TIERS[c.tier].coins}</b></span><span class="cp-carnet-tick">${checkIcon}</span>`);
      g.appendChild(line);
      lines.set(c.id, { el: line, text: line.querySelector('.cp-carnet-text') as HTMLElement, key: '' });
    }
    carnet.appendChild(g);
    groups.push({ el: g, count, ids: chests.map((c) => c.id) });
  }

  // ---------------------------------------------------------------- action bar
  const actBtn = button('cp-btn cp-shop-act', '<span class="cp-shop-act-label"></span><i class="cp-shop-act-sw"><i></i></i><kbd class="cp-key cp-shop-glyph g-key">Entrée</kbd><i class="cp-shop-pad g-pad k-a">A</i>', () => act());
  const actLabel = actBtn.querySelector('.cp-shop-act-label') as HTMLElement;
  const offBtn = button('cp-btn cp-btn-ghost cp-shop-off', '<span>Enlever</span>', () => takeOff());
  acts.append(offBtn, actBtn);

  // ---------------------------------------------------------------- state
  let isOpen = false;
  let mode: ShopMode | null = null;
  let tab: Tab = 'voile';
  const selected: Record<Tab, ItemId | null> = { voile: null, sillage: null, pouvoir: null, carnet: null };
  let selectAt = -1e9;
  let walletShown = eco.coins, walletInt = -1;
  let greeted = false;
  let barKey = '';
  let lastGlyph = '';

  const worn = (item: Item): boolean =>
    (item.kind === 'voile' && eco.loadout.voile === item.key) || (item.kind === 'sillage' && eco.loadout.sillage === item.key)
    || (item.kind === 'pouvoir' && eco.loadout.powers.has(item.key));
  const tried = (item: Item): boolean =>
    (item.kind === 'voile' && eco.look.voile === item.key && eco.loadout.voile !== item.key)
    || (item.kind === 'sillage' && eco.look.sillage === item.key && eco.loadout.sillage !== item.key);
  const isHidden = (item: Item) => item.source === 'coffre' && !eco.owns(item.id);
  const owned = (item: Item) => !item.repeatable && eco.owns(item.id);
  const isStarter = (item: Item) => item.source === 'depart';

  // A hero with its own wings wears no sail: the owl says so, and nothing speaks of a glider.
  const how = (item: PowerItem) => (item.howToWings && heroHasWings(ctx) ? item.howToWings : item.howTo);
  const suits = (item: Item) => (item.kind !== 'voile' ? LINES.suitsM : heroHasWings(ctx) ? LINES.wings : LINES.suitsF);

  // ---------------------------------------------------------------- owl
  let sayTimer = 0;
  function say(text: string, mood?: 'happy' | 'tilt'): void {
    if (sayText.textContent !== text) sayText.textContent = text;
    if (!canAnimate || !isOpen) return;
    sayBox.animate([{ transform: 'scale(.85)', opacity: 0.4 }, { transform: 'scale(1.05)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)' }], { duration: 300, easing: 'cubic-bezier(.2,1.6,.4,1)' });
    if (mood === 'happy') owlPic.animate([{ transform: 'translateY(0) rotate(0)' }, { transform: 'translateY(-22%) rotate(-8deg)', offset: 0.3 }, { transform: 'translateY(0) rotate(6deg)', offset: 0.6 }, { transform: 'translateY(-8%) rotate(0)', offset: 0.8 }, { transform: 'none' }], { duration: 700, easing: 'ease-out' });
    else if (mood === 'tilt') owlPic.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(-16deg)', offset: 0.3 }, { transform: 'rotate(-16deg)', offset: 0.7 }, { transform: 'rotate(0)' }], { duration: 900, easing: 'ease-in-out' });
    clearTimeout(sayTimer);
  }

  // ---------------------------------------------------------------- selection & actions
  function setTab(t: Tab, user = false): void {
    tab = t;
    for (const [k, v] of tabBtns) { const on = k === t; v.b.classList.toggle('on', on); v.b.setAttribute('aria-selected', String(on)); }
    for (const [k, g] of grids) g.classList.toggle('on', k === t);
    el.dataset.tab = t;
    if (t !== 'carnet' && !selected[t]) selected[t] = defaultSelection(t);
    if (user && t !== 'carnet') {
      // Changing tab drops a try-on that this tab cannot show any more, and tries on this tab's selection.
      const id = selected[t];
      const item = id ? cards.get(id)!.item : null;
      if (mode === 'shop') eco.preview(item && (item.kind === 'voile' || item.kind === 'sillage') && !isHidden(item) && !worn(item) ? item.id : null);
    }
    renderCards();
    renderBar();
    const g = grids.get(t)!;
    g.scrollTop = 0;
    const s = selected[t];
    if (s) cards.get(s)!.el.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }

  function defaultSelection(t: Tab): ItemId | null {
    let first: ItemId | null = null;
    for (const c of cards.values()) {
      if (tabOf(c.item) !== t) continue;
      if (mode === 'bag' && !owned(c.item)) continue;
      if (worn(c.item) && c.item.kind !== 'pouvoir') return c.item.id;
      first ??= c.item.id;
    }
    return first;
  }

  function select(id: ItemId): void {
    const item = cards.get(id)!.item;
    const t = tabOf(item);
    if (selected[t] !== id) selectAt = performance.now();
    selected[t] = id;
    renderCards();
    renderBar();
  }

  /** A tap (or Enter / A when `strong`) on a card. */
  function onCard(item: Item, strong: boolean): void {
    const was = selected[tabOf(item)] === item.id;
    select(item.id);
    if (isHidden(item)) { say(LINES.hidden, 'tilt'); return; }
    if (item.kind === 'voile' || item.kind === 'sillage') {
      if (owned(item)) {
        if (!worn(item)) { eco.equip(item.id); say(suits(item), 'happy'); }
        else if (mode === 'shop') eco.preview(null);
      } else if (mode === 'shop') {
        eco.preview(item.id);
        if (strong && was) act(); else say(item.kind === 'voile' && heroHasWings(ctx) ? LINES.wings : LINES.tryOn);
      }
      return;
    }
    if (strong && was) { act(); return; }
    if (item.kind === 'pouvoir') say(owned(item) ? how(item) : item.description);
    else if (mode === 'shop') say(item.description);
  }

  /** Focus moved onto a card (keyboard arrows, d-pad): select it and try it on, without wearing or buying. */
  function onFocusCard(item: Item): void {
    select(item.id);
    if (mode !== 'shop' || isHidden(item)) return;
    if (item.kind === 'voile' || item.kind === 'sillage') eco.preview(worn(item) ? null : item.id);
  }

  function act(): void {
    const id = selected[tab];
    if (!id || tab === 'carnet') return;
    const item = cards.get(id)!.item;
    if (isHidden(item)) { say(LINES.hidden, 'tilt'); return; }
    if (performance.now() - selectAt < ARM_MS) return;
    if (!owned(item)) {
      if (mode !== 'shop') return;
      const check = eco.canBuy(id);
      if (check.ok) { eco.buy(id); return; }
      if (check.reason === 'coins') {
        eco.buy(id); // refused: the economy emits shop:refused (the soft « bop », the owl tilts her head)
        say(LINES.missing(check.missing), 'tilt');
        if (canAnimate) {
          const wob: Keyframe[] = [{ transform: 'translateX(0)' }, { transform: 'translateX(-.35em) rotate(-2deg)' }, { transform: 'translateX(.3em) rotate(2deg)' }, { transform: 'translateX(-.2em)' }, { transform: 'translateX(0)' }];
          actBtn.animate(wob, { duration: 420, easing: 'ease-in-out' });
          cards.get(id)!.price.animate(wob, { duration: 420, easing: 'ease-in-out' });
        }
      }
      return;
    }
    if (item.kind === 'pouvoir') {
      const on = !eco.loadout.powers.has(item.key);
      eco.setPower(item.key, on);
      say(on ? how(item) : LINES.off, on ? 'happy' : undefined);
      return;
    }
    if ((item.kind === 'voile' || item.kind === 'sillage') && !worn(item)) {
      eco.equip(id);
      say(suits(item), 'happy');
    }
  }

  function takeOff(): void {
    const id = selected[tab];
    if (!id) return;
    const item = cards.get(id)!.item;
    if (item.kind === 'voile') eco.equip(`voile:${DEFAULT_VOILE}`);
    else if (item.kind === 'sillage') eco.equip(`sillage:${DEFAULT_SILLAGE}`);
    say(LINES.off);
  }

  // ---------------------------------------------------------------- rendering (on events only, never per frame)
  function renderCards(): void {
    const coins = eco.coins;
    for (const c of cards.values()) {
      const it = c.item;
      const hid = isHidden(it), own = owned(it), on = worn(it), tr = tried(it);
      const short = !own && !hid && it.price > coins;
      const sel = selected[tabOf(it)] === it.id;
      const key = `${hid}${own}${on}${tr}${short}${sel}${short ? Math.floor((coins / it.price) * 20) : 0}`;
      if (key === c.key) continue;
      const wasHidden = c.key !== '' && c.key.startsWith('true') && !hid;
      c.key = key;
      const b = c.el;
      b.classList.toggle('hidden', hid);
      b.classList.toggle('owned', own);
      b.classList.toggle('worn', on);
      b.classList.toggle('tried', tr);
      b.classList.toggle('short', short);
      b.classList.toggle('sel', sel);
      b.setAttribute('aria-pressed', String(sel));
      if (hid) {
        c.state.textContent = 'Coffre royal';
        b.querySelector('.cp-item-name')!.textContent = '???';
        // hidden again (a wiped save): back to the mystery art
        if (b.dataset.revealed === '1') { b.querySelector('.cp-item-art')!.innerHTML = swatch(it, true); b.dataset.revealed = ''; }
      } else {
        // Reveal a royal item's real art once it is owned, also when it was already owned the first time the
        // screen draws (the card is built with the mystery art).
        const art = hiddenArt.get(it.id);
        if (wasHidden || (art && b.dataset.revealed !== '1') || b.querySelector('.cp-item-name')!.textContent === '???') {
          b.querySelector('.cp-item-name')!.textContent = it.name;
          if (art) { b.querySelector('.cp-item-art')!.innerHTML = art; b.dataset.revealed = '1'; }
        }
        c.state.textContent = !own ? '' : it.kind === 'pouvoir' ? (on ? 'Activé ✓' : 'Désactivé')
          : on ? 'Porté ✓' : it.source === 'coffre' ? 'Trésor' : 'À toi';
      }
      if (short) c.bar.style.transform = `scaleX(${Math.min(1, coins / it.price).toFixed(2)})`;
    }
    // Badges: how many things can be bought right now in each tab; the Carnet shows its count.
    if (mode === 'shop') {
      for (const { tab: t } of TABS) {
        if (t === 'carnet') continue;
        let n = 0;
        for (const c of cards.values()) if (tabOf(c.item) === t && !owned(c.item) && c.item.source === 'boutique' && !c.item.repeatable && c.item.price <= coins) n++;
        const badge = tabBtns.get(t)!.badge;
        const txt = n ? String(n) : '';
        if (badge.textContent !== txt) badge.textContent = txt;
      }
    } else for (const { tab: t } of TABS) if (t !== 'carnet') tabBtns.get(t)!.badge.textContent = '';
    let powersOwned = 0;
    for (const c of cards.values()) if (c.item.kind === 'pouvoir' && owned(c.item)) powersOwned++;
    emptyPowers.classList.toggle('show', mode === 'bag' && powersOwned === 0);
    renderCarnet();
  }

  function renderCarnet(): void {
    let found = 0;
    for (const c of level.chests) {
      const l = lines.get(c.id)!;
      const f = eco.found.has(c.id), o = eco.opened.has(c.id);
      if (f) found++;
      const key = `${f}${o}`;
      if (key === l.key) continue;
      l.key = key;
      l.el.classList.toggle('found', f);
      l.el.classList.toggle('opened', o);
      l.text.innerHTML = f
        ? `<b>${c.name}</b><small>${o ? 'Ouvert ✓' : 'Encore plein ! Retourne l’ouvrir.'}</small>`
        : `<i>« ${c.riddle} »</i>`;
    }
    for (const g of groups) {
      let n = 0;
      for (const id of g.ids) if (eco.found.has(id)) n++;
      const t = `${n}/${g.ids.length}`;
      if (g.count.textContent !== t) g.count.textContent = t;
      g.el.classList.toggle('done', n === g.ids.length);
    }
    const total = level.chests.length;
    const t = `${found}/${total}`;
    if (carnetCount.textContent !== t) {
      carnetCount.textContent = t;
      carnetBar.style.transform = `scaleX(${(found / total).toFixed(3)})`;
      tabBtns.get('carnet')!.badge.textContent = t;
    }
  }

  function renderBar(): void {
    const id = tab === 'carnet' ? null : selected[tab];
    const item = id ? cards.get(id)!.item : null;
    const coins = eco.coins;
    let k = 'none';
    if (item) {
      const own = owned(item), hid = isHidden(item), on = worn(item);
      k = `${item.id}|${own}|${hid}|${on}|${Math.min(item.price, coins)}|${mode}`;
    } else k = `carnet|${eco.found.size}`;
    if (k === barKey) return;
    barKey = k;
    el.classList.toggle('no-act', !item);
    actBtn.className = 'cp-btn cp-shop-act';
    offBtn.classList.remove('show');
    if (!item) {
      rarEl.textContent = '';
      nameEl.textContent = 'Le Carnet des trésors';
      descEl.textContent = 'Chaque énigme cache un coffre. Trouve-les tous !';
      return;
    }
    const rar = RARITIES[item.rarity];
    rarEl.textContent = rar.label;
    rarEl.style.setProperty('--rar', rar.color);
    if (isHidden(item)) {
      nameEl.textContent = '???';
      descEl.textContent = 'Caché dans un coffre royal. Introuvable en boutique !';
      actLabel.textContent = 'Dans un coffre';
      actBtn.classList.add('locked');
      return;
    }
    nameEl.textContent = item.name;
    descEl.textContent = item.kind === 'pouvoir' && owned(item) ? how(item) : item.description;
    if (!owned(item)) {
      if (mode !== 'shop') { actLabel.textContent = 'À la boutique'; actBtn.classList.add('locked'); return; }
      const missing = item.price - coins;
      if (missing > 0) { actLabel.textContent = `Encore ${missing} pièce${missing > 1 ? 's' : ''}`; actBtn.classList.add('short'); }
      else actLabel.innerHTML = `${item.repeatable ? 'Lancer' : 'Acheter'} · ${BTN_COIN}${item.price}`;
      return;
    }
    if (item.kind === 'pouvoir') {
      const on = worn(item);
      actLabel.textContent = on ? 'Activé' : 'Désactivé';
      actBtn.classList.add('toggle', on ? 'on' : 'off');
      return;
    }
    if (worn(item)) {
      actLabel.textContent = 'Porté ✓';
      actBtn.classList.add('worn');
      if (!isStarter(item)) offBtn.classList.add('show');
    } else {
      actLabel.textContent = 'Porter';
      actBtn.classList.add('btn-blue');
    }
  }

  function renderAll(): void { renderCards(); renderBar(); }

  // ---------------------------------------------------------------- purchase moment
  const v = new THREE.Vector3();
  /** Where Madame Chouette is on screen (the 3D owl when visible, else her picture in the corner). */
  function owlScreen(out: { x: number; y: number }): void {
    const m = level.shop.merchant.position;
    v.set(m[0], m[1] + 0.7, m[2]).project(ctx.camera);
    const x = (v.x * 0.5 + 0.5) * innerWidth, y = (-v.y * 0.5 + 0.5) * innerHeight;
    const pr = panel.getBoundingClientRect();
    const inside = v.z < 1 && x > 0 && x < innerWidth && y > 0 && y < innerHeight;
    const underPanel = x > pr.left && x < pr.right && y > pr.top && y < pr.bottom;
    if (inside && !underPanel) { out.x = x; out.y = y; return; }
    const r = owlPic.getBoundingClientRect();
    out.x = r.left + r.width / 2; out.y = r.top + r.height / 2;
  }
  const owlAt = { x: 0, y: 0 };

  function celebrate(id: ItemId): void {
    const c = cards.get(id);
    if (!c) return;
    const item = c.item;
    renderAll();
    const wr = walletIco.getBoundingClientRect();
    owlScreen(owlAt);
    const n = Math.min(10, Math.max(4, Math.round(item.price / 15)));
    // The last coin lands: Madame Chouette's picture hops (the 3D owl flaps on shop:bought, see city/echoppe.ts).
    fx.coins(n, wr.left + wr.width / 2, wr.top + wr.height / 2, owlAt.x, owlAt.y, (i) => {
      if (i === n - 1 && canAnimate && isOpen) owlPic.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18) rotate(-6deg)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 380, easing: 'cubic-bezier(.2,1.6,.4,1)' });
    });
    const cr = c.el.getBoundingClientRect();
    fx.confetti(cr.left + cr.width / 2, cr.top + cr.height * 0.4, itemColors(item));
    if (canAnimate) {
      if (!item.repeatable) c.stamp.animate([{ transform: 'rotate(-14deg) scale(2.4)', opacity: 0 }, { transform: 'rotate(-14deg) scale(.92)', opacity: 1, offset: 0.35 }, { transform: 'rotate(-14deg) scale(1.05)', opacity: 1, offset: 0.5 }, { transform: 'rotate(-14deg) scale(1)', opacity: 1, offset: 0.85 }, { transform: 'rotate(-14deg) scale(1)', opacity: 0 }], { duration: 1700, easing: 'ease-out' });
      c.el.animate([{ transform: 'scale(1)' }, { transform: 'scale(.94)', offset: 0.15 }, { transform: 'scale(1.08)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 600, easing: 'cubic-bezier(.2,1.6,.4,1)' });
      walletEl.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 420, easing: 'cubic-bezier(.2,1.6,.4,1)' });
    }
    c.el.classList.remove('shine'); void c.el.offsetWidth; c.el.classList.add('shine');
    try { navigator.vibrate?.(30); } catch { /* not allowed */ }
    if (item.kind === 'fete') { say(LINES.feu, 'happy'); return; }
    say(LINES.bought, 'happy');
    const follow = item.kind === 'pouvoir' ? how(item) : suits(item);
    clearTimeout(sayTimer);
    sayTimer = window.setTimeout(() => { if (isOpen) say(follow); }, 1900);
  }

  // ---------------------------------------------------------------- keyboard / gamepad
  const candidates = (): HTMLElement[] => {
    const out: HTMLElement[] = [];
    el.querySelectorAll('button').forEach((b) => { if (b.offsetParent !== null && !b.disabled) out.push(b as HTMLElement); });
    return out;
  };
  const initialFocus = (): HTMLElement => {
    const id = tab === 'carnet' ? null : selected[tab];
    return id ? cards.get(id)!.el : tabBtns.get(tab)!.b;
  };
  const nav = createNav(el, {
    candidates,
    initial: initialFocus,
    focused(f) {
      const id = f.dataset.id as ItemId | undefined;
      if (id && cards.has(id)) onFocusCard(cards.get(id)!.item);
    },
    activate(f) {
      const id = f.dataset.id as ItemId | undefined;
      if (id && cards.has(id)) onCard(cards.get(id)!.item, true);
      else (f as HTMLButtonElement).click();
    },
    back: () => onClose(),
    tab(dir) {
      const i = TABS.findIndex((t) => t.tab === tab);
      const n = TABS[(i + dir + TABS.length) % TABS.length].tab;
      setTab(n, true);
      nav.focus(n === 'carnet' ? tabBtns.get(n)!.b : (selected[n] ? cards.get(selected[n]!)!.el : tabBtns.get(n)!.b));
    },
    action: () => act(),
  });

  // ---------------------------------------------------------------- public
  const screen: ShopScreen = {
    el,
    get isOpen() { return isOpen; },
    get mode() { return mode; },
    open(m) {
      mode = m;
      isOpen = true;
      el.classList.toggle('bag', m === 'bag');
      for (const c of cards.values()) c.key = '';
      barKey = '';
      selected.voile = selected.sillage = selected.pouvoir = null;
      walletShown = eco.coins; walletInt = -1;
      setTab(tab === 'carnet' && m === 'shop' ? 'voile' : tab);
      if (m === 'shop') {
        let all = true;
        for (const c of cards.values()) if (c.item.source === 'boutique' && !c.item.repeatable && !eco.owns(c.item.id)) all = false;
        const first = !greeted && eco.owned.size <= 2;
        greeted = true;
        sayText.textContent = all ? LINES.all : first ? LINES.hello : LINES.welcome;
      } else sayText.textContent = LINES.bag;
      el.classList.add('open');
      nav.setActive(true);
      lastGlyph = '';
      const dev = ctx.input.lastDevice;
      // Keyboard / gamepad: the focus starts on the selection (touch and mouse never see a focus ring).
      if (dev !== 'touch') window.setTimeout(() => { if (isOpen && !el.contains(document.activeElement)) nav.focus(initialFocus()); }, 60);
      if (canAnimate && m === 'shop') owl.animate([{ transform: 'translateY(-1.5em) scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 500, delay: 150, easing: 'cubic-bezier(.2,1.5,.4,1)', fill: 'backwards' });
    },
    close() {
      isOpen = false;
      mode = null;
      nav.setActive(false);
      clearTimeout(sayTimer);
      el.classList.remove('open');
      if (el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    },
    refresh() { if (isOpen) renderAll(); },
    update(dt) {
      if (!isOpen) return;
      nav.update(dt);
      // Purse in the header: rolls to the new value (down after a purchase).
      const target = eco.coins;
      if (walletShown !== target) {
        const d = target - walletShown;
        const step = Math.max(20, Math.abs(d) * 4) * dt;
        walletShown = Math.abs(d) <= step ? target : walletShown + Math.sign(d) * step;
      }
      const n = Math.round(walletShown);
      if (n !== walletInt) { walletInt = n; walletNum.textContent = String(n); }
      // Button glyphs follow the device in hand.
      const dev = ctx.input.lastDevice === 'gamepad' || nav.device === 'pad' ? 'pad' : ctx.input.lastDevice === 'keyboard' ? 'key' : 'touch';
      if (dev !== lastGlyph) { lastGlyph = dev; el.dataset.dev = dev; }
    },
    say,
    celebrate,
  };
  return screen;
}
