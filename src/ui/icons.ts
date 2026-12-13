/**
 * Inline SVG icons (no external files, no fonts). Everything is drawn on a 64×64 grid.
 * `ink` icons carry their own dark outline so they stay readable over the bright scene.
 */
const svg = (body: string, cls = '', vb = '0 0 64 64') =>
  `<svg class="cp-ico ${cls}" viewBox="${vb}" aria-hidden="true" focusable="false">${body}</svg>`;

/** Outlined white glyph: dark round-joined stroke under a white fill. */
const ink = (d: string, extra = '') =>
  `<g fill="#fff" stroke="var(--ink)" stroke-width="7" stroke-linejoin="round" stroke-linecap="round" paint-order="stroke">${d}</g>${extra}`;

/** The crystal: cyan faceted gem with a magenta heart (matches the 3D crystals). */
export const gem = (cls = '') => svg(
  `<path d="M32 3 53 24 32 61 11 24Z" fill="#1b1946" stroke="var(--ink)" stroke-width="7" stroke-linejoin="round"/>
   <path d="M32 3 11 24 24 27Z" fill="#d4fdff"/>
   <path d="M32 3 24 27 40 27Z" fill="#8df4ff"/>
   <path d="M32 3 40 27 53 24Z" fill="#46d8ff"/>
   <path d="M11 24 24 27 32 61Z" fill="#62e6ff"/>
   <path d="M24 27 40 27 32 61Z" fill="#35c4f8"/>
   <path d="M40 27 53 24 32 61Z" fill="#1f98e6"/>
   <path d="M32 17 38.5 28 32 45 25.5 28Z" fill="#ff58d0" opacity=".82"/>
   <path d="M32 21 35.5 28 32 38 28.5 28Z" fill="#ffd0f4" opacity=".9"/>
   <path d="M19.5 12.5 21 17 25.5 18.5 21 20 19.5 24.5 18 20 13.5 18.5 18 17Z" fill="#fff"/>`, `cp-gem ${cls}`);

export const pauseIcon = svg(ink(`<rect x="15" y="12" width="12" height="40" rx="4"/><rect x="37" y="12" width="12" height="40" rx="4"/>`));
export const playIcon = svg(ink(`<path d="M20 11 52 32 20 53Z"/>`));
export const clockIcon = svg(
  `<circle cx="32" cy="34" r="22" fill="#fff" stroke="var(--ink)" stroke-width="7"/>
   <path d="M32 21V35L41 40" fill="none" stroke="var(--ink)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
   <path d="M25 5H39" stroke="var(--ink)" stroke-width="7" stroke-linecap="round"/>`);
export const soundOnIcon = svg(ink(`<path d="M8 24H19L33 12V52L19 40H8Z"/>`,
  `<path d="M42 23Q48 32 42 41M49 15Q60 32 49 49" fill="none" stroke="var(--ink)" stroke-width="11" stroke-linecap="round"/>
   <path d="M42 23Q48 32 42 41M49 15Q60 32 49 49" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>`));
export const soundOffIcon = svg(ink(`<path d="M8 24H19L33 12V52L19 40H8Z"/>`,
  `<path d="M42 24 56 40M56 24 42 40" fill="none" stroke="var(--ink)" stroke-width="11" stroke-linecap="round"/>
   <path d="M42 24 56 40M56 24 42 40" fill="none" stroke="#ff8f8f" stroke-width="5" stroke-linecap="round"/>`));
export const fullscreenIcon = svg(
  `<path d="M10 24V10H24M40 10H54V24M54 40V54H40M24 54H10V40" fill="none" stroke="var(--ink)" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
   <path d="M10 24V10H24M40 10H54V24M54 40V54H40M24 54H10V40" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`);
export const restartIcon = svg(
  `<path d="M50 32A18 18 0 1 1 43 17.6" fill="none" stroke="var(--ink)" stroke-width="12" stroke-linecap="round"/>
   <path d="M50 32A18 18 0 1 1 43 17.6" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/>
   ${ink(`<path d="M38 8 52 14 44 27Z"/>`)}`);

