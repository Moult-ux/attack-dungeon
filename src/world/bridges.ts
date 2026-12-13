/**
 * Suspended rope bridges: sagging plank deck, hand ropes with suspenders, chunky anchor posts.
 * One merged mesh for all bridges. Colliders: a ramp that follows the plank line exactly + invisible side walls.
 */
import * as THREE from 'three/webgpu';
import { Fn, attribute, positionWorld, texture, vec2, float } from 'three/tsl';
import type { GameContext } from '../core/types';
import type { BridgeCurve, WorldLayout } from './layout';
import { Builder, getNoiseTexture, lin, mulberry32, mulc, type Rng } from './util';

type V3 = [number, number, number];

const WOODS = [lin(0xb98a52), lin(0xa97b46), lin(0xc99c63), lin(0x97703f), lin(0xb58a5c)];
const WOOD_DARK = lin(0x7a5632);
const ROPE = lin(0xc9b07a);
const ROPE_DARK = lin(0x9c8454);

/** Tube with smooth radial normals along a polyline. */
function tube(b: Builder, pts: V3[], radius: number, sides: number, color: V3) {
  const rings: { p: V3; n: V3 }[][] = [];
  const up = new THREE.Vector3(0, 1, 0), t = new THREE.Vector3(), n1 = new THREE.Vector3(), n2 = new THREE.Vector3();
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(i - 1, 0)], c = pts[Math.min(i + 1, pts.length - 1)];
    t.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]).normalize();
    n1.crossVectors(t, Math.abs(t.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : up).normalize();
    n2.crossVectors(t, n1).normalize();
    const ring: { p: V3; n: V3 }[] = [];
    for (let k = 0; k < sides; k++) {
      const ang = (k / sides) * Math.PI * 2, cx = Math.cos(ang), sx = Math.sin(ang);
      const n: V3 = [n1.x * cx + n2.x * sx, n1.y * cx + n2.y * sx, n1.z * cx + n2.z * sx];
      ring.push({ p: [pts[i][0] + n[0] * radius, pts[i][1] + n[1] * radius, pts[i][2] + n[2] * radius], n });
    }
    rings.push(ring);
  }
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < sides; k++) {
    const a = rings[i][k], bb = rings[i][(k + 1) % sides], c = rings[i + 1][(k + 1) % sides], d = rings[i + 1][k];
    b.vert(a.p, a.n, color); b.vert(bb.p, bb.n, color); b.vert(c.p, c.n, color);
    b.vert(a.p, a.n, color); b.vert(c.p, c.n, color); b.vert(d.p, d.n, color);
  }
}

