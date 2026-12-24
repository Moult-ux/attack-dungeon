/**
 * CATALOGUE — everything the shop « Chez Chouette » knows: glider skins (voiles), wing-tip trails (sillages),
 * small movement powers (pouvoirs) and one consumable (fête). Pure data, no three.js: the UI draws swatches from it,
 * the player module paints the glider and the trails from it, the economy reads prices and effects from it.
 * Owned by core — builders must not edit this file (report needed changes instead). Design: docs/design/boutique.md.
 *
 * Heroes are NOT items (they stay free, see `src/player/heroes/`). Every cosmetic here must work for every hero
 * through `src/player/heroes/shared/` and `src/player/effects.ts`, never by touching one hero's directory.
 */

// ---------------------------------------------------------------- ids
export type VoileId = 'cite' | 'marche' | 'nuage' | 'dragon' | 'cristal' | 'royale';
export type SillageId = 'turquoise' | 'or' | 'petales' | 'arcenciel' | 'comete';
export type PowerId = 'boussole' | 'bottes' | 'plume' | 'double-saut';
export type FeteId = 'feu';
export type ItemKind = 'voile' | 'sillage' | 'pouvoir' | 'fete';
/** Catalogue ids are `<kind>:<key>`, e.g. `voile:dragon`, `pouvoir:bottes`. */
export type ItemId = `voile:${VoileId}` | `sillage:${SillageId}` | `pouvoir:${PowerId}` | `fete:${FeteId}`;
export type Rarity = 'base' | 'commun' | 'rare' | 'epique' | 'legendaire';

// ---------------------------------------------------------------- effects
/** sRGB hex colour (0xrrggbb), as in the rest of the art code. */
export type Hex = number;
/** Linear HDR colour for unlit effects: channels above 1 feed the bloom (see ARCHITECTURE.md, bloom convention). */
export type HDR = readonly [r: number, g: number, b: number];

/**
 * Colours of the shared procedural glider (`heroes/shared/glider.ts`): same mesh, only the vertex colours and one
 * glow uniform change. `gores` runs from the right wing tip to the left one (index 0..7); keep it symmetric.
 */
export interface VoilePalette {
  gores: readonly [Hex, Hex, Hex, Hex, Hex, Hex, Hex, Hex];
  /** Stripe along the leading edge (today: cream). */
  band: Hex;
  /** Spar and ribs. */
  frame: Hex;
  /** Centre rib and hand grips. */
  keel: Hex;
  /** Wing-tip and nose caps. */
  caps: Hex;
  /**
   * Optional light in the cloth: `band` and ribs emit `color` × lerp(day, dusk, timeOfDay). Keep `color` × `day`
   * below 1 (no bloom at noon) and the strongest channel of `color` × `dusk` at 2 or more (blooms at dusk).
   */
  glow?: { color: HDR; day: number; dusk: number };
}

/** Look of the two wing-tip ribbons (`player/effects.ts`) and of the sparkles they shed. */
export interface SillageStyle {
  /** Ribbon colour at the wing tip and at its tail end (linear HDR, blended along the ribbon). */
  head: HDR;
  tail: HDR;
  /** Hue runs along the ribbon (red at the tip … violet at the tail); `head`/`tail` then only set the brightness. */
  rainbow?: boolean;
  /** Ribbon width multiplier (1 = today's ribbon). */
  width: number;
  /** Ribbon length multiplier (1 = today's ribbon). */
  length: number;
  /** Opacity multiplier (1 = today's 0.75). */
  opacity: number;
  /**
   * Sparkles shed by each wing tip while gliding: `rate` per second per tip, each living `life` s, `size` m,
   * falling at `gravity` m/s² (negative = rising), drifting sideways by `spread` m/s.
   */
  sparkle?: { color: HDR; alt?: HDR; rate: number; life: number; size: number; gravity: number; spread: number };
  /** Also shed sparkles from the feet when running at full speed (half the rate). */
  onGround?: boolean;
}

