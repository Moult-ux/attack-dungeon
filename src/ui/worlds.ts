/**
 * World picker: « La Cité Perchée » / « La Nuit des Zombies » / « L'Arène du Cimetière ». Big cards (picture + name +
 * line) on the title screen, and « Changer de monde » in the pause menu (one button per other world, asked twice).
 * Choosing the other world saves the game, then reloads the page into it (`switchWorld`, src/core/worlds.ts).
 *
 * Pictures are rendered from the game by tools/world-cards.mjs → public/assets/ui/monde-<key>.png.
 * Keyboard: Tab reaches the group (one stop), ←/→ (or ↑/↓) move between the cards, Enter/Space choose.
 */
import type { GameContext, WorldKey } from '../core/types';
import { WORLDS, switchWorld } from '../core/worlds';
import { button, h } from './dom';

export interface WorldPicker { el: HTMLElement }

/** Save, then reload into `key` (a short « Chargement… » first, so the tap visibly did something). */
export function goToWorld(ctx: GameContext, key: WorldKey): void {
  try { ctx.economy.save.flush(); } catch { /* best effort */ }
  window.setTimeout(() => switchWorld(key), 60);
}

export function createWorldPicker(ctx: GameContext): WorldPicker {
  const el = h('div', 'cp-worlds');
  el.appendChild(h('div', 'cp-heroes-tab cp-worlds-tab', '<span>Monde</span>'));
  const group = h('div', `cp-worlds-cards${WORLDS.length > 2 ? ' cp-worlds-many' : ''}`);
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', 'Choix du monde');
  el.appendChild(group);

  let leaving = false;
  const buttons = WORLDS.map((w) => {
    const current = w.key === ctx.world;
    const b = h('button', `cp-world${current ? ' on' : ''}`);
    b.type = 'button';
    b.dataset.key = w.key;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(current));
    b.setAttribute('aria-label', `${w.name} : ${w.description}`);
    b.tabIndex = current ? 0 : -1;
    b.innerHTML =
      `<span class="cp-world-pic"><img src="${ctx.assets.url(`ui/monde-${w.key}.png`)}" alt="" draggable="false"></span>
       <span class="cp-world-text"><b class="cp-world-name">${w.name}</b><small class="cp-world-line">${w.description}</small></span>
       <span class="cp-world-badge">${current ? 'Tu es ici' : 'Y aller'}</span>`;
    b.addEventListener('click', (e) => {
      if (e.detail !== 0) b.blur(); // a pointer click must not keep the focus (Space is "jump")
      if (current) { b.classList.remove('nudge'); void b.offsetWidth; b.classList.add('nudge'); return; }
      if (leaving) return;
      leaving = true;
      b.classList.add('busy');
      el.classList.add('leaving');
      b.querySelector('.cp-world-badge')!.textContent = 'Chargement…';
      goToWorld(ctx, w.key);
    });
    group.appendChild(b);
    return b;
  });

  // Arrow keys move the focus inside the group (choosing reloads the page, so it waits for Enter / Space).
  group.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = buttons[(Math.max(0, i) + step + buttons.length) % buttons.length];
    for (const b of buttons) b.tabIndex = b === next ? 0 : -1;
    next.focus({ preventScroll: true });
  });
  return { el };
}

/**
 * Pause-menu row: one button toward each other world, with its picture. First press arms it (« Vraiment ? Appuie
 * encore »), a second press within 3 s goes. `disarm()` when the menu opens again.
 */
export function createWorldSwitch(ctx: GameContext): { el: HTMLElement; disarm(): void } {
  const others = WORLDS.filter((w) => w.key !== ctx.world);
  const row = h('div', `cp-row cp-row-world${others.length > 1 ? ' cp-row-worlds' : ''}`);
  row.appendChild(h('label', '', 'Changer de monde'));
  const wrap = h('div', 'cp-world-gos');
  row.appendChild(wrap);
  const disarms = others.map((other) => {
    let armed = 0;
    const btn = button('cp-btn cp-btn-ghost cp-world-go',
      `<span class="cp-hero-mini cp-world-mini"><img src="${ctx.assets.url(`ui/monde-${other.key}.png`)}" alt="" draggable="false"></span><span class="cp-world-go-text">${other.name}</span>`,
      () => {
        if (!armed) {
          for (const d of disarms) d();
          btn.classList.add('armed');
          btn.querySelector('.cp-world-go-text')!.textContent = 'Vraiment ? Appuie encore';
          armed = window.setTimeout(disarm, 3000);
          return;
        }
        clearTimeout(armed);
        btn.querySelector('.cp-world-go-text')!.textContent = 'Chargement…';
        goToWorld(ctx, other.key);
      }, `Changer de monde : ${other.name}`);
    btn.dataset.key = other.key;
    const disarm = () => {
      clearTimeout(armed); armed = 0;
      btn.classList.remove('armed');
      btn.querySelector('.cp-world-go-text')!.textContent = other.name;
    };
    wrap.appendChild(btn);
    return disarm;
  });
  return { el: row, disarm: () => { for (const d of disarms) d(); } };
}
