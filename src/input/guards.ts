import type { GameContext } from '../core/types';

/**
 * Stops the browser from stealing gestures: page scroll, pinch / double-tap zoom, long-press menus,
 * text selection, image dragging. Listeners are passive:false only where preventDefault is needed.
 */
export function installGuards(ctx: GameContext): void {
  // (A touch move the browser has already turned into a scroll cannot be cancelled: trying only logs an error.)
  const stop = (e: Event) => { if (e.cancelable) e.preventDefault(); };
  const opts = { passive: false } as AddEventListenerOptions;
  document.addEventListener('contextmenu', stop);
  document.addEventListener('selectstart', stop);
  document.addEventListener('dragstart', stop);
  document.addEventListener('dblclick', stop);
  // iOS Safari: pinch zoom ignores user-scalable=no; these are its proprietary gesture events.
  document.addEventListener('gesturestart', stop, opts);
  document.addEventListener('gesturechange', stop, opts);
  // Rubber-band scrolling and pull-to-refresh.
  document.addEventListener('touchmove', stop, opts);
  // Ctrl + wheel / trackpad pinch would zoom the page.
  addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, opts);
  // Makes :active styles work on iOS.
  document.addEventListener('touchstart', () => {}, { passive: true });

  // Use the whole screen on notched phones; the UI pads itself with env(safe-area-inset-*).
  try {
    const meta = document.querySelector('meta[name="viewport"]');
    const content = meta?.getAttribute('content') ?? '';
    if (meta && !/viewport-fit/.test(content)) meta.setAttribute('content', `${content}, viewport-fit=cover`);
  } catch { /* ignore */ }

  // Keyboard focus belongs to the game, not to whatever was last tapped.
  ctx.canvas.addEventListener('pointerdown', () => {
    const a = document.activeElement as HTMLElement | null;
    if (a && a !== document.body && a !== ctx.canvas && typeof a.blur === 'function') a.blur();
  });
}
