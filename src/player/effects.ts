/**
 * Small juice around the hero, 3 draw calls at most:
 *  - a soft blob shadow projected on whatever is below (the landing marker while jumping and gliding),
 *  - chunky dust puffs (one InstancedMesh) on take-off, landing and while running,
 *  - ribbon trails streaming from the wing tips while gliding.
 */
import * as THREE from 'three/webgpu';
import { attribute, float, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import type { GameContext, RayHit } from '../core/types';
import { type BvhCollisionWorld, createRayHit } from '../physics';
import type { PlayerController } from './controller';
import type { HeroModel } from './heroes/types';

const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);

// ------------------------------------------------------------------ dust
const PUFFS = 20;
interface Puff { life: number; max: number; size: number; pos: THREE.Vector3; vel: THREE.Vector3; spin: number }

// ------------------------------------------------------------------ trails
const TRAIL_POINTS = 22;
const TRAIL_SPACING = 0.42;

class Trail {
  readonly pts: THREE.Vector3[] = [];
  count = 0;
  constructor() { for (let i = 0; i < TRAIL_POINTS; i++) this.pts.push(new THREE.Vector3()); }
  reset(p: THREE.Vector3) { for (const q of this.pts) q.copy(p); this.count = 1; }
  /** pts[0] is the head (wing tip); older points follow. */
  push(p: THREE.Vector3) {
    if (this.count === 0) { this.reset(p); return; }
    if (this.pts[1].distanceToSquared(p) > TRAIL_SPACING * TRAIL_SPACING || this.count === 1) {
      const last = this.pts.pop()!;
      this.pts.unshift(last);
      this.pts[1].copy(this.pts[0].copy(p));
      // (pts[0] is the live head, pts[1] the newest fixed point.)
      this.count = Math.min(TRAIL_POINTS, this.count + 1);
    }
    this.pts[0].copy(p);
  }
}

export class PlayerEffects {
  private readonly hit: RayHit = createRayHit();
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();

  private readonly blob: THREE.Mesh;
  private readonly blobOpacity = uniform(0);

  private readonly puffMesh: THREE.InstancedMesh;
  private readonly puffColor = uniform(new THREE.Color(1, 0.97, 0.9));
  private readonly puffs: Puff[] = [];
  private puffCursor = 0;
  private runDust = 0;

  private readonly trailMesh: THREE.Mesh;
  private readonly trailPos: THREE.BufferAttribute;
  private readonly trails = [new Trail(), new Trail()];
  private readonly trailOpacity = uniform(0);
  private trailK = 0;
  private warp = -1;
  /**
   * While true every effect mesh is drawn (fully transparent / zero-sized): pipelines and GPU buffers get created
   * during the very first frames instead of mid-game (no hitch the first time dust or trails appear).
   */
  prewarm = true;

  /** Hide everything at once (studio mode); the next update() shows what is needed again. */
  hide(): void { this.blob.visible = false; this.puffMesh.visible = false; this.trailMesh.visible = false; }

