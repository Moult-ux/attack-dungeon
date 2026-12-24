/**
 * Hero picker: the playable heroes as cards (portrait + name), on the title screen and in the pause menu.
 * A choice swaps the model live through `ctx.player.setHero` (the player module remembers it); the cards follow
 * `player:hero`, so a swap made elsewhere (console, other menu) shows here too.
 *
 * Portraits are pre-rendered cut-outs of the real models (tools/hero-portraits.mjs → public/assets/ui/heros-<key>.png).
 * Keyboard: Tab reaches the group, ←/→ (or ↑/↓) move between heroes and choose, Enter/Space choose.
 */
import type { GameContext, HeroKey } from '../core/types';
import { h } from './dom';

export interface HeroPicker {
  el: HTMLElement;
  /** Re-reads the hero on stage. */
  sync(): void;
}

export interface HeroPickerOptions {
  /** 'cards' = big portrait cards (title screen); 'seg' = a compact segmented choice (pause menu). */
  look: 'cards' | 'seg';
  /** Any interaction with the picker (choice, focus): the title screen frames the hero then. */
  onUse?(): void;
  /** A new hero is on stage after a choice made here. */
  onSwapped?(key: HeroKey): void;
}

export function createHeroPicker(ctx: GameContext, opts: HeroPickerOptions): HeroPicker {
  const seg = opts.look === 'seg';
  const group = h('div', seg ? 'cp-seg cp-hero-seg' : 'cp-heroes-cards');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', 'Choix du héros');

  let pending: HeroKey | null = null;
  const buttons = ctx.player.heroes.map((info) => {
    const b = h('button', seg ? 'cp-seg-btn cp-hero-opt' : 'cp-hero');
    b.type = 'button';
    b.dataset.key = info.key;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', info.name);
    b.title = info.description;
    const src = ctx.assets.url(`ui/heros-${info.key}.png`);
    b.innerHTML = seg
      ? `<span class="cp-hero-mini"><img src="${src}" alt="" draggable="false"></span><span>${info.name}</span>`
      : `<span class="cp-hero-pic"><img src="${src}" alt="" draggable="false"></span><span class="cp-hero-name">${info.name}</span>`;
    b.addEventListener('click', (e) => {
      choose(info.key);
      if (e.detail !== 0) b.blur(); // a pointer click must not keep the focus (Space is "jump")
    });
    group.appendChild(b);
    return b;
  });
  // three heroes or more: smaller cards, so the plate stays clear of « Jouer » and of the controls
  if (!seg && buttons.length > 2) group.classList.add('cp-many');
  // five or more: cards in two rows of three (one row of small faces in portrait); in the pause menu, faces only,
  // the chosen one's name beside its face
  if (buttons.length > 4) group.classList.add('cp-lots');
  // seven or eight: rows of four, a little smaller
  if (buttons.length > 6) group.classList.add('cp-crowd');

  const choose = (key: HeroKey) => {
    opts.onUse?.();
    if (key === (pending ?? ctx.player.hero)) return;
    pending = key;
    sync();
    ctx.player.setHero(key).then(
      () => { if (pending === key) pending = null; sync(); opts.onSwapped?.(key); },
      (err) => { console.error('[ui] changement de héros impossible', err); if (pending === key) pending = null; sync(); },
    );
  };

  // Arrow keys move the choice inside the group, like native radio buttons.
  group.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = buttons[(Math.max(0, i) + step + buttons.length) % buttons.length];
    next.focus({ preventScroll: true });
    choose(next.dataset.key as HeroKey);
  });
  group.addEventListener('focusin', () => opts.onUse?.());

  function sync(): void {
    const shown = pending ?? ctx.player.hero;
    for (const b of buttons) {
      const on = b.dataset.key === shown;
      b.classList.toggle('on', on);
      b.classList.toggle('busy', on && pending !== null);
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1; // one tab stop for the group
    }
  }
  ctx.events.on('player:hero', () => sync());
  sync();

  if (seg) return { el: group, sync };
  const el = h('div', 'cp-heroes');
  el.appendChild(h('div', 'cp-heroes-tab', '<span>Héros</span>'));
  el.appendChild(group);
  return { el, sync };
}
