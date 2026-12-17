#!/usr/bin/env node
// After `VITE_PACK_GLB=1 vite build --outDir dist-artifact`: replace every .glb by a .glb.json wrapper
// ({ "glb": base64 }) for hosts that do not serve .glb files. See src/core/assets.ts.
import { readdirSync, readFileSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist-artifact');
const walk = (dir) => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
// The installable app's icons are for the plain build only (tools/vite-pwa.mjs): the artifact cannot be installed.
rmSync(join(out, 'icons'), { recursive: true, force: true });
let total = 0;
for (const file of walk(out)) {
  if (file.endsWith('.glb')) {
    writeFileSync(`${file}.json`, JSON.stringify({ glb: readFileSync(file).toString('base64') }));
    rmSync(file);
  }
}
for (const file of walk(out)) { const s = statSync(file).size; total += s; console.log(String(s).padStart(9), file.slice(out.length + 1)); }
console.log(`total ${(total / 1e6).toFixed(2)} MB`);
