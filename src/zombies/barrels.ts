/**
 * « L'Arène du Cimetière »: the explosive barrels (`level.zombies.barrels`). A red barrel with black hoops and a
 * yellow band. Hit it with anything (a blow, a bolt, a fireball): its fuse fizzles on top for a moment, the barrel
 * swells and blinks… BOOM — the zombies around are hurt hard and thrown away, the barrels nearby go off too, the hero
 * is pushed (never hurt). They are back at the start of every calm.
 * One instanced mesh (one draw call); the flash, smoke and sparks are fx.ts. Zombies walk around them (pushed out of
 * the barrel's circle); the hero walks through them (they are low and he is the one who wants to light them).
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { float, normalView, positionViewDirection, vec3, vertexColor } from 'three/tsl';
import type { GameContext } from '../core/types';
import type { Vec3 } from '../core/level';
import { combat } from '../player/combat';
import type { ZombieFx } from './fx';
import type { Horde, Zombie } from './horde';
import { ARENA } from './tuning';

/** Radius and height of a barrel (m). */
const R = 0.48, H = 1.05;

function coloured(g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex), n = out.getAttribute('position').count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.deleteAttribute('uv');
  return out;
}

function barrelGeometry(): THREE.BufferGeometry {
  const body = new THREE.CylinderGeometry(R * 0.9, R * 0.9, H, 12, 4, false);
  // the belly: wider in the middle
  const p = body.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / (H / 2), k = 1 + 0.12 * (1 - y * y);
    p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k);
  }
  body.computeVertexNormals();
  const parts = [coloured(body.translate(0, H / 2, 0), '#d8342c')];
  for (const y of [0.12, 0.93]) parts.push(coloured(new THREE.CylinderGeometry(R * 0.95, R * 0.95, 0.07, 12).translate(0, y, 0), '#2a2230'));
  parts.push(coloured(new THREE.CylinderGeometry(R * 1.035, R * 1.035, 0.2, 12).translate(0, H / 2, 0), '#ffd23a'));
  // the fuse on the lid
  parts.push(coloured(new THREE.CylinderGeometry(0.03, 0.03, 0.22, 5).translate(0.12, H + 0.1, 0), '#f2e6c8'));
  return mergeGeometries(parts)!;
}

interface Barrel { p: Vec3; present: boolean; /** seconds before the boom (< 0: not lit) */ fuse: number }

export class Barrels {
  readonly list: Barrel[];
  private readonly mesh: THREE.InstancedMesh | null = null;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Vector3();
  private dirty = true;
  private time = 0;
  /** A blow of the blast lands on a zombie (index.ts emits `zombie:hit`). */
  onHit: (z: Zombie, defeated: boolean) => void = () => {};
  /** A barrel blows up. */
  onBoom: (x: number, y: number, z: number) => void = () => {};
  /** A barrel is lit. */
  onLit: () => void = () => {};

