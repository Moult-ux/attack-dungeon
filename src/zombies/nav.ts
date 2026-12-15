/**
 * Where a zombie may walk: the islands of `ctx.level` joined by its bridges (a tiny graph, precomputed once).
 * Zombies never jump between islands: from island A to island B they walk to the end of the next bridge on the
 * shortest route, cross it along its axis, and carry on. An island with no bridge (the chapel) is only reached by the
 * zombies that spawn there.
 */
import type { Bridge, Island, LevelData } from '../core/level';

export interface BridgeEnd { bridge: number; /** +1: this island holds `from` (walk from → to), -1: it holds `to` */ dir: 1 | -1 }

export class Nav {
  readonly islands: readonly Island[];
  readonly bridges: readonly Bridge[];
  /** Island index at each end of each bridge: [from, to]. */
  readonly ends: [number, number][];
  /** next[a][b] = first bridge to take from island a toward island b (null: same island or unreachable). */
  private readonly next: (BridgeEnd | null)[][];
  private readonly reach: boolean[][];

  constructor(level: LevelData) {
    this.islands = level.islands;
    this.bridges = level.bridges;
    const nearest = (x: number, z: number) => {
      let best = 0, bd = Infinity;
      this.islands.forEach((isl, i) => { const d = Math.hypot(isl.x - x, isl.z - z) - isl.radius; if (d < bd) { bd = d; best = i; } });
      return best;
    };
    this.ends = this.bridges.map((b) => [nearest(b.from[0], b.from[2]), nearest(b.to[0], b.to[2])]);
    const n = this.islands.length;
    this.next = Array.from({ length: n }, () => Array<BridgeEnd | null>(n).fill(null));
    this.reach = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => i === j));
    // BFS from every island: remember the first bridge of each route
    for (let a = 0; a < n; a++) {
      const first: (BridgeEnd | null)[] = Array(n).fill(null);
      const seen = new Set([a]);
      const queue = [a];
      while (queue.length) {
        const i = queue.shift()!;
        this.ends.forEach(([f, t], bi) => {
          const j = f === i ? t : t === i ? f : -1;
          if (j < 0 || seen.has(j)) return;
          seen.add(j);
          first[j] = i === a ? { bridge: bi, dir: f === i ? 1 : -1 } : first[i];
          queue.push(j);
        });
      }
      for (const j of seen) { this.reach[a][j] = true; this.next[a][j] = first[j]; }
    }
  }

  reachable(a: number, b: number): boolean { return a >= 0 && b >= 0 && this.reach[a][b]; }
  route(a: number, b: number): BridgeEnd | null { return a >= 0 && b >= 0 ? this.next[a][b] : null; }

  /** Island whose top (x, y, z) stands on, or -1. */
  islandAt(x: number, y: number, z: number): number {
    let best = -1, bd = Infinity;
    for (let i = 0; i < this.islands.length; i++) {
      const isl = this.islands[i];
      const d = Math.hypot(x - isl.x, z - isl.z);
      if (d <= isl.radius + 0.5 && y > isl.topY - 4 && d < bd) { bd = d; best = i; }
    }
    return best;
  }

  /** Bridge under (x, y, z) (between its two ends, within its width), or -1. Fills `t` (0 at `from` … 1 at `to`). */
  bridgeAt(x: number, y: number, z: number, out?: { t: number; lateral: number }): number {
    for (let i = 0; i < this.bridges.length; i++) {
      const b = this.bridges[i];
      const dx = b.to[0] - b.from[0], dz = b.to[2] - b.from[2], len2 = dx * dx + dz * dz;
      const t = ((x - b.from[0]) * dx + (z - b.from[2]) * dz) / len2;
      if (t < 0 || t > 1) continue;
      const len = Math.sqrt(len2);
      const lateral = ((x - b.from[0]) * dz - (z - b.from[2]) * dx) / len;
      const by = b.from[1] + (b.to[1] - b.from[1]) * t;
      if (Math.abs(lateral) <= b.width / 2 + 0.6 && Math.abs(y - by) < 3) { if (out) { out.t = t; out.lateral = lateral; } return i; }
    }
    return -1;
  }

  /** The end of bridge `b` that lies on island `island` (dir +1 = `from`). */
  end(b: number, dir: 1 | -1): readonly [number, number, number] {
    const br = this.bridges[b];
    return dir === 1 ? br.from : br.to;
  }
}
