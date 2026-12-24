/**
 * The one texture of « L'Ailé », painted in code on a 1024² canvas (no asset file, no request):
 *   three faces (open · blinking · laughing; the expression shifts the UVs, FACE_SHIFT), the wing membrane with its
 *   ribs, its cross and its disc, the patterned sword blade, the zigzag of the tray and of the guard, the smile of the
 *   sun-wheel, the chevrons of the sleeves, the crossed bands of the trousers, the marks of the shin guards.
 * Every tile is drawn in the metres (or the 0…1 range) of the part it dresses, Y up.
 */
import * as THREE from 'three/webgpu';

export const ATLAS = 1024;
export const PALETTE = {
  ink: '#17131d', black: '#2a2633', blackLight: '#443c55', violet: '#675a80',
  white: '#ece7ee', whiteShade: '#bdb4c8', lilac: '#a699b9',
  skin: '#f3dccd', skinShade: '#d9b5ab', hair: '#2e2938', iris: '#8d78c8',
} as const;

interface Tile { x: number; y: number; w: number; h: number; x0: number; x1: number; y0: number; y1: number; bg: string }
export const T = {
  face: { x: 0, y: 0, w: 256, h: 256, x0: -0.17, x1: 0.17, y0: 1.28, y1: 1.62, bg: PALETTE.skin },
  sun: { x: 768, y: 0, w: 128, h: 128, x0: -1, x1: 1, y0: -1, y1: 1, bg: PALETTE.white },
  shin: { x: 896, y: 0, w: 128, h: 128, x0: -0.075, x1: 0.075, y0: 0.12, y1: 0.33, bg: PALETTE.white },
  zig: { x: 768, y: 128, w: 256, h: 48, x0: 0, x1: 1, y0: 0, y1: 1, bg: PALETTE.black },
  mark: { x: 768, y: 184, w: 128, h: 64, x0: -0.05, x1: 0.05, y0: -0.029, y1: 0.029, bg: PALETTE.white },
  wing: { x: 0, y: 256, w: 640, h: 512, x0: 0, x1: 1.72, y0: -1.0, y1: 0.42, bg: PALETTE.white },
  blade: { x: 640, y: 256, w: 96, h: 640, x0: -0.064, x1: 0.064, y0: 0, y1: 0.9, bg: PALETTE.white },
  sleeve: { x: 768, y: 256, w: 128, h: 256, x0: 0, x1: 1, y0: 0.84, y1: 1.26, bg: PALETTE.black },
  leg: { x: 896, y: 256, w: 128, h: 256, x0: 0, x1: 1, y0: 0.32, y1: 0.74, bg: PALETTE.black },
} as const satisfies Record<string, Tile>;
const PAD = 4;

export const FACE_SHIFT = { open: [0, 0], blink: [0.25, 0], happy: [0.5, 0] } as const;
export type FaceState = keyof typeof FACE_SHIFT;

/** Atlas coordinates of the point (x, y) of a tile. */
export function tileUv(t: Tile, x: number, y: number, out: THREE.Vector2): THREE.Vector2 {
  const u = THREE.MathUtils.clamp((x - t.x0) / (t.x1 - t.x0), 0, 1), v = THREE.MathUtils.clamp((t.y1 - y) / (t.y1 - t.y0), 0, 1);
  return out.set((t.x + PAD + u * (t.w - 2 * PAD)) / ATLAS, 1 - (t.y + PAD + v * (t.h - 2 * PAD)) / ATLAS);
}

