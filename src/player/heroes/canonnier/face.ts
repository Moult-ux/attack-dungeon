/**
 * The one texture of « Le Canonnier », painted in code on a 512² canvas (no asset file, no request):
 *
 *   ┌────────────┬────────────┐   three faces (open · blinking · laughing), mapped flat on the front of the head
 *   │ face open  │ face blink │   (the expression changes by shifting the UVs, FACE_SHIFT, as for Le Fidèle);
 *   ├────────────┼────────────┤   the cream T-shirt (scoop of the neck, angular folds), the charcoal trousers and
 *   │ face happy │ shirt      │   the terracotta side of the big cannon with its scratched cross-hatching.
 *   │            │ leg │ hatch│
 *   └────────────┴────────────┘
 *
 * Drawn in metres in the hero frame (X = the character's left = the viewer's right, Y up). Tiles are opaque.
 */
import * as THREE from 'three/webgpu';

export const ATLAS = 512;
export const PALETTE = {
  skin: '#f6c294', skinShade: '#d99a6c',
  ink: '#1d1b24', white: '#fbfaf6',
  shirt: '#eadccb', shirtShade: '#b9a593', shirtDeep: '#8f7c6e',
  trousers: '#45454f', trousersDark: '#2a2932', trousersLight: '#565662',
  gold: '#f6bf26', clay: '#dc7a50', clayDark: '#b4552f', clayLight: '#ec9468',
  iris: '#4b4f58',
} as const;

/** Rectangles (metres) mapped on the tiles: front of the head, torso, trouser leg (x from the leg's axis, + = outer). */
export const HEAD = { hw: 0.165, y0: 1.262, y1: 1.592 } as const;
export const SHIRT = { hw: 0.225, y0: 0.67, y1: 1.29 } as const;
export const LEG = { hw: 0.13, y0: 0.25, y1: 0.78 } as const;

interface Tile { x: number; y: number; w: number; h: number; pad: number }
const T_FACE: Tile = { x: 0, y: 0, w: 256, h: 256, pad: 8 };
const T_SHIRT: Tile = { x: 256, y: 256, w: 256, h: 160, pad: 6 };
const T_LEG: Tile = { x: 256, y: 416, w: 128, h: 96, pad: 5 };
const T_HATCH: Tile = { x: 384, y: 416, w: 128, h: 96, pad: 4 };

export const FACE_SHIFT = { open: [0, 0], blink: [0.5, 0], happy: [0, -0.5] } as const;
export type FaceState = keyof typeof FACE_SHIFT;

const clamp = THREE.MathUtils.clamp;
function mapUv(t: Tile, x: number, y: number, x0: number, x1: number, y0: number, y1: number, out: THREE.Vector2): THREE.Vector2 {
  const px = t.x + t.pad + clamp((x - x0) / (x1 - x0), 0, 1) * (t.w - 2 * t.pad);
  const py = t.y + t.pad + clamp((y1 - y) / (y1 - y0), 0, 1) * (t.h - 2 * t.pad);
  return out.set(px / ATLAS, 1 - py / ATLAS);
}
export const faceUv = (x: number, y: number, out: THREE.Vector2) => mapUv(T_FACE, x, y, -HEAD.hw, HEAD.hw, HEAD.y0, HEAD.y1, out);
export const shirtUv = (x: number, y: number, out: THREE.Vector2) => mapUv(T_SHIRT, x, y, -SHIRT.hw, SHIRT.hw, SHIRT.y0, SHIRT.y1, out);
export const legUv = (x: number, y: number, out: THREE.Vector2) => mapUv(T_LEG, x, y, -LEG.hw, LEG.hw, LEG.y0, LEG.y1, out);
/** `u` 0…1 along the cannon, `v` 0…1 up its side. */
export const hatchUv = (u: number, v: number, out: THREE.Vector2) => mapUv(T_HATCH, u, v, 0, 1, 0, 1, out);

type Ctx = CanvasRenderingContext2D;

