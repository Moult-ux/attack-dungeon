import type { GameContext } from '../core/types';
import { inputBridge } from './bridge';

const SENS_LOCKED = 0.0023;   // rad per px with the mouse captured
const SENS_DRAG = 0.0045;     // rad per px when dragging with the button held
const MAX_STEP = 160;         // px — browsers occasionally report absurd movement spikes

/**
 * Mouse look. A click on the canvas asks for pointer lock (may be refused in a sandboxed iframe);
 * without lock, dragging with a button held turns the camera.
 */
export function createMouse(ctx: GameContext, isActive: () => boolean): void {
  const canvas = ctx.canvas;
  let everLocked = false;
  let intentionalExit = false;
  let dragId = -1;

  inputBridge.requestPointerLock = () => {
    if (inputBridge.lockRefused || inputBridge.pointerLocked) return;
    try {
      const p = (canvas as any).requestPointerLock?.();
      if (p && typeof p.catch === 'function') p.catch(() => { if (!everLocked) inputBridge.lockRefused = true; });
    } catch {
      if (!everLocked) inputBridge.lockRefused = true;
    }
  };
  inputBridge.exitPointerLock = () => {
    if (document.pointerLockElement !== canvas) return;
    intentionalExit = true;
    try { document.exitPointerLock(); } catch { /* ignore */ }
  };

  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    inputBridge.pointerLocked = locked;
    if (locked) { everLocked = true; canvas.classList.remove('cp-dragging'); }
    else {
      // Esc while captured never reaches keydown: treat the lost capture as a pause request.
      if (!intentionalExit) inputBridge.lockLostAt = performance.now();
      if (!intentionalExit && isActive()) inputBridge.onPause?.();
      intentionalExit = false;
    }
  });
  document.addEventListener('pointerlockerror', () => { if (!everLocked) inputBridge.lockRefused = true; });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return;
    ctx.input.lastDevice = 'keyboard';
    if (!isActive()) return;
    if (!inputBridge.pointerLocked) {
      if (e.button === 0) inputBridge.requestPointerLock();
      dragId = e.pointerId;
      try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      canvas.classList.add('cp-dragging');
    }
  });
  const endDrag = (e: PointerEvent) => {
    if (e.pointerId !== dragId) return;
    dragId = -1;
    canvas.classList.remove('cp-dragging');
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || !isActive()) return;
    const locked = inputBridge.pointerLocked;
    if (!locked && !(e.pointerId === dragId && e.buttons !== 0)) return;
    const dx = Math.max(-MAX_STEP, Math.min(MAX_STEP, e.movementX || 0));
    const dy = Math.max(-MAX_STEP, Math.min(MAX_STEP, e.movementY || 0));
    const s = locked ? SENS_LOCKED : SENS_DRAG;
    ctx.input.look.x += dx * s;
    ctx.input.look.y -= dy * s;
    ctx.input.lastDevice = 'keyboard';
  });
}
