/** Tiny DOM helpers — the UI is plain DOM + CSS, no framework. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

/** A <button> that never keeps keyboard focus after a pointer click (Space must stay "jump"). */
export function button(cls: string, html: string, onClick: (e: MouseEvent) => void, label?: string): HTMLButtonElement {
  const b = h('button', cls, html);
  b.type = 'button';
  if (label) b.setAttribute('aria-label', label);
  b.addEventListener('click', (e) => {
    onClick(e);
    if (e.detail !== 0) b.blur(); // detail 0 = keyboard activation: keep focus for keyboard users
  });
  return b;
}

/** m:ss (or m:ss.d with tenths). */
export function formatTime(seconds: number, tenths = false): string {
  const t = Math.max(0, seconds);
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const base = `${m}:${s < 10 ? '0' : ''}${s}`;
  return tenths ? `${base},${Math.floor((t * 10) % 10)}` : base;
}

/**
 * Display lettering as SVG text: a thick round-joined outline, an extruded shadow and a gradient fill.
 * `textLength` pins the width, so the layout is identical whatever system font the device ends up with.
 */
export function displayText(text: string, opts: { size?: number; width?: number; fill?: string; cls?: string } = {}): string {
  const size = opts.size ?? 100;
  const width = opts.width ?? Math.round(text.length * size * 0.7);
  const pad = Math.round(size * 0.22);
  const W = width + pad * 2, H = Math.round(size * 1.34);
  const y = Math.round(size * 0.98);
  const t = (cls: string, extra = '') =>
    `<text class="${cls}" x="${pad}" y="${y}" font-size="${size}" textLength="${width}" lengthAdjust="spacingAndGlyphs"${extra}>${text}</text>`;
  return `<svg class="cp-display ${opts.cls ?? ''}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${text}">
    ${t('cp-d-ext', ` transform="translate(0 ${Math.round(size * 0.075)})" stroke-width="${Math.round(size * 0.17)}"`)}
    ${t('cp-d-out', ` stroke-width="${Math.round(size * 0.17)}"`)}
    ${t('cp-d-fill', ` fill="${opts.fill ?? 'url(#cp-gold)'}"`)}
  </svg>`;
}

/** Shared SVG gradients, injected once. */
export const SVG_DEFS = `<svg class="cp-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>
  <linearGradient id="cp-gold" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fffbd6"/><stop offset=".46" stop-color="#ffe35a"/><stop offset=".5" stop-color="#ffc928"/><stop offset="1" stop-color="#ff8f1f"/>
  </linearGradient>
  <linearGradient id="cp-white" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#f2f9ff"/><stop offset="1" stop-color="#bfe0ff"/>
  </linearGradient>
  <linearGradient id="cp-cyan" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#f0ffff"/><stop offset=".5" stop-color="#7ff3ff"/><stop offset="1" stop-color="#2bb7f0"/>
  </linearGradient>
  <linearGradient id="cz-mint" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#e2ffe6"/><stop offset=".48" stop-color="#8cf0a0"/><stop offset=".52" stop-color="#5fdc7e"/><stop offset="1" stop-color="#22a85a"/>
  </linearGradient>
  <linearGradient id="cz-red" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fff0d8"/><stop offset=".46" stop-color="#ffa060"/><stop offset=".5" stop-color="#ff7a45"/><stop offset="1" stop-color="#e8343a"/>
  </linearGradient>
  <linearGradient id="cz-dawn" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fffbe8"/><stop offset=".46" stop-color="#ffd0a8"/><stop offset=".5" stop-color="#ffb08a"/><stop offset="1" stop-color="#ff6fa0"/>
  </linearGradient>
  <linearGradient id="cz-lilac" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#efe6ff"/><stop offset="1" stop-color="#c3aaff"/>
  </linearGradient>
  <linearGradient id="cz-heart" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ff9aae"/><stop offset=".55" stop-color="#ff4766"/><stop offset="1" stop-color="#d81e4a"/>
  </linearGradient>
  <linearGradient id="cz-steel" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#d6e4f5"/><stop offset="1" stop-color="#8ea6c8"/>
  </linearGradient>
  <linearGradient id="cz-skin" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffe2c4"/><stop offset="1" stop-color="#f2aa78"/>
  </linearGradient>
  <radialGradient id="cz-orb" cx=".4" cy=".35" r=".7">
    <stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="#8ff8ff"/><stop offset=".75" stop-color="#2fc4f0"/><stop offset="1" stop-color="#c04ae0"/>
  </radialGradient>
  <radialGradient id="cz-moon" cx=".4" cy=".35" r=".75">
    <stop offset="0" stop-color="#fffef0"/><stop offset=".6" stop-color="#fff0a8"/><stop offset="1" stop-color="#ffd25a"/>
  </radialGradient>
  <radialGradient id="cz-sun" cx=".4" cy=".35" r=".75">
    <stop offset="0" stop-color="#fffbe0"/><stop offset=".6" stop-color="#ffd24a"/><stop offset="1" stop-color="#ff8a3c"/>
  </radialGradient>
</defs></svg>`;
