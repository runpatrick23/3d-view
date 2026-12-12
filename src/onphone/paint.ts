/**
 * Colour work for the one-photo figure: the front is the photo itself, the back
 * is filled in from it. Plain arrays, no DOM, so it can be tested.
 */
import { blur } from './relief.ts';

/** Pixels as red, green, blue, alpha bytes, row by row. */
export type Pixels = Uint8ClampedArray;

interface Planes {
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  cover: Float32Array;
}

/** Blurs only the pixels a mask selects, so nothing from outside it leaks in. */
function blurWithin(pixels: Pixels, mask: Float32Array, width: number, height: number, reach: number): Planes {
  const size = width * height;
  const r = new Float32Array(size);
  const g = new Float32Array(size);
  const b = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const m = mask[i];
    r[i] = pixels[i * 4] * m;
    g[i] = pixels[i * 4 + 1] * m;
    b[i] = pixels[i * 4 + 2] * m;
  }
  return {
    r: blur(r, width, height, reach),
    g: blur(g, width, height, reach),
    b: blur(b, width, height, reach),
    cover: blur(mask, width, height, reach),
  };
}

/**
 * Spreads the person's colours past the outline, so the edge of the figure
 * never shows a rim of the room behind them.
 */
export function spreadColours(photo: Pixels, matte: Float32Array, width: number, height: number): Pixels {
  const size = width * height;
  const solid = new Float32Array(size);
  let sr = 0, sg = 0, sb = 0, count = 0;
  for (let i = 0; i < size; i++) {
    if (matte[i] > 0.9) {
      solid[i] = 1;
      sr += photo[i * 4];
      sg += photo[i * 4 + 1];
      sb += photo[i * 4 + 2];
      count++;
    }
  }
  const out = new Uint8ClampedArray(photo.length);
  const near = blurWithin(photo, solid, width, height, Math.max(2, height * 0.004));
  const far = blurWithin(photo, solid, width, height, Math.max(6, height * 0.02));
  const mean = count ? [sr / count, sg / count, sb / count] : [128, 128, 128];
  for (let i = 0; i < size; i++) {
    const p = i * 4;
    out[p + 3] = 255;
    if (solid[i]) {
      out[p] = photo[p];
      out[p + 1] = photo[p + 1];
      out[p + 2] = photo[p + 2];
    } else if (near.cover[i] > 0.02) {
      out[p] = near.r[i] / near.cover[i];
      out[p + 1] = near.g[i] / near.cover[i];
      out[p + 2] = near.b[i] / near.cover[i];
    } else if (far.cover[i] > 0.002) {
      out[p] = far.r[i] / far.cover[i];
      out[p + 1] = far.g[i] / far.cover[i];
      out[p + 2] = far.b[i] / far.cover[i];
    } else {
      out[p] = mean[0];
      out[p + 1] = mean[1];
      out[p + 2] = mean[2];
    }
  }
  return out;
}

/** Blurs up and down only, counting just the pixels a mask selects. Three box passes. */
function blurColumns(pixels: Pixels, mask: Float32Array, width: number, height: number, reach: number): Planes {
  const size = width * height;
  const planes: Planes = { r: new Float32Array(size), g: new Float32Array(size), b: new Float32Array(size), cover: Float32Array.from(mask) };
  for (let i = 0; i < size; i++) {
    planes.r[i] = pixels[i * 4] * mask[i];
    planes.g[i] = pixels[i * 4 + 1] * mask[i];
    planes.b[i] = pixels[i * 4 + 2] * mask[i];
  }
  const r = Math.max(1, Math.round(reach));
  const column = new Float32Array(height);
  const sums = new Float32Array(height + 1);
  for (const plane of [planes.r, planes.g, planes.b, planes.cover]) {
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) column[y] = plane[y * width + x];
      for (let pass = 0; pass < 3; pass++) {
        for (let y = 0; y < height; y++) sums[y + 1] = sums[y] + column[y];
        for (let y = 0; y < height; y++) {
          const low = Math.max(0, y - r);
          const high = Math.min(height, y + r + 1);
          column[y] = (sums[high] - sums[low]) / (2 * r + 1);
        }
      }
      for (let y = 0; y < height; y++) plane[y * width + x] = column[y];
    }
  }
  return planes;
}

/**
 * Smooths the colours in a thin band along the outline. Seen from the side,
 * that band is stretched over the whole flank of the figure, and any change
 * from one row to the next turns into a streak. From the front the band is
 * barely seen. Close to the outline the colours are also evened out up and
 * down, which is what removes the streaks.
 */
