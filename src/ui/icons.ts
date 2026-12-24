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
/** Flight of a hero with wings: a pair of bat wings, no glider. */
export const wingsIcon = svg(ink(
  `<path d="M32 24 36 18Q46 8 61 12Q55 20 57 31Q51 28 47 36Q42 32 38 41Q35 38 32 46Q29 38 26 41Q22 32 17 36Q13 28 7 31Q9 20 3 12Q18 8 28 18Z"/>`), 'cp-ico-glide');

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

// ---------------------------------------------------------------- « La Nuit des Zombies »
// Coloured icons (gradients from SVG_DEFS in dom.ts). They carry the class `cp-zico` instead of `cp-ico`, so the
// gold buttons' "engraved glyph" rule never repaints them.
const zsvg = (body: string, cls = '') =>
  `<svg class="cp-zico ${cls}" viewBox="0 0 64 64" aria-hidden="true" focusable="false">${body}</svg>`;
/** Ink outline under any shape: draw the same shape twice, the first one fat and dark. */
const OL = 'stroke="var(--ink)" stroke-linejoin="round" stroke-linecap="round" paint-order="stroke"';

/** A heart. `.off` (CSS) turns it into an empty socket. */
export const heartIcon = zsvg(
  `<path class="cz-hb" d="M32 57C11 43 5 31 5 21.5 5 12.5 11.5 6 19.5 6 25 6 29.2 9 32 13.6 34.8 9 39 6 44.5 6 52.5 6 59 12.5 59 21.5 59 31 53 43 32 57Z" fill="url(#cz-heart)" stroke-width="6.5" ${OL}/>
   <path class="cz-hh" d="M14 18.5Q15 11.5 21.5 11.2" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".85"/>`, 'cz-heart-ico');

/** A blocky zombie head: mint skin, glowing eyes, stitched grin (cartoon, not scary). */
export const zombieIcon = zsvg(
  `<rect x="9" y="9" width="46" height="46" rx="9" fill="url(#cz-mint)" stroke-width="6" ${OL}/>
   <path d="M9 22V18Q9 9 18 9H46Q55 9 55 18V20L47 16 40 21 31 15 22 21 15 17Z" fill="#3c7a52" stroke="var(--ink)" stroke-width="2.5" stroke-linejoin="round"/>
   <rect x="16" y="27" width="11" height="9" rx="2" fill="#f6ff8a" stroke="var(--ink)" stroke-width="3"/>
   <rect x="37" y="28" width="11" height="7" rx="2" fill="#f6ff8a" stroke="var(--ink)" stroke-width="3"/>
   <path d="M20 45H44M25 42V48M32 42V48M39 42V48" fill="none" stroke="var(--ink)" stroke-width="3" stroke-linecap="round"/>`, 'cz-zombie-ico');

/** The moon of the zombie night. */
export const moonIcon = zsvg(
  `<circle cx="32" cy="32" r="25" fill="url(#cz-moon)" stroke-width="6" ${OL}/>
   <circle cx="24" cy="25" r="5.5" fill="#f0cf6a"/><circle cx="40" cy="38" r="7" fill="#f0cf6a"/><circle cx="38" cy="20" r="3" fill="#f0cf6a"/><circle cx="22" cy="41" r="3.2" fill="#f0cf6a"/>`, 'cz-moon-ico');

/** The rising sun (dawn). */
export const sunIcon = zsvg(
  `<g stroke="var(--ink)" stroke-width="10" stroke-linecap="round"><path d="M32 4V12M32 52V60M4 32H12M52 32H60M12 12 17.5 17.5M46.5 46.5 52 52M12 52 17.5 46.5M46.5 17.5 52 12"/></g>
   <g stroke="#ffd24a" stroke-width="4.5" stroke-linecap="round"><path d="M32 4V12M32 52V60M4 32H12M52 32H60M12 12 17.5 17.5M46.5 46.5 52 52M12 52 17.5 46.5M46.5 17.5 52 12"/></g>
   <circle cx="32" cy="32" r="15" fill="url(#cz-sun)" stroke-width="6" ${OL}/>`, 'cz-sun-ico');

/** An hourglass (calm before the next wave). */
export const hourglassIcon = zsvg(
  `<path d="M16 6H48M16 58H48" stroke="var(--ink)" stroke-width="9" stroke-linecap="round"/>
   <path d="M19 8H45Q45 24 34 32Q45 40 45 56H19Q19 40 30 32Q19 24 19 8Z" fill="#dff3ff" stroke-width="6" ${OL}/>
   <path d="M24 16H40Q38 24 32 28Q26 24 24 16ZM22 53Q24 44 32 40Q40 44 42 53Z" fill="#ffd24a"/>
   <path d="M16 6H48M16 58H48" stroke="#c98a4a" stroke-width="4" stroke-linecap="round"/>`, 'cz-hourglass-ico');

