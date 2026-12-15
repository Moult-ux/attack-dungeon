/**
 * Drawings of the shop, generated in code from the catalogue data (no image files): coins, the bag, Madame Chouette,
 * chests, tab icons, and one swatch per item (a mini canopy painted with the voile's palette, the two ribbons of a
 * sillage, an icon per power). Every SVG is built once, when the shop UI is created.
 * Same language as `../icons.ts`: chunky shapes, a dark round-joined ink outline, no pure black.
 */
import type { ChestTier } from '../../core/level';
import type { HDR, Hex, Item, SillageItem, VoileItem } from '../../core/catalogue';

const svg = (body: string, cls = '', vb = '0 0 64 64') =>
  `<svg class="cp-ico ${cls}" viewBox="${vb}" aria-hidden="true" focusable="false">${body}</svg>`;
const INK = 'var(--ink)';
const f1 = (n: number) => Math.round(n * 10) / 10;

/**
 * The same drawing without the `cp-ico` class: ui.css repaints every `.cp-ico` path dark brown inside gold buttons
 * (engraved glyphs), which would flatten these coloured pictures. Size them with `.cp-cico`.
 */
export const colored = (icon: string): string => icon.replace('class="cp-ico ', 'class="cp-cico ');

/** 0xrrggbb → '#rrggbb'. */
export const hex = (c: Hex): string => `#${c.toString(16).padStart(6, '0')}`;

/**
 * Linear HDR effect colour → a saturated display colour: the brightest channel is brought to 1 (what the bloom makes
 * of it on screen), then the colour is pushed away from grey so pale ribbons still read on a card.
 */
export function hdrCss(c: HDR, sat = 1.45): string {
  const m = Math.max(c[0], c[1], c[2], 1e-3);
  const r = c[0] / m, g = c[1] / m, b = c[2] / m;
  const mean = (r + g + b) / 3;
  const ch = (v: number) => Math.round(255 * Math.min(1, Math.max(0, mean + (v - mean) * sat)));
  return `rgb(${ch(r)},${ch(g)},${ch(b)})`;
}

// ---------------------------------------------------------------- small icons
/** A chunky gold coin with a star stamped in it. */
export const coinIcon = (cls = '') => svg(
  `<circle cx="32" cy="34" r="25" fill="#c86a00" stroke="${INK}" stroke-width="6"/>
   <circle cx="32" cy="30" r="25" fill="#ffc928" stroke="${INK}" stroke-width="6"/>
   <circle cx="32" cy="30" r="17.5" fill="#ffe166" stroke="#e08a00" stroke-width="3"/>
   <path d="M32 18.5 35.4 26.4 43.6 27 37.3 32.4 39.3 40.6 32 36.2 24.7 40.6 26.7 32.4 20.4 27 28.6 26.4Z" fill="#f0a000"/>
   <path d="M17 22Q21 12 31 10" fill="none" stroke="#fff8c8" stroke-width="4" stroke-linecap="round"/>`, `cp-coin ${cls}`);

/** The shopping pouch of the « Boutique » prompt. */
export const bagIcon = svg(
  `<path d="M22 17Q32 23 42 17L39 25Q53 33 52 46Q51 58 32 58Q13 58 12 46Q11 33 25 25Z" fill="#c9773a" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
   <path d="M22 26Q32 30 42 26" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
   <path d="M20 9Q26 14 32 12Q38 14 44 9" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
   <circle cx="32" cy="43" r="9" fill="#ffd53d" stroke="${INK}" stroke-width="4"/>
   <path d="M32 38V48" stroke="#b86a00" stroke-width="3" stroke-linecap="round"/>
   <path d="M18 38Q19 31 25 29" fill="none" stroke="#f1b07a" stroke-width="3.5" stroke-linecap="round"/>`, 'cp-bag');

