/**
 * The one texture of Cornéclair, painted in code on a 1024² canvas after the family's drawing:
 *
 *   ┌────────────┬─────────┐   the bone-white mask (one huge round eye in a black socket, a gaping fanged mouth) and
 *   │   mask     │  panel  │   the framed belly panel (pale ribbons woven over dark hatching) are painted in the
 *   ├────────────┼────┬────┤   DRAWING's own pixel coordinates (`px`), mapped flat from the front;
 *   │   skin     │hood│arm │   the ridged blue skin, the black hatched hood and the dark arm are wrapped around the
 *   └────────────┴────┴────┘   limbs (u mirrored: 0 in front … 1 behind, v along the limb).
 */
import * as THREE from 'three/webgpu';

export const ATLAS = 1024;
export interface Tile { x: number; y: number; w: number; h: number }
export const TILE = {
  face: { x: 0, y: 0, w: 512, h: 512 },
  panel: { x: 512, y: 0, w: 512, h: 512 },
  skin: { x: 0, y: 512, w: 512, h: 512 },
  hood: { x: 512, y: 512, w: 256, h: 512 },
  arm: { x: 768, y: 512, w: 256, h: 512 },
} as const satisfies Record<string, Tile>;

/** Drawing pixels → model metres: 792 px per metre, the body's axis at x = 955, the soles at y = 2100. */
export const PX = 792;
export const mx = (px: number) => (px - 955) / PX;
export const my = (py: number) => (2100 - py) / PX;

/** Regions of the drawing painted on the two flat tiles. */
export const FACE = { x0: 850, y0: 780, x1: 1100, y1: 1160 } as const;
export const PANEL = { x0: 832, y0: 1376, x1: 1056, y1: 1700 } as const;

const PAD = 6;
/** UV inside a tile, `u` to the right and `v` DOWN, both 0…1. */
export function tileUv(t: Tile, u: number, v: number, out: THREE.Vector2): THREE.Vector2 {
  const c = THREE.MathUtils.clamp;
  return out.set((t.x + PAD + c(u, 0, 1) * (t.w - 2 * PAD)) / ATLAS, 1 - (t.y + PAD + c(v, 0, 1) * (t.h - 2 * PAD)) / ATLAS);
}

type C2 = CanvasRenderingContext2D;
/** Small deterministic noise: the texture is the same on every load. */
function rng(seed: number): () => number {
  let a = seed;
  return () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
}

function region(c: C2, t: Tile, r: { x0: number; y0: number; x1: number; y1: number }, fill: string, paint: () => void): void {
  c.save();
  c.fillStyle = fill; c.fillRect(t.x, t.y, t.w, t.h);
  c.beginPath(); c.rect(t.x, t.y, t.w, t.h); c.clip();
  c.translate(t.x + PAD, t.y + PAD);
  c.scale((t.w - 2 * PAD) / (r.x1 - r.x0), (t.h - 2 * PAD) / (r.y1 - r.y0));
  c.translate(-r.x0, -r.y0);
  paint();
  c.restore();
}
function poly(c: C2, pts: readonly number[], fill: string): void {
  c.beginPath(); c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.closePath(); c.fillStyle = fill; c.fill();
}
function line(c: C2, pts: readonly number[], color: string, w: number): void {
  c.beginPath(); c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.strokeStyle = color; c.lineWidth = w; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke();
}
function disc(c: C2, x: number, y: number, rx: number, ry: number, fill: string): void {
  c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.fillStyle = fill; c.fill();
}

const INK = '#14121f';

