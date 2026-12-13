/**
 * Sky dome: analytic gradient + sun disc (HDR, blooms) + stylised high clouds + stars and warm band at dusk.
 * The dome is positioned in the vertex shader on the camera, so it also follows debug/override cameras.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, vec2, vec3, float, mix, smoothstep, dot, max, pow, normalize, positionGeometry, cameraPosition, texture, sin, varying,
} from 'three/tsl';
import type { GameContext } from '../core/types';
import type { Atmosphere } from './atmosphere';
import { getNoiseTexture, mulberry32 } from './util';
import { sstep } from './tsl';

function makeStarTexture(): THREE.DataTexture {
  const N = 256, data = new Uint8Array(N * N * 4), rng = mulberry32(4242);
  const put = (x: number, y: number, v: number, tw: number) => {
    const i = ((((y % N) + N) % N) * N + (((x % N) + N) % N)) * 4;
    data[i] = Math.max(data[i], v); data[i + 1] = Math.max(data[i + 1], tw);
  };
  for (let s = 0; s < 150; s++) {
    const x = Math.floor(rng() * N), y = Math.floor(rng() * N);
    const b = Math.pow(rng(), 2.2), v = Math.round(90 + b * 165), tw = Math.round(rng() * 255);
    put(x, y, v, tw);
    if (b > 0.45) { const h = Math.round(v * 0.35); put(x + 1, y, h, tw); put(x - 1, y, h, tw); put(x, y + 1, h, tw); put(x, y - 1, h, tw); }
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter;
  t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
  return t;
}

export function createSky(ctx: GameContext, atmo: Atmosphere): THREE.Mesh {
  const { u } = atmo;
  const noise = getNoiseTexture();
  const stars = makeStarTexture();

  const geo = new THREE.IcosahedronGeometry(1, ctx.quality.tier === 'low' ? 4 : 5);
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false });
  const RADIUS = 900;
  mat.positionNode = positionGeometry.mul(RADIUS).add(cameraPosition);
  const vDir = varying(positionGeometry, 'vSkyDir');

  mat.colorNode = Fn(() => {
    const dir = normalize(vDir);
    const col = atmo.skyColor(dir).toVar();
    const sd = max(dot(dir, u.sunDir), 0.0);
    const up = max(dir.y, 0.0);

    // ---- high clouds: two layers of wind-stretched streaks, lit toward the sun --------------------------
    const proj = dir.xz.div(dir.y.add(0.22));
    const drift = u.wind.mul(u.time.mul(0.004));
    const n1 = texture(noise, proj.mul(vec2(0.11, 0.2)).add(drift)).r;
    const n2 = texture(noise, proj.mul(vec2(0.27, 0.43)).add(drift.mul(1.7)).add(vec2(0.37, 0.11))).b;
    const n3 = texture(noise, proj.mul(0.055).sub(drift.mul(0.5))).g;
    const shape = n1.mul(0.62).add(n2.mul(0.38)).add(n3.mul(0.25));
    const fadeH = smoothstep(0.035, 0.3, dir.y).mul(sstep(1.0, 0.55, dir.y).mul(0.6).add(0.4));
    const cover = smoothstep(0.72, 0.95, shape).mul(fadeH);
    const core = smoothstep(0.8, 1.05, shape);
    const cloudCol = mix(mix(u.cloudShade, u.horizon, 0.45), u.cloudLit.mul(1.02), core.mul(0.7).add(0.3))
      .add(u.glow.mul(pow(sd, 5.0)).mul(u.glowAmt).mul(0.45));
    col.assign(mix(col, cloudCol, cover.mul(0.82)));

    // ---- stars (dusk only) --------------------------------------------------------------------------------
    const suv = dir.xz.div(dir.y.abs().add(1.0)).mul(6.5);
    const st = texture(stars, suv);
    const twinkle = sin(u.time.mul(2.2).add(st.g.mul(40.0))).mul(0.35).add(0.75);
    const starMask = smoothstep(0.12, 0.5, dir.y).mul(float(1).sub(cover)).mul(u.stars);
    col.addAssign(vec3(0.85, 0.92, 1.0).mul(st.r.mul(st.r)).mul(twinkle).mul(starMask).mul(2.6));

    // ---- sun: soft HDR disc with a tight corona (blooms in post) ------------------------------------------
    const size = u.discSize;
    const disc = smoothstep(float(0.99935).sub(size.mul(0.00012)), float(0.99975).sub(size.mul(0.0001)), sd);
    const corona = pow(sd, float(900).div(size)).mul(0.9).add(pow(sd, 180.0).mul(0.22));
    const sunVis = smoothstep(-0.06, 0.01, dir.y).mul(float(1).sub(cover.mul(0.6)));
    col.addAssign(u.sunColor.mul(disc.mul(u.discI).add(corona.mul(1.4))).mul(sunVis));
    return col;
  })();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'world:sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.matrixAutoUpdate = false;
  ctx.scene.add(mesh);
  return mesh;
}
