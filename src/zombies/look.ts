/**
 * THE LOOK OF THE ZOMBIES — blocky, Roblox-like cartoon zombies that belong next to Le Fidèle: chunky rounded boxes,
 * mint-green skin, ragged colourful clothes (a colour mix per zombie), droopy brows, a crooked mouth with one tooth
 * and big glowing yellow-green eyes (one bigger than the other), arms stretched forward, a thick ink outline.
 *
 * EVERY zombie of the map is drawn by TWO draw calls (+ one shadow-pass call on the high tier):
 *   `zombies-body`  one instanced geometry, lit (soft PBR + a cool moonlit rim so they read at night)
 *   `zombies-ink`   the same instances again, an inverted hull of each box (the drawing's ink line)
 * plus ONE instanced mesh of blob shadows (`zombies-blob`).
 * No skinning: every vertex knows its body part (and that part's joint), and the vertex shader poses the parts from a
 * few numbers per instance — walk phase and stride, how far the arms are raised, hit flash, squash, size, tumble.
 * The CPU only writes 16 floats per zombie per frame (4 instanced vec4 attributes, re-uploaded once a frame).
 */
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraPosition, cameraProjectionMatrix, cos, float, floor, max, mix, mod, normalLocal, normalView,
  positionViewDirection, screenSize, sin, smoothstep, step, uniform, uniformArray, vec3, int, abs,
} from 'three/tsl';

type N = any;

// ---------------------------------------------------------------- parts and colour slots
/** Body parts (vertex attribute): each turns about its own joint. +X = the zombie's left. */
const PART = { body: 0, head: 1, armL: 2, armR: 3, legL: 4, legR: 5 } as const;
/** Colour slots (vertex attribute). */
const SLOT = { skin: 0, shirt: 1, pants: 2, eye: 3, dark: 4, hair: 5, patch: 6, tooth: 7 } as const;
const JOINT: Record<number, readonly [number, number, number]> = {
  [PART.body]: [0, 0.72, 0], [PART.head]: [0, 1.34, 0],
  [PART.armL]: [0.39, 1.27, 0], [PART.armR]: [-0.39, 1.27, 0],
  [PART.legL]: [0.13, 0.72, 0], [PART.legR]: [-0.13, 0.72, 0],
};

/** Shirts: saturated cartoon colours (never Le Fidèle's sky blue on lime). Linear values are made from sRGB hex. */
const SHIRTS = ['#e8584a', '#8a5cd6', '#f08c2e', '#2fa8a0', '#e0b52a', '#e86aa8', '#c0503a', '#4a6fd8'];
const PANTS = ['#6b4a38', '#423f78', '#6a5f78', '#2f5f5c', '#8a6a3a', '#5a3550'];
const SKINS = ['#94e87a', '#7fe08e', '#b2ea6c', '#86e4a6'];
export const LOOK_COUNTS = { shirts: SHIRTS.length, pants: PANTS.length, skins: SKINS.length };

// ---------------------------------------------------------------- geometry builder
class Builder {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  /** Outline direction (±1 per axis = the box corner this vertex belongs to) × outline weight. */
  readonly onr: number[] = [];
  readonly joint: number[] = [];
  readonly idx: number[] = [];
  private part = 0;
  private slot = 0;
  private ow = 1;

  use(part: number, slot: number, outline = 1): this { this.part = part; this.slot = slot; this.ow = outline; return this; }

  private vert(x: number, y: number, z: number, n: THREE.Vector3, o: THREE.Vector3): number {
    const j = JOINT[this.part];
    this.pos.push(x, y, z); this.nrm.push(n.x, n.y, n.z); this.onr.push(o.x * this.ow, o.y * this.ow, o.z * this.ow);
    this.joint.push(j[0], j[1], j[2], this.part + this.slot * 8);
    return this.pos.length / 3 - 1;
  }

  /** A polygon (3 or 4 points) facing `n`; winding fixed to face outward. */
  private poly(pts: THREE.Vector3[], outs: THREE.Vector3[], n: THREE.Vector3): void {
    const a = pts[0], b = pts[1], c = pts[2];
    const face = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    const flip = face.dot(n) < 0;
    const ids = pts.map((p, i) => this.vert(p.x, p.y, p.z, n, outs[i]));
    const tri = (i: number, j: number, k: number) => (flip ? this.idx.push(ids[i], ids[k], ids[j]) : this.idx.push(ids[i], ids[j], ids[k]));
    tri(0, 1, 2);
    if (ids.length === 4) tri(0, 2, 3);
  }

