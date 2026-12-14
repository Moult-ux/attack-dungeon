#!/usr/bin/env node
/**
 * Builds public/assets/characters/hero.glb from a raw KayKit "Adventurers" character (CC0, Kay Lousberg).
 *
 *   node tools/build-hero.mjs [--src <dir with the raw .glb>] [--name Mage] [--out <file>] [--all-clips]
 *
 * `hero.glb` is the Mage (src/player/heroes/mage) and the skeleton + clips other heroes may reuse
 * (src/player/heroes/shared/adventurer-rig.ts). Another hero that wants another KayKit body builds its own file:
 *   node tools/build-hero.mjs --name Rogue --out public/assets/characters/<key>.glb
 *
 * What it does (no compression extensions: the game ships no WASM decoders):
 *   - drops weapons / shields and every other attachment not listed in KEEP_ATTACHMENTS,
 *   - merges the six skinned body parts and the kept rigid attachments (hood, cape…) into ONE skinned
 *     primitive (one draw call, plus one in the shadow pass), rigid parts being bound 100 % to their parent bone,
 *   - shrinks the skin to the bones that actually deform the mesh (the IK / control bones go away),
 *   - keeps only the clips listed in CLIPS (renamed), drops scale tracks, constant translation tracks and
 *     tracks of removed bones, removes redundant keyframes.
 */
import { NodeIO } from '@gltf-transform/core';
import { prune, dedup, resample } from '@gltf-transform/functions';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i < 0 ? def : (argv[i + 1] === undefined || argv[i + 1].startsWith('--') ? true : argv[i + 1]); };

// Raw assets are not committed: <repo>/assets-src when present, else the main checkout (git worktrees do not have them).
const REL_SRC = 'assets-src/adventurers/Characters/gltf';
const SRC_DIR = opt('src', process.env.HERO_SRC ?? (existsSync(resolve(root, REL_SRC)) ? resolve(root, REL_SRC) : resolve('/home/user/cite-perchee', REL_SRC)));
const NAME = opt('name', 'Mage');
const OUT = resolve(root, opt('out', 'public/assets/characters/hero.glb'));
const ALL_CLIPS = !!opt('all-clips', false);

/** source clip -> runtime clip name */
const CLIPS = {
  Idle: 'idle',
  Walking_A: 'walk',
  Running_A: 'run',
  Jump_Start: 'jumpStart',
  Jump_Idle: 'fall',
  Jump_Land: 'land',
  Cheer: 'cheer',
  // Arms straight out: the runtime builds the glide pose from it (arms) + 'fall' (everything else).
  'T-Pose': 'tpose',
};
/** Rigid attachments (node names) that stay on the character. Everything else hanging off a bone is removed. */
/** Hat brim: radii beyond `crown` (model units, hat space) keep only this fraction of their overhang. null = untouched. */
const HAT_BRIM = { crown: 0.58, keep: 0.42 };
const KEEP_ATTACHMENTS = /(_Helmet|_Hat|_Cape|_Hood|Mage_Hat|Barbarian_Hat|_Cowl)$/i;

const io = new NodeIO();
const doc = await io.read(resolve(SRC_DIR, `${NAME}.glb`));
const R = doc.getRoot();
const skin = R.listSkins()[0];
if (!skin) throw new Error('no skin in source');
const joints = skin.listJoints();
const jointIndex = new Map(joints.map((j, i) => [j, i]));

// ---------------------------------------------------------------- collect geometry
const skinnedNodes = [];
const rigidNodes = [];
const dropped = [];
for (const scene of R.listScenes()) scene.traverse((n) => {
  if (!n.getMesh()) return;
  if (n.getSkin()) skinnedNodes.push(n);
  else if (KEEP_ATTACHMENTS.test(n.getName())) rigidNodes.push(n);
  else dropped.push(n);
});
console.log('skinned:', skinnedNodes.map((n) => n.getName()).join(', '));
console.log('rigid kept:', rigidNodes.map((n) => n.getName()).join(', ') || '-');
console.log('dropped:', dropped.map((n) => n.getName()).join(', ') || '-');

