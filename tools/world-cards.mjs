#!/usr/bin/env node
/**
 * Pictures of the worlds for the world picker (title screen « Monde » and the pause menu's « Changer de monde »):
 * one viewpoint of each world, rendered by the game itself (real sky, light, post-processing), UI hidden.
 *
 *   node tools/world-cards.mjs [--worlds cite,zombies] [--backend webgl|webgpu] [--size 320x240]
 *
 * Writes public/assets/ui/monde-<key>.png (palette PNG, 4:3, must stay ≤ 60 kB). Re-run it whenever a world's look
 * changes (the zombie map is still being dressed: re-run at integration). Viewpoints are in VIEWS below; try one
 * without rebuilding with --cam "px,py,pz,tx,ty,tz" --tod 0.7 (needs --worlds with a single world).
 * Runs tools/shot.mjs once per world (scenario tools/scenarios/world-picker-card.mjs) and fails on any console
 * error or warning, like it.
 */
import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i < 0 ? def : argv[i + 1]; };

/** Camera (position → target) and time of day of each picture. */
const VIEWS = {
  // The citadel and its belfry from the south-east, golden hour, a market island and the mill around.
  cite: { cam: [92, 88, 100, 0, 58, -4], tod: 0.62 },
  // The hamlet square at night, looking toward the watchtower (La Tour du Guet), the hero by the well.
  zombies: { cam: [16, 57.5, 24, -9, 60, -9], tod: 1 },
  // The cemetery arena at night: graves and jack-o'-lanterns, the obelisk's lantern, the fence and a gate behind.
  arene: { cam: [13, 54.2, 15, -3, 53, -4], tod: 1 },
};
const worlds = String(opt('worlds', 'cite,zombies,arene')).split(',').filter(Boolean);
const [w, h] = String(opt('size', '320x240')).split('x').map(Number);
const backend = String(opt('backend', 'webgl'));
const LIMIT = 60 * 1024;

let failed = false;
for (const world of worlds) {
  const view = { ...VIEWS[world] };
  if (!view.cam) { console.log(`world-cards: unknown world ${world}`); failed = true; continue; }
  if (opt('cam')) view.cam = String(opt('cam')).split(',').map(Number);
  if (opt('tod')) view.tod = +opt('tod');
  const out = resolve(root, `public/assets/ui/monde-${world}.png`);
  const r = spawnSync(process.execPath, [
    resolve(here, 'shot.mjs'), '--script', resolve(here, 'scenarios/world-picker-card.mjs'), '--out', resolve(root, `shots/world-cards/${world}.png`),
    '--backend', backend, '--size', `${w * 3}x${h * 3}`, '--params', `monde=${world}&q=high`,
  ], { cwd: root, env: { ...process.env, WORLD_CARD: JSON.stringify({ world, out, width: w, height: h, ...view }) }, encoding: 'utf8' });
  process.stdout.write(r.stdout);
  // The pictures being made may be missing (first run): their own 404 is not a failure.
  const problems = (r.stdout.split(/^problems \(\d+\):\n/m)[1] ?? '').split('\n').filter((l) => l.trim() && !/ui\/monde-\w+\.png/.test(l));
  const bad = r.status !== 0 || /^FAILED/m.test(r.stdout) || problems.length > 0;
  let bytes = 0;
  try { bytes = statSync(out).size; } catch { /* missing */ }
  if (bad || !bytes) { failed = true; console.log(`world-cards: ${world} FAILED`, problems.join('\n')); continue; }
  console.log(`world-cards: ${world} → ${out} (${bytes} bytes)`);
  if (bytes > LIMIT) { failed = true; console.log(`world-cards: ${world} is ${bytes} bytes (> ${LIMIT}); lower --size`); }
}
process.exit(failed ? 1 : 0);
