/**
 * SaveStore — the only code of the game that touches storage (contract: `SaveStore` in core/types.ts,
 * design: docs/design/boutique.md § 7 Sauvegarde).
 *
 * Layers, from the one that always works to the one that may never answer:
 *   memory   authoritative, synchronous — the game only ever reads this
 *   session  window.name (prefixed JSON): survives the page reload of « Rejouer » even when storage is refused
 *   local    localStorage['cite-perchee:sauvegarde']
 *   remote   the optional host adapter (`SaveAdapter`, core/host-save.ts), never awaited by gameplay
 *
 * Rules (each one is exercised by tools/scenarios/treasure.mjs, part « save »):
 *  - Nothing in here throws, whatever the browser refuses (storage disabled, quota, sandbox, a host adapter that throws
 *    synchronously, rejects, resolves garbage or never resolves).
 *  - Boot: the richest of session and local, merged; garbage is ignored. A document written by a NEWER version of the
 *    game (`v` > 1) is never overwritten in that layer (the player may come back to the newer build).
 *  - Writes are debounced (800 ms); `set(…, true)` and `flush()` write at once (purchase, shop closed, page hidden).
 *  - The remote layer is written only after its load has answered and been merged: a slow host never gets an empty
 *    document over a rich one. One remote write in flight at a time; the latest document wins.
 *  - Late remote answer: validated, then merged — owned / found are unions; earned / spent are
 *    max(boot value, remote value) + what this session added since boot; what is worn and the power switches stay this
 *    session's when the player changed them, else they come from the remote document.
 */
import type { SaveAdapter, SaveData, SaveStore } from '../../core/types';

const KEY = 'cite-perchee:sauvegarde';
/** window.name is shared with whatever the host put there: our payload is prefixed and anything else is left alone. */
const NAME_PREFIX = 'cite-perchee-save:';
/** Refuse to grow window.name past this (some hosts read it; browsers cap it around 2 MB anyway). */
const NAME_MAX = 16_384;
const DEBOUNCE_MS = 800;
/** A remote write that has not settled after this long no longer blocks the next one. */
const REMOTE_STALL_MS = 20_000;
/** The format this build writes. */
export const SAVE_VERSION = 1;

export const emptySave = (): SaveData => ({ v: 1, earned: 0, spent: 0, owned: [], equipped: { voile: 'cite', sillage: 'turquoise' }, powersOff: [], found: [] });

const cloneSave = (d: SaveData): SaveData => ({
  v: 1, earned: d.earned, spent: d.spent, owned: d.owned.slice(), found: d.found.slice(), powersOff: d.powersOff.slice(),
  equipped: { voile: d.equipped.voile, sillage: d.equipped.sillage },
});

const ID = /^[a-z0-9:_-]{1,48}$/i;
const strings = (v: unknown): string[] =>
  (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && ID.test(x)))].slice(0, 256) : []);
/** A non-negative integer count; numeric strings are accepted (hand-edited or older documents), anything else is 0. */
const count = (v: unknown): number => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 9_999_999) : 0;
};
const key = (v: unknown, def: string): string => (typeof v === 'string' && ID.test(v) ? v : def);

/**
 * Upgrades from older formats, keyed by the version they read. Each step takes a plain object of version n and
 * returns one of version n + 1. There is no older format yet: the first shipped format is v1. A future v2 adds
 * `1: (d) => ({ ...d, v: 2, … })` here and bumps SAVE_VERSION (and SaveData in core/types.ts).
 */
const MIGRATIONS: Record<number, (d: Record<string, unknown>) => Record<string, unknown>> = {};

/** Version of a raw document: a positive integer, or null when it is not one of ours. */
function versionOf(raw: unknown): number | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const v = (raw as Record<string, unknown>).v;
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : null;
}

/** True when `raw` is a document written by a newer build: read nothing from it, and never overwrite it. */
export function isFromTheFuture(raw: unknown): boolean {
  const v = versionOf(raw);
  return v !== null && v > SAVE_VERSION;
}