/**
 * What a power changes. Multipliers apply to `src/player/tuning.ts` values; the economy multiplies the mods of every
 * active power into `ctx.economy.loadout.mods`, the only thing the controller reads.
 */
export interface PowerEffect {
  /** × TUNE.runSpeed. */
  runSpeed?: number;
  /** × TUNE.glideSink (below 1 = floats longer). */
  glideSink?: number;
  /** Extra jumps allowed in the air before the glider (0 = none). */
  airJumps?: number;
  /** Not a movement power: the treasure compass (handled by `game/economy`). */
  compass?: boolean;
}

// ---------------------------------------------------------------- items
interface ItemBase {
  id: ItemId;
  kind: ItemKind;
  /** French display name, e.g. « Voile Dragon ». */
  name: string;
  /** One short French line (≤ 9 words), readable by a child. */
  description: string;
  /** Pièces d'or. 0 for the two items everybody owns from the start. */
  price: number;
  rarity: Rarity;
  /**
   * How the item is obtained: 'depart' = owned from the first second, 'boutique' = bought at Chez Chouette,
   * 'coffre' = found in a royal chest only (shown as « ??? » in the shop until found, never for sale).
   */
  source: 'depart' | 'boutique' | 'coffre';
  /** Can be bought again and again (consumable): never "owned". */
  repeatable?: boolean;
}
export interface VoileItem extends ItemBase { kind: 'voile'; key: VoileId; palette: VoilePalette }
export interface SillageItem extends ItemBase { kind: 'sillage'; key: SillageId; style: SillageStyle }
export interface PowerItem extends ItemBase { kind: 'pouvoir'; key: PowerId; effect: PowerEffect; /** Toast shown once after buying: how to use it. */ howTo: string; /** The same for a hero who flies with its own wings (no glider). */ howToWings?: string }
export interface FeteItem extends ItemBase { kind: 'fete'; key: FeteId; /** Rockets fired over the Marché. */ rockets: number }
export type Item = VoileItem | SillageItem | PowerItem | FeteItem;

const RED = 0xe8503f, YELLOW = 0xf7c23c, GREEN = 0x58b85a, BLUE = 0x2f8fe6, CREAM = 0xf6ead2;
const WOOD = 0xb8824a, WOOD_DARK = 0x8a5a30, GOLD = 0xf2b632;
/** Mirrors four colours (tip → centre) into the eight gores. */
const sym = (a: Hex, b: Hex, c: Hex, d: Hex): VoilePalette['gores'] => [a, b, c, d, d, c, b, a];

