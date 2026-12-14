/**
 * The finale, triggered by the last crystal: the belfry beacon ignites (halo + beam of light + slowly turning
 * rays), stylised fireworks burst over the citadel and around the player for SHOW_SECONDS and end on a bouquet,
 * and dozens of sky lanterns rise from every island. After the main show a calmer stream of fireworks and
 * lanterns goes on for as long as the player keeps flying around.
 *
 * Cost: rays 1 draw call, lanterns 2 (opaque paper bodies + additive halos), everything else reuses the shared
 * spark pool / glows / pillars. Lanterns are stateless (looping motion computed in the vertex shader).
 */
import * as THREE from 'three/webgpu';
import { attribute, cos, cross, exp, float, mix, normalize, positionGeometry, sin, smoothstep, step, uniform, vec3 } from './tsl';
import type { GameContext } from '../core/types';
import { sfx } from '../audio';
import type { Glows, Pillars } from './auras';
import type { SparkOptions, SparkPool } from './particles';
import { camPos, camRight, camUp, FAR_FUTURE, fxMesh, glowMaterial, PAL, prng, quadGeometry, rotY, uTime, type N, type RGB } from './shared';

/** Height of the beacon above the walkable top of the belfry. */
const BEACON_HEIGHT = 5.2;
/** Seconds of the dense firework show; it ends on a bouquet of rapid shells. The win is announced right after. */
export const SHOW_SECONDS = 10.5;
const LANTERN_PERIOD = 150;

/** Scratch option objects, reused for every star (no garbage during the show). */
const STAR: SparkOptions = { life: 1, size: 1, color: PAL.white };
const GLITTER: SparkOptions = { life: 0.5, size: 0.8, color: PAL.white, drag: 3, gravity: 1.5 };

const PALETTES: readonly (readonly [RGB, RGB])[] = [
  [PAL.gold, PAL.white],
  [PAL.turquoise, PAL.white],
  [PAL.magenta, PAL.gold],
  [PAL.cyan, PAL.magenta],
  [PAL.lime, PAL.gold],
  [PAL.violet, PAL.rose],
  [PAL.rose, PAL.white],
];

export class Finale {
  started = false;
  private t0 = FAR_FUTURE;
  private nextBurst = FAR_FUTURE;
  private bouquet = 0;
  private uStart = uniform(FAR_FUTURE);
  /** Breeze that carries the lanterns, frozen when the finale starts (a changing direction would make them jump). */
  private uWind = uniform(new THREE.Vector3(1, 0, 0));
  private beaconGlow: number;
  private beamOuter: number;
  private beamInner: number;
  private rays: THREE.Mesh;
  private lanterns: THREE.Mesh[] = [];
  private beacon = new THREE.Vector3();
  private maxLanterns: number;

  constructor(private ctx: GameContext, private pool: SparkPool, private glows: Glows, private pillars: Pillars) {
    const tw = ctx.level.tower;
    this.beacon.set(tw.base[0], tw.base[1] + tw.height + BEACON_HEIGHT, tw.base[2]);
    const b = this.beacon;
    this.beaconGlow = glows.add(b.x, b.y, b.z, 11, [2.6, 1.9, 0.8], { start: FAR_FUTURE, phase: 0.6 });
    this.beamOuter = pillars.add(b.x, b.y - 1, b.z, 320, 7, [0.25, 1.25, 1.2], { start: FAR_FUTURE });
    this.beamInner = pillars.add(b.x, b.y - 1, b.z, 320, 2.2, [3.0, 2.3, 1.0], { start: FAR_FUTURE });

    this.rays = this.buildRays();
    this.rays.visible = false;
    ctx.scene.add(this.rays);

    this.maxLanterns = 72;
    this.buildLanterns();
    ctx.events.on('quality:changed', () => this.applyDensity());
  }

