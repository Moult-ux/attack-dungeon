import type { GameContext } from '../core/types';
import { inputBridge } from './bridge';
import { glideIcon, jumpIcon } from '../ui/icons';
import './touch.css';

const DEAD = 0.14;            // joystick dead zone (fraction of the radius)
const LOOK_SENS = 0.0062;     // rad per CSS px (yaw); pitch is a little slower
const PITCH_RATIO = 0.8;
const AIR_DEBOUNCE = 0.12;    // s — avoids label flicker on stairs and bumps

export interface TouchSource { x: number; y: number; jump: boolean; update(dt: number, active: boolean): void }

/**
 * Two-thumb controls: floating joystick on the left, drag-to-look everywhere else, jump/glide button
 * bottom-right. True multi-touch through pointer events (each finger keeps its role until it lifts).
 */
export function createTouch(ctx: GameContext, isActive: () => boolean): TouchSource {
  const canvas = ctx.canvas;
  const layer = document.createElement('div');
  layer.className = 'cp-touch';
  layer.innerHTML =
    `<div class="cp-joy rest"><div class="cp-joy-ring"><i></i><i></i><i></i><i></i></div><div class="cp-joy-knob"></div></div>
     <button type="button" class="cp-jump" tabindex="-1" aria-label="Sauter">
       <span class="cp-jump-ring"></span>
       <span class="cp-jump-ico a">${jumpIcon}</span><span class="cp-jump-ico b">${glideIcon}</span>
       <span class="cp-jump-label">Sauter</span>
     </button>`;
  ctx.uiRoot.appendChild(layer);
  const joy = layer.querySelector('.cp-joy') as HTMLElement;
  const knob = layer.querySelector('.cp-joy-knob') as HTMLElement;
  const jumpBtn = layer.querySelector('.cp-jump') as HTMLButtonElement;
  const jumpLabel = layer.querySelector('.cp-jump-label') as HTMLElement;

  // Travel of the stick in px (3.3em of the UI font size, which follows the screen size: measured when a thumb lands).
  let radius = 48;
  const measure = () => { radius = (parseFloat(getComputedStyle(layer).fontSize) || 14) * 3.3; };

  // --- joystick
  let joyId = -1, baseX = 0, baseY = 0;
  // --- look fingers (up to 3 tracked without allocating)
  const lookId = [-1, -1, -1], lookX = [0, 0, 0], lookY = [0, 0, 0];
  // --- jump button
  let jumpId = -1, jumpX = 0, jumpY = 0, jumpDrag = false;

  const src: TouchSource = {
    x: 0, y: 0, jump: false,
    update(dt, active) {
      const show = active && ctx.input.lastDevice === 'touch';
      if (show !== shown) {
        shown = show;
        layer.classList.toggle('show', show);
        if (!show) releaseAll();
      }
      if (!show) return;
      // Button face follows the character: Sauter on the ground, Planer in the air, lit while gliding.
      const p = ctx.player;
      airTime = p.grounded ? 0 : airTime + dt;
      const mode = p.gliding ? 2 : airTime > AIR_DEBOUNCE ? 1 : 0;
      if (mode !== shownMode) {
        shownMode = mode;
        jumpBtn.classList.toggle('air', mode > 0);
        jumpBtn.classList.toggle('gliding', mode === 2);
        const label = mode > 0 ? 'Planer' : 'Sauter';
        jumpLabel.textContent = label;
        jumpBtn.setAttribute('aria-label', label);
      }
    },
  };
  let shown = false, shownMode = 0, airTime = 0;

  const placeJoy = () => { joy.style.transform = `translate3d(${baseX}px,${baseY}px,0)`; };
  const placeKnob = (dx: number, dy: number) => { knob.style.transform = `translate3d(${dx}px,${dy}px,0)`; };

  function joyMove(x: number, y: number) {
    let dx = x - baseX, dy = y - baseY;
    const d = Math.hypot(dx, dy);
    if (d > radius) {
      // The base follows a thumb that drags past the rim, so the stick never "runs out".
      const k = (d - radius) / d;
      baseX += dx * k; baseY += dy * k;
      dx = x - baseX; dy = y - baseY;
      placeJoy();
    }
    placeKnob(dx, dy);
    const m = Math.min(1, Math.hypot(dx, dy) / radius);
    if (m < DEAD) { src.x = 0; src.y = 0; return; }
    let out = (m - DEAD) / (1 - DEAD);
    if (out > 0.92) out = 1;
    const k = out / (m * radius);
    src.x = dx * k; src.y = -dy * k;
  }
  function joyEnd() {
    joyId = -1; src.x = 0; src.y = 0;
    joy.classList.add('rest');
    joy.style.transform = '';
    placeKnob(0, 0);
  }
  function jumpEnd() {
    jumpId = -1; src.jump = false; jumpDrag = false;
    jumpBtn.classList.remove('down');
  }
  function releaseAll() {
    if (joyId >= 0) joyEnd();
    if (jumpId >= 0) jumpEnd();
    lookId[0] = lookId[1] = lookId[2] = -1;
  }

  const inJoyZone = (x: number, y: number) => {
    const w = innerWidth, h = innerHeight;
    // Landscape: the left 45 %. Portrait: the lower-left quarter-ish (thumbs live at the bottom).
    return h > w ? x < w * 0.5 && y > h * 0.42 : x < w * 0.45;
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    e.preventDefault();
    ctx.input.lastDevice = 'touch';
    if (!isActive()) return;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (joyId < 0 && inJoyZone(e.clientX, e.clientY)) {
      joyId = e.pointerId; baseX = e.clientX; baseY = e.clientY;
      measure();
      joy.classList.remove('rest');
      placeJoy(); placeKnob(0, 0);
      src.x = 0; src.y = 0;
      return;
    }
    for (let i = 0; i < lookId.length; i++) {
      if (lookId[i] < 0) { lookId[i] = e.pointerId; lookX[i] = e.clientX; lookY[i] = e.clientY; break; }
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') return;
    if (e.pointerId === joyId) { joyMove(e.clientX, e.clientY); return; }
    for (let i = 0; i < lookId.length; i++) {
      if (lookId[i] !== e.pointerId) continue;
      if (isActive()) {
        ctx.input.look.x += (e.clientX - lookX[i]) * LOOK_SENS;
        ctx.input.look.y -= (e.clientY - lookY[i]) * LOOK_SENS * PITCH_RATIO;
      }
      lookX[i] = e.clientX; lookY[i] = e.clientY;
      return;
    }
  });
  const canvasUp = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    if (e.pointerId === joyId) { joyEnd(); return; }
    for (let i = 0; i < lookId.length; i++) if (lookId[i] === e.pointerId) lookId[i] = -1;
  };
  canvas.addEventListener('pointerup', canvasUp);
  canvas.addEventListener('pointercancel', canvasUp);
  canvas.addEventListener('lostpointercapture', canvasUp);

  // Jump / glide button. Sliding the thumb off-centre while holding also turns the camera,
  // so the right hand can keep steering during a held glide.
  jumpBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (e.pointerType !== 'mouse') ctx.input.lastDevice = 'touch';
    if (jumpId >= 0 || !shown || !isActive()) return;
    jumpId = e.pointerId; jumpX = e.clientX; jumpY = e.clientY; jumpDrag = false;
    try { jumpBtn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    src.jump = true;
    ctx.input.jumpPressed = true;
    jumpBtn.classList.add('down');
  });
  jumpBtn.addEventListener('pointermove', (e) => {
    if (e.pointerId !== jumpId) return;
    const dx = e.clientX - jumpX, dy = e.clientY - jumpY;
    if (!jumpDrag) {
      if (Math.hypot(dx, dy) < 10) return;
      jumpDrag = true;
    } else if (isActive()) {
      ctx.input.look.x += dx * LOOK_SENS;
      ctx.input.look.y -= dy * LOOK_SENS * PITCH_RATIO;
    }
    jumpX = e.clientX; jumpY = e.clientY;
  });
  const jumpUp = (e: PointerEvent) => { if (e.pointerId === jumpId) jumpEnd(); };
  jumpBtn.addEventListener('pointerup', jumpUp);
  jumpBtn.addEventListener('pointercancel', jumpUp);
  jumpBtn.addEventListener('lostpointercapture', jumpUp);
  jumpBtn.addEventListener('click', (e) => e.preventDefault());

  addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', releaseAll);
  return src;
}