export function softenRim(front: Pixels, matte: Float32Array, width: number, height: number): Pixels {
  const size = width * height;
  const person = new Float32Array(size);
  for (let i = 0; i < size; i++) person[i] = matte[i] > 0.5 ? 1 : 0;
  const soft = blurWithin(front, person, width, height, Math.max(2, height * 0.009));
  const tall = blurColumns(front, person, width, height, Math.max(3, height * 0.02));
  // How far inside the outline a pixel is: 0.5 on the outline, 1 well inside.
  const depth = blur(person, width, height, Math.max(2, height * 0.016));
  const ease = (value: number): number => {
    const t = Math.min(1, Math.max(0, value));
    return t * t * (3 - 2 * t);
  };
  const out = new Uint8ClampedArray(front.length);
  for (let i = 0; i < size; i++) {
    const p = i * 4;
    let r = front[p];
    let g = front[p + 1];
    let b = front[p + 2];
    if (soft.cover[i] > 0.02) {
      const amount = ease((0.97 - depth[i]) / 0.4);
      r += (soft.r[i] / soft.cover[i] - r) * amount;
      g += (soft.g[i] / soft.cover[i] - g) * amount;
      b += (soft.b[i] / soft.cover[i] - b) * amount;
    }
    if (tall.cover[i] > 0.02) {
      const amount = ease((0.86 - depth[i]) / 0.3);
      r += (tall.r[i] / tall.cover[i] - r) * amount;
      g += (tall.g[i] / tall.cover[i] - g) * amount;
      b += (tall.b[i] / tall.cover[i] - b) * amount;
    }
    out[p] = r;
    out[p + 1] = g;
    out[p + 2] = b;
    out[p + 3] = 255;
  }
  return out;
}

/**
 * Paints a plausible back from the front: the same colours with the detail
 * smoothed away, a little darker, and hair colour over the back of the head.
 * @param top first row of the person, in pixels
 * @param bottom row just past the feet, in pixels
 */
export function paintBack(front: Pixels, matte: Float32Array, width: number, height: number, top: number, bottom: number): Pixels {
  const size = width * height;
  const tall = Math.max(1, bottom - top);
  const person = new Float32Array(size);
  for (let i = 0; i < size; i++) person[i] = matte[i] > 0.5 ? 1 : 0;
  const soft = blurWithin(front, person, width, height, Math.max(2, tall * 0.011));

  // Hair colour: the top of the head, without the highlights the light puts on it.
  const from = Math.max(0, Math.round(top + tall * 0.008));
  const to = Math.min(height, Math.round(top + tall * 0.06));
  const lumas: number[] = [];
  for (let y = from; y < to; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (matte[i] > 0.9) lumas.push(front[i * 4] * 0.3 + front[i * 4 + 1] * 0.59 + front[i * 4 + 2] * 0.11);
    }
  }
  lumas.sort((a, b) => a - b);
  const middle = lumas.length ? lumas[lumas.length >> 1] : 0;
  let hr = 0, hg = 0, hb = 0, hairCount = 0;
  for (let y = from; y < to; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (matte[i] <= 0.9) continue;
      if (front[i * 4] * 0.3 + front[i * 4 + 1] * 0.59 + front[i * 4 + 2] * 0.11 > middle) continue;
      hr += front[i * 4];
      hg += front[i * 4 + 1];
      hb += front[i * 4 + 2];
      hairCount++;
    }
  }

  const out = new Uint8ClampedArray(front.length);
  const shade = 0.93;
  for (let y = 0; y < height; y++) {
    const drop = (y - (top + tall * 0.095)) / (tall * 0.04);
    const ease = Math.min(1, Math.max(0, drop));
    const hair = hairCount ? 0.94 * (1 - ease * ease * (3 - 2 * ease)) : 0;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const p = i * 4;
      const cover = soft.cover[i];
      let r = cover > 0.02 ? soft.r[i] / cover : front[p];
      let g = cover > 0.02 ? soft.g[i] / cover : front[p + 1];
      let b = cover > 0.02 ? soft.b[i] / cover : front[p + 2];
      if (hair > 0) {
        r += (hr / hairCount - r) * hair;
        g += (hg / hairCount - g) * hair;
        b += (hb / hairCount - b) * hair;
      }
      out[p] = r * shade;
      out[p + 1] = g * shade;
      out[p + 2] = b * shade;
      out[p + 3] = 255;
    }
  }
  return out;
}
