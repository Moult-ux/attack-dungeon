/** Persistent player preferences. localStorage may be unavailable in the sandbox: every access is guarded. */
const KEY_MUTE = 'cite-perchee:muet';
const KEY_BEST = 'cite-perchee:record';

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* private mode / sandbox */ }
}

export const prefs = {
  muted: read(KEY_MUTE) === '1',
  best: (() => { const v = parseFloat(read(KEY_BEST) ?? ''); return Number.isFinite(v) && v > 0 ? v : null; })() as number | null,
};

/** Tell the audio module (and anyone else) about the mute state. */
export function broadcastMute(): void {
  window.dispatchEvent(new CustomEvent<boolean>('cite:mute', { detail: prefs.muted }));
}
export function setMuted(muted: boolean): void {
  prefs.muted = muted;
  write(KEY_MUTE, muted ? '1' : '0');
  broadcastMute();
}
/** Records a finished run; returns true when it is a new personal best. */
export function recordTime(time: number): boolean {
  const isBest = prefs.best === null || time < prefs.best - 1e-3;
  if (isBest) { prefs.best = time; write(KEY_BEST, time.toFixed(2)); }
  return isBest;
}

// ---- fullscreen (prefixed variants for older Safari); everything is best-effort
const doc = document as any;
export const fullscreenAvailable = (): boolean => !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
export const isFullscreen = (): boolean => !!(doc.fullscreenElement || doc.webkitFullscreenElement);
export function enterFullscreen(lockLandscape = false): void {
  if (!fullscreenAvailable() || isFullscreen()) return; // asking where it is not allowed only logs errors
  try {
    const el = document.documentElement as any;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req) return;
    const p = req.call(el, { navigationUI: 'hide' });
    const then = () => {
      if (!lockLandscape) return;
      try { (screen.orientation as any)?.lock?.('landscape')?.catch?.(() => {}); } catch { /* unsupported */ }
    };
    if (p && typeof p.then === 'function') p.then(then).catch(() => {}); else then();
  } catch { /* refused by the sandbox: the game stays fully playable windowed */ }
}
export function exitFullscreen(): void {
  try {
    const exit = doc.exitFullscreen || doc.webkitExitFullscreen;
    const p = exit?.call(doc);
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch { /* ignore */ }
}
