/**
 * « La Nuit des Zombies »: a low mint-green mist drifting over the cemetery at night (thins out at sunrise).
 * Two soft horizontal layers in one mesh (one draw call), alpha from the shared noise texture scrolled in the shader.
 * Never built in the Cité.
 */
import * as THREE from 'three/webgpu';
import { Fn, attribute, float, positionWorld, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import type { GameContext } from '../core/types';
import type { Atmosphere } from './atmosphere';
import { sstep } from './tsl';
import { getNoiseTexture } from './util';

type Node = any;

export function createMist(ctx: GameContext, atmo: Atmosphere): void {
  // « L'Arène des Zombies »: the same mist over the whole cemetery, thicker along the fence and over the rim outside
  const arena = ctx.world === 'arene';
  if (ctx.world !== 'zombies' && !arena) return;
  const isl = ctx.level.islands.find((i) => i.theme === (arena ? 'arene' : 'cimetiere'));
  if (!isl) return;
  const { u } = atmo;
  const low = ctx.quality.tier === 'low';
  const outer = arena ? isl.radius + 1 : isl.flatRadius + 2;
  const layers = low ? [[0.35, outer - 0.5, 1]] : [[0.3, outer, 1], [0.95, outer - 3, 0.55]];
  const pos: number[] = [], lay: number[] = [], idx: number[] = [];
  const SEG = low ? 28 : 40, RINGS = arena ? 6 : 4;
  for (const [h, R, a] of layers) {
    const base = pos.length / 3;
    pos.push(isl.x, isl.topY + h, isl.z); lay.push(a);
    for (let j = 1; j <= RINGS; j++) for (let i = 0; i < SEG; i++) {
      const t = (i / SEG) * Math.PI * 2, r = (R * j) / RINGS;
      pos.push(isl.x + Math.cos(t) * r, isl.topY + h, isl.z + Math.sin(t) * r); lay.push(a);
    }
    for (let i = 0; i < SEG; i++) idx.push(base, base + 1 + ((i + 1) % SEG), base + 1 + i);
    for (let j = 0; j < RINGS - 1; j++) for (let i = 0; i < SEG; i++) {
      const p = base + 1 + j * SEG + i, q = base + 1 + j * SEG + ((i + 1) % SEG);
      idx.push(p, q, q + SEG, p, q + SEG, p + SEG);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('layer', new THREE.Float32BufferAttribute(lay, 1));
  geo.setIndex(idx);
  geo.computeBoundingSphere();

  const noise = getNoiseTexture();
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const layer = attribute('layer', 'float') as Node;
  mat.colorNode = vec3(0.62, 1.0, 0.84).mul(u.ambient.mul(0.55).add(0.32));
  mat.opacityNode = Fn(() => {
    const p = positionWorld.xz;
    const drift = vec2(u.time.mul(0.35), u.time.mul(0.12));
    const n1 = texture(noise, p.mul(0.035).add(drift.mul(0.03))).level(float(0)).r;
    const n2 = texture(noise, p.mul(0.08).sub(drift.mul(0.05)).add(layer.mul(0.37))).level(float(0)).g;
    const wisps = smoothstep(0.35, 0.8, n1.mul(0.65).add(n2.mul(0.45)));
    const r = p.sub(vec2(isl.x, isl.z)).length();
    const edge = arena
      ? sstep(outer, outer - 3, r).mul(sstep(8, 16, r).mul(0.55).add(0.3)).mul(sstep(17, 22, r).mul(0.6).add(0.7))
      : sstep(isl.flatRadius + 2, isl.flatRadius - 4, r);
    const nightAmt = u.stars.mul(1.4).clamp(0, 1);
    return wisps.mul(edge).mul(layer).mul(nightAmt).mul(0.42);
  })();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'world:mist';
  mesh.renderOrder = 3; mesh.castShadow = mesh.receiveShadow = false; mesh.matrixAutoUpdate = false;
  ctx.scene.add(mesh);
}
