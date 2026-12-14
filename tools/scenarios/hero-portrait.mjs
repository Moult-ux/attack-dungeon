// Cut-out portrait of the current hero for the UI's hero picker — run through tools/hero-portraits.mjs, which passes
// the options in HERO_PORTRAIT ({ hero, out, size, span }).
// The hero is posed in the game's studio (real sun, sky light, shading and tone curve) and photographed twice, in front
// of a black and then a white flat backdrop. The difference between the two pictures gives the coverage of every pixel
// (difference matting: alpha = 1 - (white - black) / (white backdrop - black backdrop)), so the PNG has a clean
// transparent background and soft edges, whatever the colours of the hero.
import { createRequire } from 'node:module';
import { mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const sharp = createRequire(import.meta.url)('sharp');
const VIEW = 600;

export default async ({ page, ev, frames, log }) => {
  const o = JSON.parse(process.env.HERO_PORTRAIT ?? '{}');
  const size = o.size ?? 240;
  const hero = await ev(`__game.hero()`);
  if (o.hero && hero !== o.hero) throw new Error(`hero '${o.hero}' is not on stage (got '${hero}')`);

  await page.setViewportSize({ width: VIEW, height: VIEW });
  await ev(`document.getElementById('boot').style.display = 'none'; __game.setTimeOfDay(0)`);
  await frames(2);
  await ev(`__player.studio.enter()`);
  await frames(2);
  // Resting idle, turned a little toward the picture's left (the key light comes from the upper left).
  const b = await ev(`__player.studio.pose('idle', 22)`);
  const H = await ev(`__player.hero.metrics.height`);
  // Head and shoulders: from just above the top (hair, hat) down `span` of the height.
  const top = b.top + 0.03, span = H * (o.span ?? 0.6), bottom = top - span;
  const ppm = VIEW / span;
  await ev(`__player.studio.look(${ppm}, ${-bottom * ppm}, 0)`);

  const grab = async (rgb) => {
    await ev(`__player.studio.backdrop(${JSON.stringify(rgb)})`);
    await frames(4);
    const png = await page.screenshot({ timeout: 180000 });
    return sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  };
  const black = await grab([0, 0, 0]);
  const white = await grab([1, 1, 1]);
  await ev(`__player.studio.exit()`);

  const { width, height } = black.info;
  const B = black.data, W = white.data;
  // Backdrop values as the game draws them (exposure, tone curve and grade included): the corner pixels.
  const bg = (buf) => [0, 1, 2].map((c) => (buf[c] + buf[(width - 1) * 3 + c]) / 2);
  const bB = bg(B), bW = bg(W);
  const range = (bW[0] - bB[0] + bW[1] - bB[1] + bW[2] - bB[2]) / 3;
  if (range < 80) throw new Error(`backdrops too close to key (${range.toFixed(1)})`);
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0, n = width * height; i < n; i++) {
    const d = (W[i * 3] - B[i * 3] + W[i * 3 + 1] - B[i * 3 + 1] + W[i * 3 + 2] - B[i * 3 + 2]) / 3;
    let a = 1 - d / range;
    a = a < 0.02 ? 0 : a > 0.98 ? 1 : a;
    for (let c = 0; c < 3; c++) rgba[i * 4 + c] = a > 0 ? Math.min(255, Math.max(0, (B[i * 3 + c] - (1 - a) * bB[c]) / a)) : 0;
    rgba[i * 4 + 3] = Math.round(a * 255);
  }
  const out = resolve(o.out);
  mkdirSync(dirname(out), { recursive: true });
  await sharp(rgba, { raw: { width, height, channels: 4 } })
    .resize(size, size, { kernel: 'lanczos3' })
    .png({ palette: true, quality: 92, effort: 10, compressionLevel: 9 })
    .toFile(out);
  log('portrait', hero, out, `${statSync(out).size} bytes`, `${size}x${size}`, `backdrop range ${range.toFixed(0)}`);
};
