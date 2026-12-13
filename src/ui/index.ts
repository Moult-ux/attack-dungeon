// STUB — replaced by the game/ui agent.
import type { GameModule } from '../core/types';

let el: HTMLElement;
export const uiModule: GameModule = {
  init(ctx) {
    el = document.createElement('div');
    el.style.cssText = 'position:absolute;top:12px;left:12px;color:#fff;font-weight:700;text-shadow:0 1px 3px #0008';
    ctx.uiRoot.appendChild(el);
  },
  update(_dt, ctx) { el.textContent = `◆ ${ctx.game.collected.size} / ${ctx.game.total}`; },
};
