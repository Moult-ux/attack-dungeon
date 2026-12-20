/**
 * The things lying around the night: the four weapon racks (`level.zombies.caches`) and the three heart potions
 * (`level.zombies.potions`).
 *   rack    a little stone pedestal with a gold rim; the weapon floats above it, turning slowly, its metal glinting
 *           gold, a soft golden halo around it (visible from afar at night, hidden by walls, fading beyond ~60 m —
 *           never a light pillar) and a few twinkles. Touch it: the weapon is yours (index.ts does the rest).
 *   potion  a heart-shaped flask of glowing pink potion on a smaller pedestal, bobbing; +1 heart. Back every wave.
 *   crate   « L'Arène du Cimetière »: a cache with a `wave` is a wooden crate with gold corners that falls from the sky
 *           (under a little parachute of light) at the start of the calm before its wave; until then it is not there.
 *           Touch it once it has landed: it bursts open and the weapon is yours.
 * Draw calls: pedestals 1 (instanced), crates 1 (instanced), flasks 1 (instanced), floating weapons ≤ 4 (shared
 * material), halos (fx.glows).
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { float, normalView, positionViewDirection, vec3, vertexColor } from 'three/tsl';
import type { GameContext, WeaponKey } from '../core/types';
import type { HeartPickup, WeaponCache } from '../core/level';
import type { WeaponModels } from '../player/weapon';
import type { ZombieFx } from './fx';

/** How each weapon floats above its rack: height of the grip, tilt, size. */
const FLOAT: Record<Exclude<WeaponKey, 'poings'>, { y: number; tilt: number; scale: number }> = {
  epee: { y: 1.1, tilt: 0.12, scale: 0.86 },
  hache: { y: 1.15, tilt: 0.1, scale: 0.76 },
  arbalete: { y: 1.55, tilt: 0.2, scale: 0.9 },
  baton: { y: 1.6, tilt: 0.12, scale: 0.68 },
};
/** Where the halo sits above the feet of the rack. */
const HALO_Y = 1.6;

function coloured(g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const c = new THREE.Color(hex), n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) {
    const m = out.getAttribute('position').count, col2 = new Float32Array(m * 3);
    for (let i = 0; i < m; i++) { col2[i * 3] = c.r; col2[i * 3 + 1] = c.g; col2[i * 3 + 2] = c.b; }
    out.setAttribute('color', new THREE.BufferAttribute(col2, 3));
  } else out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.deleteAttribute('uv');
  return out;
}

function pedestalGeometry(): THREE.BufferGeometry {
  const parts = [
    coloured(new THREE.CylinderGeometry(0.5, 0.58, 0.2, 8).translate(0, 0.1, 0), '#7d7690'),
    coloured(new THREE.CylinderGeometry(0.42, 0.46, 0.08, 8).translate(0, 0.24, 0), '#948ca6'),
    coloured(new THREE.CylinderGeometry(0.2, 0.24, 0.48, 8).translate(0, 0.52, 0), '#a49cb4'),
    coloured(new THREE.CylinderGeometry(0.4, 0.3, 0.1, 8).translate(0, 0.81, 0), '#6b4a35'),
    coloured(new THREE.CylinderGeometry(0.43, 0.43, 0.045, 8).translate(0, 0.875, 0), '#e8b440'),
  ];
  return mergeGeometries(parts)!;
}

function flaskGeometry(): THREE.BufferGeometry {
  // a heart: two round lobes over a point, a short neck and a cork
  const lobe = (x: number) => coloured(new THREE.SphereGeometry(0.12, 12, 8).scale(1, 1, 0.8).translate(x, 0.07, 0), '#ff3d6e');
  const point = coloured(new THREE.ConeGeometry(0.205, 0.24, 12, 1).rotateX(Math.PI).scale(1, 1, 0.66).translate(0, -0.08, 0), '#ff3d6e');
  const neck = coloured(new THREE.CylinderGeometry(0.045, 0.06, 0.1, 8).translate(0, 0.2, 0), '#ffd0dc');
  const cork = coloured(new THREE.CylinderGeometry(0.05, 0.045, 0.06, 8).translate(0, 0.27, 0), '#a8703f');
  return mergeGeometries([lobe(0.085), lobe(-0.085), point, neck, cork])!;
}

