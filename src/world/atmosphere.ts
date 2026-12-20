/**
 * Atmosphere: the time-of-day palette, the uniforms every world shader shares, the analytic sky colour
 * (used by the dome, the fog, the clouds and the far silhouettes so that everything melts into the same
 * sky), the sun + fill lights and the player-following shadow box.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, uniform, vec3, float, mix, smoothstep, dot, max, exp, pow, normalize, positionWorld, cameraPosition, fog, length, clamp,
} from 'three/tsl';
import type { GameContext } from '../core/types';
import { isZombieWorld } from '../core/worlds';
import { lerp } from './util';
import { sstep } from './tsl';

type Node = any;

// ---------------------------------------------------------------- palette keyframes
interface Key {
  t: number;
  zenith: number; mid: number; horizon: number;
  /** colour added around the sun / along the sun-side horizon */
  glow: number; glowAmt: number;
  sun: number; sunI: number; elev: number; azim: number;
  hemiSky: number; hemiGround: number; hemiI: number;
  cloudLit: number; cloudShade: number; cloudDeep: number;
  haze: number;
  stars: number; discSize: number; discI: number;
  fogDensity: number;
}

// Azimuth: angle a with direction (cos a, sin a) in xz. Midday the sun stands to the right of the spawn view
// (side light on the belfry); at dusk it sinks ahead-right of it, so the first view becomes a sunset.
const KEYS: Key[] = [
  {
    t: 0, zenith: 0x2a78e4, mid: 0x5fa9f3, horizon: 0xbfe6ff, glow: 0xfff3d0, glowAmt: 0.55,
    sun: 0xfff0d8, sunI: 3.0, elev: 54, azim: -14,
    hemiSky: 0xb4d6ff, hemiGround: 0xb9c2e6, hemiI: 1.45,
    cloudLit: 0xfbfdff, cloudShade: 0x9fb6ea, cloudDeep: 0x7f9ade, haze: 0xcfeaff,
    stars: 0, discSize: 1, discI: 9, fogDensity: 1,
  },
  {
    t: 0.7, zenith: 0x3168c9, mid: 0x9db4dc, horizon: 0xffd6a0, glow: 0xffb45e, glowAmt: 1.0,
    sun: 0xffc58a, sunI: 3.4, elev: 21, azim: -60,
    hemiSky: 0xb7c2f0, hemiGround: 0xd9b8a6, hemiI: 1.4,
    cloudLit: 0xffddb2, cloudShade: 0xba93bd, cloudDeep: 0x9079b8, haze: 0xffd2a4,
    stars: 0, discSize: 1.25, discI: 10, fogDensity: 1.0,
  },
  {
    t: 1, zenith: 0x22276e, mid: 0x6c58ad, horizon: 0xff9a70, glow: 0xff7a3c, glowAmt: 1.1,
    sun: 0xff9463, sunI: 2.7, elev: 11, azim: -90,
    hemiSky: 0xa29cea, hemiGround: 0xa87f9c, hemiI: 1.75,
    cloudLit: 0xffb694, cloudShade: 0x7a62a8, cloudDeep: 0x51498f, haze: 0xf0a08c,
    stars: 1, discSize: 1.6, discI: 11, fogDensity: 1.0,
  },
];

/**
 * « La Nuit des Zombies » (docs/design/zombies.md): the same rule "1 = everything that glows glows the most", read as
 * 1 = deep night (big moon, stars, blue-violet sky and fog), 0.5 = the sky starts to pale (violet → pink horizon),
 * 0 = a soft pink-gold sunrise. The one shadow light is the moon (direction `level.zombies.moon`) down to 0.5, then
 * it swings toward the rising sun (`elev` / `azim` of the t = 0 key; ignored on the other keys). `discI` is the sun
 * disc only: the moon is drawn by the sky from `moon` (see sky.ts).
 */
