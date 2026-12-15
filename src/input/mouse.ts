import type { GameContext } from '../core/types';
import { inputBridge } from './bridge';

const SENS_LOCKED = 0.0023;   // rad per px with the mouse captured
const SENS_DRAG = 0.0045;     // rad per px when dragging with the button held
const MAX_STEP = 160;         // px — browsers occasionally report absurd movement spikes

const WHEEL_STEP = 50;         // px of wheel travel per weapon (a mouse notch is ~100 px, a trackpad sends many small ones)
const WHEEL_GAP = 140;         // ms — at most one weapon change per gap

export interface MouseSource { /** Left button held as an attack. */ attack: boolean }

/**
 * Mouse look. A click on the canvas asks for pointer lock (may be refused in a sandboxed iframe);
 * without lock, dragging with a button held turns the camera.
 *
 * Attack (« La Nuit des Zombies », harmless in the Cité): the left button while the mouse is captured. The click that
 * asks for the capture never attacks. When the capture is refused (sandbox), the left button attacks and still drags
 * the view. The wheel cycles weapons.
 */
export function createMouse(ctx: GameContext, isActive: () => boolean): MouseSource {
  const canvas = ctx.canvas;
  let everLocked = false;
  let intentionalExit = false;
  let dragId = -1;
  const src: MouseSource = { attack: false };
  const startAttack = () => {
    if (!src.attack) ctx.input.attackPressed = true;
    src.attack = true;
  };
  const stopAttack = () => { src.attack = false; };
  // The left button that asked for the capture is still down: it must not turn into an attack once the capture lands.
  let grabbing = false;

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
    stopAttack();
    if (!locked) grabbing = false;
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
    if (inputBridge.pointerLocked) {
      if (e.button === 0) startAttack();
      return;
    }
    if (e.button === 0) {
      // The click that grabs the mouse is not an attack; once the capture is known to be refused, clicks attack.
      if (inputBridge.lockRefused) startAttack(); else { grabbing = true; inputBridge.requestPointerLock(); }
    }
    dragId = e.pointerId;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    canvas.classList.add('cp-dragging');
  });
  const endDrag = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) { stopAttack(); grabbing = false; }
    if (e.pointerId !== dragId) return;
    dragId = -1;
    canvas.classList.remove('cp-dragging');
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    // Chorded presses / releases (left pressed or released while another button stays held) arrive as moves. A move
    // with no button at all says nothing (some browsers report 0 while captured); the release comes as a pointerup.
    if (e.buttons !== 0 && (e.buttons & 1) === 0) { stopAttack(); grabbing = false; }
    else if ((e.buttons & 1) !== 0 && !src.attack && !grabbing && isActive() && (inputBridge.pointerLocked || inputBridge.lockRefused)) startAttack();
    if (!isActive()) return;
    const locked = inputBridge.pointerLocked;
    if (!locked && !(e.pointerId === dragId && e.buttons !== 0)) return;
    const dx = Math.max(-MAX_STEP, Math.min(MAX_STEP, e.movementX || 0));
    const dy = Math.max(-MAX_STEP, Math.min(MAX_STEP, e.movementY || 0));
    const s = locked ? SENS_LOCKED : SENS_DRAG;
    ctx.input.look.x += dx * s;
    ctx.input.look.y -= dy * s;
    ctx.input.lastDevice = 'keyboard';
  });

  // Wheel: next / previous weapon (accumulated so a trackpad's small steps do not race through the bar).
  let wheelAcc = 0, wheelAt = -1e9;
  canvas.addEventListener('wheel', (e) => {
    if (!isActive()) { wheelAcc = 0; return; }
    const d = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    wheelAcc += d;
    const now = performance.now();
    if (Math.abs(wheelAcc) < WHEEL_STEP || now - wheelAt < WHEEL_GAP) return;
    ctx.input.weaponCycle = wheelAcc > 0 ? 1 : -1;
    ctx.input.lastDevice = 'keyboard';
    wheelAcc = 0; wheelAt = now;
  }, { passive: true });

  addEventListener('blur', stopAttack);
  document.addEventListener('visibilitychange', stopAttack);
  return src;
}
