/**
 * Procedural glider: an arched cloth canopy in the four district colours on a honey-wood frame, with two
 * struts coming down to the hand grips. One mesh, one material, one draw call.
 * The cloth flutters in the vertex shader (TSL); opening is a springy pop, closing a quick fold.
 *
 * Local frame = the character's: +Z forward, +X left, Y up, origin at the feet.
 *
 * Shared by every hero (import it from here, it does not pull any hero in). A hero mounts `group` under the object
 * that banks with the wing and tells it where its hands are with `setGrips()`; `shared/rig.ts` does both.
 */
import * as THREE from 'three/webgpu';
import { attribute, float, positionLocal, sin, time, uniform, vec3, vertexColor } from 'three/tsl';

const SPAN = 2.25;      // half span
const CHORD = 2.0;
const TOP = 2.8;       // height of the canopy crest above the feet
const GORES = 8;

// District colours (KayKit teams), slightly brightened for cloth in the sun, plus cream.
const C_BLUE = new THREE.Color(0x2f8fe6);
const C_RED = new THREE.Color(0xe8503f);
const C_YELLOW = new THREE.Color(0xf7c23c);
const C_GREEN = new THREE.Color(0x58b85a);
const C_CREAM = new THREE.Color(0xf6ead2);
const C_WOOD = new THREE.Color(0xb8824a);
const C_WOOD_DARK = new THREE.Color(0x8a5a30);
const C_ROPE = new THREE.Color(0xe9d9b0);
const PANELS = [C_RED, C_YELLOW, C_GREEN, C_BLUE, C_BLUE, C_GREEN, C_YELLOW, C_RED];

/** Point on the canopy. u: -1 (right tip) .. 1 (left tip), v: 0 (leading edge) .. 1 (trailing edge). */
function canopy(u: number, v: number, out: THREE.Vector3): THREE.Vector3 {
  const g = ((u + 1) / 2) * GORES;
  const f = g - Math.floor(g);                 // 0..1 inside a gore
  const puff = Math.sin(Math.PI * Math.min(Math.max(f, 0), 1));
  // Chord: longest half-way along each wing, cut back to a notch behind the pilot (who stays visible from the
  // chase camera) and narrowing again toward the tips — the outline of a swallow-tailed kite.
  const au = Math.abs(u);
  const taper = 0.58 + 1.0 * au - 1.05 * au * au;
  const x = SPAN * Math.sin(u * 1.05) / Math.sin(1.05);
  const zFront = 0.78 - 0.62 * u * u;          // swept-back tips
  const z = zFront - CHORD * taper * v + 0.13 * puff * v * v; // scalloped trailing edge
  const y = TOP - 0.62 * u * u                 // arch
    + 0.16 * Math.sin(Math.PI * Math.pow(v, 0.8)) * taper   // camber front to back
    - 0.42 * v * v                             // trailing edge droops: the camera behind sees the colours
    + 0.085 * puff * Math.sin(Math.PI * Math.min(1, v * 1.1)) ; // each gore billows between its ribs
  return out.set(x, y, z);
}

export interface Glider {
  group: THREE.Group;
  /** Where the hands hold on (character-local). */
  setGrips(left: THREE.Vector3, right: THREE.Vector3): void;
  /** Wing tips in the group's local frame (for trails). */
  tipLeft: THREE.Vector3;
  tipRight: THREE.Vector3;
  open(): void;
  close(): void;
  /** 0 folded .. 1 open (can overshoot while popping). */
  readonly amount: number;
  /** While true the folded wing is still drawn (collapsed to a point) so its GPU resources exist before first use. */
  prewarm: boolean;
  update(dt: number, airspeed: number): void;
  /** Fold instantly (teleport, studio reset). */
  snapClosed(): void;
  /** Frees the geometry and the material. */
  dispose(): void;
}

/** Height of the canopy crest above the feet (unscaled), for framing. */
export const GLIDER_TOP = 2.8;

