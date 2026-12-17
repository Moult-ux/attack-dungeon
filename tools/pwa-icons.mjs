#!/usr/bin/env node
/**
 * Icons of the installable app (PWA): the Fidèle's portrait on the game's sky, with a few clouds.
 *
 *   node tools/pwa-icons.mjs <portrait.png>
 *
 * <portrait.png> is a large transparent portrait of the hero, rendered like tools/hero-portraits.mjs does
 * (HERO_PORTRAIT={"hero":"fidele","out":...,"size":600,"span":0.62} with tools/scenarios/hero-portrait.mjs).
 * Writes public/icons/icon-192.png, icon-512.png, maskable-512.png (hero inside the 80 % safe zone) and apple-touch-icon.png (180).
 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const portrait = process.argv[2];
if (!portrait) { console.error('usage: node tools/pwa-icons.mjs <portrait.png>'); process.exit(1); }
const outDir = resolve(root, 'public/icons');
mkdirSync(outDir, { recursive: true });

const S = 512;
const sky = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3d97e8"/><stop offset=".62" stop-color="#8fd0ff"/><stop offset="1" stop-color="#ffd9a0"/></linearGradient></defs>
  <rect width="${S}" height="${S}" fill="url(#g)"/>
  <g fill="#fff" opacity=".55"><ellipse cx="420" cy="110" rx="60" ry="18"/><ellipse cx="90" cy="150" rx="50" ry="15"/></g>
</svg>`);

/** Clouds drawn OVER the hero: they hide the cut at his waist. */
const clouds = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}">
  <g fill="#fff">
    <ellipse cx="60" cy="440" rx="120" ry="52"/><ellipse cx="160" cy="468" rx="120" ry="46"/>
    <ellipse cx="452" cy="446" rx="130" ry="54"/><ellipse cx="350" cy="474" rx="125" ry="46"/>
    <ellipse cx="256" cy="500" rx="280" ry="48"/>
  </g>
  <g fill="#e4f1ff"><ellipse cx="256" cy="512" rx="280" ry="22"/></g>
</svg>`);

/** Hero scaled to `share` of the icon, bottom-centred a little above the edge so the clouds wrap his shoulders. */
async function icon(share, size, file) {
  const h = Math.round(S * share);
  const hero = await sharp(portrait).trim({ threshold: 1 }).resize({ height: h, fit: 'inside' }).toBuffer({ resolveWithObject: true });
  const left = Math.round((S - hero.info.width) / 2), top = Math.round(S - h - S * (1 - share) / 2 * 0.6 + 14);
  const base = await sharp(sky).composite([{ input: hero.data, left, top }, { input: clouds, left: 0, top: 0 }]).png().toBuffer();
  await sharp(base).resize(size, size).png({ compressionLevel: 9, palette: true, quality: 95 }).toFile(resolve(outDir, file));
  console.log('icon', file, size);
}
await icon(0.86, 512, 'icon-512.png');
await icon(0.86, 192, 'icon-192.png');
await icon(0.86, 180, 'apple-touch-icon.png');
await icon(0.66, 512, 'maskable-512.png');
