/**
 * « La Nuit des Zombies » — the rules of the zombie world: waves, zombies, hidden weapons, hearts, dawn.
 * Runs in the slot of `game/` when `ctx.world === 'zombies'` (see main.ts). Writes `ctx.zombies` (ZombieGameState),
 * `ctx.game.phase`, `ctx.env.timeOfDayTarget` (1 = deep night at the start → 0 = sunrise at the end).
 * Design: docs/design/zombies.md.
 *
 * TEMPORARY STUB (contract only): starts a run, keeps the night, no zombies yet. The zombies team replaces it.
 */
import type { GameModule, WeaponKey, ZombieGameState } from '../core/types';

export const zombiesModule: GameModule = {
  init(ctx) {
    const game = ctx.game;
    game.total = 0;
    let weapon: WeaponKey = 'poings';
    const state: ZombieGameState = {
      wave: 0, waves: 5, stage: 'calme', countdown: 0, hearts: 5, maxHearts: 5, alive: 0, left: 0, defeated: 0,
      weapons: ['poings'], get weapon() { return weapon; }, ready: 1, caches: new Set(), hint: null,
      selectWeapon(key) { if (key !== 'poings') return false; weapon = key; return true; },
      cycleWeapon() {},
      restart() { game.phase = 'playing'; },
    };
    ctx.zombies = state;
    ctx.env.timeOfDay = ctx.env.timeOfDayTarget = 1;
    game.start = () => {
      if (game.phase !== 'title' && game.phase !== 'loading') return;
      game.phase = 'playing';
      game.runTime = 0;
      ctx.player.controllable = true;
      ctx.events.emit('game:start', {});
    };
  },
  update(dt, ctx) {
    if (ctx.game.phase === 'playing' && !ctx.economy.shop.open) ctx.game.runTime += dt;
  },
};
