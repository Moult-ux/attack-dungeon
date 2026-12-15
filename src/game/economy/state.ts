/**
 * The economy state behind `ctx.economy` (contract: `EconomyState` in core/types.ts, design: docs/design/boutique.md).
 * Purse, chests of this run, owned items, equipped loadout, shop flags — and nothing visual.
 * Created by main.ts BEFORE any module's init, so every module can read it and subscribe to its events at once.
 *
 * Rules: every method is safe at any time and never throws; each one saves (through the SaveStore, urgently after a
 * purchase) and emits its event. `inFlight` is the one field written from outside (game/economy: coins still flying
 * toward the hero), so the HUD can tick up as they land. Unknown ids from an old or hand-edited save are dropped.
 * Owner: the « economie » builder.
 */
import * as THREE from 'three/webgpu';
import { CATALOGUE, DEFAULT_SILLAGE, DEFAULT_VOILE, STARTER_ITEMS, isItemId, itemById, type ItemId, type PowerId, type SillageId, type VoileId } from '../../core/catalogue';
import { CHEST_TIERS, type LevelData } from '../../core/level';
import type { BuyCheck, CoinReason, EconomyState, EventBus, GameState, Loadout, SaveData, SaveStore } from '../../core/types';

export interface EconomyDeps { events: EventBus; level: LevelData; save: SaveStore; game: GameState }