type Ctx = CanvasRenderingContext2D;
function tile(c: Ctx, t: Tile, draw: () => void, ox = 0): void {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.save();
  c.beginPath(); c.rect(t.x + ox, t.y, t.w, t.h); c.clip();
  c.fillStyle = t.bg; c.fillRect(t.x + ox, t.y, t.w, t.h);
  const sx = (t.w - 2 * PAD) / (t.x1 - t.x0), sy = (t.h - 2 * PAD) / (t.y1 - t.y0);
  c.setTransform(sx, 0, 0, -sy, t.x + ox + PAD - t.x0 * sx, t.y + PAD + t.y1 * sy);
  c.lineCap = 'round'; c.lineJoin = 'round';
  draw();
  c.restore();
}
function poly(c: Ctx, p: readonly number[], fill?: string): void {
  c.beginPath(); c.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
  c.closePath();
  if (fill) { c.fillStyle = fill; c.fill(); }
}
function oval(c: Ctx, x: number, y: number, rx: number, ry: number, fill?: string): void {
  c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  if (fill) { c.fillStyle = fill; c.fill(); }
}
function line(c: Ctx, w: number, color: string, ...p: number[]): void {
  c.beginPath(); c.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
  c.lineWidth = w; c.strokeStyle = color; c.stroke();
}

// ---------------------------------------------------------------- the wing, in its own frame (spread flat):
// origin at the shoulder blade, +X away from the body, +Y up. The mesh and the painting share these points.
export const WING = {
  wrist: [0.72, 0.34],
  tips: [[1.62, 0.3], [1.5, -0.32], [1.17, -0.72], [0.74, -0.92]],
  corner: [0.1, -0.68],
} as const;

function face(c: Ctx, s: FaceState): void {
  tile(c, T.face, () => {
    // shade of the fringe on the forehead, and a soft shade above the mask
    c.fillStyle = PALETTE.skinShade; c.fillRect(-0.2, 1.54, 0.4, 0.1);
    poly(c, [-0.2, 1.62, 0.02, 1.62, 0.005, 1.5, -0.03, 1.4, -0.2, 1.4], PALETTE.skinShade);
    // his right eye stays in the dark of the hair: the fringe covers it, this is what shows between two locks
    poly(c, [-0.2, 1.62, -0.03, 1.62, -0.035, 1.5, -0.07, 1.4, -0.2, 1.4], PALETTE.hair);
    poly(c, [-0.2, 1.26, 0.2, 1.26, 0.2, 1.418, -0.2, 1.418], PALETTE.black);
    const x = 0.075, y = 1.476;
    if (s === 'open') {
      c.beginPath(); c.moveTo(x - 0.05, y + 0.008);
      c.quadraticCurveTo(x - 0.02, y + 0.036, x + 0.02, y + 0.036); c.quadraticCurveTo(x + 0.052, y + 0.034, x + 0.056, y + 0.014);
      c.quadraticCurveTo(x + 0.044, y - 0.034, x, y - 0.035); c.quadraticCurveTo(x - 0.034, y - 0.03, x - 0.05, y + 0.008);
      c.closePath(); c.fillStyle = '#fbf8fc'; c.fill();
      c.save(); c.clip();
      const g = c.createLinearGradient(0, y + 0.036, 0, y - 0.036);
      g.addColorStop(0, '#4c3b7c'); g.addColorStop(0.55, PALETTE.iris); g.addColorStop(1, '#c9b8f2');
      oval(c, x + 0.002, y, 0.029, 0.036); c.fillStyle = g; c.fill();
      oval(c, x + 0.002, y + 0.001, 0.012, 0.018, '#2a1f45');
      oval(c, x - 0.008, y + 0.015, 0.009, 0.01, '#ffffff'); oval(c, x + 0.013, y - 0.016, 0.005, 0.005, '#ffffff');
      c.restore();
      c.beginPath(); c.moveTo(x - 0.058, y + 0.004); c.quadraticCurveTo(x - 0.02, y + 0.042, x + 0.022, y + 0.041); c.quadraticCurveTo(x + 0.056, y + 0.038, x + 0.068, y + 0.022);
      c.lineWidth = 0.011; c.strokeStyle = PALETTE.ink; c.stroke();
      line(c, 0.004, PALETTE.ink, x - 0.026, y - 0.035, x + 0.026, y - 0.034);
    } else {
      c.beginPath();
      if (s === 'happy') { c.moveTo(x - 0.046, y - 0.014); c.quadraticCurveTo(x, y + 0.046, x + 0.05, y - 0.012); }
      else { c.moveTo(x - 0.05, y + 0.002); c.quadraticCurveTo(x, y - 0.03, x + 0.056, y + 0.006); }
      c.lineWidth = 0.011; c.strokeStyle = PALETTE.ink; c.stroke();
    }
    // brow: slanted, serious (it lifts when he laughs)
    const up = s === 'happy' ? 0.014 : 0;
    line(c, 0.01, PALETTE.hair, x - 0.046, y + 0.054 + up * 1.6, x + 0.01, y + 0.07 + up, x + 0.06, y + 0.07 + up);
  }, FACE_SHIFT[s][0] * ATLAS);
}

