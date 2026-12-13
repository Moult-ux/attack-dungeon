/**
 * Islands: procedural rock spires with a painted walkable top, a hanging grass lip with vines, chunky
 * faceted strata tapering into the clouds, satellite needles, floating stepping stones — and the low-poly
 * collision proxies that go with them.
 */
import * as THREE from 'three/webgpu';
import { Fn, attribute, positionWorld, positionLocal, cameraPosition, texture, mix, smoothstep, color, vec2, vec3, float, length, sin, normalWorld } from 'three/tsl';
import type { GameContext } from '../core/types';
import type { Atmosphere } from './atmosphere';
import type { IslandShape, WorldLayout } from './layout';
import { Builder, clamp, fbm3, getNoiseTexture, lerp, lin, makeAngularNoise, mixc, mulberry32, mulc, smooth, type Rng } from './util';
import { cobbleColor, grassColor, GRASS } from './ground';
import { sstep } from './tsl';

type V3 = [number, number, number];

const ROCK_WARM = lin(0xb3a38f);
const ROCK_CREAM = lin(0xd2c2a2);
const ROCK_RUST = lin(0xb89478);
const ROCK_VIOLET = lin(0x8479ad);
const ROCK_DEEP = lin(0x7a78b8);
const EARTH = lin(0x86695a);
const MOSS = lin(0x7fb04c);
const MOSS_DARK = lin(0x5c9a45);

// ---------------------------------------------------------------- lathe (rock columns)
interface LatheOpts {
  cx: number; cz: number; topY: number; depth: number; nSeg: number; rng: Rng;
  /** radius at angle a and depth d below topY (before strata offsets) */
  radius(a: number, d: number): number;
  /** stratum thickness at depth d */
  thickness(d: number): number;
  /** max ledge offset (m) at depth d */
  ledge(d: number): number;
  /** 0 = warm top colour .. 1 = deep violet, from world y */
  grade(y: number): number;
  /** how mossy up-facing facets are at depth d (0..1) */
  moss(d: number): number;
  firstDepth: number;
  /** hard outer limit (keeps the cap under the grass lip) */
  maxRadius?(a: number, d: number): number;
  /** vertical offset of the surface at angle a and depth d (lets the cap hang from an uneven rim) */
  yOffset?(a: number, d: number, aPrev: number, aNext: number): number;
  closeTop?: boolean;
  closeBottom?: boolean;
}

