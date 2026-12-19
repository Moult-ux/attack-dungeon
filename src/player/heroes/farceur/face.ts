/**
 * The one texture of « Le Farceur », painted in code on a 512² canvas (no asset file, no request):
 *
 *   ┌────────────┬────────────┐   three faces (open · blinking · laughing), mapped flat on the front of the head
 *   │ face open  │ face blink │   (the expression changes by shifting the UVs, FACE_SHIFT, as for Le Fidèle);
 *   ├────────────┼──────┬─────┤   the bare torso (collarbones, abs, the V above the trousers) and the knit of the
 *   │ face happy │ torso│ knit│   red beanie (ribs converging to the crown, the fold of the cuff).
 *   └────────────┴──────┴─────┘
 *
 * The face is the drawing's: the character's RIGHT half (−X, the viewer's left) is a cheerful anime face, the LEFT
 * half (+X) is pitch dark with an angular white eye and a jagged grin, which glow (index.ts, `glowMask`).
 * Drawn in metres in the hero frame (X = the character's left = the viewer's right, Y up). Tiles are opaque.
 */
import * as THREE from 'three/webgpu';

export const ATLAS = 512;
export const PALETTE = {
  skin: '#f6c8a0',
  skinShade: '#e4a77e',
  line: '#a86f52',
  ink: '#1d1b24',
  dark: '#201e27',
  glow: '#f4f5ef',
  white: '#f7f6f2',
  brow: '#5a3a2b',
  iris: '#6e4a33',
  irisLight: '#a87a58',
  mouth: '#9c2f3a',
  tongue: '#ee8f8c',
  blush: '#f09a86',
  red: '#d4372e',
  redDark: '#a8261f',
  redLight: '#e85a48',
} as const;

/** Head front rectangle, torso front rectangle (metres) mapped on their tiles; beanie height range. */
export const HEAD = { hw: 0.163, y0: 1.262, y1: 1.6 } as const;
export const TORSO = { hw: 0.163, y0: 0.69, y1: 1.26 } as const;
export const KNIT = { y0: 1.57, y1: 1.89, fold: 1.7 } as const;

interface Tile { x: number; y: number; w: number; h: number; pad: number }
const T_FACE: Tile = { x: 0, y: 0, w: 256, h: 256, pad: 8 };
const T_TORSO: Tile = { x: 256, y: 256, w: 160, h: 256, pad: 6 };
const T_KNIT: Tile = { x: 416, y: 256, w: 96, h: 256, pad: 4 };

export const FACE_SHIFT = { open: [0, 0], blink: [0.5, 0], happy: [0, -0.5] } as const;
export type FaceState = keyof typeof FACE_SHIFT;

const clamp = THREE.MathUtils.clamp;
function mapUv(t: Tile, x: number, y: number, x0: number, x1: number, y0: number, y1: number, out: THREE.Vector2): THREE.Vector2 {
  const px = t.x + t.pad + ((x - x0) / (x1 - x0)) * (t.w - 2 * t.pad);
  const py = t.y + t.pad + ((y1 - y) / (y1 - y0)) * (t.h - 2 * t.pad);
  return out.set(px / ATLAS, 1 - py / ATLAS);
}
export function faceUv(x: number, y: number, out: THREE.Vector2): THREE.Vector2 {
  return mapUv(T_FACE, clamp(x, -HEAD.hw, HEAD.hw), clamp(y, HEAD.y0, HEAD.y1), -HEAD.hw, HEAD.hw, HEAD.y0, HEAD.y1, out);
}
export function torsoUv(x: number, y: number, out: THREE.Vector2): THREE.Vector2 {
  return mapUv(T_TORSO, clamp(x, -TORSO.hw, TORSO.hw), clamp(y, TORSO.y0, TORSO.y1), -TORSO.hw, TORSO.hw, TORSO.y0, TORSO.y1, out);
}
/** `around` = 0 at the front of the beanie … 1 at the back (mirrored on both sides: no seam). */
export function knitUv(around: number, y: number, out: THREE.Vector2): THREE.Vector2 {
  return mapUv(T_KNIT, clamp(around, 0, 1), clamp(y, KNIT.y0, KNIT.y1), 0, 1, KNIT.y0, KNIT.y1, out);
}

type Ctx = CanvasRenderingContext2D;

