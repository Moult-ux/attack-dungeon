import type { EventBus, GameEvents } from './types';

export function createEventBus(): EventBus {
  const map = new Map<string, Set<(e: any) => void>>();
  return {
    on(type, fn) {
      let set = map.get(type);
      if (!set) map.set(type, (set = new Set()));
      set.add(fn as any);
      return () => set!.delete(fn as any);
    },
    emit<K extends keyof GameEvents>(type: K, e: GameEvents[K]) {
      map.get(type)?.forEach((fn) => {
        try { fn(e); } catch (err) { console.error(`[events] ${type}`, err); }
      });
    },
  };
}
