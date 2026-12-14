/**
 * Procedural glider: an arched cloth canopy in the four district colours on a honey-wood frame, with two
 * struts coming down to the hand grips. One mesh, one material, one draw call.
 * The cloth flutters in the vertex shader (TSL); opening is a springy pop, closing a quick fold.
 *
 * Local frame = the character's: +Z forward, +X left, Y up, origin at the feet.
 *
 * Shared by every hero (import it from here, it does not pull any hero in). A hero mounts `group` under the object
 * that banks with the wing and tells it where its hands are with `setGrips()`; `shared/rig.ts` does both.
 *
 * Skins (« voiles » of the shop, `VoilePalette` in core/catalogue.ts): the mesh never changes, only its vertex colours
 * and one glow uniform. `setGliderSkin(palette)` repaints every live glider at once (with a little re-pop of the wing)
 * and every glider created later, so a hero swap keeps the sail. `setGliderTimeOfDay(t)` (once per frame, player/)
 * drives the optional glow of the band and ribs (`palette.glow`: dim by day, blooming at dusk). Nothing per frame
 * allocates; a repaint rewrites one small colour buffer.
 */
import * as THREE from 'three/webgpu';
import { attribute, float, positionLocal, sin, time, uniform, vec3, vertexColor } from 'three/tsl';
import { DEFAULT_VOILE, voileById, type VoilePalette } from '../../../core/catalogue';

const SPAN = 2.25;      // half span
const CHORD = 2.0;
const TOP = 2.8;       // height of the canopy crest above the feet
const GORES = 8;

// Paint slots: every vertex remembers which palette colour it wears and how much it is shaded, so a skin change
// only rewrites the colour buffer. Gores 0..7 run from the right wing tip (u = -1) to the left one.
const S_BAND = 8, S_FRAME = 9, S_KEEL = 10, S_CAPS = 11, S_ROPE = 12, SLOTS = 13;
/** How much of the palette glow each slot emits (band and ribs fully, caps a little, cloth and ropes not). */
const GLOW_OF_SLOT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0.6, 0];
const ROPE = 0xe9d9b0;

// ---------------------------------------------------------------- skins (module-wide: every glider wears the same)
const live = new Set<{ paint(): void; repop(): void }>();
/** Linear RGB of each slot for the current skin. */
const slotRGB = new Float32Array(SLOTS * 3);
/** Glow of the band and ribs: palette colour × lerp(day, dusk, timeOfDay); shared by every glider material. */
const uGlow = uniform(new THREE.Color(0, 0, 0));
let skin: VoilePalette = voileById(DEFAULT_VOILE).palette;
let skinTime = 0;
const scratch = new THREE.Color();

function fillSlots(p: VoilePalette): void {
  const put = (slot: number, hex: number) => { scratch.setHex(hex); slotRGB[slot * 3] = scratch.r; slotRGB[slot * 3 + 1] = scratch.g; slotRGB[slot * 3 + 2] = scratch.b; };
  for (let i = 0; i < 8; i++) put(i, p.gores[i]);
  put(S_BAND, p.band); put(S_FRAME, p.frame); put(S_KEEL, p.keel); put(S_CAPS, p.caps); put(S_ROPE, ROPE);
}
fillSlots(skin);

/**
 * Dress every glider — the ones on stage now and every one created later — in `palette`. An open wing re-pops in
 * its new colours. Calling it again with the same palette object does nothing.
 */
export function setGliderSkin(palette: VoilePalette): void {
  if (palette === skin) return;
  skin = palette;
  fillSlots(palette);
  setGliderTimeOfDay(skinTime);
  for (const g of live) { g.paint(); g.repop(); }
}

/** The palette every glider currently wears. */
export function getGliderSkin(): VoilePalette { return skin; }

