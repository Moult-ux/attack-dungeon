/**
 * HOST SAVE SLOT — the one place where the game may talk to the hosting page's storage.
 *
 * The game runs in a sandboxed iframe. Its host MAY offer a cloud key-value document store (private per person),
 * reached through `window.claude?.use("db")`: asynchronous, possibly slow, possibly absent, possibly resolving null.
 * Nothing in the game may depend on it: the SaveStore (`src/game/economy/save.ts`) keeps the game in memory, mirrors
 * it to `window.name` and `localStorage` when they work, and treats this adapter as one more best-effort mirror.
 *
 * Owned by core (the lead wires the real host API here at publish time). Contract for whoever fills it in:
 *  - return null when the host offers nothing (the default below): the game then never calls anything;
 *  - `load()` resolves the stored document or null, and may reject or never resolve — the store copes;
 *  - `save(doc)` stores the whole document (a small JSON object, see `SaveData`); it may reject;
 *  - never throw synchronously, never block boot: main.ts calls `store.attach(adapter)` and moves on.
 */
import type { SaveAdapter } from './types';

/** Key of the single document the game keeps in the host store. */
export const HOST_SAVE_KEY = 'cite-perchee/sauvegarde';

export function createHostSaveAdapter(): SaveAdapter | null {
  // Publish-time wiring goes here, e.g.:
  //   const host = (window as any).claude;
  //   if (!host?.use) return null;
  //   let db: Promise<any> | null = null;
  //   const open = () => (db ??= Promise.resolve(host.use('db')));
  //   return {
  //     load: async () => (await (await open())?.get?.(HOST_SAVE_KEY)) ?? null,
  //     save: async (doc) => { await (await open())?.set?.(HOST_SAVE_KEY, doc); },
  //   };
  return null;
}