function beginTile(c: Ctx, t: Tile, color: string, x0: number, x1: number, y0: number, y1: number, ox = 0, oy = 0): void {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.save();
  c.beginPath(); c.rect(t.x + ox, t.y + oy, t.w, t.h); c.clip();
  c.fillStyle = color; c.fillRect(t.x + ox, t.y + oy, t.w, t.h);
  const sx = (t.w - 2 * t.pad) / (x1 - x0), sy = (t.h - 2 * t.pad) / (y1 - y0);
  c.setTransform(sx, 0, 0, -sy, t.x + ox + t.pad - x0 * sx, t.y + oy + t.pad + y1 * sy);
  c.lineCap = 'round'; c.lineJoin = 'round';
}
function endTile(c: Ctx): void { c.restore(); c.setTransform(1, 0, 0, 1, 0, 0); }
function poly(c: Ctx, pts: readonly number[]): void {
  c.beginPath(); c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.closePath();
}
function line(c: Ctx, w: number, color: string, pts: readonly number[]): void {
  c.beginPath(); c.moveTo(pts[0], pts[1]);
  if (pts.length === 6) c.quadraticCurveTo(pts[2], pts[3], pts[4], pts[5]); else c.lineTo(pts[2], pts[3]);
  c.strokeStyle = color; c.lineWidth = w; c.stroke();
}
function ellipse(c: Ctx, x: number, y: number, rx: number, ry: number): void {
  c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.closePath();
}

const EYE_Y = 1.473;

function drawEye(c: Ctx, s: number, state: FaceState): void {
  // s = side; u runs from the inner corner (nose) to the outer one
  const X = (u: number) => s * (0.026 + u * 0.082);
  if (state === 'open') {
    // white of the eye: flat slanted top, the outer corner higher (a fearless look)
    const shape = () => {
      c.beginPath();
      c.moveTo(X(0), EYE_Y - 0.004);
      c.quadraticCurveTo(X(0.35), EYE_Y + 0.02, X(1), EYE_Y + 0.034);
      c.quadraticCurveTo(X(0.98), EYE_Y - 0.014, X(0.66), EYE_Y - 0.028);
      c.quadraticCurveTo(X(0.25), EYE_Y - 0.03, X(0), EYE_Y - 0.004);
      c.closePath();
    };
    shape(); c.fillStyle = PALETTE.white; c.fill();
    c.save(); shape(); c.clip();
    ellipse(c, X(0.5), EYE_Y - 0.001, 0.0215, 0.028); c.fillStyle = PALETTE.ink; c.fill();
    const g = c.createLinearGradient(0, EYE_Y + 0.02, 0, EYE_Y - 0.026);
    g.addColorStop(0, '#2c2e35'); g.addColorStop(1, '#8b929d');
    ellipse(c, X(0.5), EYE_Y - 0.001, 0.0165, 0.0235); c.fillStyle = g; c.fill();
    ellipse(c, X(0.5), EYE_Y, 0.008, 0.012); c.fillStyle = PALETTE.ink; c.fill();
    ellipse(c, X(0.5) - 0.007, EYE_Y + 0.008, 0.0058, 0.0062); c.fillStyle = '#ffffff'; c.fill();
    c.restore();
    line(c, 0.0095, PALETTE.ink, [X(-0.04), EYE_Y - 0.002, X(0.35), EYE_Y + 0.022, X(1.06), EYE_Y + 0.037]);
    line(c, 0.004, PALETTE.ink, [X(0.2), EYE_Y - 0.026, X(0.6), EYE_Y - 0.033, X(0.94), EYE_Y - 0.008]);
  } else if (state === 'blink') {
    line(c, 0.009, PALETTE.ink, [X(0), EYE_Y - 0.006, X(0.5), EYE_Y - 0.022, X(1.02), EYE_Y + 0.012]);
  } else {
    line(c, 0.0105, PALETTE.ink, [X(0), EYE_Y - 0.012, X(0.55), EYE_Y + 0.045, X(1), EYE_Y - 0.004]);
  }
  // thick dark eyebrow diving toward the nose
  const lift = state === 'happy' ? 0.012 : 0;
  poly(c, [X(-0.08), EYE_Y + 0.017 + lift, X(-0.02), EYE_Y + 0.034 + lift, X(0.7), EYE_Y + 0.07 + lift, X(1.16), EYE_Y + 0.066 + lift, X(0.72), EYE_Y + 0.052 + lift]);
  c.fillStyle = '#33261f'; c.fill();
  c.strokeStyle = '#33261f'; c.lineWidth = 0.004; c.stroke();
}

function star(c: Ctx, x: number, y: number, r: number): void {
  const pts: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2, k = i % 2 ? r * 0.47 : r;
    pts.push(x + Math.cos(a) * k, y + Math.sin(a) * k);
  }
  poly(c, pts);
  c.strokeStyle = PALETTE.ink; c.lineWidth = 0.0075; c.stroke();
  c.fillStyle = PALETTE.gold; c.fill();
}

