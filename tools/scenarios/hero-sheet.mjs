// Character sheet of the current hero — run through tools/hero-sheet.mjs (which passes the options in HERO_SHEET).
// Enters the game's studio mode, photographs ten cells (5 turnaround views, 5 poses), then lays them out with
// their labels in a second page and saves the sheet. See src/player/studio.ts for what the studio does.
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const TURNAROUND = [
  { id: 'face', label: 'Face', turn: 0 },
  { id: 'trois-quarts-face', label: 'Trois-quarts face', turn: 45 },
  { id: 'profil', label: 'Profil', turn: 90 },
  { id: 'trois-quarts-dos', label: 'Trois-quarts dos', turn: 135 },
  { id: 'dos', label: 'Dos', turn: 180 },
];
const POSES = [
  { id: 'course', label: 'Course', pose: 'run', turn: 65, w: 350 },
  { id: 'saut', label: 'Saut', pose: 'jump', turn: 30, w: 350 },
  { id: 'chute', label: 'Chute', pose: 'fall', turn: 30, w: 350 },
  { id: 'vol-plane', label: 'Vol plané', pose: 'glide', turn: 28, w: 1000 },
  { id: 'victoire', label: 'Victoire', pose: 'cheer', turn: 0, w: 350 },
];
const ROW1 = { w: 480, h: 640, floor: 56, top: 26 };
const ROW2 = { h: 800, floor: 60, top: 26 };
const TOD = { 0: 'midi', 0.7: 'heure dorée', 1: 'crépuscule' };

export default async ({ page, context, ev, frames, log, out }) => {
  const o = JSON.parse(process.env.HERO_SHEET ?? '{}');
  const times = o.times ?? {};
  const tod = Number.isFinite(o.tod) ? o.tod : 0;

  const hero = await ev(`__game.hero()`);
  if (o.hero && hero !== o.hero) throw new Error(`hero '${o.hero}' is not on stage (got '${hero}') — unknown key or failed to load`);
  const meta = await ev(`(() => { const h = __game.heroes().find((x) => x.key === __game.hero()); const m = __player.hero.metrics; return { ...h, height: m.height, cameraHeight: m.cameraHeight }; })()`);
  const info = await ev(`__game.info()`);

  await ev(`document.getElementById('boot').style.display = 'none'; __game.setTimeOfDay(${tod})`);
  await frames(2); // the world applies the hour (sun direction, colours)
  await ev(`__player.studio.enter()`);
  await frames(2);

  const pose = (c) => ev(`__player.studio.pose(${JSON.stringify(c.pose)}, ${c.turn}, ${times[c.pose] ?? 'undefined'})`);
  const fit = (b, w, row, centred) => Math.min(
    (w * 0.9) / Math.max(0.2, centred ? 2 * Math.max(Math.abs(b.left), Math.abs(b.right)) : b.right - b.left),
    (row.h - row.floor - row.top) / Math.max(0.5, b.top - Math.min(0, b.bottom)),
  );

  // ---- pass 1: measure, so that a row shares one scale and nothing is cropped
  await ev(`__player.studio.pose('idle', 0, ${times.idle ?? 'undefined'})`);
  let ppm1 = Infinity;
  for (const c of TURNAROUND) ppm1 = Math.min(ppm1, fit(await ev(`__player.studio.turn(${c.turn})`), ROW1.w, ROW1, true));
  let ppm2 = Infinity;
  for (const c of POSES) { c.bounds = await pose(c); ppm2 = Math.min(ppm2, fit(c.bounds, c.w, ROW2, false)); }
  log('scale', 'turnaround', ppm1.toFixed(1), 'px/m · poses', ppm2.toFixed(1), 'px/m · figure', Math.round(meta.height * ppm1), '/', Math.round(meta.height * ppm2), 'px');

  // ---- pass 2: photograph
  const cellDir = resolve(out.replace(/\.png$/i, '') + '.cells');
  mkdirSync(cellDir, { recursive: true });
  const shots = [];
  const snap = async (c, n) => {
    await frames(3);
    const buf = await page.screenshot({ timeout: 180000 });
    const file = resolve(cellDir, `${String(n).padStart(2, '0')}-${c.id}.png`);
    writeFileSync(file, buf);
    shots.push({ ...c, data: buf.toString('base64') });
  };
  await page.setViewportSize({ width: ROW1.w, height: ROW1.h });
  await ev(`__player.studio.pose('idle', 0, ${times.idle ?? 'undefined'})`);
  for (const [i, c] of TURNAROUND.entries()) {
    await ev(`__player.studio.turn(${c.turn}); __player.studio.look(${ppm1}, ${ROW1.floor}, 0)`);
    await snap({ ...c, w: ROW1.w, h: ROW1.h }, i + 1);
  }
  for (const [i, c] of POSES.entries()) {
    await page.setViewportSize({ width: c.w, height: ROW2.h });
    const b = await pose(c);
    await ev(`__player.studio.look(${ppm2}, ${ROW2.floor}, ${(b.left + b.right) / 2})`);
    await snap({ ...c, h: ROW2.h }, TURNAROUND.length + i + 1);
  }
  await ev(`__player.studio.exit()`);
  log('cells saved in', cellDir);

  // ---- layout (labels are set by the browser: no font or image library needed)
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const cell = (c) => `<figure style="width:${c.w}px"><img width="${c.w}" height="${c.h}" src="data:image/png;base64,${c.data}"><figcaption>${esc(c.label)}</figcaption></figure>`;
  const fr = (v) => v.toFixed(2).replace('.', ',');
  const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><style>
    html, body { margin: 0; background: #22252c; color: #f3f1ec; font-family: Inter, system-ui, "DejaVu Sans", sans-serif; }
    body { width: 2400px; padding: 0 0 18px; }
    header { padding: 22px 28px 16px; display: flex; align-items: baseline; gap: 22px; }
    h1 { margin: 0; font-size: 44px; font-weight: 800; letter-spacing: .01em; }
    header p { margin: 0; font-size: 24px; color: #d9d5cc; flex: 1; }
    header small { font-size: 18px; color: #a9adb6; white-space: nowrap; }
    h2 { margin: 14px 28px 8px; font-size: 20px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: #a9adb6; }
    .row { display: flex; }
    figure { margin: 0; position: relative; }
    img { display: block; }
    figcaption { position: absolute; left: 0; right: 0; bottom: 10px; text-align: center; font-size: 22px; font-weight: 700; color: #2b2d33; }
  </style>
  <header><h1>${esc(meta.name)}</h1><p>${esc(meta.description)}</p>
    <small>clé « ${esc(meta.key)} » · ${fr(meta.height)} m · ${esc(info.backend)} · qualité ${esc(info.tier)} · ${TOD[tod] ?? `heure ${tod}`}</small></header>
  <h2>Tour du personnage — pose d'attente</h2>
  <div class="row">${shots.slice(0, TURNAROUND.length).map(cell).join('')}</div>
  <h2>En jeu</h2>
  <div class="row">${shots.slice(TURNAROUND.length).map(cell).join('')}</div>
  </html>`;
  const sheet = await context.newPage();
  await sheet.setViewportSize({ width: 2400, height: 1200 });
  await sheet.setContent(html, { waitUntil: 'load' });
  await sheet.screenshot({ path: out, fullPage: true, timeout: 180000 });
  await sheet.close();
  await page.setViewportSize({ width: ROW1.w, height: ROW1.h });
  log('saved', out, `(${basename(out)}: ${meta.name}, ${info.backend}, tod ${tod})`);
};
