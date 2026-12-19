#!/usr/bin/env node
/**
 * Character sheet of a hero, photographed in the game's "studio" (src/player/studio.ts): the real model, with the
 * real sun, sky light, shadows, tone curve, bloom and grading of the game, alone on a neutral backdrop.
 * (Only the vignette is switched off: a lens effect per cell would draw seams across the sheet.)
 *
 *   node tools/hero-sheet.mjs --hero <key> --out shots/<dir>/<name>.png [options]
 *
 *   --hero fidele|mage|farceur       which hero (default fidele)
 *   --out file.png             the sheet. The ten cells are also saved one by one in <file>.cells/ (full resolution)
 *   --backend webgl|webgpu     default webgl. Check both: a phone uses WebGPU when it can, WebGL2 otherwise
 *   --tod 0|0.7|1              time of day: 0 midday (default) · 0.7 golden hour · 1 dusk
 *   --quality low|medium|high  quality tier (default high: 4096² shadow map, full post-processing)
 *   --time "run=0.7,cheer=1.2" seconds simulated before the picture, per pose (default: the hero's `sheet`, else
 *                              idle 1 · run 0.7 · jump 0.16 · fall 0.7 · glide 1.4 · cheer 0.9)
 *   --dist                     photograph the production build (dist/) instead of the dev server
 *
 * Row 1: turnaround in the idle pose (face, 3/4 face, profile, 3/4 back, back) — one scale for the five views.
 * Row 2: running mid-stride, jumping, falling, gliding with the wing open, cheering — one scale for the five poses.
 * The sheet fails (exit code 1) on any console error or warning, exactly like tools/shot.mjs, which it runs.
 */
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i < 0 ? def : (argv[i + 1] === undefined || argv[i + 1].startsWith('--') ? true : argv[i + 1]); };

const hero = String(opt('hero', 'fidele'));
const out = String(opt('out', `shots/heroes/${hero}.png`));
const backend = String(opt('backend', 'webgl'));
const quality = String(opt('quality', 'high'));
const times = {};
if (typeof opt('time') === 'string') for (const part of opt('time').split(',')) { const [k, v] = part.split('='); if (k && Number.isFinite(+v)) times[k.trim()] = +v; }

const args = [
  resolve(here, 'shot.mjs'), '--script', resolve(here, 'scenarios/hero-sheet.mjs'),
  '--out', out, '--backend', backend, '--size', '480x640', '--params', `hero=${encodeURIComponent(hero)}&q=${quality}&look=vignette:0,vignetteDusk:0`,
];
if (opt('dist')) args.push('--dist');
const child = spawn(process.execPath, args, {
  cwd: process.cwd(),
  env: { ...process.env, HERO_SHEET: JSON.stringify({ hero, tod: +opt('tod', 0), times }) },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let log = '';
child.stdout.on('data', (d) => { log += d; process.stdout.write(d); });
child.on('close', (code) => {
  const bad = code !== 0 || /^FAILED|^problems \(/m.test(log);
  if (bad) console.log('hero-sheet: FAILED (see above)');
  process.exit(bad ? 1 : 0);
});