function drawFace(c: Ctx, state: FaceState): void {
  const shift = FACE_SHIFT[state];
  beginTile(c, T_FACE, PALETTE.skin, -HEAD.hw, HEAD.hw, HEAD.y0, HEAD.y1, shift[0] * ATLAS, -shift[1] * ATLAS);
  // shadow of the headband on the forehead, and of the cheek on his left
  c.fillStyle = 'rgba(196,122,78,0.5)'; c.fillRect(-0.2, 1.545, 0.4, 0.08);
  poly(c, [0.17, 1.44, 0.135, 1.4, 0.075, 1.29, 0.17, 1.25]); c.fillStyle = 'rgba(205,136,92,0.4)'; c.fill();
  drawEye(c, -1, state); drawEye(c, 1, state);
  // nose
  poly(c, [0.0, 1.452, 0.012, 1.418, -0.004, 1.416]); c.fillStyle = 'rgba(190,118,78,0.6)'; c.fill();
  line(c, 0.004, '#8a5236', [-0.007, 1.416, 0.0, 1.411, 0.009, 1.416]);
  // the star, on his left cheek
  star(c, 0.103, 1.418, 0.0215);
  // the big toothy grin: a wide crescent, one row of teeth split by thin lines
  const grow = state === 'happy' ? 0.012 : 0;
  const mouth = () => {
    c.beginPath();
    c.moveTo(-0.083, 1.392 + grow * 0.4);
    c.quadraticCurveTo(0, 1.366, 0.083, 1.392 + grow * 0.4);
    c.quadraticCurveTo(0.066, 1.322 - grow, 0, 1.319 - grow);
    c.quadraticCurveTo(-0.066, 1.322 - grow, -0.083, 1.392 + grow * 0.4);
    c.closePath();
  };
  mouth(); c.fillStyle = PALETTE.white; c.fill();
  c.save(); mouth(); c.clip();
  c.fillStyle = 'rgba(160,160,178,0.55)'; c.fillRect(-0.1, 1.374, 0.2, 0.03);
  if (state === 'happy') { ellipse(c, 0, 1.302, 0.075, 0.032); c.fillStyle = '#a8323b'; c.fill(); }
  c.restore();
  c.save(); mouth(); c.clip();
  const yb = state === 'happy' ? 1.333 : 1.3;
  for (const x of [-0.056, -0.034, -0.0115, 0.0115, 0.034, 0.056]) line(c, 0.003, '#6f6b78', [x, 1.4, x * 0.9, yb]);
  if (state !== 'happy') line(c, 0.003, '#6f6b78', [-0.08, 1.36, 0, 1.334, 0.08, 1.36]);
  c.restore();
  mouth(); c.strokeStyle = PALETTE.ink; c.lineWidth = 0.007; c.stroke();
  // the corners of the grin
  line(c, 0.0055, PALETTE.ink, [-0.092, 1.4, -0.088, 1.39, -0.078, 1.386]);
  line(c, 0.0055, PALETTE.ink, [0.092, 1.4, 0.088, 1.39, 0.078, 1.386]);
  line(c, 0.004, '#a8683f', [-0.018, 1.298 - grow * 0.6, 0, 1.293 - grow * 0.6, 0.018, 1.298 - grow * 0.6]);
  endTile(c);
}

