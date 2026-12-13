import * as THREE from 'three/webgpu';
import type { GameContext } from '../core/types';
import { h } from './dom';
import { gem } from './icons';

export interface Fx {
  /** White-out when the player falls into the clouds. */
  fadeOut(): void;
  fadeIn(): void;
  /** Screen-edge pulse on a pickup. */
  flash(): void;
  /** A crystal flies from its place on screen to the counter, then `onArrive` runs. */
  flyGem(world: THREE.Vector3, target: HTMLElement, onArrive: () => void): void;
}

const FLY_MS = 620;

export function createFx(ctx: GameContext, root: HTMLElement): Fx {
  const fade = h('div', 'cp-fade');
  const flash = h('div', 'cp-flash');
  const flyLayer = h('div', 'cp-fly-layer');
  root.append(flash, flyLayer, fade);

  // Small pool of flying gems (two pickups can overlap).
  const pool: HTMLElement[] = [];
  for (let i = 0; i < 3; i++) { const g = h('div', 'cp-fly', gem()); flyLayer.appendChild(g); pool.push(g); }
  let next = 0;
  const v = new THREE.Vector3();
  let fadeTimer = 0;
  const canAnimate = typeof flash.animate === 'function';

  return {
    fadeOut() {
      fade.classList.add('on');
      // Safety net: never leave the screen white if the respawn event gets lost.
      clearTimeout(fadeTimer);
      fadeTimer = window.setTimeout(() => fade.classList.remove('on'), 2600);
    },
    fadeIn() { clearTimeout(fadeTimer); fade.classList.remove('on'); },
    flash() {
      if (!canAnimate) return;
      flash.animate([{ opacity: 0 }, { opacity: 1, offset: 0.18 }, { opacity: 0 }], { duration: 650, easing: 'ease-out' });
    },
    flyGem(world, target, onArrive) {
      const w = innerWidth, hh = innerHeight;
      v.copy(world).project(ctx.camera);
      let x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * hh;
      // Behind the camera or off screen: start from the middle of the view.
      if (v.z > 1 || x < 0 || x > w || y < 0 || y > hh) { x = w * 0.5; y = hh * 0.52; }
      if (!canAnimate) { onArrive(); return; }
      const r = target.getBoundingClientRect();
      const tx = r.left + r.width / 2, ty = r.top + r.height / 2;
      const el = pool[next]; next = (next + 1) % pool.length;
      // Arc: rise a little and swell, then dive into the counter.
      const mx = x + (tx - x) * 0.35, my = Math.min(y, ty) - hh * 0.12 + (y - ty) * 0.25;
      const anim = el.animate([
        { transform: `translate3d(${x}px,${y}px,0) scale(.5) rotate(0deg)`, opacity: 0 },
        { transform: `translate3d(${mx}px,${my}px,0) scale(1.9) rotate(-18deg)`, opacity: 1, offset: 0.34, easing: 'cubic-bezier(.5,0,.9,.6)' },
        { transform: `translate3d(${tx}px,${ty}px,0) scale(.9) rotate(12deg)`, opacity: 1 },
      ], { duration: FLY_MS, easing: 'cubic-bezier(.2,.8,.4,1)', fill: 'none' });
      let done = false;
      const finish = () => { if (!done) { done = true; onArrive(); } };
      anim.onfinish = finish;
      anim.oncancel = finish;
      setTimeout(finish, FLY_MS + 200); // background tabs throttle animations
    },
  };
}
