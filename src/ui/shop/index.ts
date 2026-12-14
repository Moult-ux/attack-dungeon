/**
 * Shop & purse UI: the coin counter of the HUD, the « Boutique » prompt near the stall, the shop screen
 * (« Chez Chouette »: Voiles · Sillages · Pouvoirs · Carnet) and the purchase feedback.
 * Design: docs/design/boutique.md § Interface. State and rules live in `ctx.economy` — this is only a view.
 *
 * THIS FILE IS A PLACEHOLDER written by the lead with the contract: a plain counter, a plain prompt and a bare list
 * of the catalogue with working Acheter / Porter buttons. It keeps the whole loop playable while the real UI is built.
 * OWNER FROM HERE: the « boutique-ui » builder — everything under src/ui/shop/ is yours; keep the exported names
 * (`createShopUi`, `ShopUi`) and the three hooks ui/index.ts already calls (interact, close, update).
 */
import type { GameContext, ItemId } from '../../core/types';
import { CATALOGUE } from '../../core/catalogue';
import { button, h } from '../dom';
import type { Hud } from '../hud';
import './shop.css';

export interface ShopUiDeps {
  /** `.cp-root`: append your elements here. */
  root: HTMLElement;
  hud: Hud;
  /** Call with true while the shop screen is open: gameplay input then reads as neutral (ui/index.ts owns inputBridge). */
  setBlocked(on: boolean): void;
}

export interface ShopUi {
  readonly isOpen: boolean;
  /** E / gamepad Y / the on-screen prompt: opens the shop when the hero stands on the rug. True when consumed. */
  interact(): boolean;
  /** Close the shop screen (Esc, ×, tap outside). */
  close(): void;
  /** Every frame, also while the game is paused. */
  update(dt: number): void;
}

export function createShopUi(ctx: GameContext, { root, hud, setBlocked }: ShopUiDeps): ShopUi {
  const eco = ctx.economy;

  // ---- purse: hidden until the first coin
  const purse = h('div', 'cp-purse', '<i class="cp-purse-coin"></i><b>0</b>');
  const purseNum = purse.querySelector('b') as HTMLElement;
  hud.el.appendChild(purse);
  let shown = -1;

  // ---- prompt: a real button, one thumb away from the jump button
  const prompt = button('cp-btn cp-shop-prompt', '<span>Boutique</span>', () => { ui.interact(); }, 'Ouvrir la boutique');
  root.appendChild(prompt);

  // ---- the (bare) shop screen
  const modal = h('div', 'cp-modal cp-shop');
  modal.innerHTML = `<div class="cp-card cp-shop-card"><div class="cp-card-tab"><span>${ctx.level.shop.name}</span></div><div class="cp-card-body"><div class="cp-shop-purse"></div><div class="cp-shop-list"></div><div class="cp-shop-foot"></div></div></div>`;
  const list = modal.querySelector('.cp-shop-list') as HTMLElement;
  const shopPurse = modal.querySelector('.cp-shop-purse') as HTMLElement;
  modal.querySelector('.cp-shop-foot')!.appendChild(button('cp-btn cp-btn-blue', '<span>Au revoir !</span>', () => ui.close()));
  modal.addEventListener('click', (e) => { if (e.target === modal) ui.close(); });
  root.appendChild(modal);

  const render = (): void => {
    shopPurse.textContent = `Ta bourse : ${eco.coins} pièces`;
    list.textContent = '';
    for (const item of CATALOGUE) {
      const owned = eco.owns(item.id);
      const worn = (item.kind === 'voile' && eco.loadout.voile === item.key) || (item.kind === 'sillage' && eco.loadout.sillage === item.key) || (item.kind === 'pouvoir' && eco.loadout.powers.has(item.key));
      const hidden = item.source === 'coffre' && !owned;
      const row = h('div', 'cp-shop-row');
      row.appendChild(h('span', 'cp-shop-name', hidden ? '??? — caché dans un coffre royal' : `${item.name} <small>${item.description}</small>`));
      if (!hidden) {
        const label = owned ? (worn ? (item.kind === 'pouvoir' ? 'Activé ✓' : 'Porté ✓') : item.kind === 'pouvoir' ? 'Activer' : 'Porter') : `Acheter · ${item.price}`;
        row.appendChild(button(`cp-btn ${owned ? 'cp-btn-blue' : ''}`, `<span>${label}</span>`, () => {
          const id: ItemId = item.id;
          if (!owned) eco.buy(id);
          else if (item.kind === 'pouvoir') eco.setPower(item.key, !worn);
          else eco.equip(id);
          render();
        }));
      }
      list.appendChild(row);
    }
  };

  let open = false;
  const ui: ShopUi = {
    get isOpen() { return open; },
    interact() {
      if (open || !eco.shop.near || !eco.openShop()) return false;
      return true;
    },
    close() { eco.closeShop(); },
    update() {
      const n = eco.coins - eco.inFlight;
      if (n !== shown) { shown = n; purseNum.textContent = String(n); purse.classList.toggle('show', eco.earned > 0); }
    },
  };

  ctx.events.on('shop:near', (e) => prompt.classList.toggle('show', e.near && !open));
  ctx.events.on('shop:opened', () => { open = true; setBlocked(true); prompt.classList.remove('show'); render(); modal.classList.add('open'); });
  ctx.events.on('shop:closed', () => { open = false; setBlocked(false); modal.classList.remove('open'); prompt.classList.toggle('show', eco.shop.near); });
  ctx.events.on('coins:changed', () => { if (open) render(); });
  ctx.events.on('shop:refused', (e) => { if (e.reason === 'coins') hud.toast('', `Il te manque ${e.missing} pièces. Va ouvrir des coffres !`, 2600); });
  ctx.events.on('chest:opened', (e) => hud.toast(`Trésor ${e.count}/${e.total}`, `+${e.coins} pièces`, 2400));
  return ui;
}
