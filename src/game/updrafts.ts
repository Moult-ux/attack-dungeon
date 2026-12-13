/**
 * Updraft visuals (the player module owns the physics): for each `level.updrafts` column, spiral ribbons that
 * climb and loop, golden motes carried upward, a soft turquoise shaft and a rune circle on the ground.
 * Everything is animated in TSL from the shared clock: 2 draw calls here + 2 shared ones (pillars, circles).
 */
import * as THREE from 'three/webgpu';
import { attribute, cos, cross, exp, float, mix, normalize, positionGeometry, sin, smoothstep, step, vec3 } from './tsl';
import type { GameContext } from '../core/types';
import type { Circles, Pillars } from './auras';
import { camPos, camRight, camUp, fxMesh, glowMaterial, hash1, instAttr, PAL, prng, quadGeometry, uDusk, uTime, type N } from './shared';

const SEGMENTS = 30;

export function createUpdrafts(ctx: GameContext, pillars: Pillars, circles: Circles): void {
  const ups = ctx.level.updrafts;
  if (!ups.length) return;
  const rnd = prng(7);
  const density = ctx.quality.density;
  const ribbonsPer = Math.round(8 + 8 * density); // 11 (low) .. 16 (high)
  const motesPer = Math.round(16 + 30 * density);

  // ------------------------------------------------------------ ribbons (one merged strip mesh)
  {
    const pos: number[] = [], u0: number[] = [], u1: number[] = [], index: number[] = [];
    for (const up of ups) {
      for (let r = 0; r < ribbonsPer; r++) {
        // 0 turquoise spiral · 1 gold spiral · 2 thin fast streak of rising air · 3 wide faint sheet of wind
        const kind = r % 8 === 3 ? 3 : r % 4 === 1 ? 2 : r % 3 === 2 ? 1 : 0;
        const seed = rnd() * 10 + r;
        const speed = up.strength * (0.55 + rnd() * 0.35) * (kind === 2 ? 1.5 : 1);
        const turns = kind === 2 ? (rnd() - 0.5) * 0.5 : (1.1 + rnd() * 1.3) * (up.height / 40) * (rnd() < 0.5 ? 1 : -1);
        const base = pos.length / 3;
        for (let s = 0; s <= SEGMENTS; s++) {
          for (const v of [-1, 1]) {
            pos.push(s / SEGMENTS, v, seed);
            u0.push(up.base[0], up.base[1], up.base[2], up.radius);
            u1.push(up.height, speed, turns, kind);
          }
          if (s < SEGMENTS) { const a = base + s * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('aU0', new THREE.BufferAttribute(new Float32Array(u0), 4));
    g.setAttribute('aU1', new THREE.BufferAttribute(new Float32Array(u1), 4));
    g.setIndex(index);

    const q: N = positionGeometry, a0: N = attribute('aU0', 'vec4'), a1: N = attribute('aU1', 'vec4');
    const u: N = q.x, v: N = q.y, seed: N = q.z;
    const height: N = a1.x, kind: N = a1.w;
    const gold: N = step(0.5, kind).mul(step(kind, 1.5));
    const streak: N = step(1.5, kind).mul(step(kind, 2.5));
    const sheet: N = step(2.5, kind);
    const len: N = hash1(seed).mul(0.2).add(0.26).add(streak.mul(0.12)); // ribbon length, as a fraction of the column
    const head: N = seed.mul(13.7).add(uTime.mul(a1.y).div(height)).fract(); // loops 0 -> 1
    const baseAngle: N = seed.mul(20.7).add(uTime.mul(0.35));
    const lane: N = mix(hash1(seed.add(0.37)).mul(0.42).add(0.5), hash1(seed.add(0.37)).mul(0.7).add(0.15), streak);
    const at = (uu: N): { p: N; yN: N } => {
      const yN: N = head.mul(len.add(1)).sub(len).add(uu.mul(len));
      const ang: N = baseAngle.add(yN.mul(a1.z).mul(Math.PI * 2));
      const rad: N = a0.w.mul(lane).mul(sin(yN.mul(11).add(seed.mul(30))).mul(0.12).add(1)).mul(yN.mul(0.3).add(0.85));
      return { p: a0.xyz.add(vec3(cos(ang).mul(rad), yN.mul(height), sin(ang).mul(rad))), yN };
    };
    const here = at(u), ahead = at(u.add(0.03));
    const tangent: N = normalize(ahead.p.sub(here.p));
    const side: N = normalize(cross(tangent, normalize(camPos.sub(here.p))));
    const taper: N = sin(u.mul(Math.PI)).max(0).pow(0.55); // max(0): sin(PI) is slightly negative in float and pow would give NaN
    const width: N = hash1(seed.add(1.9)).mul(0.28).add(0.38).mul(sheet.mul(2.4).add(1)).mul(streak.mul(-0.72).add(1)).mul(taper);
    const m = glowMaterial();
    m.positionNode = here.p.add(side.mul(v).mul(width));

    const column: N = smoothstep(0, 0.07, here.yN).mul(float(1).sub(smoothstep(0.8, 1, here.yN))).toVarying();
    const across: N = float(1).sub(v.mul(v));
    const soft: N = across.mul(mix(float(1), across, sheet));
    const core: N = exp(v.mul(v).mul(-9));
    const along: N = mix(0.3, 1, u.mul(u));
    const tint: N = mix(mix(vec3(0.0, 0.85, 0.66), vec3(1.25, 0.68, 0.03), gold), vec3(0.35, 1.0, 0.9), streak);
    // Ribbons right in front of the lens (the chase camera trails through the column whenever the player enters or
    // leaves it) would fill the screen with additive light: they fade out as they get close.
    const lens: N = smoothstep(1.6, 7.5, camPos.sub(here.p).length()).toVarying();
    const light: N = soft.mul(along).mul(column).mul(lens).mul(sheet.mul(-0.6).add(1).toVarying());
    // A pale hot centre line keeps the ribbons readable against the bright midday sky; at dusk the bloom does that job.
    const hot: N = vec3(0.75, 0.9, 0.8).mul(core.mul(core)).mul(uDusk.mul(-0.6).add(0.75)).mul(float(1).sub(sheet));
    m.colorNode = tint.mul(core.mul(0.5).add(0.8)).add(hot).mul(light).mul(uDusk.mul(0.9).add(1));
    m.opacityNode = light.mul(uDusk.mul(-0.35).add(0.9));
    ctx.scene.add(fxMesh(g, m, 'updraft-ribbons', 25));
  }

  // ------------------------------------------------------------ motes (instanced billboards, looping)
  {
    const count = ups.length * motesPer;
    const g = quadGeometry();
    g.instanceCount = count;
    const m0 = instAttr(g, 'aM0', 4, count); // base xyz, radius
    const m1 = instAttr(g, 'aM1', 4, count); // height, speed, seed, size
    let i = 0;
    for (const up of ups) {
      for (let k = 0; k < motesPer; k++, i++) {
        m0.setXYZW(i, up.base[0], up.base[1], up.base[2], up.radius);
        m1.setXYZW(i, up.height, up.strength * (0.35 + rnd() * 0.5), rnd() * 50, 0.26 + rnd() * 0.3);
      }
    }
    const q: N = positionGeometry, a0: N = attribute('aM0', 'vec4'), a1: N = attribute('aM1', 'vec4');
    const seed: N = a1.z;
    const s: N = seed.add(uTime.mul(a1.y).div(a1.x)).fract();
    const ang: N = seed.mul(40).add(uTime.mul(hash1(seed).add(0.4))).add(s.mul(9));
    const rad: N = a0.w.mul(hash1(seed.add(3.1)).sqrt()).mul(s.mul(0.35).add(0.75));
    const centre: N = a0.xyz.add(vec3(cos(ang).mul(rad), s.mul(a1.x), sin(ang).mul(rad)));
    const fade: N = smoothstep(0, 0.05, s).mul(float(1).sub(smoothstep(0.75, 1, s)));
    const twinkle: N = sin(uTime.mul(9).add(seed.mul(17))).mul(0.35).add(0.65);
    const size: N = a1.w.mul(fade).mul(twinkle.mul(0.4).add(0.8));
    const m = glowMaterial();
    m.positionNode = centre.add(camRight.mul(q.x).add(camUp.mul(q.y)).mul(size));
    const r2: N = q.x.mul(q.x).add(q.y.mul(q.y));
    const dot: N = exp(r2.mul(-5)).sub(0.0067).max(0);
    const cross4: N = exp(q.y.abs().mul(-22)).mul(exp(q.x.abs().mul(-3.5))).add(exp(q.x.abs().mul(-22)).mul(exp(q.y.abs().mul(-3.5)))).mul(float(1).sub(r2.min(1)));
    const tint: N = mix(vec3(1.7, 0.85, 0.05), vec3(0.05, 1.1, 1.3), step(0.7, hash1(seed.add(8.8))));
    const lens: N = smoothstep(1.2, 4.5, camPos.sub(centre).length()).toVarying(); // same near-lens fade as the ribbons
    const light: N = dot.add(cross4.mul(0.8)).mul(twinkle.toVarying()).mul(lens);
    m.colorNode = tint.mul(light).mul(uDusk.mul(0.4).add(1));
    m.opacityNode = dot.mul(0.7).mul(lens);
    ctx.scene.add(fxMesh(g, m, 'updraft-motes', 26));
  }

  // ------------------------------------------------------------ shaft of light + rune circle
  ups.forEach((up, i) => {
    const [x, y, z] = up.base;
    pillars.add(x, y, z, up.height * 1.08, up.radius * 2.3, [0.0, 1.0, 0.78], { nearStart: up.radius * 1.5, nearEnd: up.radius * 1.5 + 9 });
    circles.add(x, y + 0.08, z, up.radius * 1.12, [0, 1, 0], PAL.turquoise, PAL.gold, 20, 0.21 + i * 0.31);
  });
}
