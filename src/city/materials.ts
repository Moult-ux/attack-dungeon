/**
 * Shared node materials of the city (TSL only, identical on WebGPU and WebGL2).
 *
 *  - city   : ONE material for every static thing (kit atlas × vertex colour, windows/lanterns that switch on at dusk,
 *             always-on "magic" glow for the mage's crystals);
 *  - cloth  : banners, flags, bunting — vertex sway driven by env.wind;
 *  - water  : fountain / pond surface and falling sheets;
 *  - glow   : additive halos + light pools around lanterns, smoke puffs (camera-facing quads expanded in the shader).
 */
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraProjectionMatrix, cameraViewMatrix, cos, float, fract, length, max, mix, modelWorldMatrix, positionGeometry,
  positionLocal, positionWorld, sin, smoothstep, step, texture, time, uniform, uv, varying, vec3, vec4, vertexColor,
} from 'three/tsl';
import type { Kit } from './kit';

export interface CityUniforms {
  /** env.timeOfDay (0 midday → 1 dusk). */
  timeOfDay: THREE.UniformNode<'float'>;
  /** env.wind: x, z = direction (unit), y = strength 0..1. */
  wind: THREE.UniformNode<'vec3'>;
}

export function createUniforms(): CityUniforms {
  return { timeOfDay: uniform(0), wind: uniform(new THREE.Vector3(1, 0.5, 0)) };
}

/** Warm lamp light (linear). HDR on purpose: ×intensity goes well above 1 so the bloom catches it. */
const WARM = vec3(1.0, 0.44, 0.11);

// ---------------------------------------------------------------------------------------------- city
export function createCityMaterial(kit: Kit, u: CityUniforms): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.86, metalness: 0 });
  m.name = 'city';
  const base = texture(kit.atlas, uv()).rgb.mul(vertexColor().rgb);
  const glow = attribute('glow', 'vec2');
  // glow.y = time of day at which this light switches on. Below -0.5 = "magic": always on, self-coloured, breathing.
  const magic = step(glow.y, -0.5);
  const on = varying(smoothstep(glow.y, glow.y.add(0.1), u.timeOfDay).mul(glow.x));
  const breathe = sin(time.mul(1.6).add(positionWorld.y.mul(0.9)).add(positionWorld.x.mul(0.4))).mul(0.22).add(1);
  // lit surfaces step back when they glow so the emissive keeps its hue instead of burning to white
  m.colorNode = base.mul(mix(vec3(1, 1, 1), mix(vec3(0.5, 0.36, 0.26), vec3(0.22, 0.22, 0.22), magic), on.clamp(0, 1)));
  m.emissiveNode = mix(WARM.mul(2.6), base.mul(base.add(0.25)).mul(breathe).mul(2.3), magic).mul(on);
  return m;
}

// ---------------------------------------------------------------------------------------------- cloth
/**
 * attribute `cloth` (vec4):
 *   x = distance along the wind from the pole (pole flags: the rest position of every vertex is ON the pole),
 *   y = sway weight (≈ metres from the attachment), z = phase, w = 1 pole flag / 0 hanging cloth.
 */
export function createClothMaterial(u: CityUniforms): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0, side: THREE.DoubleSide, flatShading: true });
  m.name = 'cloth';
  m.colorNode = vertexColor().rgb;
  m.positionNode = Fn(() => {
    const c = attribute('cloth', 'vec4');
    const along = c.x, w = c.y, phase = c.z, kind = c.w;
    const str = u.wind.y;
    const dir = vec3(u.wind.x, 0, u.wind.z);
    const perp = vec3(u.wind.z.negate(), 0, u.wind.x);
    const speed = str.mul(4).add(3.2);
    // pole flag: stream downwind, travelling ripples growing toward the free edge, a little droop
    const w1 = sin(along.mul(1.7).sub(time.mul(speed)).add(phase));
    const w2 = sin(along.mul(3.9).sub(time.mul(speed).mul(1.37)).add(phase.mul(2.3)));
    const flag = dir.mul(along.mul(str.mul(0.08).add(0.9)))
      .add(perp.mul(w1.mul(0.2).add(w2.mul(0.07)).mul(w)))
      .add(vec3(0, along.mul(along).mul(str.oneMinus().mul(0.05).add(0.012)).negate().add(w2.mul(0.05).mul(w)), 0));
    // hanging cloth: leans with the wind and swings, more toward the free end
    const swing = sin(time.mul(1.7).add(phase)).mul(0.55).add(sin(time.mul(2.9).add(phase.mul(1.7)).add(w.mul(2.0))).mul(0.3));
    const hang = dir.mul(w.mul(str.mul(0.3).add(0.06)).mul(swing.mul(0.7).add(0.8)))
      .add(perp.mul(w.mul(0.06).mul(cos(time.mul(2.1).add(phase)))));
    return positionLocal.add(mix(hang, flag, kind));
  })();
  return m;
}