const NIGHT_KEYS: Key[] = [
  {
    t: 0, zenith: 0x4f8ddc, mid: 0x9db6ea, horizon: 0xffcfa6, glow: 0xffb07a, glowAmt: 1.05,
    sun: 0xffcf9c, sunI: 2.9, elev: 9, azim: 262,
    hemiSky: 0xb9c4f2, hemiGround: 0xd9b4ae, hemiI: 1.5,
    cloudLit: 0xffe2cc, cloudShade: 0xc6a2c8, cloudDeep: 0x9c88c2, haze: 0xffd4be,
    stars: 0, discSize: 1.6, discI: 10, fogDensity: 1.0,
  },
  {
    t: 0.5, zenith: 0x27317f, mid: 0x5f58aa, horizon: 0xf09bb6, glow: 0xff9cb2, glowAmt: 0.85,
    sun: 0xc6bcff, sunI: 2.3, elev: 0, azim: 0,
    hemiSky: 0x8f93e2, hemiGround: 0x8a719c, hemiI: 1.5,
    cloudLit: 0xd6b2d8, cloudShade: 0x7563aa, cloudDeep: 0x4f4890, haze: 0xc690ba,
    stars: 0.45, discSize: 1.6, discI: 0, fogDensity: 1.15,
  },
  {
    t: 1, zenith: 0x0b1040, mid: 0x1f2570, horizon: 0x4a3f9a, glow: 0x8fa4ff, glowAmt: 0.6,
    sun: 0xaabdff, sunI: 2.5, elev: 0, azim: 0,
    hemiSky: 0x6e7ed6, hemiGround: 0x48447e, hemiI: 1.45,
    cloudLit: 0x7584cf, cloudShade: 0x343b86, cloudDeep: 0x1d2262, haze: 0x37398a,
    stars: 1, discSize: 1.6, discI: 0, fogDensity: 1.2,
  },
];

const COLOR_FIELDS = ['zenith', 'mid', 'horizon', 'glow', 'sun', 'hemiSky', 'hemiGround', 'cloudLit', 'cloudShade', 'cloudDeep', 'haze'] as const;
type ColorField = (typeof COLOR_FIELDS)[number];
const toColors = (keys: Key[]) => keys.map((k) => Object.fromEntries(COLOR_FIELDS.map((f) => [f, new THREE.Color(k[f])])) as Record<ColorField, THREE.Color>);

export interface Atmosphere {
  u: {
    time: Node; sunDir: Node; sunColor: Node; sunStrength: Node;
    zenith: Node; mid: Node; horizon: Node; glow: Node; glowAmt: Node; haze: Node;
    cloudLit: Node; cloudShade: Node; cloudDeep: Node;
    stars: Node; discSize: Node; discI: Node; fogDensity: Node; dusk: Node;
    wind: Node; windStrength: Node; cloudY: Node; playerPos: Node;
    /** ambient (sky fill) colour × intensity, for the unlit-style materials that shade themselves */
    ambient: Node;
    /** Zombie world only (zero / unused in the Cité): direction toward the moon and how visible it is (1 = full night). */
    moonDir: Node; moon: Node;
    /** Zombie world only: direction of the sun disc (the sunrise point; the light itself swings there from the moon). */
    discDir: Node;
  };
  /** The world drawn by this page has a night (« La Nuit des Zombies »). */
  night: boolean;
  /** Sky colour for a world-space unit direction (no sun disc, no stars). */
  skyColor: (dir: Node) => Node;
  /** Mix `color` toward the sky along the view ray: the same aerial perspective as the scene fog. */
  applyHaze: (color: Node, amount?: number) => Node;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  update(dt: number, ctx: GameContext): void;
}