export function createGlider(): Glider {
  const pos: number[] = [], col: number[] = [], flut: number[] = [], nor: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();
  const n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const tmpC = new THREE.Color();

  const tri = (p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, c0: THREE.Color, c1: THREE.Color, c2: THREE.Color, f0: number, f1: number, f2: number, n0?: THREE.Vector3, n1?: THREE.Vector3, n2?: THREE.Vector3) => {
    n.crossVectors(e1.subVectors(p1, p0), e2.subVectors(p2, p0)).normalize();
    pos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
    col.push(c0.r, c0.g, c0.b, c1.r, c1.g, c1.b, c2.r, c2.g, c2.b);
    flut.push(f0, f1, f2);
    for (const nn of [n0, n1, n2]) { const m = nn ?? n; nor.push(m.x, m.y, m.z); }
  };

  // ---- cloth: one grid per gore so the colour borders stay crisp
  const NU = 4, NV = 7;
  const normalAt = (u: number, v: number, out: THREE.Vector3) => {
    const h = 0.01;
    canopy(u + h, v, e1).sub(canopy(u - h, v, e2));
    const du = e1.clone();
    canopy(u, Math.min(1, v + h), e1).sub(canopy(u, Math.max(0, v - h), e2));
    // u grows toward +X, v toward -Z: du × dv points up (the sunlit side of the cloth).
    return out.crossVectors(du, e1).normalize();
  };
  const shade = (base: THREE.Color, v: number, out: THREE.Color) => {
    // Cream band along the leading edge, slightly deeper tone toward the trailing edge.
    out.copy(base);
    if (v < 0.1) out.copy(C_CREAM);
    else out.multiplyScalar(1 - 0.16 * v);
    return out;
  };
  for (let gi = 0; gi < GORES; gi++) {
    const u0 = -1 + (2 * gi) / GORES, u1 = -1 + (2 * (gi + 1)) / GORES;
    const base = PANELS[gi];
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
      const ua = u0 + ((u1 - u0) * i) / NU + (i === 0 ? 1e-4 : 0), ub = u0 + ((u1 - u0) * (i + 1)) / NU - (i === NU - 1 ? 1e-4 : 0);
      const va = j / NV, vb = (j + 1) / NV;
      canopy(ua, va, a); canopy(ub, va, b); canopy(ub, vb, c); canopy(ua, vb, d);
      const na = normalAt(ua, va, new THREE.Vector3()), nb = normalAt(ub, va, new THREE.Vector3());
      const nc = normalAt(ub, vb, new THREE.Vector3()), nd = normalAt(ua, vb, new THREE.Vector3());
      // The band colour is constant per quad row so the cream edge is a clean stripe.
      const cq = shade(base, (va + vb) / 2, tmpC).clone();
      const fa = va * va, fb = vb * vb;
      tri(a, b, c, cq, cq, cq, fa, fa, fb, na, nb, nc);
      tri(a, c, d, cq, cq, cq, fa, fb, fb, na, nc, nd);
    }
  }

  // ---- frame helpers (flat-shaded beams)
  const beam = (p0: THREE.Vector3, p1: THREE.Vector3, w: number, h: number, colour: THREE.Color) => {
    const axis = new THREE.Vector3().subVectors(p1, p0).normalize();
    const side = new THREE.Vector3().crossVectors(axis, Math.abs(axis.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(side, axis).normalize();
    const corner = (p: THREE.Vector3, sx: number, sy: number) => p.clone().addScaledVector(side, sx * w / 2).addScaledVector(up, sy * h / 2);
    const q = [corner(p0, -1, -1), corner(p0, 1, -1), corner(p0, 1, 1), corner(p0, -1, 1), corner(p1, -1, -1), corner(p1, 1, -1), corner(p1, 1, 1), corner(p1, -1, 1)];
    const quad = (i0: number, i1: number, i2: number, i3: number) => { tri(q[i0], q[i1], q[i2], colour, colour, colour, 0, 0, 0); tri(q[i0], q[i2], q[i3], colour, colour, colour, 0, 0, 0); };
    quad(0, 1, 5, 4); quad(1, 2, 6, 5); quad(2, 3, 7, 6); quad(3, 0, 4, 7); quad(1, 0, 3, 2); quad(4, 5, 6, 7);
  };
  const lift = (p: THREE.Vector3, dy: number) => p.clone().setY(p.y + dy);

  // Leading-edge spar and ribs between the gores, lying just on top of the cloth.
  const SEG = 16;
  for (let i = 0; i < SEG; i++) {
    const ua = -1 + (2 * i) / SEG, ub = -1 + (2 * (i + 1)) / SEG;
    beam(lift(canopy(ua, 0, a), 0.0), lift(canopy(ub, 0, b), 0.0), 0.085, 0.085, C_WOOD);
  }
  for (let gi = 0; gi <= GORES; gi++) {
    const u = -1 + (2 * gi) / GORES;
    const RS = 5;
    for (let j = 0; j < RS; j++) {
      const va = j / RS, vb = (j + 1) / RS;
      beam(lift(canopy(u, va, a), 0.012), lift(canopy(u, vb, b), 0.012), 0.05, 0.045, gi === GORES / 2 ? C_WOOD_DARK : C_WOOD);
    }
  }
  // Brass-gold caps on the wing tips and the nose.
  const gold = new THREE.Color(0xf2b632);
  beam(canopy(-1, -0.02, a).clone(), canopy(-1, 0.12, b).clone(), 0.11, 0.11, gold);
  beam(canopy(1, -0.02, a).clone(), canopy(1, 0.12, b).clone(), 0.11, 0.11, gold);
  beam(lift(canopy(0, -0.03, a), 0.02), lift(canopy(0, 0.1, b), 0.02), 0.12, 0.1, gold);

  const geometry = new THREE.BufferGeometry();
  const gripGeometryStart = pos.length / 3;
  // Struts + grips are appended by setGrips() (they depend on where the rig's hands end up).
  const MAX_EXTRA = 36 * 8;
  const posArr = new Float32Array(pos.length + MAX_EXTRA * 3), colArr = new Float32Array(col.length + MAX_EXTRA * 3);
  const norArr = new Float32Array(nor.length + MAX_EXTRA * 3), fluArr = new Float32Array(flut.length + MAX_EXTRA);
  posArr.set(pos); colArr.set(col); norArr.set(nor); fluArr.set(flut);
  geometry.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(norArr, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  geometry.setAttribute('flutter', new THREE.BufferAttribute(fluArr, 1));
  geometry.setDrawRange(0, gripGeometryStart);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 2, 0), 3.2);
  geometry.boundingBox = new THREE.Box3(new THREE.Vector3(-2.6, 0.8, -1.6), new THREE.Vector3(2.6, 3.1, 1.2));

  // ---- material: lit cloth, a little light coming through, flutter growing toward the trailing edge
  const uFlutter = uniform(1);
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  const w = attribute('flutter', 'float');
  const ph = positionLocal.x.mul(2.6).add(positionLocal.z.mul(4.2));
  const wave = sin(time.mul(11).add(ph)).mul(0.045).add(sin(time.mul(17.3).add(ph.mul(1.7))).mul(0.02));
  material.positionNode = positionLocal.add(vec3(0, wave.mul(w).mul(uFlutter), 0));
  const tint = vertexColor(0).rgb;
  material.colorNode = tint;
  // Sunlight through the fabric: keeps the underside colourful instead of muddy. Stays well below bloom level.
  material.emissiveNode = tint.mul(float(0.16).add(w.mul(0.06)));

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  // No cast shadow: it would permanently darken the pilot underneath (the blob shadow marks the landing spot).
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.name = 'glider';
  const group = new THREE.Group();
  group.name = 'glider-root';
  group.add(mesh);
  group.visible = false;

  const tipLeft = canopy(1, 0.55, new THREE.Vector3()).clone();
  const tipRight = canopy(-1, 0.55, new THREE.Vector3()).clone();

  // ---- pop-open spring
  let target = 0, amount = 0, vel = 0;

  return {
    group, tipLeft, tipRight,
    prewarm: true,
    get amount() { return amount; },
    setGrips(left, right) {
      // Rebuild the tail of the buffers: two struts from the wing down to the grips, and the grips themselves.
      const start = gripGeometryStart;
      pos.length = start * 3; col.length = start * 3; nor.length = start * 3; flut.length = start;
      for (const [grip, s] of [[left, 1], [right, -1]] as const) {
        const anchorF = lift(canopy(0.52 * s, 0.12, a), -0.02), anchorB = lift(canopy(0.5 * s, 0.62, b), -0.02);
        const g = grip.clone();
        beam(anchorF, g, 0.045, 0.045, C_WOOD);
        beam(anchorB, g, 0.03, 0.03, C_ROPE);
        // Hand grip: a short handle across the palm, with gold end caps.
        const h0 = g.clone().add(new THREE.Vector3(0, 0, 0.13)), h1 = g.clone().add(new THREE.Vector3(0, 0, -0.13));
        beam(h0, h1, 0.075, 0.075, C_WOOD_DARK);
      }
      const count = pos.length / 3;
      posArr.set(pos); colArr.set(col); norArr.set(nor); fluArr.set(flut);
      for (const name of ['position', 'normal', 'color', 'flutter']) geometry.attributes[name].needsUpdate = true;
      geometry.setDrawRange(0, count);
    },
    open() { target = 1; group.visible = true; if (amount < 0.05) { amount = 0.05; vel = 9; } },
    close() { target = 0; },
    snapClosed() { target = 0; amount = 0; vel = 0; group.visible = false; },
    dispose() { group.removeFromParent(); geometry.dispose(); material.dispose(); },
    update(dt, airspeed) {
      if (target === 0 && amount === 0) {
        group.visible = this.prewarm;
        if (this.prewarm) { group.scale.setScalar(1e-4); group.position.y = TOP; }
        return;
      }
      if (target === 1) {
        // Under-damped spring: overshoots, wobbles once, settles.
        const k = 190, damp = 13;
        vel += (-(amount - 1) * k - vel * damp) * dt;
        amount += vel * dt;
      } else {
        vel = 0;
        amount -= dt * 7 * Math.max(0.25, amount);
        if (amount <= 0.02) { amount = 0; group.visible = false; return; }
      }
      // Unfold: span first, then chord; folds up toward the crest so it never crosses the body.
      const s = Math.max(amount, 0.001);
      const sx = s, sz = Math.min(1.15, Math.pow(s, 1.6)), sy = 0.6 + 0.4 * s;
      group.scale.set(sx, sy, sz);
      group.position.y = TOP * (1 - sy) * 0.9;
      uFlutter.value = 0.55 + Math.min(1, airspeed / 12) * 0.75;
    },
  };
}
