/**
 * World-owned layout decisions derived from the level data: the exact shape of every island top
 * (outline, height field, painted masks), the bridge deck curve and the rim pools that feed the waterfalls.
 * Render meshes, colliders, vegetation and water all sample these same functions so they always agree.
 */
import type { Bridge, Island, LevelData } from '../core/level';
import { ARENA_FENCE_RADIUS, ARENA_GATE_ANGLES } from '../core/level-arene';
import { clamp, hashString, makeAngularNoise, mulberry32, smooth, vnoise3 } from './util';

// ---------------------------------------------------------------- bridges
export const BRIDGE_SAG = 0.7;

export interface BridgeCurve {
  def: Bridge;
  /** horizontal length (m) and unit direction from → to in xz */
  length: number; dx: number; dz: number;
  /** Deck surface point at arc parameter s ∈ [0,1] (from → to). */
  point(s: number): [number, number, number];
  /** Deck height at horizontal distance `d` metres from `from` (extrapolates the end slopes). */
  heightAt(d: number): number;
}

export function makeBridgeCurve(b: Bridge): BridgeCurve {
  const [x0, y0, z0] = b.from, [x1, y1, z1] = b.to;
  const length = Math.hypot(x1 - x0, z1 - z0);
  const dx = (x1 - x0) / length, dz = (z1 - z0) / length;
  const yAt = (s: number) => y0 + (y1 - y0) * s - BRIDGE_SAG * 4 * s * (1 - s);
  return {
    def: b, length, dx, dz,
    point: (s) => [x0 + (x1 - x0) * s, yAt(s), z0 + (z1 - z0) * s],
    heightAt: (d) => {
      const s = d / length;
      if (s < 0) return y0 + ((y1 - y0) - BRIDGE_SAG * 4) * s;
      if (s > 1) return y1 + ((y1 - y0) + BRIDGE_SAG * 4) * (s - 1);
      return yAt(s);
    },
  };
}

// ---------------------------------------------------------------- pools / waterfalls
export interface Pool {
  island: string;
  /** world centre of the basin and its radius */
  x: number; z: number; r: number;
  /** outward unit direction (xz) the water leaves in, and the lip point on the rim */
  ox: number; oz: number; lipX: number; lipZ: number; lipY: number;
  /** water surface height */
  waterY: number;
  /** width of the fall at the lip */
  width: number;
}

/** Which islands get a rim spring + waterfall, and in which direction (degrees, x = cos, z = sin). */
const POOL_SPECS: { island: string; angle: number; r: number; width: number }[] = [
  { island: 'citadel', angle: -73, r: 2.5, width: 2.6 },
  { island: 'garden', angle: 128, r: 2.0, width: 2.0 },
  { island: 'mill', angle: 64, r: 1.7, width: 1.6 },
];

// ---------------------------------------------------------------- island shapes
export interface IslandShape {
  def: Island;
  seed: number;
  /** small bare floating stepping stone */
  floating: boolean;
  /** Outer radius of the top surface at angle a (x = cos a, z = sin a, relative to the island centre). */
  rim(a: number): number;
  /** Height of the top surface at world (x, z); valid inside the rim. */
  height(x: number, z: number): number;
  /** Painted masks at world (x, z): cobbles (citadel plaza + lanes), dirt (paths, worn patches), bare stone, wet (pool bed). */
  masks(x: number, z: number): { cobble: number; dirt: number; stone: number; wet: number; rimT: number };
  pool: Pool | null;
  /** depth below topY at which the rock body ends (below the clouds, or the tip of a floating stone) */
  depth: number;
}

/**
 * « L'Arène des Zombies »: the flagstone paths from the central dais to the gates of the fence (polylines in world xz).
 * Straight, except the one toward 0° which bends around the inner grave on that axis. Shared with city/arene.ts.
 */
export function arenaPaths(I: { x: number; z: number }, fenceR: number, gates: readonly number[]): [number, number][][] {
  const P = (deg: number, r: number): [number, number] => [I.x + Math.cos((deg * Math.PI) / 180) * r, I.z + Math.sin((deg * Math.PI) / 180) * r];
  return gates.map((g) => (((g % 360) + 360) % 360 === 0
    ? [P(g, 3.6), P(g - 14, 9.5), P(g - 11, 14.2), P(g, 17.5), P(g, fenceR)]
    : [P(g, 3.6), P(g, fenceR)]));
}

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax, vz = bz - az, wx = px - ax, wz = pz - az;
  const t = clamp((wx * vx + wz * vz) / (vx * vx + vz * vz || 1), 0, 1);
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