export function createAtmosphere(ctx: GameContext): Atmosphere {
  const u = {
    time: uniform(0),
    sunDir: uniform(new THREE.Vector3(0.5, 0.8, 0.3).normalize()),
    sunColor: uniform(new THREE.Color(0xfff0d8)),
    sunStrength: uniform(1),
    zenith: uniform(new THREE.Color()), mid: uniform(new THREE.Color()), horizon: uniform(new THREE.Color()),
    glow: uniform(new THREE.Color()), glowAmt: uniform(0.5), haze: uniform(new THREE.Color()),
    cloudLit: uniform(new THREE.Color()), cloudShade: uniform(new THREE.Color()), cloudDeep: uniform(new THREE.Color()),
    stars: uniform(0), discSize: uniform(1), discI: uniform(9), fogDensity: uniform(1), dusk: uniform(0),
    wind: uniform(new THREE.Vector2(1, 0)), windStrength: uniform(0.5), cloudY: uniform(ctx.level.cloudY),
    playerPos: uniform(new THREE.Vector3()),
    ambient: uniform(new THREE.Color()),
    moonDir: uniform(new THREE.Vector3(0, 1, 0)), moon: uniform(0), discDir: uniform(new THREE.Vector3(0, 1, 0)),
  };
  const night = isZombieWorld(ctx.world);
  const KEYS_USED = night ? NIGHT_KEYS : KEYS;
  const keyColors = toColors(KEYS_USED);
  const moonDir = new THREE.Vector3(...(ctx.level.zombies?.moon ?? [0, 1, 0])).normalize();
  const riseDir = new THREE.Vector3();
  if (night) {
    const k0 = NIGHT_KEYS[0], e = THREE.MathUtils.degToRad(k0.elev), a = THREE.MathUtils.degToRad(k0.azim);
    riseDir.set(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)).normalize();
    u.moonDir.value.copy(moonDir);
    u.discDir.value.copy(riseDir);
  }

  // ---- analytic sky -------------------------------------------------------------------------------------
  const skyColor = Fn(([dir]: [Node]) => {
    const h = dir.y;
    const t1 = smoothstep(-0.02, 0.22, h);
    const t2 = smoothstep(0.08, 0.8, h);
    const base = mix(mix(u.horizon, u.mid, t1), u.zenith, t2).toVar();
    const sd = max(dot(dir, u.sunDir), 0.0);
    // wide warm scattering around the sun + a band hugging the horizon on the sun side
    const halo = pow(sd, 6.0).mul(0.22).add(pow(sd, 40.0).mul(0.35));
    const band = exp(h.abs().mul(-7.0)).mul(pow(sd.mul(0.5).add(0.5), 3.0)).mul(0.55);
    base.addAssign(u.glow.mul(halo.add(band)).mul(u.glowAmt));
    // below the horizon: the far cloud sea, seen through haze
    return mix(base, u.haze, sstep(0.0, -0.22, h).mul(0.85));
  });

  // ---- fog: distance haze toward the sky colour + height fog toward the cloud colour ---------------------
  const viewVec = positionWorld.sub(cameraPosition);
  const fogDir = Fn(() => {
    const d = normalize(viewVec);
    // never look "below" the horizon for the haze colour: things seen from above fade to the horizon tint
    return normalize(vec3(d.x, max(d.y, 0.03), d.z));
  });
  const distFactor = (scale: number) => {
    const d = length(viewVec).mul(u.fogDensity).mul(scale / 430);
    return float(1).sub(exp(d.mul(d).negate()));
  };
  const heightFactor = Fn(() => {
    const y = positionWorld.y.sub(u.cloudY);
    const f = sstep(30.0, 2.0, y);
    return f.mul(f).mul(0.94);
  });
  const cloudFogColor = mix(u.cloudShade, u.cloudLit, 0.62);

  const fogColorNode = Fn(() => {
    const sky = skyColor(fogDir());
    return mix(sky, cloudFogColor, heightFactor().mul(0.85));
  })();
  const fogFactorNode = Fn(() => {
    const fd = distFactor(1);
    const fh = heightFactor();
    return clamp(float(1).sub(float(1).sub(fd).mul(float(1).sub(fh))), 0, 1);
  })();
  ctx.scene.fog = null;
  ctx.scene.fogNode = fog(fogColorNode, fogFactorNode);

  const applyHaze = (color: Node, amount = 1): Node => mix(color, skyColor(fogDir()), distFactor(amount));

  // ---- lights -------------------------------------------------------------------------------------------
  const hemi = new THREE.HemisphereLight(0xb4d6ff, 0x9aa070, 1.1);
  const sun = new THREE.DirectionalLight(0xfff0d8, 3);
  const q = ctx.quality;
  const BOX = 37; // half size of the shadow box (m)
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -BOX; sc.right = sc.top = BOX; sc.near = 1; sc.far = 420;
  sc.updateProjectionMatrix();
  let texel = 1;
  const applyQuality = () => {
    sun.castShadow = q.shadows;
    if (sun.shadow.mapSize.x !== q.shadowMapSize) {
      sun.shadow.mapSize.setScalar(q.shadowMapSize);
      // force the renderer to reallocate the shadow map at the new size
      if (sun.shadow.map) { sun.shadow.map.dispose(); (sun.shadow as any).map = null; }
    }
    texel = (BOX * 2) / q.shadowMapSize;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = Math.max(0.03, texel * 1.6);
    sun.shadow.radius = q.shadowMapSize >= 2048 ? 2.2 : 1.4;
  };
  applyQuality();
  ctx.events.on('quality:changed', applyQuality);
  ctx.scene.add(hemi, sun, sun.target);

  // ---- per-frame --------------------------------------------------------------------------------------
  const sunDir = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), centre = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  const tmpC = new THREE.Color();
  let applied = -1;
  let windPhase = 0;

  const lerpKey = (t: number) => {
    const KEYS = KEYS_USED;
    let i = 0;
    while (i < KEYS.length - 2 && t > KEYS[i + 1].t) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const f = THREE.MathUtils.clamp((t - a.t) / (b.t - a.t), 0, 1);
    return { i, f, a, b };
  };
  const setColor = (target: THREE.Color, field: ColorField, i: number, f: number) => target.copy(keyColors[i][field]).lerp(keyColors[i + 1][field], f);

  function applyTime(t: number) {
    const { i, f, a, b } = lerpKey(t);
    setColor(u.zenith.value, 'zenith', i, f); setColor(u.mid.value, 'mid', i, f); setColor(u.horizon.value, 'horizon', i, f);
    setColor(u.glow.value, 'glow', i, f); setColor(u.haze.value, 'haze', i, f);
    setColor(u.cloudLit.value, 'cloudLit', i, f); setColor(u.cloudShade.value, 'cloudShade', i, f); setColor(u.cloudDeep.value, 'cloudDeep', i, f);
    setColor(u.sunColor.value, 'sun', i, f);
    u.glowAmt.value = lerp(a.glowAmt, b.glowAmt, f);
    u.stars.value = lerp(a.stars, b.stars, f) * (night ? 1 : THREE.MathUtils.smoothstep(t, 0.72, 1));
    u.discSize.value = lerp(a.discSize, b.discSize, f);
    u.discI.value = lerp(a.discI, b.discI, f);
    u.fogDensity.value = lerp(a.fogDensity, b.fogDensity, f);
    u.dusk.value = THREE.MathUtils.smoothstep(t, 0.55, 1);
    const sunI = lerp(a.sunI, b.sunI, f);
    u.sunStrength.value = sunI / 3;
    if (night) {
      // moonlight all night; from t = 0.5 down to sunrise the light swings over to the rising sun
      const k = THREE.MathUtils.smoothstep(t, 0, 0.5);
      sunDir.copy(riseDir).lerp(moonDir, k).normalize();
      u.moon.value = THREE.MathUtils.smoothstep(t, 0.12, 0.62);
    } else {
      const elev = THREE.MathUtils.degToRad(lerp(a.elev, b.elev, f)), az = THREE.MathUtils.degToRad(lerp(a.azim, b.azim, f));
      sunDir.set(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev)).normalize();
    }
    u.sunDir.value.copy(sunDir);
    ctx.env.sunDirection.copy(sunDir);
    sun.color.copy(u.sunColor.value); sun.intensity = sunI;
    setColor(hemi.color, 'hemiSky', i, f); setColor(hemi.groundColor, 'hemiGround', i, f);
    hemi.intensity = lerp(a.hemiI, b.hemiI, f);
    u.ambient.value.copy(hemi.color).lerp(tmpC.copy(hemi.groundColor), 0.3).multiplyScalar(hemi.intensity);
    // shadow basis for texel snapping (same basis as Object3D.lookAt with up = +Y)
    right.crossVectors(UP, sunDir).normalize();
    up.crossVectors(sunDir, right).normalize();
  }
  applyTime(ctx.env.timeOfDay);
  applied = ctx.env.timeOfDay;

  function update(dt: number, c: GameContext) {
    const env = c.env;
    // ease the mood toward its target (≈ 2.5 s), then land exactly on it
    const diff = env.timeOfDayTarget - env.timeOfDay;
    if (Math.abs(diff) < 0.0008) env.timeOfDay = env.timeOfDayTarget;
    else env.timeOfDay += diff * (1 - Math.exp(-dt * 1.5)) + Math.sign(diff) * Math.min(Math.abs(diff), dt * 0.02);
    env.timeOfDay = THREE.MathUtils.clamp(env.timeOfDay, 0, 1);
    if (env.timeOfDay !== applied) { applyTime(env.timeOfDay); applied = env.timeOfDay; }

    u.time.value = c.elapsed;
    u.playerPos.value.copy(c.player.position);

    // wind: slowly veering direction, breathing strength
    windPhase += dt;
    const wa = 0.5 + Math.sin(windPhase * 0.045) * 0.45 + Math.sin(windPhase * 0.013 + 1.7) * 0.3;
    env.wind.x = Math.cos(wa); env.wind.z = Math.sin(wa);
    env.wind.strength = THREE.MathUtils.clamp(0.5 + Math.sin(windPhase * 0.21) * 0.2 + Math.sin(windPhase * 0.67 + 0.8) * 0.1, 0, 1);
    u.wind.value.set(env.wind.x, env.wind.z);
    u.windStrength.value = env.wind.strength;

    // shadow box follows the player, snapped to shadow texels so edges do not crawl
    centre.copy(c.player.position);
    const sx = centre.dot(right), sy = centre.dot(up);
    centre.addScaledVector(right, Math.round(sx / texel) * texel - sx).addScaledVector(up, Math.round(sy / texel) * texel - sy);
    sun.target.position.copy(centre);
    sun.position.copy(centre).addScaledVector(sunDir, 220);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
  }

  return { u, night, skyColor: skyColor as unknown as (dir: Node) => Node, applyHaze, sun, hemi, update };
}
