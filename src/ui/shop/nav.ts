/**
 * Keyboard and gamepad focus for the shop screen (input/ only knows Esc, E / Y and Enter / A for the title).
 * - Arrow keys / d-pad / left stick: move the focus to the nearest visible button in that direction (spatial
 *   navigation: works for the 2-column grid, the portrait carousel, the tabs and the action bar alike).
 * - Gamepad A: activate the focused element · B: close · LB / RB: previous / next tab · X: the action button.
 * The gamepad is polled only while the screen is open (the game's own poller keeps running: Start, Y).
 */
export interface NavHandlers {
  /** Visible, enabled, focusable elements of the screen. */
  candidates(): HTMLElement[];
  /** Called when the focus lands on an element (a card selects itself). */
  focused(el: HTMLElement): void;
  /** Gamepad A on an element (a selected card buys / wears it). */
  activate(el: HTMLElement): void;
  back(): void;
  tab(dir: -1 | 1): void;
  action(): void;
  /** The element to focus first when nothing in the screen has the focus. */
  initial(): HTMLElement | null;
}

const DIRS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export interface Nav {
  /** Every frame while open. `dt` in seconds. */
  update(dt: number): void;
  /** Focus an element without scrolling the page, and mark it for the gamepad ring. */
  focus(el: HTMLElement | null): void;
  setActive(on: boolean): void;
  /** The device that moved the focus last ('pad' shows the gamepad glyphs). */
  readonly device: 'key' | 'pad' | null;
}

export function createNav(scope: HTMLElement, hd: NavHandlers): Nav {
  let active = false;
  let device: 'key' | 'pad' | null = null;
  const prev = new Uint8Array(17);
  let repeatDir = -1, repeatT = 0;
  let padAvailable = typeof navigator.getGamepads === 'function';
  let lastFocus: HTMLElement | null = null;
  /** First poll after opening: learn which buttons are already held (the Y that opened the shop) without firing. */
  let prime = true;

  function current(): HTMLElement | null {
    const a = document.activeElement as HTMLElement | null;
    return a && scope.contains(a) ? a : null;
  }

  function focus(el: HTMLElement | null): void {
    if (!el) return;
    if (lastFocus && lastFocus !== el) lastFocus.classList.remove('cp-pad-focus');
    lastFocus = el;
    el.classList.toggle('cp-pad-focus', device === 'pad');
    try { el.focus({ preventScroll: true }); } catch { /* ignore */ }
    try { el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); } catch { /* old browsers */ }
    hd.focused(el);
  }

  function move(dx: number, dy: number): void {
    const from = current();
    if (!from) { focus(hd.initial()); return; }
    const r = from.getBoundingClientRect();
    const fx = r.left + r.width / 2, fy = r.top + r.height / 2;
    let best: HTMLElement | null = null, bestScore = Infinity;
    for (const el of hd.candidates()) {
      if (el === from) continue;
      const q = el.getBoundingClientRect();
      if (q.width === 0 || q.height === 0) continue;
      const ex = q.left + q.width / 2, ey = q.top + q.height / 2;
      const ax = ex - fx, ay = ey - fy;
      const along = ax * dx + ay * dy;          // distance in the asked direction
      if (along <= 4) continue;
      const across = Math.abs(ax * dy - ay * dx); // sideways offset
      // Prefer what is straight ahead; an element overlapping our row / column counts as aligned.
      const overlap = dx ? (q.top < r.bottom && q.bottom > r.top) : (q.left < r.right && q.right > r.left);
      if (dx && !overlap) continue; // left / right stay on the same row (no jump up to the tabs)
      const score = along + (overlap ? 0 : across * 2.2 + 40);
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best) focus(best);
  }

  addEventListener('keydown', (e) => {
    if (!active || e.ctrlKey || e.metaKey || e.altKey) return;
    const d = DIRS[e.code];
    if (d) {
      e.preventDefault();
      device = 'key';
      move(d[0], d[1]);
      return;
    }
    if (e.code === 'Tab') device = 'key';
    if ((e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') && !current() && !e.repeat) {
      // Nothing focused yet (the screen was opened with the mouse): the first press lands on the selection.
      device = 'key';
      e.preventDefault();
      focus(hd.initial());
    }
  });

  const pressed = (b: readonly GamepadButton[], i: number) => !!b[i] && b[i].pressed;

  return {
    get device() { return device; },
    focus,
    setActive(on) {
      active = on;
      prime = true;
      if (!on) { repeatDir = -1; lastFocus?.classList.remove('cp-pad-focus'); lastFocus = null; }
    },
    update(dt) {
      if (!active || !padAvailable) return;
      let pad: Gamepad | null = null;
      try {
        const pads = navigator.getGamepads();
        for (let i = 0; i < pads.length; i++) { const p = pads[i]; if (p && p.connected) { pad = p; break; } }
      } catch { padAvailable = false; return; }
      if (!pad) return;
      const b = pad.buttons, ax = pad.axes;
      // Direction: d-pad, else the left stick past a firm threshold.
      let dir = pressed(b, 12) ? 2 : pressed(b, 13) ? 3 : pressed(b, 14) ? 0 : pressed(b, 15) ? 1 : -1;
      if (dir < 0) {
        const x = ax[0] || 0, y = ax[1] || 0;
        if (Math.abs(x) > 0.6 || Math.abs(y) > 0.6) dir = Math.abs(x) > Math.abs(y) ? (x < 0 ? 0 : 1) : (y < 0 ? 2 : 3);
      }
      if (prime) {
        prime = false;
        for (let i = 0; i < prev.length; i++) prev[i] = pressed(b, i) ? 1 : 0;
        repeatDir = dir;
        repeatT = 0.38;
        return;
      }
      if (dir >= 0) {
        if (dir !== repeatDir) { repeatDir = dir; repeatT = 0.38; device = 'pad'; step(dir); }
        else { repeatT -= dt; if (repeatT <= 0) { repeatT = 0.13; step(dir); } }
      } else repeatDir = -1;
      const edge = (i: number) => { const p = pressed(b, i); const was = prev[i] === 1; prev[i] = p ? 1 : 0; return p && !was; };
      if (edge(0)) { device = 'pad'; const c = current(); if (c) hd.activate(c); else focus(hd.initial()); }
      if (edge(1)) { device = 'pad'; hd.back(); }
      if (edge(2)) { device = 'pad'; hd.action(); }
      if (edge(4)) { device = 'pad'; hd.tab(-1); }
      if (edge(5)) { device = 'pad'; hd.tab(1); }
    },
  };

  function step(dir: number): void {
    if (dir === 0) move(-1, 0); else if (dir === 1) move(1, 0); else if (dir === 2) move(0, -1); else move(0, 1);
  }
}
