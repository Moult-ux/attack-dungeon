// STUB — replaced by the game/input agent.
import type { GameModule } from '../core/types';

const keys = new Set<string>();
export const inputModule: GameModule = {
  init(ctx) {
    addEventListener('keydown', (e) => { if (e.code === 'Space' && !keys.has('Space')) ctx.input.jumpPressed = true; keys.add(e.code); });
    addEventListener('keyup', (e) => keys.delete(e.code));
    ctx.canvas.addEventListener('pointermove', (e) => { if (e.buttons) { ctx.input.look.x += e.movementX * 0.005; ctx.input.look.y -= e.movementY * 0.005; } });
  },
  update(_dt, ctx) {
    const x = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') || keys.has('KeyQ') ? 1 : 0);
    const y = (keys.has('KeyW') || keys.has('KeyZ') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const l = Math.hypot(x, y) || 1;
    ctx.input.move.x = x / l; ctx.input.move.y = y / l;
    ctx.input.jumpHeld = keys.has('Space');
  },
};