function buildBridge(b: Builder, c: BridgeCurve, rng: Rng, groundAt: (x: number, z: number) => number | null) {
  const w = c.def.width, half = w / 2;
  const lx = -c.dz, lz = c.dx; // lateral unit vector
  const at = (s: number, lat: number, dy = 0): V3 => { const p = c.point(s); return [p[0] + lx * lat, p[1] + dy, p[2] + lz * lat]; };
  const slopeAt = (s: number) => { const a = c.point(Math.max(s - 0.01, 0)), d = c.point(Math.min(s + 0.01, 1)); return Math.atan2(d[1] - a[1], Math.hypot(d[0] - a[0], d[2] - a[2])); };
  const yaw = Math.atan2(c.dx, c.dz);

  // planks
  const pitchLen = 0.47;
  const n = Math.round(c.length / pitchLen);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < n; i++) {
    const s = (i + 0.5) / n;
    const p = c.point(s);
    const wide = w + 0.16 + (rng() - 0.5) * 0.22, thick = 0.085, len = pitchLen * (0.78 + rng() * 0.1);
    e.set(-slopeAt(s) + (rng() - 0.5) * 0.03, yaw + (rng() - 0.5) * 0.05, (rng() - 0.5) * 0.035, 'YXZ');
    q.setFromEuler(e);
    const off = (rng() - 0.5) * 0.1;
    m.compose(new THREE.Vector3(p[0] + lx * off, p[1] - thick / 2 - 0.004, p[2] + lz * off), q, new THREE.Vector3(1, 1, 1));
    const col = mulc(WOODS[Math.floor(rng() * WOODS.length)], 0.9 + rng() * 0.2);
    b.box(m, wide, thick, len, col);
  }

  // deck cables under the plank ends, hand ropes, suspenders
  const SEG = 30;
  for (const side of [-1, 1]) {
    const cable: V3[] = [], hand: V3[] = [], midRope: V3[] = [];
    const handH = (s: number) => 0.95 + 0.32 * (2 * s - 1) ** 2;
    for (let i = 0; i <= SEG; i++) {
      const s = i / SEG;
      cable.push(at(s, side * (half - 0.12), -0.13));
      hand.push(at(s, side * (half + 0.14), handH(s)));
      midRope.push(at(s, side * (half + 0.13), handH(s) * 0.5 - 0.02));
    }
    tube(b, cable, 0.06, 5, ROPE_DARK);
    tube(b, hand, 0.05, 5, ROPE);
    tube(b, midRope, 0.03, 4, ROPE_DARK);
    const sus = Math.round(c.length / 1.35);
    for (let i = 1; i < sus; i++) {
      const s = i / sus;
      tube(b, [at(s, side * (half + 0.14), handH(s)), at(s, side * (half + 0.1), -0.1)], 0.022, 3, ROPE);
    }
  }

  // anchor posts at both ends, planted in the ground
  for (const end of [0, 1]) {
    const p = c.point(end);
    const back = end === 0 ? -0.25 : 0.25;
    for (const side of [-1, 1]) {
      const x = p[0] + lx * side * (half + 0.2) + c.dx * back, z = p[2] + lz * side * (half + 0.2) + c.dz * back;
      const gy = groundAt(x, z) ?? p[1];
      const topY = p[1] + 1.42, botY = Math.min(gy, p[1]) - 0.7;
      const h = topY - botY;
      e.set((rng() - 0.5) * 0.06, yaw + (rng() - 0.5) * 0.2, (rng() - 0.5) * 0.06, 'YXZ'); q.setFromEuler(e);
      m.compose(new THREE.Vector3(x, botY + h / 2, z), q, new THREE.Vector3(1, 1, 1));
      b.box(m, 0.36, h, 0.36, mulc(WOODS[3], 0.95 + rng() * 0.1));
      // cap + rope lashing
      m.compose(new THREE.Vector3(x, topY + 0.07, z), q, new THREE.Vector3(1, 1, 1));
      b.box(m, 0.5, 0.14, 0.5, WOOD_DARK);
      m.compose(new THREE.Vector3(x, p[1] + 1.2, z), q, new THREE.Vector3(1, 1, 1));
      b.box(m, 0.43, 0.16, 0.43, ROPE);
      // stay rope from the post down to a peg in the ground behind it
      const bx = x + c.dx * (end === 0 ? -1.3 : 1.3) + lx * side * 0.35, bz = z + c.dz * (end === 0 ? -1.3 : 1.3) + lz * side * 0.35;
      const by = (groundAt(bx, bz) ?? p[1]);
      tube(b, [[x, p[1] + 1.2, z], [bx, by + 0.12, bz]], 0.03, 4, ROPE_DARK);
      m.compose(new THREE.Vector3(bx, by + 0.1, bz), q, new THREE.Vector3(1, 1, 1));
      b.box(m, 0.14, 0.5, 0.14, WOOD_DARK);
    }
  }
}

function buildColliders(c: BridgeCurve): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const half = c.def.width / 2 + 0.08, lx = -c.dz, lz = c.dx;
  const SEG = 18, WALL = 1.25, THICK = 0.3;
  // per section: deck top L/R, deck bottom L/R, wall top L/R
  for (let i = 0; i <= SEG; i++) {
    const p = c.point(i / SEG);
    for (const [lat, dy] of [[-half, 0], [half, 0], [-half, -THICK], [half, -THICK], [-half, WALL], [half, WALL]] as const) pos.push(p[0] + lx * lat, p[1] + dy, p[2] + lz * lat);
  }
  const quad = (a: number, b: number, cc: number, d: number) => idx.push(a, b, cc, a, cc, d);
  for (let i = 0; i < SEG; i++) {
    const o = i * 6, n = o + 6;
    quad(o + 0, o + 1, n + 1, n + 0); // top
    quad(o + 3, o + 2, n + 2, n + 3); // bottom
    quad(o + 2, o + 4, n + 4, n + 2); // left wall (from below the deck up to the rail)
    quad(o + 5, o + 3, n + 3, n + 5); // right wall
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function createBridges(ctx: GameContext, layout: WorldLayout): THREE.Mesh | null {
  if (!layout.bridges.length) return null;
  const b = new Builder();
  const rng = mulberry32(7331);
  const ground = (x: number, z: number) => layout.groundAt(x, z)?.y ?? null;
  const collMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  for (const c of layout.bridges) {
    buildBridge(b, c, rng, ground);
    const col = new THREE.Mesh(buildColliders(c), collMat);
    col.name = `collider:bridge:${c.def.id}`; col.visible = false;
    col.updateMatrixWorld(true);
    ctx.collision.addStatic(col);
  }
  const noise = getNoiseTexture();
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.86, metalness: 0 });
  mat.colorNode = Fn(() => {
    const p = positionWorld;
    // wood grain: fine streaks, world-space so every plank differs
    const g = texture(noise, vec2(p.x.add(p.z).mul(0.9), p.x.sub(p.z).mul(0.12).add(p.y.mul(0.4)))).b;
    return attribute('color', 'vec3').mul(float(0.84).add(g.mul(0.3)));
  })();
  const mesh = new THREE.Mesh(b.build(), mat);
  mesh.name = 'world:bridges';
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
  ctx.scene.add(mesh);
  return mesh;
}