export const closeIcon = svg(
  `<path d="M18 18 46 46M46 18 18 46" fill="none" stroke="${INK}" stroke-width="15" stroke-linecap="round"/>
   <path d="M18 18 46 46M46 18 18 46" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/>`);

export const checkIcon = svg(
  `<path d="M14 33 27 46 51 18" fill="none" stroke="${INK}" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"/>
   <path d="M14 33 27 46 51 18" fill="none" stroke="#7dffa0" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`, 'cp-check');

export const lockIcon = svg(
  `<path d="M21 30V22Q21 11 32 11Q43 11 43 22V30" fill="none" stroke="${INK}" stroke-width="12"/>
   <path d="M21 30V22Q21 11 32 11Q43 11 43 22V30" fill="none" stroke="#d8def8" stroke-width="5"/>
   <rect x="14" y="28" width="36" height="28" rx="7" fill="#ffd53d" stroke="${INK}" stroke-width="6"/>
   <circle cx="32" cy="41" r="4" fill="${INK}"/>`);

/** A treasure chest, coloured by tier (Carnet lines, win card). */
export function chestIcon(tier: ChestTier, cls = ''): string {
  const c = tier === 'royal'
    ? { body: '#2a3fa8', lid: '#3b55c8', band: '#ffd94a', lock: '#5cf2ff' }
    : tier === 'dore'
      ? { body: '#c8382c', lid: '#e5523f', band: '#ffd94a', lock: '#ffd94a' }
      : { body: '#b8824a', lid: '#d39a5c', band: '#7a5a46', lock: '#ffd94a' };
  return svg(
    `<path d="M9 30H55V54Q55 57 52 57H12Q9 57 9 54Z" fill="${c.body}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
     <path d="M9 30Q9 12 32 12Q55 12 55 30Z" fill="${c.lid}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
     <path d="M20 14V57M44 14V57" stroke="${c.band}" stroke-width="5"/>
     <path d="M9 30H55" stroke="${INK}" stroke-width="5"/>
     <rect x="26" y="26" width="12" height="14" rx="3" fill="${c.lock}" stroke="${INK}" stroke-width="4"/>
     <path d="M16 20Q22 15 30 15" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="3.5" stroke-linecap="round"/>`, `cp-chest ${cls}`);
}

// ---------------------------------------------------------------- Madame Chouette
/** The owl: plump, round glasses, red market scarf. Matches the 3D merchant of city/echoppe.ts. */
export const owlIcon = svg(
  `<path d="M14 18 20 4 27 13Q32 11 37 13L44 4 50 18Q58 28 56 42Q53 61 32 61Q11 61 8 42Q6 28 14 18Z" fill="#9a6a44" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
   <path d="M18 40Q20 58 32 58Q44 58 46 40Q40 34 32 36Q24 34 18 40Z" fill="#f4dcae"/>
   <path d="M22 45l3 3M30 47l2 3M38 45l-2 3M26 52l2 2M36 52l-2 2" stroke="#c99a68" stroke-width="2.5" stroke-linecap="round"/>
   <ellipse cx="32" cy="26" rx="21" ry="14" fill="#c99566"/>
   <circle cx="22.5" cy="25" r="9" fill="#fffdf3" stroke="#3a2a6a" stroke-width="3.5"/>
   <circle cx="41.5" cy="25" r="9" fill="#fffdf3" stroke="#3a2a6a" stroke-width="3.5"/>
   <path d="M31.5 24H32.5" stroke="#3a2a6a" stroke-width="3.5"/>
   <circle class="ow-eye" cx="23.5" cy="26" r="4" fill="#2a1f4a"/><circle class="ow-eye" cx="40.5" cy="26" r="4" fill="#2a1f4a"/>
   <circle cx="25" cy="24.5" r="1.4" fill="#fff"/><circle cx="42" cy="24.5" r="1.4" fill="#fff"/>
   <path d="M29 31 32 37 35 31Z" fill="#ffa323" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
   <path d="M12 39Q32 48 52 39L53 45Q32 54 11 45Z" fill="#e8463a" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/>
   <path d="M40 46 47 58 52 53 45 44Z" fill="#c9322c" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
   <path d="M18 44h3M26 46h3M35 46h3M43 44h3" stroke="#ffd94a" stroke-width="2.4" stroke-linecap="round"/>`, 'cp-owl');

