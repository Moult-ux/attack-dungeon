import type { GameContext, QualityTier } from '../core/types';
import { applyTier } from '../core/quality';
import { button, h } from './dom';
import { controlChips, type Device } from './controls';
import { createHeroPicker } from './heroes';
import { createWorldSwitch } from './worlds';
import { playIcon, restartIcon } from './icons';
import { enterFullscreen, exitFullscreen, fullscreenAvailable, isFullscreen, prefs, setMuted } from './prefs';

const TIERS: { tier: QualityTier; label: string }[] = [
  { tier: 'low', label: 'Basse' }, { tier: 'medium', label: 'Moyenne' }, { tier: 'high', label: 'Haute' },
];

export interface PauseMenu {
  el: HTMLElement;
  open(device: Device): void;
  close(): void;
  readonly isOpen: boolean;
}

export function createPause(ctx: GameContext, onResume: () => void, onMuteChanged: () => void): PauseMenu {
  const el = h('div', 'cp-modal cp-pause');
  el.innerHTML =
    `<div class="cp-card">
       <div class="cp-card-tab"><span>Pause</span></div>
       <div class="cp-card-body">
         <div class="cp-row cp-row-main"></div>
         <div class="cp-row cp-row-hero"><label>Changer de héros</label></div>
         <div class="cp-row"><label>Qualité</label><div class="cp-seg" role="group" aria-label="Qualité"></div></div>
         <div class="cp-row cp-row-sound"><label>Son</label></div>
         <div class="cp-row cp-row-fs"><label>Plein écran</label></div>
         <div class="cp-controls cp-controls-small"></div>
         <div class="cp-row cp-row-foot"></div>
       </div>
     </div>`;

  const resume = button('cp-btn cp-btn-big', `${playIcon}<span>Reprendre</span>`, () => onResume());
  el.querySelector('.cp-row-main')!.appendChild(resume);

  // --- hero (swapped live behind the menu)
  const heroPicker = createHeroPicker(ctx, { look: 'seg' });
  el.querySelector('.cp-row-hero')!.appendChild(heroPicker.el);

  // --- quality
  const seg = el.querySelector('.cp-seg[aria-label="Qualité"]') as HTMLElement;
  const segButtons = TIERS.map(({ tier, label }) => {
    const b = button('cp-seg-btn', label, () => {
      if (ctx.quality.tier === tier) return;
      applyTier(ctx.quality, tier);
      ctx.events.emit('quality:changed', { tier });
      try { ctx.render.resize(); } catch (err) { console.error(err); }
    });
    seg.appendChild(b);
    return b;
  });
  const syncQuality = () => segButtons.forEach((b, i) => {
    const on = TIERS[i].tier === ctx.quality.tier;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  ctx.events.on('quality:changed', syncQuality);
  syncQuality();

  // --- toggles
  const toggle = (label: string, get: () => boolean, set: (v: boolean) => void) => {
    const b = button('cp-switch', '<i></i>', () => { set(!get()); sync(); }, label);
    b.setAttribute('role', 'switch');
    const sync = () => { const on = get(); b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); };
    sync();
    return { b, sync };
  };
  const sound = toggle('Son', () => !prefs.muted, (on) => { setMuted(!on); onMuteChanged(); });
  el.querySelector('.cp-row-sound')!.appendChild(sound.b);

  const fsRow = el.querySelector('.cp-row-fs') as HTMLElement;
  let fs: ReturnType<typeof toggle> | null = null;
  if (fullscreenAvailable()) {
    fs = toggle('Plein écran', isFullscreen, (on) => (on ? enterFullscreen(ctx.quality.isTouch) : exitFullscreen()));
    fsRow.appendChild(fs.b);
    const onFs = () => fs!.sync();
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('webkitfullscreenchange', onFs);
  } else {
    fsRow.remove();
  }

  // --- restart, asked twice (no confirm() in the sandbox)
  let armed = 0;
  const restart = button('cp-btn cp-btn-ghost', `${restartIcon}<span>Recommencer</span>`, () => {
    if (!armed) {
      restart.classList.add('armed');
      restart.querySelector('span')!.textContent = 'Vraiment ? Appuie encore';
      armed = window.setTimeout(disarm, 3000);
      return;
    }
    try { location.reload(); } catch { /* ignore */ }
  });
  const disarm = () => {
    clearTimeout(armed); armed = 0;
    restart.classList.remove('armed');
    restart.querySelector('span')!.textContent = 'Recommencer';
  };
  el.querySelector('.cp-row-foot')!.appendChild(restart);

  // --- the other world, asked twice too (it reloads the page)
  const world = createWorldSwitch(ctx);
  el.querySelector('.cp-row-hero')!.after(world.el);

  // A tap on the dimmed backdrop resumes too.
  el.addEventListener('click', (e) => { if (e.target === el) onResume(); });

  const controls = el.querySelector('.cp-controls') as HTMLElement;
  let isOpen = false;
  return {
    el,
    get isOpen() { return isOpen; },
    open(device) {
      isOpen = true;
      controls.innerHTML = controlChips(device, ctx.world);
      sound.sync(); fs?.sync(); syncQuality(); heroPicker.sync(); disarm(); world.disarm();
      el.classList.add('open');
      if (device !== 'touch') { try { resume.focus({ preventScroll: true }); } catch { /* ignore */ } }
    },
    close() {
      isOpen = false;
      el.classList.remove('open');
      (document.activeElement as HTMLElement | null)?.blur?.();
    },
  };
}
