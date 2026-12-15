#!/usr/bin/env node
/**
 * Asset pipeline for the city kit. Run with `npm run assets`; the output (public/assets/kit.glb) is committed.
 *
 * Reads the models we use from the raw KayKit "Medieval Hexagon" pack (CC0, Kay Lousberg) and packs them into
 * ONE binary glTF:
 *   - one named root node per model ("home_A", "tavern", "barrel"…), geometry flattened into a single primitive;
 *   - moving sub-parts become their own root node whose translation is the pivot inside the parent model
 *     ("windmill_fan", "watermill_wheel");
 *   - the shared 1024² gradient atlas embedded once, one material;
 *   - COLOR_0: rgb = baked per-vertex ambient occlusion (ray-cast here, free at runtime), a = window-pane mask;
 *   - no compression extension of any kind (no decoder / WASM needed): plain float attributes, u16 indices.
 *
 * Only the BLUE variant of each building is packed: the team colours differ only by a U shift of the roof swatch
 * (atlas column 0 of the bottom row → +1/8 per colour), which src/city/kit.ts applies at runtime.
 *
 *   node tools/build-assets.mjs [--src <pack root>] [--verbose]
 */
import { Document, NodeIO } from '@gltf-transform/core';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const argOf = (n, d) => { const i = argv.indexOf(`--${n}`); return i < 0 ? d : argv[i + 1]; };
const verbose = argv.includes('--verbose');
const SRC_CANDIDATES = [argOf('src', ''), join(root, 'assets-src/medieval-hexagon'), '/home/user/cite-perchee/assets-src/medieval-hexagon'].filter(Boolean);
const SRC = SRC_CANDIDATES.find((p) => existsSync(join(p, 'Assets/gltf')));
if (!SRC) { console.error('Raw pack not found. Looked in:\n  ' + SRC_CANDIDATES.join('\n  ')); process.exit(1); }
const GLTF = join(SRC, 'Assets/gltf');
const OUT = join(root, 'public/assets/kit.glb');

/**
 * What goes in the kit. `split`: child node names (regex) exported as separate pivoted parts, `drop`: nodes removed,
 * `ground: false`: no ground plane in the AO bake (things that are stacked / carried / floating),
 * `windows`: detect window panes (buildings only).
 */
const B = (n, o = {}) => ({ name: n, file: `buildings/blue/building_${n}_blue.gltf`, windows: true, ...o });
const N = (n, o = {}) => ({ name: n.replace(/^building_/, ''), file: `buildings/neutral/${n}.gltf`, ...o });
const P = (n, o = {}) => ({ name: n, file: `decoration/props/${n}.gltf`, ...o });
const D = (n, o = {}) => ({ name: n, file: `decoration/nature/${n}.gltf`, ...o });
const MODELS = [
  B('home_A'), B('home_B'), B('tavern'), B('church'), B('blacksmith'), B('market'), B('well'),
  B('tower_B', { name: 'tower_base', split: [[/top/, 'tower_top']] }),
  B('windmill', { split: [[/top_fan/, 'windmill_fan']] }),
  N('building_grain'), N('fence_stone_straight'), N('fence_wood_straight'),
  // « La Nuit des Zombies »: ruins, old walls and gates for the haunted hamlet
  N('building_destroyed'), N('wall_straight'), N('wall_corner_A_outside'), N('fence_wood_straight_gate'),
  P('bucket_empty'), P('crate_long_empty'), D('tree_single_B_cut'), D('rock_single_A'), D('rock_single_D'),
  P('barrel'), P('bucket_water'), P('crate_A_big'), P('crate_A_small'), P('crate_B_big'), P('crate_B_small'),
  P('crate_long_A'), P('crate_long_B'), P('crate_long_C'), P('crate_open'), P('ladder', { ground: false }), P('pallet'),
  P('resource_lumber'), P('resource_stone'), P('sack'), P('target'), P('tent'), P('weaponrack'), P('wheelbarrow'),
  D('tree_single_A'), D('tree_single_B'), D('tree_single_A_cut'),
  D('rock_single_B'), D('rock_single_C'), D('rock_single_E'),
  D('waterlily_A', { ground: false }), D('waterlily_B', { ground: false }), D('waterplant_A', { ground: false }), D('waterplant_B', { ground: false }), D('waterplant_C', { ground: false }),
];

// ------------------------------------------------------------------ helpers
const io = new NodeIO();

