/**
 * WORLDS — the game holds several worlds; one of them is loaded per page.
 *  - `cite`    « La Cité Perchée »     : the original world (crystals, chests, the shop « Chez Chouette »).
 *  - `zombies` « La Nuit des Zombies » : a haunted hamlet on floating islands at night; find the hidden weapons and
 *    survive five waves of zombies until dawn (design: docs/design/zombies.md).
 *  - `arene`   « L'Arène du Cimetière » : a fenced cemetery on one floating island; endless waves, a giant every five,
 *    weapon crates falling from the sky, explosive barrels, three difficulty levels and a record (docs/design/arene.md).
 *
 * Choice: `?monde=<key>` → else `localStorage['cite-perchee:monde']` (ignored when unknown or refused) → `cite`.
 * Switching world stores the choice and reloads the page (every module builds its world once, in init()).
 * The purse, the items bought and the hero are shared by every world (same save, same hero choice).
 * Owned by core.
 */
export type WorldKey = 'cite' | 'zombies' | 'arene';

export interface WorldInfo {
  key: WorldKey;
  /** Display name (French). */
  name: string;
  /** One line (French). */
  description: string;
}

export const WORLDS: readonly WorldInfo[] = [
  { key: 'cite', name: 'La Cité Perchée', description: 'Cristaux, coffres et boutique au-dessus des nuages.' },
  { key: 'zombies', name: 'La Nuit des Zombies', description: 'Trouve les armes cachées et survis jusqu’à l’aube !' },
  { key: 'arene', name: 'L’Arène du Cimetière', description: 'Des vagues sans fin : tiens le plus longtemps possible !' },
];

/** Worlds run by the zombie rules (src/zombies): night, waves, weapons, hearts. Everything that is « zombie » branches on this. */
export const isZombieWorld = (k: WorldKey): boolean => k === 'zombies' || k === 'arene';

export const DEFAULT_WORLD: WorldKey = 'cite';
const STORAGE_KEY = 'cite-perchee:monde';

const isWorld = (k: unknown): k is WorldKey => WORLDS.some((w) => w.key === k);

/** The world this page runs (read once at boot). */
export function chooseWorld(): WorldKey {
  try {
    const q = new URLSearchParams(location.search).get('monde');
    if (isWorld(q)) return q;
  } catch { /* ignore */ }
  try {
    const s = localStorage.getItem(STORAGE_KEY);
    if (isWorld(s)) return s;
  } catch { /* ignore */ }
  return DEFAULT_WORLD;
}

/**
 * Go to another world: remember it, then reload the page (keeping every other query parameter, dropping `monde`).
 * When storage is refused the choice travels in the URL instead. Call from a click/tap handler.
 */
export function switchWorld(key: WorldKey): void {
  if (!isWorld(key)) return;
  let stored = false;
  try { localStorage.setItem(STORAGE_KEY, key); stored = localStorage.getItem(STORAGE_KEY) === key; } catch { /* ignore */ }
  try {
    const url = new URL(location.href);
    if (stored) url.searchParams.delete('monde'); else url.searchParams.set('monde', key);
    if (url.href === location.href) location.reload(); else location.href = url.href;
  } catch {
    try { location.reload(); } catch { /* ignore */ }
  }
}
