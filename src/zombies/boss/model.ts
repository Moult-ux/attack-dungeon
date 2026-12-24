/**
 * Cornéclair on screen: one skinned geometry (body.ts), lit, plus its ink hull — 2 draw calls (+ 1 shadow call on the
 * high tier), 11 bones posed by hand from a few numbers (`BossPose`) written by the brain (index.ts). Nothing is
 * allocated per frame.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, cameraProjectionMatrix, float, max, mix, modelWorldMatrix, normalLocal, normalView,
  positionLocal, positionViewDirection, screenSize, texture, uniform, uv, vec3, vec4, vertexColor,
} from 'three/tsl';
import { BONE, BONES, SPARK, buildBoss } from './body';
import { paintAtlas } from './atlas';

type N = any;

export interface BossPose {
  x: number; y: number; z: number; yaw: number;
  scale: number; squash: number;
  /** walk cycle (radians), how much of it shows 0..1 */
  phase: number; stride: number;
  /** seconds, for breathing and swaying */
  time: number;
  /** the big arm: 0 hanging … 1 drawn back over the shoulder; then the swipe 0 … 1 across the front */
  windup: number; swipe: number;
  /** the horns gathering lightning 0..1, and the jolt when it strikes 0..1 */
  charge: number; jolt: number;
  /** out of breath after an attack 0..1; dancing (the hero lost) 0..1; hurt flash 0..1; anger 0..1 */
  tired: number; cheer: number; flash: number; rage: number;
  /** staggering before the end 0..1, and the last spin (radians) */
  stagger: number; spin: number;
}
export const restPose = (): BossPose => ({
  x: 0, y: 0, z: 0, yaw: 0, scale: 1, squash: 1, phase: 0, stride: 0, time: 0, windup: 0, swipe: 0, charge: 0, jolt: 0, tired: 0, cheer: 0, flash: 0, rage: 0, stagger: 0, spin: 0,
});

const INK_WIDTH = 0.0095, INK_MIN_PX = 1.2;

export class BossModel {
  readonly root = new THREE.Group();
  private readonly bones: THREE.Bone[] = [];
  private readonly body: THREE.SkinnedMesh;
  private readonly size = uniform(1);
  private readonly flash = uniform(0);
  private readonly glow = uniform(1);
  /** Light of the lightning on him while the horns are charged. */
  private readonly charge = uniform(0);
  private readonly spark = new THREE.Object3D();