/** Flatten a node subtree into raw arrays, in the space given by `toLocal` (a Matrix4 applied after world). */
function collect(nodes, toLocal) {
  const pos = [], nor = [], uv = [], idx = [];
  const v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3(), m = new THREE.Matrix4();
  for (const { node, world } of nodes) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    m.multiplyMatrices(toLocal, world); nm.getNormalMatrix(m);
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute('POSITION'), Nn = prim.getAttribute('NORMAL'), U = prim.getAttribute('TEXCOORD_0'), I = prim.getIndices();
      const base = pos.length / 3, e = [];
      for (let i = 0; i < P.getCount(); i++) {
        P.getElement(i, e); v.set(e[0], e[1], e[2]).applyMatrix4(m); pos.push(v.x, v.y, v.z);
        Nn.getElement(i, e); n.set(e[0], e[1], e[2]).applyMatrix3(nm).normalize(); nor.push(n.x, n.y, n.z);
        U.getElement(i, e); uv.push(e[0], e[1]);
      }
      if (I) for (let i = 0; i < I.getCount(); i++) idx.push(base + I.getScalar(i));
      else for (let i = 0; i < P.getCount(); i++) idx.push(base + i);
    }
  }
  return { pos, nor, uv, idx };
}

/** Deterministic cosine-weighted hemisphere directions (z up). */
const AO_RAYS = 48;
const HEMI = (() => {
  const out = [];
  for (let i = 0; i < AO_RAYS; i++) {
    const u = (i + 0.5) / AO_RAYS, t = i * 2.399963229728653; // golden angle
    const r = Math.sqrt(u), z = Math.sqrt(1 - u);
    out.push(new THREE.Vector3(r * Math.cos(t), r * Math.sin(t), z));
  }
  return out;
})();

/**
 * Per-vertex ambient occlusion: rays over the hemisphere around the normal against the model itself (+ the ground
 * plane y = 0 for things that stand on it). Returns Float32Array in 0..1 (1 = open).
 */
function bakeAO(g, opts) {
  const size = Math.max(g.size[0], g.size[1], g.size[2]);
  const maxDist = Math.min(0.45, Math.max(0.12, size * 0.6)); // model units (miniature scale: a house ≈ 1)
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
  geo.setIndex(g.idx);
  const bvh = new MeshBVH(geo);
  const count = g.pos.length / 3, ao = new Float32Array(count);
  const ray = new THREE.Ray(), nrm = new THREE.Vector3(), tA = new THREE.Vector3(), tB = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    nrm.set(g.nor[i * 3], g.nor[i * 3 + 1], g.nor[i * 3 + 2]);
    // tangent frame
    (Math.abs(nrm.y) < 0.9 ? tA.set(0, 1, 0) : tA.set(1, 0, 0)).cross(nrm).normalize(); tB.crossVectors(nrm, tA);
    ray.origin.set(g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]).addScaledVector(nrm, 0.004);
    let occ = 0;
    for (const h of HEMI) {
      d.set(0, 0, 0).addScaledVector(tA, h.x).addScaledVector(tB, h.y).addScaledVector(nrm, h.z);
      ray.direction.copy(d);
      let dist = Infinity;
      const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, maxDist);
      if (hit) dist = hit.distance;
      if (opts.ground && d.y < -1e-3) { const t = -ray.origin.y / d.y; if (t >= 0 && t < dist) dist = t; }
      if (dist < maxDist) { const k = 1 - dist / maxDist; occ += k * k * (3 - 2 * k) * 0.35 + 0.65 * k; }
    }
    ao[i] = 1 - occ / HEMI.length;
  }
  return ao;
}

/**
 * Window panes: the kit paints them with the dark-glass swatch (atlas column 3, top row — towers) or the pale grey
 * swatch of column 6, second row (houses). The dark swatch also lines chimney flues and other holes, so a connected
 * patch only counts as a window when it is purely vertical.
 * Returns a 0/1 flag per vertex.
 */
function windowMask(g) {
  const count = g.pos.length / 3, tris = g.idx.length / 3;
  const isGlass = (i) => {
    const sx = Math.floor(g.uv[i * 2] * 8), v = g.uv[i * 2 + 1];
    return (sx === 3 && v < 0.25) || (sx === 6 && v >= 0.25 && v < 0.5);
  };
  const key = (i) => `${Math.round(g.pos[i * 3] * 2000)},${Math.round(g.pos[i * 3 + 1] * 2000)},${Math.round(g.pos[i * 3 + 2] * 2000)}`;
  const parent = new Map();
  const find = (k) => { let r = k; while (parent.get(r) !== r) r = parent.get(r); let c = k; while (parent.get(c) !== r) { const n = parent.get(c); parent.set(c, r); c = n; } return r; };
  const glassTris = [];
  for (let t = 0; t < tris; t++) {
    const a = g.idx[t * 3], b = g.idx[t * 3 + 1], c = g.idx[t * 3 + 2];
    if (!(isGlass(a) && isGlass(b) && isGlass(c))) continue;
    glassTris.push(t);
    const ks = [key(a), key(b), key(c)];
    for (const k of ks) if (!parent.has(k)) parent.set(k, k);
    parent.set(find(ks[1]), find(ks[0])); parent.set(find(ks[2]), find(ks[0]));
  }
  const bad = new Set();
  for (const t of glassTris) {
    const a = g.idx[t * 3];
    const ny = Math.abs(g.nor[a * 3 + 1]);
    if (ny > 0.5) bad.add(find(key(a)));
  }
  const mask = new Uint8Array(count);
  for (const t of glassTris) {
    const a = g.idx[t * 3];
    if (bad.has(find(key(a)))) continue;
    for (let k = 0; k < 3; k++) mask[g.idx[t * 3 + k]] = 1;
  }
  return mask;
}