function beginTile(c: Ctx, t: Tile, color: string, x0: number, x1: number, y0: number, y1: number, ox = 0, oy = 0): void {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = color;
  c.fillRect(t.x + ox, t.y + oy, t.w, t.h);
  c.beginPath(); c.rect(t.x + ox, t.y + oy, t.w, t.h); c.save(); c.clip();
  const sx = (t.w - 2 * t.pad) / (x1 - x0), sy = (t.h - 2 * t.pad) / (y1 - y0);
  c.setTransform(sx, 0, 0, -sy, t.x + ox + t.pad - x0 * sx, t.y + oy + t.pad + y1 * sy);
}
function endTile(c: Ctx): void { c.restore(); c.setTransform(1, 0, 0, 1, 0, 0); }
function ellipse(c: Ctx, x: number, y: number, rx: number, ry: number): void {
  c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.closePath();
}
function poly(c: Ctx, pts: number[]): void {
  c.beginPath(); c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.closePath();
}

/** Comic halftone on the glowing shapes, like the dotted shading of the drawing (clipped by the caller). */
function halftone(c: Ctx, x0: number, y0: number, x1: number, y1: number): void {
  c.fillStyle = 'rgba(150,150,160,0.55)';
  const step = 0.0075;
  for (let y = y0, row = 0; y < y1; y += step, row++) {
    for (let x = x0 + (row % 2) * step / 2; x < x1; x += step) { ellipse(c, x, y, 0.0017, 0.0017); c.fill(); }
  }
}

const EYE = { x: -0.072, y: 1.474, w: 0.064, h: 0.082 };