  /** `rim`: the zombies' moonlit rim colour (look.ts), shared. */
  constructor(scene: THREE.Scene, rim: N) {
    const g = buildBoss();
    const attr = (a: Float32Array, n: number) => new THREE.BufferAttribute(a, n);
    const geo = new THREE.BufferGeometry(), hull = new THREE.BufferGeometry();
    const shared: [string, THREE.BufferAttribute][] = [
      ['position', attr(g.position, 3)], ['skinIndex', new THREE.BufferAttribute(g.skinIndex, 4)], ['skinWeight', attr(g.skinWeight, 4)],
    ];
    const index = new THREE.BufferAttribute(g.position.length / 3 > 65535 ? g.index : new Uint16Array(g.index), 1);
    for (const o of [geo, hull]) { for (const [k, a] of shared) o.setAttribute(k, a); o.setIndex(index); }
    geo.setAttribute('normal', attr(g.normal, 3)); geo.setAttribute('color', attr(g.color, 3)); geo.setAttribute('uv', attr(g.uv, 2)); geo.setAttribute('fx', attr(g.fx, 2));
    hull.setAttribute('normal', attr(g.onormal, 3)); hull.setAttribute('ow', attr(g.ow, 1));

    BONES.forEach(([parent, x, y, z], i) => {
      const bone = new THREE.Bone();
      bone.name = `boss-bone-${i}`;
      bone.rotation.order = 'YXZ';
      if (parent < 0) { bone.position.set(x, y, z); this.root.add(bone); }
      else { const p = BONES[parent]; bone.position.set(x - p[1], y - p[2], z - p[3]); this.bones[parent].add(bone); }
      this.bones.push(bone);
    });
    const h = BONES[BONE.head];
    this.spark.position.set(SPARK[0] - h[1], SPARK[1] - h[2], SPARK[2] - h[3]);
    this.bones[BONE.head].add(this.spark);
    this.root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(this.bones);

    // ---- materials: soft lit colours + the moonlit rim; the eye and the horns' light glow
    const fx: N = attribute('fx', 'vec2'), tint: N = vertexColor(0).rgb;
    const base: N = tint.mul(mix(vec3(1, 1, 1), texture(paintAtlas(), uv()).rgb, fx.x));
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0 });
    mat.colorNode = mix(base, vec3(1, 1, 1), (this.flash as N).mul(0.45));
    const fresnel: N = float(1).sub((normalView as N).dot(positionViewDirection).saturate()).pow(2.4);
    mat.emissiveNode = rim.mul(fresnel.mul(0.55)).add(base.mul(0.3))
      .add(base.mul(fx.y).mul(this.glow))
      .add(vec3(1.0, 0.8, 0.25).mul(fresnel.mul(this.charge).mul(0.28)))
      .add(vec3(0.6, 0.6, 0.62).mul(this.flash));
    const ink = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
    const dist: N = (cameraPosition as N).sub((modelWorldMatrix as N).mul(vec4(positionLocal, 1)).xyz).length();
    const pixel: N = dist.mul(2).div((cameraProjectionMatrix as N).element(1).element(1).mul(screenSize.y));
    const width: N = max(float(INK_WIDTH), pixel.mul(INK_MIN_PX).div(this.size)).mul(attribute('ow', 'float'));
    ink.positionNode = (positionLocal as N).add((normalLocal as N).normalize().mul(width));
    ink.colorNode = mix(vec3(0.03, 0.026, 0.06), vec3(0.9, 0.88, 0.95), (this.flash as N).mul(0.4));

    const mk = (o: THREE.BufferGeometry, m: THREE.Material, name: string) => {
      const mesh = new THREE.SkinnedMesh(o, m);
      mesh.name = name; mesh.frustumCulled = false;
      mesh.castShadow = false; mesh.receiveShadow = false;
      mesh.bind(skeleton, new THREE.Matrix4());
      this.root.add(mesh);
      return mesh;
    };
    this.body = mk(geo, mat, 'zombies-boss');
    this.body.receiveShadow = true;
    mk(hull, ink, 'zombies-boss-ink');
    this.root.name = 'zombies-boss-root';
    this.root.visible = false;
    scene.add(this.root);
  }

  setShadows(on: boolean): void { this.body.castShadow = on; }

  /** World position of the lightning between the horns (after `pose`). */
  sparkAt(out: THREE.Vector3): THREE.Vector3 { return out.setFromMatrixPosition(this.spark.matrixWorld); }

  pose(p: BossPose): void {
    const b = this.bones, S = Math.sin, t = p.time;
    const s = S(p.phase), c = Math.cos(p.phase), k = p.stride;
    const breath = S(t * 2.1), wag = p.cheer * S(t * 9), shake = p.stagger * S(t * 31) * 0.06;
    const wide = 1 / Math.sqrt(Math.max(0.2, p.squash));
    this.root.position.set(p.x, p.y, p.z);
    this.root.rotation.set(0, p.yaw + p.spin, 0);
    this.root.scale.set(p.scale * wide, p.scale * p.squash, p.scale * wide);
    this.size.value = Math.max(0.05, p.scale);

    // the swipe goes from drawn back to across the body: fast in the middle
    const w = p.windup * (1 - p.swipe), a = Math.min(1, p.swipe * 1.15), follow = p.windup > 0 || p.swipe > 0 ? a : 0;
    // hips: a heavy rocking walk, sinking while he charges or pants
    b[BONE.hips].position.y = BONES[0][2] + Math.abs(c) * 0.03 * k - 0.05 * p.charge - 0.04 * p.tired + Math.abs(wag) * 0.06;
    b[BONE.hips].rotation.set(0.05 * k, -0.12 * s * k + 0.35 * -w + 0.4 * follow, 0.1 * s * k + shake + 0.12 * wag);
    b[BONE.spine].rotation.set(
      0.07 + 0.02 * breath + 0.06 * k - 0.22 * p.charge + 0.3 * p.jolt + 0.32 * p.tired + 0.25 * follow - 0.1 * w,
      -0.75 * w + 0.85 * follow - 0.1 * s * k,
      -0.05 * s * k - 0.12 * w + shake,
    );
    b[BONE.head].rotation.set(
      -0.05 - 0.02 * breath - 0.32 * p.charge + 0.24 * p.jolt + 0.18 * p.tired - 0.1 * follow,
      0.55 * w - 0.7 * follow + 0.06 * S(t * 0.9),
      0.08 * S(t * 1.3) + 0.1 * s * k + shake * 2 - 0.15 * wag,
    );
    // the enormous arm drags; drawn back high; then rakes across at chest height
    b[BONE.armR].rotation.set(
      0.1 * s * k + 0.05 * breath - 0.35 * p.tired,
      0.5 * -w + 1.05 * follow,
      0.04 * breath - 1.15 * w - 0.5 * follow - 0.65 * p.charge + 0.35 * p.jolt - 0.9 * p.cheer,
    );
    b[BONE.foreR].rotation.set(0.1 * p.tired, 0.35 * -w + 0.55 * follow, 0.05 * breath - 0.35 * w + 0.1 * follow - 0.25 * p.charge - 0.4 * p.cheer * (0.6 + 0.4 * wag));
    b[BONE.handR].rotation.set(0, 0.3 * follow, 0.12 * S(t * 1.7) - 0.5 * w + 0.35 * follow - 0.3 * p.charge);
    // the thin arm
    b[BONE.armL].rotation.set(-0.45 * s * k - 0.25 * p.tired + 0.2 * w, 0.1 * w, 0.08 + 0.05 * breath + 0.75 * p.charge - 0.3 * p.jolt + 0.4 * w - 0.35 * follow + 1.3 * p.cheer);
    b[BONE.foreL].rotation.set(-0.35 - 0.2 * k * (1 + s) * 0.5, 0, 0.35 * p.charge + 0.5 * p.cheer * (0.6 - 0.4 * wag));
    b[BONE.handL].rotation.set(-0.15 + 0.1 * S(t * 2.6), 0, 0.12 * S(t * 2.2));
    // legs: short stomping steps
    b[BONE.legL].rotation.set(-0.5 * s * k, 0, 0.06 * p.charge);
    b[BONE.legR].rotation.set(0.5 * s * k, 0, -0.06 * p.charge);
    b[BONE.legL].position.y = BONES[BONE.legL][2] - BONES[0][2] + Math.max(0, c) * 0.05 * k;
    b[BONE.legR].position.y = BONES[BONE.legR][2] - BONES[0][2] + Math.max(0, -c) * 0.05 * k;

    this.flash.value = p.flash;
    this.charge.value = Math.max(p.charge, p.jolt);
    this.glow.value = 0.9 + 0.5 * p.rage + 0.4 * p.charge;
    this.root.updateMatrixWorld(true);
  }
}