const P = [], N = [], UV = [], J = [], W = [], I = [];
let base = 0;
const material = skinnedNodes[0].getMesh().listPrimitives()[0].getMaterial();

function mulPoint(m, v, w) {
  const [x, y, z] = v;
  return [m[0] * x + m[4] * y + m[8] * z + m[12] * w, m[1] * x + m[5] * y + m[9] * z + m[13] * w, m[2] * x + m[6] * y + m[10] * z + m[14] * w];
}
const isIdentity = (m) => m.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-5);

function append(node, rigidJoint) {
  const world = node.getWorldMatrix();
  for (const prim of node.getMesh().listPrimitives()) {
    const pos = prim.getAttribute('POSITION'), nor = prim.getAttribute('NORMAL'), uv = prim.getAttribute('TEXCOORD_0');
    const jo = prim.getAttribute('JOINTS_0'), we = prim.getAttribute('WEIGHTS_0');
    const count = pos.getCount();
    if (rigidJoint === undefined && !isIdentity(world)) throw new Error(`skinned mesh node ${node.getName()} is not at identity`);
    for (let i = 0; i < count; i++) {
      let p = pos.getElement(i, []), n = nor ? nor.getElement(i, []) : [0, 1, 0];
      if (rigidJoint !== undefined && HAT_BRIM && /_Hat$/i.test(node.getName())) {
        // The Mage's brim is wider than the whole character: seen from the chase camera the hero was a walking hat.
        // Pull in everything beyond the crown radius (the crown itself must still fit the head).
        const r = Math.hypot(p[0], p[2]);
        if (r > HAT_BRIM.crown) { const k = (HAT_BRIM.crown + (r - HAT_BRIM.crown) * HAT_BRIM.keep) / r; p[0] *= k; p[2] *= k; }
      }
      if (rigidJoint !== undefined) {
        p = mulPoint(world, p, 1);
        n = mulPoint(world, n, 0);
        const l = Math.hypot(...n) || 1; n = n.map((v) => v / l);
        J.push(rigidJoint, 0, 0, 0); W.push(1, 0, 0, 0);
      } else {
        const j = jo.getElement(i, []), w = we.getElement(i, []);
        const s = w[0] + w[1] + w[2] + w[3] || 1;
        for (let k = 0; k < 4; k++) { w[k] /= s; if (w[k] === 0) j[k] = 0; }
        J.push(...j); W.push(...w);
      }
      P.push(...p); N.push(...n); UV.push(...(uv ? uv.getElement(i, []) : [0, 0]));
    }
    const idx = prim.getIndices();
    if (idx) for (let i = 0; i < idx.getCount(); i++) I.push(base + idx.getScalar(i));
    else for (let i = 0; i < count; i++) I.push(base + i);
    base += count;
  }
}
for (const n of skinnedNodes) append(n);
for (const n of rigidNodes) {
  let b = n.getParentNode();
  while (b && !jointIndex.has(b)) b = b.getParentNode();
  if (!b) throw new Error(`attachment ${n.getName()} has no bone parent`);
  append(n, jointIndex.get(b));
}

// ---------------------------------------------------------------- shrink the skin to deforming bones
const used = new Set();
for (let i = 0; i < W.length; i++) if (W[i] > 0) used.add(J[i]);
for (const j of [...used]) { let n = joints[j].getParentNode(); while (n && jointIndex.has(n)) { used.add(jointIndex.get(n)); n = n.getParentNode(); } }
const keptJoints = joints.filter((_, i) => used.has(i));
const remap = new Map(); keptJoints.forEach((j, i) => remap.set(jointIndex.get(j), i));
for (let i = 0; i < J.length; i++) J[i] = W[i] > 0 ? remap.get(J[i]) : 0;
const oldIbm = skin.getInverseBindMatrices();
const ibm = new Float32Array(keptJoints.length * 16);
keptJoints.forEach((j, i) => ibm.set(oldIbm.getElement(jointIndex.get(j), []), i * 16));
console.log(`joints: ${joints.length} -> ${keptJoints.length}`);

