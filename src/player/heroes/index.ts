/**
 * Registry of the playable heroes. Metadata is always loaded (a few bytes); each model is its own lazy chunk.
 * Adding a hero = a new directory (meta.ts + index.ts), a key in `HeroKey` (core/types.ts) and one line here.
 */
import type { HeroInfo, HeroKey, HeroModule } from './types';
import { meta as mage } from './mage/meta';
import { meta as fidele } from './fidele/meta';
import { meta as farceur } from './farceur/meta';
import { meta as sorciere } from './sorciere/meta';
import { meta as samourai } from './samourai/meta';
import { meta as poupee } from './poupee/meta';
import { meta as canonnier } from './canonnier/meta';
import { meta as aile } from './aile/meta';

export interface HeroEntry extends HeroInfo {
  /** Dynamic import: the model's code (and whatever it imports alone) is only fetched when it is chosen. */
  load(): Promise<HeroModule>;
}

export const HEROES: Record<HeroKey, HeroEntry> = {
  fidele: { ...fidele, load: () => import('./fidele/index') },
  mage: { ...mage, load: () => import('./mage/index') },
  farceur: { ...farceur, load: () => import('./farceur/index') },
  sorciere: { ...sorciere, load: () => import('./sorciere/index') },
  samourai: { ...samourai, load: () => import('./samourai/index') },
  poupee: { ...poupee, load: () => import('./poupee/index') },
  canonnier: { ...canonnier, load: () => import('./canonnier/index') },
  aile: { ...aile, load: () => import('./aile/index') },
};

export const HERO_KEYS = Object.keys(HEROES) as HeroKey[];
/** Le Fidèle (the player's own drawing) is the default; the Mage stays available. */
export const DEFAULT_HERO: HeroKey = 'fidele';
/** Catalogue for pickers and `__game.heroes()`. */
export const HERO_LIST: readonly HeroInfo[] = HERO_KEYS.map((key) => ({ key, name: HEROES[key].name, description: HEROES[key].description, wings: HEROES[key].wings }));

export const isHeroKey = (v: unknown): v is HeroKey => typeof v === 'string' && Object.prototype.hasOwnProperty.call(HEROES, v);

const STORAGE_KEY = 'cite-perchee:heros';

/** `?hero=<key>` wins, then the remembered choice (ignored if that key no longer exists), then Le Fidèle. */
export function initialHeroKey(): HeroKey {
  try {
    const fromUrl = new URLSearchParams(location.search).get('hero');
    if (isHeroKey(fromUrl)) return fromUrl;
  } catch { /* no location (tests) */ }
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isHeroKey(stored)) return stored;
  } catch { /* private mode / sandbox */ }
  return DEFAULT_HERO;
}

export function rememberHeroKey(key: HeroKey): void {
  try { localStorage.setItem(STORAGE_KEY, key); } catch { /* private mode / sandbox */ }
}