export function createEconomy({ events, level, save, game }: EconomyDeps): EconomyState {
  // ---- saved
  let earned = 0, spent = 0;
  const owned = new Set<ItemId>();
  const found = new Set<string>();
  const powersOff = new Set<PowerId>();
  // ---- this run
  let runCoins = 0;
  let finalePaid = false;
  const opened = new Set<string>();
  const taken = new Set<string>();
  // ---- loadout: the same objects for ever (the player module may keep references), mutated in place
  const powers = new Set<PowerId>();
  const loadout: Loadout = { voile: DEFAULT_VOILE, sillage: DEFAULT_SILLAGE, powers, mods: { runSpeed: 1, glideSink: 1, airJumps: 0 } };
  const look: { voile: VoileId; sillage: SillageId } = { voile: DEFAULT_VOILE, sillage: DEFAULT_SILLAGE };
  let tryVoile: VoileId | null = null, trySillage: SillageId | null = null;
  const shop = { near: false, open: false };

  const chestById = new Map(level.chests.map((c) => [c.id, c]));
  const coinById = new Map(level.looseCoins.map((c) => [c.id, c]));

  /** Active powers, their combined modifiers and the look, from owned / powersOff / equipped / tried on. */
  function refresh(): void {
    powers.clear();
    const m = loadout.mods;
    m.runSpeed = 1; m.glideSink = 1; m.airJumps = 0;
    for (const item of CATALOGUE) {
      if (item.kind !== 'pouvoir' || !owned.has(item.id) || powersOff.has(item.key)) continue;
      powers.add(item.key);
      m.runSpeed *= item.effect.runSpeed ?? 1;
      m.glideSink *= item.effect.glideSink ?? 1;
      m.airJumps += item.effect.airJumps ?? 0;
    }
    if (!owned.has(`voile:${loadout.voile}`)) loadout.voile = DEFAULT_VOILE;
    if (!owned.has(`sillage:${loadout.sillage}`)) loadout.sillage = DEFAULT_SILLAGE;
    look.voile = tryVoile ?? loadout.voile;
    look.sillage = trySillage ?? loadout.sillage;
  }
  const changed = (): void => { refresh(); events.emit('loadout:changed', { loadout, look }); };

  function read(doc: SaveData): void {
    earned = doc.earned; spent = Math.min(doc.spent, doc.earned);
    owned.clear(); found.clear(); powersOff.clear();
    for (const id of STARTER_ITEMS) owned.add(id);
    for (const id of doc.owned) if (isItemId(id) && !itemById(id)!.repeatable) owned.add(id);
    for (const id of doc.found) if (chestById.has(id)) found.add(id);
    for (const key of doc.powersOff) if (isItemId(`pouvoir:${key}`)) powersOff.add(key as PowerId);
    loadout.voile = isItemId(`voile:${doc.equipped.voile}`) ? (doc.equipped.voile as VoileId) : DEFAULT_VOILE;
    loadout.sillage = isItemId(`sillage:${doc.equipped.sillage}`) ? (doc.equipped.sillage as SillageId) : DEFAULT_SILLAGE;
    refresh();
  }
  const persist = (urgent = false): void => save.set({
    v: 1, earned, spent,
    owned: [...owned].filter((id) => !STARTER_ITEMS.includes(id)),
    equipped: { voile: loadout.voile, sillage: loadout.sillage },
    powersOff: [...powersOff], found: [...found],
  }, urgent);

  function addCoins(amount: number, reason: CoinReason, position?: THREE.Vector3): void {
    amount = Math.round(amount);
    if (!Number.isFinite(amount) || amount === 0) return;
    if (amount > 0) { earned += amount; if (reason !== 'debug') runCoins += amount; } else spent = Math.min(earned, spent - amount);
    persist(reason === 'purchase');
    events.emit('coins:changed', { coins: earned - spent, delta: amount, reason, position });
  }

  function canBuy(id: ItemId): BuyCheck {
    const item = itemById(id);
    if (!item) return { ok: false, reason: 'unknown', missing: 0, price: 0 };
    const price = item.price;
    if (item.source !== 'boutique') return { ok: false, reason: owned.has(id) ? 'owned' : 'not-for-sale', missing: 0, price };
    if (!item.repeatable && owned.has(id)) return { ok: false, reason: 'owned', missing: 0, price };
    const coins = earned - spent;
    if (coins < price) return { ok: false, reason: 'coins', missing: price - coins, price };
    return { ok: true, missing: 0, price };
  }

  function equip(id: ItemId): boolean {
    const item = itemById(id);
    if (!item || !owned.has(id)) return false;
    if (item.kind === 'voile') { loadout.voile = item.key; tryVoile = null; }
    else if (item.kind === 'sillage') { loadout.sillage = item.key; trySillage = null; }
    else if (item.kind === 'pouvoir') powersOff.delete(item.key);
    else return false;
    persist();
    changed();
    return true;
  }

  const state: EconomyState = {
    get coins() { return earned - spent; },
    get earned() { return earned; },
    get spent() { return spent; },
    get runCoins() { return runCoins; },
    inFlight: 0,
    opened, found, taken,
    compass: null,
    owned,
    owns: (id) => owned.has(id),
    loadout, look, shop, save,

    addCoins,

    openChest(id) {
      const chest = chestById.get(id);
      if (!chest || opened.has(id)) return false;
      opened.add(id);
      const firstTime = !found.has(id);
      found.add(id);
      const position = new THREE.Vector3(...chest.position);
      let reward: ItemId | undefined;
      if (chest.reward && !owned.has(chest.reward) && itemById(chest.reward)) {
        reward = chest.reward;
        owned.add(reward);
        events.emit('item:owned', { id: reward, source: 'chest' });
        equip(reward);
      }
      const coins = CHEST_TIERS[chest.tier].coins;
      events.emit('chest:opened', { id, tier: chest.tier, coins, position, count: opened.size, total: level.chests.length, firstTime, reward });
      addCoins(coins, 'chest', position);
      return true;
    },

    takeCoin(id) {
      const coin = coinById.get(id);
      if (!coin || taken.has(id)) return false;
      taken.add(id);
      const position = new THREE.Vector3(...coin.position);
      events.emit('coin:taken', { id, position });
      addCoins(1, 'loose', position);
      return true;
    },

    canBuy,

    buy(id) {
      const check = canBuy(id);
      if (!check.ok) {
        if (check.reason) events.emit('shop:refused', { id, reason: check.reason, missing: check.missing });
        return check;
      }
      const item = itemById(id)!;
      if (!item.repeatable) owned.add(id);
      addCoins(-item.price, 'purchase');
      events.emit('shop:bought', { id, price: item.price, coins: earned - spent });
      if (!item.repeatable) {
        events.emit('item:owned', { id, source: 'purchase' });
        equip(id); // a cosmetic is worn at once, a power is switched on
        persist(true);
      }
      return check;
    },

    equip,

    setPower(key, on) {
      if (!owned.has(`pouvoir:${key}`)) return false;
      if (on) powersOff.delete(key); else powersOff.add(key);
      persist();
      changed();
      return true;
    },

    preview(id) {
      const item = id ? itemById(id) : undefined;
      const v = item?.kind === 'voile' ? item.key : null, s = item?.kind === 'sillage' ? item.key : null;
      if (v === tryVoile && s === trySillage) return;
      tryVoile = v; trySillage = s;
      changed();
    },

    setShopNear(near) {
      if (near === shop.near) return;
      shop.near = near;
      events.emit('shop:near', { near });
    },

    openShop() {
      if (shop.open) return true;
      if (game.phase !== 'playing' && !(game.phase === 'won' && game.freeRoam)) return false;
      shop.open = true;
      events.emit('shop:opened', {});
      return true;
    },

    closeShop() {
      if (!shop.open) return;
      shop.open = false;
      if (tryVoile || trySillage) { tryVoile = null; trySillage = null; changed(); }
      events.emit('shop:closed', {});
      save.flush();
    },

    reset() {
      save.clear();
      opened.clear(); taken.clear();
      runCoins = 0; finalePaid = false; tryVoile = null; trySillage = null;
      state.inFlight = 0;
      read(save.get());
      events.emit('coins:changed', { coins: 0, delta: 0, reason: 'sync' });
      events.emit('loadout:changed', { loadout, look });
    },
  };

  read(save.get());

  // « Le Trésor de la Cité »: the last crystal pays, once per run.
  events.on('crystal:collected', (e) => {
    if (e.count < e.total || finalePaid) return;
    finalePaid = true;
    addCoins(level.finalePrize, 'finale');
  });

  // A saved game that arrives late (host store) replaces what we hold: the store has already merged it.
  save.subscribe((doc) => {
    read(doc);
    events.emit('save:merged', { coins: earned - spent });
    events.emit('coins:changed', { coins: earned - spent, delta: 0, reason: 'sync' });
    events.emit('loadout:changed', { loadout, look });
  });

  return state;
}