  constructor(private readonly ctx: GameContext, private readonly horde: Horde, private readonly fx: ZombieFx) {
    this.list = (ctx.level.zombies?.barrels ?? []).map((p) => ({ p, present: true, fuse: -1 }));
    if (!this.list.length) return;
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0 });
    mat.colorNode = vertexColor(0).rgb;
    const fres = float(1).sub(normalView.dot(positionViewDirection).saturate()).pow(2.5);
    mat.emissiveNode = vec3(1.0, 0.45, 0.3).mul(fres.mul(0.45)).add(vertexColor(0).rgb.mul(0.1));
    this.mesh = new THREE.InstancedMesh(barrelGeometry(), mat, this.list.length);
    this.mesh.name = 'zombies-barrels';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = ctx.quality.tier !== 'low';
    this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    ctx.scene.add(this.mesh);
  }

  /** Every barrel back, unlit (each calm, and a new run). */
  refill(): void { for (const b of this.list) { b.present = true; b.fuse = -1; } this.dirty = true; }

  private light(b: Barrel, fuse: number): void {
    if (!b.present) return;
    if (b.fuse < 0) { b.fuse = fuse; this.onLit(); } else b.fuse = Math.min(b.fuse, fuse);
  }

  /** Lightning falls on (x, z): the barrels within `r` m are lit. */
  zap(x: number, z: number, r: number): void { for (const b of this.list) if (b.present && Math.hypot(b.p[0] - x, b.p[2] - z) < r + R) this.light(b, ARENA.barrel.fuse); }

  /** A melee blow from (px, pz) toward `yaw`, `reach` m, half-arc `arc`: lights the barrels it touches. */
  melee(px: number, py: number, pz: number, yaw: number, reach: number, arc: number): void {
    for (const b of this.list) {
      if (!b.present || Math.abs(b.p[1] - py) > 1.8) continue;
      const dx = b.p[0] - px, dz = b.p[2] - pz, d = Math.hypot(dx, dz);
      if (d - R > reach) continue;
      // a little wider than for the zombies: a blow beside a barrel should light it
      if (arc < Math.PI && d > 0.6 && arc + 0.6 < Math.PI) {
        let a = Math.atan2(dx, dz) - yaw;
        a -= Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));
        if (Math.abs(a) > arc + 0.6) continue;
      }
      this.light(b, ARENA.barrel.fuse);
      this.fx.hit(b.p[0], b.p[1] + 0.6, b.p[2], dx, dz, false);
    }
  }

  /**
   * A projectile moving from `o` along unit `dir` for `len` m: distance to the first barrel it meets (lit at once),
   * or -1. The barrel is a vertical cylinder.
   */
  ray(o: THREE.Vector3, dir: THREE.Vector3, len: number): number {
    let best = -1;
    for (const b of this.list) {
      if (!b.present) continue;
      const cx = b.p[0] - o.x, cz = b.p[2] - o.z;
      const hl = Math.hypot(dir.x, dir.z);
      if (hl < 1e-4) continue;
      const ux = dir.x / hl, uz = dir.z / hl;
      const along = cx * ux + cz * uz; // horizontal distance along the path
      const lat = Math.abs(-cx * uz + cz * ux);
      if (lat > R + 0.15 || along < -R) continue;
      const t = Math.max(0, along - Math.sqrt(Math.max(0, (R + 0.15) ** 2 - lat * lat))) / hl;
      if (t > len) continue;
      const y = o.y + dir.y * t;
      if (y < b.p[1] - 0.1 || y > b.p[1] + H + 0.2) continue;
      if (best < 0 || t < best) best = t;
    }
    if (best >= 0) {
      this.c.copy(dir).multiplyScalar(best).add(o);
      for (const b of this.list) if (b.present && Math.hypot(b.p[0] - this.c.x, b.p[2] - this.c.z) < R + 0.4) this.light(b, ARENA.barrel.fuse * 0.6);
    }
    return best;
  }

  private boom(b: Barrel): void {
    b.present = false; b.fuse = -1; this.dirty = true;
    const B = ARENA.barrel, fx = this.fx;
    const [x, y0, z] = b.p, y = y0 + 0.6;
    // fire, a white-hot flash, smoke and flying sparks
    fx.sparks.emit(x, y, z, 0, 0, 0, { life: 0.25, size: 4.2, color: [2.8, 1.6, 0.4], drag: 1 });
    fx.burst(x, y, z, 34, 9, { life: 0.8, size: 0.24, color: [2.8, 1.1, 0.12], drag: 2.2, gravity: 4 }, 0.5);
    fx.burst(x, y, z, 16, 5, { life: 1.0, size: 0.18, color: [2.8, 2.3, 0.9], drag: 2, gravity: -1 }, 0.9);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + Math.random() * 0.3;
      fx.smoke.puff(x, y, z, Math.cos(a) * 4.5, 1 + Math.random() * 1.5, Math.sin(a) * 4.5, i % 2 ? [0.35, 0.3, 0.32] : [0.9, 0.5, 0.25], 0.7, 1.1, { growth: 1.7, drag: 3 });
    }
    fx.slash.swing(x, y0 + 0.3, z, 0, Math.PI * 2, 0.8, B.radius, 0.3, [2.6, 1.3, 0.4], false, 0);
    // the zombies around
    for (const zb of this.horde.zombies) {
      if (!this.horde.hittable(zb)) continue;
      this.horde.chest(zb, this.c);
      const dx = this.c.x - x, dy = this.c.y - y, dz = this.c.z - z, d = Math.hypot(dx, dy, dz);
      if (d > B.radius + zb.k.radius) continue;
      const k = 1 - 0.5 * Math.min(1, d / B.radius);
      const defeated = this.horde.strike(zb, B.damage * k, dx || 0.01, dz, B.knock * k, B.hop * k);
      this.onHit(zb, defeated);
    }
    // other barrels go off a moment later
    for (const o of this.list) if (o.present && Math.hypot(o.p[0] - x, o.p[2] - z) < B.radius) this.light(o, B.chain);
    // the hero is pushed away, never hurt
    const p = this.ctx.player.position, hx = p.x - x, hz = p.z - z, hd = Math.hypot(hx, hz);
    if (hd < B.radius && Math.abs(p.y - y0) < 2.5) combat.knock(hx || 0.01, hz, B.heroKnock * (1 - 0.5 * hd / B.radius), 5);
    this.onBoom(x, y, z);
  }

  update(dt: number): void {
    if (!this.mesh) return;
    this.time += dt;
    let i = 0;
    for (const b of this.list) {
      const [x, y, z] = b.p;
      let scale = b.present ? 1 : 0;
      if (b.present && b.fuse >= 0) {
        b.fuse -= dt;
        // swells and shakes; the fuse fizzles
        const u = 1 - Math.max(0, b.fuse) / ARENA.barrel.fuse;
        scale = 1 + 0.12 * u + 0.05 * Math.sin(this.time * 50);
        if (Math.random() < dt * 40) this.fx.sparks.emit(x + 0.12, y + H + 0.22, z, (Math.random() - 0.5) * 2, 2 + Math.random() * 2, (Math.random() - 0.5) * 2, { life: 0.35, size: 0.1, color: [2.8, 2.0, 0.5], drag: 2, gravity: 6 });
        this.fx.glows.add(x, y + 0.7, z, 1.2 + u, 1.6 * u + 0.4, 0.5 * u + 0.1, 0.05, 0);
        this.dirty = true;
        if (b.fuse <= 0) { this.boom(b); scale = 0; }
      }
      if (this.dirty) this.mesh.setMatrixAt(i, this.m.compose(this.v.set(x, y, z), this.q.identity(), this.s.set(scale, scale * (b.fuse >= 0 ? 0.97 : 1), scale)));
      i++;
      // zombies walk around a barrel
      if (b.present) for (const zb of this.horde.zombies) {
        if (!zb.active || !zb.grounded || (zb.mode !== 'walk' && zb.mode !== 'stun')) continue;
        const dx = zb.x - x, dz = zb.z - z, d = Math.hypot(dx, dz), min = R + zb.k.radius;
        if (d < min && d > 1e-3 && Math.abs(zb.y - y) < 1.2) { zb.x = x + (dx / d) * min; zb.z = z + (dz / d) * min; }
      }
    }
    if (this.dirty) { this.mesh.instanceMatrix.needsUpdate = true; this.dirty = false; }
  }
}