  constructor(ctx: GameContext, private world: BvhCollisionWorld) {
    // ---- blob shadow (blue-violet like every shadow in this world, never black)
    const blobMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const r = uv().sub(0.5).length().mul(2);
    blobMat.colorNode = vec3(0.1, 0.09, 0.28);
    blobMat.opacityNode = float(1).sub(smoothstep(0.15, 1, r)).pow(1.4).mul(this.blobOpacity);
    blobMat.polygonOffset = true; blobMat.polygonOffsetFactor = -2; blobMat.polygonOffsetUnits = -2;
    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), blobMat);
    this.blob.geometry.rotateX(-Math.PI / 2);
    this.blob.renderOrder = 2;
    this.blob.frustumCulled = false;
    this.blob.name = 'player-blob-shadow';
    this.blob.visible = false;
    ctx.scene.add(this.blob);

    // ---- dust puffs: soft round billboards in one InstancedMesh; they swell, drift up and shrink away
    const puffMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const pr = uv().sub(0.5).length().mul(2);
    puffMat.colorNode = this.puffColor;
    puffMat.opacityNode = float(1).sub(smoothstep(0.35, 1, pr)).mul(0.62);
    this.puffMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), puffMat, PUFFS);
    this.puffMesh.frustumCulled = false;
    this.puffMesh.castShadow = false; this.puffMesh.receiveShadow = false;
    this.puffMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.puffMesh.renderOrder = 4;
    this.puffMesh.name = 'player-dust';
    this.puffMesh.visible = false;
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < PUFFS; i++) {
      this.puffs.push({ life: 0, max: 1, size: 0.2, pos: new THREE.Vector3(), vel: new THREE.Vector3(), spin: 0 });
      this.puffMesh.setMatrixAt(i, this.m);
    }
    ctx.scene.add(this.puffMesh);

    // ---- wing-tip trails: two camera-facing ribbons in one geometry
    const verts = TRAIL_POINTS * 2 * 2;
    const pos = new Float32Array(verts * 3), fade = new Float32Array(verts);
    const index: number[] = [];
    for (let t = 0; t < 2; t++) for (let i = 0; i < TRAIL_POINTS; i++) {
      const k = (t * TRAIL_POINTS + i) * 2;
      const f = 1 - i / (TRAIL_POINTS - 1);
      fade[k] = fade[k + 1] = f;
      if (i < TRAIL_POINTS - 1) index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    const geo = new THREE.BufferGeometry();
    this.trailPos = new THREE.BufferAttribute(pos, 3);
    this.trailPos.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.trailPos);
    geo.setAttribute('fade', new THREE.BufferAttribute(fade, 1));
    geo.setIndex(index);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const trailMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const f = attribute('fade', 'float');
    // Faintly turquoise (the colour of magic here) and a bit over 1 so the bloom catches the streaks.
    trailMat.colorNode = vec3(1.25, 1.55, 1.65);
    trailMat.opacityNode = f.mul(f).mul(this.trailOpacity);
    trailMat.fog = false;
    this.trailMesh = new THREE.Mesh(geo, trailMat);
    this.trailMesh.frustumCulled = false;
    this.trailMesh.renderOrder = 3;
    this.trailMesh.name = 'player-trails';
    this.trailMesh.visible = false;
    ctx.scene.add(this.trailMesh);
  }

  private spawnPuff(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number): void {
    const p = this.puffs[this.puffCursor];
    this.puffCursor = (this.puffCursor + 1) % PUFFS;
    p.pos.set(x, y, z); p.vel.set(vx, vy, vz); p.size = size; p.life = life; p.max = life; p.spin = Math.random() * 6.28;
  }

  /** Ring of puffs rolling outward from the feet. */
  burst(at: THREE.Vector3, count: number, speed: number, size: number): void {
    const a0 = Math.random() * 6.28;
    for (let i = 0; i < count; i++) {
      const a = a0 + (i / count) * 6.28 + (Math.random() - 0.5) * 0.5;
      const sp = speed * (0.75 + Math.random() * 0.5);
      const sz = size * (0.75 + Math.random() * 0.5);
      // Centre kept above the ground by most of the radius, so the soft edge hides the cut against the floor.
      this.spawnPuff(at.x + Math.cos(a) * 0.42, at.y + sz * 0.8, at.z + Math.sin(a) * 0.42, Math.cos(a) * sp, 0.25 + Math.random() * 0.4, Math.sin(a) * sp, sz, 0.4 + Math.random() * 0.2);
    }
  }

  update(dt: number, ctx: GameContext, ctrl: PlayerController, hero: HeroModel): void {
    const p = ctrl.renderPos;
    const density = ctx.quality.density;
    const warped = ctrl.warpCount !== this.warp;
    this.warp = ctrl.warpCount;

    // ---------------------------------------------------------------- blob shadow
    let blobGoal = 0;
    if (!ctrl.dead && ctx.game.phase !== 'title' && ctx.game.phase !== 'loading') {
      this.tmp.set(p.x, p.y + 0.9, p.z);
      if (this.world.raycastInto(this.tmp, DOWN, 70, this.hit) && this.hit.normal.y > 0.3) {
        const h = Math.max(0, this.hit.distance - 0.9);
        this.blob.position.copy(this.hit.point).addScaledVector(this.hit.normal, 0.035);
        this.blob.quaternion.setFromUnitVectors(UP, this.hit.normal);
        const size = 1.25 + Math.min(h, 30) * 0.035 + (ctrl.gliding ? 0.5 : 0);
        this.blob.scale.set(size, 1, size);
        // On the ground the real sun shadow does the work; in the air the blob is the landing marker.
        blobGoal = ctrl.grounded ? 0.3 : THREE.MathUtils.lerp(0.5, 0.34, Math.min(h / 30, 1));
      }
    }
    const bo = this.blobOpacity.value + (blobGoal - this.blobOpacity.value) * (warped ? 1 : 1 - Math.exp(-12 * dt));
    this.blobOpacity.value = bo;
    this.blob.visible = bo > 0.01 || this.prewarm;

    // ---------------------------------------------------------------- dust
    if (ctrl.justLanded > 3) this.burst(p, Math.round(THREE.MathUtils.clamp(4 + ctrl.justLanded * 0.35, 5, 11) * (0.6 + 0.4 * density)), 2.2 + Math.min(ctrl.justLanded, 20) * 0.12, 0.15 + Math.min(ctrl.justLanded, 25) * 0.006);
    if (ctrl.justJumped) this.burst(p, 4, 1.6, 0.12);
    const speed = Math.hypot(ctrl.vel.x, ctrl.vel.z);
    if (ctrl.grounded && speed > 5) {
      this.runDust -= dt;
      if (this.runDust <= 0) {
        this.runDust = 0.16 + Math.random() * 0.08;
        // Born under the foot that is on the ground (the lower one), kept within the footprint of the capsule.
        hero.getAnchor('footL', this.tmp); hero.getAnchor('footR', this.tmp2);
        const foot = this.tmp.y <= this.tmp2.y ? this.tmp : this.tmp2;
        const fx = THREE.MathUtils.clamp(foot.x - p.x, -0.3, 0.3), fz = THREE.MathUtils.clamp(foot.z - p.z, -0.3, 0.3);
        this.spawnPuff(p.x + fx + (Math.random() - 0.5) * 0.12, p.y + 0.09, p.z + fz + (Math.random() - 0.5) * 0.12, -ctrl.vel.x * 0.1, 0.35 + Math.random() * 0.3, -ctrl.vel.z * 0.1, 0.1 + Math.random() * 0.04, 0.36);
      }
    } else this.runDust = 0;
    // Billboards face whichever camera will actually render this frame (the debug override is applied later by main.ts).
    let camPos = ctx.camera.position, camQuat = ctx.camera.quaternion;
    if (ctx.cameraOverride) {
      camPos = ctx.cameraOverride.position;
      camQuat = this.q.setFromRotationMatrix(this.m.lookAt(camPos, ctx.cameraOverride.target, UP));
    }
    let alive = false;
    for (let i = 0; i < PUFFS; i++) {
      const puff = this.puffs[i];
      if (puff.life <= 0) continue;
      puff.life -= dt;
      if (puff.life <= 0) { this.m.makeScale(0, 0, 0); this.puffMesh.setMatrixAt(i, this.m); alive = true; continue; }
      alive = true;
      const drag = Math.exp(-4.5 * dt);
      puff.vel.x *= drag; puff.vel.z *= drag; puff.vel.y += (0.35 - puff.vel.y) * (1 - Math.exp(-3 * dt));
      puff.pos.addScaledVector(puff.vel, dt);
      const t = 1 - puff.life / puff.max;
      // Swell quickly, then shrink away (billboard: faces the camera).
      const sc = puff.size * 2 * (t < 0.25 ? 0.4 + 0.6 * (t / 0.25) : 1 - Math.pow((t - 0.25) / 0.75, 2)) * (1 + t * 0.7);
      this.m.compose(puff.pos, camQuat, this.s.set(sc, sc, sc));
      this.puffMesh.setMatrixAt(i, this.m);
    }
    if (alive) this.puffMesh.instanceMatrix.needsUpdate = true;
    this.puffMesh.visible = alive || this.prewarm;
    // Dust takes the colour of the light: cream at midday, peach then dusky mauve toward the evening.
    const tod = ctx.env.timeOfDay;
    (this.puffColor.value as THREE.Color).setRGB(1 - 0.22 * tod, 0.97 - 0.33 * tod, 0.9 - 0.3 * tod);

    // ---------------------------------------------------------------- wing-tip trails
    const flying = ctrl.gliding && !ctrl.inUpdraft && speed > 7 && hero.gliderAmount > 0.8;
    this.trailK += ((flying ? 1 : 0) - this.trailK) * (1 - Math.exp(-(flying ? 3 : 5) * dt));
    if (warped) this.trailK = 0;
    const showTrails = this.trailK > 0.02;
    if (showTrails || flying) {
      const arr = this.trailPos.array as Float32Array;
      for (let t = 0; t < 2; t++) {
        const trail = this.trails[t];
        hero.getAnchor(t === 0 ? 'wingTipL' : 'wingTipR', this.tmp);
        if (!this.trailMesh.visible || warped) trail.reset(this.tmp);
        trail.push(this.tmp);
        for (let i = 0; i < TRAIL_POINTS; i++) {
          const a = trail.pts[i], b = trail.pts[Math.min(i + 1, TRAIL_POINTS - 1)], prev = trail.pts[Math.max(i - 1, 0)];
          // Ribbon faces the camera: side = segment direction × view direction.
          this.tmp2.subVectors(prev, b);
          this.side.subVectors(camPos, a).cross(this.tmp2);
          const len = this.side.length();
          if (len > 1e-5) this.side.multiplyScalar(1 / len); else this.side.set(0, 1, 0);
          const w = 0.05 * (1 - i / TRAIL_POINTS) + 0.012;
          const k = (t * TRAIL_POINTS + i) * 6;
          arr[k] = a.x + this.side.x * w; arr[k + 1] = a.y + this.side.y * w; arr[k + 2] = a.z + this.side.z * w;
          arr[k + 3] = a.x - this.side.x * w; arr[k + 4] = a.y - this.side.y * w; arr[k + 5] = a.z - this.side.z * w;
        }
      }
      this.trailPos.needsUpdate = true;
    }
    this.trailMesh.visible = showTrails || this.prewarm;
    this.trailOpacity.value = this.trailK * 0.75;
  }
}