function drawFace(c: Ctx, state: FaceState): void {
  const shift = FACE_SHIFT[state];
  beginTile(c, T_FACE, PALETTE.skin, -HEAD.hw, HEAD.hw, HEAD.y0, HEAD.y1, shift[0] * ATLAS, -shift[1] * ATLAS);
  c.lineCap = 'round'; c.lineJoin = 'round';

  // ---------------------------------------------------------------- the cheerful half (−X)
  // blush
  const g = c.createRadialGradient(-0.118, 1.425, 0, -0.118, 1.425, 0.03);
  g.addColorStop(0, 'rgba(240,140,120,0.55)'); g.addColorStop(1, 'rgba(240,140,120,0)');
  c.fillStyle = g; c.fillRect(-0.16, 1.39, 0.08, 0.07);
  c.strokeStyle = PALETTE.blush; c.lineWidth = 0.0035;
  for (const dx of [-0.13, -0.12, -0.11]) { c.beginPath(); c.moveTo(dx, 1.418); c.lineTo(dx + 0.006, 1.43); c.stroke(); }
  // eyebrow
  const lift = state === 'happy' ? 0.008 : 0;
  c.beginPath(); c.moveTo(-0.105, 1.538 + lift); c.quadraticCurveTo(-0.075, 1.556 + lift, -0.038, 1.546 + lift);
  c.strokeStyle = PALETTE.brow; c.lineWidth = 0.011; c.stroke();
  // eye
  const { x: ex, y: ey, w, h } = EYE;
  if (state === 'open') {
    c.beginPath();
    c.moveTo(ex - w / 2, ey + h * 0.2);
    c.quadraticCurveTo(ex - w / 2, ey + h / 2, ex, ey + h / 2);
    c.quadraticCurveTo(ex + w / 2, ey + h / 2, ex + w / 2, ey + h * 0.15);
    c.quadraticCurveTo(ex + w / 2, ey - h / 2, ex, ey - h / 2);
    c.quadraticCurveTo(ex - w / 2, ey - h / 2, ex - w / 2, ey + h * 0.2);
    c.closePath();
    c.fillStyle = PALETTE.white; c.fill();
    c.save(); c.clip();
    ellipse(c, ex + 0.004, ey - 0.002, 0.024, 0.033);
    const ig = c.createLinearGradient(0, ey + 0.033, 0, ey - 0.033);
    ig.addColorStop(0, '#3c2a20'); ig.addColorStop(0.5, PALETTE.iris); ig.addColorStop(1, PALETTE.irisLight);
    c.fillStyle = ig; c.fill();
    ellipse(c, ex + 0.004, ey, 0.012, 0.018); c.fillStyle = '#1f1612'; c.fill();
    ellipse(c, ex - 0.004, ey + 0.014, 0.008, 0.008); c.fillStyle = '#ffffff'; c.fill();
    ellipse(c, ex + 0.012, ey - 0.014, 0.004, 0.004); c.fill();
    c.restore();
    // heavy upper lash line and a lighter lower one
    c.beginPath();
    c.moveTo(ex - w / 2 - 0.004, ey + h * 0.18);
    c.quadraticCurveTo(ex - w / 2, ey + h / 2 + 0.004, ex, ey + h / 2 + 0.004);
    c.quadraticCurveTo(ex + w / 2 + 0.002, ey + h / 2, ex + w / 2 + 0.006, ey + h * 0.12);
    c.strokeStyle = PALETTE.ink; c.lineWidth = 0.009; c.stroke();
    c.beginPath(); c.moveTo(ex - w / 2 + 0.006, ey - h * 0.36); c.quadraticCurveTo(ex, ey - h / 2 - 0.003, ex + w / 2 - 0.004, ey - h * 0.3);
    c.lineWidth = 0.0035; c.stroke();
  } else {
    const happy = state === 'happy';
    c.beginPath();
    if (happy) { c.moveTo(ex - w / 2, ey - 0.012); c.quadraticCurveTo(ex, ey + 0.04, ex + w / 2, ey - 0.012); }
    else { c.moveTo(ex - w / 2, ey + 0.004); c.quadraticCurveTo(ex, ey - 0.026, ex + w / 2, ey + 0.004); }
    c.strokeStyle = PALETTE.ink; c.lineWidth = 0.009; c.stroke();
  }
  // big open smile, from the cheek to the dark half
  const mTop = state === 'happy' ? 1.41 : 1.402, mBot = state === 'happy' ? 1.318 : 1.338;
  c.beginPath();
  c.moveTo(-0.098, mTop + 0.008);
  c.quadraticCurveTo(-0.05, mTop - 0.004, 0.01, mTop - 0.002);
  c.lineTo(0.01, mBot + 0.012);
  c.quadraticCurveTo(-0.045, mBot - 0.006, -0.098, mTop + 0.008);
  c.closePath();
  c.fillStyle = PALETTE.mouth; c.fill();
  c.save(); c.clip();
  ellipse(c, -0.04, mBot + 0.002, 0.03, 0.014); c.fillStyle = PALETTE.tongue; c.fill();
  c.fillStyle = PALETTE.white; c.fillRect(-0.1, mTop - 0.012, 0.12, 0.014);
  c.restore();
  c.strokeStyle = PALETTE.ink; c.lineWidth = 0.0045; c.stroke();

  // ---------------------------------------------------------------- the dark half (+X), with the nose's notch
  poly(c, [0.006, HEAD.y1 + 0.02, 0.006, 1.455, -0.014, 1.432, 0.004, 1.418, 0.004, HEAD.y0 - 0.02, HEAD.hw + 0.02, HEAD.y0 - 0.02, HEAD.hw + 0.02, HEAD.y1 + 0.02]);
  c.fillStyle = PALETTE.dark; c.fill();
  // glowing slanted eye
  poly(c, [0.028, 1.468, 0.058, 1.497, 0.1, 1.512, 0.132, 1.52, 0.118, 1.482, 0.084, 1.462, 0.05, 1.458]);
  c.fillStyle = PALETTE.glow; c.fill();
  c.save(); c.clip(); halftone(c, 0.02, 1.45, 0.14, 1.53); c.restore();
  // jagged grin: a white crescent bitten by dark teeth
  c.beginPath();
  c.moveTo(0.012, 1.392);
  c.quadraticCurveTo(0.08, 1.392, 0.15, 1.44);
  c.quadraticCurveTo(0.12, 1.338, 0.05, 1.335);
  c.quadraticCurveTo(0.022, 1.345, 0.012, 1.392);
  c.closePath();
  c.fillStyle = PALETTE.glow; c.fill();
  c.save(); c.clip();
  halftone(c, 0.0, 1.33, 0.16, 1.45);
  c.fillStyle = PALETTE.dark;
  // upper teeth gaps (pointing down) and lower ones (pointing up)
  for (const [x, top] of [[0.03, 1.394], [0.058, 1.396], [0.086, 1.401], [0.112, 1.412], [0.135, 1.428]] as const) {
    poly(c, [x - 0.011, top + 0.01, x + 0.011, top + 0.01, x, top - 0.026]); c.fill();
  }
  for (const [x, bot] of [[0.044, 1.336], [0.072, 1.337], [0.1, 1.348], [0.124, 1.366]] as const) {
    poly(c, [x - 0.011, bot - 0.01, x + 0.011, bot - 0.01, x, bot + 0.026]); c.fill();
  }
  c.restore();
  endTile(c);
}

