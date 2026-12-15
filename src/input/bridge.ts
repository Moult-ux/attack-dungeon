/**
 * Small shared state between input/ and ui/ (both owned by the interface module).
 * Nothing outside these two directories should depend on it: other modules read `ctx.input` only.
 */
/** Printed labels of physical keys. `cycle` = the key at the QWERTY « Q » position (next weapon; « A » on AZERTY). */
export interface KeyLabels { up: string; left: string; down: string; right: string; cycle: string }

export const inputBridge = {
  /** Set by the UI while a modal (pause menu, win card) is open: gameplay input reads as neutral. */
  blocked: false,
  /** Mouse is captured (pointer lock). */
  pointerLocked: false,
  /** `performance.now()` of the last time the capture was lost without us asking (Esc). */
  lockLostAt: -1e9,
  /** The browser/sandbox refused pointer lock: we fall back to drag-to-look and stop asking. */
  lockRefused: false,
  /** A gamepad has been seen. */
  gamepadConnected: false,
  /** Printed labels of the physical WASD keys on this keyboard (ZQSD on AZERTY). */
  keyLabels: { up: 'W', left: 'A', down: 'S', right: 'D', cycle: 'Q' } as KeyLabels,
  /** Escape / P / gamepad Start, or the mouse capture was lost (Esc while locked). */
  onPause: null as (() => void) | null,
  /** Enter / Space / gamepad A while a screen wants a confirmation (title). Return true when consumed. */
  onConfirm: null as ((fromUserGesture: boolean) => boolean) | null,
  /**
   * E / gamepad Y: "use what is in front of me" (today: open the shop when its prompt is up). Set by the UI;
   * return true when consumed. Touch has its own on-screen button.
   */
  onInteract: null as (() => boolean) | null,
  /** Ask for mouse capture. Must be called from a click handler. Never throws. */
  requestPointerLock: (() => {}) as () => void,
  /** Release mouse capture without it counting as a pause request. */
  exitPointerLock: (() => {}) as () => void,
};

export type InputBridge = typeof inputBridge;
