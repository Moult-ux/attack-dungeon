#!/usr/bin/env node
/**
 * Portraits of the heroes for the hero picker (title screen and pause menu): head and shoulders of the real model,
 * rendered in the game's studio with the game's shading, cut out on a transparent background.
 *
 *   node tools/hero-portraits.mjs [--heroes fidele,mage,farceur,sorciere,samourai,poupee,canonnier,aile] [--size 300] [--backend webgl|webgpu]
 *
 * Writes public/assets/ui/heros-<key>.png (palette PNG, must stay ≤ 60 kB). Re-run it whenever a hero's look changes.
 * Fails on any console error or warning, like tools/shot.mjs, which it runs once per hero.
 */
import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i < 0 ? def : argv[i + 1]; };
const heroes = String(opt('heroes', 'fidele,mage,farceur,sorciere,samourai,poupee,canonnier,aile')).split(',').filter(Boolean);
const size = +opt('size', 300);
/** Share of the hero's height the square picture covers, from the top down (the Mage's hat is tall). */
const SPAN = { fidele: 0.56, mage: 0.8, farceur: 0.5, sorciere: 0.58, samourai: 0.52, poupee: 0.55, canonnier: 0.52, aile: 0.55 };
const backend = String(opt('backend', 'webgl'));
const LIMIT = 60 * 1024;

let failed = false;
for (const hero of heroes) {
  const out = resolve(root, `public/assets/ui/heros-${hero}.png`);
  const r = spawnSync(process.execPath, [
    resolve(here, 'shot.mjs'), '--script', resolve(here, 'scenarios/hero-portrait.mjs'), '--out', resolve(root, `shots/portraits/${hero}.png`),
    '--backend', backend, '--size', '600x600', '--params', `hero=${hero}&q=high&bloom=0&look=vignette:0,vignetteDusk:0`,
  ], { cwd: root, env: { ...process.env, HERO_PORTRAIT: JSON.stringify({ hero, out, size, span: SPAN[hero] ?? 0.6 }) }, encoding: 'utf8' });
  process.stdout.write(r.stdout);
  const bad = r.status !== 0 || /^FAILED|^problems \(/m.test(r.stdout);
  let bytes = 0;
  try { bytes = statSync(out).size; } catch { /* missing */ }
  if (bad || !bytes) { failed = true; console.log(`hero-portraits: ${hero} FAILED`); continue; }
  if (bytes > LIMIT) { failed = true; console.log(`hero-portraits: ${hero} is ${bytes} bytes (> ${LIMIT}); lower --size`); }
}
process.exit(failed ? 1 : 0);