  // ---------------------------------------------------------------- beacon rays
  private buildRays(): THREE.Mesh {
    const COUNT = 6;
    const pos: number[] = [], index: number[] = [];
    for (let r = 0; r < COUNT; r++) {
      const base = r * 4;
      pos.push(0, -1, r, 1, -1, r, 1, 1, r, 0, 1, r);
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(index);
    const q: N = positionGeometry;
    const u: N = q.x, v: N = q.y;
    const on: N = uTime.sub(this.uStart);
    const grow: N = smoothstep(0.2, 2.6, on);
    const ang: N = q.z.mul((Math.PI * 2) / COUNT).add(uTime.mul(0.16));
    const tilt: N = sin(q.z.mul(2.4)).mul(0.12).add(0.2);
    const dir: N = vec3(cos(ang).mul(cos(tilt)), sin(tilt), sin(ang).mul(cos(tilt)));
    const centre: N = vec3(this.beacon.x, this.beacon.y, this.beacon.z);
    const p: N = centre.add(dir.mul(u.mul(62).mul(grow).add(1.2)));
    const side: N = normalize(cross(dir, normalize(camPos.sub(p))));
    const m = glowMaterial();
    m.positionNode = p.add(side.mul(v).mul(mix(0.25, 3.4, u)));
    const across: N = float(1).sub(v.mul(v));
    const light: N = across.mul(across).mul(float(1).sub(u).max(0).pow(1.7)).mul(smoothstep(0, 0.04, u)).mul(grow);
    m.colorNode = vec3(2.3, 1.6, 0.55).mul(light).mul(0.55);
    m.opacityNode = float(0);
    return fxMesh(g, m, 'finale-rays', 22);
  }

  // ---------------------------------------------------------------- sky lanterns
  private buildLanterns(): void {
    const ctx = this.ctx, rnd = prng(2024), count = this.maxLanterns;
    const l0 = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4); // release point xyz, delay
    const l1 = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4); // rise speed, seed, scale, hue
    // Spread over the islands in proportion to their size, shuffled so any prefix covers the whole archipelago.
    const isles = ctx.level.islands.filter((i) => i.flatRadius >= 5);
    const total = isles.reduce((s, i) => s + i.flatRadius, 0);
    for (let n = 0; n < count; n++) {
      let pick = ((n * 0.61803398875) % 1) * total, isle = isles[0];
      for (const i of isles) { if (pick < i.flatRadius) { isle = i; break; } pick -= i.flatRadius; }
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * isle.flatRadius * 0.9;
      l0.setXYZW(n, isle.x + Math.cos(a) * r, isle.topY + 0.6, isle.z + Math.sin(a) * r, 0.8 + (n / count) * 26 + rnd() * 3);
      l1.setXYZW(n, 0.9 + rnd() * 0.9, rnd() * 100, 1.15 + rnd() * 0.6, rnd());
    }

    const a0: N = attribute('aL0', 'vec4'), a1: N = attribute('aL1', 'vec4');
    const seed: N = a1.y;
    const tt: N = uTime.sub(this.uStart).sub(a0.w);
    const age: N = tt.max(0).mod(LANTERN_PERIOD);
    // Eases away from the ground, then a steady climb with a lazy sway and the breeze.
    const rise: N = a1.x.mul(age.sub(float(1).sub(exp(age.mul(-0.5))).div(0.5)));
    const swayAmp: N = age.mul(0.15).min(1).mul(0.8);
    const sway: N = vec3(sin(age.mul(0.45).add(seed.mul(10))).mul(swayAmp), 0, cos(age.mul(0.34).add(seed.mul(7))).mul(swayAmp));
    const wind: N = this.uWind.mul(age.mul(0.22));
    const shown: N = step(0, tt).mul(smoothstep(0, 2.2, age)).mul(float(1).sub(smoothstep(LANTERN_PERIOD - 14, LANTERN_PERIOD - 2, age)));
    const centre: N = a0.xyz.add(vec3(0, rise, 0)).add(sway).add(wind);
    const scale: N = a1.z.mul(shown);
    const flicker: N = sin(uTime.mul(7.3).add(seed.mul(31))).mul(0.08).add(sin(uTime.mul(13.1).add(seed.mul(17))).mul(0.05)).add(0.95);