function paintFace(c: C2): void {
  region(c, TILE.face, FACE, '#e6e0cf', () => {
    // cool shade of the hood's edge on the left, of the jaw on the right, hatched
    poly(c, [850, 780, 884, 780, 880, 860, 900, 900, 896, 950, 874, 1000, 850, 1010], '#a9a3bd');
    for (let i = 0; i < 9; i++) line(c, [862 + i * 2, 940 - i * 9, 892 - i, 915 - i * 9], '#6d678a', 2.4);
    poly(c, [1100, 960, 1064, 985, 1046, 1040, 1020, 1085, 1100, 1100], '#a9a3bd');
    for (let i = 0; i < 8; i++) line(c, [1040 + i * 5, 1082 - i * 12, 1066 + i * 3, 1040 - i * 11], '#6d678a', 2.4);
    // gloss of the forehead, scratches on the temple
    line(c, [905, 850, 950, 832, 1000, 826], '#fbf8ee', 11);
    line(c, [1012, 836, 1020, 840], '#fbf8ee', 9);
    for (let i = 0; i < 4; i++) line(c, [1036 + i * 7, 852 + i * 5, 1046 + i * 7, 822 + i * 8], '#4d4860', 2.6);
    // the eye's black socket, with its brow and tear lines (the eyeball itself is modelled)
    poly(c, [924, 912, 945, 880, 975, 862, 1015, 862, 1046, 884, 1060, 916, 1044, 948, 1012, 966, 972, 962, 944, 942], INK);
    line(c, [936, 890, 966, 860, 1012, 852, 1050, 872], '#5b5674', 4);
    for (let i = 0; i < 6; i++) line(c, [975 + i * 12, 972 + (i % 2) * 4, 982 + i * 12, 984], '#6d678a', 2.4);
    // nose slits
    line(c, [901, 976, 899, 998], INK, 4); line(c, [913, 980, 912, 996], INK, 4);
    // the gaping mouth and its fangs
    poly(c, [846, 1046, 880, 1024, 940, 1017, 1014, 1030, 1024, 1050, 1004, 1094, 960, 1104, 905, 1103, 862, 1086], INK);
    line(c, [880, 1022, 940, 1014, 1014, 1027], '#8a84a4', 4);
    poly(c, [884, 1026, 908, 1020, 906, 1062, 898, 1096, 890, 1060], '#f4f0e2');
    poly(c, [978, 1022, 1006, 1030, 990, 1064, 980, 1094, 976, 1060], '#f4f0e2');
    poly(c, [930, 1102, 940, 1080, 950, 1103], '#d8d2c0');
    // chin
    for (let i = 0; i < 5; i++) line(c, [920 + i * 12, 1118, 926 + i * 9, 1132], '#a9a3bd', 3);
  });
}

function paintPanel(c: C2): void {
  region(c, TILE.panel, PANEL, '#aab4ea', () => {
    // frame (light violet-blue, a darker inner lip), then the dark field with its fine horizontal hatching
    c.fillStyle = '#6f7cc4'; c.fillRect(846, 1392, 196, 292);
    c.fillStyle = '#171a33'; c.fillRect(851, 1397, 186, 282);
    for (let y = 1402; y < 1676; y += 8) line(c, [853, y, 1035, y - 1], '#3a4584', 2.4);
    c.beginPath(); c.rect(851, 1397, 186, 282); c.clip();
    /** A ribbon along a curve: dark edge, pale body, hatching across it. */
    const ribbon = (p: readonly number[], w0: number, w1: number) => {
      const at = (t: number) => { const u = 1 - t; const f = (k: number) => u * u * u * p[k] + 3 * u * u * t * p[k + 2] + 3 * u * t * t * p[k + 4] + t * t * t * p[k + 6]; return [f(0), f(1)]; };
      const L: number[] = [], R: number[] = [], n = 22;
      for (let i = 0; i <= n; i++) {
        const t = i / n, [x, y] = at(t), [x2, y2] = at(t + 0.01), l = Math.hypot(x2 - x, y2 - y) || 1, w = w0 + (w1 - w0) * t;
        const nx = -(y2 - y) / l, ny = (x2 - x) / l;
        L.push(x + nx * w, y + ny * w); R.unshift(y - ny * w); R.unshift(x - nx * w);
      }
      poly(c, [...L, ...R], '#b9c4f2');
      line(c, L, INK, 5); line(c, R, INK, 5);
      for (let i = 1; i < n; i += 1) {
        const k = i / n; if (k > 0.35 && k < 0.6) continue;
        const [x, y] = at(k), [x2, y2] = at(k + 0.02);
        line(c, [x, y, x2, y2], i % 2 ? '#e4eaff' : '#8d9ae0', 5);
      }
    };
    ribbon([845, 1500, 900, 1560, 960, 1530, 1045, 1665], 26, 20);
    ribbon([1040, 1395, 990, 1440, 930, 1445, 898, 1512], 24, 26);
    ribbon([1045, 1500, 985, 1550, 930, 1590, 852, 1684], 20, 24);
  });
}

