/**
 * One photo in, one 3D figure out, without leaving the phone.
 *
 * The photo itself becomes the front of the figure, so skin, face and clothes
 * are the person's own. The outline and a depth estimate give it volume. The
 * back cannot be seen in one photo, so it is filled in.
 */
import { writeGlb } from './glb.ts';
import { loadEngine, dropEngine, type Engine } from './models.ts';
import { paintBack, softenRim, spreadColours, type Pixels } from './paint.ts';
import { buildRelief, largestBlob, resample, type Field, type ReliefOptions } from './relief.ts';

export type Stage = 'engine' | 'person' | 'depth' | 'figure';

/** Thrown when no person can be found in the photo. */
export class NoPersonError extends Error {
  constructor() {
    super('No person found in the photo');
    this.name = 'NoPersonError';
  }
}

const WORK_SIDE = 1024;
const DEPTH_SIDE = 770;
const TEXTURE_HEIGHT = 2048;

/** The photos a figure is made from. The front is needed; a back photo makes the back real instead of filled in. */
export interface Photos {
  front: Blob;
  back?: Blob;
}

export async function makeFigure(
  photos: Photos,
  report: (stage: Stage, fraction: number | null) => void,
  signal?: AbortSignal,
  options: Partial<ReliefOptions> = {},
): Promise<ArrayBuffer> {
  const halt = (): void => {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
  };
  const source = await decode(photos.front);
  halt();

  report('engine', 0);
  const engine = await loadEngine((fraction) => report('engine', fraction));
  halt();

  try {
    // 1. Find the person.
    report('person', null);
    const scale = Math.min(1, WORK_SIDE / Math.max(source.width, source.height));
    const work = draw(source, 0, 0, source.width, source.height, Math.round(source.width * scale), Math.round(source.height * scale));
    const matte = await engine.cutout(work);
    halt();
    const box = personBox(matte);
    if (!box) throw new NoPersonError();

    // 2. Cut the photo down to the person, at full sharpness for the colour picture.
    const sx = box.left * source.width;
    const sy = box.top * source.height;
    const sw = (box.right - box.left) * source.width;
    const sh = (box.bottom - box.top) * source.height;
    const textureHeight = Math.max(64, Math.min(TEXTURE_HEIGHT, Math.round(sh)));
    const textureWidth = Math.max(32, 2 * Math.round((sw * textureHeight) / sh / 2));
    const picture = draw(source, sx, sy, sw, sh, textureWidth, textureHeight);
    const crop = cropField(matte, box);

    // 3. Estimate how near each part is.
    report('depth', null);
    const depthScale = Math.min(1, DEPTH_SIDE / Math.max(sw, sh));
    const nearness = await engine.depth(draw(source, sx, sy, sw, sh, Math.max(32, Math.round(sw * depthScale)), Math.max(32, Math.round(sh * depthScale))));
    halt();

    // 4. Shape and colour the figure.
    report('figure', null);
    await breathe();
    const mesh = buildRelief(crop, nearness, options);
    const context = picture.getContext('2d') as CanvasRenderingContext2D;
    const pixels = context.getImageData(0, 0, textureWidth, textureHeight);
    const fine = resample(crop, textureWidth, textureHeight).data;
    const front = softenRim(spreadColours(pixels.data, fine, textureWidth, textureHeight), fine, textureWidth, textureHeight);
    let back: Pixels | null = null;
    if (photos.back) {
      try {
        back = await backFromPhoto(photos.back, engine, textureWidth, textureHeight, sw / sh);
      } catch (error) {
        console.warn('The back photo could not be used', error);
      }
      halt();
    }
    back ??= softenRim(
      paintBack(front, fine, textureWidth, textureHeight, Math.round(mesh.box.top * textureHeight), Math.round(mesh.box.bottom * textureHeight)),
      fine,
      textureWidth,
      textureHeight,
    );
    halt();

    const atlas = document.createElement('canvas');
    atlas.width = textureWidth * 2;
    atlas.height = textureHeight;
    const paint = atlas.getContext('2d') as CanvasRenderingContext2D;
    paint.putImageData(new ImageData(front as Uint8ClampedArray<ArrayBuffer>, textureWidth, textureHeight), 0, 0);
    paint.putImageData(new ImageData(back as Uint8ClampedArray<ArrayBuffer>, textureWidth, textureHeight), textureWidth, 0);
    const jpeg = await new Promise<Blob>((resolve, reject) =>
      atlas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The colour picture could not be packed'))), 'image/jpeg', 0.9),
    );
    return writeGlb(mesh, new Uint8Array(await jpeg.arrayBuffer()), 'image/jpeg', 'on-phone figure');
  } catch (error) {
    // A model that failed half way may be left in a bad state; load it fresh next time.
    if (!(error instanceof NoPersonError) && (error as DOMException)?.name !== 'AbortError') dropEngine();
    throw error;
  }
}