// ---------------------------------------------------------------------------------------------- water
/** Still water with drifting ripples. `uv` = metres from the centre of the basin (so rings are concentric). */
export function createWaterSurfaceMaterial(u: CityUniforms): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.18, metalness: 0 });
  m.name = 'water';
  const p = uv();
  const r = length(p);
  const rings = sin(r.mul(7.0).sub(time.mul(2.6))).mul(0.5).add(0.5);
  const lattice = sin(p.x.mul(3.1).add(time.mul(0.7))).mul(sin(p.y.mul(2.7).sub(time.mul(0.9)))).mul(0.5).add(0.5);
  const k = rings.mul(0.55).add(lattice.mul(0.45));
  const sparkle = smoothstep(0.82, 1.0, k);
  const deep = mix(vec3(0.05, 0.42, 0.62), vec3(0.06, 0.2, 0.42), u.timeOfDay);
  const light = mix(vec3(0.3, 0.8, 0.86), vec3(0.2, 0.55, 0.75), u.timeOfDay);
  m.colorNode = mix(deep, light, k.mul(0.7)).add(sparkle.mul(0.25));
  // a hint of magic at dusk: the water keeps a faint turquoise light of its own
  m.emissiveNode = vec3(0.1, 0.75, 0.8).mul(u.timeOfDay.mul(0.55).add(0.06)).mul(k.mul(0.6).add(0.4)).add(sparkle.mul(u.timeOfDay).mul(0.8));
  return m;
}

/** Falling sheets / jets: `uv.x` = around, `uv.y` = metres along the fall. Unlit, soft, streaked. */
export function createWaterFallMaterial(u: CityUniforms): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.name = 'waterfall';
  const p = uv();
  const flow = p.y.mul(1.4).sub(time.mul(2.4));
  const streak = sin(p.x.mul(40.0).add(sin(flow.mul(2.0)).mul(1.5))).mul(0.5).add(0.5);
  const bands = sin(flow.mul(6.0).add(p.x.mul(9.0))).mul(0.5).add(0.5);
  const k = streak.mul(0.6).add(bands.mul(0.4));
  const day = mix(vec3(0.62, 0.9, 0.98), vec3(1, 1, 1), k);
  const dusk = mix(vec3(0.25, 0.6, 0.8), vec3(0.7, 0.95, 1.0), k);
  m.colorNode = mix(day, dusk, u.timeOfDay);
  m.opacityNode = k.mul(0.45).add(0.4);
  return m;
}

// ---------------------------------------------------------------------------------------------- glow sprites
/**
 * Quads expanded in the vertex shader. `position` = centre (all 4 vertices), `corner` = ±1 quad corner,
 * `sprite` (vec4): x = size (m), y = seed, z = 0 camera-facing halo / 1 flat pool on the ground, w = switch-on time.
 */
function spriteVertex(center: any, corner: any, size: any, flat: any) {
  const world = modelWorldMatrix.mul(vec4(center, 1));
  const viewC = cameraViewMatrix.mul(world);
  // halo: face the camera and come slightly toward it so it does not slice through the lamp or the wall behind
  const billboard = viewC.add(vec4(corner.mul(size), size.mul(0.35), 0));
  const ground = cameraViewMatrix.mul(world.add(vec4(corner.x.mul(size), 0, corner.y.mul(size), 0)));
  return cameraProjectionMatrix.mul(mix(billboard, ground, flat));
}

