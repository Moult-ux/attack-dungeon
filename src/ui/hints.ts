import type { GameContext } from '../core/types';
import { isZombieWorld } from '../core/worlds';
import { heroHasWings } from '../core/wings';
import { inputBridge } from '../input/bridge';
import { h } from './dom';
import { hintHtml, type Device, type HintId } from './controls';

/**
 * Contextual one-time hints in a bubble at the bottom of the screen: move → look → jump → "jump, then press
 * again to glide"; "press to glide" the first times the player is really falling, and the updrafts.
 */
export function createHints(ctx: GameContext, root: HTMLElement) {
  const el = h('div', 'cp-hint');
  const inner = h('div', 'cp-hint-inner');
  el.appendChild(inner);
  root.appendChild(el);

  const done = { move: false, look: false, jump: false, glideIntro: false, glide: false, updraft: false, attack: false, weapons: false };
  const zombies = isZombieWorld(ctx.world);
  ctx.events.on('player:attack', () => { done.attack = true; });
  ctx.events.on('weapon:switched', () => { done.weapons = true; });
  let current: HintId | null = null;
  let shownFor = 0;          // seconds the current hint has been visible
  let playTime = 0;
  let moveTime = 0, lookAmount = 0, airTime = 0, groundY = 0, glideShows = 0, glideWasShown = false;
  let timed: HintId | null = null, timedLeft = 0;

  ctx.events.on('player:jump', () => { done.jump = true; });
  ctx.events.on('player:glide', (e) => { if (e.on) done.glide = true; });
  ctx.events.on('player:updraft', () => {
    if (done.updraft) return;
    done.updraft = true;
    timed = 'updraftIn'; timedLeft = 3.6;
  });

  ctx.events.on('player:hero', () => { curDevice = null; }); // reworded for a hero with wings
  // What the current wording was rendered for (re-render when any of it changes; no per-frame strings).
  let curDevice: Device | null = null, curLocked = false, curRefused = false, curKeyUp = '';

  function set(id: HintId | null, device: Device) {
    const locked = inputBridge.pointerLocked, refused = inputBridge.lockRefused, keyUp = inputBridge.keyLabels.up;
    if (id === current && (id === null || (device === curDevice && locked === curLocked && refused === curRefused && keyUp === curKeyUp))) return;
    if (id !== current) shownFor = 0;
    current = id; curDevice = device; curLocked = locked; curRefused = refused; curKeyUp = keyUp;
    if (id) {
      inner.innerHTML = hintHtml(id, device, heroHasWings(ctx));
      el.classList.add('show');
      el.dataset.hint = id;
    } else {
      el.classList.remove('show');
    }
  }

  return {
    /** Timed message outside the tutorial flow. */
    announce(id: HintId, seconds: number) { timed = id; timedLeft = seconds; },
    update(dt: number, active: boolean) {
      const device = ctx.input.lastDevice;
      if (!active) { set(null, device); return; }
      const p = ctx.player, inp = ctx.input;
      playTime += dt;
      shownFor += dt;

      // What the player has already figured out.
      if (Math.hypot(inp.move.x, inp.move.y) > 0.3) moveTime += dt;
      lookAmount += Math.abs(inp.look.x) + Math.abs(inp.look.y);
      if (inp.jumpPressed && p.grounded) done.jump = true;
      if (inp.attackPressed) done.attack = true;
      if (inp.weaponCycle !== 0 || inp.weaponSlot >= 0) done.weapons = true;
      if (p.gliding) done.glide = true;
      if (moveTime > 0.9) done.move = true;
      if (lookAmount > 0.7) done.look = true;
      if (p.grounded) { airTime = 0; groundY = p.position.y; } else airTime += dt;
      // A real fall (well below the take-off point, or a long time in the air) — not the top of an ordinary hop.
      const falling = !p.grounded && p.velocity.y < 1.5 && (airTime > 1 || (airTime > 0.25 && p.position.y < groundY - 1.2));

      let want: HintId | null = null;
      if (timed) {
        timedLeft -= dt;
        if (timedLeft <= 0) timed = null; else want = timed;
      }
      if (!want && !done.glide && (glideShows < 4 || glideWasShown) && !p.inUpdraft && falling) {
        want = 'glide';
      }
      if (!want && !done.updraft && p.grounded) {
        // Standing near the foot of an updraft that has never been used.
        const ups = ctx.level.updrafts;
        for (let i = 0; i < ups.length; i++) {
          const u = ups[i];
          const dx = p.position.x - u.base[0], dz = p.position.z - u.base[2], dy = p.position.y - u.base[1];
          const r = u.radius + 6.5;
          if (dy > -2 && dy < 5 && dx * dx + dz * dz < r * r) { want = 'updraftNear'; break; }
        }
        // …but the basics come first.
        if (want && !done.move) want = null;
      }
      // Zombie world: how to strike comes right after moving (and before looking around); how to change weapon once
      // there is a real choice (two weapons besides the fists).
      const z = zombies ? ctx.zombies : null;
      if (!want && z && done.move && playTime > 1.4) {
        if (!done.attack) { want = 'attack'; if (current === 'attack' && shownFor > 16) { done.attack = true; want = null; } }
        else if (!done.weapons && z.weapons.length >= 3) { want = 'weapons'; if (current === 'weapons' && shownFor > 7) { done.weapons = true; want = null; } }
      }
      if (!want && playTime > 1.4) {
        if (!done.move) want = 'move';
        else if (!done.look) { want = 'look'; if (current === 'look' && shownFor > 9) { done.look = true; want = null; } }
        // (Only with both feet on the ground: "press to jump" under an open glider or in an updraft reads as a bug.)
        else if (!done.jump) { if (p.grounded) { want = 'jump'; if (current === 'jump' && shownFor > 14) { done.jump = true; want = null; } } }
        else if (!done.glide && !done.glideIntro) { if (p.grounded) { want = 'glideIntro'; if (current === 'glideIntro' && shownFor > 9) { done.glideIntro = true; want = null; } } }
      }
      // Count how many separate falls showed the glide hint, so it stops nagging.
      const glideShown = want === 'glide';
      if (glideShown && !glideWasShown) glideShows++;
      glideWasShown = glideShown;
      set(want, device);
    },
  };
}
