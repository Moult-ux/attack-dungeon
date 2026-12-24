/**
 * HUD of « La Nuit des Zombies » (only built when `ctx.world === 'zombies'`). A view of `ctx.zombies`, read every
 * frame (the object may be replaced at any time: tests assign fake states), plus the `zombies:*`, `zombie:*`,
 * `player:hurt / heal` and `weapon:*` events for the one-off moments:
 *  - hearts (top left): a lost heart pops off, a healed one bounces in, the last ones beat when low;
 *  - the wave plate (top centre): « Vague 2 / 5 » + zombies left, or the calm's countdown, or dawn;
 *  - big banners: « Vague 1 ! », « Dernière vague ! », « Vague terminée ! », « L'aube se lève ! », « Épée trouvée ! »;
 *  - the weapon bar (bottom centre; above the buttons on phones): owned weapons lit, unknown ones « ? », the one in
 *    hand raised with its readiness gauge; a tap / click takes a weapon in hand;
 *  - the cache hint: an arrow toward the nearest weapon not found yet (+ its riddle during the calm);
 *  - a red vignette flash when hurt;
 *  - « L'Arène du Cimetière »: endless waves (« Vague 7 », no « / n »), the giant's or the boss's health bar (its name:
 *    `z.boss.name`) under the wave plate, banners « Le Géant arrive ! », « <the boss> arrive ! » and « Une caisse tombe du ciel ! », the hint arrow toward a fallen crate.
 * Nothing here allocates per frame: text and classes are written only when a shown value changes.
 */
import * as THREE from 'three/webgpu';
import type { GameContext, WeaponKey, ZombieGameState } from '../../core/types';
import { WEAPONS, weaponInfo } from '../../core/weapons';
import { button, displayText, h } from '../dom';
import { heartIcon, hourglassIcon, sunIcon, unknownWeaponIcon, weaponIcon, zombieIcon } from '../icons';

export interface ZombieHud {
  el: HTMLElement;
  /** Every frame while the HUD is up (`active` = playing, no menu open). */
  update(dt: number, active: boolean): void;
  /** A new night started without a reload (« Rejouer » / « Réessayer »): forget every shown value. */
  reset(): void;
  /** True while a big banner is on screen. */
  readonly bannerUp: boolean;
}

/** Feminine weapon names (« Épée trouvée ! » but « Bâton magique trouvé ! »). */
const FEMININE = new Set<WeaponKey>(['epee', 'hache', 'arbalete']);
export const foundTitle = (key: WeaponKey): string => `${weaponInfo(key).name} ${FEMININE.has(key) ? 'trouvée' : 'trouvé'} !`;

const arrowSvg = `<svg class="cp-zico cz-cache-arrow-svg" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 5 56 37H42V58H22V37H8Z" fill="#fff3a0" stroke="var(--ink)" stroke-width="7" stroke-linejoin="round" paint-order="stroke"/></svg>`;