export function createGlowMaterial(u: CityUniforms): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  m.name = 'glow';
  const corner = attribute('corner', 'vec2');
  const s = attribute('sprite', 'vec4');
  m.vertexNode = spriteVertex(positionGeometry, corner, s.x, s.z);
  const d = length(varying(corner));
  const fall = d.oneMinus().clamp(0, 1);
  const on = varying(smoothstep(s.w, s.w.add(0.12), u.timeOfDay));
  const flicker = varying(sin(time.mul(7.0).add(s.y.mul(40.0))).mul(0.04).add(sin(time.mul(2.3).add(s.y.mul(17.0))).mul(0.05)).add(1.0));
  // halo: tight core + wide soft skirt. pool: flatter.
  const halo = fall.pow(3.0).mul(0.55).add(fall.pow(1.5).mul(0.12));
  const pool = fall.mul(fall).mul(0.2);
  const isPool = varying(s.z);
  m.colorNode = WARM.mul(mix(halo, pool, isPool)).mul(on).mul(flicker);
  return m;
}

/**
 * Chimney smoke: `position` = chimney top, `corner`, `sprite`: x = size, y = seed (0..1), z = rise height, w = unused.
 * Each puff loops: rises, drifts downwind, grows and fades.
 */
export function createSmokeMaterial(u: CityUniforms): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  m.name = 'smoke';
  const corner = attribute('corner', 'vec2');
  const s = attribute('sprite', 'vec4');
  const t = fract(time.mul(0.085).add(s.y));
  const drift = vec3(u.wind.x, 0, u.wind.z).mul(t.mul(t).mul(s.z).mul(u.wind.y.mul(0.9).add(0.15)));
  const wobble = vec3(sin(t.mul(9.0).add(s.y.mul(30.0))).mul(0.25), 0, cos(t.mul(7.0).add(s.y.mul(50.0))).mul(0.25)).mul(t);
  const center = positionGeometry.add(vec3(0, t.mul(s.z), 0)).add(drift).add(wobble);
  const size = s.x.mul(t.mul(1.6).add(0.45));
  m.vertexNode = spriteVertex(center, corner, size, float(0));
  const d = length(varying(corner));
  const soft = smoothstep(1.0, 0.25, d);
  const life = varying(smoothstep(0.0, 0.12, t).mul(smoothstep(1.0, 0.45, t)));
  const day = vec3(0.93, 0.93, 0.95), dusk = vec3(0.6, 0.45, 0.5);
  m.colorNode = mix(day, dusk, u.timeOfDay);
  m.opacityNode = soft.mul(life).mul(0.42);
  return m;
}

// ---------------------------------------------------------------------------------------------- magic
/** Floating rune circle of the mage: procedural rings + ticks, additive, double-sided. `uv` = -1..1 across the disc. */
export function createRuneMaterial(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  m.name = 'rune';
  const p = uv();
  const r = length(p);
  const a = p.y.atan(p.x);
  const ring = (radius: number, width: number) => smoothstep(width, width * 0.35, r.sub(radius).abs());
  const ticks = step(0.5, fract(a.mul(12 / (Math.PI * 2)).add(time.mul(0.05)))).mul(ring(0.8, 0.07));
  const glyphs = step(0.55, sin(a.mul(9.0).sub(time.mul(0.4))).mul(sin(a.mul(23.0).add(1.3))).mul(0.5).add(0.5)).mul(ring(0.58, 0.07));
  const star = smoothstep(0.035, 0.012, cos(a.mul(3.0).add(time.mul(0.3))).mul(r).sub(0.2).abs()).mul(step(r, 0.46));
  const k = max(max(ring(0.95, 0.03), ring(0.68, 0.02)), max(max(ticks, glyphs), max(star, ring(0.46, 0.02))));
  const pulse = sin(time.mul(1.3)).mul(0.15).add(0.85);
  const col = mix(vec3(0.15, 1.0, 0.9), vec3(1.0, 0.75, 0.25), smoothstep(0.5, 0.9, r));
  m.colorNode = col.mul(k).mul(pulse).mul(2.4);
  return m;
}