/**
 * The back of the figure from a photo of the person's back. The back sheet is
 * laid out as seen through the body from the front, so the photo is flipped
 * left to right. Returns null when the photo does not show a person standing
 * in much the same shape as in the front photo.
 */
async function backFromPhoto(photo: Blob, engine: Engine, width: number, height: number, shape: number): Promise<Pixels | null> {
  const source = await decode(photo);
  const scale = Math.min(1, WORK_SIDE / Math.max(source.width, source.height));
  const work = draw(source, 0, 0, source.width, source.height, Math.round(source.width * scale), Math.round(source.height * scale));
  const matte = await engine.cutout(work);
  const box = personBox(matte);
  if (!box) return null;
  const sx = box.left * source.width;
  const sy = box.top * source.height;
  const sw = (box.right - box.left) * source.width;
  const sh = (box.bottom - box.top) * source.height;
  const ratio = sw / sh / shape;
  if (ratio < 0.6 || ratio > 1.7) return null;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  context.imageSmoothingQuality = 'high';
  context.translate(width, 0);
  context.scale(-1, 1);
  context.drawImage(source, sx, sy, sw, sh, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  const cut = flipRows(resample(cropField(matte, box), width, height).data, width, height);
  return softenRim(spreadColours(pixels, cut, width, height), cut, width, height);
}

/** Flips every row of a field left to right. */
export function flipRows(data: Float32Array, width: number, height: number): Float32Array {
  const out = new Float32Array(data.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) out[y * width + x] = data[y * width + (width - 1 - x)];
  }
  return out;
}

/** Reads the photo the right way up, whatever way the phone was held. */
async function decode(photo: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(photo, { imageOrientation: 'from-image' });
  } catch {
    const url = URL.createObjectURL(photo);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function draw(source: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, sx, sy, sw, sh, 0, 0, width, height);
  return canvas;
}

/** Lets the screen repaint before a stretch of heavy arithmetic. */
function breathe(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 30));
}

/** Where the person is, as shares of the picture, with a little room around them. */
export function personBox(matte: Field): { left: number; top: number; right: number; bottom: number } | null {
  const height = Math.min(256, matte.height);
  const width = Math.max(8, Math.round((matte.width * height) / matte.height));
  const small = resample(matte, width, height).data;
  const inside = new Uint8Array(width * height);
  for (let i = 0; i < inside.length; i++) inside[i] = small[i] > 0.5 ? 1 : 0;
  const blob = largestBlob(inside, width, height);
  let left = width, right = -1, top = height, bottom = -1, count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!blob[y * width + x]) continue;
      count++;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (count < 0.02 * width * height || bottom - top < height * 0.2) return null;
  const room = 0.04 * (bottom - top + 1);
  return {
    left: Math.max(0, (left - room) / width),
    top: Math.max(0, (top - room) / height),
    right: Math.min(1, (right + 1 + room) / width),
    bottom: Math.min(1, (bottom + 1 + room) / height),
  };
}

/** The part of a field inside a box given as shares of its size. */
export function cropField(field: Field, box: { left: number; top: number; right: number; bottom: number }): Field {
  const x0 = Math.floor(box.left * field.width);
  const y0 = Math.floor(box.top * field.height);
  const width = Math.max(1, Math.min(field.width - x0, Math.round((box.right - box.left) * field.width)));
  const height = Math.max(1, Math.min(field.height - y0, Math.round((box.bottom - box.top) * field.height)));
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y++) data.set(field.data.subarray((y0 + y) * field.width + x0, (y0 + y) * field.width + x0 + width), y * width);
  return { data, width, height };
}
