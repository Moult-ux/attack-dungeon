/**
 * Water of the city: still surfaces (fountain basins, pond) and falling ribbons. Two tiny merged meshes for the whole
 * archipelago, animated in their materials.
 */
import * as THREE from 'three/webgpu';
import { C, type Dress, trs } from './context';

export class WaterBuilder {
  private sp: number[] = []; private su: number[] = []; private si: number[] = [];
  private fp: number[] = []; private fu: number[] = []; private fi: number[] = [];

  /** Horizontal disc of water; rings are concentric around its centre. */
  disc(x: number, y: number, z: number, r: number, segments = 20): this {
    const base = this.sp.length / 3;
    this.sp.push(x, y, z); this.su.push(0, 0);
    for (let i = 0; i < segments; i++) { const a = (i / segments) * Math.PI * 2, cx = Math.cos(a) * r, cz = Math.sin(a) * r; this.sp.push(x + cx, y, z + cz); this.su.push(cx, cz); }
    for (let i = 0; i < segments; i++) this.si.push(base, base + 1 + ((i + 1) % segments), base + 1 + i);
    return this;
  }

  /** A falling ribbon through `pts` (top → bottom), `width` metres wide, lying across the horizontal direction `side`. */
  ribbon(pts: THREE.Vector3[], side: THREE.Vector3, width: number, widthEnd = width): this {
    const base = this.fp.length / 3;
    let len = 0;
    const phase = (base * 0.173) % 1;
    for (let i = 0; i < pts.length; i++) {
      if (i > 0) len += pts[i].distanceTo(pts[i - 1]);
      const w = (width + (widthEnd - width) * (i / (pts.length - 1))) / 2;
      this.fp.push(pts[i].x - side.x * w, pts[i].y, pts[i].z - side.z * w, pts[i].x + side.x * w, pts[i].y, pts[i].z + side.z * w);
      this.fu.push(phase, len, phase + 0.16, len);
    }
    for (let i = 0; i < pts.length - 1; i++) { const a = base + i * 2; this.fi.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    return this;
  }

  build(surfaceMat: THREE.Material, fallMat: THREE.Material): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    if (this.si.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.sp, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(this.su, 2));
      g.setIndex(this.si); g.computeVertexNormals();
      const m = new THREE.Mesh(g, surfaceMat); m.name = 'city-water'; m.receiveShadow = true; out.push(m);
    }
    if (this.fi.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.fp, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(this.fu, 2));
      g.setIndex(this.fi); g.computeVertexNormals();
      const m = new THREE.Mesh(g, fallMat); m.name = 'city-waterfall'; m.renderOrder = 3; out.push(m);
    }
    return out;
  }
}

/** Parabolic jet: leaves `from` horizontally outward and lands at `to`. */
function arc(from: THREE.Vector3, to: THREE.Vector3, n = 6, lift = 0.12): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    // horizontal motion is uniform, the fall accelerates
    const p = new THREE.Vector3().lerpVectors(from, to, t);
    p.y = from.y + (to.y - from.y) * t * t + lift * Math.sin(Math.PI * Math.min(1, t * 2)) * (1 - t);
    pts.push(p);
  }
  return pts;
}

/** The plaza fountain: two tiers, eight jets, a crown of water on top. Local origin = centre on the ground. */
export function buildFountain(d: Dress, water: WaterBuilder, x: number, y: number, z: number): void {
  const { b, col } = d;
  b.with(trs(x, y, z), () => {
    // step + basin wall (outer face, lip, inner face)
    b.lathe(0, 0, 0, [[3.05, 0], [3.05, 0.16], [2.95, 0.2], [2.72, 0.2]], C.stoneDark, { sides: 24 });
    b.lathe(0, 0, 0, [[2.72, 0.2], [2.72, 0.34], [2.58, 0.4], [2.58, 0.86], [2.74, 0.94], [2.74, 1.04], [2.68, 1.08], [2.3, 1.08], [2.24, 1.02], [2.24, 0.4]], C.stoneLight, { sides: 24, shadeBottom: 0.8 });
    // eight chunky buttresses around the basin
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; b.box(Math.cos(a) * 2.68, 0.6, Math.sin(a) * 2.68, 0.55, 1.05, 0.5, C.stone, { yaw: Math.PI / 2 - a, bevel: 0.09, shadeBottom: 0.8 }); b.blob(Math.cos(a) * 2.68, 1.2, Math.sin(a) * 2.68, 0.2, C.stoneLight, { detail: 1 }); }
    // pedestal, upper bowl, top
    b.lathe(0, 0, 0, [[0.85, 0.4], [0.85, 0.95], [0.62, 1.1], [0.46, 1.35], [0.4, 2.15], [0.56, 2.32]], C.stone, { sides: 12, shadeBottom: 0.75 });
    b.lathe(0, 0, 0, [[0.56, 2.32], [1.05, 2.5], [1.36, 2.78], [1.44, 3.02], [1.36, 3.06], [1.24, 2.84], [0.3, 2.7]], C.stoneLight, { sides: 16, shadeBottom: 0.7 });
    b.lathe(0, 0, 0, [[0.3, 2.7], [0.22, 3.4], [0.34, 3.56], [0.5, 3.74], [0.54, 3.9], [0.44, 3.92], [0.1, 3.8]], C.stone, { sides: 10 });
    b.blob(0, 4.08, 0, 0.2, C.gold, { detail: 1 });
  });
  water.disc(x, y + 0.86, z, 2.26, 24);
  water.disc(x, y + 2.96, z, 1.28, 16);
  water.disc(x, y + 3.86, z, 0.46, 10);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.39, dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), side = new THREE.Vector3(-dir.z, 0, dir.x);
    const from = new THREE.Vector3(x + dir.x * 1.4, y + 3.0, z + dir.z * 1.4), to = new THREE.Vector3(x + dir.x * 2.0, y + 0.86, z + dir.z * 2.0);
    water.ribbon(arc(from, to, 6), side, 0.3, 0.42);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2, dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), side = new THREE.Vector3(-dir.z, 0, dir.x);
    const from = new THREE.Vector3(x + dir.x * 0.5, y + 3.9, z + dir.z * 0.5), to = new THREE.Vector3(x + dir.x * 0.95, y + 2.96, z + dir.z * 0.95);
    water.ribbon(arc(from, to, 4, 0.06), side, 0.2, 0.3);
  }
  col.cylinder(x, z, y, y + 1.06, 2.9, 'fountain basin', 12);
  col.cylinder(x, z, y, y + 2.3, 0.75, 'fountain pedestal', 8);
  col.cylinder(x, z, y + 2.3, y + 3.05, 1.4, 'fountain bowl', 8);
}
