/**
 * Springs and waterfalls: each rim pool (see layout.ts) gets a rippling water surface, a spillway, a stylised
 * scrolling sheet that arcs off the lip and dissolves on its way down to the cloud sea, and soft mist.
 * 3 draw calls in total (surfaces, sheets, mist), all unlit-but-tinted so they follow the time of day.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, positionGeometry, positionWorld, uv, texture, mix, smoothstep, color, vec2, vec3, vec4, float, sin, fract, cameraWorldMatrix, max, pow, step,
} from 'three/tsl';
import type { GameContext } from '../core/types';
import type { Atmosphere } from './atmosphere';
import type { Pool, WorldLayout } from './layout';
import { getNoiseTexture, mulberry32 } from './util';
import { sstep } from './tsl';

type Node = any;
const v4 = vec4 as (...a: Node[]) => Node;

export function createWater(ctx: GameContext, atmo: Atmosphere, layout: WorldLayout): void {
  const pools = layout.pools;
  if (!pools.length) return;
  const { u } = atmo;
  const noise = getNoiseTexture();
  const cloudY = ctx.level.cloudY;
  /** light arriving on water: sky fill + sun, never above 1 so foam does not bloom */
  const light: Node = u.ambient.mul(0.42).add(u.sunColor.mul(u.sunStrength).mul(0.5));

  // ---------------------------------------------------------------- pool surfaces + spillways
  {
    const pos: number[] = [], uvs: number[] = [], flow: number[] = [], idx: number[] = [];
    for (const p of pools) {
      // disc: uv.x = 0 centre .. 1 shore
      const base = pos.length / 3, SEG = 20, R = p.r + 0.3;
      pos.push(p.x, p.waterY, p.z); uvs.push(0, 0); flow.push(p.ox, p.oz);
      for (let i = 0; i < SEG; i++) {
        const a = (i / SEG) * Math.PI * 2;
        pos.push(p.x + Math.cos(a) * R * 0.55, p.waterY, p.z + Math.sin(a) * R * 0.55); uvs.push(0.55, 0); flow.push(p.ox, p.oz);
      }
      for (let i = 0; i < SEG; i++) {
        const a = (i / SEG) * Math.PI * 2;
        pos.push(p.x + Math.cos(a) * R, p.waterY, p.z + Math.sin(a) * R); uvs.push(1, 0); flow.push(p.ox, p.oz);
      }
      for (let i = 0; i < SEG; i++) {
        const j = (i + 1) % SEG;
        idx.push(base, base + 1 + j, base + 1 + i);
        idx.push(base + 1 + i, base + 1 + j, base + 1 + SEG + j, base + 1 + i, base + 1 + SEG + j, base + 1 + SEG + i);
      }
      // spillway strip from the middle of the pool to the lip; uv.y > 0 marks the channel (faster flow)
      const len = Math.hypot(p.lipX - p.x, p.lipZ - p.z) + 0.12, hw = p.width / 2 + 0.05, lx = -p.oz, lz = p.ox, N = 4;
      const sb = pos.length / 3;
      for (let i = 0; i <= N; i++) {
        const f = i / N, d = p.r * 0.5 + (len - p.r * 0.5) * f, y = p.waterY + (p.lipY - p.waterY) * f * f + 0.012;
        for (const side of [-1, 0, 1]) {
          pos.push(p.x + p.ox * d + lx * hw * side, y, p.z + p.oz * d + lz * hw * side);
          uvs.push(Math.abs(side) * (0.55 + 0.45 * f) , 0.25 + f * 0.75); flow.push(p.ox, p.oz);
        }
      }
      for (let i = 0; i < N; i++) for (let k = 0; k < 2; k++) {
        const a = sb + i * 3 + k, b = a + 1, c = a + 3, d = a + 4;
        idx.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('flow', new THREE.Float32BufferAttribute(flow, 2));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const out = Fn(() => {
      const p = positionWorld.xz;
      const fl = attribute('flow', 'vec2');
      const shore = uv().x, chan = uv().y;
      const speed = mix(float(0.12), float(0.55), chan);
      const t = u.time.mul(speed);
      const r1 = texture(noise, p.mul(0.23).sub(fl.mul(t))).r;
      const r2 = texture(noise, p.mul(0.51).sub(fl.mul(t.mul(1.6))).add(vec2(0.3, 0.7))).b;
      const rip = r1.mul(0.6).add(r2.mul(0.4));
      const deep = color(0x2fa9c9), shallow = color(0x8fe6df);
      const col = mix(deep, shallow, smoothstep(0.25, 1.0, shore).mul(0.7).add(rip.sub(0.5).mul(0.4)).clamp(0, 1)).toVar();
      // foam: along the shore and streaking down the spillway
      const foam = smoothstep(0.8, 0.99, shore.add(rip.sub(0.5).mul(0.3))).add(smoothstep(0.6, 0.78, rip).mul(chan).mul(0.85)).add(smoothstep(0.7, 0.82, rip).mul(0.25)).clamp(0, 1);
      col.assign(mix(col, vec3(1.0), foam.mul(0.9)));
      // sun sparkle
      const spark = pow(max(r2.mul(r1).mul(2.0), 0.0), 8.0).mul(1.2);
      const lit = col.mul(light).add(u.sunColor.mul(spark));
      const alpha = mix(float(0.74), float(0.95), foam).mul(sstep(1.0, 0.9, shore.mul(step(chan, float(0.01)))));
      return v4(lit, alpha);
    })();
    mat.colorNode = out.rgb;
    mat.opacityNode = out.a;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'world:pools';
    mesh.matrixAutoUpdate = false; mesh.renderOrder = 1;
    ctx.scene.add(mesh);
  }

  // ---------------------------------------------------------------- falling sheets
  const fallPath = (p: Pool, d: number): [number, number, number] => {
    // ballistic arc: leaves the lip horizontally at v0, d = metres fallen
    const out = 1.5 * Math.sqrt((2 * d) / 9.8) + 0.02;
    return [p.lipX + p.ox * out, p.lipY - d, p.lipZ + p.oz * out];
  };
  {
    const pos: number[] = [], uvs: number[] = [], aux: number[] = [], idx: number[] = [];
    const COLS = 4;
    for (const p of pools) {
      const total = p.lipY - (cloudY - 3);
      const rows: number[] = [];
      for (let i = 0; i <= 26; i++) rows.push(total * Math.pow(i / 26, 1.9));
      const base = pos.length / 3;
      const lx = -p.oz, lz = p.ox;
      rows.forEach((d) => {
        const c = fallPath(p, d);
        const widen = 1 + 0.9 * smoothTo(d / total);
        for (let k = 0; k <= COLS; k++) {
          const f = k / COLS, side = (f - 0.5) * p.width * widen;
          // slightly convex sheet so it catches the light like a volume
          const bulge = (1 - (2 * f - 1) ** 2) * (0.12 + d * 0.012);
          pos.push(c[0] + lx * side + p.ox * bulge, c[1], c[2] + lz * side + p.oz * bulge);
          uvs.push(f, d); aux.push(d / total, p.width);
        }
      });
      for (let i = 0; i < rows.length - 1; i++) for (let k = 0; k < COLS; k++) {
        const a = base + i * (COLS + 1) + k, b = a + 1, c = a + COLS + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('aux', new THREE.Float32BufferAttribute(aux, 2));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const out = Fn(() => {
      const across = uv().x, d = uv().y, f = attribute('aux', 'vec2').x;
      // water accelerates: scroll faster and stretch the streaks further down
      const v: Node = d.mul(0.07).sub(u.time.mul(0.55)).sub(f.mul(u.time).mul(0.25));
      const n1 = texture(noise, vec2(across.mul(0.9).add(0.13), v)).r;
      const n2 = texture(noise, vec2(across.mul(2.1), v.mul(1.9).add(0.37))).b;
      const n3 = texture(noise, vec2(across.mul(0.45).add(0.6), v.mul(0.55))).g;
      const streak = n1.mul(0.55).add(n2.mul(0.45));
      const white = smoothstep(0.38, 0.72, streak.add(f.mul(0.35)));
      const body = mix(color(0x58c4e0), color(0xc9f4ff), n3);
      const col = mix(body, vec3(1.0), white).mul(light);
      // solid at the lip, torn into ribbons and then spray as it falls; soft edges
      const edge = smoothstep(0.0, 0.2, across).mul(sstep(1.0, 0.8, across));
      const torn = mix(float(1), smoothstep(0.3, 0.62, streak.add(n3.mul(0.35))), smoothstep(0.04, 0.5, f));
      const fadeOut = sstep(1.0, 0.72, f);
      const alpha = edge.mul(torn).mul(fadeOut).mul(mix(float(0.92), float(0.62), smoothstep(0.1, 0.8, f)));
      return v4(col, alpha);
    })();
    mat.colorNode = out.rgb;
    mat.opacityNode = out.a;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'world:waterfalls';
    mesh.matrixAutoUpdate = false; mesh.renderOrder = 2;
    ctx.scene.add(mesh);
  }

  // ---------------------------------------------------------------- mist (soft camera-facing puffs)
  {
    const rng = mulberry32(555);
    const A: number[] = [], B: number[] = [];
    const low = ctx.quality.tier === 'low';
    for (const p of pools) {
      const total = p.lipY - cloudY;
      // spray where the sheet breaks up, and a big soft plume where it meets the clouds
      const nBottom = low ? 6 : 10, nMid = low ? 3 : 6, nLip = 3;
      for (let i = 0; i < nBottom; i++) {
        const c = fallPath(p, total - 2 - rng() * 10);
        A.push(c[0] + (rng() - 0.5) * 5, c[1] + rng() * 3, c[2] + (rng() - 0.5) * 5, 6 + rng() * 6); B.push(rng(), 0.06 + rng() * 0.05, 5 + rng() * 4, 0.5);
      }
      for (let i = 0; i < nMid; i++) {
        const c = fallPath(p, total * (0.3 + rng() * 0.5));
        A.push(c[0] + (rng() - 0.5) * 1.5, c[1], c[2] + (rng() - 0.5) * 1.5, 2.5 + rng() * 2.5); B.push(rng(), 0.12 + rng() * 0.08, -3 - rng() * 3, 0.28);
      }
      for (let i = 0; i < nLip; i++) {
        const c = fallPath(p, 0.4 + rng() * 1.2);
        A.push(c[0] + (rng() - 0.5) * p.width * 0.7, c[1] + 0.2, c[2] + (rng() - 0.5) * p.width * 0.7, 0.9 + rng() * 0.6); B.push(rng(), 0.35 + rng() * 0.2, 0.8, 0.4);
      }
    }
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
    geo.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(B), 4));
    geo.instanceCount = A.length / 4;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 30, 0), 200);
    const aA = attribute('aA', 'vec4'), aB = attribute('aB', 'vec4');
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    // life 0..1 per puff: rises (or falls with the water) while growing, fades in and out
    const life: Node = fract(u.time.mul(aB.y).add(aB.x));
    mat.positionNode = Fn(() => {
      const right = (cameraWorldMatrix as Node).mul(vec4(1, 0, 0, 0)).xyz, up = (cameraWorldMatrix as Node).mul(vec4(0, 1, 0, 0)).xyz;
      const size = aA.w.mul(life.mul(0.8).add(0.6));
      const centre = aA.xyz.add(vec3(0, life.mul(aB.z), 0));
      return centre.add(right.mul(positionGeometry.x.mul(size))).add(up.mul(positionGeometry.y.mul(size)));
    })();
    const out = Fn(() => {
      const d = uv().sub(0.5).length().mul(2.0);
      const soft = sstep(1.0, 0.15, d);
      const a = soft.mul(soft).mul(sin(life.mul(3.1416))).mul(aB.w);
      return v4(mix(u.cloudShade, u.cloudLit, 0.8).mul(1.0), a);
    })();
    mat.colorNode = out.rgb;
    mat.opacityNode = out.a;
    mat.fog = false;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'world:mist';
    mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = 3;
    ctx.scene.add(mesh);
  }
}

const smoothTo = (t: number) => { const c = Math.min(Math.max(t, 0), 1); return c * c * (3 - 2 * c); };
