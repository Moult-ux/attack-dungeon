/**
 * The one texture of « La Sorcière », painted in code on a 512² canvas:
 *
 *   ┌────────────┬────────────┐   three faces — a dark void under the hat with two glowing yellow crosses for eyes
 *   │ face open  │ face blink │   (open: ✕ ✕ · blink: – – · happy: ^ ^), mapped flat on the front of the head
 *   ├────────────┼────────────┤   (FACE_SHIFT) — and the striped robe: violet and deep-purple stripes with thin
 *   │ face happy │ robe       │   pale lines, unrolled around the body (u = 0 in front … 1 at the back, mirrored).
 *   └────────────┴────────────┘
 */
import * as THREE from 'three/webgpu';

export const ATLAS = 512;
export const PALETTE = {
  void: '#1c1a26',
  voidEdge: '#2b2840',
  eye: '#ffd84a',
  eyeCore: '#fff6c0',
  stripeA: '#5d4290',
  stripeB: '#3b2b62',
  stripeLine: '#8b74c4',
} as const;

/** Head front rectangle (metres) mapped on a face tile. */
export const HEAD = { hw: 0.155, y0: 1.3, y1: 1.62 } as const;
/** Robe: height range mapped on the robe tile. */
export const ROBE = { y0: 0.5, y1: 1.36 } as const;

interface Tile { x: number; y: number; w: number; h: number; pad: number }
const T_FACE: Tile = { x: 0, y: 0, w: 256, h: 256, pad: 8 };
const T_ROBE: Tile = { x: 256, y: 256, w: 256, h: 256, pad: 4 };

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
/** `around` = 0 in front … 1 at the back; `y` in metres. */
export function robeUv(around: number, y: number, out: THREE.Vector2): THREE.Vector2 {
  return mapUv(T_ROBE, clamp(around, 0, 1), clamp(y, ROBE.y0, ROBE.y1), 0, 1, ROBE.y0, ROBE.y1, out);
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

function drawFace(c: Ctx, state: FaceState): void {
  const shift = FACE_SHIFT[state];
  beginTile(c, T_FACE, PALETTE.void, -HEAD.hw, HEAD.hw, HEAD.y0, HEAD.y1, shift[0] * ATLAS, -shift[1] * ATLAS);
  // the void is a touch lighter at the rim, darker in the middle: a hollow, not a flat black disc
  const g = c.createRadialGradient(0, 1.44, 0.02, 0, 1.44, 0.2);
  g.addColorStop(0, '#120f1a'); g.addColorStop(1, PALETTE.voidEdge);
  c.fillStyle = g; c.fillRect(-HEAD.hw, HEAD.y0, HEAD.hw * 2, HEAD.y1 - HEAD.y0);
  c.lineCap = 'round'; c.lineJoin = 'round';
  for (const s of [-1, 1]) {
    const x = s * 0.058, y = 1.455, r = 0.03;
    // a soft halo, then the stroke, then a bright core
    const halo = c.createRadialGradient(x, y, 0, x, y, 0.06);
    halo.addColorStop(0, 'rgba(255,216,74,0.45)'); halo.addColorStop(1, 'rgba(255,216,74,0)');
    c.fillStyle = halo; c.fillRect(x - 0.06, y - 0.06, 0.12, 0.12);
    for (const [width, color] of [[0.019, PALETTE.eye], [0.008, PALETTE.eyeCore]] as const) {
      c.strokeStyle = color; c.lineWidth = width; c.beginPath();
      if (state === 'open') { c.moveTo(x - r, y - r); c.lineTo(x + r, y + r); c.moveTo(x - r, y + r); c.lineTo(x + r, y - r); }
      else if (state === 'blink') { c.moveTo(x - r, y); c.lineTo(x + r, y); }
      else { c.moveTo(x - r, y - r * 0.6); c.lineTo(x, y + r * 0.6); c.lineTo(x + r, y - r * 0.6); }
      c.stroke();
    }
  }
  endTile(c);
}

function drawRobe(c: Ctx): void {
  beginTile(c, T_ROBE, PALETTE.stripeA, 0, 1, ROBE.y0, ROBE.y1);
  const n = 9;
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) / n;
    c.fillStyle = PALETTE.stripeB; c.fillRect(x - 0.03, ROBE.y0, 0.06, ROBE.y1 - ROBE.y0);
    c.fillStyle = PALETTE.stripeLine; c.fillRect(x + 0.042, ROBE.y0, 0.007, ROBE.y1 - ROBE.y0);
  }
  // a few soft folds, darker toward the hem
  const g = c.createLinearGradient(0, ROBE.y0, 0, ROBE.y0 + 0.3);
  g.addColorStop(0, 'rgba(20,10,40,0.35)'); g.addColorStop(1, 'rgba(20,10,40,0)');
  c.fillStyle = g; c.fillRect(0, ROBE.y0, 1, 0.3);
  endTile(c);
}

export function createAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS;
  const c = canvas.getContext('2d')!;
  c.fillStyle = PALETTE.void; c.fillRect(0, 0, ATLAS, ATLAS);
  drawFace(c, 'open'); drawFace(c, 'blink'); drawFace(c, 'happy');
  c.fillStyle = PALETTE.stripeA; c.fillRect(256, 256, 256, 256);
  drawRobe(c);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.name = 'hero-sorciere-atlas';
  return tex;
}
