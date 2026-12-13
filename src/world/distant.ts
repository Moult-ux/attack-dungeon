/**
 * Depth dressing far beyond the playable archipelago: rock spires rising from the cloud sea and a few floating
 * islets, as pale faceted silhouettes. One static merged mesh, self-shaded and hazed toward the sky colour.
 */
import * as THREE from 'three/webgpu';
import { Fn, attribute, normalWorld, dot, max, mix, float } from 'three/tsl';
import type { GameContext } from '../core/types';
import type { Atmosphere } from './atmosphere';
import { Builder, lin, makeAngularNoise, mixc, mulberry32, mulc } from './util';

type V3 = [number, number, number];

export function createDistant(ctx: GameContext, atmo: Atmosphere): void {
  const { u } = atmo;
  const rng = mulberry32(20261213);
  const b = new Builder();
  const cloudY = ctx.level.cloudY;
  const ROCK = lin(0xa9998c), VIOLET = lin(0x8a80b4), GRASSC = lin(0x74c04f);
  const count = ctx.quality.tier === 'low' ? 18 : 28;

  const lathe = (cx: number, cz: number, topY: number, botY: number, seg: number, rings: number, radius: (a: number, f: number) => number, flatTop: boolean, closeBottom: boolean) => {
    const ang: number[] = [];
    for (let i = 0; i < seg; i++) ang.push(((i + (rng() - 0.5) * 0.5) / seg) * Math.PI * 2);
    const pt = (i: number, k: number): V3 => {
      const f = k / rings, a = ang[i % seg], r = radius(a, f);
      return [cx + Math.cos(a) * r, topY + (botY - topY) * f, cz + Math.sin(a) * r];
    };
    for (let k = 0; k < rings; k++) for (let i = 0; i < seg; i++) {
      const f = (k + 0.5) / rings;
      const c = mulc(mixc(ROCK, VIOLET, Math.min(1, f * 1.2)), 0.9 + rng() * 0.2);
      b.quad(pt(i, k), pt(i + 1, k), pt(i + 1, k + 1), pt(i, k + 1), c);
    }
    const top: V3 = [cx, topY + (flatTop ? 0.5 : radius(0, 0) * 0.9), cz];
    for (let i = 0; i < seg; i++) b.tri(top, pt(i + 1, 0), pt(i, 0), flatTop ? mulc(GRASSC, 0.9 + rng() * 0.2) : mulc(ROCK, 1.05));
    if (closeBottom) { const bot: V3 = [cx, botY - radius(0, 1) * 0.55, cz]; for (let i = 0; i < seg; i++) b.tri(bot, pt(i, rings), pt(i + 1, rings), mulc(VIOLET, 0.9)); }
  };

  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rng() * 0.2, kind = rng(), d = kind < 0.8 ? 230 + rng() * 540 : 420 + rng() * 340;
    const cx = Math.cos(a) * d, cz = Math.sin(a) * d;
    const col = makeAngularNoise(rng, [2, 3, 5], 0.8);
    if (kind < 0.8) {
      // spire: sometimes mushroom-capped with a green top like the playable ones
      const top = 22 + rng() * 60 + d * 0.04, r0 = 10 + rng() * 16, capped = rng() < 0.55, neck = 0.45 + rng() * 0.2;
      lathe(cx, cz, top, cloudY - 12, 9, 7, (aa, f) => {
        const prof = capped ? (f < 0.08 ? 1 : neck + (1 - neck) * Math.pow(Math.max(0, 1 - (f - 0.08) * 4), 2) + 0.25 * f * f) : 0.4 + 0.6 * Math.pow(f, 0.7) + (Math.floor(f * 5) % 2) * 0.06;
        return r0 * prof * (1 + 0.18 * col(aa + f * 2));
      }, capped, false);
      if (rng() < 0.5) {
        // a companion needle
        const a2 = rng() * Math.PI * 2, r1 = r0 * (0.3 + rng() * 0.2);
        lathe(cx + Math.cos(a2) * r0 * 1.1, cz + Math.sin(a2) * r0 * 1.1, top * (0.4 + rng() * 0.3), cloudY - 12, 7, 5, (aa, f) => r1 * (0.2 + 0.8 * Math.pow(f, 0.7)) * (1 + 0.15 * col(aa)), false, false);
      }
    } else {
      // floating islet low on the horizon: flat green top, chunky stepped underside, a pebble or two in tow
      const y = 30 + rng() * 55, r0 = 9 + rng() * 12, depth = r0 * (0.75 + rng() * 0.5);
      const step = makeAngularNoise(rng, [3, 4], 0.9);
      lathe(cx, cz, y, y - depth, 10, 5, (aa, f) => r0 * Math.max(0.2, (1 - Math.pow(f, 2.1) * 0.72) * (1 + 0.14 * col(aa)) * (1 + 0.1 * step(aa + f * 9) * (f > 0.1 ? 1 : 0))), true, true);
      const a2 = rng() * Math.PI * 2, r1 = r0 * 0.28;
      lathe(cx + Math.cos(a2) * r0 * 1.5, cz + Math.sin(a2) * r0 * 1.5, y - r0 * 0.4, y - r0 * 0.4 - r1 * 2, 6, 3, (aa, f) => r1 * (1 - f * 0.7) * (1 + 0.2 * col(aa)), true, true);
    }
  }

  const mat = new THREE.MeshBasicNodeMaterial({ fog: false });
  mat.colorNode = Fn(() => {
    const base = attribute('color', 'vec3');
    const ndl = max(dot(normalWorld, u.sunDir), 0.0);
    const sky = normalWorld.y.mul(0.5).add(0.5);
    const lit = base.mul(u.sunColor.mul(u.sunStrength).mul(ndl).mul(0.95).add(u.ambient.mul(mix(float(0.55), float(1.0), sky)).mul(0.6)));
    return atmo.applyHaze(lit, 0.85);
  })();
  const mesh = new THREE.Mesh(b.build(), mat);
  mesh.name = 'world:distant';
  mesh.matrixAutoUpdate = false;
  ctx.scene.add(mesh);
}
