/** Wooden pieces of the unit: geometry in metres, with a grain that follows each piece's length. */
import { BoxGeometry, CanvasTexture, CylinderGeometry, RepeatWrapping, SRGBColorSpace, type BufferGeometry } from 'three';

/** Side (metres) of the square of wood painted on the texture. */
const TEXTURE_SIZE_M = 0.6;
const TEXTURE_PX = 1024;

/** Small seeded generator, so that the grain is the same at every visit. */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/** Light natural wood; the grain runs along the texture's horizontal axis and tiles on both. */
export function createWoodTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE_PX;
  canvas.height = TEXTURE_PX;
  // Kept in main memory: a GPU reset would blank the canvas, and the texture is uploaded again from it.
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context) {
    const random = createRandom(7);
    context.fillStyle = '#e6cda6';
    context.fillRect(0, 0, TEXTURE_PX, TEXTURE_PX);
    for (let i = 0; i < 260; i += 1) {
      const y = random() * TEXTURE_PX;
      const wave = 2 + random() * 9;
      const phase = random() * Math.PI * 2;
      const cycles = 1 + Math.floor(random() * 2);
      context.strokeStyle = random() > 0.35 ? '#b98f5a' : '#f6e6c8';
      context.globalAlpha = 0.05 + random() * 0.16;
      context.lineWidth = 0.6 + random() * 3.5;
      // Drawn three times so that lines crossing the top or bottom edge tile.
      for (const shift of [-TEXTURE_PX, 0, TEXTURE_PX]) {
        context.beginPath();
        for (let x = 0; x <= TEXTURE_PX; x += 32) {
          context.lineTo(x, y + shift + Math.sin((x / TEXTURE_PX) * Math.PI * 2 * cycles + phase) * wave);
        }
        context.stroke();
      }
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Box whose grain follows its longest side. `seed` shifts the grain so that pieces differ. */
export function createPlank(width: number, height: number, depth: number, seed: number): BufferGeometry {
  const geometry = new BoxGeometry(width, height, depth);
  const size = [width, height, depth];
  const long = size.indexOf(Math.max(...size));
  const { position, normal, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i += 1) {
    const point = [position.getX(i), position.getY(i), position.getZ(i)];
    const facing = [normal.getX(i), normal.getY(i), normal.getZ(i)].findIndex((value) => Math.abs(value) > 0.5);
    const along = facing === long ? (long + 1) % 3 : long;
    const across = 3 - facing - along;
    uv.setXY(i, point[along] / TEXTURE_SIZE_M + seed * 0.37, point[across] / TEXTURE_SIZE_M + seed * 0.61);
  }
  return geometry;
}

/** Upright round post, with the grain running up. */
export function createRod(diameter: number, height: number, seed: number): BufferGeometry {
  const geometry = new CylinderGeometry(diameter / 2, diameter / 2, height, 28);
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i += 1) {
    const around = uv.getX(i) * Math.PI * diameter;
    uv.setXY(i, position.getY(i) / TEXTURE_SIZE_M + seed * 0.37, around / TEXTURE_SIZE_M + seed * 0.61);
  }
  return geometry;
}