// ---------------------------------------------------------------- tab icons
export const tabIcons = {
  voile: svg(
    `<path d="M4 34Q8 12 32 10Q56 12 60 34Q53 29 46 34Q39 28 32 34Q25 28 18 34Q11 29 4 34Z" fill="#ff7a5a" stroke="${INK}" stroke-width="5.5" stroke-linejoin="round"/>
     <path d="M18 34Q20 18 32 10Q44 18 46 34Q39 28 32 34Q25 28 18 34Z" fill="#ffd94a"/>
     <path d="M25 31Q27 18 32 10Q37 18 39 31Q36 29 32 34Q28 29 25 31Z" fill="#58b8ff"/>
     <path d="M4 34Q8 12 32 10Q56 12 60 34" fill="none" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
     <path d="M12 34 30 52M52 34 34 52" stroke="${INK}" stroke-width="2.5"/>
     <circle cx="32" cy="53" r="6" fill="#fff" stroke="${INK}" stroke-width="4"/>`),
  sillage: svg(
    `<path d="M58 14Q40 16 30 26Q20 36 4 34Q20 44 34 34Q44 26 58 26Z" fill="#7ff3ff" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
     <path d="M58 36Q42 38 32 46Q22 54 6 52Q22 62 36 54Q46 48 58 48Z" fill="#ffd94a" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
     <path d="M14 14 16 19 21 21 16 23 14 28 12 23 7 21 12 19Z" fill="#fff" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>`),
  pouvoir: svg(
    `<path d="M36 4 12 36H28L22 60 52 24H35Z" fill="#ffd94a" stroke="${INK}" stroke-width="5.5" stroke-linejoin="round"/>
     <path d="M33 12 20 31" stroke="#fff8c8" stroke-width="3.5" stroke-linecap="round"/>`),
  carnet: svg(
    `<path d="M10 10Q10 6 14 6H50Q54 6 54 10V54Q54 58 50 58H14Q10 58 10 54Z" fill="#c8382c" stroke="${INK}" stroke-width="5.5" stroke-linejoin="round"/>
     <path d="M17 6V58" stroke="${INK}" stroke-width="4"/>
     <rect x="24" y="15" width="23" height="14" rx="3" fill="#f6ead2" stroke="${INK}" stroke-width="3.5"/>
     <path d="M41 58V48L45 52 49 48V58" fill="#ffd94a" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
     <path d="M30 22h11" stroke="#c8382c" stroke-width="3" stroke-linecap="round"/>`),
};

// ---------------------------------------------------------------- item swatches (viewBox 0 0 120 90)
const VB = '0 0 120 90';