  /**
   * Box centred on (cx, cy, cz) with half sizes (hx, hy, hz); `ch` = chamfer of the edges (0 = sharp);
   * `rz` = roll about the box's Z axis (brows, mouth).
   */
  box(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, ch = 0, rz = 0): this {
    const h = [hx, hy, hz];
    const cr = Math.cos(rz), sr = Math.sin(rz);
    const place = (v: THREE.Vector3) => v.set(v.x * cr - v.y * sr + cx, v.x * sr + v.y * cr + cy, v.z + cz);
    const turn = (v: THREE.Vector3) => v.set(v.x * cr - v.y * sr, v.x * sr + v.y * cr, v.z);
    /** Point on face `axis` (sign = s[axis]) at corner s, inset by the chamfer on the two other axes. */
    const P = (axis: number, s: readonly number[]) => {
      const v = [0, 1, 2].map((k) => (k === axis ? s[k] * h[k] : s[k] * (h[k] - ch)));
      return place(new THREE.Vector3(v[0], v[1], v[2]));
    };
    const O = (s: readonly number[]) => turn(new THREE.Vector3(s[0], s[1], s[2]));
    const corners: number[][] = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) corners.push([sx, sy, sz]);
    // faces
    for (let a = 0; a < 3; a++) for (const sa of [-1, 1]) {
      const cs = corners.filter((c) => c[a] === sa);
      // order the 4 corners around the face
      const u = (a + 1) % 3, v = (a + 2) % 3;
      const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) => cs.find((c) => c[u] === su && c[v] === sv)!);
      const n = turn(new THREE.Vector3(...[0, 1, 2].map((k) => (k === a ? sa : 0)) as [number, number, number]));
      this.poly(ring.map((c) => P(a, c)), ring.map(O), n);
    }
    if (ch <= 0) return this;
    // edges: between face a (sign sa) and face b (sign sb), running along axis e
    for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) {
      const e = 3 - a - b;
      for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
        const c0 = [0, 0, 0], c1 = [0, 0, 0];
        c0[a] = sa; c0[b] = sb; c0[e] = -1;
        c1[a] = sa; c1[b] = sb; c1[e] = 1;
        const n = turn(new THREE.Vector3(...[0, 1, 2].map((k) => (k === a ? sa : k === b ? sb : 0)) as [number, number, number]).normalize());
        this.poly([P(a, c0), P(a, c1), P(b, c1), P(b, c0)], [O(c0), O(c1), O(c1), O(c0)], n);
      }
    }
    // corners
    for (const c of corners) {
      const n = turn(new THREE.Vector3(c[0], c[1], c[2]).normalize());
      this.poly([P(0, c), P(1, c), P(2, c)], [O(c), O(c), O(c)], n);
    }
    return this;
  }
}

