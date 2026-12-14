/**
 * The purse of the HUD: a gold pill « ● 120 » under the crystal counter, at about 70 % of its size.
 * Hidden until the first coin, then it stays. It shows `coins − inFlight` (the coins still flying toward the hero are
 * not counted yet), so it ticks up as they land; any other jump (debug, a save found late, a purchase) rolls the
 * number instead of snapping. Pops on every `coin:landed` and lets a « +25 » chip float off per chest.
 */
import type { GameContext } from '../../core/types';
import { h } from '../dom';
import { coinIcon } from './art';

export interface Purse {
  el: HTMLElement;
  /** The coin icon (target of flying coins). */
  coinEl: HTMLElement;
  /** Every frame (also during the pause: it only animates the DOM). */
  update(dt: number): void;
  /** Floating « +n » chip. */
  gain(n: number): void;
  /** Play the bounce (throttled). */
  pop(): void;
}

export function createPurse(ctx: GameContext): Purse {
  const eco = ctx.economy;
  const el = h('div', 'cp-purse', `<span class="cp-purse-ico">${coinIcon()}</span><b>0</b><i class="cp-purse-ring"></i>`);
  el.setAttribute('aria-label', 'Pièces d’or');
  const num = el.querySelector('b') as HTMLElement;
  const coinEl = el.querySelector('.cp-purse-ico') as HTMLElement;
  // Pool of « +n » chips (two chests can be opened within a second).
  const chips: HTMLElement[] = [];
  for (let i = 0; i < 3; i++) { const c = h('span', 'cp-purse-gain'); el.appendChild(c); chips.push(c); }
  let nextChip = 0;

  let shown = eco.coins - eco.inFlight;   // displayed value (float while rolling)
  let shownInt = Math.round(shown);
  num.textContent = String(shownInt);
  let visible = false;
  let lastPop = -1;
  const canAnimate = typeof el.animate === 'function';
  const POP: Keyframe[] = [{ transform: 'scale(1)' }, { transform: 'scale(1.16)', offset: 0.3 }, { transform: 'scale(1)' }];
  const POP_COIN: Keyframe[] = [{ transform: 'rotateY(0deg) scale(1)' }, { transform: 'rotateY(180deg) scale(1.3)', offset: 0.45 }, { transform: 'rotateY(360deg) scale(1)' }];
  const POP_OPT: KeyframeAnimationOptions = { duration: 320, easing: 'cubic-bezier(.2,1.6,.4,1)' };
  const RISE: Keyframe[] = [
    { transform: 'translate(-50%, 0) scale(.6)', opacity: 0 },
    { transform: 'translate(-50%, -.6em) scale(1.15)', opacity: 1, offset: 0.25 },
    { transform: 'translate(-50%, -1.6em) scale(1)', opacity: 1, offset: 0.75 },
    { transform: 'translate(-50%, -2.4em) scale(.9)', opacity: 0 },
  ];
  const RISE_OPT: KeyframeAnimationOptions = { duration: 1400, easing: 'ease-out' };

  const purse: Purse = {
    el, coinEl,
    pop() {
      const now = performance.now();
      if (!canAnimate || now - lastPop < 75) return;
      lastPop = now;
      el.animate(POP, POP_OPT);
      coinEl.animate(POP_COIN, POP_OPT);
    },
    gain(n) {
      if (!canAnimate) return;
      const c = chips[nextChip]; nextChip = (nextChip + 1) % chips.length;
      c.textContent = `+${n}`;
      c.animate(RISE, RISE_OPT);
    },
    update(dt) {
      const want = eco.earned > 0;
      if (want !== visible) { visible = want; el.classList.toggle('show', want); }
      const target = Math.max(0, eco.coins - eco.inFlight);
      if (shown !== target) {
        const d = target - shown;
        // At least 14 a second (one coin = one tick), faster when far away: a big jump never takes more than ~0.5 s.
        const step = Math.max(14, Math.abs(d) * 5) * dt;
        shown = Math.abs(d) <= step ? target : shown + Math.sign(d) * step;
        const n = Math.round(shown);
        if (n !== shownInt) {
          if (n > shownInt) purse.pop(); // every coin that lands (throttled)
          shownInt = n;
          num.textContent = String(n);
        }
      }
    },
  };
  return purse;
}