/** The shared procedural glider seen from behind the pilot: a wide arched canopy, 8 gores (index 0 = right tip). */
function voileArt(item: VoileItem, uid: string): string {
  const p = item.palette;
  const cx = 60, cy = 70, t0 = Math.PI + 0.2, t1 = Math.PI * 2 - 0.2;
  const at = (rx: number, ry: number, t: number) => `${f1(cx + rx * Math.cos(t))} ${f1(cy + ry * Math.sin(t))}`;
  const RX = 58, RY = 56, IX = 52, IY = 29;
  const arc = (a: number, b: number, rx: number, ry: number) => `A${rx} ${ry} 0 0 ${b > a ? 1 : 0} ${at(rx, ry, b)}`;
  const T = (i: number) => t1 - (t1 - t0) * (i / 8); // gore i spans T(i)…T(i+1), right to left
  // Silhouette: leading edge left→right, then the trailing edge back (gently scalloped between the ribs).
  let trail = '';
  for (let i = 0; i < 8; i++) {
    const a = T(i), b = T(i + 1), m = (a + b) / 2;
    trail += `${i ? '' : `L${at(IX, IY, a)} `}Q${at(IX + 1.5, IY + 3.5, m)} ${at(IX, IY, b)} `;
  }
  const sil = `M${at(RX, RY, t0)} ${arc(t0, t1, RX, RY)} ${trail}Z`;
  let gores = '';
  for (let i = 0; i < 8; i++) {
    const a = T(i), b = T(i + 1), m = (a + b) / 2;
    gores += `<path d="M${at(RX, RY, a)} ${arc(a, b, RX, RY)} L${at(IX, IY, b)} Q${at(IX + 1.5, IY + 3.5, m)} ${at(IX, IY, a)}Z" fill="${hex(p.gores[i])}"/>`;
  }
  // Shade toward the trailing edge (the cloth curls under), light along the leading edge.
  const shade = `M${at(IX + 2, IY + 10, t0)} A${IX + 2} ${IY + 10} 0 0 1 ${at(IX + 2, IY + 10, t1)} L${at(IX, IY, t1)} A${IX} ${IY} 0 0 0 ${at(IX, IY, t0)}Z`;
  let ribs = '';
  for (let i = 1; i < 8; i++) ribs += `M${at(RX - 1, RY - 1, T(i))} L${at(IX, IY, T(i))} `;
  const band = `M${at(RX, RY, t0)} ${arc(t0, t1, RX, RY)} L${at(RX - 2.5, RY - 8, t1)} A${RX - 2.5} ${RY - 8} 0 0 0 ${at(RX - 2.5, RY - 8, t0)}Z`;
  const lines = [T(0.6), T(2.5), T(5.5), T(7.4)].map((t) => `M${at(IX, IY, t)} L${t < (t0 + t1) / 2 ? 54 : 66} 84`).join(' ');
  const glow = p.glow ? `<ellipse cx="60" cy="34" rx="58" ry="22" fill="${hdrCss(p.glow.color, 1.2)}" opacity=".6" filter="url(#${uid}b)"/>` : '';
  const filt = p.glow ? `<defs><filter id="${uid}b" x="-30%" y="-50%" width="160%" height="200%"><feGaussianBlur stdDeviation="6"/></filter></defs>` : '';
  const capR = 4.6;
  const cap = (t: number) => `<circle cx="${f1(cx + (RX - 2) * Math.cos(t))}" cy="${f1(cy + (RY - 14) * Math.sin(t) + 1)}" r="${capR}" fill="${hex(p.caps)}" stroke="${INK}" stroke-width="2.5"/>`;
  return svg(
    `${filt}${glow}
     <path d="${lines}" stroke="${hex(p.frame)}" stroke-width="1.3" opacity=".85"/>
     <path d="${sil}" fill="${INK}" stroke="${INK}" stroke-width="6.5" stroke-linejoin="round"/>
     ${gores}
     <path d="${shade}" fill="rgba(30,15,70,.22)"/>
     <path d="${band}" fill="${hex(p.band)}"/>
     <path d="${ribs}" stroke="${hex(p.frame)}" stroke-width="2" stroke-linecap="round" opacity=".9"/>
     <path d="M${at(RX - 1, RY - 1, (t0 + t1) / 2)} L${at(IX, IY, (t0 + t1) / 2)}" stroke="${hex(p.keel)}" stroke-width="3.2" stroke-linecap="round"/>
     <path d="M${at(RX - 9, RY - 11, t0 + 0.38)} A${RX - 9} ${RY - 11} 0 0 1 ${at(RX - 9, RY - 11, t0 + 0.95)}" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="2.6" stroke-linecap="round"/>
     ${cap(t0)}${cap(t1)}
     <rect x="50" y="81" width="20" height="6" rx="3" fill="${hex(p.keel)}" stroke="${INK}" stroke-width="2.5"/>`,
    'cp-swatch', VB);
}