/** Any object → a valid SaveData (migrated to the current version), or null when it is not one of ours. Never throws. */
export function sanitizeSave(raw: unknown): SaveData | null {
  try {
    let v = versionOf(raw);
    if (v === null || v > SAVE_VERSION) return null;
    let r = raw as Record<string, unknown>;
    while (v < SAVE_VERSION) {
      const step = MIGRATIONS[v];
      if (!step) return null;
      r = step(r);
      v++;
    }
    const eq = (r.equipped && typeof r.equipped === 'object' ? r.equipped : {}) as Record<string, unknown>;
    const earned = count(r.earned);
    return {
      v: 1, earned, spent: Math.min(count(r.spent), earned),
      owned: strings(r.owned), powersOff: strings(r.powersOff), found: strings(r.found),
      equipped: { voile: key(eq.voile, 'cite'), sillage: key(eq.sillage, 'turquoise') },
    };
  } catch {
    return null;
  }
}

/** Parse a stored string: the raw object (or null for empty / unparsable). Never throws. */
function parse(s: string | null | undefined): unknown {
  if (!s) return null;
  try { return JSON.parse(s); } catch { return null; }
}

const union = (a: string[], b: string[]): string[] => [...new Set([...a, ...b])];
const sameList = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

/** Two documents read at boot (session and local): sets are united, totals take the larger value, `a` wins for what is worn. */
export function mergeSaves(a: SaveData, b: SaveData): SaveData {
  const earned = Math.max(a.earned, b.earned);
  return {
    v: 1, earned, spent: Math.min(earned, Math.max(a.spent, b.spent)),
    owned: union(a.owned, b.owned), found: union(a.found, b.found),
    powersOff: a.powersOff.slice(), equipped: { ...a.equipped },
  };
}

/**
 * A document that arrives late (the host store) merged into what this session holds.
 * `boot` = what this session started from, `mine` = what it holds now: the difference is what it earned, spent,
 * bought or changed since, which must survive whatever the remote document says.
 */
export function mergeLate(boot: SaveData, mine: SaveData, theirs: SaveData): SaveData {
  const addEarned = Math.max(0, mine.earned - boot.earned), addSpent = Math.max(0, mine.spent - boot.spent);
  const earned = Math.min(9_999_999, Math.max(boot.earned, theirs.earned) + addEarned);
  const spent = Math.min(earned, Math.max(boot.spent, theirs.spent) + addSpent);
  const touchedLook = mine.equipped.voile !== boot.equipped.voile || mine.equipped.sillage !== boot.equipped.sillage;
  const touchedPowers = !sameList(mine.powersOff, boot.powersOff);
  return {
    v: 1, earned, spent,
    owned: union(mine.owned, theirs.owned), found: union(mine.found, theirs.found),
    equipped: touchedLook ? { ...mine.equipped } : { ...theirs.equipped },
    powersOff: (touchedPowers ? mine.powersOff : theirs.powersOff).slice(),
  };
}

