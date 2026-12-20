/**
 * Vegetation: instanced grass tufts and flowers that sway with the wind, lean away from the player and take
 * the colour of the ground they grow on. Nothing on cobbles, paths, bridge mouths, pools or bare rock.
 * One draw call per island for grass (culled + thinned with distance), one for all flowers. No shadows cast.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, positionGeometry, uv, texture, mix, smoothstep, color, vec2, vec3, vec4, float, sin, dot, normalize, length, max, cameraViewMatrix, varying,
} from 'three/tsl';
import type { GameContext } from '../core/types';
import type { Atmosphere } from './atmosphere';
import type { IslandShape, WorldLayout } from './layout';
import { getNoiseTexture, mulberry32, type Rng } from './util';
import { grassColor, GRASS } from './ground';
import { sstep } from './tsl';

type Node = any;

export interface Vegetation { update(dt: number, ctx: GameContext): void }

/** One tuft: a fan of tapered, outward-curving blades. uv.y = 0 at the root .. 1 at the tip. */
function tuftGeometry(blades: number, rng: Rng) {
  const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  for (let k = 0; k < blades; k++) {
    // roots spread over a small patch (a clump, not a rosette), blades lean outward and curve over
    const a = (k / blades) * Math.PI * 2 + rng() * 1.2, ca = Math.cos(a), sa = Math.sin(a);
    const rootR = k === 0 ? 0 : 0.05 + rng() * 0.13, ra = a + (rng() - 0.5) * 1.6;
    const ox = Math.cos(ra) * rootR, oz = Math.sin(ra) * rootR;
    const h = (k === 0 ? 0.46 : 0.26 + rng() * 0.24), w = 0.03 + rng() * 0.016, lean = 0.05 + rng() * 0.15;
    const tw = (rng() - 0.5) * 0.9; // twist so blades are not all edge-on from one side
    const tx = -Math.sin(a + tw), tz = Math.cos(a + tw);
    const base = pos.length / 3;
    const ring = (f: number, width: number) => {
      const out = lean * f * f, y = h * f;
      pos.push(ox + ca * out - tx * width, y, oz + sa * out - tz * width, ox + ca * out + tx * width, y, oz + sa * out + tz * width);
      uvs.push(0, f, 1, f);
    };
    ring(0, w); ring(0.55, w * 0.78);
    pos.push(ox + ca * lean * 1.15, h, oz + sa * lean * 1.15); uvs.push(0.5, 1);
    idx.push(base, base + 1, base + 3, base, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  return { pos, uvs, idx };
}

function flowerGeometry(petals: number) {
  // uv.x: 0 = stem, 1 = petal, 2 = heart ; uv.y = sway weight
  const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  const H = 0.42;
  pos.push(-0.016, 0, 0, 0.016, 0, 0, 0.016, H, 0, -0.016, H, 0); uvs.push(0, 0, 0, 0, 0, 1, 0, 1); idx.push(0, 1, 2, 0, 2, 3);
  pos.push(0, 0, -0.016, 0, 0, 0.016, 0, H, 0.016, 0, H, -0.016); uvs.push(0, 0, 0, 0, 0, 1, 0, 1); idx.push(4, 5, 6, 4, 6, 7);
  const P = petals, c0 = pos.length / 3;
  pos.push(0, H + 0.015, 0); uvs.push(2, 1);
  for (let i = 0; i < P; i++) {
    const a0 = ((i - 0.38) / P) * Math.PI * 2, a1 = ((i + 0.38) / P) * Math.PI * 2, am = (i / P) * Math.PI * 2;
    const b = pos.length / 3;
    pos.push(Math.cos(a0) * 0.06, H + 0.02, Math.sin(a0) * 0.06, Math.cos(a1) * 0.085, H + 0.035, Math.sin(a1) * 0.085, Math.cos(am) * 0.19, H + 0.06, Math.sin(am) * 0.19);
    uvs.push(1, 1, 1, 1, 1, 1);
    idx.push(c0, b + 1, b, b, b + 1, b + 2);
  }
  return { pos, uvs, idx };
}

const FLOWER_TINTS: Record<string, number[]> = {
  citadel: [0xffffff, 0x8fb4ff, 0xffe27a],
  market: [0xff6a55, 0xffd24a, 0xffffff],
  mill: [0xffd84a, 0xffffff, 0xffa64a],
  garden: [0xff8fc0, 0xffffff, 0xc59bff, 0xffd84a, 0xff6a55],
  mage: [0xb59bff, 0x7fe9ff, 0xffffff],
  watch: [0xffffff, 0xffe27a],
  rock: [0xffffff],
  // « La Nuit des Zombies »: pale moonflowers, mint and lilac, a few orange ones by the pumpkins
  hameau: [0xffffff, 0xc59bff, 0xffd84a],
  cimetiere: [0xb8fff0, 0xc59bff, 0xffffff],
  potager: [0xffa64a, 0xffffff, 0xffd84a],
  chapelle: [0xc59bff, 0x8fb4ff, 0xffffff],
  // « L'Arène des Zombies »: the cemetery's pale moonflowers, a few orange ones by the jack-o'-lanterns
  arene: [0xb8fff0, 0xc59bff, 0xffffff, 0xffa64a],
};

export function createVegetation(ctx: GameContext, atmo: Atmosphere, layout: WorldLayout): Vegetation {
  const { u } = atmo;
  const noise = getNoiseTexture();
  const q = ctx.quality;
  const density = Math.max(0.15, q.density);
  // sparser tiers get slightly bigger tufts so the meadow keeps its body
  const sizeBoost = 1 + (1 - density) * 0.45;

  /** world up in view space: grass and flowers are lit like the ground, on both faces */
  const upNormalView: Node = normalize((cameraViewMatrix as Node).mul(vec4(0, 1, 0, 0)).xyz);

  // ---------------------------------------------------------------- shared wind
  /** Horizontal displacement for a vertex at world position `w` with bend weight `k` and per-instance phase. */
  const windOffset = (w: Node, k: Node, phase: Node): Node => {
    const dir = vec3(u.wind.x, 0, u.wind.y);
    const along = dot(w.xz, u.wind);
    // gust fronts rolling across the meadow + individual flutter
    const gust = texture(noise, w.xz.mul(0.021).sub(u.wind.mul(u.time.mul(0.11)))).level(float(0)).r;
    const wave = sin(along.mul(0.55).sub(u.time.mul(2.1)).add(phase.mul(6.283))).mul(0.5);
    const flutter = sin(u.time.mul(5.3).add(phase.mul(31.0))).mul(0.12);
    const bend = gust.mul(1.5).sub(0.35).add(wave.mul(0.55)).add(flutter).mul(u.windStrength.mul(0.75).add(0.25));
    const side = vec3(u.wind.y.negate(), 0, u.wind.x).mul(sin(u.time.mul(1.7).add(phase.mul(17.0))).mul(0.06));
    // lean away from the player
    const toP = w.xz.sub(u.playerPos.xz);
    const dP = length(toP);
    const near = sstep(1.15, 0.15, dP).mul(sstep(1.6, 0.6, w.y.sub(u.playerPos.y).abs()));
    const push = vec3(toP.x, 0, toP.y).div(max(dP, 0.05)).mul(near).mul(0.42);
    return dir.mul(bend).mul(0.3).add(side).add(push).mul(k);
  };

  // ---------------------------------------------------------------- placement
  const pools = layout.pools;
  const blocked = (s: IslandShape, x: number, z: number, rng: Rng): boolean => {
    const m = s.masks(x, z);
    if (m.cobble > 0.3 || m.wet > 0.05 || m.stone > 0.5) return true;
    if (m.dirt > 0.25 && rng() < m.dirt * 1.3) return true;
    for (const b of layout.bridges) {
      for (const end of [b.def.from, b.def.to]) if (Math.hypot(x - end[0], z - end[2]) < 2.6) return true;
      const d = (x - b.def.from[0]) * b.dx + (z - b.def.from[2]) * b.dz, lat = Math.abs(-(x - b.def.from[0]) * b.dz + (z - b.def.from[2]) * b.dx);
      if (d > -1 && d < b.length + 1 && lat < b.def.width / 2 + 0.5) return true;
    }
    for (const p of pools) if (Math.hypot(x - p.x, z - p.z) < p.r + 0.55) return true;
    return covered(x, s.height(x, z), z);
  };

  // Is something solid standing on the ground here (a building, the fountain, a crate…)? Asked to the collision world,
  // which holds every module's proxies by now. Walk down from the sky: a solid resting on the ground has no
  // underside above it; a tree canopy or a balcony does, and grass is welcome underneath.
  const DOWN = new THREE.Vector3(0, -1, 0), probe = new THREE.Vector3();
  const covered = (x: number, groundY: number, z: number): boolean => {
    let from = groundY + 60;
    for (let i = 0; i < 6; i++) {
      const top = ctx.collision.raycast(probe.set(x, from, z), DOWN, from - groundY + 1);
      if (!top || top.point.y <= groundY + 0.22) return false; // nothing but the ground
      // entered something at `top`: where does it end?
      const under = ctx.collision.raycast(probe.set(x, top.point.y - 0.04, z), DOWN, top.point.y - groundY + 1);
      if (!under || under.point.y <= groundY + 0.4) return true; // solid down to the ground
      from = under.point.y - 0.04; // hollow underneath: keep looking below it
    }
    return true;
  };

  // ---------------------------------------------------------------- grass
  const tuft = tuftGeometry(q.tier === 'low' ? 5 : 6, mulberry32(11));
  const tPos = new THREE.Float32BufferAttribute(tuft.pos, 3), tUv = new THREE.Float32BufferAttribute(tuft.uvs, 2);
  const tNor = new THREE.Float32BufferAttribute(new Float32Array(tuft.pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3);

  const aI = attribute('aI', 'vec4'), aJ = attribute('aJ', 'vec4');
  const grassMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  const instanced = (lp: Node, yScale: Node): Node => {
    const sc = aI.w;
    const x = lp.x.mul(aJ.x).sub(lp.z.mul(aJ.y)), z = lp.x.mul(aJ.y).add(lp.z.mul(aJ.x));
    return vec3(x.mul(sc), lp.y.mul(sc).mul(yScale), z.mul(sc));
  };
  grassMat.positionNode = Fn(() => {
    const local = instanced(positionGeometry, aJ.w.mul(0.5).add(0.75));
    const world = aI.xyz.add(local);
    const k = uv().y.mul(uv().y).mul(aI.w);
    const off = windOffset(world, k, aJ.z);
    // keep the blade length: what goes sideways comes off the height
    return world.add(off).sub(vec3(0, length(off).mul(0.45), 0));
  })();
  const vRoot: Node = varying(grassColor(aI.xz, true), 'vGrassRoot');
  grassMat.colorNode = Fn(() => {
    const h = uv().y;
    const tint = aJ.z;
    // root = the painted ground (slightly occluded), then a fresh body and a sunlit tip
    const fresh = mix(vRoot, color(GRASS.sun), tint.mul(0.3).add(0.12));
    const body = mix(vRoot.mul(0.8), fresh, smoothstep(0.0, 0.6, h));
    const tipCol = mix(color(GRASS.tip), color(GRASS.dry), smoothstep(0.75, 1.0, tint).mul(0.5));
    return mix(body, tipCol, smoothstep(0.45, 1.0, h).mul(tint.mul(0.25).add(0.2)));
  })();
  // lit like the ground it stands on: normals straight up on both faces
  grassMat.normalNode = upNormalView;

  interface Patch { mesh: THREE.Mesh; geo: THREE.InstancedBufferGeometry; total: number; cx: number; cy: number; cz: number; r: number }
  const patches: Patch[] = [];
  for (const s of layout.shapes) {
    if (s.floating) continue;
    const rng = mulberry32(s.seed ^ 0x6a55);
    const { def } = s;
    const area = Math.PI * def.radius * def.radius;
    const want = Math.round(area * (q.tier === 'low' ? 3.6 : 4.6) * density);
    const A: number[] = [], B: number[] = [];
    for (let i = 0, tries = 0; i < want && tries < want * 4; tries++) {
      const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * (s.rim(a) - 0.25);
      const x = def.x + Math.cos(a) * rr, z = def.z + Math.sin(a) * rr;
      // clumpy meadow: thin out where the low-frequency mask says so
      i++;
      if (blocked(s, x, z, rng)) continue;
      const m = s.masks(x, z);
      const yaw = rng() * Math.PI * 2;
      const size = (0.8 + rng() * 0.55) * sizeBoost * (1 + m.rimT * 0.2);
      A.push(x, s.height(x, z) - 0.02, z, size);
      B.push(Math.cos(yaw), Math.sin(yaw), rng(), rng());
    }
    const total = A.length / 4;
    if (!total) continue;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', tPos); geo.setAttribute('normal', tNor); geo.setAttribute('uv', tUv); geo.setIndex(tuft.idx);
    geo.setAttribute('aI', new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
    geo.setAttribute('aJ', new THREE.InstancedBufferAttribute(new Float32Array(B), 4));
    geo.instanceCount = total;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(def.x, def.topY, def.z), def.radius * 1.3 + 3);
    const mesh = new THREE.Mesh(geo, grassMat);
    mesh.name = `world:grass:${def.id}`;
    mesh.receiveShadow = true; mesh.castShadow = false; mesh.matrixAutoUpdate = false;
    ctx.scene.add(mesh);
    patches.push({ mesh, geo, total, cx: def.x, cy: def.topY, cz: def.z, r: def.radius });
  }

  // ---------------------------------------------------------------- flowers
  {
    const fg = flowerGeometry(q.tier === 'low' ? 4 : 5);
    const A: number[] = [], B: number[] = [], C: number[] = [];
    const tmp = new THREE.Color();
    for (const s of layout.shapes) {
      if (s.floating) continue;
      const rng = mulberry32(s.seed ^ 0xf10e);
      const { def } = s;
      const tints = FLOWER_TINTS[def.theme] ?? FLOWER_TINTS.rock;
      const clusters = Math.round(Math.PI * def.radius * def.radius * (def.theme === 'garden' ? 0.085 : 0.04) * (0.15 + density * 0.85));
      for (let c = 0; c < clusters; c++) {
        const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * (s.rim(a) - 1);
        const cx = def.x + Math.cos(a) * rr, cz = def.z + Math.sin(a) * rr;
        const tint = tints[Math.floor(rng() * tints.length)];
        const n = 3 + Math.floor(rng() * 6);
        for (let k = 0; k < n; k++) {
          const fa = rng() * Math.PI * 2, fr = Math.sqrt(rng()) * 1.5;
          const x = cx + Math.cos(fa) * fr, z = cz + Math.sin(fa) * fr;
          if (Math.hypot(x - def.x, z - def.z) > s.rim(Math.atan2(z - def.z, x - def.x)) - 0.3) continue;
          if (blocked(s, x, z, rng)) continue;
          const yaw = rng() * Math.PI * 2;
          A.push(x, s.height(x, z) - 0.02, z, (0.8 + rng() * 0.55) * (1 + (1 - density) * 0.25));
          B.push(Math.cos(yaw), Math.sin(yaw), rng(), rng());
          tmp.set(tint).offsetHSL((rng() - 0.5) * 0.03, 0, (rng() - 0.5) * 0.06);
          C.push(tmp.r, tmp.g, tmp.b);
        }
      }
    }
    if (A.length) {
      const geo = new THREE.InstancedBufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(fg.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(fg.pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(fg.uvs, 2));
      geo.setIndex(fg.idx);
      geo.setAttribute('aI', new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
      geo.setAttribute('aJ', new THREE.InstancedBufferAttribute(new Float32Array(B), 4));
      geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(C), 3));
      geo.instanceCount = A.length / 4;
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 50, 0), 160);
      const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0, side: THREE.DoubleSide });
      mat.positionNode = Fn(() => {
        const local = instanced(positionGeometry, aJ.w.mul(0.5).add(0.8));
        const world = aI.xyz.add(local);
        const k = uv().y.mul(aI.w).mul(0.8);
        // the whole head moves with the top of the stem
        const off = windOffset(aI.xyz.add(vec3(0, 0.4, 0)), k, aJ.z);
        return world.add(off);
      })();
      mat.colorNode = Fn(() => {
        const part = uv().x;
        const petal = attribute('aTint', 'vec3');
        const stem = color(0x4f9a3c);
        const heart = color(0xffc933);
        return mix(mix(stem, petal, smoothstep(0.5, 0.9, part)), heart, smoothstep(1.5, 1.9, part));
      })();
      mat.normalNode = upNormalView;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'world:flowers';
      mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
      ctx.scene.add(mesh);
    }
  }
  void vec2;

  // ---------------------------------------------------------------- distance + quality thinning
  // instances are stored in random order, so drawing any prefix of them is a uniform thinning of the meadow
  let frame = 0;
  let tierScale = 1;
  ctx.events.on('quality:changed', () => { tierScale = Math.min(1, Math.max(0.15, q.density) / density); frame = 0; });
  return {
    update(_dt, c) {
      if (frame++ % 6) return;
      const cam = c.cameraOverride ? c.cameraOverride.position : c.camera.position;
      for (const p of patches) {
        const d = Math.hypot(cam.x - p.cx, cam.y - p.cy, cam.z - p.cz) - p.r;
        // phones thin the far meadows sooner
        const f = (q.tier === 'low' ? 1 - 0.8 * THREE.MathUtils.smoothstep(d, 8, 70) : 1 - 0.74 * THREE.MathUtils.smoothstep(d, 22, 100)) * tierScale;
        p.geo.instanceCount = Math.max(1, Math.floor(p.total * f));
      }
    },
  };
}
