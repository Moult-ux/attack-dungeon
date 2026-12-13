/**
 * Everything that waves: pole flags, hanging banners, bunting. One merged geometry per island, animated entirely in
 * the vertex shader (materials.ts → createClothMaterial). See the `cloth` attribute layout there.
 */
import * as THREE from 'three/webgpu';

const _c = new THREE.Color();
const _v = new THREE.Vector3();

export class ClothBuilder {
  private pos: number[] = [];
  private col: number[] = [];
  private cloth: number[] = [];
  private idx: number[] = [];
  private n = 0;
  private xf: THREE.Matrix4 | null = null;

  get empty() { return this.idx.length === 0; }

  /** Everything added inside `fn` is transformed by `m`. */
  with(m: THREE.Matrix4, fn: () => void): this { const p = this.xf; this.xf = p ? p.clone().multiply(m) : m; fn(); this.xf = p; return this; }

  private vert(x: number, y: number, z: number, c: THREE.Color, along: number, w: number, phase: number, kind: number): number {
    _v.set(x, y, z); if (this.xf) _v.applyMatrix4(this.xf);
    this.pos.push(_v.x, _v.y, _v.z); this.col.push(c.r, c.g, c.b); this.cloth.push(along, w, phase, kind);
    return this.pos.length / 3 - 1;
  }

  /**
   * Flag flying from a pole: attached along a vertical edge at (x, y..y+height, z), streams `length` metres downwind.
   * `tail`: 0 = rectangle, >0 = swallow-tail notch depth (fraction of the length), <0 = pennant tapering to a point.
   * `stripe`: a crisp horizontal band of a second colour.
   */
  poleFlag(x: number, y: number, z: number, length: number, height: number, color: THREE.ColorRepresentation, o: { tail?: number; stripe?: THREE.ColorRepresentation; nx?: number } = {}): this {
    const nx = o.nx ?? 7, tail = o.tail ?? 0;
    const phase = (this.n++ * 2.399) % 6.283;
    const main = new THREE.Color(color), band = new THREE.Color(o.stripe ?? color);
    // bands have their own vertices so colours do not bleed into each other
    const bands: [number, number, THREE.Color][] = o.stripe !== undefined ? [[0, 0.34, main], [0.34, 0.5, band], [0.5, 0.66, band], [0.66, 1, main]] : [[0, 0.5, main], [0.5, 1, main]];
    for (const [v0, v1, c] of bands) {
      const base = this.pos.length / 3;
      for (let i = 0; i <= nx; i++) {
        const u = i / nx;
        for (const v of [v0, v1]) {
          const vv = tail < 0 ? 0.5 + (v - 0.5) * (1 - u * 0.9) : v;
          let along = u * length;
          if (tail > 0 && i === nx) along -= tail * length * (1 - Math.abs(v - 0.5) * 2);
          const shade = 0.78 + 0.22 * v - 0.1 * u;
          _c.copy(c).multiplyScalar(shade);
          this.vert(x, y + vv * height, z, _c, along, u * (0.55 + 0.45 * u) * Math.min(1.3, length * 0.45), phase, 1);
        }
      }
      for (let i = 0; i < nx; i++) { const a = base + i * 2, b = a + 2; this.idx.push(a, b, a + 1, b, b + 1, a + 1); }
    }
    return this;
  }

  /**
   * Banner hanging from a horizontal bar: top edge centred at (x, y, z), `width` along the direction `yaw`
   * (the cloth plane faces yaw + 90°), hanging `height` down, swallow-tail bottom, optional coloured borders.
   */
  banner(x: number, y: number, z: number, yaw: number, width: number, height: number, color: THREE.ColorRepresentation, trim?: THREE.ColorRepresentation): this {
    const ny = 6;
    const phase = (this.n++ * 2.399) % 6.283;
    const main = new THREE.Color(color), edge = new THREE.Color(trim ?? color);
    const dx = Math.cos(yaw), dz = -Math.sin(yaw);
    const cols: [number, number, THREE.Color][] = trim !== undefined ? [[-0.5, -0.36, edge], [-0.36, 0, main], [0, 0.36, main], [0.36, 0.5, edge]] : [[-0.5, 0, main], [0, 0.5, main]];
    for (const [u0, u1, c] of cols) {
      const base = this.pos.length / 3;
      for (let j = 0; j <= ny; j++) {
        const v = j / ny;
        for (const u of [u0, u1]) {
          const drop = j === ny ? height * (1 - 0.18 * (1 - Math.abs(u) * 2)) : height * v;
          _c.copy(c).multiplyScalar(1 - 0.2 * v);
          this.vert(x + dx * u * width, y - drop, z + dz * u * width, _c, 0, v * v * height * 0.5, phase, 0);
        }
      }
      for (let j = 0; j < ny; j++) { const a = base + j * 2, b = a + 2; this.idx.push(a, a + 1, b, b, a + 1, b + 1); }
    }
    return this;
  }

  /**
   * String of pennants between two points with a sag. Returns the rope points (for the caller to add a static rope).
   */
  bunting(a: THREE.Vector3, b: THREE.Vector3, sag: number, colors: readonly THREE.ColorRepresentation[], spacing = 0.85, size = 0.62): THREE.Vector3[] {
    const len = a.distanceTo(b);
    const count = Math.max(2, Math.round(len / spacing));
    const pts: THREE.Vector3[] = [];
    const at = (t: number) => new THREE.Vector3().lerpVectors(a, b, t).setY(a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t));
    for (let i = 0; i <= count; i++) pts.push(at(i / count));
    const dir = new THREE.Vector3().subVectors(b, a).setY(0).normalize();
    const hw = spacing * 0.36;
    for (let i = 0; i < count; i++) {
      const p = at((i + 0.5) / count);
      const phase = (this.n++ * 2.399) % 6.283;
      _c.set(colors[i % colors.length]);
      const top = new THREE.Color(_c.r, _c.g, _c.b), tip = new THREE.Color(_c.r * 0.8, _c.g * 0.8, _c.b * 0.8), midc = new THREE.Color(_c.r * 0.9, _c.g * 0.9, _c.b * 0.9);
      const v0 = this.vert(p.x - dir.x * hw, p.y, p.z - dir.z * hw, top, 0, 0, phase, 0);
      const v1 = this.vert(p.x + dir.x * hw, p.y, p.z + dir.z * hw, top, 0, 0, phase, 0);
      const v2 = this.vert(p.x - dir.x * hw * 0.5, p.y - size * 0.5, p.z - dir.z * hw * 0.5, midc, 0, size * 0.45, phase, 0);
      const v3 = this.vert(p.x + dir.x * hw * 0.5, p.y - size * 0.5, p.z + dir.z * hw * 0.5, midc, 0, size * 0.45, phase, 0);
      const v4 = this.vert(p.x, p.y - size, p.z, tip, 0, size * 1.1, phase, 0);
      this.idx.push(v0, v2, v1, v1, v2, v3, v2, v4, v3);
    }
    return pts;
  }

  build(material: THREE.Material): THREE.Mesh | null {
    if (this.empty) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('cloth', new THREE.Float32BufferAttribute(this.cloth, 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    g.boundingSphere!.radius += 6; // pole flags are baked on their pole and stream out in the shader
    const mesh = new THREE.Mesh(g, material);
    mesh.name = 'city-cloth';
    mesh.castShadow = false; mesh.receiveShadow = true;
    return mesh;
  }
}
