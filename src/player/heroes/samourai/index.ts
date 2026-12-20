/**
 * Le Samouraï — a samurai ghost from the kids' drawing (see body.ts). Everything a ghost does is the ghost base's
 * (../ghost/base.ts); here his measurements, his atlas, and the two katanas kept pointing ahead: when an arm swings
 * so far that a blade would turn backwards (running, the crouch of a cheer), it pivots in the fist toward the front
 * instead of slicing through his own armour.
 */
import * as THREE from 'three/webgpu';
import type { GameContext } from '../../../core/types';
import type { HeroFrame, HeroModel } from '../types';
import { BONE, PROP_L, PROP_R, createGhost } from '../ghost/base';
import { BLADE, JOINTS, buildBody } from './body';
import { FACE_SHIFT, createAtlas } from './face';

const _q = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _r = new THREE.Quaternion();
const _d = new THREE.Vector3(), _t = new THREE.Vector3(), _bind = new THREE.Vector3(), _ready = new THREE.Vector3();
const CHAINS = [
  { prop: PROP_L, side: 1, bones: [BONE.hips, BONE.spine, BONE.armL, BONE.foreL, BONE.handL] },
  { prop: PROP_R, side: -1, bones: [BONE.hips, BONE.spine, BONE.armR, BONE.foreR, BONE.handR] },
] as const;

/** After the animation: turn each blade back toward the front when its arm points it behind him. */
function keepBladesAhead(bones: readonly THREE.Bone[], _f: HeroFrame): void {
  for (const c of CHAINS) {
    // orientation of the hand in the model frame (the bones have no rest rotation)
    _q.identity();
    for (const i of c.bones) _q.multiply(bones[i].quaternion);
    _bind.set(c.side * BLADE[0], BLADE[1], BLADE[2]).normalize();
    _d.copy(_bind).applyQuaternion(_q);
    const k = THREE.MathUtils.clamp((0.45 - _d.z) / 0.75, 0, 1);
    if (k <= 0) continue;
    _ready.set(c.side * 0.25, 0.3, 0.92).normalize();
    _t.copy(_d).multiplyScalar(1 - k).addScaledVector(_ready, k);
    if (_t.lengthSq() < 1e-6) _t.copy(_ready);
    _t.normalize();
    // local rotation of the prop = hand⁻¹ · (d → target) · hand
    _r.setFromUnitVectors(_d, _t);
    _qi.copy(_q).invert();
    bones[c.prop].quaternion.copy(_qi.multiply(_r).multiply(_q));
  }
}

export async function createHero(ctx: GameContext): Promise<HeroModel> {
  return createGhost(ctx, {
    key: 'samourai',
    joints: JOINTS,
    build: buildBody,
    atlas: createAtlas,
    faceShift: FACE_SHIFT,
    metrics: { height: 2.1, cameraHeight: 1.5, radius: 0.45 },
    faceGlow: 1,
    sheet: { idle: 3.2, run: 0.74, cheer: 1.44 },
    update: keepBladesAhead,
  });
}