/** Deterministic pseudo-random in [0, 1) (no Math.random: the same drawing every time). */
const rnd = (i: number) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** The two wing-tip ribbons, head (right) → tail (left), with the sparkles they shed. */
function sillageArt(item: SillageItem, uid: string): string {
  const s = item.style;
  const head = hdrCss(s.head), tail = hdrCss(s.tail);
  const len = Math.min(1.25, 0.62 + 0.36 * s.length);
  const W = 6.2 * Math.min(1.35, s.width);
  const grad = s.rainbow
    ? `<linearGradient id="${uid}g" x1="1" y1="0" x2="0" y2="0">${['#ff4a4a', '#ff9d2a', '#ffe14a', '#5ee36a', '#3fb6ff', '#8a6bff', '#d65cff'].map((c, i) => `<stop offset="${f1(i / 6)}" stop-color="${c}" stop-opacity="${f1(1 - i * 0.1)}"/>`).join('')}</linearGradient>`
    : `<linearGradient id="${uid}g" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="${head}"/><stop offset=".55" stop-color="${tail}" stop-opacity="${f1(0.85 * s.opacity)}"/><stop offset="1" stop-color="${tail}" stop-opacity="0"/></linearGradient>`;
  const ribbon = (y0: number, phase: number) => {
    const N = 18, x0 = 100, x1 = x0 - 92 * len;
    const top: string[] = [], bot: string[] = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const x = x0 + (x1 - x0) * u;
      const y = y0 + Math.sin(u * 5.2 + phase) * 7 * u + u * 6;
      const dy = Math.cos(u * 5.2 + phase) * 7 * 5.2 * u / (92 * len) + 6 / (92 * len);
      const nl = Math.hypot(1, dy), nx = -dy / nl, ny = -1 / nl;
      const w = W * (1 - 0.82 * u) + 0.7;
      top.push(`${f1(x + nx * w)} ${f1(y + ny * w)}`);
      bot.push(`${f1(x - nx * w)} ${f1(y - ny * w)}`);
    }
    return `M${top.join(' L')} L${bot.reverse().join(' L')}Z`;
  };
  const r1 = ribbon(28, 0.2), r2 = ribbon(58, 1.4);
  let bits = '';
  if (s.sparkle) {
    const sp = s.sparkle, n = Math.min(14, Math.round(sp.rate * 0.6) + 3);
    const petals = item.key === 'petales';
    for (let i = 0; i < n; i++) {
      const u = 0.12 + 0.85 * rnd(i + 1);
      const x = 100 - 92 * len * u, y = (i % 2 ? 58 : 28) + u * 10 + (rnd(i + 7) - 0.3) * 22 * u * sp.spread;
      const col = sp.alt && i % 3 === 2 ? hdrCss(sp.alt) : hdrCss(sp.color);
      const k = (1 - u * 0.5) * (petals ? 1.2 : 1);
      if (petals) bits += `<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="${f1(3.6 * k)}" ry="${f1(2 * k)}" transform="rotate(${Math.round(rnd(i + 3) * 180)} ${f1(x)} ${f1(y)})" fill="${col}" stroke="${INK}" stroke-width="1"/>`;
      else bits += `<path d="M${f1(x)} ${f1(y - 4.5 * k)}L${f1(x + 1.3 * k)} ${f1(y - 1.3 * k)} ${f1(x + 4.5 * k)} ${f1(y)} ${f1(x + 1.3 * k)} ${f1(y + 1.3 * k)} ${f1(x)} ${f1(y + 4.5 * k)} ${f1(x - 1.3 * k)} ${f1(y + 1.3 * k)} ${f1(x - 4.5 * k)} ${f1(y)} ${f1(x - 1.3 * k)} ${f1(y - 1.3 * k)}Z" fill="${col}"/>`;
    }
  }
  const tip = (y: number) => `<circle cx="102" cy="${y}" r="5" fill="#fff" stroke="${INK}" stroke-width="3"/>`;
  return svg(
    `<defs>${grad}<filter id="${uid}b" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="3"/></filter></defs>
     <path d="${r1}" fill="url(#${uid}g)" filter="url(#${uid}b)" opacity=".8"/>
     <path d="${r2}" fill="url(#${uid}g)" filter="url(#${uid}b)" opacity=".8"/>
     <path d="${r1}" fill="url(#${uid}g)"/>
     <path d="${r2}" fill="url(#${uid}g)"/>
     ${bits}
     <path d="M108 20Q112 43 108 66" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>
     <path d="M108 20Q112 43 108 66" fill="none" stroke="#f6ead2" stroke-width="2.5" stroke-linecap="round"/>
     ${tip(28)}${tip(58)}`,
    'cp-swatch', VB);
}

