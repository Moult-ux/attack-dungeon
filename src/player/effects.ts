/**
 * Small juice around the hero, 4 draw calls at most:
 *  - a soft blob shadow projected on whatever is below (the landing marker while jumping and gliding),
 *  - chunky dust puffs (one InstancedMesh) on take-off, landing, air jumps and while running,
 *  - ribbon trails streaming from the wing tips while gliding, in the style of the equipped « sillage »
 *    (`setTrailStyle`: colours head → tail or a rainbow, width, length, opacity),
 *  - the sparkle pool (sparkles.ts): glints / petals / embers shed by the wing tips (and the feet for the Comète),
 *    wind streaks of the « Bottes de vent », bursts when an item is tried on, confetti when one is bought.
 * Every style works for every hero: the ribbons and sparkles only ask the hero for `getAnchor()`.
 */
import * as THREE from 'three/webgpu';
import { attribute, float, fract, mix, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import { DEFAULT_SILLAGE, sillageById, type HDR, type SillageStyle } from '../core/catalogue';
import type { GameContext, RayHit } from '../core/types';
import { type BvhCollisionWorld, createRayHit } from '../physics';
import type { PlayerController } from './controller';
import type { HeroModel } from './heroes/types';
import { Shape, SparklePool } from './sparkles';

const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);

// ------------------------------------------------------------------ dust
const PUFFS = 20;
interface Puff { life: number; max: number; size: number; pos: THREE.Vector3; vel: THREE.Vector3; spin: number }

// ------------------------------------------------------------------ trails
/** Points of today's ribbon (length 1); a style's `length` multiplies it, up to TRAIL_MAX. */
const TRAIL_POINTS = 22;
const TRAIL_MAX = 44;
const TRAIL_SPACING = 0.42;
/** Points of a ribbon in the fitting room of the shop (≈ 4.6 m: it stays in the picture). */
const TRAIL_FITTING = 12;

class Trail {
  readonly pts: THREE.Vector3[] = [];
  count = 0;
  constructor() { for (let i = 0; i < TRAIL_MAX; i++) this.pts.push(new THREE.Vector3()); }
  reset(p: THREE.Vector3) { for (const q of this.pts) q.copy(p); this.count = 1; }
  /** Moves every fixed point by (x, y, z): the ribbon of a hovering hero streams in the wind. */
  advect(x: number, y: number, z: number) { for (let i = 1; i < this.count; i++) { const q = this.pts[i]; q.x += x; q.y += y; q.z += z; } }
  /** pts[0] is the head (wing tip); older points follow. `n` = points in use. */
  push(p: THREE.Vector3, n: number) {
    if (this.count === 0) { this.reset(p); return; }
    if (this.pts[1].distanceToSquared(p) > TRAIL_SPACING * TRAIL_SPACING || this.count === 1) {
      const last = this.pts.pop()!;
      this.pts.unshift(last);
      this.pts[1].copy(this.pts[0].copy(p));
      // (pts[0] is the live head, pts[1] the newest fixed point.)
      this.count = Math.min(n, this.count + 1);
    }
    this.pts[0].copy(p);
  }
}

/** Shape of the sparkles a style sheds (the catalogue describes the motion; the look follows from it). */
function sparkleShape(style: SillageStyle): Shape {
  const s = style.sparkle;
  if (!s) return Shape.Star;
  if (s.life >= 1.2 && s.gravity < 1.4) return Shape.Petal;   // slow, floating: petals
  if (s.gravity >= 2) return Shape.Ember;                     // heavy and hot: embers
  return Shape.Star;
}

export class PlayerEffects {
  private readonly hit: RayHit = createRayHit();
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly outward = new THREE.Vector3();
  private readonly blow = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();
  private readonly colour = new THREE.Color();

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
  private readonly trailHead = uniform(new THREE.Vector3(1.25, 1.55, 1.65));
  private readonly trailTail = uniform(new THREE.Vector3(1.25, 1.55, 1.65));
  private readonly trailRainbow = uniform(0);
  /** Index of the last point in use (fade and colour run from 0 at the tip to 1 there). */
  private readonly trailLast = uniform(TRAIL_POINTS - 1);
  private readonly trailClock = uniform(0);
  private trailK = 0;
  private warp = -1;
  private style: SillageStyle = sillageById(DEFAULT_SILLAGE).style;
  private trailN = TRAIL_POINTS;
  private shape: Shape = Shape.Star;

