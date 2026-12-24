/**
 * INSTALLABLE APP (PWA) — registers the service worker written by tools/vite-pwa.mjs.
 *
 * Only in a production build served as a normal page: not on the dev server, not in the claude.ai artifact
 * (VITE_PACK_GLB build, sandboxed iframe), and never when framed.
 *
 * Updates: the browser downloads a new version in the background while we play; it waits, and the NEXT launch
 * switches to it (one quick reload at boot, before the game shows). Never a reload in the middle of a game.
 * Installed app: asks the browser to keep its storage (cache + save) out of automatic clean-ups.
 */
export function setupPwa(): void {
  if (!import.meta.env.PROD || import.meta.env.VITE_PACK_GLB === '1') return;
  if (!('serviceWorker' in navigator)) return;
  try { if (window.top !== window.self) return; } catch { return; }

  const sw = navigator.serviceWorker;
  let applying = false;
  sw.addEventListener('controllerchange', () => { if (applying) location.reload(); });

  sw.register('./sw.js').then((reg) => {
    // An update downloaded during an earlier visit: switch now, while the page is still loading.
    if (reg.waiting && sw.controller) { applying = true; reg.waiting.postMessage('skip-waiting'); }
    // Look for a new version (it will apply at the next launch): once the game has started, and when coming back to the
    // app after a while. Chrome's own check never came during a game (none seen in 48 s).
    const look = () => { reg.update().catch(() => { /* offline */ }); };
    setTimeout(look, 4000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') look(); });
  }).catch(() => { /* no service worker: the game still runs online */ });

  const installed = matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches
    || (navigator as any).standalone === true;
  if (installed) navigator.storage?.persist?.().catch(() => {});
}