function buildLathe(b: Builder, o: LatheOpts) {
  const { nSeg, rng } = o;
  const baseAng: number[] = [];
  for (let i = 0; i < nSeg; i++) baseAng.push(((i + (rng() - 0.5) * 0.5) / nSeg) * Math.PI * 2);
  // strata
  const strata: { d0: number; d1: number; off: number; shift: number; tone: number; band: number; an: (a: number) => number }[] = [];
  let d = o.firstDepth;
  while (d < o.depth - 0.4) {
    const th = Math.min(o.thickness(d) * (0.7 + rng() * 0.6), o.depth - d);
    const d1 = o.depth - (d + th) < 1.2 ? o.depth : d + th;
    const bandRoll = rng();
    strata.push({
      d0: d, d1, off: (rng() - 0.5) * 2, shift: (rng() - 0.5) * 0.7, tone: 0.9 + rng() * 0.2,
      band: bandRoll > 0.86 ? 1 : bandRoll < 0.1 ? 2 : 0,
      an: makeAngularNoise(rng, [3, 5, 7, 11], 0.85),
    });
    d = d1;
  }
  const ringAt = (s: (typeof strata)[number], dd: number, i: number): V3 => {
    const a = baseAng[i] + (s.shift / nSeg) * Math.PI * 2;
    const tip = o.closeBottom ? smooth(o.depth, o.depth - 1.5, dd) : 1;
    let r = Math.max(0.05, o.radius(a, dd) * (1 + 0.07 * s.an(a) * smooth(0, 2.5, dd)) + s.off * o.ledge(dd) * tip);
    if (o.maxRadius) r = Math.min(r, o.maxRadius(a, dd));
    const sh = (s.shift / nSeg) * Math.PI * 2;
    const aPrev = (i > 0 ? baseAng[i - 1] : baseAng[nSeg - 1] - Math.PI * 2) + sh, aNext = (i < nSeg - 1 ? baseAng[i + 1] : baseAng[0] + Math.PI * 2) + sh;
    return [o.cx + Math.cos(a) * r, o.topY - dd + (o.yOffset ? o.yOffset(a, dd, aPrev, aNext) : 0), o.cz + Math.sin(a) * r];
  };
  const faceColor = (p0: V3, p1: V3, p2: V3, p3: V3, s: (typeof strata)[number], dd: number): V3 => {
    // quad normal from its diagonals
    const ax = p2[0] - p0[0], ay = p2[1] - p0[1], az = p2[2] - p0[2], bx = p3[0] - p1[0], by = p3[1] - p1[1], bz = p3[2] - p1[2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const nyN = ny / (Math.hypot(nx, ny, nz) || 1);
    const y = (p0[1] + p1[1] + p2[1] + p3[1]) / 4;
    const g = o.grade(y);
    let c = mixc(mixc(ROCK_WARM, ROCK_VIOLET, Math.pow(g, 0.85)), ROCK_DEEP, smooth(0.6, 1, g) * 0.6);
    if (s.band === 1) c = mixc(c, ROCK_CREAM, 0.6 * (1 - g * 0.6));
    else if (s.band === 2) c = mixc(c, ROCK_RUST, 0.5 * (1 - g * 0.6));
    c = mulc(c, s.tone * (0.95 + rng() * 0.1));
    if (nyN > 0.35) {
      const m = o.moss(dd) * smooth(0.35, 0.75, nyN);
      c = mixc(mulc(c, 1.12), rng() > 0.5 ? MOSS : MOSS_DARK, m);
    } else if (nyN < -0.2) {
      c = mixc(mulc(c, 0.9), ROCK_VIOLET, 0.35 * smooth(-0.2, -0.8, nyN));
    }
    return c;
  };
  const band = (ra: V3[], rb: V3[], s: (typeof strata)[number], dd: number) => {
    for (let i = 0; i < nSeg; i++) {
      const j = (i + 1) % nSeg;
      // outward-facing winding: upper ring ra, lower ring rb
      const c = faceColor(ra[i], ra[j], rb[j], rb[i], s, dd);
      b.quad(ra[i], ra[j], rb[j], rb[i], c);
    }
  };
  let prev: V3[] | null = null;
  strata.forEach((s, k) => {
    const top: V3[] = [], bot: V3[] = [];
    const th = s.d1 - s.d0;
    for (let i = 0; i < nSeg; i++) { top.push(ringAt(s, s.d0, i)); bot.push(ringAt(s, s.d1, i)); }
    if (prev) band(prev, top, s, s.d0); // shelf between two strata
    else if (o.closeTop) {
      const c: V3 = [o.cx, o.topY - s.d0 + Math.min(1.5, o.radius(0, s.d0) * 0.6), o.cz];
      for (let i = 0; i < nSeg; i++) { const j = (i + 1) % nSeg; b.tri(c, top[j], top[i], faceColor(c, top[j], top[i], top[i], s, s.d0)); }
    }
    if (th > 3.6) {
      const mid: V3[] = [];
      const md = s.d0 + th * (0.4 + rng() * 0.2);
      for (let i = 0; i < nSeg; i++) { const p = ringAt(s, md, i), q = 1 + (rng() - 0.5) * 0.05; mid.push([o.cx + (p[0] - o.cx) * q, p[1], o.cz + (p[2] - o.cz) * q]); }
      band(top, mid, s, s.d0); band(mid, bot, s, md);
    } else band(top, bot, s, s.d0);
    prev = bot;
    if (k === strata.length - 1 && o.closeBottom) {
      const c: V3 = [o.cx, o.topY - o.depth - 0.6, o.cz];
      for (let i = 0; i < nSeg; i++) { const j = (i + 1) % nSeg; b.tri(c, bot[i], bot[j], faceColor(bot[i], bot[j], c, c, s, s.d1)); }
    }
  });
}

/** Low-poly solid of revolution for collisions (indexed, outward faces). */
function latheCollider(cx: number, cz: number, topY: number, nSeg: number, depths: number[], radius: (a: number, d: number) => number, closeTop = false,
  yOffset?: (a: number, d: number, aPrev: number, aNext: number) => number): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const seg = (Math.PI * 2) / nSeg;
  for (const d of depths) for (let i = 0; i < nSeg; i++) {
    const a = i * seg, r = radius(a, d);
    pos.push(cx + Math.cos(a) * r, topY - d + (yOffset ? yOffset(a, d, a - seg, a + seg) : 0), cz + Math.sin(a) * r);
  }
  for (let k = 0; k < depths.length - 1; k++) for (let i = 0; i < nSeg; i++) {
    const j = (i + 1) % nSeg, a = k * nSeg + i, b = k * nSeg + j, c = (k + 1) * nSeg + j, e = (k + 1) * nSeg + i;
    idx.push(a, b, c, a, c, e);
  }
  if (closeTop) {
    const c = pos.length / 3; pos.push(cx, topY - depths[0], cz);
    for (let i = 0; i < nSeg; i++) idx.push(c, (i + 1) % nSeg, i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- per-island rock
interface RockResult { geometry: THREE.BufferGeometry; colliders: THREE.BufferGeometry[] }

function buildIslandRock(shape: IslandShape, cloudY: number): RockResult {
  const { def } = shape;
  const rng = mulberry32(shape.seed ^ 0x9e3779b9);
  const b = new Builder();
  const colliders: THREE.BufferGeometry[] = [];
  let meanRim = 0;
  for (let i = 0; i < 32; i++) meanRim += shape.rim((i / 32) * Math.PI * 2) / 32;
  const column = makeAngularNoise(rng, [2, 3, 5, 6, 9], 0.8);

  if (shape.floating) {
    const depth = shape.depth;
    const radius = (a: number, d: number) => {
      const u = clamp(d / depth, 0, 1);
      return shape.rim(a) * (1 - Math.pow(u, 1.7)) * (1 - 0.08 * u) * (1 + 0.1 * column(a) * smooth(0, 1.5, d));
    };
    buildLathe(b, {
      cx: def.x, cz: def.z, topY: def.topY, depth, nSeg: 11, rng, radius,
      thickness: () => 1.5, ledge: (d) => 0.22 * smooth(0, 1, d), grade: (y) => smooth(def.topY, def.topY - depth * 1.6, y),
      moss: () => 0.5, firstDepth: 0, closeBottom: true,
    });
    // a few pebbles drifting underneath
    for (let k = 0; k < 4; k++) {
      const a = rng() * Math.PI * 2, r = shape.rim(a) * (0.5 + rng() * 0.9), y = def.topY - 2.5 - rng() * 6, s = 0.25 + rng() * 0.45;
      addBoulder(b, [def.x + Math.cos(a) * r, y, def.z + Math.sin(a) * r], s, rng, smooth(def.topY, def.topY - 12, y));
    }
    // the walkable top is its own collider; this one starts just under the rounded edge of the turf
    colliders.push(latheCollider(def.x, def.z, def.topY, 10, [0.32, depth * 0.3, depth * 0.65, depth], (a, d) => Math.max(0.05, radius(a, d) - (d < 0.5 ? 0.1 : 0))));
    return { geometry: b.build(), colliders };
  }

  const depth = shape.depth;
  const capD = clamp(def.radius * 0.2, 2.2, 5.5);
  const underD = capD + def.radius * 0.6;
  const neck = 0.5 + rng() * 0.1;
  const prof = (d: number) => {
    if (d <= capD) return 1 - 0.07 * (d / capD) + 0.035 * Math.sin((Math.PI * d) / capD);
    if (d <= underD) return lerp(0.93, neck, Math.pow(smooth(capD, underD, d), 0.8));
    const u = (d - underD) / (depth - underD);
    return neck * (lerp(1, 0.8, smooth(0, 0.55, u)) + 0.3 * smooth(0.62, 1, u));
  };
  // the outline of the top relaxes toward a circle further down
  const outline = (a: number, d: number) => lerp(shape.rim(a) - 0.12, meanRim, smooth(0, underD, d) * 0.75);
  const radius = (a: number, d: number) =>
    outline(a, d) * prof(d) * (1 + (0.1 * column(a) + 0.06 * (fbm3(Math.cos(a) * 2.2, d * 0.09, Math.sin(a) * 2.2, 3, shape.seed) - 0.5) * 2) * smooth(0.2, 3, d));
  const grade = (y: number) => smooth(def.topY - 2, cloudY + 6, y);
  const nSeg = Math.round(clamp(def.radius * 1.1, 14, 30));
  // Lowest point of the turf along the rim between two angles, relative to topY. The cap hangs from this,
  // so no facet of the rock ever rises through the grass — or through the notch a bridge leaves in the rim.
  const rimDrop = (a0: number, a1: number) => {
    let m = Infinity;
    for (let k = 0; k <= 12; k++) {
      const a = a0 + ((a1 - a0) * k) / 12, r = shape.rim(a) - 0.05;
      m = Math.min(m, shape.height(def.x + Math.cos(a) * r, def.z + Math.sin(a) * r));
    }
    return m - def.topY;
  };
  buildLathe(b, {
    cx: def.x, cz: def.z, topY: def.topY, depth, nSeg, rng, radius,
    thickness: (d) => lerp(1.7, 6.5, smooth(0, 45, d)),
    ledge: (d) => def.radius * 0.04 * smooth(0.3, 3.5, d),
    grade, moss: (d) => 0.7 * (1 - smooth(5, 30, d)) * (1 - 0.6 * smooth(capD * 0.8, capD * 1.3, d) * smooth(underD * 1.15, underD * 0.9, d)), firstDepth: 0.16,
    maxRadius: (a, d) => shape.rim(a) - 0.1 + Math.max(0, d - capD * 0.6) * 0.5,
    yOffset: (a, d, a0, a1) => rimDrop(a0, a1) * smooth(capD, 0, d),
  });
  // a band of dark earth under the edge of the turf: closes the seam between the grass sheet and the rock,
  // also where the rock steps down to let a bridge through
  {
    const n = Math.round(clamp((Math.PI * 2 * def.radius) / 1.55, 14, 116)); // same outline as the top sheet
    const seg = (Math.PI * 2) / nSeg;
    const edge = (i: number, f: number): V3 => {
      const a = (i / n) * Math.PI * 2, r = shape.rim(a), x = def.x + Math.cos(a) * r, z = def.z + Math.sin(a) * r, y = shape.height(x, z);
      // deep enough to reach the rock wherever it had to step down (bridge mouths, spillways)
      const down = 0.005 + f * (0.85 + Math.max(0, y - def.topY - rimDrop(a - seg * 1.6, a + seg * 1.6)));
      const inset = f * (0.5 + down * 0.25);
      return [x - Math.cos(a) * inset, y - down, z - Math.sin(a) * inset];
    };
    const tone = mulberry32(shape.seed ^ 0x2f6e2b1);
    const top: V3[] = [], bot: V3[] = [];
    for (let i = 0; i < n; i++) { top.push(edge(i, 0)); bot.push(edge(i, 1)); }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      b.quad(top[i], top[j], bot[j], bot[i], mulc(EARTH, 0.85 + tone() * 0.3));
    }
  }
  const cd = [0.3, capD, lerp(capD, underD, 0.5), underD, lerp(underD, depth, 0.45), depth];
  colliders.push(latheCollider(def.x, def.z, def.topY, nSeg, cd,
    (a, d) => Math.min(outline(a, d) * prof(d) * (1 + 0.1 * column(a) * smooth(0.2, 3, d)), shape.rim(a) - 0.15 + Math.max(0, d - capD * 0.6) * 0.5),
    false, (a, d, a0, a1) => rimDrop(a0, a1) * smooth(capD, 0, d)));

  // satellite needles hugging the neck, and one or two free-standing ones
  const avoid: number[] = [];
  if (shape.pool) avoid.push(Math.atan2(shape.pool.oz, shape.pool.ox));
  const count = def.radius > 20 ? 5 : def.radius > 10 ? 3 : 2;
  const used: number[] = [];
  for (let k = 0; k < count; k++) {
    let a = 0, ok = false;
    for (let tries = 0; tries < 20 && !ok; tries++) {
      a = rng() * Math.PI * 2;
      ok = avoid.every((v) => Math.abs(Math.atan2(Math.sin(a - v), Math.cos(a - v))) > 0.75) && used.every((v) => Math.abs(Math.atan2(Math.sin(a - v), Math.cos(a - v))) > 0.7);
    }
    if (!ok) continue;
    used.push(a);
    const free = k >= count - (def.radius > 10 ? 2 : 1);
    const r0 = def.radius * (free ? 0.13 + rng() * 0.1 : 0.2 + rng() * 0.14);
    const dTop = free ? capD + 12 + rng() * 22 : capD + 4 + rng() * 14;
    const dist = free ? def.radius * (1.25 + rng() * 0.5) : meanRim * neck * 0.92 + r0 * 0.45;
    const cx = def.x + Math.cos(a) * dist, cz = def.z + Math.sin(a) * dist;
    const topY = def.topY - dTop, sd = topY - cloudY + 9;
    const col = makeAngularNoise(rng, [2, 3, 5], 0.8);
    const lean = 0.25 + rng() * 0.2;
    const sr = (aa: number, d: number) => r0 * (lean + (1 - lean) * Math.pow(smooth(0, sd * 0.55, d), 0.75) + 0.25 * smooth(sd * 0.7, sd, d)) * (1 + 0.16 * col(aa));
    buildLathe(b, {
      cx, cz, topY, depth: sd, nSeg: 9, rng, radius: sr,
      thickness: (d) => lerp(2.2, 7, smooth(0, 35, d)), ledge: (d) => r0 * 0.1 * smooth(0, 2, d),
      grade, moss: (d) => 0.8 * (1 - smooth(1, 12, d)) * (1 - grade(topY) * 0.7), firstDepth: 0, closeTop: true,
    });
    colliders.push(latheCollider(cx, cz, topY, 8, [-0.5, sd * 0.3, sd * 0.65, sd], (aa, d) => sr(aa, Math.max(d, 0)) * (d < 0 ? 0.55 : 1), true));
  }

  // boulders ringing the spring basin
  if (shape.pool) {
    const p = shape.pool;
    const n = Math.round(p.r * 5.5);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (rng() - 0.5) * 0.25;
      const dx = Math.cos(a), dz = Math.sin(a);
      // leave the spillway open
      if (dx * p.ox + dz * p.oz > 0.72) continue;
      const rr = p.r + 0.25 + rng() * 0.3, s = 0.3 + rng() * 0.35;
      const x = p.x + dx * rr, z = p.z + dz * rr;
      addBoulder(b, [x, shape.height(x, z) + s * 0.25, z], s, rng, 0.12, 0.3);
    }
    // two chunky stones framing the lip
    for (const side of [-1, 1]) {
      const along = Math.hypot(p.lipX - p.x, p.lipZ - p.z) - 0.55;
      const x = p.x + p.ox * along - p.oz * side * (p.width * 0.5 + 0.45), z = p.z + p.oz * along + p.ox * side * (p.width * 0.5 + 0.45);
      addBoulder(b, [x, shape.height(x, z) + 0.2, z], 0.62 + rng() * 0.2, rng, 0, 0.3);
    }
  }
  return { geometry: b.build(), colliders };
}

/** Faceted boulder (jittered icosahedron). `g` = colour grade 0 warm .. 1 violet, `moss` = moss on top facets. */
const ICO = new THREE.IcosahedronGeometry(1, 0);
function addBoulder(b: Builder, c: V3, size: number, rng: Rng, g: number, moss = 0.2) {
  const p = ICO.getAttribute('position');
  const sx = size * (0.8 + rng() * 0.5), sy = size * (0.6 + rng() * 0.35), sz = size * (0.8 + rng() * 0.5), rot = rng() * Math.PI;
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const jit = new Map<string, number>();
  const vert = (i: number): V3 => {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), key = `${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`;
    let j = jit.get(key); if (j === undefined) { j = 0.82 + rng() * 0.36; jit.set(key, j); }
    const lx = x * sx * j, lz = z * sz * j;
    return [c[0] + lx * cr - lz * sr, c[1] + y * sy * j, c[2] + lx * sr + lz * cr];
  };
  const base = mixc(ROCK_WARM, ROCK_VIOLET, g);
  for (let i = 0; i < p.count; i += 3) {
    const a = vert(i), bb = vert(i + 1), cc = vert(i + 2);
    const up = ((a[1] + bb[1] + cc[1]) / 3 - c[1]) / (sy || 1);
    let col = mulc(base, 0.9 + rng() * 0.2 + up * 0.08);
    if (up > 0.45 && rng() < moss) col = mixc(col, MOSS, 0.45);
    b.tri(a, bb, cc, col);
  }
}

