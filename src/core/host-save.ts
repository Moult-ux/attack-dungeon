/**
 * HOST SAVE SLOT — the one place where the game may talk to the hosting page's storage.
 *
 * The game runs in a sandboxed iframe. Its host MAY offer a cloud key-value document store (private per person),
 * reached through `window.claude?.use("db")`: asynchronous, possibly slow, possibly absent, possibly resolving null.
 * Nothing in the game may depend on it: the SaveStore (`src/game/economy/save.ts`) keeps the game in memory, mirrors
 * it to `window.name` and `localStorage` when they work, and treats this adapter as one more best-effort mirror.
 *
 * Wired for the claude.ai artifact host: the published artifact declares the `db` and `user` capabilities, and the
 * save is ONE private document per person at `data/users/<user id>/cite-perchee` (private paths are readable and
 * writable by that person only). Contract:
 *  - return null when the page is not hosted in a frame (dev server, tests): the game then never calls anything;
 *  - `load()` resolves the stored document or null, and may reject or time out — the store copes;
 *  - `save(doc)` stores the whole document (a small JSON object, see `SaveData`); it may reject;
 *  - never throw synchronously, never block boot: main.ts calls `store.attach(adapter)` and moves on.
 */
import type { SaveAdapter } from './types';

/** Key of the single document the game keeps in the host store (last path segment of the private document). */
export const HOST_SAVE_KEY = 'cite-perchee';

/** How long we wait for the host bridge (`window.claude`) to appear, and for one read. */
const BRIDGE_WAIT_MS = 8000;
const READ_TIMEOUT_MS = 10000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function timeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('host save: timeout')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

/** The host bridge, if it shows up within a few seconds (it may be installed after our first script run). */
async function bridge(): Promise<{ use(name: string): Promise<any> } | null> {
  const start = performance.now();
  for (;;) {
    const host = (globalThis as any).claude;
    if (host && typeof host.use === 'function') return host;
    if (performance.now() - start > BRIDGE_WAIT_MS) return null;
    await sleep(250);
  }
}

export function createHostSaveAdapter(): SaveAdapter | null {
  let framed = false;
  try { framed = window.parent !== window; } catch { framed = true; }
  if (!framed) return null;

  let ref: Promise<any | null> | null = null;
  const open = () => (ref ??= (async () => {
    const host = await bridge();
    if (!host) return null;
    const [db, user] = await Promise.all([host.use('db'), host.use('user')]);
    if (!db || !user || typeof user.id !== 'function') return null;
    const id = await user.id();
    if (!id) return null;
    return db.doc(`data/users/${id}/${HOST_SAVE_KEY}`);
  })().catch(() => null));

  return {
    async load() {
      const doc = await open();
      if (!doc) return null;
      const snap = await timeout<any>(Promise.resolve(doc.get()), READ_TIMEOUT_MS);
      if (!snap || !snap.exists) return null;
      // The snapshot's data is frozen: hand the store a plain copy.
      return JSON.parse(JSON.stringify(snap.data())) as object;
    },
    async save(data) {
      const doc = await open();
      if (doc) await doc.set(JSON.parse(JSON.stringify(data)));
    },
  };
}