function crateGeometry(): THREE.BufferGeometry {
  const parts = [coloured(new THREE.BoxGeometry(0.9, 0.8, 0.9).translate(0, 0.4, 0), '#a8703f')];
  // planks' dark seams and the gold corners
  for (const y of [0.2, 0.6]) parts.push(coloured(new THREE.BoxGeometry(0.94, 0.04, 0.94).translate(0, y, 0), '#6b4528'));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(coloured(new THREE.BoxGeometry(0.14, 0.84, 0.14).translate(sx * 0.42, 0.42, sz * 0.42), '#e8b440'));
  parts.push(coloured(new THREE.BoxGeometry(0.96, 0.06, 0.96).translate(0, 0.82, 0), '#e8b440'));
  return mergeGeometries(parts)!;
}

/** Seconds a crate takes to fall from the sky. */
const FALL_TIME = 1.6, FALL_HEIGHT = 28;

interface Rack {
  cache: WeaponCache; taken: boolean; mesh: THREE.Mesh | null; t: number;
  /** a crate (cache.wave set): its index in the crates mesh, -1 otherwise */
  crate: number;
  /** the crate has not fallen yet (not drawn, not pickable) */
  hidden: boolean;
  /** seconds since the crate started falling (≥ FALL_TIME: on the ground) */
  fall: number;
}
interface Potion { p: HeartPickup; present: boolean; respawn: number }

export class Props {
  readonly racks: Rack[];
  readonly potions: Potion[];
  private readonly pedestals: THREE.InstancedMesh;
  private readonly flasks: THREE.InstancedMesh;
  private readonly crates: THREE.InstancedMesh | null = null;
  /** A crate has just landed (index.ts: sound). */
  onLand: (r: Rack) => void = () => {};
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private twinkle = 0;

  constructor(private readonly ctx: GameContext, private readonly fx: ZombieFx) {
    const zl = ctx.level.zombies!;
    let nc = 0;
    this.racks = zl.caches.map((cache) => ({ cache, taken: false, mesh: null, t: Math.random() * 10, crate: cache.wave ? nc++ : -1, hidden: !!cache.wave, fall: FALL_TIME }));
    this.potions = zl.potions.map((p) => ({ p, present: true, respawn: 0 }));

    const stone = new THREE.MeshStandardNodeMaterial({ roughness: 0.82, metalness: 0 });
    stone.colorNode = vertexColor(0).rgb;
    const fres = float(1).sub(normalView.dot(positionViewDirection).saturate()).pow(2.5);
    stone.emissiveNode = vec3(0.35, 0.4, 0.7).mul(fres.mul(0.35)).add(vertexColor(0).rgb.mul(0.06));
    const n = this.racks.length + this.potions.length;
    this.pedestals = new THREE.InstancedMesh(pedestalGeometry(), stone, n);
    this.pedestals.name = 'zombies-pedestals';
    this.pedestals.castShadow = ctx.quality.tier !== 'low';
    this.pedestals.receiveShadow = true;
    let i = 0;
    for (const r of this.racks) this.pedestals.setMatrixAt(i++, this.m.compose(this.v.set(...r.cache.position), this.q.setFromEuler(this.e.set(0, r.cache.yaw, 0)), this.s.setScalar(r.crate >= 0 ? 0 : 1)));
    for (const p of this.potions) this.pedestals.setMatrixAt(i++, this.m.compose(this.v.set(...p.p.position), this.q.identity(), this.s.set(0.62, 0.7, 0.62)));
    this.pedestals.computeBoundingSphere();
    ctx.scene.add(this.pedestals);

    if (nc > 0) {
      const wood = new THREE.MeshStandardNodeMaterial({ roughness: 0.7, metalness: 0 });
      wood.colorNode = vertexColor(0).rgb;
      wood.emissiveNode = vec3(0.9, 0.7, 0.3).mul(fres.mul(0.4)).add(vertexColor(0).rgb.mul(0.08));
      this.crates = new THREE.InstancedMesh(crateGeometry(), wood, nc);
      this.crates.name = 'zombies-crates';
      this.crates.frustumCulled = false;
      this.crates.castShadow = ctx.quality.tier !== 'low';
      this.crates.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let k = 0; k < nc; k++) this.crates.setMatrixAt(k, this.m.makeScale(0, 0, 0));
      ctx.scene.add(this.crates);
    }

