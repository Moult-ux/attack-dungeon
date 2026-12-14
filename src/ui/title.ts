import type { GameContext } from '../core/types';
import { button, formatTime, h } from './dom';
import { controlChips, type Device } from './controls';
import { createHeroPicker } from './heroes';
import { fullscreenIcon, gem, playIcon, soundOffIcon, soundOnIcon, sparkle, starIcon } from './icons';
import { enterFullscreen, exitFullscreen, fullscreenAvailable, isFullscreen, prefs, setMuted } from './prefs';

const NUMBERS = ['Zéro', 'Un', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept', 'Huit', 'Neuf', 'Dix', 'Onze', 'Douze'];

/** The game logo: two lines of SVG lettering (fixed widths via textLength), a crystal and two cloud puffs. */
function logoSvg(): string {
  const line = (cls: string, text: string, x: number, y: number, size: number, len: number, sw: number, fill: string, ext: number) => {
    const t = (c: string, extra: string) =>
      `<text class="${c}" x="${x}" y="${y}" font-size="${size}" textLength="${len}" lengthAdjust="spacingAndGlyphs"${extra}>${text}</text>`;
    return `<g class="${cls}">${t('cp-d-ext', ` transform="translate(0 ${ext})" stroke-width="${sw}"`)}${t('cp-d-out', ` stroke-width="${sw}"`)}${t('cp-d-fill', ` fill="${fill}"`)}</g>`;
  };
  const cloud = (x: number, y: number, s: number, flip = false) =>
    `<g class="cp-logo-cloud" transform="translate(${x} ${y}) scale(${flip ? -s : s} ${s})">
       <path d="M-70 22Q-88 22-88 6Q-88-10-70-10Q-66-30-44-30Q-30-30-24-20Q-12-40 12-36Q32-32 34-14Q52-22 66-10Q82-10 84 6Q84 22 68 22Z" fill="#b9c8ff"/>
       <path d="M-70 16Q-88 16-88 2Q-88-12-70-12Q-66-32-44-32Q-30-32-24-22Q-12-42 12-38Q32-34 34-16Q52-24 66-12Q82-12 84 4Q84 16 68 16Z" fill="#fff"/>
     </g>`;
  return `<svg class="cp-logo-svg" viewBox="0 0 660 310" role="img" aria-label="La Cité Perchée">
    <g transform="rotate(-4 330 160)">
      ${line('cp-logo-l1', 'LA CITÉ', 104, 96, 84, 330, 20, 'url(#cp-white)', 7)}
      ${line('cp-logo-l2', 'PERCHÉE', 44, 238, 150, 572, 30, 'url(#cp-gold)', 12)}
      ${cloud(86, 252, 0.92)}${cloud(590, 246, 0.78, true)}
    </g>
  </svg>`;
}

export interface TitleScreen {
  el: HTMLElement;
  setDevice(d: Device): void;
  hide(): void;
  syncMute(): void;
}

export function createTitle(ctx: GameContext, onPlay: () => void): TitleScreen {
  const el = h('div', 'cp-title');
  const n = ctx.game.total;
  const count = NUMBERS[n] ?? String(n);
  el.innerHTML =
    `<div class="cp-title-shade"></div>
     <div class="cp-title-top">
       <div class="cp-logo">
         <div class="cp-logo-burst"></div>
         ${logoSvg()}
         <div class="cp-logo-gem">${gem()}${sparkle('s1')}${sparkle('s2')}${sparkle('s3')}</div>
       </div>
       <div class="cp-ribbon"><span>${count} cristaux dorment au-dessus des nuages…</span></div>
     </div>
     <div class="cp-title-bottom">
       <div class="cp-play-slot"></div>
       <div class="cp-controls"></div>
     </div>
     <div class="cp-title-tools"></div>
     ${prefs.best !== null ? `<div class="cp-title-best">${starIcon}<span>Ton record <b>${formatTime(prefs.best, true)}</b></span></div>` : ''}
     <div class="cp-credit">Modèles 3D : Kay Lousberg (CC0)</div>`;

  const play = button('cp-btn cp-btn-play', `<span class="cp-btn-shine"></span>${playIcon}<span>Jouer</span>`, () => onPlay());
  el.querySelector('.cp-play-slot')!.appendChild(play);

  const tools = el.querySelector('.cp-title-tools')!;
  const sound = button('cp-round', '', () => { setMuted(!prefs.muted); syncMute(); }, 'Son');
  const syncMute = () => {
    sound.innerHTML = prefs.muted ? soundOffIcon : soundOnIcon;
    sound.classList.toggle('off', prefs.muted);
    sound.setAttribute('aria-pressed', String(!prefs.muted));
  };
  syncMute();
  tools.appendChild(sound);
  if (fullscreenAvailable()) {
    tools.appendChild(button('cp-round', fullscreenIcon, () => (isFullscreen() ? exitFullscreen() : enterFullscreen(ctx.quality.isTouch)), 'Plein écran'));
  }

  // ---- hero picker (bottom right; bottom centre in portrait). Using it brings the camera close to the hero for a
  // moment (`ctx.player.showcase`, read by the camera rig); a mouse resting on it keeps him framed.
  let showTimer = 0, hovering = false;
  const showcase = (seconds: number) => {
    ctx.player.showcase = true;
    clearTimeout(showTimer);
    showTimer = window.setTimeout(() => { if (!hovering) ctx.player.showcase = false; }, seconds * 1000);
  };
  const picker = createHeroPicker(ctx, { look: 'cards', onUse: () => showcase(6), onSwapped: () => showcase(5) });
  picker.el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { hovering = true; showcase(6); } });
  picker.el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { hovering = false; showcase(1.6); } });
  el.appendChild(picker.el);

  const controls = el.querySelector('.cp-controls') as HTMLElement;
  let hidden = false;
  return {
    el,
    setDevice(d) {
      // Also called when the key labels change (AZERTY detected): cheap enough to rebuild.
      if (hidden) return;
      controls.innerHTML = controlChips(d);
    },
    hide() {
      if (hidden) return;
      hidden = true;
      clearTimeout(showTimer);
      ctx.player.showcase = false;
      el.classList.add('out');
      setTimeout(() => { el.remove(); }, 700);
    },
    syncMute,
  };
}
