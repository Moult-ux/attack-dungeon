/**
 * Studio — a debug mode that shows the current hero alone on a calm neutral backdrop, under the REAL sun, sky
 * light, shadows and post-processing of the game, in poses forced by synthetic `HeroFrame`s (no physics).
 * It is what tools/hero-sheet.mjs photographs; it also works by hand in the console:
 *
 *   __player.studio.enter()                    hide the world, bring the backdrop
 *   __player.studio.pose('run', 45)            idle | run | jump | fall | glide | cheer, turned 45° from the camera
 *   __player.studio.turn(180)                  same pose, seen from behind
 *   __player.studio.look(260)                  260 px per metre, floor 12 % above the bottom edge
 *   __player.studio.backdrop([0, 0, 0])        flat backdrop of that linear colour, no floor (tools/hero-portraits.mjs
 *                                              keys the hero out from two of them); backdrop(null) restores the stage
 *   __player.studio.exit()
 *
 * The hero is driven exactly as in play — `hero.update(frame)` at 60 Hz from a warped frame — so the sheet shows
 * what the state machine of the hero really does. The key light (the sun of the current time of day) comes from
 * the upper left of the picture whatever the hour; the hero is turned, not the camera.
 */
import * as THREE from 'three/webgpu';
import { float, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import type { GameContext } from '../core/types';
import { HERO_SPEED, type HeroFrame, type HeroModel, type HeroPose } from './heroes/types';

/** High above everything: no height fog, nothing between the sun and the stage. */
const ORIGIN = new THREE.Vector3(0, 300, 0);
const FOV = 16;
const PITCH = THREE.MathUtils.degToRad(7);
/** Horizontal angle between the camera and the sun, seen from the hero. */
const SUN_SIDE = THREE.MathUtils.degToRad(42);
const STEP = 1 / 60;
const POSE_SECONDS: Record<HeroPose, number> = { idle: 1, run: 0.7, jump: 0.16, fall: 0.7, glide: 1.4, cheer: 0.9 };
/** How high above the floor the airborne poses hang (the sun shadow then reads as "in the air"). */
const POSE_LIFT: Record<HeroPose, number> = { idle: 0, run: 0, jump: 0.45, fall: 0.6, glide: 0.35, cheer: 0 };
/** Floor albedo (linear). Lit by the midday sun + sky it comes out a light neutral grey, far below the bloom threshold. */
const ALBEDO = new THREE.Color(0.5, 0.495, 0.49);

/** Extent of the posed hero in the picture plane, metres: across from the hero's axis (+ = picture right), above the floor. */
export interface StudioBounds { left: number; right: number; bottom: number; top: number }

export class Studio {
  active = false;

  private stage: THREE.Group | null = null;
  private readonly wallColor = uniform(new THREE.Color(0.5, 0.5, 0.5));
  private readonly hidden = new Set<THREE.Object3D>();
  private sun: THREE.DirectionalLight | null = null;
  private hemi: THREE.HemisphereLight | null = null;
  private uiVisibility = '';
  /** Flat backdrop colour (linear) replacing the lit cyclorama and the floor, or null. */
  private flat: THREE.Color | null = null;

  /** Unit vector from the stage toward the camera (horizontal) and the picture's right. */
  private readonly toCam = new THREE.Vector3(0, 0, 1);
  private readonly right = new THREE.Vector3(1, 0, 0);
  private yaw0 = 0;
  private readonly camPos = new THREE.Vector3();
  private readonly camTarget = new THREE.Vector3();
  private pxPerMetre = 240;
  private floorPx = -1;
  private centre = 0;

  private readonly frame: HeroFrame = {
    dt: 0, time: 0, position: new THREE.Vector3(), yaw: 0, velocity: new THREE.Vector3(), speed: 0,
    grounded: true, airTime: 0, gliding: false, inUpdraft: false, turnRate: 0, sliding: false, dead: false,
    jumped: false, landed: 0, gliderOpened: false, warped: false, cheering: false, timeOfDay: 0, weapon: null, attack: false,
  };
  private readonly box = new THREE.Box3();
  private readonly corner = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();

  constructor(private readonly ctx: GameContext, private readonly getHero: () => HeroModel) {}

  // ------------------------------------------------------------------ enter / exit
  enter(): void {
    if (this.active) return;
    const ctx = this.ctx;
    this.active = true;
    this.sun = (ctx.scene.children.find((o) => (o as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight) ?? null;
    this.hemi = (ctx.scene.children.find((o) => (o as THREE.HemisphereLight).isHemisphereLight) as THREE.HemisphereLight) ?? null;
    this.stage = this.buildStage();
    ctx.scene.add(this.stage);
    this.uiVisibility = ctx.uiRoot.style.visibility;
    ctx.uiRoot.style.visibility = 'hidden';
    this.getHero().prewarm = false;
    this.pose('idle');
    this.look(this.pxPerMetre);
    this.update();
  }

  exit(): void {
    if (!this.active) return;
    this.active = false;
    for (const o of this.hidden) o.visible = true;
    this.hidden.clear();
    // The stage is rebuilt on the next visit: nothing of the studio stays in GPU memory during play.
    if (this.stage) {
      this.stage.removeFromParent();
      this.stage.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
      this.stage = null;
    }
    this.ctx.uiRoot.style.visibility = this.uiVisibility;
    this.flat = null;
  }

  /** A flat unlit backdrop of this linear colour and no floor (for cut-out portraits), or `null` for the normal stage. */
  backdrop(rgb: readonly [number, number, number] | null): void {
    this.flat = rgb ? new THREE.Color(rgb[0], rgb[1], rgb[2]) : null;
    this.update();
  }

  private buildStage(): THREE.Group {
    const stage = new THREE.Group();
    stage.name = 'studio';
    stage.position.copy(ORIGIN);
    // Cyclorama: an unlit shell in exactly the colour the lit floor takes (see update()), so there is no horizon.
    const wallMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
    wallMat.colorNode = this.wallColor;
    wallMat.fog = false;
    const wall = new THREE.Mesh(new THREE.SphereGeometry(70, 24, 12), wallMat);
    wall.name = 'studio-wall';
    wall.frustumCulled = false;
    // Floor: really lit and shadowed by the game's sun, fading into the shell a few metres away.
    const floorMat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0, transparent: true, depthWrite: false });
    floorMat.colorNode = vec3(ALBEDO.r, ALBEDO.g, ALBEDO.b);
    floorMat.opacityNode = float(1).sub(smoothstep(0.16, 0.5, uv().sub(0.5).length()));
    floorMat.fog = false;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), floorMat);
    floor.geometry.rotateX(-Math.PI / 2);
    floor.name = 'studio-floor';
    floor.receiveShadow = true;
    floor.renderOrder = -1;
    stage.add(wall, floor);
    return stage;
  }

  // ------------------------------------------------------------------ poses
  /**
   * Puts the hero in `pose`, simulated from a clean (warped) state for `seconds` (default: the hero's
   * `sheet[pose]`, else the studio's), turned `turnDeg` degrees away from the camera (0 = facing it).
   */
  pose(pose: HeroPose, turnDeg = 0, seconds?: number, lift?: number): StudioBounds {
    const hero = this.getHero();
    this.computeBasis();
    const f = this.frame;
    const yaw = this.yaw0 + THREE.MathUtils.degToRad(turnDeg);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const t = seconds ?? hero.sheet?.[pose] ?? POSE_SECONDS[pose];
    const up = lift ?? POSE_LIFT[pose];

    // ---- clean slate: one warped frame, then half a second standing
    f.time = 0; f.yaw = yaw; f.position.copy(ORIGIN); f.velocity.set(0, 0, 0); f.speed = 0;
    f.grounded = true; f.airTime = 0; f.gliding = false; f.inUpdraft = false; f.turnRate = 0; f.sliding = false; f.dead = false;
    f.jumped = false; f.landed = 0; f.gliderOpened = false; f.cheering = false;
    f.timeOfDay = this.ctx.env.timeOfDay;
    f.warped = true; f.dt = 0;
    hero.update(f);
    f.warped = false;
    this.sim(hero, 0.5);

    switch (pose) {
      case 'idle': this.sim(hero, t); break;
      case 'run':
        f.velocity.set(fx * HERO_SPEED.run, 0, fz * HERO_SPEED.run); f.speed = HERO_SPEED.run;
        this.sim(hero, t);
        break;
      case 'jump':
        f.grounded = false; f.jumped = true; f.velocity.y = HERO_SPEED.jump; f.position.y = ORIGIN.y + up;
        this.sim(hero, t, -30);
        break;
      case 'fall':
        f.grounded = false; f.velocity.y = -14; f.position.y = ORIGIN.y + up;
        this.sim(hero, t);
        break;
      case 'glide':
        f.grounded = false; f.velocity.y = -6; f.position.y = ORIGIN.y + up;
        this.sim(hero, 0.15);
        f.gliding = true; f.gliderOpened = true;
        f.velocity.set(fx * HERO_SPEED.glide, -HERO_SPEED.glideSink, fz * HERO_SPEED.glide); f.speed = HERO_SPEED.glide;
        this.sim(hero, t);
        break;
      case 'cheer':
        f.cheering = true;
        this.sim(hero, t);
        break;
    }
    return this.bounds();
  }

  /** Same pose, other side: turns the hero in place (a `dt = 0` frame). */
  turn(turnDeg: number): StudioBounds {
    const f = this.frame;
    f.yaw = this.yaw0 + THREE.MathUtils.degToRad(turnDeg);
    f.dt = 0; f.warped = false; f.jumped = false; f.landed = 0; f.gliderOpened = false;
    this.getHero().update(f);
    return this.bounds();
  }

  private sim(hero: HeroModel, seconds: number, gravity = 0): void {
    const f = this.frame;
    for (let n = Math.max(1, Math.round(seconds / STEP)); n > 0; n--) {
      f.dt = STEP; f.time += STEP;
      if (!f.grounded) { f.airTime += STEP; f.velocity.y += gravity * STEP; }
      hero.update(f);
      f.jumped = false; f.landed = 0; f.gliderOpened = false;
    }
  }

  /** The sun of the moment decides where the camera stands, so the light always comes from the upper left. */
  private computeBasis(): void {
    const s = this.ctx.env.sunDirection;
    const a = Math.atan2(s.x, s.z) + SUN_SIDE;
    this.toCam.set(Math.sin(a), 0, Math.cos(a));
    this.right.set(this.toCam.z, 0, -this.toCam.x);
    this.yaw0 = a;
  }

  /**
   * Measures everything visible under the hero's root, vertex by vertex in the current pose (skinning included;
   * vertex-shader motion such as cloth flutter is not). Meshes above 60 k vertices fall back to their bounding box.
   */
  bounds(): StudioBounds {
    const root = this.getHero().root;
    root.updateMatrixWorld(true);
    const out: StudioBounds = { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity };
    const v = this.corner;
    const add = (m: THREE.Matrix4) => {
      v.applyMatrix4(m).sub(ORIGIN);
      const x = v.dot(this.right);
      if (!Number.isFinite(x + v.y)) return; // degenerate vertices (the glider's cap beams have a few) are not drawn either
      out.left = Math.min(out.left, x); out.right = Math.max(out.right, x);
      out.bottom = Math.min(out.bottom, v.y); out.top = Math.max(out.top, v.y);
    };
    root.traverseVisible((o) => {
      const mesh = o as THREE.SkinnedMesh;
      const pos = mesh.isMesh ? (mesh.geometry?.attributes.position as THREE.BufferAttribute | undefined) : undefined;
      if (!pos) return;
      const index = mesh.geometry.index, range = mesh.geometry.drawRange;
      const total = index ? index.count : pos.count;
      const start = Math.min(range.start, total), end = Math.min(total, range.start + range.count);
      if (end - start <= 60000) {
        if (mesh.isSkinnedMesh) mesh.skeleton.update();
        for (let i = start; i < end; i++) {
          const k = index ? index.getX(i) : i;
          if (mesh.isSkinnedMesh) mesh.getVertexPosition(k, v); else v.fromBufferAttribute(pos, k);
          add(mesh.matrixWorld);
        }
      } else {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        const box = this.box.copy(mesh.geometry.boundingBox!);
        for (let i = 0; i < 8; i++) {
          v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
          add(mesh.matrixWorld);
        }
      }
    });
    if (out.left > out.right) { const m = this.getHero().metrics; return { left: -m.radius, right: m.radius, bottom: 0, top: m.height }; }
    return out;
  }

  // ------------------------------------------------------------------ camera
  /**
   * Frames the stage: `pxPerMetre` on screen at the hero's distance, the floor line `floorPx` above the bottom
   * edge (default 12 % of the height; negative values put the floor below the picture, for close-ups), the point
   * `centre` metres to the right of the hero's axis in the middle.
   */
  look(pxPerMetre: number, floorPx = -1, centre = 0): void {
    this.pxPerMetre = pxPerMetre; this.floorPx = floorPx; this.centre = centre;
    this.applyCamera();
  }

  private applyCamera(): void {
    const cam = this.ctx.camera;
    const h = Math.max(1, innerHeight);
    const metres = h / this.pxPerMetre;
    const floorPx = this.floorPx !== -1 && Number.isFinite(this.floorPx) ? this.floorPx : h * 0.12;
    const dist = metres / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
    this.camTarget.copy(ORIGIN).addScaledVector(this.right, this.centre);
    this.camTarget.y += metres / 2 - floorPx / this.pxPerMetre;
    this.camPos.copy(this.camTarget).addScaledVector(this.toCam, dist * Math.cos(PITCH));
    this.camPos.y += dist * Math.sin(PITCH);
    cam.position.copy(this.camPos);
    cam.lookAt(this.camTarget);
    if (Math.abs(cam.fov - FOV) > 1e-3) { cam.fov = FOV; cam.updateProjectionMatrix(); }
  }

  // ------------------------------------------------------------------ per frame (called by the player module)
  update(): void {
    const ctx = this.ctx;
    const heroRoot = this.getHero().root;
    heroRoot.visible = true;
    // Everything else leaves the picture (and comes back on exit). Re-checked every frame: gameplay toggles its meshes.
    for (const o of ctx.scene.children) {
      if (o === heroRoot || o === this.stage || (o as THREE.Light).isLight) continue;
      if (o.visible) { this.hidden.add(o); o.visible = false; }
    }
    // The world follows the player (shadow box, shader uniforms): the player "is" on the stage.
    ctx.player.position.copy(ORIGIN);
    ctx.player.velocity.set(0, 0, 0);
    // Shell colour = what the lit floor shows: albedo × (sun on a horizontal surface + sky fill) / π.
    const c = (this.wallColor.value as THREE.Color).setRGB(0, 0, 0);
    if (this.sun) c.add(this.tmpColor.copy(this.sun.color).multiplyScalar(this.sun.intensity * Math.max(0, ctx.env.sunDirection.y)));
    if (this.hemi) c.add(this.tmpColor.copy(this.hemi.color).multiplyScalar(this.hemi.intensity));
    c.multiply(ALBEDO).multiplyScalar(1 / Math.PI);
    if (this.flat) c.copy(this.flat);
    const floor = this.stage?.getObjectByName('studio-floor');
    if (floor) floor.visible = !this.flat;
    this.applyCamera();
  }
}