// ---------------------------------------------------------------- tops
interface TopsResult { geometry: THREE.BufferGeometry; collider: THREE.BufferGeometry }

function buildTops(shapes: IslandShape[]): TopsResult {
  const pos: number[] = [], nor: number[] = [], aux: number[] = [], aux2: number[] = [], idx: number[] = [];
  for (const s of shapes) {
    const { def } = s;
    const nSeg = Math.round(clamp((Math.PI * 2 * def.radius) / 1.55, 14, 116));
    const nRing = Math.max(3, Math.ceil(def.radius / 1.25));
    const base = pos.length / 3;
    const islandRand = (s.seed % 1000) / 1000;
    const push = (x: number, z: number) => {
      const y = s.height(x, z), e = 0.25;
      const nx = s.height(x - e, z) - s.height(x + e, z), nz = s.height(x, z - e) - s.height(x, z + e), l = Math.hypot(nx, 2 * e, nz);
      pos.push(x, y, z); nor.push(nx / l, (2 * e) / l, nz / l);
      const m = s.masks(x, z);
      aux.push(m.cobble, m.dirt, m.stone, m.wet); aux2.push(m.rimT, islandRand);
    };
    push(def.x, def.z);
    for (let j = 1; j <= nRing; j++) {
      // slightly denser toward the rim where the surface curves
      const f = Math.pow(j / nRing, 0.92);
      for (let i = 0; i < nSeg; i++) {
        const a = (i / nSeg) * Math.PI * 2, r = s.rim(a) * f;
        push(def.x + Math.cos(a) * r, def.z + Math.sin(a) * r);
      }
    }
    for (let i = 0; i < nSeg; i++) idx.push(base, base + 1 + ((i + 1) % nSeg), base + 1 + i);
    for (let j = 0; j < nRing - 1; j++) for (let i = 0; i < nSeg; i++) {
      const a = base + 1 + j * nSeg + i, b = base + 1 + j * nSeg + ((i + 1) % nSeg), c = a + nSeg, d = b + nSeg;
      idx.push(a, b, d, a, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aux', new THREE.Float32BufferAttribute(aux, 4));
  g.setAttribute('aux2', new THREE.Float32BufferAttribute(aux2, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  // the collider is the exact same surface (so feet always touch what is drawn), without the shading data
  const c = new THREE.BufferGeometry();
  c.setAttribute('position', g.getAttribute('position'));
  c.setAttribute('normal', g.getAttribute('normal'));
  c.setIndex(idx);
  return { geometry: g, collider: c };
}

// ---------------------------------------------------------------- grass lip + vines
function buildFringe(shapes: IslandShape[], coarse: boolean): THREE.BufferGeometry {
  const b = new Builder({ aux: true });
  const up: V3 = [0, 1, 0];
  for (const s of shapes) {
    if (s.floating) continue;
    const { def } = s;
    const rng = mulberry32(s.seed ^ 0x51ed27);
    const n = Math.round(clamp((Math.PI * 2 * def.radius) / (coarse ? 0.8 : 0.55), 50, 330));
    const pt = (a: number, out: number, down: number): V3 => {
      const r = s.rim(a), x = def.x + Math.cos(a) * r, z = def.z + Math.sin(a) * r;
      return [x + Math.cos(a) * out, s.height(x, z) - down, z + Math.sin(a) * out];
    };
    const depths: number[] = [];
    for (let i = 0; i < n; i++) depths.push(0.12 + rng() * 0.55 + (rng() > 0.82 ? 0.55 : 0));
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2;
      // skip the lip of a waterfall
      if (s.pool) {
        const da = Math.atan2(Math.sin(am - Math.atan2(s.pool.oz, s.pool.ox)), Math.cos(am - Math.atan2(s.pool.oz, s.pool.ox)));
        if (Math.abs(da) * s.rim(am) < s.pool.width * 0.5 + 0.1) continue;
      }
      const rad0: V3 = [Math.cos(a0), 0, Math.sin(a0)], rad1: V3 = [Math.cos(a1), 0, Math.sin(a1)], radm: V3 = [Math.cos(am), 0, Math.sin(am)];
      const nrm = (rad: V3, k: number): V3 => { const l = Math.hypot(rad[0] * k, 1 - k, rad[2] * k); return [(rad[0] * k) / l, (1 - k) / l, (rad[2] * k) / l]; };
      const t0 = pt(a0, -0.04, -0.03), t1 = pt(a1, -0.04, -0.03);
      const m0 = pt(a0, 0.3, 0.2), m1 = pt(a1, 0.3, 0.2);
      const l0 = pt(a0, 0.36, 0.55), l1 = pt(a1, 0.36, 0.55);
      const tip = pt(am, 0.26, 0.55 + depths[i]);
      const cTop: V3 = [1, 1, 1], cMid: V3 = [0.86, 0.86, 0.86], cLow: V3 = [0.55, 0.55, 0.55], cTip: V3 = [0.3, 0.3, 0.3];
      // quad seen from outside: top-left, bottom-left, bottom-right, top-right (smooth normals: pillowy lip)
      const q = (tl: V3, bl: V3, br: V3, tr: V3, nTl: V3, nBl: V3, nBr: V3, nTr: V3, cT: V3, cB: V3, hT: number, hB: number) => {
        b.vert(tl, nTl, cT, [hT, 0, 0, 0]); b.vert(bl, nBl, cB, [hB, 0, 0, 0]); b.vert(br, nBr, cB, [hB, 0, 0, 0]);
        b.vert(tl, nTl, cT, [hT, 0, 0, 0]); b.vert(br, nBr, cB, [hB, 0, 0, 0]); b.vert(tr, nTr, cT, [hT, 0, 0, 0]);
      };
      q(t1, m1, m0, t0, up, nrm(rad1, 0.55), nrm(rad0, 0.55), up, cTop, cMid, 0, 0.02);
      q(m1, l1, l0, m0, nrm(rad1, 0.55), nrm(rad1, 0.92), nrm(rad0, 0.92), nrm(rad0, 0.55), cMid, cLow, 0.02, 0.08);
      // hanging tooth
      b.vert(l1, nrm(rad1, 0.92), cLow, [0.08, 0, 0, 0]); b.vert(tip, nrm(radm, 0.95), cTip, [0.25 + depths[i] * 0.25, 0, 0, 0]); b.vert(l0, nrm(rad0, 0.92), cLow, [0.08, 0, 0, 0]);

      // a vine now and then: a tapering ribbon with leaf pairs
      if (rng() < 0.06) {
        const len = 2.2 + rng() * 5.5, segs = 5, w = 0.06 + rng() * 0.04;
        const tx = -Math.sin(am), tz = Math.cos(am);
        const nv = nrm(radm, 0.97);
        let prevC = pt(am, 0.34, 0.5);
        for (let k = 1; k <= segs; k++) {
          const f = k / segs, f0 = (k - 1) / segs;
          const c: V3 = [prevC[0] - Math.cos(am) * 0.05 + (rng() - 0.5) * 0.12, prevC[1] - len / segs, prevC[2] - Math.sin(am) * 0.05 + (rng() - 0.5) * 0.12];
          const w0 = w * (1 - f0 * 0.75), w1 = w * (1 - f * 0.75);
          const a: V3 = [prevC[0] - tx * w0, prevC[1], prevC[2] - tz * w0], bb: V3 = [prevC[0] + tx * w0, prevC[1], prevC[2] + tz * w0];
          const cc: V3 = [c[0] + tx * w1, c[1], c[2] + tz * w1], dd: V3 = [c[0] - tx * w1, c[1], c[2] - tz * w1];
          const g0 = 0.3 - f0 * 0.1, g1 = 0.3 - f * 0.1;
          const h0 = 0.1 + f0 * f0 * len * 0.2, h1 = 0.1 + f * f * len * 0.2;
          q(bb, cc, dd, a, nv, nv, nv, nv, [g0, g0, g0], [g1, g1, g1], h0, h1);
          // leaves
          for (const side of [-1, 1]) {
            const lw = 0.16 + rng() * 0.12, ly = c[1] + (len / segs) * rng() * 0.6;
            const base: V3 = [c[0], ly + 0.12, c[2]], out: V3 = [c[0] + tx * side * lw + Math.cos(am) * 0.08, ly - 0.02, c[2] + tz * side * lw + Math.sin(am) * 0.08], low: V3 = [c[0] + tx * side * lw * 0.35, ly - 0.2, c[2] + tz * side * lw * 0.35];
            const lc: V3 = [0.45 + rng() * 0.25, 1.05, 0.8];
            if (side > 0) { b.vert(base, nv, lc, [h1, 0, 0, 0]); b.vert(out, nv, lc, [h1 * 1.2, 0, 0, 0]); b.vert(low, nv, lc, [h1, 0, 0, 0]); }
            else { b.vert(base, nv, lc, [h1, 0, 0, 0]); b.vert(low, nv, lc, [h1, 0, 0, 0]); b.vert(out, nv, lc, [h1 * 1.2, 0, 0, 0]); }
          }
          prevC = c;
        }
      }
    }
  }
  return b.build();
}

// ---------------------------------------------------------------- materials
function makeTopMaterial(atmo: Atmosphere, plaza: { x: number; z: number }): THREE.MeshStandardNodeMaterial {
  const noise = getNoiseTexture();
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  const aux = attribute('aux', 'vec4'), aux2 = attribute('aux2', 'vec2');
  m.colorNode = Fn(() => {
    const p = positionWorld.xz;
    const nB = texture(noise, p.mul(0.27).add(vec2(0.37, 0.61)));
    const nC = texture(noise, p.mul(0.06));
    const dist = length(positionWorld.sub(cameraPosition));
    const grass = mix(grassColor(p), color(GRASS.sun), aux2.x.mul(0.22)).toVar();
    // dirt paths / worn patches, with ragged edges
    const dirtCol = mix(color(0x9c7a52), color(0xc4a377), nB.r);
    const dirtMask = smoothstep(0.38, 0.62, aux.y.add(nB.b.sub(0.5).mul(0.55)));
    const col = mix(grass, dirtCol, dirtMask.mul(0.92)).toVar();
    // bare stepping stones with moss patches
    const stoneCol = mix(color(0xa5988a), color(0xc6baa6), nB.r);
    const moss = smoothstep(0.5, 0.72, nC.r.add(nB.b.mul(0.25))).mul(0.75);
    col.assign(mix(col, mix(stoneCol, grass.mul(0.92), moss), aux.z));
    // plaza cobbles, grass creeping between the outer stones
    const detail = sstep(150.0, 45.0, dist);
    const cob = cobbleColor(p.sub(vec2(plaza.x, plaza.z)), detail);
    const cm = smoothstep(0.36, 0.6, aux.x.add(nB.b.sub(0.5).mul(0.5)));
    col.assign(mix(col, cob, cm));
    // wet pebbly bed of the springs
    const bed = mix(color(0x6f8a8c), color(0x9aa89a), nB.g);
    col.assign(mix(col, bed, smoothstep(0.3, 0.75, aux.w)));
    return col;
  })();
  m.roughnessNode = mix(float(0.96), float(0.82), attribute('aux', 'vec4').x);
  void atmo;
  return m;
}

function makeRockMaterial(atmo: Atmosphere): THREE.MeshStandardNodeMaterial {
  const noise = getNoiseTexture();
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.93, metalness: 0 });
  m.colorNode = Fn(() => {
    const p = positionWorld;
    const base = attribute('color', 'vec3');
    // horizontal strata streaks + soft blotches; kept subtle so the facets stay readable
    const streak = texture(noise, vec2(p.x.add(p.z).mul(0.035), p.y.mul(0.19))).b;
    const blot = texture(noise, vec2(p.x.sub(p.z).mul(0.06), p.y.mul(0.05).add(p.x.mul(0.02)))).r;
    const lines = sin(p.y.mul(3.1).add(streak.mul(9.0))).mul(0.5).add(0.5);
    const k = float(0.86).add(streak.mul(0.16)).add(blot.mul(0.12)).sub(smoothstep(0.75, 1.0, lines).mul(0.06));
    // sky bounce: facets looking up are a touch brighter and warmer
    const upF = normalWorld.y.mul(0.5).add(0.5);
    return base.mul(k).mul(mix(vec3(0.93, 0.92, 1.0), vec3(1.05, 1.03, 0.98), upF));
  })();
  // light bouncing up from the cloud sea: overhangs and shaded walls never go dead
  m.emissiveNode = Fn(() => {
    const down = normalWorld.y.negate().mul(0.5).add(0.5);
    return attribute('color', 'vec3').mul(atmo.u.cloudLit).mul(down.mul(down).mul(0.16).add(0.03));
  })();
  return m;
}

function makeFringeMaterial(atmo: Atmosphere): THREE.MeshStandardNodeMaterial {
  const { u } = atmo;
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  const aux = attribute('aux', 'vec4');
  // sway of the hanging parts (aux.x = how freely the vertex hangs)
  m.positionNode = Fn(() => {
    const p = positionLocal;
    const ph = p.x.mul(0.35).add(p.z.mul(0.41));
    const s = sin(u.time.mul(1.3).add(ph)).mul(0.6).add(sin(u.time.mul(2.3).add(ph.mul(1.7))).mul(0.4));
    const amp = aux.x.mul(u.windStrength.mul(0.5).add(0.15));
    return p.add(vec3(u.wind.x, 0, u.wind.y).mul(s.mul(amp))).add(vec3(0, aux.x.mul(s).mul(0.06), 0));
  })();
  m.colorNode = Fn(() => {
    const shade = attribute('color', 'vec3');
    const g = grassColor(positionWorld.xz);
    // hanging blades darken and cool toward their tips; leaves (shade.y > 1) get a fresher green
    const deep = color(0x2f7f3c);
    const body = mix(deep, g, smoothstep(0.2, 1.0, shade.x));
    return mix(body, color(0x8fd04c), smoothstep(0.95, 1.05, shade.y).mul(0.55));
  })();
  return m;
}

// ---------------------------------------------------------------- assemble
export interface Islands {
  group: THREE.Group;
  tops: THREE.Mesh;
}

export function createIslands(ctx: GameContext, atmo: Atmosphere, layout: WorldLayout): Islands {
  const group = new THREE.Group();
  group.name = 'world:islands';
  const collMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const addCollider = (g: THREE.BufferGeometry, name: string) => {
    const mesh = new THREE.Mesh(g, collMat);
    mesh.name = name; mesh.visible = false;
    mesh.updateMatrixWorld(true);
    ctx.collision.addStatic(mesh);
  };

  // rock: one mesh per big island (culled per island in the main and shadow passes), stepping stones merged
  const rockMat = makeRockMaterial(atmo);
  const floatGeos: THREE.BufferGeometry[] = [];
  for (const s of layout.shapes) {
    const r = buildIslandRock(s, ctx.level.cloudY);
    r.colliders.forEach((c, i) => addCollider(c, `collider:rock:${s.def.id}:${i}`));
    if (s.floating) { floatGeos.push(r.geometry); continue; }
    const mesh = new THREE.Mesh(r.geometry, rockMat);
    mesh.name = `world:rock:${s.def.id}`;
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  if (floatGeos.length) {
    const mesh = new THREE.Mesh(mergeFlat(floatGeos), rockMat);
    mesh.name = 'world:rock:stones';
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }

  const citadel = layout.shapes.find((s) => s.def.theme === 'citadel') ?? layout.shapes[0];
  const t = buildTops(layout.shapes);
  const tops = new THREE.Mesh(t.geometry, makeTopMaterial(atmo, { x: citadel.def.x, z: citadel.def.z }));
  tops.name = 'world:tops';
  tops.receiveShadow = true; tops.matrixAutoUpdate = false;
  group.add(tops);
  addCollider(t.collider, 'collider:tops');

  const fringe = new THREE.Mesh(buildFringe(layout.shapes, ctx.quality.tier === 'low'), makeFringeMaterial(atmo));
  fringe.name = 'world:fringe';
  fringe.receiveShadow = true; fringe.matrixAutoUpdate = false;
  group.add(fringe);

  ctx.scene.add(group);
  return { group, tops };
}

function mergeFlat(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const size = 3, total = geos.reduce((n, x) => n + x.getAttribute(name).count, 0);
    const arr = new Float32Array(total * size);
    let o = 0;
    for (const x of geos) { arr.set(x.getAttribute(name).array as Float32Array, o); o += x.getAttribute(name).count * size; }
    g.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  g.computeBoundingSphere();
  return g;
}