/** Powers and the fireworks: one bold icon each, centred in the swatch box. */
const POWER_ART: Record<string, string> = {
  boussole:
    `<circle cx="60" cy="47" r="32" fill="#c98a2a" stroke="${INK}" stroke-width="6"/>
     <circle cx="60" cy="44" r="32" fill="#ffd53d" stroke="${INK}" stroke-width="6"/>
     <circle cx="60" cy="44" r="24" fill="#fff8e4" stroke="#d99a20" stroke-width="3"/>
     <path d="M60 22V26M60 62V66M38 44H42M78 44H82" stroke="#b07a2a" stroke-width="3" stroke-linecap="round"/>
     <path d="M60 44 74 26 64 47Z" fill="#ef4b3c" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
     <path d="M60 44 46 62 56 41Z" fill="#9fb2d8" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
     <circle cx="60" cy="44" r="4" fill="${INK}"/>
     <path d="M92 10 94 16 100 18 94 20 92 26 90 20 84 18 90 16Z" fill="#fff"/>
     <path d="M98 30h12M100 36h6" stroke="#ffd94a" stroke-width="3" stroke-linecap="round"/>`,
  bottes:
    `<path d="M10 40H30M4 52H26M14 64H32" stroke="#bff7ff" stroke-width="5" stroke-linecap="round"/>
     <path d="M48 12H74V50Q90 52 96 62Q98 74 86 74H44Q38 74 40 64L46 50Z" fill="#3fa3d8" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
     <path d="M46 12H76V22H46Z" fill="#ffd94a" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
     <path d="M40 66H97" stroke="${INK}" stroke-width="5"/>
     <path d="M74 30Q94 18 108 22Q100 30 92 31Q102 34 106 40Q92 42 76 40Z" fill="#fff" stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"/>
     <path d="M54 30Q56 42 52 50" fill="none" stroke="#8fd6ff" stroke-width="3.5" stroke-linecap="round"/>`,
  plume:
    `<path d="M18 74Q20 62 34 62Q36 52 50 54Q60 46 72 54Q86 52 88 64Q102 64 102 74Z" fill="#fff" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
     <path d="M88 8Q58 12 46 40Q40 54 44 64Q56 62 68 50Q90 30 88 8Z" fill="#cfe9ff" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
     <path d="M86 12Q64 34 40 74" fill="none" stroke="${INK}" stroke-width="4.5" stroke-linecap="round"/>
     <path d="M86 12Q64 34 42 70" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>
     <path d="M74 24 64 26M70 34 58 36M64 44 52 46" stroke="#8ec4f0" stroke-width="2.5" stroke-linecap="round"/>`,
  'double-saut':
    `<path d="M24 74Q26 64 38 66Q42 58 52 62Q60 56 66 64Q78 62 78 74Z" fill="#fff" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
     <path d="M60 46 80 26 100 46H88V58H72V46Z" fill="#7be36f" stroke="${INK}" stroke-width="5.5" stroke-linejoin="round"/>
     <path d="M60 22 80 2 100 22H88V32H72V22Z" fill="#ffd94a" stroke="${INK}" stroke-width="5.5" stroke-linejoin="round" transform="translate(0 4)"/>
     <path d="M22 30 24 36 30 38 24 40 22 46 20 40 14 38 20 36Z" fill="#fff"/>`,
  feu:
    `<path d="M30 16 33 26 43 28 33 31 30 41 27 31 17 28 27 26Z" fill="#ff58d0"/>
     <path d="M94 12 96 19 103 21 96 23 94 30 92 23 85 21 92 19Z" fill="#58ecff"/>
     <circle cx="60" cy="26" r="17" fill="none" stroke="#ffd94a" stroke-width="3.5" stroke-dasharray="3 6" stroke-linecap="round"/>
     <path d="M52 84 60 50 68 84" fill="none" stroke="${INK}" stroke-width="3"/>
     <path d="M52 62Q60 36 68 62V74H52Z" fill="#ef4b3c" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
     <path d="M52 66H68" stroke="#fff" stroke-width="4"/>
     <path d="M60 40Q64 46 60 52Q56 46 60 40Z" fill="#ffd94a" stroke="${INK}" stroke-width="2.5"/>
     <path d="M54 76Q60 92 66 76" fill="#ffb21f" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`,
};