/** The zombie, standing, arms hanging (the shader raises them). Feet at the origin, +Z forward. ≈ 1.82 m. */
function buildZombie(): Builder {
  const b = new Builder();
  // ---- legs: wide trousers, the left one torn short over a mint shin, chunky dark shoes
  b.use(PART.legL, SLOT.pants).box(0.13, 0.52, 0, 0.12, 0.22, 0.13, 0.03);
  b.use(PART.legL, SLOT.skin).box(0.13, 0.2, 0.0, 0.085, 0.11, 0.09, 0.02);
  b.use(PART.legL, SLOT.pants, 0.6).box(0.18, 0.28, 0.06, 0.045, 0.04, 0.05).box(0.08, 0.27, -0.05, 0.04, 0.035, 0.06);
  b.use(PART.legR, SLOT.pants).box(-0.13, 0.43, 0, 0.12, 0.31, 0.13, 0.03);
  b.use(PART.legR, SLOT.pants, 0.6).box(-0.08, 0.1, 0.07, 0.045, 0.04, 0.05);
  for (const s of [1, -1]) b.use(s > 0 ? PART.legL : PART.legR, SLOT.dark).box(0.13 * s, 0.065, 0.035, 0.13, 0.065, 0.165, 0.025);
  // ---- torso: a ragged shirt (zigzag hem, a patch), the belt line of the trousers
  b.use(PART.body, SLOT.pants).box(0, 0.74, 0, 0.27, 0.05, 0.15, 0.02);
  b.use(PART.body, SLOT.shirt).box(0, 1.04, 0, 0.29, 0.31, 0.17, 0.04);
  b.use(PART.body, SLOT.shirt, 0.6)
    .box(-0.2, 0.71, 0.1, 0.06, 0.05, 0.07, 0, 0.5).box(0.02, 0.7, 0.11, 0.05, 0.06, 0.06, 0, -0.4).box(0.21, 0.72, 0.09, 0.055, 0.045, 0.07, 0, 0.3)
    .box(-0.06, 0.72, -0.11, 0.07, 0.05, 0.06, 0, -0.3);
  b.use(PART.body, SLOT.patch, 0.5).box(0.12, 1.12, 0.172, 0.075, 0.07, 0.012, 0, 0.15);
  b.use(PART.body, SLOT.dark, 0).box(0.12, 1.12, 0.186, 0.05, 0.006, 0.004, 0, 0.9).box(0.12, 1.12, 0.186, 0.05, 0.006, 0.004, 0, -0.75);
  b.use(PART.body, SLOT.skin).box(0, 1.35, 0, 0.11, 0.04, 0.1, 0.02);
  // ---- arms: torn sleeves, mint forearms, big blocky hands
  for (const s of [1, -1]) {
    const part = s > 0 ? PART.armL : PART.armR, x = 0.39 * s;
    b.use(part, SLOT.shirt).box(x, 1.14, 0, 0.105, 0.17, 0.115, 0.03);
    b.use(part, SLOT.shirt, 0.6).box(x + 0.05 * s, 0.95, 0.06, 0.05, 0.04, 0.05, 0, 0.4 * s).box(x - 0.04 * s, 0.96, -0.05, 0.05, 0.035, 0.05);
    b.use(part, SLOT.skin).box(x, 0.8, 0, 0.085, 0.17, 0.092, 0.025);
    b.use(part, SLOT.skin).box(x, 0.6, 0.01, 0.1, 0.07, 0.105, 0.03);
  }
  // ---- head: a big rounded block, messy hair, mismatched glowing eyes with tiny pupils, droopy brows, one tooth
  b.use(PART.head, SLOT.skin).box(0, 1.6, 0, 0.245, 0.235, 0.235, 0.055);
  b.use(PART.head, SLOT.hair, 0.7)
    .box(0.08, 1.85, 0.02, 0.09, 0.04, 0.1, 0.015).box(-0.1, 1.86, -0.05, 0.08, 0.05, 0.08, 0.015, 0.3)
    .box(0.0, 1.87, 0.1, 0.05, 0.05, 0.05, 0, -0.5).box(0.16, 1.83, -0.12, 0.06, 0.035, 0.07, 0, 0.6)
    .box(-0.17, 1.8, 0.12, 0.045, 0.06, 0.04, 0, -0.7);
  b.use(PART.head, SLOT.eye, 0.55).box(0.105, 1.63, 0.236, 0.062, 0.056, 0.016, 0.012).box(-0.1, 1.65, 0.236, 0.074, 0.072, 0.016, 0.014);
  b.use(PART.head, SLOT.dark, 0).box(0.09, 1.62, 0.254, 0.02, 0.02, 0.004).box(-0.085, 1.64, 0.254, 0.024, 0.024, 0.004);
  b.use(PART.head, SLOT.hair, 0).box(0.11, 1.715, 0.24, 0.07, 0.014, 0.012, 0, -0.32).box(-0.105, 1.745, 0.24, 0.075, 0.014, 0.012, 0, 0.3);
  b.use(PART.head, SLOT.dark, 0).box(0.015, 1.47, 0.238, 0.095, 0.022, 0.01, 0, 0.12);
  b.use(PART.head, SLOT.tooth, 0).box(0.045, 1.445, 0.244, 0.022, 0.022, 0.008);
  return b;
}

// ---------------------------------------------------------------- the GPU side
export const ZOMBIE_CAPACITY = 20;