function wing(c: Ctx): void {
  tile(c, T.wing, () => {
    const [wx, wy] = WING.wrist, [kx, ky] = WING.corner;
    const lerp2 = (a: readonly number[], b: readonly number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    // the folds: from the wrist, every half finger; one side of each fold is lilac, deeper toward the edge
    const ends: number[][] = [];
    for (let i = 0; i < 3; i++) for (const t of [0, 0.5]) ends.push(lerp2(WING.tips[i], WING.tips[i + 1], t));
    ends.push([...WING.tips[3]], lerp2(WING.tips[3], WING.corner, 0.5), [kx, ky]);
    const from = (i: number) => (i < 7 ? [wx, wy] : i === 7 ? [0.4, 0.17] : [0.02, 0]);
    for (let i = 0; i < ends.length - 1; i++) {
      const a = from(i), a2 = from(i + 1), p = ends[i], q = ends[i + 1], m = lerp2(p, q, 0.52), mid = lerp2(p, q, 0.24);
      const g = c.createLinearGradient(a[0], a[1], m[0], m[1]);
      g.addColorStop(0, '#d9d2e0'); g.addColorStop(0.45, PALETTE.lilac); g.addColorStop(1, '#7d6f98');
      poly(c, [a[0], a[1], p[0] * 1.02 - a[0] * 0.02, p[1] * 1.02 - a[1] * 0.02, m[0], m[1], ...lerp2(a2, m, 0.35)]); c.fillStyle = g; c.fill();
      // a sharp white flash inside the shade, as inked in the drawing
      poly(c, [...lerp2(a, mid, 0.42), ...lerp2(a, mid, 0.96), ...lerp2(a, m, 0.8)], '#d3cadd');
    }
    for (let i = 1; i < ends.length - 1; i++) line(c, i % 2 && i < 7 ? 0.006 : 0.011, PALETTE.ink, ...from(i), ...ends[i]);
    // the cross and the disc, near the body
    const cx = 0.3, cy = -0.06, s = 0.043;
    line(c, 0.022, PALETTE.ink, cx - s, cy - s, cx + s, cy + s); line(c, 0.022, PALETTE.ink, cx - s, cy + s, cx + s, cy - s);
    oval(c, 0.2, -0.24, 0.075, 0.075, PALETTE.ink);
  });
}

function zigzag(c: Ctx, n: number, y0: number, y1: number, w: number): void {
  const p: number[] = [];
  for (let i = 0; i <= n * 2; i++) p.push(i / (n * 2), i % 2 ? y1 : y0);
  line(c, w, PALETTE.white, ...p);
}

/** Paints the atlas. The caller owns (and disposes) the returned texture. */
export function createAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS;
  const c = canvas.getContext('2d')!;
  c.fillStyle = PALETTE.black; c.fillRect(0, 0, ATLAS, ATLAS);
  face(c, 'open'); face(c, 'blink'); face(c, 'happy');
  wing(c);

  tile(c, T.sun, () => {
    c.lineWidth = 0.12; c.strokeStyle = PALETTE.ink;
    for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 0.36 - 0.2, 0.12); c.quadraticCurveTo(s * 0.36, 0.44, s * 0.36 + 0.2, 0.12); c.stroke(); }
    c.beginPath(); c.moveTo(-0.42, -0.2); c.quadraticCurveTo(0, -0.66, 0.42, -0.2); c.stroke();
  });
  tile(c, T.shin, () => {
    const g = c.createLinearGradient(-0.075, 0, 0.075, 0);
    g.addColorStop(0, PALETTE.whiteShade); g.addColorStop(0.3, PALETTE.white); g.addColorStop(0.75, PALETTE.white); g.addColorStop(1, PALETTE.whiteShade);
    c.fillStyle = g; c.fillRect(-0.08, 0.1, 0.16, 0.25);
    // the little face: an eye, a slanted stroke, a square mouth
    oval(c, 0.028, 0.265, 0.011, 0.011, PALETTE.ink);
    poly(c, [-0.04, 0.29, -0.012, 0.275, -0.022, 0.262, -0.034, 0.235, -0.046, 0.24, -0.034, 0.262], PALETTE.ink);
    line(c, 0.012, PALETTE.ink, 0.03, 0.2, 0.03, 0.168, -0.022, 0.168, -0.022, 0.186);
    line(c, 0.008, PALETTE.ink, -0.08, 0.142, 0.08, 0.142); line(c, 0.008, PALETTE.ink, -0.08, 0.31, 0.08, 0.31);
  });
  tile(c, T.zig, () => { zigzag(c, 6, 0.2, 0.8, 0.075); });
  tile(c, T.mark, () => {
    c.save(); c.rotate(-0.45);
    oval(c, 0, 0, 0.03, 0.0165); c.lineWidth = 0.016; c.strokeStyle = PALETTE.ink; c.stroke();
    c.setLineDash([0.008, 0.02]); c.lineWidth = 0.009; c.strokeStyle = PALETTE.white; c.stroke();
    c.restore();
  });
  tile(c, T.blade, () => {
    c.fillStyle = PALETTE.black; c.fillRect(-0.044, 0, 0.088, 0.78);
    poly(c, [-0.044, 0.77, 0.044, 0.77, 0.02, 0.84, 0, 0.8, -0.02, 0.84], PALETTE.black);
    const w = PALETTE.white;
    // from the guard up: two diamonds, a chevron, the big X with its black heart, two more diamonds, a long tip
    line(c, 0.011, w, 0, 0, 0, 0.29);
    for (const y of [0.1, 0.22]) poly(c, [0, y - 0.045, 0.021, y, 0, y + 0.045, -0.021, y], w);
    line(c, 0.017, w, -0.05, 0.36, 0, 0.29, 0.05, 0.36);
    line(c, 0.017, w, -0.05, 0.39, 0.05, 0.53); line(c, 0.017, w, 0.05, 0.39, -0.05, 0.53);
    poly(c, [0, 0.35, 0.03, 0.392, 0, 0.434, -0.03, 0.392], PALETTE.ink);
    line(c, 0.011, w, 0, 0.5, 0, 0.8);
    for (const y of [0.58, 0.69]) poly(c, [0, y - 0.04, 0.02, y, 0, y + 0.04, -0.02, y], w);
  });
  tile(c, T.sleeve, () => {
    // chevrons pointing down in front (x 0 = front, 1 = back)
    c.fillStyle = PALETTE.blackLight; c.globalAlpha = 0.5; c.fillRect(0, 0.84, 0.16, 0.42); c.globalAlpha = 1;
    for (const y of [0.9, 0.965, 1.05]) line(c, 0.024, PALETTE.white, 0, y - 0.018, 0.5, y + 0.03, 1, y - 0.018);
    c.fillStyle = PALETTE.white; c.fillRect(0, 0.83, 1, 0.024);
  });
  tile(c, T.leg, () => {
    const g = c.createLinearGradient(0, 0, 1, 0);
    g.addColorStop(0, PALETTE.blackLight); g.addColorStop(0.35, PALETTE.black); g.addColorStop(1, PALETTE.blackLight);
    c.fillStyle = g; c.fillRect(0, 0.3, 1, 0.45);
    line(c, 0.005, PALETTE.violet, 0.3, 0.32, 0.24, 0.4); line(c, 0.005, PALETTE.violet, 0.55, 0.32, 0.6, 0.41);
    // the two bands cross in front and behind (x 0 = outer side, 1 = inner side)
    line(c, 0.04, PALETTE.white, -0.05, 0.71, 1.05, 0.44); line(c, 0.04, PALETTE.white, -0.05, 0.42, 1.05, 0.69);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.name = 'hero-aile-atlas';
  return tex;
}