/** Grey silhouette of an item that is still hidden in a royal chest. */
function mysteryArt(item: Item): string {
  const shape = item.kind === 'voile'
    ? `<path d="M6 54Q12 14 60 12Q108 14 114 54Q104 46 92 54Q80 44 68 54Q60 46 52 54Q40 44 28 54Q16 46 6 54Z" fill="#2b2870" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`
    : `<path d="M110 22Q76 22 60 36Q42 52 10 48Q40 64 66 50Q84 40 110 40Z" fill="#2b2870" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`;
  return svg(
    `${shape}
     <text x="60" y="${item.kind === 'voile' ? 50 : 47}" text-anchor="middle" font-size="34" font-weight="900" fill="#8f8be0" stroke="${INK}" stroke-width="5" paint-order="stroke">?</text>
     <g transform="translate(78 54) scale(.5)">${chestIcon('royal').replace(/^<svg[^>]*>|<\/svg>$/g, '')}</g>`,
    'cp-swatch cp-mystery', VB);
}

let uidCounter = 0;
/** The big picture of a card. `hidden` = a chest exclusive not found yet. */
export function swatch(item: Item, hidden = false): string {
  if (hidden) return mysteryArt(item);
  const uid = `cpsw${++uidCounter}`;
  if (item.kind === 'voile') return voileArt(item, uid);
  if (item.kind === 'sillage') return sillageArt(item, uid);
  return svg(POWER_ART[item.key] ?? '', 'cp-swatch', VB);
}

/** A few colours of an item (confetti of the purchase, card glow). */
export function itemColors(item: Item): string[] {
  if (item.kind === 'voile') { const g = item.palette.gores; return [hex(g[0]), hex(g[1]), hex(g[2]), hex(g[3]), hex(item.palette.band)]; }
  if (item.kind === 'sillage') {
    const s = item.style;
    if (s.rainbow) return ['#ff4a4a', '#ffe14a', '#5ee36a', '#3fb6ff', '#d65cff'];
    const c = [hdrCss(s.head), hdrCss(s.tail), '#ffffff'];
    if (s.sparkle) c.push(hdrCss(s.sparkle.color), s.sparkle.alt ? hdrCss(s.sparkle.alt) : '#ffd94a');
    return c;
  }
  if (item.kind === 'pouvoir') return ['#ffd94a', '#7be36f', '#58b8ff', '#ffffff', '#ff7a5a'];
  return ['#ff58d0', '#58ecff', '#ffd94a', '#7be36f', '#ffffff'];
}