/** What the horde writes for each visible zombie, every frame. */
export interface ZombiePose {
  x: number; y: number; z: number; yaw: number;
  /** walk cycle phase (radians, keeps growing), stride 0..1 (0 = standing), arms 0 (hanging) .. 1 (straight ahead) .. 2 (up) */
  phase: number; stride: number; arms: number;
  /** hit flash 0..1 */
  flash: number;
  /** squash & stretch along Y (1 = rest), overall size, extra width (costaud), tumble (pitch, radians, about the belly) */
  squash: number; scale: number; broad: number; tumble: number;
  /** colour picks */
  shirt: number; pants: number; skin: number;
  /** head wobble seed */
  seed: number;
}

export class ZombieLook {
  readonly body: THREE.Mesh;
  readonly ink: THREE.Mesh;
  readonly blobs: THREE.InstancedMesh;
  private readonly geo: THREE.InstancedBufferGeometry;
  private readonly hull: THREE.InstancedBufferGeometry;
  private readonly a: THREE.InstancedBufferAttribute[];
  private count = 0;
  /** Moonlit rim colour (cool blue at night, peach at dawn). */
  readonly rim = uniform(new THREE.Color(0.55, 0.65, 1.0));
  /** 0 night … 1 day: the eyes glow a little less in daylight. */
  readonly day = uniform(0);
  private readonly blobM = new THREE.Matrix4();
  private readonly blobQ = new THREE.Quaternion();
  private readonly blobS = new THREE.Vector3();
  private readonly blobP = new THREE.Vector3();
  private blobN = 0;

  constructor(scene: THREE.Scene) {
    const b = buildZombie();
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
    geo.setAttribute('aJoint', new THREE.Float32BufferAttribute(b.joint, 4));
    geo.setIndex(b.idx);
    const hull = new THREE.InstancedBufferGeometry();
    hull.setAttribute('position', geo.getAttribute('position'));
    hull.setAttribute('normal', new THREE.Float32BufferAttribute(b.onr, 3));
    hull.setAttribute('aJoint', geo.getAttribute('aJoint'));
    hull.setIndex(b.idx);
    this.a = ['iA', 'iB', 'iC', 'iD'].map((name) => {
      const at = new THREE.InstancedBufferAttribute(new Float32Array(ZOMBIE_CAPACITY * 4), 4);
      at.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, at); hull.setAttribute(name, at);
      return at;
    });
    geo.instanceCount = hull.instanceCount = 0;
    this.geo = geo; this.hull = hull;

    const body = new THREE.MeshStandardNodeMaterial({ roughness: 0.86, metalness: 0 });
    const ink = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
    this.buildMaterials(body, ink);

