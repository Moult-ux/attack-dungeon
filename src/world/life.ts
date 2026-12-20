/**
 * Ambient life: a few birds wheeling around the belfry and over the gaps, and pollen motes drifting on the wind
 * around the camera that turn into warm fireflies at dusk. Two draw calls, everything animated in the shader.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, positionGeometry, uv, mix, vec3, vec4, float, sin, cos, cameraWorldMatrix, cameraPosition, mod, color, smoothstep,
} from 'three/tsl';
import type { GameContext } from '../core/types';
import { isZombieWorld } from '../core/worlds';
import type { Atmosphere } from './atmosphere';
import { mulberry32 } from './util';
import { sstep } from './tsl';

type Node = any;
const v4 = vec4 as (...a: Node[]) => Node;

export function createLife(ctx: GameContext, atmo: Atmosphere): void {
  const { u } = atmo;
  const low = ctx.quality.tier === 'low';
  const rng = mulberry32(1234);
  // « La Nuit des Zombies »: the birds become little bats (around the watchtower and over the cemetery) and some
  // fireflies glow mint green. Build-time branch: the Cité's shaders are unchanged.
  const night = isZombieWorld(ctx.world);

  // ---------------------------------------------------------------- birds
  {
    // body (a slim diamond) + two wings; uv.x = flap weight (0 at the body, 1 at the wing tip), uv.y = shade
    const pos = [
      0, 0, 0.42, 0.09, 0, 0, -0.09, 0, 0, 0, 0, -0.5, // body: nose, right, left, tail
      0.09, 0, 0.16, 0.09, 0, -0.14, 0.62, 0, -0.02, 1.15, 0, -0.22, // right wing: root front, root back, elbow, tip
      -0.09, 0, 0.16, -0.09, 0, -0.14, -0.62, 0, -0.02, -1.15, 0, -0.22,
    ];
    const uvs = [0, 1, 0, 1, 0, 1, 0, 0.8, 0, 1, 0, 1, 0.5, 0.9, 1, 0.55, 0, 1, 0, 1, 0.5, 0.9, 1, 0.55];
    const idx = [0, 1, 2, 1, 3, 2, 4, 6, 5, 6, 7, 5, 8, 9, 10, 10, 9, 11];
    const tower = ctx.level.tower;
    const A: number[] = [], B: number[] = [];
    const cim = ctx.level.islands.find((i) => i.theme === 'cimetiere');
    const arena = ctx.world === 'arene' ? ctx.level.islands[0] : null;
    const flocks = arena ? [
      // « L'Arène des Zombies »: bats around the obelisk's lantern, a wide loop over the fence, a few far out
      { c: [tower.base[0], tower.base[1] + tower.height + 4, tower.base[2]], r: 6, n: low ? 4 : 6 },
      { c: [arena.x, arena.topY + 13, arena.z], r: 17, n: low ? 3 : 5 },
      { c: [arena.x - 24, arena.topY + 20, arena.z - 30], r: 9, n: low ? 0 : 3 },
    ] : night ? [
      { c: [tower.base[0], tower.base[1] + tower.height + 6, tower.base[2]], r: 9, n: low ? 4 : 6 },
      { c: cim ? [cim.x, cim.topY + 9, cim.z] : [50, 56, -14], r: 8, n: low ? 3 : 5 },
      { c: [-36, 68, 38], r: 7, n: low ? 0 : 3 },
    ] : [
      { c: [tower.base[0], tower.base[1] + tower.height + 9, tower.base[2]], r: 17, n: low ? 5 : 8 },
      { c: [30, 82, 30], r: 34, n: low ? 3 : 6 },
      { c: [-40, 70, -40], r: 28, n: low ? 0 : 4 },
    ];
    for (const f of flocks) for (let i = 0; i < f.n; i++) {
      A.push(f.c[0] + (rng() - 0.5) * 6, f.c[1] + (rng() - 0.5) * 7, f.c[2] + (rng() - 0.5) * 6, f.r * (0.7 + rng() * 0.6));
      B.push(rng() * Math.PI * 2, (0.16 + rng() * 0.1) * (rng() < 0.5 ? 1 : -1) * (20 / f.r), 0.8 + rng() * 0.5, rng());
    }
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
    geo.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(B), 4));
    geo.instanceCount = A.length / 4;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 80, 0), 160);
    const aA = attribute('aA', 'vec4'), aB = attribute('aB', 'vec4');
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    mat.positionNode = Fn(() => {
      const th = aB.x.add(u.time.mul(aB.y));
      const dirSign = aB.y.sign();
      // circle with a gentle vertical bob; heading = tangent
      const centre = aA.xyz.add(vec3(cos(th).mul(aA.w), sin(th.mul(2.0).add(aB.w.mul(6.0))).mul(2.5), sin(th).mul(aA.w)));
      const fwd = vec3(sin(th).negate(), 0, cos(th)).mul(dirSign);
      const right = vec3(fwd.z, 0, fwd.x.negate());
      // flap in bursts, glide in between
      const beat = sin(u.time.mul(night ? 17.0 : 7.5).mul(aB.z).add(aB.w.mul(20.0)));
      const burst = night ? float(1) : smoothstep(-0.2, 0.5, sin(u.time.mul(0.6).add(aB.w.mul(11.0))));
      const flap = beat.mul(burst.mul(0.75).add(0.12)).add(0.18);
      const lp = positionGeometry.mul(aB.z.mul(night ? 0.8 : 1.25));
      const w = uv().x;
      const y = w.mul(flap).mul(0.55).sub(w.mul(w).mul(flap.abs()).mul(0.12));
      // bank into the turn
      const bank = dirSign.mul(-0.28);
      const local = right.mul(lp.x.mul(float(1).sub(w.mul(flap.abs()).mul(0.2)))).add(fwd.mul(lp.z)).add(vec3(0, y.add(lp.x.mul(bank)), 0));
      return centre.add(local);
    })();
    mat.colorNode = Fn(() => {
      const shadeK = uv().y;
      if (night) return mix(color(0x2a2048), color(0x6a4f9a), shadeK).mul(u.ambient.mul(0.6).add(0.25));
      const body = mix(color(0x5b6478), color(0xf4f6fa), shadeK);
      return body.mul(u.ambient.mul(0.5).add(u.sunColor.mul(u.sunStrength).mul(0.45)));
    })();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'world:birds';
    mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
    ctx.scene.add(mesh);
  }

  // ---------------------------------------------------------------- pollen / fireflies
  {
    const N = Math.round((low ? 36 : 90) * Math.max(0.5, ctx.quality.density));
    const A: number[] = [], B: number[] = [];
    for (let i = 0; i < N; i++) { A.push(rng(), rng(), rng(), 0.6 + rng() * 0.8); B.push(rng(), rng(), rng(), rng()); }
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
    geo.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(B), 4));
    geo.instanceCount = N;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const aA = attribute('aA', 'vec4'), aB = attribute('aB', 'vec4');
    const BOX = vec3(46, 18, 46);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
    const twinkle: Node = sin(u.time.mul(aB.x.mul(1.5).add(0.8)).add(aB.y.mul(40.0))).mul(0.5).add(0.5);
    mat.positionNode = Fn(() => {
      // motes ride the wind and wrap inside a box that follows the camera
      const travel = vec3(u.wind.x, 0, u.wind.y).mul(u.time.mul(u.windStrength.mul(1.2).add(0.5)));
      const wob = vec3(sin(u.time.mul(0.7).add(aB.x.mul(30.0))), sin(u.time.mul(0.9).add(aB.y.mul(30.0))).mul(0.6).add(u.time.mul(0.12)), cos(u.time.mul(0.6).add(aB.z.mul(30.0)))).mul(0.9);
      const p = aA.xyz.mul(BOX).add(travel).add(wob);
      const centre = mod(p.sub(cameraPosition), BOX).sub(BOX.mul(0.5)).add(cameraPosition);
      const right = (cameraWorldMatrix as Node).mul(vec4(1, 0, 0, 0)).xyz, up = (cameraWorldMatrix as Node).mul(vec4(0, 1, 0, 0)).xyz;
      // shrink to nothing at the wrap faces and right in front of the lens
      const rel = centre.sub(cameraPosition);
      const edge = sstep(1.0, 0.8, rel.abs().div(BOX.mul(0.5)).x.max(rel.abs().div(BOX.mul(0.5)).y).max(rel.abs().div(BOX.mul(0.5)).z));
      const nearFade = smoothstep(1.5, 4.0, rel.length());
      const size = aA.w.mul(mix(float(0.07), float(0.11), u.dusk)).mul(edge).mul(nearFade);
      return centre.add(right.mul(positionGeometry.x.mul(size))).add(up.mul(positionGeometry.y.mul(size)));
    })();
    const out = Fn(() => {
      const d = uv().sub(0.5).length().mul(2.0);
      const soft = sstep(1.0, 0.0, d);
      // day: pale pollen; dusk: fireflies bright enough to bloom
      const day = vec3(1.0, 0.98, 0.82);
      const warm = vec3(1.0, 0.72, 0.26);
      const tint = night ? mix(warm, vec3(0.45, 1.0, 0.72), smoothstep(0.55, 0.6, aB.z)) : warm;
      const glow = tint.mul(twinkle.mul(2.4).add(0.5));
      const a = soft.mul(soft).mul(mix(float(0.55), twinkle.mul(0.8).add(0.2), u.dusk));
      return v4(mix(day, glow, u.dusk), a);
    })();
    mat.colorNode = out.rgb;
    mat.opacityNode = out.a;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'world:motes';
    mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = 4;
    ctx.scene.add(mesh);
  }
}
