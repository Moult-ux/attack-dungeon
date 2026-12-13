import type { GameContext } from '../core/types';
import { button, formatTime, h } from './dom';
import { clockIcon, gem, pauseIcon } from './icons';

export interface Hud {
  el: HTMLElement;
  /** Screen-space element the collected crystal flies to. */
  gemEl: HTMLElement;
  show(on: boolean): void;
  /** Sets the counter; `pop` plays the pickup bounce. */
  setCount(n: number, pop: boolean): void;
  setTime(seconds: number): void;
  /** Stops the clock (last crystal taken). */
  freezeTime(seconds: number): void;
  /** Shows the official final time. */
  finish(seconds: number): void;
  toast(caption: string, text: string, duration?: number): void;
  setKeyboardHint(on: boolean): void;
}

export function createHud(ctx: GameContext, onPause: () => void): Hud {
  const total = ctx.game.total;
  const el = h('div', 'cp-hud');
  el.innerHTML =
    `<div class="cp-crystals">
       <div class="cp-crystals-gem">${gem()}<i class="cp-crystals-ring"></i></div>
       <div class="cp-crystals-body">
         <div class="cp-crystals-num"><b>0</b><span>/${total}</span></div>
         <div class="cp-pips">${'<i></i>'.repeat(total)}</div>
       </div>
     </div>
     <div class="cp-topright">
       <div class="cp-timer">${clockIcon}<b>0:00</b></div>
     </div>
     <div class="cp-toast"><div class="cp-toast-cap"></div><div class="cp-toast-main"></div></div>`;

  const crystals = el.querySelector('.cp-crystals') as HTMLElement;
  const gemEl = el.querySelector('.cp-crystals-gem') as HTMLElement;
  const num = el.querySelector('.cp-crystals-num b') as HTMLElement;
  const pips = Array.from(el.querySelectorAll('.cp-pips i')) as HTMLElement[];
  const timer = el.querySelector('.cp-timer') as HTMLElement;
  const timerText = el.querySelector('.cp-timer b') as HTMLElement;
  const toastEl = el.querySelector('.cp-toast') as HTMLElement;
  const toastCap = el.querySelector('.cp-toast-cap') as HTMLElement;
  const toastMain = el.querySelector('.cp-toast-main') as HTMLElement;

  const pauseBtn = button('cp-round cp-pause-btn', `${pauseIcon}<kbd class="cp-key cp-pause-key">Échap</kbd>`, () => onPause(), 'Pause');
  pauseBtn.tabIndex = -1;
  el.querySelector('.cp-topright')!.appendChild(pauseBtn);

  let shownCount = -1, shownSecond = -1, finished = false;
  let toastTimer = 0;

  const hud: Hud = {
    el, gemEl,
    show(on) { el.classList.toggle('show', on); },
    setCount(n, pop) {
      if (n !== shownCount) {
        shownCount = n;
        num.textContent = String(n);
        for (let i = 0; i < pips.length; i++) pips[i].classList.toggle('on', i < n);
        crystals.classList.toggle('complete', n >= total);
      }
      if (pop) {
        // Restart the CSS animation.
        crystals.classList.remove('pop');
        void crystals.offsetWidth;
        crystals.classList.add('pop');
        const last = pips[Math.min(n, pips.length) - 1];
        if (last) { last.classList.remove('new'); void last.offsetWidth; last.classList.add('new'); }
      }
    },
    setTime(seconds) {
      if (finished) return;
      const s = Math.floor(seconds);
      if (s === shownSecond) return;
      shownSecond = s;
      timerText.textContent = formatTime(s);
    },
    freezeTime(seconds) {
      hud.setTime(seconds);
      finished = true;
    },
    finish(seconds) {
      finished = true;
      timerText.textContent = formatTime(seconds);
      timer.classList.add('done');
    },
    toast(caption, text, duration = 3200) {
      toastCap.textContent = caption;
      toastEl.classList.toggle('minor', !caption);
      toastMain.textContent = text;
      toastEl.classList.remove('show');
      void toastEl.offsetWidth;
      toastEl.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), duration);
    },
    setKeyboardHint(on) { pauseBtn.classList.toggle('kbd', on); },
  };
  return hud;
}