  private readonly sparkles = new SparklePool();
  private readonly emitAcc = [0, 0, 0, 0];
  private streakAcc = 0;
  private time = 0;
  private readonly heroVel = new THREE.Vector3();
  /**
   * Fitting room of the shop (set by the player module): the hero hovers in place, so the ribbons are blown back
   * by this wind (world m/s) instead of being left behind by motion. null = normal play.
   */
  fittingWind: THREE.Vector3 | null = null;
  /** « Bottes de vent » are on: wind streaks at the feet when running fast. */
  windBoots = false;
  /** One-shot (cleared after use): the jump of this frame was taken in the air (« Double saut »). */
  airJump = false;
  /**
   * While true every effect mesh is drawn (fully transparent / zero-sized): pipelines and GPU buffers get created
   * during the very first frames instead of mid-game (no hitch the first time dust or trails appear).
   */
  prewarm = true;

  /** Hide everything at once (studio mode); the next update() shows what is needed again. */
  hide(): void { this.blob.visible = false; this.puffMesh.visible = false; this.trailMesh.visible = false; this.sparkles.mesh.visible = false; }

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
    const verts = TRAIL_MAX * 2 * 2;
    const pos = new Float32Array(verts * 3), along = new Float32Array(verts);
    const index: number[] = [];
    for (let t = 0; t < 2; t++) for (let i = 0; i < TRAIL_MAX; i++) {
      const k = (t * TRAIL_MAX + i) * 2;
      along[k] = along[k + 1] = i;
      if (i < TRAIL_MAX - 1) index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    const geo = new THREE.BufferGeometry();
    this.trailPos = new THREE.BufferAttribute(pos, 3);
    this.trailPos.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.trailPos);
    geo.setAttribute('along', new THREE.BufferAttribute(along, 1));
    geo.setIndex(index);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const trailMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    // 0 at the wing tip … 1 at the last point in use.
    const a = attribute('along', 'float').div(this.trailLast).min(1);
    const f = float(1).sub(a);
    // Head → tail colour (starter: faintly turquoise, the colour of magic here, a bit over 1 so the bloom catches
    // it). Rainbow styles run the hue along the ribbon — red at the tip … violet at the tail — slowly cycling.
    const base = mix(this.trailHead, this.trailTail, a);
    const h = fract(a.mul(0.82).sub(this.trailClock.mul(0.35)));
    const hue = vec3(h.mul(6).sub(3).abs().sub(1), float(2).sub(h.mul(6).sub(2).abs()), float(2).sub(h.mul(6).sub(4).abs())).clamp(0, 1);
    const rainbow = hue.mul(0.85).add(0.15).mul(base);
    trailMat.colorNode = mix(base, rainbow, this.trailRainbow);
    trailMat.opacityNode = f.mul(f).mul(this.trailOpacity);
    trailMat.fog = false;
    this.trailMesh = new THREE.Mesh(geo, trailMat);
    this.trailMesh.frustumCulled = false;
    this.trailMesh.renderOrder = 3;
    this.trailMesh.name = 'player-trails';
    this.trailMesh.visible = false;
    ctx.scene.add(this.trailMesh);

