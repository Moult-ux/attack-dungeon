import type { GameContext } from '../core/types';
import { inputBridge } from './bridge';

const FORWARD = ['KeyW', 'ArrowUp'], BACK = ['KeyS', 'ArrowDown'], LEFT = ['KeyA', 'ArrowLeft'], RIGHT = ['KeyD', 'ArrowRight'];
const GAME_KEYS = new Set([...FORWARD, ...BACK, ...LEFT, ...RIGHT, 'Space']);

/** Weapon slots: the digit row and the numeric keypad, 1–5 → slots 0–4. */
const SLOT_KEYS: Record<string, number> = {
  Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4, Numpad1: 0, Numpad2: 1, Numpad3: 2, Numpad4: 3, Numpad5: 4,
};

export interface KeyboardSource { x: number; y: number; jump: boolean; /** F held (attack). */ attack: boolean; update(): void }

const any = (keys: Set<string>, codes: string[]) => (keys.has(codes[0]) || keys.has(codes[1]) ? 1 : 0);

export function createKeyboard(ctx: GameContext, isActive: () => boolean): KeyboardSource {
  const keys = new Set<string>();
  const src: KeyboardSource = {
    x: 0, y: 0, jump: false, attack: false,
    update() {
      const x = any(keys, RIGHT) - any(keys, LEFT);
      const y = any(keys, FORWARD) - any(keys, BACK);
      const l = Math.hypot(x, y) || 1;
      src.x = x / l; src.y = y / l;
      src.jump = keys.has('Space');
      src.attack = keys.has('KeyF');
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
    if (code === 'KeyE' && !e.repeat) {
      ctx.input.lastDevice = 'keyboard';
      if (inputBridge.onInteract?.()) e.preventDefault();
      return;
    }
    // « La Nuit des Zombies »: F attacks, Q (the key at the QWERTY Q position) takes the next weapon, 1–5 pick one.
    // Harmless in the Cité (nobody reads these values there).
    if (code === 'KeyF' || code === 'KeyQ' || code in SLOT_KEYS) {
      learnLabel(code, e.key);
      if (!isActive()) return;
      ctx.input.lastDevice = 'keyboard';
      if (code === 'KeyF') {
        if (!e.repeat && !keys.has('KeyF')) ctx.input.attackPressed = true;
        keys.add(code);
      } else if (!e.repeat) {
        if (code === 'KeyQ') ctx.input.weaponCycle = e.shiftKey ? -1 : 1;
        else ctx.input.weaponSlot = SLOT_KEYS[code];
      }
      return;
    }
    if (!GAME_KEYS.has(code)) return;
    learnLabel(code, e.key);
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

  // Printed labels of the physical WASD keys (AZERTY shows ZQSD), for the on-screen hints. Three sources, best last:
  // a guess from the language, the Keyboard Map API (Chromium, may be refused in an iframe), and the keys
  // the player actually presses (`e.key` is what is printed on the key that sits at `e.code`).
  const lang = (navigator.language || '').toLowerCase();
  if (/^fr(-|$)/.test(lang) && !/-(ca|ch)$/.test(lang)) inputBridge.keyLabels = { up: 'Z', left: 'Q', down: 'S', right: 'D', cycle: 'A' };
  const SLOT: Record<string, keyof typeof inputBridge.keyLabels> = { KeyW: 'up', KeyA: 'left', KeyS: 'down', KeyD: 'right', KeyQ: 'cycle' };
  function learnLabel(code: string, key: string): void {
    const slot = SLOT[code];
    if (!slot || key.length !== 1) return;
    const label = key.toUpperCase();
    if (label >= 'A' && label <= 'Z' && inputBridge.keyLabels[slot] !== label) inputBridge.keyLabels = { ...inputBridge.keyLabels, [slot]: label };
  }
  try {
    const kb = (navigator as any).keyboard;
    if (kb?.getLayoutMap) {
      kb.getLayoutMap().then((map: Map<string, string>) => {
        const g = (code: string, def: string) => (map.get(code) || def).toUpperCase();
        inputBridge.keyLabels = { up: g('KeyW', 'W'), left: g('KeyA', 'A'), down: g('KeyS', 'S'), right: g('KeyD', 'D'), cycle: g('KeyQ', 'Q') };
      }).catch(() => {});
    }
  } catch { /* not available (sandbox / other browsers) */ }

  return src;
}
