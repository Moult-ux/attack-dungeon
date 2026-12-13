import type { GameContext } from '../core/types';
import { inputBridge } from './bridge';

const FORWARD = ['KeyW', 'ArrowUp'], BACK = ['KeyS', 'ArrowDown'], LEFT = ['KeyA', 'ArrowLeft'], RIGHT = ['KeyD', 'ArrowRight'];
const GAME_KEYS = new Set([...FORWARD, ...BACK, ...LEFT, ...RIGHT, 'Space']);

export interface KeyboardSource { x: number; y: number; jump: boolean; update(): void }

const any = (keys: Set<string>, codes: string[]) => (keys.has(codes[0]) || keys.has(codes[1]) ? 1 : 0);

export function createKeyboard(ctx: GameContext, isActive: () => boolean): KeyboardSource {
  const keys = new Set<string>();
  const src: KeyboardSource = {
    x: 0, y: 0, jump: false,
    update() {
      const x = any(keys, RIGHT) - any(keys, LEFT);
      const y = any(keys, FORWARD) - any(keys, BACK);
      const l = Math.hypot(x, y) || 1;
      src.x = x / l; src.y = y / l;
      src.jump = keys.has('Space');
    },
  };

  const isTyping = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  };

  addEventListener('keydown', (e) => {
    if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const code = e.code;
    if (code === 'Escape' || code === 'KeyP') {
      if (!e.repeat) inputBridge.onPause?.();
      return;
    }
    if ((code === 'Enter' || code === 'NumpadEnter' || code === 'Space') && !e.repeat && inputBridge.onConfirm) {
      // A focused button handles Enter/Space itself.
      const onButton = (e.target as HTMLElement | null)?.tagName === 'BUTTON';
      if (!onButton && inputBridge.onConfirm(true)) { e.preventDefault(); return; }
    }
    if (!GAME_KEYS.has(code)) return;
    // Keep the page from scrolling, and a focused HUD button from being "clicked" by Space.
    if (isActive() || code !== 'Space') e.preventDefault();
    if (!isActive()) return;
    ctx.input.lastDevice = 'keyboard';
    if (code === 'Space' && !e.repeat && !keys.has('Space')) ctx.input.jumpPressed = true;
    keys.add(code);
  });
  addEventListener('keyup', (e) => {
    if (keys.delete(e.code) && e.code === 'Space') e.preventDefault();
  });
  const clear = () => keys.clear();
  addEventListener('blur', clear);
  document.addEventListener('visibilitychange', clear);

  // Printed labels of the physical keys (AZERTY shows ZQSD). Chromium only; elsewhere guess from the language.
  const guess = () => {
    const lang = (navigator.language || '').toLowerCase();
    if (lang.startsWith('fr') && !lang.endsWith('-ca')) inputBridge.keyLabels = { up: 'Z', left: 'Q', down: 'S', right: 'D' };
  };
  guess();
  try {
    const kb = (navigator as any).keyboard;
    if (kb?.getLayoutMap) {
      kb.getLayoutMap().then((map: Map<string, string>) => {
        const g = (code: string, def: string) => (map.get(code) || def).toUpperCase();
        inputBridge.keyLabels = { up: g('KeyW', 'W'), left: g('KeyA', 'A'), down: g('KeyS', 'S'), right: g('KeyD', 'D') };
      }).catch(() => {});
    }
  } catch { /* not available (sandbox / other browsers) */ }

  return src;
}