/** Display order = shop order inside each tab: cheapest first, chest exclusives last. */
export const CATALOGUE: readonly Item[] = [
  // ------------------------------------------------------------ voiles (glider skins)
  {
    id: 'voile:cite', kind: 'voile', key: 'cite', name: 'Voile de la Cité', description: 'Les quatre couleurs des quartiers.',
    price: 0, rarity: 'base', source: 'depart',
    palette: { gores: sym(RED, YELLOW, GREEN, BLUE), band: CREAM, frame: WOOD, keel: WOOD_DARK, caps: GOLD },
  },
  {
    id: 'voile:marche', kind: 'voile', key: 'marche', name: 'Voile du Marché', description: 'Rayée rouge et crème, comme les étals.',
    price: 40, rarity: 'commun', source: 'boutique',
    palette: { gores: sym(RED, CREAM, RED, CREAM), band: GOLD, frame: WOOD, keel: WOOD_DARK, caps: GOLD },
  },
  {
    id: 'voile:nuage', kind: 'voile', key: 'nuage', name: 'Voile Nuage', description: 'Blanche et bleu ciel, toute douce.',
    price: 60, rarity: 'rare', source: 'boutique',
    palette: { gores: sym(0xf2f6ff, 0x8ecbff, 0xf2f6ff, 0x8ecbff), band: 0xf2f6ff, frame: 0xd8c6a4, keel: 0xa9906a, caps: 0xbfe6ff },
  },
  {
    id: 'voile:dragon', kind: 'voile', key: 'dragon', name: 'Voile Dragon', description: 'Rouge feu et or, nervures sombres.',
    price: 100, rarity: 'epique', source: 'boutique',
    palette: { gores: sym(0xb3202c, 0xe5452d, 0xf08a26, YELLOW), band: 0x3b2233, frame: 0x3b2233, keel: 0x2b1727, caps: GOLD },
  },
  {
    id: 'voile:cristal', kind: 'voile', key: 'cristal', name: 'Voile Cristal', description: 'Elle brille comme les cristaux, le soir.',
    price: 160, rarity: 'legendaire', source: 'boutique',
    palette: {
      gores: sym(0xff58d0, 0x8f6cff, 0x4aa8ff, 0x35e0ff), band: 0xd8fbff, frame: 0x6a58c8, keel: 0x4a3aa0, caps: 0xd8fbff,
      glow: { color: [0.25, 1.7, 2.4], day: 0.25, dusk: 1.0 },
    },
  },
  {
    id: 'voile:royale', kind: 'voile', key: 'royale', name: 'Voile Royale', description: 'Bleu nuit et or. Introuvable en boutique !',
    price: 0, rarity: 'legendaire', source: 'coffre',
    palette: {
      gores: sym(0x1b2a78, GOLD, 0x1b2a78, 0x2a3fa8), band: GOLD, frame: 0xd9a02b, keel: 0xa9761c, caps: GOLD,
      glow: { color: [2.8, 1.8, 0.35], day: 0.2, dusk: 0.9 },
    },
  },

  // ------------------------------------------------------------ sillages (wing-tip trails)
  {
    id: 'sillage:turquoise', kind: 'sillage', key: 'turquoise', name: 'Sillage turquoise', description: 'Le sillage magique de tous les jours.',
    price: 0, rarity: 'base', source: 'depart',
    style: { head: [1.25, 1.55, 1.65], tail: [1.25, 1.55, 1.65], width: 1, length: 1, opacity: 1 },
  },
  {
    id: 'sillage:or', kind: 'sillage', key: 'or', name: 'Sillage d’or', description: 'Deux rubans dorés qui scintillent.',
    price: 20, rarity: 'commun', source: 'boutique',
    style: {
      // (wider than the starter and more sparkles: at width 1 the gold read as two hairlines against the clouds)
      head: [2.3, 1.55, 0.35], tail: [1.7, 0.85, 0.1], width: 1.4, length: 1.1, opacity: 1,
      sparkle: { color: [2.8, 1.8, 0.35], rate: 11, life: 0.8, size: 0.22, gravity: 1.5, spread: 0.6 },
    },
  },
  {
    id: 'sillage:petales', kind: 'sillage', key: 'petales', name: 'Pétales de cerisier', description: 'Une pluie de pétales roses derrière toi.',
    price: 50, rarity: 'rare', source: 'boutique',
    style: {
      head: [1.7, 0.95, 1.25], tail: [1.5, 0.7, 1.0], width: 0.9, length: 0.9, opacity: 0.8,
      sparkle: { color: [1.6, 0.75, 1.05], alt: [1.9, 1.5, 1.6], rate: 14, life: 1.6, size: 0.2, gravity: 1.1, spread: 1.2 },
    },
  },
  {
    id: 'sillage:arcenciel', kind: 'sillage', key: 'arcenciel', name: 'Sillage arc-en-ciel', description: 'Toutes les couleurs, en grand.',
    price: 90, rarity: 'epique', source: 'boutique',
    style: { head: [1.7, 1.7, 1.7], tail: [1.4, 1.4, 1.4], rainbow: true, width: 1.6, length: 1.2, opacity: 1 },
  },
  {
    id: 'sillage:comete', kind: 'sillage', key: 'comete', name: 'Sillage Comète', description: 'Une queue de comète. Introuvable en boutique !',
    price: 0, rarity: 'legendaire', source: 'coffre',
    style: {
      head: [2.6, 2.3, 1.6], tail: [2.2, 0.7, 0.2], width: 1.3, length: 2, opacity: 1,
      sparkle: { color: [2.8, 1.8, 0.35], alt: [2.4, 0.6, 0.15], rate: 20, life: 0.9, size: 0.18, gravity: 2.5, spread: 0.9 },
      onGround: true,
    },
  },

  // ------------------------------------------------------------ pouvoirs (small, always fair: every chest is reachable without them)
  {
    id: 'pouvoir:boussole', kind: 'pouvoir', key: 'boussole', name: 'Boussole à trésors', description: 'Elle montre le coffre le plus proche.',
    price: 30, rarity: 'commun', source: 'boutique', effect: { compass: true },
    howTo: 'Arrête-toi un instant : les étincelles dorées montrent un coffre !',
  },
  {
    id: 'pouvoir:bottes', kind: 'pouvoir', key: 'bottes', name: 'Bottes de vent', description: 'Tu cours plus vite.',
    price: 60, rarity: 'rare', source: 'boutique', effect: { runSpeed: 1.15 },
    howTo: 'Tu cours plus vite. Attention aux bords !',
  },
  {
    id: 'pouvoir:plume', kind: 'pouvoir', key: 'plume', name: 'Plume de nuage', description: 'Tu planes plus longtemps.',
    price: 90, rarity: 'epique', source: 'boutique', effect: { glideSink: 0.75 },
    howTo: 'Ton planeur descend moins vite : tu vas plus loin !',
    howToWings: 'Tu descends moins vite : tu voles plus loin !',
  },
  {
    id: 'pouvoir:double-saut', kind: 'pouvoir', key: 'double-saut', name: 'Double saut', description: 'Un deuxième saut, en plein ciel.',
    price: 140, rarity: 'legendaire', source: 'boutique', effect: { airJumps: 1 },
    howTo: 'En l’air, appuie encore pour sauter. Une troisième fois : le planeur !',
    howToWings: 'En l’air, appuie encore pour sauter. Une troisième fois : tes ailes !',
  },

  // ------------------------------------------------------------ fête (the endless coin sink)
  {
    id: 'fete:feu', kind: 'fete', key: 'feu', name: 'Feu d’artifice', description: 'Un bouquet au-dessus du Marché. Encore !',
    price: 10, rarity: 'commun', source: 'boutique', repeatable: true, rockets: 5,
  },
];

