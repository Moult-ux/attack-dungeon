/**
 * The sea of clouds (one displaced, self-shaded surface reaching the horizon) and instanced chunky puffs:
 * mounds rising out of the sea around the island feet, and a few cumulus drifting at island height.
 * Opaque on purpose: no overdraw, no sorting, and the stylised look wants solid, soft shapes.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, positionLocal, positionGeometry, normalGeometry, cameraPosition, texture, mix, smoothstep, vec2, vec3, float, dot, max, pow, normalize,
  varyingProperty, sin, cos, mod, uniform, positionWorld, length, select, frontFacing,
} from 'three/tsl';
import type { GameContext } from '../core/types';
import type { Atmosphere } from './atmosphere';
import type { WorldLayout } from './layout';
import { CLOUD_GRAD_SCALE, getCloudTexture, getNoiseTexture, mulberry32 } from './util';
import { sstep } from './tsl';

type Node = any;

export interface Clouds { update(dt: number, ctx: GameContext): void }

export function createClouds(ctx: GameContext, atmo: Atmosphere, layout: WorldLayout): Clouds {
  const { u } = atmo;
  const noise = getNoiseTexture();
  const low = ctx.quality.tier === 'low';
  const cloudY = ctx.level.cloudY;
  /** accumulated wind drift in metres (xz) — scrolls the sea and carries the puffs */
  const drift = uniform(new THREE.Vector2());

  // shared stylised cloud shading: n = world normal, body = 0 (deep in the mass) .. 1 (exposed crest)
  const shade = (n: Node, body: Node, viewDir: Node): Node => {
    const wrap = dot(n, u.sunDir).mul(0.5).add(0.5);
    const lit = smoothstep(0.32, 0.8, wrap);
    // creases and hollows sink into the deep tint, crests catch the sun
    const base = mix(u.cloudDeep, u.cloudShade, smoothstep(0.0, 0.6, body));
    const col = mix(base, u.cloudLit, lit.mul(body.mul(0.6).add(0.4)));
    // sky fill on the tops, silver lining toward the sun
    const top = max(n.y, 0.0).mul(0.06);
    const fwd = pow(max(dot(viewDir, u.sunDir), 0.0), 5.0).mul(body).mul(u.glowAmt).mul(0.32);
    return col.add(u.cloudLit.mul(top)).add(u.glow.mul(fwd));
  };

  // ---------------------------------------------------------------- the sea
  {
    const rings: number[] = [0];
    let r = 0;
    const step = low ? 9 : 6.5, growth = low ? 1.16 : 1.12;
    while (r < 1500) { r = r < 190 ? r + step : r * growth; rings.push(r); }
    const seg = low ? 72 : 104;
    const pos: number[] = [0, 0, 0], idx: number[] = [];
    for (let j = 1; j < rings.length; j++) for (let i = 0; i < seg; i++) {
      const a = ((i + (j % 2) * 0.5) / seg) * Math.PI * 2;
      pos.push(Math.cos(a) * rings[j], 0, Math.sin(a) * rings[j]);
    }
    for (let i = 0; i < seg; i++) idx.push(0, 1 + ((i + 1) % seg), 1 + i);
    for (let j = 1; j < rings.length - 1; j++) for (let i = 0; i < seg; i++) {
      const a = 1 + (j - 1) * seg + i, b = 1 + (j - 1) * seg + ((i + 1) % seg), c = a + seg, d = b + seg;
      if (j % 2) idx.push(a, b, c, b, d, c); else idx.push(a, b, d, a, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, cloudY, 0), 1600);

    const AMP = 24, L1 = 230, L2 = 83, W1 = 0.6, W2 = 0.4;
    const ctex = getCloudTexture();
    const uv1 = (p: Node): Node => p.mul(1 / L1).add(drift.mul(1 / 300));
    const uv2 = (p: Node): Node => p.mul(1 / L2).add(drift.mul(2.3 / 300)).add(vec2(0.21, 0.63));
    const mat = new THREE.MeshBasicNodeMaterial({ fog: false });
    mat.positionNode = Fn(() => {
      const p = positionGeometry.xz;
      const h = texture(ctex, uv1(p)).level(float(0)).r.mul(W1).add(texture(ctex, uv2(p)).level(float(0)).r.mul(W2));
      return vec3(p.x, u.cloudY.add(h.sub(0.5).mul(AMP)), p.y);
    })();
    mat.colorNode = Fn(() => {
      const p = positionWorld.xz;
      const toCam = positionWorld.sub(cameraPosition);
      const view = normalize(toCam);
      const near = sstep(520.0, 90.0, length(toCam));
      // per-pixel height + slope straight from the billow texture (gradient baked in its G/B channels)
      const c1 = texture(ctex, uv1(p)), c2 = texture(ctex, uv2(p));
      const h = c1.r.mul(W1).add(c2.r.mul(W2));
      // world slope = AMP * dh/du / wavelength ; exaggerated so the billows shade like the puffs
      const k1 = (AMP * W1 * 256 * CLOUD_GRAD_SCALE * 2.1) / L1, k2 = (AMP * W2 * 256 * CLOUD_GRAD_SCALE * 1.7) / L2;
      const slope = c1.gb.sub(0.5).mul(k1).add(c2.gb.sub(0.5).mul(k2));
      // fine wisps up close only (they would just shimmer far away)
      const f1 = texture(noise, p.mul(1 / 37).add(drift.mul(4 / 300)));
      const wisp = vec2(f1.g.sub(0.5), f1.r.sub(0.5)).mul(near.mul(0.7));
      const n = normalize(vec3(slope.x.add(wisp.x).negate(), 1.0, slope.y.add(wisp.y).negate()));
      // hollows between the billows sink into the deep tint
      const body = smoothstep(0.12, 0.5, h.add(f1.g.sub(0.5).mul(0.16).mul(near)));
      const col = shade(n, body, view);
      return atmo.applyHaze(col, 0.4);
    })();
    const sea = new THREE.Mesh(geo, mat);
    sea.name = 'world:cloudsea';
    sea.matrixAutoUpdate = false;
    sea.renderOrder = -10;
    ctx.scene.add(sea);
  }

  // ---------------------------------------------------------------- puffs
  {
    // one cumulus: a handful of overlapping spheres with a flattened base, normals kept per sphere
    const rng = mulberry32(90210);
    const pos: number[] = [], nor: number[] = [], idx: number[] = [];
    const blobs: [number, number, number, number][] = [[0, 0.15, 0, 1], [0.95, 0.0, 0.15, 0.72], [-0.9, -0.02, -0.1, 0.78], [0.25, 0.05, 0.85, 0.66], [-0.3, 0.02, -0.82, 0.62], [0.35, 0.62, -0.1, 0.6]];
    for (const [bx, by, bz, br] of blobs) {
      const ico = new THREE.IcosahedronGeometry(1, low ? 1 : 2);
      const merged = new Map<string, number>();
      const p = ico.getAttribute('position');
      const base = pos.length / 3;
      const tri: number[] = [], flat: boolean[] = [];
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
        let id = merged.get(key);
        if (id === undefined) {
          id = pos.length / 3 - base; merged.set(key, id);
          const wob = 1 + (rng() - 0.5) * 0.14;
          const yy = Math.max(y * br * wob, -0.32 * br);
          pos.push(bx + x * br * wob, by + yy, bz + z * br * wob);
          nor.push(x, y, z);
        }
        tri.push(base + id); flat.push(y * br < -0.32 * br);
      }
      // the flattened undersides are dropped: the mesh is drawn double-sided and back faces are shaded as a flat base
      for (let i = 0; i < tri.length; i += 3) if (!(flat[i] && flat[i + 1] && flat[i + 2])) idx.push(tri[i], tri[i + 1], tri[i + 2]);
    }
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setIndex(idx);

    // instances: xyz + scale, and yaw / vertical squash / drift speed / kind (0 = sea mound, 1 = drifting)
    const A: number[] = [], B: number[] = [];
    const add = (x: number, y: number, z: number, s: number, squash: number, speed: number, kind: number) => { A.push(x, y, z, s); B.push(rng() * Math.PI * 2, squash, speed, kind); };
    // mounds hugging every spire foot
    for (const s of layout.shapes) {
      if (s.floating) continue;
      const n = s.def.radius > 20 ? 5 : 3;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rng() * 1.2, d = s.def.radius * (0.5 + rng() * 0.75), sc = Math.min(s.def.radius, 20) * (0.5 + rng() * 0.4);
        add(s.def.x + Math.cos(a) * d, cloudY + sc * 0.12 + rng() * 3, s.def.z + Math.sin(a) * d, sc, 0.5 + rng() * 0.2, 0, 0);
      }
    }
    // mounds across the sea, bigger with distance
    const seaCount = low ? 17 : 36;
    for (let i = 0; i < seaCount; i++) {
      const a = rng() * Math.PI * 2, d = 100 + Math.pow(rng(), 0.8) * 620, sc = 13 + rng() * 17 + d * 0.035;
      add(Math.cos(a) * d, cloudY + sc * 0.1 + rng() * 4, Math.sin(a) * d, sc, 0.42 + rng() * 0.25, 0, 0);
    }
    // drifting cumulus at island height (kept out of the main flight lanes: beyond the archipelago or well above it)
    const driftCount = low ? 9 : 14;
    for (let i = 0; i < driftCount; i++) {
      const a = rng() * Math.PI * 2, near = i < 4;
      const d = near ? 60 + rng() * 60 : 150 + rng() * 380, sc = near ? 7 + rng() * 5 : 14 + rng() * 22;
      const y = near ? 100 + rng() * 30 : 30 + rng() * 110;
      add(Math.cos(a) * d, y, Math.sin(a) * d, sc, 0.55 + rng() * 0.2, 0.5 + rng() * 0.8, 1);
    }
    geo.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
    geo.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(B), 4));
    geo.instanceCount = A.length / 4;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 40, 0), 1200);

    const aA = attribute('aA', 'vec4'), aB = attribute('aB', 'vec4');
    const vN = varyingProperty('vec3', 'vPuffN');
    const vBody = varyingProperty('float', 'vPuffBody');
    const WRAP = 1100;
    const mat = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide });
    mat.positionNode = Fn(() => {
      const c = cos(aB.x), s = sin(aB.x);
      const lp = positionGeometry;
      const n0 = normalGeometry;
      const rot = (v: Node) => vec3(v.x.mul(c).sub(v.z.mul(s)), v.y, v.x.mul(s).add(v.z.mul(c)));
      // slow breathing so the masses feel alive
      const breathe = sin(u.time.mul(0.25).add(aB.x.mul(7.0)).add(lp.x.mul(2.0))).mul(0.025).add(1.0);
      const stretch = aB.x.mul(3.7).fract().mul(0.6).add(0.8);
      const local = rot(lp.mul(vec3(stretch, aB.y, 1)).mul(breathe)).mul(aA.w);
      // drifting ones travel with the wind and wrap far away, shrinking to nothing at the wrap line
      const travel = drift.mul(aB.z).mul(aB.w);
      const cx = mod(aA.x.add(travel.x).add(WRAP / 2), WRAP).sub(WRAP / 2);
      const cz = mod(aA.z.add(travel.y).add(WRAP / 2), WRAP).sub(WRAP / 2);
      const edge = max(cx.abs(), cz.abs());
      const fade = mix(float(1), smoothstep(WRAP / 2 - 90, WRAP / 2 - 5, edge).oneMinus(), aB.w);
      vN.assign(normalize(rot(n0.div(vec3(stretch, aB.y, 1)))));
      // mounds: body term from height above the sea so their feet melt into it; cumulus: darker flat base
      const up = lp.y.add(0.32).div(1.5);
      vBody.assign(mix(smoothstep(-0.05, 0.75, up), smoothstep(-0.25, 0.4, up).mul(0.75).add(0.25), aB.w));
      return vec3(cx, aA.y, cz).add(local.mul(fade));
    })();
    mat.colorNode = Fn(() => {
      const view = normalize(positionWorld.sub(cameraPosition));
      const f = texture(noise, positionWorld.xz.mul(1 / 31).add(positionWorld.y.mul(0.013)));
      const outer = normalize(vN.add(vec3(f.g.sub(0.5), f.b.sub(0.5).mul(0.5), f.r.sub(0.5)).mul(0.5)));
      // inside of the shell (seen through the open base): a flat, shaded underside
      const n = select(frontFacing, outer, vec3(0, -1, 0));
      const body = select(frontFacing, vBody.add(f.g.sub(0.5).mul(0.2)).clamp(0, 1), float(0.22));
      const col = shade(n, body, view);
      return atmo.applyHaze(col, 0.4);
    })();
    const puffs = new THREE.Mesh(geo, mat);
    puffs.name = 'world:puffs';
    puffs.frustumCulled = false;
    puffs.matrixAutoUpdate = false;
    ctx.scene.add(puffs);
  }
  void positionLocal;

  return {
    update(dt, c) {
      const w = c.env.wind, k = dt * (1.2 + w.strength * 2.2);
      drift.value.x += w.x * k; drift.value.y += w.z * k;
    },
  };
}
