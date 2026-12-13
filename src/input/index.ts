/**
 * INPUT — fills `ctx.input` from keyboard, mouse, gamepad and touch.
 * `look` and `jumpPressed` are accumulated from events (main.ts clears them at the end of every frame);
 * `move` and `jumpHeld` are recomputed here each frame from all sources.
 */
import type { GameContext, GameModule } from '../core/types';
import { inputBridge } from './bridge';
import { createKeyboard, type KeyboardSource } from './keyboard';
import { createMouse } from './mouse';
import { createGamepad, type GamepadSource } from './gamepad';
import { createTouch, type TouchSource } from './touch';
import { installGuards } from './guards';

export { inputBridge } from './bridge';

let keyboard: KeyboardSource, gamepad: GamepadSource, touch: TouchSource;
let wasActive = false;

/** Gameplay input is live only while playing (or flying around after the win) and no menu is open. */
const isActiveFor = (ctx: GameContext) => () =>
  !inputBridge.blocked && (ctx.game.phase === 'playing' || ctx.game.phase === 'won');

export const inputModule: GameModule = {
  init(ctx) {
    const isActive = isActiveFor(ctx);
    installGuards(ctx);
    keyboard = createKeyboard(ctx, isActive);
    createMouse(ctx, isActive);
    gamepad = createGamepad(ctx);
    touch = createTouch(ctx, isActive);
    wasActive = isActive();
  },
  update(dt, ctx) {
    const inp = ctx.input;
    const active = !inputBridge.blocked && (ctx.game.phase === 'playing' || ctx.game.phase === 'won');
    keyboard.update();
    gamepad.update(dt, active);
    touch.update(dt, active);
    if (!active) {
      inp.move.x = 0; inp.move.y = 0;
      inp.look.x = 0; inp.look.y = 0;
      inp.jumpHeld = false; inp.jumpPressed = false;
      wasActive = false;
      return;
    }
    if (!wasActive) {
      // Coming back from a menu: a click on "Reprendre" must not turn into a jump or a camera kick.
      inp.look.x = 0; inp.look.y = 0; inp.jumpPressed = false;
      wasActive = true;
    }
    let x = keyboard.x + touch.x + gamepad.x;
    let y = keyboard.y + touch.y + gamepad.y;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    inp.move.x = x; inp.move.y = y;
    inp.jumpHeld = keyboard.jump || touch.jump || gamepad.jump;
  },
};