const BY_ID = new Map<string, Item>(CATALOGUE.map((i) => [i.id, i]));

/** Catalogue entry, or undefined for an unknown id (e.g. from an old save). */
export const itemById = (id: string): Item | undefined => BY_ID.get(id);
export const isItemId = (id: unknown): id is ItemId => typeof id === 'string' && BY_ID.has(id);
export const voileById = (key: VoileId): VoileItem => BY_ID.get(`voile:${key}`) as VoileItem;
export const sillageById = (key: SillageId): SillageItem => BY_ID.get(`sillage:${key}`) as SillageItem;
export const itemsOfKind = <K extends ItemKind>(kind: K): Extract<Item, { kind: K }>[] =>
  CATALOGUE.filter((i): i is Extract<Item, { kind: K }> => i.kind === kind);

/** What a brand-new player owns and wears. */
export const DEFAULT_VOILE: VoileId = 'cite';
export const DEFAULT_SILLAGE: SillageId = 'turquoise';
export const STARTER_ITEMS: readonly ItemId[] = CATALOGUE.filter((i) => i.source === 'depart').map((i) => i.id);

/** Sum of everything that can be bought once (economy maths in docs/design/boutique.md). */
export const CATALOGUE_TOTAL = CATALOGUE.reduce((s, i) => s + (i.source === 'boutique' && !i.repeatable ? i.price : 0), 0);

/** French label and frame colour of each rarity (cards in the shop). */
export const RARITIES: Record<Rarity, { label: string; color: string }> = {
  base: { label: 'De base', color: '#9fb2d8' },
  commun: { label: 'Commun', color: '#7be36f' },
  rare: { label: 'Rare', color: '#58b8ff' },
  epique: { label: 'Épique', color: '#c58bff' },
  legendaire: { label: 'Légendaire', color: '#ffd94a' },
};
