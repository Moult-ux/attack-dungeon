/**
 * Weapons of « La Nuit des Zombies »: display data only (French). How hard they hit, their reach and cadence are
 * gameplay tuning (src/zombies/). This is the display order of descriptions; the weapon bar's slots (and keys 1–5)
 * follow `ctx.zombies.weapons` (fists first, then in the order found). Owned by core.
 */
import type { WeaponInfo, WeaponKey } from './types';

export const WEAPONS: readonly WeaponInfo[] = [
  { key: 'poings', name: 'Poings', description: 'Pour repousser un zombie… en attendant mieux.', kind: 'melee' },
  { key: 'epee', name: 'Épée', description: 'Rapide et solide : deux coups pour un zombie.', kind: 'melee' },
  { key: 'hache', name: 'Hache', description: 'Un grand coup tournant qui envoie valser tout le monde.', kind: 'melee' },
  { key: 'arbalete', name: 'Arbalète', description: 'Tire des carreaux sur le zombie le plus proche devant toi.', kind: 'distance' },
  { key: 'baton', name: 'Bâton magique', description: 'Lance des boules de feu qui explosent en étincelles.', kind: 'distance' },
];

export const weaponInfo = (key: WeaponKey): WeaponInfo => WEAPONS.find((w) => w.key === key) ?? WEAPONS[0];
