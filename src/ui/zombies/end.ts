/**
 * End-of-night cards of « La Nuit des Zombies »: victory (« Tu as survécu à la nuit ! ») and defeat (« Les zombies
 * t'ont eu ! »), with the night's numbers (zombies defeated, time or wave reached, coins earned, weapons found) and
 * two choices: « Rejouer » / « Réessayer » (a new night, same page) and « Retour à la Cité ».
 * Same card language as the Cité's win card (src/ui/win.ts).
 */
import type { ArenaDifficulty, GameContext, WeaponKey } from '../../core/types';
import { DIFFICULTIES } from '../../core/arena-prefs';
import { WEAPONS, weaponInfo } from '../../core/weapons';
import { button, displayText, formatTime, h } from '../dom';
import { hourglassIcon, restartIcon, sparkle, sunIcon, unknownWeaponIcon, weaponIcon, zombieIcon } from '../icons';
import { coinIcon } from '../shop/art';

export interface NightStats {
  defeated: number;
  time: number;
  coins: number;
  weapons: readonly WeaponKey[];
  wave: number;
  /** 0 = endless (the arena) */
  waves: number;
  /** the arena: the record before this run, whether it was beaten, the difficulty */
  best?: number;
  newRecord?: boolean;
  difficulty?: ArenaDifficulty | null;
}

export interface ZombieEnd {
  el: HTMLElement;
  readonly isOpen: boolean;
  readonly kind: 'won' | 'lost' | null;
  open(kind: 'won' | 'lost', stats: NightStats): void;
  close(): void;
}

export function createZombieEnd(ctx: GameContext, actions: { retry(): void; home(): void }): ZombieEnd {
  const el = h('div', 'cp-modal cp-win cz-end');
  el.innerHTML =
    `<div class="cp-win-confetti"></div>
     <div class="cp-card cp-win-card cz-end-card">
       <div class="cp-win-head">${sparkle('w1')}${sparkle('w2')}${sparkle('w3')}<div class="cz-end-title"></div></div>
       <div class="cp-card-body">
         <p class="cp-win-line cz-end-line"></p>
         <div class="cz-end-record"></div>
         <div class="cz-end-stats"></div>
         <div class="cz-end-weapons"><small>Armes trouvées</small><div class="cz-end-wlist"></div></div>
         <div class="cp-win-actions"></div>
       </div>
     </div>`;
  const titleEl = el.querySelector('.cz-end-title') as HTMLElement;
  const lineEl = el.querySelector('.cz-end-line') as HTMLElement;
  const recordEl = el.querySelector('.cz-end-record') as HTMLElement;
  const statsEl = el.querySelector('.cz-end-stats') as HTMLElement;
  const wlist = el.querySelector('.cz-end-wlist') as HTMLElement;
  const actionsEl = el.querySelector('.cp-win-actions') as HTMLElement;
  const retry = button('cp-btn cp-btn-big cz-end-retry', `${restartIcon}<span>Rejouer</span>`, () => actions.retry());
  const home = button('cp-btn cp-btn-blue cz-end-home', '<span>Retour à la Cité</span>', () => actions.home());
  actionsEl.append(retry, home);

  // Dawn-coloured confetti for the victory only.
  const confetti = el.querySelector('.cp-win-confetti') as HTMLElement;
  const colors = ['#ffd94a', '#ffb08a', '#ff7fb0', '#8cf0a0', '#ffffff', '#c3aaff'];
  confetti.innerHTML = Array.from({ length: 36 }, (_, i) => `<i class="cp-confetto c${i % 3}"></i>`).join('');
  Array.from(confetti.children).forEach((c, i) => {
    const s = (c as HTMLElement).style;
    s.left = `${(i * 37 + 11) % 100}%`;
    s.background = colors[i % colors.length];
    s.animationDelay = `${((i * 53) % 40) / 10}s`;
    s.animationDuration = `${3.2 + ((i * 29) % 22) / 10}s`;
    s.setProperty('--drift', `${((i * 17) % 30) - 15}vw`);
  });

  const stat = (icon: string, label: string, value: string) =>
    `<div class="cp-stat"><span class="cp-stat-ico">${icon}</span><div><small>${label}</small><b>${value}</b></div></div>`;

  let isOpen = false;
  let kind: 'won' | 'lost' | null = null;
  return {
    el,
    get isOpen() { return isOpen; },
    get kind() { return kind; },
    open(k, s) {
      kind = k;
      const won = k === 'won';
      el.classList.toggle('cz-won', won);
      el.classList.toggle('cz-lost', !won);
      titleEl.innerHTML = won
        ? displayText('VICTOIRE !', { size: 120, width: 560, fill: 'url(#cp-gold)', cls: 'cp-win-title' })
        : s.newRecord ? displayText('RECORD !', { size: 120, width: 500, fill: 'url(#cp-gold)', cls: 'cp-win-title' })
        : displayText('OH NON !', { size: 120, width: 470, fill: 'url(#cz-mint)', cls: 'cp-win-title' });
      const endless = s.waves <= 0;
      lineEl.innerHTML = won ? 'Tu as survécu à la nuit&nbsp;!' : endless ? `Tu as tenu jusqu’à la vague ${Math.max(1, s.wave)}&nbsp;!` : 'Les zombies t’ont eu&nbsp;!';
      // the arena: the record (per difficulty)
      if (endless) {
        const level = DIFFICULTIES.find((d) => d.key === s.difficulty)?.name ?? '';
        const best = Math.max(s.best ?? 0, Math.max(1, s.wave));
        recordEl.innerHTML = s.newRecord
          ? `<span class="cz-record-new">${sparkle('r1')}Nouveau record&nbsp;!${sparkle('r2')}</span>${level ? `<small>${level}</small>` : ''}`
          : `<span class="cz-record">Ton record : vague <b>${best}</b></span>${level ? `<small>${level}</small>` : ''}`;
        recordEl.hidden = false;
      } else { recordEl.innerHTML = ''; recordEl.hidden = true; }
      el.classList.toggle('cz-new-record', !!s.newRecord);
      statsEl.innerHTML =
        stat(zombieIcon, 'Zombies', String(s.defeated))
        + (won ? stat(sunIcon, 'Temps', formatTime(s.time)) : stat(hourglassIcon, 'Vague', endless ? String(Math.max(1, s.wave)) : `${Math.max(1, s.wave)}/${s.waves}`))
        + stat(coinIcon(), 'Pièces', `+${Math.max(0, s.coins)}`);
      wlist.innerHTML = WEAPONS.filter((w) => w.key !== 'poings').map((w) => {
        const has = s.weapons.includes(w.key);
        return `<span class="cz-end-w${has ? ' on' : ''}" title="${has ? weaponInfo(w.key).name : '?'}">${has ? weaponIcon(w.key) : unknownWeaponIcon}</span>`;
      }).join('');
      retry.querySelector('span')!.textContent = won ? 'Rejouer' : 'Réessayer';
      isOpen = true;
      el.classList.add('open');
      if (ctx.input.lastDevice !== 'touch') { try { retry.focus({ preventScroll: true }); } catch { /* ignore */ } }
    },
    close() {
      isOpen = false;
      el.classList.remove('open');
      (document.activeElement as HTMLElement | null)?.blur?.();
    },
  };
}
