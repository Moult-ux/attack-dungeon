/**
 * SaveStore — the only code of the game that touches storage (contract: `SaveStore` in core/types.ts,
 * design: docs/design/boutique.md § Sauvegarde).
 *
 * Layers, from the one that always works to the one that may never answer:
 *   memory   authoritative, synchronous — the game only ever reads this
 *   session  window.name: survives the page reload of « Rejouer » / « Recommencer » even when storage is refused
 *   local    localStorage['cite-perchee:sauvegarde']
 *   remote   the optional host adapter (core/host-save.ts), never awaited by gameplay
 *
 * v0 written by the lead with the contract: memory + session + local work, the remote layer does a simple merge.
 * OWNER FROM HERE: the « economie » builder (debounce tuning, the session-delta merge of the spec, hardening, tests).
 */
import type { SaveAdapter, SaveData, SaveStore } from '../../core/types';

const KEY = 'cite-perchee:sauvegarde';
/** window.name is shared with whatever the host put there: our payload is prefixed and anything else is left alone. */
const NAME_PREFIX = 'cite-perchee-save:';
const DEBOUNCE_MS = 800;

export const emptySave = (): SaveData => ({ v: 1, earned: 0, spent: 0, owned: [], equipped: { voile: 'cite', sillage: 'turquoise' }, powersOff: [], found: [] });

const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length < 64))].slice(0, 256) : []);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), 9_999_999) : 0);

/** Any object → a valid SaveData, or null when it is not one of ours (wrong version, garbage). Never throws. */
export function sanitizeSave(raw: unknown): SaveData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) return null;
  const eq = (r.equipped && typeof r.equipped === 'object' ? r.equipped : {}) as Record<string, unknown>;
  const earned = count(r.earned);
  return {
    v: 1, earned, spent: Math.min(count(r.spent), earned),
    owned: strings(r.owned), powersOff: strings(r.powersOff), found: strings(r.found),
    equipped: { voile: typeof eq.voile === 'string' ? eq.voile : 'cite', sillage: typeof eq.sillage === 'string' ? eq.sillage : 'turquoise' },
  };
}

/**
 * Two documents → one. Sets are united, totals take the larger value, `mine` wins for what is worn.
 * (The spec asks for more: re-apply this session's earned / spent deltas on the richer base — economie's job.)
 */
export function mergeSaves(mine: SaveData, theirs: SaveData): SaveData {
  const earned = Math.max(mine.earned, theirs.earned);
  return {
    v: 1, earned, spent: Math.min(earned, Math.max(mine.spent, theirs.spent)),
    owned: [...new Set([...mine.owned, ...theirs.owned])],
    found: [...new Set([...mine.found, ...theirs.found])],
    powersOff: [...mine.powersOff],
    equipped: { ...mine.equipped },
  };
}

export function createSaveStore(): SaveStore {
  const layers: { session: boolean; local: boolean; remote: 'none' | 'pending' | 'ready' | 'failed' } = { session: false, local: false, remote: 'none' };
  const listeners = new Set<(data: SaveData, source: 'remote') => void>();
  let adapter: SaveAdapter | null = null;
  let timer = 0;

  const readLocal = (): SaveData | null => {
    try { const s = localStorage.getItem(KEY); layers.local = true; return s ? sanitizeSave(JSON.parse(s)) : null; } catch { layers.local = false; return null; }
  };
  const readSession = (): SaveData | null => {
    try {
      const n = window.name;
      layers.session = typeof n === 'string';
      return typeof n === 'string' && n.startsWith(NAME_PREFIX) ? sanitizeSave(JSON.parse(n.slice(NAME_PREFIX.length))) : null;
    } catch { layers.session = false; return null; }
  };

  // Boot: the richest of what the synchronous layers remember.
  const fromLocal = readLocal(), fromSession = readSession();
  let data: SaveData = fromLocal && fromSession ? mergeSaves(fromLocal, fromSession) : fromLocal ?? fromSession ?? emptySave();

  const write = (): void => {
    clearTimeout(timer); timer = 0;
    let json: string;
    try { json = JSON.stringify(data); } catch { return; }
    try { localStorage.setItem(KEY, json); layers.local = true; } catch { layers.local = false; }
    // Only take window.name when it is free or already ours.
    try { if (!window.name || window.name.startsWith(NAME_PREFIX)) { window.name = NAME_PREFIX + json; layers.session = true; } } catch { layers.session = false; }
    if (adapter && layers.remote === 'ready') { try { adapter.save(data).catch(() => {}); } catch { /* ignore */ } }
  };

  const store: SaveStore = {
    layers,
    get: () => data,
    set(next, urgent = false) {
      data = next;
      if (urgent) write();
      else if (!timer) timer = window.setTimeout(write, DEBOUNCE_MS);
    },
    flush() { write(); },
    clear() {
      data = emptySave();
      clearTimeout(timer); timer = 0;
      try { localStorage.removeItem(KEY); } catch { /* ignore */ }
      try { if (window.name.startsWith(NAME_PREFIX)) window.name = ''; } catch { /* ignore */ }
      if (adapter && layers.remote === 'ready') { try { adapter.save(data).catch(() => {}); } catch { /* ignore */ } }
    },
    attach(a) {
      adapter = a; layers.remote = 'pending';
      let p: Promise<object | null>;
      try { p = Promise.resolve(a.load()); } catch { layers.remote = 'failed'; return; }
      p.then((raw) => {
        layers.remote = 'ready';
        const theirs = sanitizeSave(raw);
        if (theirs) {
          data = mergeSaves(data, theirs);
          listeners.forEach((fn) => { try { fn(data, 'remote'); } catch (err) { console.error('[save]', err); } });
        }
        write();
      }, () => { layers.remote = 'failed'; });
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };

  // Leaving the page (or reloading it for « Rejouer »): write now.
  try {
    addEventListener('pagehide', () => store.flush());
    document.addEventListener('visibilitychange', () => { if (document.hidden) store.flush(); });
  } catch { /* ignore */ }
  return store;
}
