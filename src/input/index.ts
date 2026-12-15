/**
 * INPUT — fills `ctx.input` from keyboard, mouse, gamepad and touch.
 * `look` and `jumpPressed` are accumulated from events (main.ts clears them at the end of every frame);
 * `move` and `jumpHeld` are recomputed here each frame from all sources.
 * Zombie world: `attackPressed`, `weaponCycle` and `weaponSlot` are one-shots set by the sources' events (cleared by
 * main.ts at the end of every frame); `attackHeld` is recomputed here (mouse left button, F, gamepad X / RT, the touch
 * « attaque » button).
 */
import type { GameContext, GameModule } from '../core/types';
import { inputBridge } from './bridge';
import { createKeyboard, type KeyboardSource } from './keyboard';
import { createMouse, type MouseSource } from './mouse';
import { createGamepad, type GamepadSource } from './gamepad';
import { createTouch, type TouchSource } from './touch';
import { installGuards } from './guards';

export { inputBridge } from './bridge';

let keyboard: KeyboardSource, gamepad: GamepadSource, touch: TouchSource, mouse: MouseSource;
let isActive: () => boolean = () => false;
let wasActive = false;

export const inputModule: GameModule = {
  init(ctx: GameContext) {
    // Gameplay input is live only while playing (or flying around after the win) and no menu is open.
    isActive = () => !inputBridge.blocked && (ctx.game.phase === 'playing' || ctx.game.phase === 'won');
    installGuards(ctx);
    keyboard = createKeyboard(ctx, isActive);
    mouse = createMouse(ctx, isActive);
    gamepad = createGamepad(ctx);
    touch = createTouch(ctx, isActive);
    wasActive = isActive();
  },
  update(dt, ctx) {
    const inp = ctx.input;
    const active = isActive();
    keyboard.update();
    gamepad.update(dt, active);
    touch.update(dt, active);
    if (!active) {
      inp.move.x = 0; inp.move.y = 0;
      inp.look.x = 0; inp.look.y = 0;
      inp.jumpHeld = false; inp.jumpPressed = false;
      inp.attackHeld = false; inp.attackPressed = false; inp.weaponCycle = 0; inp.weaponSlot = -1;
      wasActive = false;
      return;
    }
    if (!wasActive) {
      // Coming back from a menu: a click on "Reprendre" must not turn into a jump or a camera kick.
      inp.look.x = 0; inp.look.y = 0; inp.jumpPressed = false; inp.attackPressed = false;
      wasActive = true;
    }
    let x = keyboard.x + touch.x + gamepad.x;
    let y = keyboard.y + touch.y + gamepad.y;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    inp.move.x = x; inp.move.y = y;
    inp.jumpHeld = keyboard.jump || touch.jump || gamepad.jump;
    // « La Nuit des Zombies » (nobody reads it in the Cité): any attack source held.
    inp.attackHeld = keyboard.attack || mouse.attack || touch.attack || gamepad.attack;
  },
};
