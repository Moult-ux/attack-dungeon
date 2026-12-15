#!/usr/bin/env node
/**
 * Asset pipeline of « La Nuit des Zombies »: the weapons. Output: public/assets/zombies.glb (committed).
 *
 * Reads five models of the raw KayKit "Adventurers" pack (CC0, Kay Lousberg) and packs them into ONE binary glTF:
 *   - one named root node per model, geometry flattened into a single primitive, left as authored: the grip at the
 *     origin, the blade (or the staff's head) along +Y, the crossbow's front along +Z (the frame of KayKit's
 *     `handslot` bones — src/player/weapon.ts mounts them in the hero's hand that way);
 *       epee      ← sword_1handed      hache  ← axe_2handed      arbalete ← crossbow_1handed
 *       baton     ← staff              carreau (the crossbow bolt) ← arrow
 *   - the four palette textures of the pack (knight / barbarian / rogue / mage, 1024² each) are reduced to 512² and
 *     packed into ONE shared 1024² atlas (2 × 2), UVs remapped: one material, one texture for every weapon;
 *   - no compression extension of any kind (no decoder / WASM needed): plain float attributes, u16 indices.
 *
 *   node tools/build-zombies.mjs [--src <adventurers pack root>]
 */
import { Document, NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const argOf = (n, d) => { const i = argv.indexOf(`--${n}`); return i < 0 ? d : argv[i + 1]; };
const SRC_CANDIDATES = [argOf('src', ''), join(root, 'assets-src/adventurers'), '/home/user/cite-perchee/assets-src/adventurers'].filter(Boolean);
const SRC = SRC_CANDIDATES.find((p) => existsSync(join(p, 'Assets/gltf')));
if (!SRC) { console.error('Raw pack not found. Looked in:\n  ' + SRC_CANDIDATES.join('\n  ')); process.exit(1); }
const GLTF = join(SRC, 'Assets/gltf');
const OUT = join(root, 'public/assets/zombies.glb');

/** Atlas quadrant of each source texture: [column, row] in image space (row 0 = top). */
const QUAD = { knight_texture: [0, 0], barbarian_texture: [1, 0], rogue_texture: [0, 1], mage_texture: [1, 1] };
const MODELS = [
  { name: 'epee', file: 'sword_1handed' },
  { name: 'hache', file: 'axe_2handed' },
  { name: 'arbalete', file: 'crossbow_1handed' },
  { name: 'baton', file: 'staff' },
  { name: 'carreau', file: 'arrow' },
];

// ------------------------------------------------------------------ atlas
const tiles = await Promise.all(Object.entries(QUAD).map(async ([tex, [cx, cy]]) => ({
  input: await sharp(join(GLTF, `${tex}.png`)).resize(512, 512, { kernel: 'lanczos3' }).png().toBuffer(),
  left: cx * 512, top: cy * 512,
})));
const atlasPng = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: { r: 128, g: 128, b: 128 } } })
  .composite(tiles).png({ palette: true, colors: 256, dither: 0 }).toBuffer();

// ------------------------------------------------------------------ models
const io = new NodeIO();
const doc = new Document();
doc.createBuffer('zombies');
const tex = doc.createTexture('atlas').setImage(atlasPng).setMimeType('image/png');
const mat = doc.createMaterial('armes').setBaseColorTexture(tex).setRoughnessFactor(0.7).setMetallicFactor(0);
// Linear, no mipmaps: the swatches are large, and mip levels would bleed across the four quadrants.
mat.getBaseColorTextureInfo().setMagFilter(9729).setMinFilter(9729).setWrapS(33071).setWrapT(33071);
const scene = doc.createScene('zombies');

let totalTris = 0;
const report = [];
for (const m of MODELS) {
  const src = await io.read(join(GLTF, `${m.file}.gltf`));
  const pos = [], nor = [], uv = [], idx = [];
  for (const node of src.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const M = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const texName = prim.getMaterial()?.getBaseColorTexture()?.getName() || prim.getMaterial()?.getName();
      const q = QUAD[texName];
      if (!q) throw new Error(`${m.file}: unknown texture ${texName}`);
      const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), U = prim.getAttribute('TEXCOORD_0'), I = prim.getIndices();
      const base = pos.length / 3, e = [];
      for (let i = 0; i < P.getCount(); i++) {
        P.getElement(i, e);
        pos.push(M[0] * e[0] + M[4] * e[1] + M[8] * e[2] + M[12], M[1] * e[0] + M[5] * e[1] + M[9] * e[2] + M[13], M[2] * e[0] + M[6] * e[1] + M[10] * e[2] + M[14]);
        N.getElement(i, e);
        const nx = M[0] * e[0] + M[4] * e[1] + M[8] * e[2], ny = M[1] * e[0] + M[5] * e[1] + M[9] * e[2], nz = M[2] * e[0] + M[6] * e[1] + M[10] * e[2];
        const l = Math.hypot(nx, ny, nz) || 1;
        nor.push(nx / l, ny / l, nz / l);
        U.getElement(i, e);
        // keep the sample inside its quadrant (half a source texel of margin)
        const u = Math.min(Math.max(e[0], 0.001), 0.999), v = Math.min(Math.max(e[1], 0.001), 0.999);
        uv.push((u + q[0]) / 2, (v + q[1]) / 2);
      }
      if (I) for (let i = 0; i < I.getCount(); i++) idx.push(base + I.getScalar(i));
      else for (let i = 0; i < P.getCount(); i++) idx.push(base + i);
    }
  }
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pos[i + k]); max[k] = Math.max(max[k], pos[i + k]); }
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nor)))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uv)))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(idx)))
    .setMaterial(mat);
  scene.addChild(doc.createNode(m.name).setMesh(doc.createMesh(m.name).addPrimitive(prim)));
  totalTris += idx.length / 3;
  report.push(`${m.name.padEnd(9)} ← ${m.file.padEnd(17)} ${String(idx.length / 3).padStart(4)} tris  min ${min.map((v) => v.toFixed(2)).join(',')}  max ${max.map((v) => v.toFixed(2)).join(',')}`);
}

mkdirSync(dirname(OUT), { recursive: true });
await io.write(OUT, doc);
console.log(report.join('\n'));
console.log(`zombies.glb: ${MODELS.length} models, ${totalTris} triangles, atlas ${(atlasPng.length / 1024).toFixed(0)} KiB, file ${(statSync(OUT).size / 1024).toFixed(0)} KiB → ${OUT}`);
