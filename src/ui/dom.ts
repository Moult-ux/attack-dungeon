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
</defs></svg>`;