    ctx.scene.add(this.sparkles.mesh);
  }

  /**
   * Dress the wing-tip ribbons and their sparkles in `style` (a `SillageStyle` of the catalogue). Takes effect on
   * the next frame, also mid-flight; nothing is allocated. `shape` overrides the sparkle look derived from the style.
   */
  setTrailStyle(style: SillageStyle, shape?: Shape): void {
    if (style === this.style && shape === undefined) return;
    this.style = style;
    this.shape = shape ?? sparkleShape(style);
    (this.trailHead.value as THREE.Vector3).set(style.head[0], style.head[1], style.head[2]);
    (this.trailTail.value as THREE.Vector3).set(style.tail[0], style.tail[1], style.tail[2]);
    this.trailRainbow.value = style.rainbow ? 1 : 0;
    this.trailN = THREE.MathUtils.clamp(Math.round(TRAIL_POINTS * style.length), 4, TRAIL_MAX);
    for (const t of this.trails) t.count = Math.min(t.count, this.trailN);
  }

  /** The style currently worn (read-only). */
  get trailStyle(): SillageStyle { return this.style; }

  /** Restart the ribbons from the wing tips and drop live sparkles (hero swap, studio). */
  resetTrails(): void {
    for (const t of this.trails) t.count = 0;
    this.trailK = 0;
    this.sparkles.clear();
  }

  /**
   * A short shower of sparkles in the colours of `style` from the wing tips (when the wing is open) or around the
   * hero: the « tried on! » moment of the shop.
   */
  showOff(hero: HeroModel, style: SillageStyle, at: THREE.Vector3): void {
    const sp = style.sparkle;
    const shape = this.shape;
    const open = hero.gliderAmount > 0.5;
    for (let i = 0; i < 26; i++) {
      if (open) hero.getAnchor(i & 1 ? 'wingTipL' : 'wingTipR', this.tmp);
      else this.tmp.set(at.x + (Math.random() - 0.5) * 0.8, at.y + 0.4 + Math.random() * 1.4, at.z + (Math.random() - 0.5) * 0.8);
      const c = sp ? (sp.alt && i % 3 === 2 ? sp.alt : sp.color) : (i & 1 ? style.head : style.tail);
      const a = Math.random() * Math.PI * 2, v = 1.2 + Math.random() * 1.8;
      this.sparkles.emit(this.tmp.x, this.tmp.y, this.tmp.z, Math.cos(a) * v, 1 + Math.random() * 2.2, Math.sin(a) * v,
        c[0], c[1], c[2], (sp?.size ?? 0.15) * (0.9 + Math.random() * 0.5), 0.7 + Math.random() * 0.5, sp ? Math.max(sp.gravity, 1.5) : 2, 1.6, shape);
    }
  }

  /** Paper confetti in the given sRGB colours bursting around the hero (an item was bought). */
  confetti(at: THREE.Vector3, colours: readonly number[]): void {
    const c = this.colour;
    for (let i = 0; i < 44; i++) {
      c.setHex(colours[i % colours.length]);
      const a = Math.random() * Math.PI * 2, r = 0.3 + Math.random() * 0.4, v = 1.4 + Math.random() * 2.4;
      this.sparkles.emit(at.x + Math.cos(a) * r, at.y + 1.1 + Math.random() * 0.8, at.z + Math.sin(a) * r,
        Math.cos(a) * v, 3.2 + Math.random() * 3.2, Math.sin(a) * v, c.r * 1.1, c.g * 1.1, c.b * 1.1,
        0.085 + Math.random() * 0.05, 1.6 + Math.random() * 0.9, 3.2, 1.9, Shape.Confetti);
    }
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

  /** `pos` = where the hero is drawn (the controller's position, or the fitting spot of the shop). */
  update(dt: number, ctx: GameContext, ctrl: PlayerController, hero: HeroModel, pos: THREE.Vector3 = ctrl.renderPos): void {
    const p = pos;
    const density = ctx.quality.density;
    const warped = ctrl.warpCount !== this.warp;
    this.warp = ctrl.warpCount;
    this.time += dt;
    this.sparkles.begin(dt, ctx.env.timeOfDay);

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
    if (ctrl.justJumped && this.airJump) {
      // « Double saut »: a little cloud bursts under the feet in mid-air.
      this.burst(this.tmp.set(p.x, p.y - 0.3, p.z), Math.round(9 * (0.7 + 0.3 * density)), 2.8, 0.28);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        this.sparkles.emit(p.x + Math.cos(a) * 0.35, p.y + 0.05, p.z + Math.sin(a) * 0.35, Math.cos(a) * 3, -0.6, Math.sin(a) * 3,
          2.0, 2.0, 2.1, 0.11, 0.45, 0, 4, Shape.Star);
      }
    } else if (ctrl.justJumped) this.burst(p, 4, 1.6, 0.12);
    this.airJump = false;
    const speed = Math.hypot(ctrl.vel.x, ctrl.vel.z);
    if (ctrl.grounded && speed > 5 && !hero.floating) {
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
    const style = this.style;
    const wind = this.fittingWind;
    const flying = hero.gliderAmount > 0.8 && (wind ? true : ctrl.gliding && !ctrl.inUpdraft && speed > 7);
    this.trailK += ((flying ? 1 : 0) - this.trailK) * (1 - Math.exp(-(flying ? 3 : 5) * dt));
    if (warped) this.trailK = 0;
    const showTrails = this.trailK > 0.02;
    // In the fitting room the ribbons stay short enough to fit in the picture.
    const n = wind ? Math.min(this.trailN, TRAIL_FITTING) : this.trailN;
    this.trailLast.value = n - 1;
    if (showTrails || flying) {
      const arr = this.trailPos.array as Float32Array;
      const width = style.width;
      if (wind) {
        // Hovering: each ribbon is also blown a little outward and down, so both stream clear of the canopy…
        hero.getAnchor('wingTipL', this.tmp); hero.getAnchor('wingTipR', this.tmp2);
        this.outward.subVectors(this.tmp, this.tmp2).setY(0);
        const l = this.outward.length();
        if (l > 1e-4) this.outward.multiplyScalar(1 / l);
        // …and never toward the lens (the turntable shows the back): that part of the wind turns sideways.
        this.blow.copy(wind);
        this.tmp2.set(p.x - camPos.x, 0, p.z - camPos.z);
        const dl = this.tmp2.length();
        if (dl > 1e-4) {
          this.tmp2.multiplyScalar(1 / dl);
          const k = this.blow.x * this.tmp2.x + this.blow.z * this.tmp2.z;
          if (k < 0) { this.blow.x -= this.tmp2.x * k; this.blow.z -= this.tmp2.z * k; }
        }
      }
      for (let t = 0; t < 2; t++) {
        const trail = this.trails[t];
        if (wind) {
          const o = t === 0 ? 1.6 : -1.6;
          trail.advect((this.blow.x + this.outward.x * o) * dt, this.blow.y * dt, (this.blow.z + this.outward.z * o) * dt);
        }
        hero.getAnchor(t === 0 ? 'wingTipL' : 'wingTipR', this.tmp);
        if (!this.trailMesh.visible || warped) trail.reset(this.tmp);
        trail.push(this.tmp, n);
        for (let i = 0; i < TRAIL_MAX; i++) {
          const k = (t * TRAIL_MAX + i) * 6;
          if (i >= n) {
            // unused tail: collapsed onto the last point (zero-area triangles cost nothing)
            const e = trail.pts[n - 1];
            arr[k] = arr[k + 3] = e.x; arr[k + 1] = arr[k + 4] = e.y; arr[k + 2] = arr[k + 5] = e.z;
            continue;
          }
          const a = trail.pts[i], b = trail.pts[Math.min(i + 1, n - 1)], prev = trail.pts[Math.max(i - 1, 0)];
          // Ribbon faces the camera: side = segment direction × view direction.
          this.tmp2.subVectors(prev, b);
          this.side.subVectors(camPos, a).cross(this.tmp2);
          const len = this.side.length();
          if (len > 1e-5) this.side.multiplyScalar(1 / len); else this.side.set(0, 1, 0);
          const w = (0.05 * (1 - i / n) + 0.012) * width;
          arr[k] = a.x + this.side.x * w; arr[k + 1] = a.y + this.side.y * w; arr[k + 2] = a.z + this.side.z * w;
          arr[k + 3] = a.x - this.side.x * w; arr[k + 4] = a.y - this.side.y * w; arr[k + 5] = a.z - this.side.z * w;
        }
      }
      this.trailPos.needsUpdate = true;
    }
    this.trailMesh.visible = showTrails || this.prewarm;
    this.trailClock.value = this.time;

    // ---------------------------------------------------------------- sparkles shed by the style
    const sp = style.sparkle;
    this.heroVel.copy(ctrl.vel);
    if (wind) this.heroVel.copy(wind).multiplyScalar(-1);
    if (sp && this.trailK > 0.4) {
      for (let t = 0; t < 2; t++) {
        this.emitAcc[t] += sp.rate * dt * (0.5 + 0.5 * density) * this.trailK;
        if (this.emitAcc[t] < 1) continue;
        hero.getAnchor(t === 0 ? 'wingTipL' : 'wingTipR', this.tmp);
        while (this.emitAcc[t] >= 1) {
          this.emitAcc[t] -= 1;
          this.shed(sp, this.tmp, this.heroVel, 0.25, wind);
        }
      }
    } else { this.emitAcc[0] = 0; this.emitAcc[1] = 0; }
    // the Comète also burns at the feet when running at full speed (half the rate, shared by both feet)
    if (sp && style.onGround && ctrl.grounded && speed > 6.5 && !wind) {
      this.emitAcc[2] += sp.rate * 0.5 * dt * (0.5 + 0.5 * density);
      while (this.emitAcc[2] >= 1) {
        this.emitAcc[2] -= 1;
        hero.getAnchor(Math.random() < 0.5 ? 'footL' : 'footR', this.tmp);
        this.tmp.y += 0.1;
        this.shed(sp, this.tmp, this.heroVel, 0.1, null);
      }
    } else this.emitAcc[2] = 0;
    // « Bottes de vent »: pale wind streaks whipping off the feet
    if (this.windBoots && ctrl.grounded && speed > 6.2 && !wind) {
      this.streakAcc += 18 * dt * (0.5 + 0.5 * density);
      while (this.streakAcc >= 1) {
        this.streakAcc -= 1;
        hero.getAnchor(Math.random() < 0.5 ? 'footL' : 'footR', this.tmp);
        const r = Math.random(), side = Math.random() < 0.5 ? -1 : 1;
        // splay sideways (right of the motion = (vz, −vx)) so the streaks read from the chase camera behind
        const ix = ctrl.vel.z / speed, iz = -ctrl.vel.x / speed;
        this.sparkles.emit(this.tmp.x + ix * side * 0.25, this.tmp.y + 0.12 + r * 0.5, this.tmp.z + iz * side * 0.25,
          -ctrl.vel.x * 0.5 + ix * side * 2.2, 0.2, -ctrl.vel.z * 0.5 + iz * side * 2.2, 1.25, 1.32, 1.45, 0.17 + r * 0.06, 0.3, 0, 2.5, Shape.Streak);
      }
    } else this.streakAcc = 0;
    this.sparkles.prewarm = this.prewarm;
    this.sparkles.flush();
    this.trailOpacity.value = this.trailK * 0.75;
  }

  /** One sparkle of `sp` at `at`, inheriting `inherit` × the hero's velocity, drifting `spread` sideways. */
  private shed(sp: NonNullable<SillageStyle['sparkle']>, at: THREE.Vector3, vel: THREE.Vector3, inherit: number, wind: THREE.Vector3 | null): void {
    const c: HDR = sp.alt && Math.random() < 0.4 ? sp.alt : sp.color;
    const a = Math.random() * Math.PI * 2, r = sp.spread * Math.sqrt(Math.random());
    const jitter = 0.12;
    this.sparkles.emit(
      at.x + (Math.random() - 0.5) * jitter, at.y + (Math.random() - 0.5) * jitter, at.z + (Math.random() - 0.5) * jitter,
      vel.x * inherit + Math.cos(a) * r + (wind ? wind.x * 0.35 : 0), vel.y * inherit * 0.5 + (Math.random() - 0.3) * sp.spread * 0.5,
      vel.z * inherit + Math.sin(a) * r + (wind ? wind.z * 0.35 : 0),
      c[0], c[1], c[2], sp.size * (this.shape === Shape.Petal ? 0.6 : 1) * (0.75 + Math.random() * 0.5), sp.life * (0.8 + Math.random() * 0.4), sp.gravity, 1.4, this.shape);
  }
}