export function createSaveStore(): SaveStore {
  const layers: { session: boolean; local: boolean; remote: 'none' | 'pending' | 'ready' | 'failed' } = { session: false, local: false, remote: 'none' };
  const listeners = new Set<(data: SaveData, source: 'remote') => void>();
  let adapter: SaveAdapter | null = null;
  let timer = 0;
  /** A layer holding a document from a newer build: read-only for us. */
  let localLocked = false, sessionLocked = false;
  /** Remote write bookkeeping: one in flight, the latest document queued. */
  let remoteBusySince = 0, remoteQueued = false;
  /** Bumped by clear(): a remote load that answers after a reset belongs to the old game and is dropped. */
  let generation = 0;

  const readLocal = (): SaveData | null => {
    try {
      const raw = parse(localStorage.getItem(KEY));
      layers.local = true;
      localLocked = isFromTheFuture(raw);
      return sanitizeSave(raw);
    } catch { layers.local = false; return null; }
  };
  const readSession = (): SaveData | null => {
    try {
      const n = window.name;
      layers.session = typeof n === 'string';
      if (typeof n !== 'string' || !n.startsWith(NAME_PREFIX)) return null;
      const raw = parse(n.slice(NAME_PREFIX.length));
      sessionLocked = isFromTheFuture(raw);
      return sanitizeSave(raw);
    } catch { layers.session = false; return null; }
  };

  // Boot: the richest of what the synchronous layers remember (local first: it is the normal case).
  const fromLocal = readLocal(), fromSession = readSession();
  let data: SaveData = fromLocal && fromSession ? mergeSaves(fromLocal, fromSession) : fromLocal ?? fromSession ?? emptySave();
  let boot: SaveData = cloneSave(data);

  function writeRemote(): void {
    if (!adapter || layers.remote !== 'ready') return;
    const now = Date.now();
    if (remoteBusySince && now - remoteBusySince < REMOTE_STALL_MS) { remoteQueued = true; return; }
    remoteBusySince = now; remoteQueued = false;
    const settle = (): void => {
      remoteBusySince = 0;
      if (remoteQueued) writeRemote();
    };
    try {
      Promise.resolve(adapter.save(cloneSave(data))).then(settle, settle);
    } catch {
      settle();
    }
  }

  function write(): void {
    if (timer) { clearTimeout(timer); timer = 0; }
    let json: string;
    try { json = JSON.stringify(data); } catch { return; }
    if (!localLocked) {
      try { localStorage.setItem(KEY, json); layers.local = true; } catch { layers.local = false; }
    }
    // Only take window.name when it is free or already ours.
    if (!sessionLocked && json.length + NAME_PREFIX.length < NAME_MAX) {
      try {
        if (!window.name || window.name.startsWith(NAME_PREFIX)) { window.name = NAME_PREFIX + json; layers.session = true; }
      } catch { layers.session = false; }
    }
    writeRemote();
  }

  const schedule = (): void => {
    if (timer) return;
    try { timer = window.setTimeout(write, DEBOUNCE_MS) as unknown as number; } catch { write(); }
  };

  const store: SaveStore = {
    layers,
    get: () => cloneSave(data),
    set(next, urgent = false) {
      const clean = sanitizeSave(next);
      if (!clean) return;
      data = clean;
      if (urgent) write(); else schedule();
    },
    flush() { write(); },
    clear() {
      data = emptySave();
      boot = cloneSave(data);
      generation++;
      if (timer) { clearTimeout(timer); timer = 0; }
      // « Tout effacer » is an explicit request: newer-format documents are removed too.
      localLocked = false; sessionLocked = false;
      try { localStorage.removeItem(KEY); } catch { /* ignore */ }
      try { if (window.name.startsWith(NAME_PREFIX)) window.name = ''; } catch { /* ignore */ }
      writeRemote();
    },
    attach(a) {
      if (!a || adapter) return; // one host store per page
      adapter = a; layers.remote = 'pending';
      const gen = generation;
      let p: Promise<object | null>;
      try { p = Promise.resolve(a.load()); } catch { layers.remote = 'failed'; return; }
      p.then((raw) => {
        if (layers.remote !== 'pending') return;
        if (isFromTheFuture(raw)) { layers.remote = 'failed'; return; } // never overwrite a newer build's document
        layers.remote = 'ready';
        const theirs = gen === generation ? sanitizeSave(raw) : null;
        if (theirs) {
          data = mergeLate(boot, data, theirs);
          boot = cloneSave(data);
          const doc = cloneSave(data);
          listeners.forEach((fn) => { try { fn(doc, 'remote'); } catch (err) { console.error('[save]', err); } });
        }
        write();
      }, () => { layers.remote = 'failed'; });
    },
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };

  // Leaving the page (or reloading it for « Rejouer »): write now.
  try {
    addEventListener('pagehide', () => store.flush());
    document.addEventListener('visibilitychange', () => { if (document.hidden) store.flush(); });
  } catch { /* ignore */ }
  return store;
}
