import type { GameContext } from '../core/types';
import { button, displayText, formatTime, h } from './dom';
import { clockIcon, gem, restartIcon, sparkle, starIcon } from './icons';
import { prefs, recordTime } from './prefs';

export interface WinScreen {
  el: HTMLElement;
  open(time: number): void;
  close(): void;
  readonly isOpen: boolean;
}

export function createWin(ctx: GameContext, onDismiss: () => void): WinScreen {
  const el = h('div', 'cp-modal cp-win');
  el.innerHTML =
    `<div class="cp-win-confetti"></div>
     <div class="cp-card cp-win-card">
       <div class="cp-win-head">
         ${sparkle('w1')}${sparkle('w2')}${sparkle('w3')}
         ${displayText('BRAVO !', { size: 120, width: 470, cls: 'cp-win-title' })}
       </div>
       <div class="cp-card-body">
         <p class="cp-win-line">La Cité Perchée brille de nouveau&nbsp;!</p>
         <div class="cp-win-stats">
           <div class="cp-stat"><span class="cp-stat-ico">${clockIcon}</span><div><small>Ton temps</small><b class="cp-win-time">0:00</b></div></div>
           <div class="cp-stat"><span class="cp-stat-ico">${gem()}</span><div><small>Cristaux</small><b>${ctx.game.total}/${ctx.game.total}</b></div></div>
         </div>
         <div class="cp-win-best"></div>
         <div class="cp-win-actions"></div>
       </div>
     </div>`;

  const timeEl = el.querySelector('.cp-win-time') as HTMLElement;
  const bestEl = el.querySelector('.cp-win-best') as HTMLElement;
  const actions = el.querySelector('.cp-win-actions') as HTMLElement;
  const replay = button('cp-btn cp-btn-big', `${restartIcon}<span>Rejouer</span>`, () => { try { location.reload(); } catch { /* ignore */ } });
  const stay = button('cp-btn cp-btn-blue', '<span>Admirer la vue</span>', () => onDismiss());
  actions.append(replay, stay);

  // Confetti: a handful of DOM pieces animated by CSS only (transform + opacity).
  const confetti = el.querySelector('.cp-win-confetti') as HTMLElement;
  const colors = ['#ffd94a', '#58ecff', '#ff58d0', '#7be36f', '#ff7a5a', '#ffffff'];
  confetti.innerHTML = Array.from({ length: 48 }, (_, i) => `<i class="cp-confetto c${i % 3}"></i>`).join('');
  // Deterministic scatter (no Math.random needed).
  Array.from(confetti.children).forEach((c, i) => {
    const s = (c as HTMLElement).style;
    s.left = `${(i * 37 + 11) % 100}%`;
    s.background = colors[i % colors.length];
    s.animationDelay = `${((i * 53) % 40) / 10}s`;
    s.animationDuration = `${3.2 + ((i * 29) % 22) / 10}s`;
    s.setProperty('--drift', `${((i * 17) % 30) - 15}vw`);
  });

  let isOpen = false;
  return {
    el,
    get isOpen() { return isOpen; },
    open(time) {
      const previous = prefs.best;
      const isBest = recordTime(time);
      timeEl.textContent = formatTime(time, true);
      if (isBest && previous !== null) bestEl.innerHTML = `<span class="cp-badge">${starIcon}Nouveau record&nbsp;! <s>${formatTime(previous, true)}</s></span>`;
      else if (isBest) bestEl.innerHTML = `<span class="cp-badge">${starIcon}Premier record</span>`;
      else bestEl.innerHTML = `<span class="cp-badge quiet">Ton record : ${formatTime(previous!, true)}</span>`;
      isOpen = true;
      el.classList.add('open');
      if (ctx.input.lastDevice !== 'touch') { try { replay.focus({ preventScroll: true }); } catch { /* ignore */ } }
    },
    close() {
      isOpen = false;
      el.classList.remove('open');
      (document.activeElement as HTMLElement | null)?.blur?.();
    },
  };
}