/** Sky mood 0 (midday) .. 1 (dusk): sets the glow of the band and ribs of every glider. Call once per frame. */
export function setGliderTimeOfDay(t: number): void {
  skinTime = t;
  const g = skin.glow, c = uGlow.value as THREE.Color;
  if (!g) { c.setRGB(0, 0, 0); return; }
  const k = g.day + (g.dusk - g.day) * Math.min(Math.max(t, 0), 1);
  c.setRGB(g.color[0] * k, g.color[1] * k, g.color[2] * k);
}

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
  // Per vertex: position, normal, flutter weight, paint slot and shade (colour = palette[slot] × shade).
  const pos: number[] = [], slot: number[] = [], shadeOf: number[] = [], flut: number[] = [], nor: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();
  const n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();

  const tri = (p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, sl: number, sh: number, f0: number, f1: number, f2: number, n0?: THREE.Vector3, n1?: THREE.Vector3, n2?: THREE.Vector3) => {
    n.crossVectors(e1.subVectors(p1, p0), e2.subVectors(p2, p0)).normalize();
    pos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
    slot.push(sl, sl, sl); shadeOf.push(sh, sh, sh);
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
  for (let gi = 0; gi < GORES; gi++) {
    const u0 = -1 + (2 * gi) / GORES, u1 = -1 + (2 * (gi + 1)) / GORES;
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
      const ua = u0 + ((u1 - u0) * i) / NU + (i === 0 ? 1e-4 : 0), ub = u0 + ((u1 - u0) * (i + 1)) / NU - (i === NU - 1 ? 1e-4 : 0);
      const va = j / NV, vb = (j + 1) / NV;
      canopy(ua, va, a); canopy(ub, va, b); canopy(ub, vb, c); canopy(ua, vb, d);
      const na = normalAt(ua, va, new THREE.Vector3()), nb = normalAt(ub, va, new THREE.Vector3());
      const nc = normalAt(ub, vb, new THREE.Vector3()), nd = normalAt(ua, vb, new THREE.Vector3());
      // The band colour is constant per quad row so the leading-edge stripe is clean; the cloth gets a slightly
      // deeper tone toward the trailing edge.
      const vm = (va + vb) / 2;
      const sl = vm < 0.1 ? S_BAND : gi, sh = vm < 0.1 ? 1 : 1 - 0.16 * vm;
      const fa = va * va, fb = vb * vb;
      tri(a, b, c, sl, sh, fa, fa, fb, na, nb, nc);
      tri(a, c, d, sl, sh, fa, fb, fb, na, nc, nd);
    }
  }

  // ---- frame helpers (flat-shaded beams)
  const beam = (p0: THREE.Vector3, p1: THREE.Vector3, w: number, h: number, colour: number) => {
    const axis = new THREE.Vector3().subVectors(p1, p0).normalize();
    const side = new THREE.Vector3().crossVectors(axis, Math.abs(axis.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(side, axis).normalize();
    const corner = (p: THREE.Vector3, sx: number, sy: number) => p.clone().addScaledVector(side, sx * w / 2).addScaledVector(up, sy * h / 2);
    const q = [corner(p0, -1, -1), corner(p0, 1, -1), corner(p0, 1, 1), corner(p0, -1, 1), corner(p1, -1, -1), corner(p1, 1, -1), corner(p1, 1, 1), corner(p1, -1, 1)];
    const quad = (i0: number, i1: number, i2: number, i3: number) => { tri(q[i0], q[i1], q[i2], colour, 1, 0, 0, 0); tri(q[i0], q[i2], q[i3], colour, 1, 0, 0, 0); };
    quad(0, 1, 5, 4); quad(1, 2, 6, 5); quad(2, 3, 7, 6); quad(3, 0, 4, 7); quad(1, 0, 3, 2); quad(4, 5, 6, 7);
  };
  const lift = (p: THREE.Vector3, dy: number) => p.clone().setY(p.y + dy);

  // Leading-edge spar and ribs between the gores, lying just on top of the cloth.
  const SEG = 16;
  for (let i = 0; i < SEG; i++) {
    const ua = -1 + (2 * i) / SEG, ub = -1 + (2 * (i + 1)) / SEG;
    beam(lift(canopy(ua, 0, a), 0.0), lift(canopy(ub, 0, b), 0.0), 0.085, 0.085, S_FRAME);
  }
  for (let gi = 0; gi <= GORES; gi++) {
    const u = -1 + (2 * gi) / GORES;
    const RS = 5;
    for (let j = 0; j < RS; j++) {
      const va = j / RS, vb = (j + 1) / RS;
      beam(lift(canopy(u, va, a), 0.012), lift(canopy(u, vb, b), 0.012), 0.05, 0.045, gi === GORES / 2 ? S_KEEL : S_FRAME);
    }
  }
  // Caps on the wing tips and the nose (brass-gold on the starter sail).
  beam(canopy(-1, -0.02, a).clone(), canopy(-1, 0.12, b).clone(), 0.11, 0.11, S_CAPS);
  beam(canopy(1, -0.02, a).clone(), canopy(1, 0.12, b).clone(), 0.11, 0.11, S_CAPS);
  beam(lift(canopy(0, -0.03, a), 0.02), lift(canopy(0, 0.1, b), 0.02), 0.12, 0.1, S_CAPS);

  const geometry = new THREE.BufferGeometry();
  const gripGeometryStart = pos.length / 3;
  // Struts + grips are appended by setGrips() (they depend on where the rig's hands end up).
  const MAX_EXTRA = 36 * 8;
  const posArr = new Float32Array(pos.length + MAX_EXTRA * 3), colArr = new Float32Array(pos.length + MAX_EXTRA * 3);
  const norArr = new Float32Array(nor.length + MAX_EXTRA * 3);
  // flutter weight (x) and glow mask (y) of each vertex
  const fgArr = new Float32Array((flut.length + MAX_EXTRA) * 2);
  const slotArr = new Uint8Array(flut.length + MAX_EXTRA), shadeArr = new Float32Array(flut.length + MAX_EXTRA);
  let vertexCount = 0;
  const upload = () => {
    vertexCount = pos.length / 3;
    posArr.set(pos); norArr.set(nor); slotArr.set(slot); shadeArr.set(shadeOf);
    for (let i = 0; i < vertexCount; i++) { fgArr[i * 2] = flut[i]; fgArr[i * 2 + 1] = GLOW_OF_SLOT[slot[i]]; }
  };
  /** Colours from the current skin (module-wide `slotRGB`). */
  const paint = () => {
    for (let i = 0; i < vertexCount; i++) {
      const s3 = slotArr[i] * 3, k = shadeArr[i], o = i * 3;
      colArr[o] = slotRGB[s3] * k; colArr[o + 1] = slotRGB[s3 + 1] * k; colArr[o + 2] = slotRGB[s3 + 2] * k;
    }
    colorAttr.needsUpdate = true;
  };
  upload();
  geometry.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(norArr, 3));
  const colorAttr = new THREE.BufferAttribute(colArr, 3);
  geometry.setAttribute('color', colorAttr);
  geometry.setAttribute('flutter', new THREE.BufferAttribute(fgArr, 2));
  paint();
  geometry.setDrawRange(0, gripGeometryStart);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 2, 0), 3.2);
  geometry.boundingBox = new THREE.Box3(new THREE.Vector3(-2.6, 0.8, -1.6), new THREE.Vector3(2.6, 3.1, 1.2));

  // ---- material: lit cloth, a little light coming through, flutter growing toward the trailing edge
  const uFlutter = uniform(1);
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  const fg = attribute('flutter', 'vec2');
  const w = fg.x;
  const ph = positionLocal.x.mul(2.6).add(positionLocal.z.mul(4.2));
  const wave = sin(time.mul(11).add(ph)).mul(0.045).add(sin(time.mul(17.3).add(ph.mul(1.7))).mul(0.02));
  material.positionNode = positionLocal.add(vec3(0, wave.mul(w).mul(uFlutter), 0));
  const tint = vertexColor(0).rgb;
  material.colorNode = tint;
  // Sunlight through the fabric: keeps the underside colourful instead of muddy. Stays well below bloom level.
  // Skins with a glow light their band and ribs on top (dim by day, blooming at dusk: see setGliderTimeOfDay).
  material.emissiveNode = tint.mul(float(0.16).add(w.mul(0.06))).add(uGlow.mul(fg.y));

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

  // A new skin on an open wing: fold it a little and let the spring pop it open again in its new colours.
  const handle = { paint, repop() { if (target === 1 && amount > 0.5) { amount = Math.min(amount, 0.62); vel = 7; } } };
  live.add(handle);

  return {
    group, tipLeft, tipRight,
    prewarm: true,
    get amount() { return amount; },
    setGrips(left, right) {
      // Rebuild the tail of the buffers: two struts from the wing down to the grips, and the grips themselves.
      const start = gripGeometryStart;
      pos.length = start * 3; nor.length = start * 3; flut.length = start; slot.length = start; shadeOf.length = start;
      for (const [grip, s] of [[left, 1], [right, -1]] as const) {
        const anchorF = lift(canopy(0.52 * s, 0.12, a), -0.02), anchorB = lift(canopy(0.5 * s, 0.62, b), -0.02);
        const g = grip.clone();
        beam(anchorF, g, 0.045, 0.045, S_FRAME);
        beam(anchorB, g, 0.03, 0.03, S_ROPE);
        // Hand grip: a short handle across the palm, with gold end caps.
        const h0 = g.clone().add(new THREE.Vector3(0, 0, 0.13)), h1 = g.clone().add(new THREE.Vector3(0, 0, -0.13));
        beam(h0, h1, 0.075, 0.075, S_KEEL);
      }
      upload(); paint();
      for (const name of ['position', 'normal', 'flutter']) geometry.attributes[name].needsUpdate = true;
      geometry.setDrawRange(0, vertexCount);
    },
    open() { target = 1; group.visible = true; if (amount < 0.05) { amount = 0.05; vel = 9; } },
    close() { target = 0; },
    snapClosed() { target = 0; amount = 0; vel = 0; group.visible = false; },
    dispose() { live.delete(handle); group.removeFromParent(); geometry.dispose(); material.dispose(); },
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