// ------------------------------------------------------------------ build
const doc = new Document();
doc.createBuffer('kit');
const atlasPng = readFileSync(join(GLTF, 'buildings/blue/hexagons_medieval.png'));
const tex = doc.createTexture('atlas').setImage(atlasPng).setMimeType('image/png');
const mat = doc.createMaterial('kit').setBaseColorTexture(tex).setRoughnessFactor(0.85).setMetallicFactor(0);
mat.getBaseColorTextureInfo().setMagFilter(9729).setMinFilter(9729).setWrapS(33071).setWrapT(33071);
const scene = doc.createScene('kit');

let totalTris = 0, totalVerts = 0;
const report = [];
function addPart(name, g, pivot, opts) {
  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < g.pos.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], g.pos[i + k]); max[k] = Math.max(max[k], g.pos[i + k]); }
  g.size = max.map((v, i) => v - min[i]);
  const ao = bakeAO(g, opts);
  const pane = opts.windows ? windowMask(g) : new Uint8Array(g.pos.length / 3);
  const count = g.pos.length / 3;
  const col = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    // rgb = AO with a floor so buried vertices never go black; alpha = 1 on window panes (they light up at dusk)
    const a = Math.round(255 * (0.22 + 0.78 * ao[i]));
    col[i * 4] = col[i * 4 + 1] = col[i * 4 + 2] = a; col[i * 4 + 3] = pane[i] ? 255 : 0;
  }
  if (count > 65535) throw new Error(`${name}: ${count} vertices do not fit u16 indices`);
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(g.pos)))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(g.nor)))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(g.uv)))
    .setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setNormalized(true).setArray(col))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(g.idx)))
    .setMaterial(mat);
  const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)).setTranslation(pivot);
  scene.addChild(node);
  totalTris += g.idx.length / 3; totalVerts += count;
  report.push(`${name.padEnd(22)} ${String(g.idx.length / 3).padStart(5)} tris  size ${g.size.map((v) => v.toFixed(2)).join(' × ')}  min ${min.map((v) => v.toFixed(2)).join(',')}`);
}

for (const model of MODELS) {
  const src = await io.read(join(GLTF, model.file));
  const all = [];
  const walk = (node, parentWorld) => {
    const world = new THREE.Matrix4().fromArray(node.getMatrix()).premultiply(parentWorld);
    all.push({ node, world });
    node.listChildren().forEach((c) => walk(c, world));
  };
  src.getRoot().listScenes()[0].listChildren().forEach((c) => walk(c, new THREE.Matrix4()));
  const taken = new Set();
  const subtree = (entry) => { const out = []; const rec = (n) => { out.push(all.find((e) => e.node === n)); n.listChildren().forEach(rec); }; rec(entry.node); return out; };
  for (const [re, partName] of model.split ?? []) {
    const entry = all.find((e) => re.test(e.node.getName()));
    if (!entry) throw new Error(`${model.file}: no node matching ${re}`);
    const nodes = subtree(entry); nodes.forEach((e) => taken.add(e));
    const pivot = new THREE.Vector3().setFromMatrixPosition(entry.world);
    const toLocal = new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z);
    addPart(partName, collect(nodes, toLocal), pivot.toArray(), { ground: false, windows: model.windows });
  }
  const rest = all.filter((e) => !taken.has(e));
  addPart(model.name, collect(rest, new THREE.Matrix4()), [0, 0, 0], { ground: model.ground !== false, windows: model.windows });
}

mkdirSync(dirname(OUT), { recursive: true });
await io.write(OUT, doc);
if (verbose) console.log(report.join('\n'));
console.log(`kit.glb: ${MODELS.length} models, ${scene.listChildren().length} parts, ${totalTris} triangles, ${totalVerts} vertices, ${(statSync(OUT).size / 1024).toFixed(0)} KiB → ${OUT}`);
