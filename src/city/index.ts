/**
 * city — buildings, belfry, props, lanterns, banners, airships.
 * See docs/briefs/city.md. Everything static of an island is merged into one mesh sharing one material.
 */
import * as THREE from 'three/webgpu';
import type { GameContext, GameModule } from '../core/types';
import { isZombieWorld } from '../core/worlds';
import { Builder, rng, trs } from './builder';
import { ClothBuilder } from './cloth';
import { Colliders } from './colliders';
import { addAirships } from './airship';
import type { Animated, Dress } from './context';
import { Glows, Smoke } from './fx';
import { dressCitadel, dressGarden, dressMage, dressMarket, dressMill, dressWatch } from './islands';
import { setNightTier } from './night';
import { dressArene } from './arene';
import { buildWatchtower, dressBridges, dressChapelle, dressCimetiere, dressHameau, dressPotager } from './zombies';
import { KIT_SCALE, loadKit } from './kit';
import { createCityMaterial, createClothMaterial, createGlowMaterial, createSmokeMaterial, createUniforms, createWaterFallMaterial, createWaterSurfaceMaterial } from './materials';
import { WaterBuilder } from './water';

const uniforms = createUniforms();
const animated: Animated[] = [];

async function init(ctx: GameContext): Promise<void> {
  const params = new URLSearchParams(location.search);
  if (import.meta.env.DEV && params.get('city') === 'off') return; // dev: measure the scene without the city
  const kit = await loadKit(ctx);
  const cityMat = createCityMaterial(kit, uniforms);
  const clothMat = createClothMaterial(uniforms);
  const root = new THREE.Group();
  root.name = 'city';
  ctx.scene.add(root);

  if (import.meta.env.DEV && params.get('city') === 'gallery') {
    const b = new Builder(kit);
    kit.names().forEach((n, i) => {
      const x = (i % 9) * 15, z = Math.floor(i / 9) * 15;
      b.kitModel(n, trs(x, 200, z, 0, KIT_SCALE));
      b.geo(new THREE.CapsuleGeometry(0.4, 1, 4, 10), trs(x + 0.2, 200.9, z + 6.5), 0xff7a3d);
    });
    b.geo(new THREE.BoxGeometry(400, 1, 400), trs(60, 199.5, 60), 0x86b85c);
    const mesh = new THREE.Mesh(b.build(), cityMat); mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return;
  }

  const skip = new Set(import.meta.env.DEV ? (params.get('cityskip') ?? '').split(',') : []); // dev: bisect a misbehaving part
  const islandTop = (x: number, z: number) => {
    let best = ctx.level.islands[0], bd = Infinity;
    for (const i of ctx.level.islands) { const dd = Math.hypot(x - i.x, z - i.z) - i.radius; if (dd < bd) { bd = dd; best = i; } }
    return best.topY;
  };
  const col = new Colliders(kit, ctx.level, islandTop);
  const glows = new Glows(), smoke = new Smoke(), water = new WaterBuilder();
  const lamps: THREE.Vector3[] = [];
  const rand = rng(20261213);

  // « La Nuit des Zombies » has its own dressers (the Cité's are never called there: no shop, no belfry, no airships).
  const night = isZombieWorld(ctx.world);
  if (night) setNightTier(ctx.quality.tier === 'low');
  const dressers: Record<string, ((d: Dress, i: Dress['level']['islands'][number], w: WaterBuilder) => void) | undefined> = ctx.world === 'arene' ? {
    arene: dressArene,
  } : night ? {
    hameau: (d, i) => { dressHameau(d, i); buildWatchtower(d); dressBridges(d); },
    cimetiere: dressCimetiere, potager: dressPotager, chapelle: dressChapelle,
  } : {
    citadel: dressCitadel, market: dressMarket, mill: dressMill, garden: dressGarden, mage: dressMage, watch: dressWatch,
  };

  const dress = (): Dress => ({
    ctx, kit, level: ctx.level, quality: ctx.quality, uniforms, cityMat, clothMat,
    b: new Builder(kit), cloth: new ClothBuilder(), col, glows, smoke, rand, root, animated, lamps,
  });
  for (const island of ctx.level.islands) {
    const dresser = dressers[island.theme];
    if (!dresser || skip.has(island.theme)) continue;
    const d = dress();
    dresser(d, island, water);
    if (!d.b.empty) {
      const mesh = new THREE.Mesh(d.b.build(), cityMat);
      mesh.name = `city-${island.id}`;
      mesh.castShadow = mesh.receiveShadow = true;
      root.add(mesh);
    }
    const cloth = skip.has('cloth') ? null : d.cloth.build(clothMat);
    if (cloth) { cloth.name = `city-cloth-${island.id}`; root.add(cloth); }
  }

  if (!night && !skip.has('airship')) addAirships(dress());

  if (!skip.has('water')) for (const m of water.build(createWaterSurfaceMaterial(uniforms), createWaterFallMaterial(uniforms))) root.add(m);
  const glowMesh = skip.has('glow') ? null : glows.build(createGlowMaterial(uniforms), 'city-glows');
  if (glowMesh) root.add(glowMesh);
  const smokeMesh = skip.has('smoke') ? null : smoke.build(createSmokeMaterial(uniforms), 'city-smoke');
  if (smokeMesh) root.add(smokeMesh);

  setupLamps(ctx, root, lamps);

  const proxy = col.build();
  if (import.meta.env.DEV) {
    for (const v of new Set(col.violations)) console.warn('[city] clearance: ' + v);
    if (params.get('city') === 'proxies') { proxy.visible = true; root.add(proxy); }
  }
  ctx.collision.addStatic(proxy);

  // Warm-up: draw everything of ours during the first frames, whatever the camera looks at, so vertex buffers and
  // pipelines exist before play starts (no hitch when an island first comes into view).
  root.traverse(warm);
}

