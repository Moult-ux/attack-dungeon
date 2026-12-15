import type { GameContext } from '../core/types';
import { inputBridge } from './bridge';

const DEAD = 0.18;
const LOOK_YAW = 3.0;    // rad/s at full deflection
const LOOK_PITCH = 1.9;

export interface GamepadSource { x: number; y: number; jump: boolean; /** X or RT held. */ attack: boolean; update(dt: number, active: boolean): void }

/** Radial dead zone + smooth rescale; writes into out[0..1]. */
function stick(x: number, y: number, out: Float32Array): void {
  const m = Math.hypot(x, y);
  if (m < DEAD) { out[0] = 0; out[1] = 0; return; }
  const k = Math.min(1, (m - DEAD) / (1 - DEAD)) / m;
  out[0] = x * k; out[1] = y * k;
}

export function createGamepad(ctx: GameContext): GamepadSource {
  let available = typeof navigator.getGamepads === 'function';
  let known = false;
  let probe = 0;
  let prevA = false, prevStart = false, prevY = false, prevAttack = false, prevLB = false, prevRB = false;
  const v = new Float32Array(2);

  addEventListener('gamepadconnected', () => { known = true; inputBridge.gamepadConnected = true; });
  addEventListener('gamepaddisconnected', () => { known = false; });

  const src: GamepadSource = {
    x: 0, y: 0, jump: false, attack: false,
    update(dt, active) {
      src.x = 0; src.y = 0; src.jump = false; src.attack = false;
      if (!available) return;
      // Some browsers never fire `gamepadconnected`: probe now and then.
      if (!known) { probe -= dt; if (probe > 0) return; probe = 1; }
      let pad: Gamepad | null = null;
      try {
        const pads = navigator.getGamepads();
        for (let i = 0; i < pads.length; i++) { const p = pads[i]; if (p && p.connected) { pad = p; break; } }
      } catch { available = false; return; } // blocked by the sandbox's permissions policy
      if (!pad) { known = false; return; }
      known = true; inputBridge.gamepadConnected = true;

      const ax = pad.axes, b = pad.buttons;
      const pressed = (i: number) => !!b[i] && b[i].pressed;
      stick(ax[0] || 0, ax[1] || 0, v);
      let mx = v[0], my = -v[1];
      // D-pad (standard mapping).
      const dx = (pressed(15) ? 1 : 0) - (pressed(14) ? 1 : 0), dy = (pressed(12) ? 1 : 0) - (pressed(13) ? 1 : 0);
      if (dx || dy) { const l = Math.hypot(dx, dy); mx = dx / l; my = dy / l; }
      stick(ax[2] || 0, ax[3] || 0, v);
      const lx = v[0], ly = v[1];
      const a = pressed(0);
      const start = pressed(9);
      const yBtn = pressed(3);
      // « La Nuit des Zombies »: X or the right trigger attack, LB / RB change weapon.
      const attack = pressed(2) || (!!b[7] && (b[7].pressed || b[7].value > 0.5));
      const lb = pressed(4), rb = pressed(5);
      const used = mx !== 0 || my !== 0 || lx !== 0 || ly !== 0 || a || start || yBtn || attack || lb || rb;
      if (used) ctx.input.lastDevice = 'gamepad';

      if (start && !prevStart) inputBridge.onPause?.();
      if (yBtn && !prevY) inputBridge.onInteract?.();
      prevY = yBtn;
      if (a && !prevA && inputBridge.onConfirm?.(false)) { prevA = a; prevStart = start; prevAttack = attack; prevLB = lb; prevRB = rb; return; }
      if (active) {
        src.x = mx; src.y = my; src.jump = a; src.attack = attack;
        if (a && !prevA) ctx.input.jumpPressed = true;
        if (attack && !prevAttack) ctx.input.attackPressed = true;
        if (rb && !prevRB) ctx.input.weaponCycle = 1;
        else if (lb && !prevLB) ctx.input.weaponCycle = -1;
        // Slight response curve: fine aim near the centre, fast turns at the rim.
        const lm = Math.hypot(lx, ly);
        const curve = 0.45 + 0.55 * lm;
        ctx.input.look.x += lx * curve * LOOK_YAW * dt;
        ctx.input.look.y -= ly * curve * LOOK_PITCH * dt;
      }
      prevA = a; prevStart = start; prevAttack = attack; prevLB = lb; prevRB = rb;
    },
  };
  return src;
}