function drawShirt(c: Ctx): void {
  beginTile(c, T_SHIRT, PALETTE.shirt, -SHIRT.hw, SHIRT.hw, SHIRT.y0, SHIRT.y1);
  const wedge = (color: string, pts: number[]) => { poly(c, pts); c.fillStyle = color; c.fill(); };
  // angular folds, as inked in the drawing: from the armpits, under the straps, across the belly
  for (const s of [-1, 1]) {
    wedge(PALETTE.shirtShade, [s * 0.23, 1.16, s * 0.17, 1.08, s * 0.115, 1.055, s * 0.175, 1.04, s * 0.23, 1.0]);
    wedge(PALETTE.shirtDeep, [s * 0.23, 1.1, s * 0.185, 1.055, s * 0.23, 1.03]);
    wedge(PALETTE.shirtShade, [s * 0.23, 0.95, s * 0.17, 0.9, s * 0.19, 0.83, s * 0.23, 0.82]);
  }
  wedge(PALETTE.shirtShade, [-0.02, 0.93, 0.09, 0.9, 0.17, 0.915, 0.09, 0.875]);
  wedge(PALETTE.shirtShade, [-0.17, 0.80, -0.02, 0.832, 0.15, 0.80, 0.02, 0.806]);
  wedge(PALETTE.shirtDeep, [-0.225, 0.8, -0.1, 0.775, 0.02, 0.783, -0.1, 0.758]);
  wedge(PALETTE.shirtShade, [0.225, 0.76, 0.12, 0.745, 0.03, 0.748, 0.13, 0.728]);
  // the scoop of the neck: skin, collarbones, ink edge
  c.beginPath(); c.moveTo(-0.108, 1.31); c.quadraticCurveTo(-0.09, 1.2, 0, 1.172); c.quadraticCurveTo(0.09, 1.2, 0.108, 1.31); c.closePath();
  c.fillStyle = PALETTE.skin; c.fill();
  c.save(); c.clip();
  c.fillStyle = 'rgba(196,122,78,0.55)'; c.fillRect(-0.12, 1.245, 0.24, 0.08);
  line(c, 0.0055, '#a8683f', [-0.07, 1.236, -0.03, 1.232, -0.014, 1.212]);
  line(c, 0.0055, '#a8683f', [0.07, 1.236, 0.03, 1.232, 0.014, 1.212]);
  c.restore();
  c.beginPath(); c.moveTo(-0.108, 1.31); c.quadraticCurveTo(-0.09, 1.2, 0, 1.172); c.quadraticCurveTo(0.09, 1.2, 0.108, 1.31);
  c.strokeStyle = PALETTE.ink; c.lineWidth = 0.008; c.stroke();
  // hem
  c.fillStyle = PALETTE.shirtDeep; c.fillRect(-0.3, 0.712, 0.6, 0.006);
  endTile(c);
}

function drawLeg(c: Ctx): void {
  beginTile(c, T_LEG, PALETTE.trousers, -LEG.hw, LEG.hw, LEG.y0, LEG.y1);
  const wedge = (color: string, pts: number[]) => { poly(c, pts); c.fillStyle = color; c.fill(); };
  wedge(PALETTE.trousersLight, [-0.01, 0.76, 0.05, 0.74, 0.045, 0.5, 0.015, 0.46]);
  // the crease down the leg and the angular folds of the knee and the shin
  line(c, 0.006, PALETTE.trousersDark, [-0.02, 0.77, -0.005, 0.6]);
  wedge(PALETTE.trousersDark, [-0.14, 0.72, -0.06, 0.62, -0.02, 0.57, -0.075, 0.6, -0.14, 0.61]);
  wedge(PALETTE.trousersDark, [0.14, 0.56, 0.06, 0.5, -0.02, 0.485, 0.06, 0.475, 0.14, 0.47]);
  wedge(PALETTE.trousersDark, [-0.14, 0.44, -0.06, 0.41, 0.03, 0.34, -0.05, 0.36, -0.14, 0.38]);
  wedge(PALETTE.trousersDark, [0.14, 0.38, 0.07, 0.34, 0.05, 0.29, 0.14, 0.3]);
  wedge(PALETTE.trousersDark, [-0.14, 0.3, -0.03, 0.3, 0.0, 0.25, -0.14, 0.25]);
  endTile(c);
}

function drawHatch(c: Ctx): void {
  beginTile(c, T_HATCH, PALETTE.clay, 0, 1.5, 0, 1);
  c.fillStyle = PALETTE.clayLight; c.fillRect(-0.1, 0.86, 1.8, 0.2);
  c.fillStyle = PALETTE.clayDark; c.fillRect(-0.1, -0.1, 1.8, 0.22);
  // scratches, crossed by hand: never quite parallel
  for (let i = 0; i < 6; i++) {
    const x = 0.2 + i * 0.2, j = Math.sin(i * 7.3) * 0.035;
    line(c, 0.034, '#3a1f18', [x - 0.12 + j, 0.24 - j, x + 0.16, 0.8 + j]);
    line(c, 0.03, '#3a1f18', [x + 0.15 + j, 0.27 + j, x - 0.13, 0.76 - j]);
  }
  endTile(c);
}

/** Paints the atlas. The caller owns (and disposes) the returned texture. */
export function createAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS;
  const c = canvas.getContext('2d')!;
  c.fillStyle = PALETTE.skin; c.fillRect(0, 0, ATLAS, ATLAS);
  drawFace(c, 'open'); drawFace(c, 'blink'); drawFace(c, 'happy');
  drawShirt(c); drawLeg(c); drawHatch(c);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.name = 'hero-canonnier-atlas';
  return tex;
}