    const mk = (g: THREE.BufferGeometry, m: THREE.Material, name: string) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.name = name; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
      mesh.castShadow = false; mesh.receiveShadow = false;
      scene.add(mesh);
      return mesh;
    };
    this.body = mk(geo, body, 'zombies-body');
    this.body.receiveShadow = true;
    this.ink = mk(hull, ink, 'zombies-ink');

    // ---- blob shadows: soft blue-violet discs (never black), one instanced mesh
    const blobMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const r = (attribute('uv', 'vec2') as N).sub(0.5).length().mul(2);
    blobMat.colorNode = vec3(0.1, 0.09, 0.28);
    blobMat.opacityNode = float(1).sub(smoothstep(0.2, 1, r)).pow(1.3).mul(0.42);
    blobMat.polygonOffset = true; blobMat.polygonOffsetFactor = -2; blobMat.polygonOffsetUnits = -2;
    const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.blobs = new THREE.InstancedMesh(plane, blobMat, ZOMBIE_CAPACITY);
    this.blobs.name = 'zombies-blob';
    this.blobs.frustumCulled = false; this.blobs.renderOrder = 2; this.blobs.count = 0;
    this.blobs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.blobs);
  }

  private buildMaterials(body: THREE.MeshStandardNodeMaterial, ink: THREE.MeshBasicNodeMaterial): void {
    const iA: N = attribute('iA', 'vec4'), iB: N = attribute('iB', 'vec4'), iC: N = attribute('iC', 'vec4'), iD: N = attribute('iD', 'vec4');
    const joint: N = attribute('aJoint', 'vec4');
    const code: N = joint.w;
    const part: N = mod(code, 8), slot: N = floor(code.div(8).add(0.01));
    const is = (p: number): N => float(1).sub(step(0.5, abs(part.sub(p))));
    const isArm: N = is(PART.armL).add(is(PART.armR)), isLeg: N = is(PART.legL).add(is(PART.legR));
    const side: N = is(PART.armL).add(is(PART.legL)).mul(2).sub(1); // +1 left, -1 right (limbs only)
    const phase: N = iB.x, stride: N = iB.y, arms: N = iB.z;
    const squash: N = iC.x, size: N = iC.y, broad: N = iC.z, tumble: N = iC.w;
    const seed: N = iD.w;
    const s: N = sin(phase), c2: N = sin(phase.mul(2));
    const wob: N = sin(phase.mul(0.5).add(seed.mul(6.28)));

    // per-part angles (radians): X = pitch (negative swings a hanging limb forward), Z = roll
    const legX: N = side.mul(s).mul(stride).mul(-0.62);
    const armX: N = arms.mul(-1.5).add(side.mul(s).mul(stride).mul(0.2)).add(c2.mul(0.06).mul(arms.min(1)));
    const armZ: N = side.mul(0.06).add(side.mul(cos(phase.add(seed.mul(3)))).mul(0.07).mul(arms.min(1)));
    const headX: N = c2.mul(0.1).mul(stride).add(0.06);
    const headZ: N = s.mul(0.2).mul(stride).add(wob.mul(0.12));
    const ax: N = isArm.mul(armX).add(isLeg.mul(legX)).add(is(PART.head).mul(headX));
    const az: N = isArm.mul(armZ).add(is(PART.head).mul(headZ));
    const bodyLean: N = stride.mul(0.16).add(0.05), bodyRoll: N = s.mul(0.11).mul(stride).add(wob.mul(0.03));

    const rotX = (v: N, a: N): N => vec3(v.x, v.y.mul(cos(a)).sub(v.z.mul(sin(a))), v.y.mul(sin(a)).add(v.z.mul(cos(a))));
    const rotZ = (v: N, a: N): N => vec3(v.x.mul(cos(a)).sub(v.y.mul(sin(a))), v.x.mul(sin(a)).add(v.y.mul(cos(a))), v.z);
    const rotY = (v: N, a: N): N => vec3(v.x.mul(cos(a)).add(v.z.mul(sin(a))), v.y, v.z.mul(cos(a)).sub(v.x.mul(sin(a))));
    const hips: N = vec3(0, 0.72, 0), belly: N = vec3(0, 0.9, 0);
    /** Local → world, for positions (w = 1) or directions (w = 0). */
    const pose = (p: N, isPoint: boolean): N => {
      let v: N = isPoint ? p.sub(joint.xyz) : p;
      v = rotZ(rotX(v, ax), az);
      if (isPoint) v = v.add(joint.xyz).sub(hips);
      v = rotZ(rotX(v, bodyLean), bodyRoll);
      if (isPoint) v = v.add(hips).sub(belly);
      v = rotX(v, tumble);
      if (isPoint) v = v.add(belly);
      const wide: N = squash.max(0.2).inverseSqrt();
      if (isPoint) v = vec3(v.x.mul(wide).mul(size).mul(broad), v.y.mul(squash).mul(size), v.z.mul(wide).mul(size).mul(broad.sqrt()));
      v = rotY(v, iA.w);
      return isPoint ? v.add(iA.xyz) : v.normalize();
    };
    const position = attribute('position', 'vec3') as N, normal = attribute('normal', 'vec3') as N;
    body.positionNode = Fn(() => {
      normalLocal.assign(pose(normal, false));
      return pose(position, true);
    })();
    // the ink: the box grown by the line width along its corner directions before posing
    const dist: N = cameraPosition.sub(iA.xyz).length();
    const pixel: N = dist.mul(2).div((cameraProjectionMatrix as N).element(1).element(1).mul(screenSize.y));
    const width: N = max(float(0.012), pixel.mul(1.3)).div(size);
    ink.positionNode = pose(position.add(normal.mul(width)), true);

    // ---- colours
    const toLin = (hex: string) => { const c = new THREE.Color(hex); return new THREE.Vector3(c.r, c.g, c.b); };
    const shirts: N = uniformArray(SHIRTS.map(toLin)), pants: N = uniformArray(PANTS.map(toLin)), skins: N = uniformArray(SKINS.map(toLin));
    const shirt: N = shirts.element(int(iD.x)).toVarying('vZShirt');
    const pant: N = pants.element(int(iD.y)).toVarying('vZPants');
    const skin: N = skins.element(int(iD.z)).toVarying('vZSkin');
    const vslot: N = slot.toVarying('vZSlot');
    const flash: N = iB.w.toVarying('vZFlash');
    const pick = (i: number): N => float(1).sub(step(0.5, abs(vslot.sub(i))));
    const eye = vec3(0.8, 1.0, 0.18);
    const base: N = skin.mul(pick(SLOT.skin))
      .add(shirt.mul(pick(SLOT.shirt)))
      .add(pant.mul(pick(SLOT.pants)))
      .add(eye.mul(pick(SLOT.eye)))
      .add(vec3(0.06, 0.035, 0.09).mul(pick(SLOT.dark)))
      .add(vec3(0.16, 0.25, 0.13).mul(pick(SLOT.hair)))
      .add(mix(shirt, vec3(0.95, 0.85, 0.6), 0.55).mul(pick(SLOT.patch)))
      .add(vec3(0.92, 0.88, 0.7).mul(pick(SLOT.tooth)));
    body.colorNode = mix(base, vec3(1, 1, 1), flash.mul(0.55));
    const fresnel: N = float(1).sub(normalView.dot(positionViewDirection).saturate()).pow(2.4);
    const glow: N = pick(SLOT.eye).mul(mix(float(3.2), float(1.6), this.day));
    body.emissiveNode = this.rim.mul(fresnel.mul(0.5)).add(base.mul(0.1))
      .add(eye.mul(glow))
      .add(vec3(0.85, 0.85, 0.8).mul(flash));
    // ink: a deep violet, not black; it lightens a little with the flash (the silhouette stays readable)
    ink.colorNode = mix(vec3(0.035, 0.025, 0.06), vec3(0.9, 0.85, 0.95), iB.w.toVarying('vZFlashInk').mul(0.45));
    ink.fog = true;
  }

  /** Begin a frame: no zombie written yet. */
  begin(): void { this.count = 0; this.blobN = 0; }

  /** Write one zombie (in any order). */
  write(p: ZombiePose): void {
    if (this.count >= ZOMBIE_CAPACITY) return;
    const i = this.count++ * 4;
    const [A, B, C, D] = this.a;
    const a = A.array as Float32Array, b = B.array as Float32Array, c = C.array as Float32Array, d = D.array as Float32Array;
    a[i] = p.x; a[i + 1] = p.y; a[i + 2] = p.z; a[i + 3] = p.yaw;
    b[i] = p.phase; b[i + 1] = p.stride; b[i + 2] = p.arms; b[i + 3] = p.flash;
    c[i] = p.squash; c[i + 1] = p.scale; c[i + 2] = p.broad; c[i + 3] = p.tumble;
    d[i] = p.shirt; d[i + 1] = p.pants; d[i + 2] = p.skin; d[i + 3] = p.seed;
  }

  /** A blob shadow on the ground at (x, groundY, z), `r` metres wide, 0..1 strength. */
  blob(x: number, groundY: number, z: number, r: number, k: number): void {
    if (this.blobN >= ZOMBIE_CAPACITY || k <= 0.01) return;
    this.blobP.set(x, groundY + 0.04, z);
    this.blobS.set(r * k, 1, r * k);
    this.blobM.compose(this.blobP, this.blobQ, this.blobS);
    this.blobs.setMatrixAt(this.blobN++, this.blobM);
  }

  /** End the frame: upload what was written. */
  end(): void {
    this.geo.instanceCount = this.hull.instanceCount = this.count;
    for (const at of this.a) { at.needsUpdate = true; at.clearUpdateRanges(); at.addUpdateRange(0, Math.max(4, this.count * 4)); }
    this.body.visible = this.ink.visible = this.count > 0;
    this.blobs.count = this.blobN;
    if (this.blobN > 0) this.blobs.instanceMatrix.needsUpdate = true;
    this.blobs.visible = this.blobN > 0;
  }

  /** Real shadows from the zombies: high tier only. */
  setShadows(on: boolean): void { this.body.castShadow = on; }
}
