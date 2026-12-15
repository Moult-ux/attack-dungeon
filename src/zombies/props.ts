/**
 * The things lying around the night: the four weapon racks (`level.zombies.caches`) and the three heart potions
 * (`level.zombies.potions`).
 *   rack    a little stone pedestal with a gold rim; the weapon floats above it, turning slowly, its metal glinting
 *           gold, a soft golden halo around it (visible from afar at night, hidden by walls, fading beyond ~60 m —
 *           never a light pillar) and a few twinkles. Touch it: the weapon is yours (index.ts does the rest).
 *   potion  a heart-shaped flask of glowing pink potion on a smaller pedestal, bobbing; +1 heart. Back every wave.
 * Draw calls: pedestals 1 (instanced), flasks 1 (instanced), floating weapons ≤ 4 (shared material), halos (fx.glows).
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
  epee: { y: 1.12, tilt: 0.12, scale: 0.62 },
  hache: { y: 1.18, tilt: 0.1, scale: 0.56 },
  arbalete: { y: 1.55, tilt: 0.2, scale: 0.7 },
  baton: { y: 1.62, tilt: 0.12, scale: 0.55 },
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

interface Rack { cache: WeaponCache; taken: boolean; mesh: THREE.Mesh | null; t: number }
interface Potion { p: HeartPickup; present: boolean; respawn: number }

export class Props {
  readonly racks: Rack[];
  readonly potions: Potion[];
  private readonly pedestals: THREE.InstancedMesh;
  private readonly flasks: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private twinkle = 0;

  constructor(private readonly ctx: GameContext, private readonly fx: ZombieFx) {
    const zl = ctx.level.zombies!;
    this.racks = zl.caches.map((cache) => ({ cache, taken: false, mesh: null, t: Math.random() * 10 }));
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
    for (const r of this.racks) this.pedestals.setMatrixAt(i++, this.m.compose(this.v.set(...r.cache.position), this.q.setFromEuler(this.e.set(0, r.cache.yaw, 0)), this.s.setScalar(1)));
    for (const p of this.potions) this.pedestals.setMatrixAt(i++, this.m.compose(this.v.set(...p.p.position), this.q.identity(), this.s.set(0.62, 0.7, 0.62)));
    this.pedestals.computeBoundingSphere();
    ctx.scene.add(this.pedestals);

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
      mesh.visible = !r.taken;
      r.mesh = mesh;
      this.ctx.scene.add(mesh);
    }
  }

  /** A new night: every rack and potion is back. */
  reset(): void {
    for (const r of this.racks) { r.taken = false; if (r.mesh) r.mesh.visible = true; }
    this.refillPotions();
  }

  refillPotions(): void { for (const p of this.potions) p.present = true; }

  take(r: Rack): void {
    r.taken = true;
    if (r.mesh) r.mesh.visible = false;
    const [x, y, z] = r.cache.position;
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
    for (const r of this.racks) {
      if (r.taken || !r.mesh) continue;
      r.t += dt;
      const f = FLOAT[r.cache.weapon];
      const [x, y, z] = r.cache.position;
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