export function createZombieHud(ctx: GameContext): ZombieHud {
  const el = h('div', 'cz-hud');
  el.innerHTML =
    `<div class="cz-hearts" role="img" aria-label="Cœurs"></div>
     <div class="cz-wave">
       <div class="cz-wave-main"></div>
       <div class="cz-wave-sub"><span class="cz-wave-ico"></span><span class="cz-wave-text"></span></div>
     </div>
     <div class="cz-boss" aria-hidden="true"><span class="cz-boss-name">Le Géant</span><span class="cz-boss-bar"><i class="cz-boss-fill"></i></span></div>
     <div class="cz-cache"><span class="cz-cache-arrow">${arrowSvg}</span><span class="cz-cache-text"></span><b class="cz-cache-dist"></b></div>
     <div class="cz-weapons" role="toolbar" aria-label="Armes">
       <kbd class="cp-key cz-pad cz-pad-l">LB</kbd><div class="cz-slots"></div><kbd class="cp-key cz-pad cz-pad-r">RB</kbd>
     </div>
     <div class="cz-banner"></div>
     <div class="cz-hurt"></div>`;
  const heartsEl = el.querySelector('.cz-hearts') as HTMLElement;
  const waveEl = el.querySelector('.cz-wave') as HTMLElement;
  const waveMain = el.querySelector('.cz-wave-main') as HTMLElement;
  const waveSub = el.querySelector('.cz-wave-sub') as HTMLElement;
  const waveIco = el.querySelector('.cz-wave-ico') as HTMLElement;
  const waveText = el.querySelector('.cz-wave-text') as HTMLElement;
  const cacheEl = el.querySelector('.cz-cache') as HTMLElement;
  const cacheArrow = el.querySelector('.cz-cache-arrow') as HTMLElement;
  const cacheText = el.querySelector('.cz-cache-text') as HTMLElement;
  const cacheDist = el.querySelector('.cz-cache-dist') as HTMLElement;
  const weaponsEl = el.querySelector('.cz-weapons') as HTMLElement;
  const slotsEl = el.querySelector('.cz-slots') as HTMLElement;
  const bannerEl = el.querySelector('.cz-banner') as HTMLElement;
  const hurtEl = el.querySelector('.cz-hurt') as HTMLElement;
  const bossEl = el.querySelector('.cz-boss') as HTMLElement;
  const bossFill = el.querySelector('.cz-boss-fill') as HTMLElement;
  const bossName = el.querySelector('.cz-boss-name') as HTMLElement;
  const canAnimate = typeof el.animate === 'function';

  // ---------------------------------------------------------------- hearts
  let hearts: HTMLElement[] = [];
  let shownMax = -1, shownHearts = -1;
  function buildHearts(max: number): void {
    shownMax = max;
    heartsEl.innerHTML = '';
    hearts = [];
    for (let i = 0; i < max; i++) {
      const s = h('span', 'cz-heart', `${heartIcon}<i class="cz-heart-pop">${heartIcon}</i>`);
      heartsEl.appendChild(s);
      hearts.push(s);
    }
    shownHearts = -1;
  }
  const POP_LOST: Keyframe[] = [
    { transform: 'translate(0,0) scale(1) rotate(0deg)', opacity: 1 },
    { transform: 'translate(0,-.35em) scale(1.7) rotate(-12deg)', opacity: 1, offset: 0.3 },
    { transform: 'translate(.2em,1.2em) scale(.6) rotate(25deg)', opacity: 0 },
  ];
  const POP_GAIN: Keyframe[] = [{ transform: 'scale(.2)' }, { transform: 'scale(1.5)', offset: 0.45 }, { transform: 'scale(1)' }];
  const SHAKE: Keyframe[] = [{ transform: 'translateX(0)' }, { transform: 'translateX(-.25em)' }, { transform: 'translateX(.25em)' }, { transform: 'translateX(-.15em)' }, { transform: 'translateX(0)' }];
  function setHearts(n: number, max: number, animate: boolean): void {
    if (max !== shownMax) buildHearts(max);
    if (n === shownHearts) return;
    const before = shownHearts;
    shownHearts = n;
    for (let i = 0; i < hearts.length; i++) hearts[i].classList.toggle('off', i >= n);
    heartsEl.classList.toggle('low', n > 0 && n <= 2);
    heartsEl.classList.toggle('last', n === 1);
    heartsEl.setAttribute('aria-label', `${n} cœur${n > 1 ? 's' : ''} sur ${max}`);
    if (!animate || !canAnimate || before < 0) return;
    if (n < before) {
      for (let i = n; i < Math.min(before, hearts.length); i++) (hearts[i].querySelector('.cz-heart-pop') as HTMLElement).animate(POP_LOST, { duration: 700, easing: 'cubic-bezier(.3,.6,.5,1)' });
      heartsEl.animate(SHAKE, { duration: 380, easing: 'ease-out' });
    } else {
      for (let i = before; i < Math.min(n, hearts.length); i++) hearts[i].animate(POP_GAIN, { duration: 520, easing: 'cubic-bezier(.2,1.6,.4,1)' });
    }
  }

  // ---------------------------------------------------------------- wave plate
  let wStage = '', wWave = -1, wWaves = -1, wLeft = -1, wSec = -1;
  function setWave(z: ZombieGameState): void {
    const sec = z.stage === 'calme' ? Math.max(0, Math.ceil(z.countdown)) : 0;
    if (z.stage === wStage && z.wave === wWave && z.waves === wWaves && z.left === wLeft && sec === wSec) return;
    const stageChanged = z.stage !== wStage;
    const leftDown = z.stage === 'vague' && !stageChanged && z.left < wLeft;
    wStage = z.stage; wWave = z.wave; wWaves = z.waves; wLeft = z.left; wSec = sec;
    if (stageChanged) {
      waveEl.dataset.stage = z.stage;
      waveIco.innerHTML = z.stage === 'vague' ? zombieIcon : z.stage === 'calme' ? hourglassIcon : sunIcon;
    }
    let alert = false;
    const of = (n: number) => (z.waves > 0 ? `Vague ${n} / ${z.waves}` : `Vague ${n}`);
    if (z.stage === 'vague') {
      waveMain.textContent = of(z.wave);
      waveText.textContent = z.left <= 0 ? 'Vague terminée !' : z.left === 1 ? 'Plus qu’un zombie !' : `${z.left} zombies`;
    } else if (z.stage === 'calme') {
      waveMain.textContent = of(z.waves > 0 ? Math.min(z.wave + 1, z.waves) : z.wave + 1);
      alert = sec <= 3;
      waveText.textContent = alert ? 'Prépare-toi !' : `${z.wave === 0 ? 'Première' : 'Prochaine'} vague dans ${sec} s`;
    } else {
      waveMain.textContent = 'L’aube se lève !';
      waveText.textContent = 'Tu as survécu à la nuit !';
    }
    waveEl.classList.toggle('alert', alert);
    if (leftDown && canAnimate) waveSub.animate(POP_GAIN, { duration: 320, easing: 'cubic-bezier(.2,1.6,.4,1)' });
  }

  // ---------------------------------------------------------------- weapon bar
  const slots = WEAPONS.map((_, i) => {
    const b = button('cz-slot', `<span class="cz-slot-ico"></span><kbd class="cp-key cz-slot-key">${i + 1}</kbd><i class="cz-slot-ready"></i>`, () => {
      const z = ctx.zombies, key = slotKeys[i];
      if (!z || !key || ctx.game.phase !== 'playing') return;
      z.selectWeapon(key);
    });
    b.tabIndex = -1;
    b.dataset.slot = String(i);
    slotsEl.appendChild(b);
    return b;
  });
  const slotIco = slots.map((b) => b.querySelector('.cz-slot-ico') as HTMLElement);
  const slotReady = slots.map((b) => b.querySelector('.cz-slot-ready') as HTMLElement);
  /** What each slot shows (undefined = nothing drawn yet, null = « ? »). */
  const slotKeys: (WeaponKey | null | undefined)[] = WEAPONS.map(() => undefined);
  let shownWeapon = '', shownReady = -1, shownDev = '';
  function setWeapons(z: ZombieGameState): void {
    let changed = false;
    for (let i = 0; i < slots.length; i++) {
      const key = i < z.weapons.length ? z.weapons[i] : null;
      if (key !== slotKeys[i]) {
        slotKeys[i] = key;
        slotIco[i].innerHTML = key ? weaponIcon(key) : unknownWeaponIcon;
        slots[i].classList.toggle('owned', !!key);
        slots[i].dataset.weapon = key ?? '';
        slots[i].setAttribute('aria-label', key ? weaponInfo(key).name : 'Arme cachée');
        slots[i].title = key ? weaponInfo(key).name : 'Une arme est cachée quelque part…';
        changed = true;
      }
    }
    if (changed || z.weapon !== shownWeapon) {
      shownWeapon = z.weapon;
      for (let i = 0; i < slots.length; i++) slots[i].classList.toggle('on', slotKeys[i] === z.weapon);
      shownReady = -1;
    }
    const r = z.ready >= 0.999 ? 1 : Math.max(0, z.ready);
    if (Math.abs(r - shownReady) > 0.02 || (r === 1 && shownReady !== 1)) {
      shownReady = r;
      const i = slotKeys.indexOf(z.weapon);
      if (i >= 0) { slotReady[i].style.transform = `scaleX(${r.toFixed(3)})`; slots[i].classList.toggle('charging', r < 1); }
    }
    const dev = ctx.input.lastDevice;
    if (dev !== shownDev) { shownDev = dev; weaponsEl.dataset.dev = dev; }
  }
  function flashSlot(key: WeaponKey): void {
    const i = slotKeys.indexOf(key);
    if (i < 0) return;
    slots[i].classList.remove('new'); void slots[i].offsetWidth; slots[i].classList.add('new');
  }

  // ---------------------------------------------------------------- cache hint (arrow toward the nearest weapon not found)
  const fwd = new THREE.Vector3();
  let hintId = '', hintDeg = 1e9, hintDist = -1, hintShown = false, hintCompact = false;
  function setHint(z: ZombieGameState, active: boolean): void {
    const hint = z.hint;
    const show = active && !!hint && z.stage !== 'aube';
    if (show !== hintShown) { hintShown = show; cacheEl.classList.toggle('show', show); }
    if (!show || !hint) return;
    if (hint.id !== hintId) { hintId = hint.id; cacheText.textContent = hint.text; cacheEl.dataset.cache = hint.id; }
    const compact = z.stage === 'vague';
    if (compact !== hintCompact) { hintCompact = compact; cacheEl.classList.toggle('compact', compact); }
    const d = Math.round(hint.distance);
    if (d !== hintDist) { hintDist = d; cacheDist.textContent = `${d} m`; }
    // Screen-space direction: up = where the camera looks, right = camera right (both flattened on the ground).
    ctx.camera.getWorldDirection(fwd);
    const fl = Math.hypot(fwd.x, fwd.z) || 1;
    const fx = fwd.x / fl, fz = fwd.z / fl;
    const right = -hint.dx * fz + hint.dz * fx, ahead = hint.dx * fx + hint.dz * fz;
    const deg = Math.round((Math.atan2(right, ahead) * 180) / Math.PI);
    if (Math.abs(deg - hintDeg) >= 2) { hintDeg = deg; cacheArrow.style.transform = `rotate(${deg}deg)`; }
  }

  // ---------------------------------------------------------------- the health bar of the giant(s) or the boss
  let bossShown = false, bossK = -1, bossTitle = '';
  function setBoss(z: ZombieGameState): void {
    const b = z.boss;
    const show = !!b && ctx.game.phase === 'playing';
    if (show !== bossShown) { bossShown = show; bossEl.classList.toggle('show', show); }
    if (!b) return;
    const k = Math.max(0, Math.min(1, b.hp / b.max));
    if (Math.abs(k - bossK) > 0.004) {
      if (k < bossK && canAnimate) bossEl.animate([{ transform: 'translateX(-50%) scale(1.06)' }, { transform: 'translateX(-50%) scale(1)' }], { duration: 160 });
      bossK = k; bossFill.style.transform = `scaleX(${k.toFixed(3)})`;
    }
    const name = b.name ?? 'Le Géant';
    if (name !== bossTitle) { bossTitle = name; bossName.textContent = name; }
  }

  // ---------------------------------------------------------------- banners (one at a time, queued)
  type Banner = { title: string; fill: string; sub: string; icon: string; ms: number; cls: string };
  const queue: Banner[] = [];
  let bannerUp = false, bannerTimer = 0;
  function pump(): void {
    if (bannerUp) return;
    const b = queue.shift();
    if (!b) return;
    bannerUp = true;
    const t = b.title.toUpperCase();
    const size = 100, width = Math.round(t.length * size * 0.62);
    bannerEl.className = `cz-banner ${b.cls}`;
    bannerEl.innerHTML =
      `${b.icon ? `<div class="cz-banner-ico">${b.icon}</div>` : ''}
       ${displayText(t, { size, width, fill: b.fill, cls: 'cz-banner-title' })}
       ${b.sub ? `<div class="cz-banner-sub">${b.sub}</div>` : ''}`;
    void bannerEl.offsetWidth;
    bannerEl.classList.add('show');
    el.classList.add('cz-banner-on');
    clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(() => {
      bannerEl.classList.remove('show');
      bannerTimer = window.setTimeout(() => { bannerUp = false; el.classList.remove('cz-banner-on'); pump(); }, 320);
    }, b.ms);
  }
  const banner = (title: string, fill: string, sub = '', icon = '', ms = 2200, cls = '') => { queue.push({ title, fill, sub, icon, ms, cls }); pump(); };

  ctx.events.on('zombies:wave', (e) => {
    if (e.waves > 0 && e.wave >= e.waves) banner('Dernière vague !', 'url(#cz-red)', `${e.count} zombies arrivent…`, '', 2400, 'cz-b-last');
    else banner(`Vague ${e.wave} !`, 'url(#cp-gold)', `${e.count} zombies arrivent…`, '', 2000, 'cz-b-wave');
  });
  ctx.events.on('zombies:cleared', (e) => {
    if (e.next === null) return; // the last wave: dawn has its own banner
    banner('Vague terminée !', 'url(#cz-mint)', `Prochaine vague dans ${Math.round(e.next)} s`, '', 2200, 'cz-b-clear');
  });
  ctx.events.on('zombies:giant', () => banner('Le Géant arrive !', 'url(#cz-red)', 'Saute quand il frappe le sol !', zombieIcon, 2600, 'cz-b-last'));
  ctx.events.on('zombies:boss', (e) => banner(`${e.name} arrive !`, 'url(#cz-red)', 'Sors des cercles jaunes !', '', 2600, 'cz-b-last cz-b-boss'));
  ctx.events.on('zombies:crate', (e) => banner('Une caisse tombe !', 'url(#cp-gold)', 'Il y a une arme dedans…', weaponIcon(e.weapon), 2200, 'cz-b-weapon'));
  ctx.events.on('zombies:won', () => banner('L’aube se lève !', 'url(#cz-dawn)', 'Les zombies s’enfuient !', sunIcon, 2600, 'cz-b-dawn'));
  ctx.events.on('weapon:found', (e) => {
    banner(foundTitle(e.key), 'url(#cp-gold)', weaponInfo(e.key).description, weaponIcon(e.key), 2600, 'cz-b-weapon');
    window.setTimeout(() => flashSlot(e.key), 60);
  });
  // Hurt: a red vignette flash (the hearts pop by themselves when the count drops).
  const HURT: Keyframe[] = [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 0 }];
  ctx.events.on('player:hurt', () => { if (canAnimate) hurtEl.animate(HURT, { duration: 700, easing: 'ease-out' }); });

  // ---------------------------------------------------------------- frame
  return {
    el,
    get bannerUp() { return bannerUp; },
    update(_dt, active) {
      const z = ctx.zombies;
      if (!z) return;
      setHearts(Math.max(0, z.hearts), Math.max(1, z.maxHearts), true);
      setWave(z);
      setWeapons(z);
      setHint(z, active);
      setBoss(z);
      const low = z.hearts === 1 && ctx.game.phase === 'playing';
      if (low !== el.classList.contains('cz-low')) el.classList.toggle('cz-low', low);
    },
    reset() {
      bossShown = false; bossK = -1; bossEl.classList.remove('show');
      shownHearts = -1; shownMax = -1; wStage = ''; shownWeapon = ''; shownReady = -1; hintId = ''; hintDist = -1;
      for (let i = 0; i < slotKeys.length; i++) slotKeys[i] = undefined;
      queue.length = 0;
      clearTimeout(bannerTimer);
      bannerUp = false;
      bannerEl.classList.remove('show');
      el.classList.remove('cz-banner-on', 'cz-low');
    },
  };
}