// ---------------------------------------------------------------- rebuild: one mesh, one skin
const buffer = R.listBuffers()[0];
const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
const prim = doc.createPrimitive()
  .setAttribute('POSITION', acc('VEC3', new Float32Array(P)))
  .setAttribute('NORMAL', acc('VEC3', new Float32Array(N)))
  .setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(UV)))
  .setAttribute('JOINTS_0', acc('VEC4', new Uint8Array(J)))
  .setAttribute('WEIGHTS_0', acc('VEC4', new Float32Array(W)))
  .setIndices(acc('SCALAR', base > 65535 ? new Uint32Array(I) : new Uint16Array(I)))
  .setMaterial(material);
material.setName('hero').setRoughnessFactor(0.8).setMetallicFactor(0);

const rig = skinnedNodes[0].getParentNode();
for (const n of [...skinnedNodes, ...rigidNodes, ...dropped]) { n.getMesh().dispose(); n.dispose(); }
const newSkin = doc.createSkin('hero').setInverseBindMatrices(acc('MAT4', ibm));
for (const j of keptJoints) newSkin.addJoint(j);
newSkin.setSkeleton(skin.getSkeleton() ?? keptJoints[0]);
skin.dispose();
const heroNode = doc.createNode('hero').setMesh(doc.createMesh('hero').addPrimitive(prim)).setSkin(newSkin);
(rig ?? R.listScenes()[0]).addChild(heroNode);

// ---------------------------------------------------------------- animations
const keptSet = new Set(keptJoints);
let nCh = 0, nKept = 0;
for (const anim of R.listAnimations()) {
  const name = anim.getName();
  if (!ALL_CLIPS && !(name in CLIPS)) {
    for (const c of anim.listChannels()) c.dispose();
    for (const s of anim.listSamplers()) s.dispose();
    anim.dispose();
    continue;
  }
  if (!ALL_CLIPS) anim.setName(CLIPS[name]);
  for (const ch of anim.listChannels()) {
    nCh++;
    const node = ch.getTargetNode(), path = ch.getTargetPath(), s = ch.getSampler();
    let drop = !node || !keptSet.has(node) || path === 'scale';
    if (!drop && path === 'translation') {
      const out = s.getOutput(), rest = node.getTranslation();
      let constant = true;
      for (let i = 0; i < out.getCount() && constant; i++) { const e = out.getElement(i, []); if (Math.hypot(e[0] - rest[0], e[1] - rest[1], e[2] - rest[2]) > 2e-4) constant = false; }
      drop = constant;
    }
    if (drop) ch.dispose(); else nKept++;
  }
  for (const s of anim.listSamplers()) if (s.listParents().every((p) => p === anim)) s.dispose();
}
console.log(`animation channels: ${nCh} -> ${nKept}`);
// IK / control bones that no longer drive anything.
for (const j of joints) if (!keptSet.has(j)) j.dispose();

await doc.transform(resample({ tolerance: 1e-4 }), dedup(), prune({ keepLeaves: false }));

// Report
let minY = Infinity, maxY = -Infinity;
for (let i = 1; i < P.length; i += 3) { minY = Math.min(minY, P[i]); maxY = Math.max(maxY, P[i]); }
console.log(`vertices ${base}, triangles ${I.length / 3}, rest height ${(maxY - minY).toFixed(3)} (y ${minY.toFixed(3)}..${maxY.toFixed(3)})`);
console.log('clips:', ALL_CLIPS ? `${R.listAnimations().length} (all)` : R.listAnimations().map((a) => a.getName()).join(', '));
console.log('extensions:', R.listExtensionsUsed().map((e) => e.extensionName).join(', ') || 'none');
mkdirSync(dirname(OUT), { recursive: true });
await io.write(OUT, doc);
console.log(`wrote ${OUT} (${(statSync(OUT).size / 1024).toFixed(0)} kB)`);