/** A globe with a little orbit (change world). */
export const worldIcon = svg(ink(`<circle cx="32" cy="32" r="22"/>`,
  `<path d="M12 28Q32 36 52 28M14 42Q32 48 50 42M32 10Q20 32 32 54M32 10Q44 32 32 54" fill="none" stroke="var(--ink)" stroke-width="3.5" stroke-linecap="round"/>`));

const wood = '#b8733a';
/** Weapon icons, keyed like `WeaponKey`. Drawn big and chunky so they read at 1.5 em. */
export const weaponIcons: Record<string, string> = {
  poings: zsvg(
    `<path d="M14 24Q14 16 21 16H44Q52 16 52 25V40Q52 54 38 54H27Q14 54 14 41Z" fill="url(#cz-skin)" stroke-width="6" ${OL}/>
     <path d="M23 17V29M32 16V29M41 17V29" fill="none" stroke="var(--ink)" stroke-width="3.5" stroke-linecap="round"/>
     <path d="M14 33Q22 30 30 34Q34 37 31 42Q24 44 15 42" fill="url(#cz-skin)" stroke="var(--ink)" stroke-width="3.5" stroke-linejoin="round"/>
     <path d="M41 46Q47 45 48 39" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".7"/>`, 'cz-w-poings'),
  epee: zsvg(
    `<g transform="rotate(45 32 32)">
       <path d="M32 2 38.5 10V40H25.5V10Z" fill="url(#cz-steel)" stroke-width="6" ${OL}/>
       <path d="M32 9V37" stroke="#fff" stroke-width="2.6" stroke-linecap="round" opacity=".9"/>
       <rect x="28.5" y="44" width="7" height="12" rx="2" fill="${wood}" stroke-width="5.5" ${OL}/>
       <rect x="16" y="38.5" width="32" height="7.5" rx="3.75" fill="url(#cp-gold)" stroke-width="5.5" ${OL}/>
       <circle cx="32" cy="58.5" r="4.5" fill="url(#cp-gold)" stroke-width="5" ${OL}/>
     </g>`, 'cz-w-epee'),
  hache: zsvg(
    `<g transform="rotate(28 32 32)">
       <rect x="28.5" y="10" width="7" height="51" rx="3.5" fill="${wood}" stroke-width="6" ${OL}/>
       <path d="M35 8Q55 3 59 21Q57 39 35 34Z" fill="url(#cz-steel)" stroke-width="6" ${OL}/>
       <path d="M29 12 17 15Q15 21 17 27L29 29Z" fill="url(#cz-steel)" stroke-width="5" ${OL}/>
       <path d="M53 12Q57 21 54 30" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" opacity=".9"/>
     </g>`, 'cz-w-hache'),
  arbalete: zsvg(
    `<rect x="28" y="20" width="8" height="40" rx="3.5" fill="${wood}" stroke-width="6" ${OL}/>
     <path d="M6 34Q32 14 58 34" fill="none" stroke="var(--ink)" stroke-width="12" stroke-linecap="round"/>
     <path d="M6 34Q32 14 58 34" fill="none" stroke="#8a4f22" stroke-width="5.5" stroke-linecap="round"/>
     <path d="M7 34 32 43 57 34" fill="none" stroke="#f4ecd8" stroke-width="2.4" stroke-linejoin="round"/>
     <path d="M32 42V10" stroke="var(--ink)" stroke-width="7" stroke-linecap="round"/>
     <path d="M32 42V12" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>
     <path d="M32 2 39 13H25Z" fill="url(#cz-steel)" stroke-width="5" ${OL}/>`, 'cz-w-arbalete'),
  baton: zsvg(
    `<g transform="rotate(30 32 32)">
       <rect x="29" y="24" width="6.5" height="38" rx="3.2" fill="${wood}" stroke-width="6" ${OL}/>
       <path d="M24 27Q32 33 40 27" fill="none" stroke="var(--ink)" stroke-width="8" stroke-linecap="round"/>
       <path d="M24 27Q32 33 40 27" fill="none" stroke="#d99a4e" stroke-width="3.5" stroke-linecap="round"/>
       <circle cx="32" cy="15" r="11.5" fill="url(#cz-orb)" stroke-width="5.5" ${OL}/>
       <circle cx="28.5" cy="11.5" r="3.4" fill="#fff" opacity=".9"/>
     </g>
     <path d="M53 8 55 14 61 16 55 18 53 24 51 18 45 16 51 14Z" fill="#fff6a8" stroke="var(--ink)" stroke-width="2" stroke-linejoin="round"/>`, 'cz-w-baton'),
};
/** Unknown weapon slot: a « ? » silhouette. */
export const unknownWeaponIcon = zsvg(
  `<text x="32" y="47" text-anchor="middle" font-size="44" font-weight="900" fill="rgba(210,220,255,.55)" stroke="var(--ink)" stroke-width="6" paint-order="stroke" stroke-linejoin="round">?</text>`, 'cz-w-unknown');
export const weaponIcon = (key: string): string => weaponIcons[key] ?? weaponIcons.poings;