/** Jump: a bold arrow leaving the ground. */
export const jumpIcon = svg(ink(`<path d="M32 6 54 30H41V44H23V30H10Z"/><rect x="18" y="51" width="28" height="7" rx="3.5"/>`), 'cp-ico-jump');
/** Glide: a scalloped delta wing with its pilot. */
export const glideIcon = svg(ink(
  `<path d="M32 7 61 31Q52 26 46 33Q39 26 32 33Q25 26 18 33Q12 26 3 31Z"/><circle cx="32" cy="50" r="6"/>`,
  `<path d="M24 31 32 46 40 31" fill="none" stroke="var(--ink)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`), 'cp-ico-glide');

export const mouseIcon = svg(
  `<rect x="17" y="6" width="30" height="52" rx="15" fill="#fff" stroke="var(--ink)" stroke-width="6"/>
   <path d="M32 14V26" stroke="var(--ink)" stroke-width="6" stroke-linecap="round"/>`);
/** A thumb-stick seen from above, with a direction nub. */
export const stickIcon = (letter = '') => svg(
  `<circle cx="32" cy="32" r="25" fill="rgba(255,255,255,.35)" stroke="var(--ink)" stroke-width="6"/>
   <circle cx="32" cy="32" r="14" fill="#fff" stroke="var(--ink)" stroke-width="5"/>
   ${letter ? `<text x="32" y="39" text-anchor="middle" font-size="19" font-weight="900" fill="var(--ink)">${letter}</text>` : ''}`);
export const padButtonIcon = (letter: string, color = '#6fe06a') => svg(
  `<circle cx="32" cy="32" r="25" fill="${color}" stroke="var(--ink)" stroke-width="6"/>
   <text x="32" y="43" text-anchor="middle" font-size="32" font-weight="900" fill="var(--ink)">${letter}</text>`);
/** A finger sliding sideways. */
export const swipeIcon = svg(
  `<path d="M8 20H56M8 20 17 11M8 20 17 29M56 20 47 11M56 20 47 29" fill="none" stroke="var(--ink)" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
   <path d="M8 20H56M8 20 17 11M8 20 17 29M56 20 47 11M56 20 47 29" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
   <circle cx="32" cy="46" r="11" fill="#fff" stroke="var(--ink)" stroke-width="6"/>`);
export const rotateIcon = svg(
  `<rect x="22" y="14" width="20" height="36" rx="5" fill="#fff" stroke="var(--ink)" stroke-width="6" transform="rotate(-28 32 32)"/>
   <path d="M6 40Q6 56 24 58M24 58 17 51M24 58 16 62" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
   <path d="M58 24Q58 8 40 6M40 6 47 13M40 6 48 2" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`);
export const updraftIcon = svg(
  `<path d="M16 56Q6 40 16 28Q26 16 16 6M32 58Q22 42 32 30Q42 18 32 6M48 56Q38 40 48 28Q58 16 48 6" fill="none" stroke="var(--ink)" stroke-width="11" stroke-linecap="round"/>
   <path d="M16 56Q6 40 16 28Q26 16 16 6M32 58Q22 42 32 30Q42 18 32 6M48 56Q38 40 48 28Q58 16 48 6" fill="none" stroke="#7ff7e4" stroke-width="5" stroke-linecap="round"/>`);
export const starIcon = svg(`<path d="M32 4 39 24 60 25 43 38 49 58 32 46 15 58 21 38 4 25 25 24Z" fill="#ffd94a" stroke="var(--ink)" stroke-width="6" stroke-linejoin="round"/>`);
/** Four-point sparkle. */
export const sparkle = (cls = '') => svg(`<path d="M32 2 38 26 62 32 38 38 32 62 26 38 2 32 26 26Z" fill="#fff"/>`, `cp-sparkle ${cls}`);