const warmed: THREE.Object3D[] = [];
let warmFrames = 0;
const warm = (o: THREE.Object3D) => { if ((o as THREE.Mesh).isMesh && o.frustumCulled) { o.frustumCulled = false; warmed.push(o); } };

// ---- real light from the nearest lanterns (tier `high` only): a few cheap point lights without shadows ----
const LAMP_LIGHTS = 4;
let lampPositions: THREE.Vector3[] = [];
const lampLights: THREE.PointLight[] = [];
const nearest = new Int32Array(LAMP_LIGHTS);
const nearestD = new Float32Array(LAMP_LIGHTS);

function setupLamps(ctx: GameContext, root: THREE.Group, lamps: THREE.Vector3[]): void {
  lampPositions = lamps;
  const apply = () => {
    const want = ctx.quality.tier === 'high' && lamps.length >= LAMP_LIGHTS;
    if (want && !lampLights.length) {
      for (let i = 0; i < LAMP_LIGHTS; i++) {
        const l = new THREE.PointLight(0xffa24a, 0, 17, 1.6);
        l.castShadow = false; l.position.copy(lamps[i]);
        lampLights.push(l); root.add(l);
      }
    } else if (!want && lampLights.length) {
      for (const l of lampLights) { root.remove(l); l.dispose(); }
      lampLights.length = 0;
    }
  };
  apply();
  ctx.events.on('quality:changed', apply);
}

const lampOf = new Int32Array(LAMP_LIGHTS).fill(-1);

function updateLamps(ctx: GameContext): void {
  if (!lampLights.length) return;
  const K = LAMP_LIGHTS;
  const on = THREE.MathUtils.smoothstep(ctx.env.timeOfDay, 0.42, 0.75);
  const p = ctx.cameraOverride ? ctx.cameraOverride.target : ctx.player.position;
  // the K lanterns closest to the player (insertion into a tiny sorted list, no allocation)
  nearestD.fill(Infinity); nearest.fill(-1);
  for (let i = 0; i < lampPositions.length; i++) {
    const d = lampPositions[i].distanceToSquared(p);
    let k = K - 1;
    if (d >= nearestD[k]) continue;
    while (k > 0 && nearestD[k - 1] > d) { nearestD[k] = nearestD[k - 1]; nearest[k] = nearest[k - 1]; k--; }
    nearestD[k] = d; nearest[k] = i;
  }
  // a light stays on its lamp while that lamp remains in the set: no popping when the order changes
  for (let s = 0; s < K; s++) { let keep = false; for (let k = 0; k < K; k++) if (nearest[k] === lampOf[s]) keep = true; if (!keep) lampOf[s] = -1; }
  for (let k = 0; k < K; k++) {
    const n = nearest[k];
    let has = n < 0;
    for (let s = 0; s < K && !has; s++) if (lampOf[s] === n) has = true;
    if (!has) for (let s = 0; s < K; s++) if (lampOf[s] < 0) { lampOf[s] = n; break; }
  }
  for (let s = 0; s < K; s++) {
    const l = lampLights[s], n = lampOf[s];
    if (n < 0) { l.intensity = 0; continue; }
    l.position.copy(lampPositions[n]);
    // fade with distance, so a light is already dark when it jumps to another lamp
    l.intensity = on * 26 * (1 - THREE.MathUtils.smoothstep(lampPositions[n].distanceTo(p), 22, 34));
  }
}

function update(dt: number, ctx: GameContext): void {
  uniforms.timeOfDay.value = ctx.env.timeOfDay;
  const w = ctx.env.wind;
  uniforms.wind.value.set(w.x, w.strength, w.z);
  for (let i = 0; i < animated.length; i++) animated[i].update(ctx.elapsed, dt, ctx);
  updateLamps(ctx);
  if (warmed.length && ++warmFrames > 3) { for (const o of warmed) o.frustumCulled = true; warmed.length = 0; }
}

export const cityModule: GameModule = { init, update };