function drawTorso(c: Ctx): void {
  beginTile(c, T_TORSO, PALETTE.skin, -TORSO.hw, TORSO.hw, TORSO.y0, TORSO.y1);
  // the sides turn away from the light
  const g = c.createLinearGradient(-TORSO.hw, 0, TORSO.hw, 0);
  g.addColorStop(0, 'rgba(214,150,112,0.55)'); g.addColorStop(0.18, 'rgba(214,150,112,0)');
  g.addColorStop(0.82, 'rgba(214,150,112,0)'); g.addColorStop(1, 'rgba(214,150,112,0.55)');
  c.fillStyle = g; c.fillRect(-TORSO.hw, TORSO.y0, TORSO.hw * 2, TORSO.y1 - TORSO.y0);
  c.lineCap = 'round'; c.strokeStyle = PALETTE.line;
  // collarbones
  c.lineWidth = 0.006;
  for (const s of [-1, 1]) {
    c.beginPath(); c.moveTo(s * 0.115, 1.205); c.quadraticCurveTo(s * 0.06, 1.2, s * 0.022, 1.18); c.stroke();
  }
  // chest: a soft shadow under the pecs, and the nipples
  for (const s of [-1, 1]) {
    c.beginPath(); c.moveTo(s * 0.13, 1.03); c.quadraticCurveTo(s * 0.08, 1.0, s * 0.02, 1.015);
    c.lineWidth = 0.0045; c.strokeStyle = 'rgba(168,111,82,0.55)'; c.stroke();
    ellipse(c, s * 0.068, 1.045, 0.009, 0.008); c.fillStyle = '#e6a084'; c.fill();
    c.lineWidth = 0.002; c.strokeStyle = PALETTE.line; c.stroke();
  }
  // abs: three rows of little arches
  c.strokeStyle = PALETTE.line; c.lineWidth = 0.0055;
  for (const [y, wdt] of [[0.955, 0.05], [0.89, 0.046], [0.83, 0.04]] as const) {
    for (const s of [-1, 1]) {
      c.beginPath(); c.moveTo(s * (0.018 + wdt), y - 0.006); c.quadraticCurveTo(s * (0.02 + wdt * 0.5), y + 0.014, s * 0.016, y + 0.002); c.stroke();
    }
  }
  // the V above the trousers
  c.lineWidth = 0.005;
  for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 0.085, 0.775); c.quadraticCurveTo(s * 0.06, 0.745, s * 0.05, 0.72); c.stroke(); }
  endTile(c);
}

function drawKnit(c: Ctx): void {
  beginTile(c, T_KNIT, PALETTE.red, 0, 1, KNIT.y0, KNIT.y1);
  // ribs: 13 per half turn, a dark groove between two light ridges
  const ribs = 13;
  for (let i = 0; i <= ribs; i++) {
    const x = i / ribs;
    c.fillStyle = PALETTE.redDark; c.fillRect(x - 0.012, KNIT.y0, 0.024, KNIT.y1 - KNIT.y0);
    c.fillStyle = 'rgba(240,110,90,0.55)'; c.fillRect(x + 0.025, KNIT.y0, 0.012, KNIT.y1 - KNIT.y0);
  }
  // the fold of the cuff: an ink line, a shadow under it and the cuff's lighter top edge
  c.fillStyle = 'rgba(120,20,20,0.5)'; c.fillRect(0, KNIT.fold - 0.02, 1, 0.02);
  c.fillStyle = PALETTE.redLight; c.fillRect(0, KNIT.fold - 0.006, 1, 0.006);
  c.fillStyle = PALETTE.ink; c.fillRect(0, KNIT.fold - 0.001, 1, 0.006);
  // crown a little darker, where the ribs meet
  const g = c.createLinearGradient(0, KNIT.y1, 0, KNIT.y1 - 0.08);
  g.addColorStop(0, 'rgba(120,20,20,0.35)'); g.addColorStop(1, 'rgba(120,20,20,0)');
  c.fillStyle = g; c.fillRect(0, KNIT.y1 - 0.08, 1, 0.08);
  endTile(c);
}

/** Paints the atlas. The caller owns (and disposes) the returned texture. */
export function createAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS;
  const c = canvas.getContext('2d')!;
  c.fillStyle = PALETTE.skin; c.fillRect(0, 0, ATLAS, ATLAS);
  drawFace(c, 'open'); drawFace(c, 'blink'); drawFace(c, 'happy');
  drawTorso(c);
  c.fillStyle = PALETTE.red; c.fillRect(416, 256, 96, 256);
  drawKnit(c);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.name = 'hero-farceur-atlas';
  return tex;
}