export interface WorldLayout {
  shapes: IslandShape[];
  shapeById: Map<string, IslandShape>;
  bridges: BridgeCurve[];
  pools: Pool[];
  /** Height of the walkable island top under (x, z), or null over open air. */
  groundAt(x: number, z: number): { y: number; shape: IslandShape } | null;
}

export function createLayout(level: LevelData): WorldLayout {
  const bridges = level.bridges.map(makeBridgeCurve);
  const shapes: IslandShape[] = [];

  for (const def of level.islands) {
    const seed = hashString(def.id);
    const rng = mulberry32(seed);
    const floating = def.theme === 'rock';
    const outline = makeAngularNoise(rng, floating ? [2, 3, 5] : [2, 3, 4, 5, 7, 9, 13], 0.78);
    const spec = POOL_SPECS.find((p) => p.island === def.id) ?? null;
    const poolA = spec ? (spec.angle * Math.PI) / 180 : 0;
    // centre of the basin: just outside the guaranteed flat disc, on a small promontory of the rim
    const poolC = spec ? def.flatRadius + spec.r * 0.85 : 0;
    const promW = spec ? (spec.r * 1.7) / poolC : 1;
    const baseRim = floating ? def.radius : def.radius * 0.96;
    // the arena is a round island (its fence ring runs close to the rim)
    const amp = floating ? 0.1 : def.theme === 'arene' ? 0.03 : 0.085;

    const angDiff = (a: number, b: number) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
    const rim = (a: number) => {
      let r = Math.max(def.flatRadius + (floating ? 0.55 : 1.3), baseRim * (1 + amp * outline(a)));
      if (spec) {
        const d = angDiff(a, poolA) / promW;
        const need = poolC + spec.r + 1.15;
        if (need > r) r += (need - r) * Math.exp(-d * d);
      }
      return r;
    };

    let pool: Pool | null = null;
    if (spec) {
      const ox = Math.cos(poolA), oz = Math.sin(poolA);
      const lipR = rim(poolA);
      pool = {
        island: def.id, x: def.x + ox * poolC, z: def.z + oz * poolC, r: spec.r, ox, oz,
        lipX: def.x + ox * lipR, lipZ: def.z + oz * lipR, lipY: def.topY - 0.2, waterY: def.topY - 0.13, width: spec.width,
      };
    }

    // bridges that touch this island
    const ends = bridges.flatMap((b) => {
      const out: { b: BridgeCurve; x: number; z: number; upper: boolean; sign: 1 | -1 }[] = [];
      const near = (p: readonly number[]) => Math.hypot(p[0] - def.x, p[2] - def.z) < def.radius + 2;
      if (near(b.def.from)) out.push({ b, x: b.def.from[0], z: b.def.from[2], upper: b.def.from[1] >= b.def.to[1], sign: 1 });
      if (near(b.def.to)) out.push({ b, x: b.def.to[0], z: b.def.to[2], upper: b.def.to[1] > b.def.from[1], sign: -1 });
      return out;
    });

    const dropMax = floating ? 0.22 : clamp(def.radius * 0.035, 0.35, 0.8);
    const height = (x: number, z: number) => {
      const lx = x - def.x, lz = z - def.z, r = Math.hypot(lx, lz), a = Math.atan2(lz, lx);
      let y = def.topY;
      let keep = 0; // 1 = keep the ground level (pool promontory)
      if (pool) {
        const dp = Math.hypot(x - pool.x, z - pool.z);
        keep = smooth(pool.r + 2.4, pool.r + 0.6, dp);
        // basin
        y -= 0.34 * smooth(pool.r, pool.r * 0.45, dp);
        // spillway toward the lip
        const along = (x - pool.x) * pool.ox + (z - pool.z) * pool.oz, side = Math.abs(-(x - pool.x) * pool.oz + (z - pool.z) * pool.ox);
        if (along > 0) y = Math.min(y, def.topY - 0.3 * smooth(pool.width * 0.5 + 0.3, pool.width * 0.5 - 0.2, side));
      }
      if (r > def.flatRadius) {
        const R = rim(a), t = clamp((r - def.flatRadius) / Math.max(R - def.flatRadius, 0.01), 0, 1);
        const bumps = floating ? 0 : (vnoise3(x * 0.45, z * 0.45, 3.3, seed) - 0.5) * 0.3;
        y -= (dropMax * t * t - bumps * t * (1 - t * 0.5)) * (1 - keep);
      }
      // trodden ramp leading down onto a descending bridge
      for (const e of ends) {
        if (!e.upper) continue;
        const d = ((x - e.x) * e.b.dx + (z - e.z) * e.b.dz) * e.sign;
        const lat = Math.abs(-(x - e.x) * e.b.dz + (z - e.z) * e.b.dx);
        const hw = e.b.def.width / 2;
        if (d > -1.2 && lat < hw + 1.3) {
          const deck = e.b.heightAt(e.sign > 0 ? d : e.b.length - d) - 0.1;
          const blend = smooth(hw + 1.3, hw + 0.35, lat) * smooth(-1.2, 0.1, d);
          y = y + (Math.min(y, deck) - y) * blend;
        }
      }
      return y;
    };

    const patchNoise = makeAngularNoise(rng, [2, 3, 5, 8], 0.8);
    const isCitadel = def.theme === 'citadel';
    // « La Nuit des Zombies »: the hamlet's cobbled square and its lane to the watchtower, the soft earth of the graves,
    // the furrows of the pumpkin patch, the flagstones of the ruined chapel
    const zl = level.zombies;
    const night = !!zl && (def.theme === 'hameau' || def.theme === 'cimetiere' || def.theme === 'potager' || def.theme === 'chapelle' || def.theme === 'arene');
    // « L'Arène des Zombies »: flagstones around the dais and along the paths to the gates, a gravel strip at the foot
    // of the fence, soft earth on every grave a zombie rises from, a few trodden patches
    const arena = def.theme === 'arene' && zl ? { paths: arenaPaths(def, ARENA_FENCE_RADIUS, ARENA_GATE_ANGLES) } : null;
    const nightMasks = (x: number, z: number, r: number, a: number, cobble: number, dirt: number) => {
      if (def.theme === 'hameau') {
        const pr = 8.6 + 0.9 * patchNoise(a);
        cobble = smooth(pr + 0.8, pr - 0.8, r);
        const t = level.tower;
        const towerLane = distToSegment(x, z, def.x, def.z, t.base[0], t.base[2]);
        cobble = Math.max(cobble, smooth(1.9, 1.0, towerLane) * smooth(t.radius + 0.4, t.radius + 1.4, Math.hypot(x - t.base[0], z - t.base[2])));
        dirt *= smooth(pr - 0.6, pr + 0.8, r); // the square is paved, not trodden
      } else if (arena && zl) {
        const t = level.tower;
        const dr = Math.hypot(x - t.base[0], z - t.base[2]);
        const pr = t.platformRadius + 2.1 + 0.5 * patchNoise(a * 2);
        cobble = smooth(pr + 0.5, pr - 0.5, dr);
        let dp = Infinity;
        for (const p of arena.paths) for (let i = 0; i < p.length - 1; i++) dp = Math.min(dp, distToSegment(x, z, p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]));
        cobble = Math.max(cobble, smooth(1.25, 0.8, dp + 0.2 * patchNoise(a * 9 + r)));
        dirt = 0.55 * smooth(0.6, 0.78, vnoise3(x * 0.11, z * 0.11, 1.7, seed)) * smooth(pr, pr + 1.5, dr);
        dirt = Math.max(dirt, 0.7 * smooth(2.2, 1.3, dp)); // worn edges of the paths
        const fr = ARENA_FENCE_RADIUS;
        cobble = Math.max(cobble, 0.85 * smooth(1.0, 0.55, Math.abs(r - fr) + 0.15 * patchNoise(a * 5)));
        for (const sp of zl.spawns) if (sp.island === def.id) dirt = Math.max(dirt, smooth(1.4, 0.75, Math.hypot(x - sp.position[0], z - sp.position[2])));
      } else if (def.theme === 'cimetiere' && zl) {
        // a soft-earth patch at every grave a zombie rises from, and the path from the gate to the crypt
        for (const sp of zl.spawns) if (sp.island === def.id) dirt = Math.max(dirt, smooth(1.35, 0.7, Math.hypot(x - sp.position[0], z - sp.position[2])));
        const crypt = zl.caches.find((c) => c.island === def.id);
        if (crypt) dirt = Math.max(dirt, 0.8 * smooth(1.6, 0.6, distToSegment(x, z, def.x, def.z, crypt.position[0], crypt.position[2])));
      } else if (def.theme === 'potager') {
        for (const deg of [110, 130, 150, 350, 10]) {
          const ux = Math.cos((deg * Math.PI) / 180), uz = Math.sin((deg * Math.PI) / 180);
          const along = (x - def.x) * ux + (z - def.z) * uz, lat = Math.abs(-(x - def.x) * uz + (z - def.z) * ux);
          if (along > 2.6 && along < 10.4) dirt = Math.max(dirt, 0.95 * smooth(1.0, 0.45, lat) * smooth(2.6, 3.4, along) * smooth(10.4, 9.6, along));
        }
      } else if (def.theme === 'chapelle' && zl) {
        const c = zl.caches.find((k) => k.island === def.id);
        const cx = c ? c.position[0] : def.x;
        const inX = smooth(2.9, 2.3, Math.abs(x - cx)), inZ = smooth(-5.9, -5.0, z - def.z) * smooth(8.2, 7.4, z - def.z);
        cobble = Math.max(cobble, inX * inZ * (0.75 + 0.25 * patchNoise(a * 3)));
        dirt = Math.max(dirt, 0.6 * smooth(2.2, 0.8, distToSegment(x, z, cx, def.z - 5.5, def.x + 6.5, def.z - 2)));
      }
      return { cobble, dirt };
    };
    const masks = (x: number, z: number) => {
      const lx = x - def.x, lz = z - def.z, r = Math.hypot(lx, lz), a = Math.atan2(lz, lx);
      const R = rim(a);
      const rimT = clamp((r - def.flatRadius) / Math.max(R - def.flatRadius, 0.01), 0, 1);
      let cobble = 0, dirt = 0, wet = 0;
      const stone = floating ? 1 : 0;
      if (isCitadel) {
        const pr = 13.6 + 1.1 * patchNoise(a);
        cobble = smooth(pr + 0.9, pr - 0.9, r);
        for (const e of ends) {
          const d = distToSegment(x, z, def.x, def.z, e.x + (e.x - def.x) * 0.12, e.z + (e.z - def.z) * 0.12);
          cobble = Math.max(cobble, smooth(e.b.def.width * 0.5 + 1.1, e.b.def.width * 0.5 - 0.1, d));
        }
      } else if (!floating) {
        // worn patch in the middle + paths to bridge ends
        const pr = def.flatRadius * (0.3 + 0.08 * patchNoise(a));
        dirt = smooth(pr + 1.6, pr - 1.2, r) * 0.85;
        for (const e of ends) {
          const d = distToSegment(x, z, def.x, def.z, e.x + (e.x - def.x) * 0.25, e.z + (e.z - def.z) * 0.25);
          dirt = Math.max(dirt, smooth(2.1, 0.7, d));
        }
      }
      if (night) ({ cobble, dirt } = nightMasks(x, z, r, a, cobble, dirt));
      if (pool) {
        const dp = Math.hypot(x - pool.x, z - pool.z);
        wet = smooth(pool.r + 0.9, pool.r - 0.2, dp);
        const along = (x - pool.x) * pool.ox + (z - pool.z) * pool.oz, side = Math.abs(-(x - pool.x) * pool.oz + (z - pool.z) * pool.ox);
        if (along > 0) wet = Math.max(wet, smooth(pool.width * 0.5 + 0.7, pool.width * 0.5, side));
      }
      return { cobble, dirt, stone, wet, rimT };
    };

    const depth = floating ? 6.5 + rng() * 2.5 : def.topY - level.cloudY + 9;
    shapes.push({ def, seed, floating, rim, height, masks, pool, depth });
  }

  const shapeById = new Map(shapes.map((s) => [s.def.id, s]));
  const groundAt = (x: number, z: number) => {
    for (const s of shapes) {
      const lx = x - s.def.x, lz = z - s.def.z, r = Math.hypot(lx, lz);
      if (r > s.def.radius * 1.35 + 4) continue;
      if (r <= s.rim(Math.atan2(lz, lx))) return { y: s.height(x, z), shape: s };
    }
    return null;
  };
  return { shapes, shapeById, bridges, pools: shapes.flatMap((s) => (s.pool ? [s.pool] : [])), groundAt };
}