function wrap(c: C2, t: Tile, fill: string, paint: (w: number, h: number) => void): void {
  c.save();
  c.fillStyle = fill; c.fillRect(t.x, t.y, t.w, t.h);
  c.beginPath(); c.rect(t.x, t.y, t.w, t.h); c.clip();
  c.translate(t.x, t.y);
  paint(t.w, t.h);
  c.restore();
}

function paintSkin(c: C2): void {
  wrap(c, TILE.skin, '#3f63bd', (w, h) => {
    const r = rng(77);
    // long cords running down the limb: a light band, a dark line beside it
    for (let i = 0; i < 10; i++) {
      const x = (i + 0.5) * (w / 10), sway = 5 + r() * 6, ph = r() * 6;
      const pts: number[] = [], lit: number[] = [];
      for (let y = -10; y <= h + 10; y += 24) { const dx = Math.sin(y * 0.013 + ph) * sway; pts.push(x + dx, y); lit.push(x + dx + 19, y); }
      line(c, lit, i % 2 ? '#5f8be0' : '#527bd3', 15);
      line(c, pts, '#141a3c', i % 3 ? 5 : 7);
    }
    // short ink ticks across them (the drawing's hatching)
    for (let y = 8; y < h; y += 11) {
      for (let i = 0; i < 10; i++) {
        if (r() < 0.38) continue;
        const x = (i + 0.5) * (w / 10) + 4 + r() * 6, l = 10 + r() * 24;
        line(c, [x, y + r() * 5, x + l, y + 2 + r() * 6], r() < 0.8 ? '#1b2452' : '#7ea6ee', 3);
      }
    }
  });
}

function paintHood(c: C2): void {
  wrap(c, TILE.hood, '#1c2150', (w, h) => {
    const r = rng(31);
    for (let i = 0; i < 150; i++) {
      const x = r() * w, y = r() * h, l = 26 + r() * 60;
      line(c, [x, y, x + l * 0.42, y - l], r() < 0.55 ? '#11132e' : r() < 0.6 ? '#33409a' : '#4a5cc4', 2.5 + r() * 3.5);
    }
  });
}

function paintArm(c: C2): void {
  wrap(c, TILE.arm, '#262335', (w, h) => {
    const r = rng(9);
    // swollen muscles between the cords: dark violet and teal lumps, each with a lit cap, hatched below
    for (let i = 0; i < 34; i++) {
      const x = r() * w, y = r() * h, rx = 16 + r() * 18, ry = 30 + r() * 34, teal = r() < 0.45;
      disc(c, x, y, rx + 4, ry + 4, '#15131f');
      disc(c, x, y, rx, ry, teal ? '#2a4252' : '#37314a');
      disc(c, x - rx * 0.25, y - ry * 0.35, rx * 0.5, ry * 0.4, teal ? '#48707e' : '#565069');
      for (let k = 0; k < 6; k++) line(c, [x - rx * 0.7, y + ry * (0.1 + k * 0.14), x + rx * 0.7, y + ry * (0.05 + k * 0.14)], '#1c1928', 2.4);
    }
  });
}

export function paintAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS;
  const c = canvas.getContext('2d')!;
  paintSkin(c); paintHood(c); paintArm(c); paintFace(c); paintPanel(c);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.name = 'boss-atlas';
  return t;
}