    // ---- paper bodies (opaque, unlit, emissive)
    {
      const pos: number[] = [], lv: number[] = [];
      const SIDES = 8;
      const prof: [number, number][] = [[0.2, 0], [0.34, 0.2], [0.42, 0.5], [0.38, 0.76], [0.2, 0.9]]; // radius, y
      const ringPt = (ri: number, si: number) => { const a = (si / SIDES) * Math.PI * 2; return [Math.cos(a) * prof[ri][0], prof[ri][1], Math.sin(a) * prof[ri][0]]; };
      const tri = (a: number[], b: number[], c: number[], shade: number) => { for (const p of [a, b, c]) { pos.push(p[0], p[1], p[2]); lv.push(p[1] / 0.9, shade); } };
      for (let s = 0; s < SIDES; s++) {
        const shade = s % 2 ? 0.86 : 1;
        for (let r = 0; r < prof.length - 1; r++) {
          const a = ringPt(r, s), b = ringPt(r, s + 1), c = ringPt(r + 1, s + 1), d = ringPt(r + 1, s);
          tri(a, d, c, shade); tri(a, c, b, shade);
        }
        tri(ringPt(prof.length - 1, s), [0, 0.94, 0], ringPt(prof.length - 1, s + 1), shade * 0.9); // top
        tri(ringPt(0, s), ringPt(0, s + 1), [0, 0.03, 0], 2); // burner seen from below (shade 2 = flame)
      }
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
      g.setAttribute('aV', new THREE.BufferAttribute(new Float32Array(lv), 2));
      g.setAttribute('aL0', l0);
      g.setAttribute('aL1', l1);
      const av: N = attribute('aV', 'vec2');
      const m = new THREE.MeshBasicNodeMaterial();
      m.fog = false;
      const tiltA: N = sin(age.mul(0.45).add(seed.mul(10)).add(1.2)).mul(0.1);
      const lp: N = rotY(positionGeometry, seed.mul(3).add(age.mul(0.08)));
      const tilted: N = vec3(lp.x.add(lp.y.mul(tiltA)), lp.y, lp.z);
      m.positionNode = centre.add(tilted.mul(scale));
      const warm: N = mix(vec3(2.7, 1.25, 0.3), vec3(2.5, 0.62, 0.42), smoothstep(0.55, 0.95, a1.w));
      const paper: N = mix(warm, warm.mul(vec3(0.5, 0.36, 0.3)), smoothstep(0.05, 1, av.x)).mul(av.y.min(1));
      const flame: N = step(1.5, av.y);
      m.colorNode = mix(paper, vec3(3.4, 2.5, 1.1), flame).mul(flicker);
      const mesh = fxMesh(g, m, 'finale-lanterns');
      mesh.visible = false;
      this.lanterns.push(mesh);
      ctx.scene.add(mesh);
    }
    // ---- halos
    {
      const g = quadGeometry();
      g.setAttribute('aL0', l0);
      g.setAttribute('aL1', l1);
      const q: N = positionGeometry;
      const m = glowMaterial();
      const c: N = centre.add(vec3(0, scale.mul(0.42), 0));
      const toCam: N = normalize(camPos.sub(c));
      m.positionNode = c.add(toCam.mul(scale.mul(0.5))).add(camRight.mul(q.x).add(camUp.mul(q.y)).mul(scale.mul(2.1)));
      const r2: N = q.x.mul(q.x).add(q.y.mul(q.y));
      const halo: N = exp(r2.mul(-4.5)).sub(0.0111).max(0);
      m.colorNode = vec3(1.5, 0.62, 0.16).mul(halo).mul(flicker.toVarying()).mul(0.6);
      m.opacityNode = float(0);
      const mesh = fxMesh(g, m, 'finale-lantern-halos', 28);
      mesh.visible = false;
      this.lanterns.push(mesh);
      ctx.scene.add(mesh);
    }
    this.applyDensity();
  }

  private applyDensity(): void {
    const n = Math.min(this.maxLanterns, Math.round(30 + 42 * this.ctx.quality.density));
    for (const m of this.lanterns) (m.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
  }

  // ---------------------------------------------------------------- sequence
  /** Light everything up. `now` = ctx.elapsed. */
  begin(now: number): void {
    if (this.started) return;
    this.started = true;
    this.t0 = now;
    this.uStart.value = now + 0.5;
    const w = this.ctx.env.wind;
    this.uWind.value.set(w.x, 0, w.z).multiplyScalar(0.4 + 0.6 * w.strength);
    this.glows.setStart(this.beaconGlow, now + 0.5);
    this.pillars.setStart(this.beamOuter, now + 0.5);
    this.pillars.setStart(this.beamInner, now + 0.7);
    this.rays.visible = true;
    for (const m of this.lanterns) m.visible = true;
    this.nextBurst = now + 1.1;
    sfx.fanfare(0.35);
    // A fountain of sparks from the beacon as it catches.
    const b = this.beacon;
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, s = 3 + Math.random() * 7;
      this.pool.emit(b.x, b.y, b.z, Math.cos(a) * s, 6 + Math.random() * 9, Math.sin(a) * s, {
        life: 1.2 + Math.random() * 0.9, size: 0.5 + Math.random() * 0.4, color: i % 3 ? PAL.gold : PAL.turquoise,
        drag: 1.1, gravity: 7, streak: 0.09, delay: 0.5 + Math.random() * 0.5,
      });
    }
  }

  update(now: number): void {
    if (!this.started || now < this.nextBurst) return;
    const t = now - this.t0;
    const p = this.ctx.player.position, lvl = this.ctx.level;
    const citadel = lvl.islands[0];
    let x: number, y: number, z: number, groundY: number;
    // Most bursts crown the belfry; some open around the player so the show is in view wherever the last crystal was.
    if (Math.random() < 0.62) {
      const a = Math.random() * Math.PI * 2, r = 9 + Math.random() * 27;
      x = citadel.x + Math.cos(a) * r; z = citadel.z + Math.sin(a) * r;
      y = citadel.topY + 44 + Math.random() * 30; groundY = citadel.topY + 2;
    } else {
      const a = Math.random() * Math.PI * 2, r = 28 + Math.random() * 24;
      x = p.x + Math.cos(a) * r; z = p.z + Math.sin(a) * r;
      y = p.y + 20 + Math.random() * 22; groundY = y - 42;
    }
    this.rocket(x, y, z, groundY);

    // Rockets take about a second to climb: the bouquet is launched early enough to open as the show ends.
    if (t < SHOW_SECONDS - 2.6) this.nextBurst = now + 0.38 + Math.random() * 0.5;
    else if (this.bouquet < 6) { this.bouquet++; this.nextBurst = now + 0.22; } // final bouquet
    else this.nextBurst = now + 1.5 + Math.random() * 2; // afterglow, for as long as the player stays
  }

  /** One star of a shell, with (sometimes) a glitter spark where it dies. All emitted now with delayed start times. */
  private star(x: number, y: number, z: number, vx: number, vy: number, vz: number, at: number, o: SparkOptions, glitter: number): void {
    const pool = this.pool;
    o.delay = at;
    pool.emit(x, y, z, vx, vy, vz, o);
    if (Math.random() >= glitter) return;
    // Same closed form as the vertex shader (linear drag + gravity, swirl around the vertical axis).
    const k = Math.min(6, Math.max(0.05, o.drag ?? 1)), g = o.gravity ?? 0, t = o.life * (0.78 + Math.random() * 0.2);
    const e = (1 - Math.exp(-k * t)) / k, gk = -g / k;
    const dx = vx * e, dy = (vy - gk) * e + gk * t, dz = vz * e;
    const a = (o.swirl ?? 0) * t, c = Math.cos(a), sn = Math.sin(a);
    GLITTER.life = 0.35 + Math.random() * 0.45;
    GLITTER.size = 0.7 + Math.random() * 0.5;
    GLITTER.delay = at + t;
    pool.emit(x + dx * c + dz * sn, y + dy, z + dz * c - dx * sn, 0, -0.6, 0, GLITTER);
  }

  /** One rocket on demand (the shop's « Feu d’artifice »), independent of the finale show. */
  launch(x: number, y: number, z: number, groundY: number): void { this.rocket(x, y, z, groundY); }

  /** A rocket climbs from `groundY` and bursts at (x, y, z). */
  private rocket(x: number, y: number, z: number, groundY: number): void {
    const pool = this.pool, p = this.ctx.player.position;
    const density = this.ctx.quality.density;
    const flight = 0.75 + Math.random() * 0.35;
    const lx = x + (Math.random() - 0.5) * 8, lz = z + (Math.random() - 0.5) * 8;
    const TRAIL = 10;
    for (let i = 0; i < TRAIL; i++) {
      const u = (i + 1) / TRAIL, e = 1 - (1 - u) * (1 - u);
      pool.emit(lx + (x - lx) * e, groundY + (y - groundY) * e, lz + (z - lz) * e, (Math.random() - 0.5) * 1.5, 5 * (1 - u), (Math.random() - 0.5) * 1.5, {
        life: 0.55, size: 0.6, color: PAL.goldHot, drag: 1.5, gravity: 3, streak: 0.14, delay: flight * u * 0.98,
      });
    }

    const [c1, c2] = PALETTES[Math.floor(Math.random() * PALETTES.length)];
    const kind = Math.random();
    const count = Math.round(64 + 70 * density);
    const power = 0.85 + Math.random() * 0.4;
    // flash
    pool.emit(x, y, z, 0, 0, 0, { life: 0.24, size: 13 * power, color: c1, delay: flight });
    pool.emit(x, y, z, 0, 0, 0, { life: 0.18, size: 10 * power, color: PAL.white, delay: flight });
    const S = STAR;
    if (kind < 0.4) {
      // peony: a full two-tone sphere, evenly spread (golden-angle spiral) so the shell reads as a ball
      for (let i = 0; i < count; i++) {
        const cz = 1 - (2 * (i + 0.5)) / count, a = i * 2.39996 + Math.random() * 0.3, s = Math.sqrt(1 - cz * cz), sp = (25 + Math.random() * 4) * power;
        S.life = 1.6 + Math.random() * 0.7; S.size = 1.25 + Math.random() * 0.5; S.color = i % 4 === 0 ? c2 : c1;
        S.drag = 1.55; S.gravity = 2.6; S.swirl = 0; S.streak = 0.15;
        this.star(x, y, z, Math.cos(a) * s * sp, cz * sp, Math.sin(a) * s * sp, flight, S, 0.3);
      }
    } else if (kind < 0.62) {
      // tilted ring around a small heart
      const nx = Math.random() - 0.5, ny = 0.6 + Math.random() * 0.6, nz = Math.random() - 0.5;
      const nl = Math.hypot(nx, ny, nz), ax = nx / nl, ay = ny / nl, az = nz / nl;
      // basis of the ring plane
      let ux = ay, uy = -ax; const uz = 0, ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
      const vx = ay * uz - az * uy, vy = az * ux - ax * uz, vz = ax * uy - ay * ux;
      const ringCount = Math.round(count * 0.55);
      for (let i = 0; i < ringCount; i++) {
        const a = (i / ringCount) * Math.PI * 2, sp = 29 * power, ca = Math.cos(a), sa = Math.sin(a);
        S.life = 1.8 + Math.random() * 0.4; S.size = 1.55; S.color = c1; S.drag = 1.6; S.gravity = 1.6; S.swirl = 0; S.streak = 0.12;
        this.star(x, y, z, (ux * ca + vx * sa) * sp, (uy * ca + vy * sa) * sp, (uz * ca + vz * sa) * sp, flight, S, 0.25);
      }
      for (let i = 0; i < count - ringCount; i++) {
        const cz = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - cz * cz), sp = (8 + Math.random() * 5) * power;
        S.life = 1.3 + Math.random() * 0.6; S.size = 1.1; S.color = c2; S.drag = 1.5; S.gravity = 1.6; S.swirl = 0; S.streak = 0.08;
        this.star(x, y, z, Math.cos(a) * s * sp, cz * sp, Math.sin(a) * s * sp, flight, S, 0);
      }
    } else if (kind < 0.84) {
      // willow: long golden tears that hang in the sky
      const n = Math.round(count * 0.8);
      for (let i = 0; i < n; i++) {
        const cz = Math.random() * 1.6 - 0.6, a = Math.random() * Math.PI * 2, s = Math.sqrt(Math.max(0, 1 - cz * cz)), sp = (15 + Math.random() * 7) * power;
        S.life = 2.6 + Math.random() * 1.0; S.size = 1.0 + Math.random() * 0.35; S.color = i % 5 === 0 ? PAL.white : PAL.gold;
        S.drag = 0.95; S.gravity = 5.5; S.swirl = 0; S.streak = 0.42;
        this.star(x, y, z, Math.cos(a) * s * sp, cz * sp, Math.sin(a) * s * sp, flight, S, 0.45);
      }
    } else {
      // pinwheel: the whole shell swirls around the vertical axis
      const dir = Math.random() < 0.5 ? 1 : -1;
      for (let i = 0; i < count; i++) {
        const cz = Math.random() * 1.2 - 0.6, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - cz * cz), sp = (19 + Math.random() * 8) * power;
        S.life = 1.9 + Math.random() * 0.6; S.size = 1.3; S.color = i % 2 ? c1 : c2; S.drag = 1.5; S.gravity = 1.2; S.swirl = dir * 1.9; S.streak = 0.16;
        this.star(x, y, z, Math.cos(a) * s * sp, cz * sp, Math.sin(a) * s * sp, flight, S, 0.2);
      }
    }

    const dist = Math.hypot(x - p.x, y - p.y, z - p.z);
    // Quieter once the main show is over: the afterglow should not drown the win screen.
    const calm = this.ctx.elapsed - this.t0 > SHOW_SECONDS + 2 ? 0.55 : 1;
    const loud = Math.min(1, Math.max(0.2, 1.15 - dist / 150)) * calm;
    sfx.launch(0, loud * 0.7);
    sfx.firework(flight + Math.min(0.5, dist / 340), loud);
  }
}
