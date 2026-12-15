/**
 * The joyful bits of the shop screen, all DOM + Web Animations (transform / opacity only), pooled:
 * coins that arc from one point to another (the purse to Madame Chouette), and a confetti burst in an item's colours.
 */
import { h } from '../dom';
import { coinIcon } from './art';

export interface Celebrate {
  /** `n` coins arc from (x0, y0) to (x1, y1) (client pixels), staggered; `onEach` runs as each one arrives. */
  coins(n: number, x0: number, y0: number, x1: number, y1: number, onEach?: (i: number) => void): void;
  /** Confetti bursting out of (x, y). */
  confetti(x: number, y: number, colors: readonly string[]): void;
}

const COINS = 10, CONFETTI = 36;

export function createCelebrate(layer: HTMLElement): Celebrate {
  const canAnimate = typeof layer.animate === 'function';
  const coins: HTMLElement[] = [];
  for (let i = 0; i < COINS; i++) { const c = h('i', 'cp-fly-coin', coinIcon()); layer.appendChild(c); coins.push(c); }
  const bits: HTMLElement[] = [];
  for (let i = 0; i < CONFETTI; i++) { const c = h('i', `cp-bit b${i % 3}`); layer.appendChild(c); bits.push(c); }
  let nextCoin = 0;

  return {
    coins(n, x0, y0, x1, y1, onEach) {
      n = Math.min(n, COINS);
      if (!canAnimate) { for (let i = 0; i < n; i++) onEach?.(i); return; }
      const lift = Math.min(160, Math.max(60, Math.abs(x1 - x0) * 0.35));
      for (let i = 0; i < n; i++) {
        const el = coins[nextCoin]; nextCoin = (nextCoin + 1) % COINS;
        const jx = ((i * 37) % 11 - 5) * 4, jy = ((i * 23) % 7 - 3) * 4;
        // Arc above both ends, but never above the top of the screen (purse and owl both sit near the top in landscape).
        const mx = (x0 + x1) / 2 + jx, my = Math.max(innerHeight * 0.14, Math.min(y0, y1) - lift) + jy + (Math.min(y0, y1) < innerHeight * 0.25 ? lift * 0.6 : 0);
        const a = el.animate([
          { transform: `translate3d(${x0}px,${y0}px,0) scale(.6) rotateY(0deg)`, opacity: 0 },
          { transform: `translate3d(${x0 + (mx - x0) * 0.3}px,${y0 + (my - y0) * 0.55}px,0) scale(1.15) rotateY(200deg)`, opacity: 1, offset: 0.22 },
          { transform: `translate3d(${mx}px,${my}px,0) scale(1.05) rotateY(420deg)`, opacity: 1, offset: 0.55 },
          { transform: `translate3d(${x1}px,${y1}px,0) scale(.55) rotateY(720deg)`, opacity: 0.9 },
        ], { duration: 640, delay: i * 70, easing: 'cubic-bezier(.35,.1,.55,1)', fill: 'backwards' });
        let done = false;
        const fin = () => { if (!done) { done = true; onEach?.(i); } };
        a.onfinish = fin; a.oncancel = fin;
      }
    },
    confetti(x, y, colors) {
      if (!canAnimate) return;
      for (let i = 0; i < CONFETTI; i++) {
        const el = bits[i];
        el.style.background = colors[i % colors.length];
        const ang = (i / CONFETTI) * Math.PI * 2 + ((i * 7) % 5) * 0.13;
        const sp = 70 + ((i * 53) % 9) * 14;
        const dx = Math.cos(ang) * sp, dy = Math.sin(ang) * sp * 0.8 - 50;
        const rot = ((i * 131) % 720) - 360;
        // Burst out fast and slow down, then fall and fade (per-keyframe easing; the timeline itself is linear).
        el.animate([
          { transform: `translate3d(${x}px,${y}px,0) rotate(0deg) scale(.4)`, opacity: 1, easing: 'cubic-bezier(.15,.75,.35,1)' },
          { transform: `translate3d(${x + dx}px,${y + dy}px,0) rotate(${rot * 0.5}deg) scale(1)`, opacity: 1, offset: 0.3, easing: 'cubic-bezier(.45,0,.75,.6)' },
          { transform: `translate3d(${x + dx * 1.3}px,${y + dy + 170}px,0) rotate(${rot}deg) scale(.85)`, opacity: 0 },
        ], { duration: 1300 + ((i * 29) % 5) * 100, easing: 'linear' });
      }
    },
  };
}