    const glass = new THREE.MeshStandardNodeMaterial({ roughness: 0.25, metalness: 0 });
    glass.colorNode = vertexColor(0).rgb;
    glass.emissiveNode = vertexColor(0).rgb.mul(vec3(1.1, 0.35, 0.5)).add(vec3(1.0, 0.8, 0.9).mul(fres.mul(0.8)));
    this.flasks = new THREE.InstancedMesh(flaskGeometry(), glass, this.potions.length);
    this.flasks.name = 'zombies-potions';
    this.flasks.frustumCulled = false;
    this.flasks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    ctx.scene.add(this.flasks);
  }

  /** The floating weapons, once the models are loaded. */
  attach(models: WeaponModels): void {
    for (const r of this.racks) {
      const mesh = new THREE.Mesh(models.geometry[r.cache.weapon], models.glintMaterial);
      mesh.name = `zombies-rack-${r.cache.weapon}`;
      mesh.castShadow = false;
      mesh.visible = !r.taken && !r.hidden;
      r.mesh = mesh;
      this.ctx.scene.add(mesh);
    }
  }

  /** A new night: every rack and potion is back. */
  reset(): void {
    for (const r of this.racks) {
      r.taken = false; r.hidden = r.crate >= 0; r.fall = FALL_TIME;
      if (r.mesh) r.mesh.visible = !r.hidden;
      if (r.crate >= 0 && this.crates) this.crates.setMatrixAt(r.crate, this.m.makeScale(0, 0, 0));
    }
    if (this.crates) this.crates.instanceMatrix.needsUpdate = true;
    this.refillPotions();
  }

  /** On the ground and not taken yet: may be picked up, and pointed at by the hint. */
  available(r: Rack): boolean { return !r.taken && !r.hidden && r.fall >= FALL_TIME; }

  /** A crate starts falling from the sky. */
  drop(r: Rack): void {
    if (r.crate < 0 || !r.hidden || r.taken) return;
    r.hidden = false; r.fall = 0;
    if (r.mesh) r.mesh.visible = true;
  }

  refillPotions(): void { for (const p of this.potions) p.present = true; }

  take(r: Rack): void {
    r.taken = true;
    if (r.mesh) r.mesh.visible = false;
    const [x, y, z] = r.cache.position;
    if (r.crate >= 0 && this.crates) {
      // the crate bursts open: planks fly
      this.crates.setMatrixAt(r.crate, this.m.makeScale(0, 0, 0));
      this.crates.instanceMatrix.needsUpdate = true;
      for (let i = 0; i < 16; i++) {
        const a = Math.random() * Math.PI * 2, sp = 2.5 + Math.random() * 3.5;
        this.fx.sparks.emit(x + Math.cos(a) * 0.3, y + 0.5, z + Math.sin(a) * 0.3, Math.cos(a) * sp, 3 + Math.random() * 4, Math.sin(a) * sp,
          { life: 0.8, size: 0.2, color: i % 3 ? [0.55, 0.33, 0.16] : [1.6, 1.1, 0.3], drag: 1, gravity: 14 });
      }
    }
    this.fx.burst(x, y + HALO_Y, z, 28, 6, { life: 1.1, size: 0.2, color: [2.6, 1.9, 0.5], drag: 2, gravity: 2, swirl: 2 }, 0.6);
    this.fx.burst(x, y + HALO_Y, z, 14, 3, { life: 1.4, size: 0.14, color: [2.4, 2.3, 2.0], drag: 1.5, gravity: -1.5, swirl: -2 }, 1);
  }

  drink(p: Potion): void {
    p.present = false;
    const [x, y, z] = p.p.position;
    this.fx.burst(x, y + 1.0, z, 18, 3.5, { life: 0.9, size: 0.17, color: [2.6, 0.5, 1.0], drag: 2, gravity: -1.2, swirl: 2 }, 0.9);
  }

  /** Every frame: animation, halos, twinkles. `eye` = camera position (halo fade with distance). */
  update(dt: number, time: number, eye: THREE.Vector3, night: number): void {
    const fx = this.fx;
    this.twinkle -= dt;
    const tw = this.twinkle <= 0;
    if (tw) this.twinkle = 0.22;
    let cratesMoved = false;
    for (const r of this.racks) {
      if (r.taken || r.hidden) continue;
      const [x, y0, z] = r.cache.position;
      // a falling crate: from high in the sky, swaying under its glow, faster near the end; dust when it lands
      let y = y0;
      if (r.crate >= 0 && this.crates && r.fall < FALL_TIME) {
        const before = r.fall;
        r.fall = Math.min(FALL_TIME, r.fall + dt);
        const u = r.fall / FALL_TIME;
        const drop = FALL_HEIGHT * (1 - u) * (1 - u * 0.35);
        y = y0 + drop;
        const sway = drop > 0.01 ? Math.sin(r.fall * 5) * 0.18 * (1 - u) : 0;
        this.crates.setMatrixAt(r.crate, this.m.compose(this.v.set(x, y, z), this.q.setFromEuler(this.e.set(sway, r.cache.yaw, sway * 0.6)), this.s.setScalar(1)));
        cratesMoved = true;
        if (drop > 0.01) {
          fx.glows.add(x, y + 1.6, z, 1.4, 1.2, 0.9, 0.35, 0);
          if (tw) fx.sparks.emit(x, y + 0.9, z, 0, 0.4, 0, { life: 0.8, size: 0.14, color: [2.6, 2.0, 0.6], drag: 1, gravity: -0.5 });
        }
        if (before < FALL_TIME && r.fall >= FALL_TIME) {
          for (let i = 0; i < 10; i++) {
            const a = (i / 10) * Math.PI * 2;
            fx.smoke.puff(x + Math.cos(a) * 0.5, y0 + 0.1, z + Math.sin(a) * 0.5, Math.cos(a) * 3.5, 0.4, Math.sin(a) * 3.5, [0.6, 0.55, 0.5], 0.4, 0.7, { growth: 1.5, drag: 3 });
          }
          this.onLand(r);
        }
      }
      if (!r.mesh) continue;
      r.t += dt;
      const f = FLOAT[r.cache.weapon];
      const bob = Math.sin(r.t * 1.6) * 0.08;
      r.mesh.position.set(x, y + f.y + bob, z);
      r.mesh.rotation.set(f.tilt, r.cache.yaw + r.t * 0.9, 0, 'YXZ');
      r.mesh.scale.setScalar(f.scale);
      // halo: warm gold, breathing; fades out far away
      const d = eye.distanceTo(this.v.set(x, y + HALO_Y, z));
      const far = 1 - THREE.MathUtils.smoothstep(d, 45, 70);
      if (far > 0.01) {
        const k = (0.75 + 0.25 * Math.sin(r.t * 2.4)) * far * (0.55 + 0.45 * night);
        fx.glows.add(x, y + HALO_Y + bob, z, 1.5, 1.3 * k, 0.85 * k, 0.28 * k, 0);
        fx.glows.add(x, y + 0.95, z, 0.9, 0.9 * k, 0.6 * k, 0.2 * k, 0);
      }
      if (tw && d < 50 && Math.random() < 0.7) {
        const a = Math.random() * Math.PI * 2, rr = 0.25 + Math.random() * 0.35;
        fx.sparks.emit(x + Math.cos(a) * rr, y + 1.0 + Math.random() * 1.1, z + Math.sin(a) * rr, 0, 0.35, 0,
          { life: 0.9, size: 0.13, color: Math.random() < 0.5 ? [2.6, 2.0, 0.6] : [2.4, 2.4, 2.2], drag: 1, gravity: -0.2 });
      }
    }
    if (cratesMoved && this.crates) this.crates.instanceMatrix.needsUpdate = true;
    let n = 0;
    for (const p of this.potions) {
      if (!p.present) continue;
      const [x, y, z] = p.p.position;
      const ph = x * 0.37 + z * 0.11;
      const bob = Math.sin(time * 2 + ph) * 0.06;
      this.flasks.setMatrixAt(n++, this.m.compose(this.v.set(x, y + 0.98 + bob, z), this.q.setFromEuler(this.e.set(0, time * 1.2 + ph, Math.sin(time * 1.7 + ph) * 0.12)), this.s.setScalar(1.25)));
      const d = eye.distanceTo(this.v);
      const far = 1 - THREE.MathUtils.smoothstep(d, 35, 60);
      if (far > 0.01) { const k = (0.8 + 0.2 * Math.sin(time * 3 + ph)) * far * (0.55 + 0.45 * night); fx.glows.add(x, y + 0.98 + bob, z, 1.05, 1.5 * k, 0.25 * k, 0.55 * k, 0); }
      if (tw && d < 40 && Math.random() < 0.35) fx.sparks.emit(x + (Math.random() - 0.5) * 0.4, y + 0.9 + Math.random() * 0.4, z + (Math.random() - 0.5) * 0.4, 0, 0.5, 0, { life: 0.8, size: 0.1, color: [2.6, 0.6, 1.2], drag: 1, gravity: -0.3 });
    }
    this.flasks.count = n;
    this.flasks.visible = n > 0;
    if (n > 0) this.flasks.instanceMatrix.needsUpdate = true;
  }
}
