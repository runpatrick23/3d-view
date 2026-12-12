/**
 * Turns one photo of a person into a closed, two-sided figure.
 *
 * The outline of the person gives the volume (limbs come out round, the torso
 * is capped), a depth estimate adds the relief of the front, and the back is a
 * plain rounded shell. Everything here is plain arithmetic on arrays, so it
 * runs the same in a phone's browser and in the tests.
 */

/** A picture of numbers, row by row from the top left. */
export interface Field {
  data: Float32Array;
  width: number;
  height: number;
}

export interface ReliefOptions {
  /** Rows of the mesh over the height of the picture. */
  rows: number;
  /** 2 gives limbs a circular cross-section; more makes everything deeper. */
  roundness: number;
  /** Half the body depth is capped at this share of the person's height. */
  maxHalfDepth: number;
  /** Typical size of the relief taken from the depth estimate, as a share of the height. */
  relief: number;
  /** Shapes larger than this share of the height are left to the outline; smaller ones come from the depth estimate. */
  reach: number;
  /** Shapes smaller than this share of the height only raise the front; larger ones move the whole body part. */
  fine: number;
  /** Depth of the back half compared with the front half. */
  backScale: number;
}

export const RELIEF_DEFAULTS: ReliefOptions = {
  rows: 400,
  roundness: 2.6,
  maxHalfDepth: 0.07,
  relief: 0.03,
  reach: 0.2,
  fine: 0.05,
  backScale: 0.9,
};

export interface ReliefMesh {
  /** x to the person's left as seen from the front, y up from the feet, z toward the camera. Height is 1. */
  positions: Float32Array;
  normals: Float32Array;
  /** The front reads the left half of the colour picture, the back the right half. */
  uvs: Float32Array;
  indices: Uint32Array;
  /** Where the person sits in the picture, as shares of its width and height. */
  box: { left: number; top: number; right: number; bottom: number };
}

const LEVEL = 0.5;

/** Shrinks by averaging and enlarges by blending, one axis at a time. */
export function resample(source: Field, width: number, height: number): Field {
  if (source.width === width && source.height === height) return source;
  const wide = new Float32Array(width * source.height);
  const columns = axisWeights(source.width, width);
  for (let y = 0; y < source.height; y++) {
    const row = y * source.width;
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = columns.start[x]; k < columns.start[x + 1]; k++) sum += source.data[row + columns.index[k]] * columns.weight[k];
      wide[y * width + x] = sum;
    }
  }
  const out = new Float32Array(width * height);
  const rows = axisWeights(source.height, height);
  for (let y = 0; y < height; y++) {
    for (let k = rows.start[y]; k < rows.start[y + 1]; k++) {
      const from = rows.index[k] * width;
      const weight = rows.weight[k];
      const to = y * width;
      for (let x = 0; x < width; x++) out[to + x] += wide[from + x] * weight;
    }
  }
  return { data: out, width, height };
}

function axisWeights(from: number, to: number): { start: Int32Array; index: Int32Array; weight: Float32Array } {
  const scale = from / to;
  const start = new Int32Array(to + 1);
  const index: number[] = [];
  const weight: number[] = [];
  for (let i = 0; i < to; i++) {
    start[i] = index.length;
    if (scale > 1) {
      const a = i * scale;
      const b = (i + 1) * scale;
      for (let s = Math.floor(a); s < Math.min(from, Math.ceil(b)); s++) {
        const cover = Math.min(b, s + 1) - Math.max(a, s);
        if (cover > 0) {
          index.push(s);
          weight.push(cover / scale);
        }
      }
    } else {
      const centre = Math.min(from - 1, Math.max(0, (i + 0.5) * scale - 0.5));
      const low = Math.floor(centre);
      const high = Math.min(from - 1, low + 1);
      const mix = centre - low;
      index.push(low);
      weight.push(1 - mix);
      if (high !== low && mix > 0) {
        index.push(high);
        weight.push(mix);
      }
    }
  }
  start[to] = index.length;
  return { start, index: Int32Array.from(index), weight: Float32Array.from(weight) };
}

/** Three passes of a moving average, close to a Gaussian blur of the given reach. */
export function blur(data: Float32Array, width: number, height: number, reach: number): Float32Array {
  const radius = Math.max(1, Math.round(reach));
  let current = data;
  const line = new Float32Array(Math.max(width, height));
  for (let pass = 0; pass < 3; pass++) {
    const next = new Float32Array(current.length);
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) line[x] = current[row + x];
      slide(line, width, radius, next, row, 1);
    }
    const out = new Float32Array(current.length);
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) line[y] = next[y * width + x];
      slide(line, height, radius, out, x, width);
    }
    current = out;
  }
  return current;
}

function slide(line: Float32Array, count: number, radius: number, out: Float32Array, offset: number, stride: number): void {
  let sum = 0;
  for (let i = 0; i <= Math.min(radius, count - 1); i++) sum += line[i];
  for (let i = 0; i < count; i++) {
    const low = Math.max(0, i - radius);
    const high = Math.min(count - 1, i + radius);
    out[offset + i * stride] = sum / (high - low + 1);
    if (i + radius + 1 < count) sum += line[i + radius + 1];
    if (i - radius >= 0) sum -= line[i - radius];
  }
}

/** Keeps the largest connected blob of the outline, so stray specks do not become floating bits. */
export function largestBlob(inside: Uint8Array, width: number, height: number): Uint8Array {
  const label = new Int32Array(inside.length);
  const stack = new Int32Array(inside.length);
  let best = 0;
  let bestSize = 0;
  let next = 0;
  for (let start = 0; start < inside.length; start++) {
    if (!inside[start] || label[start]) continue;
    next++;
    let size = 0;
    let top = 0;
    stack[top++] = start;
    label[start] = next;
    while (top > 0) {
      const cell = stack[--top];
      size++;
      const x = cell % width;
      const y = (cell - x) / width;
      if (x > 0 && inside[cell - 1] && !label[cell - 1]) (label[cell - 1] = next), (stack[top++] = cell - 1);
      if (x < width - 1 && inside[cell + 1] && !label[cell + 1]) (label[cell + 1] = next), (stack[top++] = cell + 1);
      if (y > 0 && inside[cell - width] && !label[cell - width]) (label[cell - width] = next), (stack[top++] = cell - width);
      if (y < height - 1 && inside[cell + width] && !label[cell + width]) (label[cell + width] = next), (stack[top++] = cell + width);
    }
    if (size > bestSize) {
      bestSize = size;
      best = next;
    }
  }
  const out = new Uint8Array(inside.length);
  if (best) for (let i = 0; i < out.length; i++) out[i] = label[i] === best ? 1 : 0;
  return out;
}

/**
 * Blows the outline up like a balloon: solves "curvature = -roundness" inside it,
 * pinned to zero at the edge. The square root of the result is the half depth, in cells.
 */
export function inflate(inside: Uint8Array, width: number, height: number, roundness: number, sweeps = 260): Float32Array {
  const u = new Float32Array(inside.length);
  const cells: number[] = [];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) if (inside[y * width + x]) cells.push(y * width + x);
  }
  const list = Int32Array.from(cells);
  const relax = 1.88;
  for (let sweep = 0; sweep < sweeps; sweep++) {
    const forward = sweep % 2 === 0;
    for (let k = 0; k < list.length; k++) {
      const cell = list[forward ? k : list.length - 1 - k];
      const target = (u[cell - 1] + u[cell + 1] + u[cell - width] + u[cell + width] + roundness) / 4;
      u[cell] += relax * (target - u[cell]);
    }
  }
  const depth = new Float32Array(inside.length);
  for (let k = 0; k < list.length; k++) depth[list[k]] = Math.sqrt(Math.max(0, u[list[k]]));
  return depth;
}

export interface DepthRelief {
  /** Body parts that sit forward or back as a whole (a hand held out, a foot), in units of the typical relief. */
  shift: Float32Array;
  /** Small shapes that only show on the front (a nose, folds of cloth), same units. */
  fine: Float32Array;
  /** The typical relief in the units of the depth estimate, before it was set to a known size. */
  spread: number;
}

/**
 * What the depth estimate adds to the outline: the slant is removed (it says more
 * about how the phone was held than about the body), so is the broad shape the
 * outline already supplies, and what is left is set to a known size.
 */
export function depthRelief(nearness: Float32Array, inside: Uint8Array, width: number, height: number, reach: number, fine: number): DepthRelief {
  const size = width * height;
  const shift = new Float32Array(size);
  const small = new Float32Array(size);
  // Depth right at the outline is mixed with the room behind, so only trust cells well inside it.
  const core = new Float32Array(size);
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0, sd = 0, sxd = 0, syd = 0;
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const i = y * width + x;
      if (!inside[i]) continue;
      let whole = 1;
      for (let dy = -2; dy <= 2 && whole; dy++) for (let dx = -2; dx <= 2; dx++) if (!inside[i + dy * width + dx]) { whole = 0; break; }
      if (!whole) continue;
      core[i] = 1;
      const d = nearness[i];
      n++; sx += x; sy += y; sxx += x * x; sxy += x * y; syy += y * y; sd += d; sxd += x * d; syd += y * d;
    }
  }
  if (n < 16) return { shift, fine: small, spread: 0 };
  const plane = solve3([[n, sx, sy], [sx, sxx, sxy], [sy, sxy, syy]], [sd, sxd, syd]);
  const flat = new Float32Array(size);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (core[i]) flat[i] = nearness[i] - (plane[0] + plane[1] * x + plane[2] * y);
    }
  }
  const within = (values: Float32Array, radius: number): Float32Array => {
    const sum = blur(values, width, height, radius);
    const cover = blur(core, width, height, radius);
    for (let i = 0; i < size; i++) sum[i] = cover[i] > 1e-3 ? sum[i] / cover[i] : 0;
    return sum;
  };
  // Fill the untrusted ring from its trusted neighbours.
  const ring = within(flat, 2);
  for (let i = 0; i < size; i++) if (inside[i] && !core[i]) flat[i] = ring[i];
  for (let i = 0; i < size; i++) core[i] = inside[i];

  const broad = within(flat, reach);
  const kept = new Float32Array(size);
  let total = 0;
  for (let i = 0; i < size; i++) {
    if (!inside[i]) continue;
    kept[i] = flat[i] - broad[i];
    total += kept[i] * kept[i];
  }
  const spread = Math.sqrt(total / Math.max(1, n)) || 1;
  const smooth = within(kept, fine);
  for (let i = 0; i < size; i++) {
    if (!inside[i]) continue;
    shift[i] = Math.max(-3, Math.min(3, smooth[i] / spread));
    small[i] = Math.max(-2, Math.min(2, (kept[i] - smooth[i]) / spread));
  }
  return { shift, fine: small, spread };
}

function solve3(m: number[][], v: number[]): number[] {
  const a = m.map((row, i) => [...row, v[i]]);
  for (let col = 0; col < 3; col++) {
    let pivot = col;
    for (let row = col + 1; row < 3; row++) if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    [a[col], a[pivot]] = [a[pivot], a[col]];
    if (Math.abs(a[col][col]) < 1e-12) return [v[0] / (m[0][0] || 1), 0, 0];
    for (let row = 0; row < 3; row++) {
      if (row === col) continue;
      const factor = a[row][col] / a[col][col];
      for (let k = col; k < 4; k++) a[row][k] -= factor * a[col][k];
    }
  }
  return [a[0][3] / a[0][0], a[1][3] / a[1][1], a[2][3] / a[2][2]];
}

/**
 * Builds the figure.
 * @param matte how much of each pixel is the person, 0 to 1
 * @param nearness a depth estimate where bigger means nearer, any scale, any size
 */
export function buildRelief(matte: Field, nearness: Field, options: Partial<ReliefOptions> = {}): ReliefMesh {
  const o = { ...RELIEF_DEFAULTS, ...options };
  const height = Math.max(8, Math.min(o.rows, matte.height));
  const width = Math.max(8, Math.round((matte.width * height) / matte.height));
  const alpha = resample(matte, width, height).data;
  const near = resample(nearness, width, height).data;

  const raw = new Uint8Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) raw[y * width + x] = alpha[y * width + x] > LEVEL ? 1 : 0;
  }
  const inside = largestBlob(raw, width, height);

  let top = height, bottom = -1, left = width, right = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!inside[y * width + x]) continue;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
      if (x < left) left = x;
      if (x > right) right = x;
    }
  }
  if (bottom < 0) throw new Error('No person in the picture');
  const tall = bottom - top + 1;

  const balloon = inflate(inside, width, height, o.roundness);
  const cap = o.maxHalfDepth * tall;
  const depth = depthRelief(near, inside, width, height, o.reach * tall, o.fine * tall);
  const unit = o.relief * tall;

  // A cell on the edge of the outline has at least one neighbour outside it.
  const rim = new Uint8Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (inside[i] && !(inside[i - 1] && inside[i + 1] && inside[i - width] && inside[i + width])) rim[i] = 1;
    }
  }

  const px = new Float32Array(width * height);
  const py = new Float32Array(width * height);
  const front = new Float32Array(width * height);
  const back = new Float32Array(width * height);
  const fadeOver = 0.012 * tall;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      px[i] = x + 0.5;
      py[i] = y + 0.5;
      if (!inside[i]) continue;
      if (rim[i]) {
        // Slide edge points onto the true outline, so the silhouette is smooth, not stepped.
        const gx = (alpha[i + 1] - alpha[i - 1]) / 2;
        const gy = (alpha[i + width] - alpha[i - width]) / 2;
        const slope = gx * gx + gy * gy;
        if (slope > 1e-6) {
          let dx = ((LEVEL - alpha[i]) / slope) * gx;
          let dy = ((LEVEL - alpha[i]) / slope) * gy;
          const far = Math.hypot(dx, dy);
          if (far > 0.75) {
            dx *= 0.75 / far;
            dy *= 0.75 / far;
          }
          px[i] += dx;
          py[i] += dy;
        }
        front[i] = back[i] = depth.shift[i] * unit;
        continue;
      }
      const half = cap * Math.tanh(balloon[i] / cap);
      const fade = Math.min(1, half / fadeOver);
      const middle = depth.shift[i] * unit;
      front[i] = middle + Math.max(0.25 * half, half + fade * depth.fine[i] * unit);
      back[i] = middle - o.backScale * half;
    }
  }

  // Corner points are shared by the triangles around them; front and back keep separate copies.
  const frontId = new Int32Array(width * height).fill(-1);
  const backId = new Int32Array(width * height).fill(-1);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const centre = (left + right + 1) / 2;
  const point = (cell: number, side: 0 | 1): number => {
    const ids = side === 0 ? frontId : backId;
    if (ids[cell] >= 0) return ids[cell];
    const id = positions.length / 3;
    positions.push((px[cell] - centre) / tall, (bottom + 1 - py[cell]) / tall, (side === 0 ? front[cell] : back[cell]) / tall);
    uvs.push((side === 0 ? 0 : 0.5) + (px[cell] / width) * 0.5, py[cell] / height);
    ids[cell] = id;
    return id;
  };
  const triangle = (a: number, b: number, c: number): void => {
    indices.push(point(a, 0), point(b, 0), point(c, 0));
    indices.push(point(a, 1), point(c, 1), point(b, 1));
  };
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const a = y * width + x; // top left
      const b = a + 1; // top right
      const c = a + width; // bottom left
      const d = c + 1; // bottom right
      const count = inside[a] + inside[b] + inside[c] + inside[d];
      if (count === 4) {
        if (Math.abs(front[a] - front[d]) <= Math.abs(front[b] - front[c])) {
          triangle(a, c, d);
          triangle(a, d, b);
        } else {
          triangle(a, c, b);
          triangle(b, c, d);
        }
      } else if (count === 3) {
        if (!inside[a]) triangle(b, c, d);
        else if (!inside[b]) triangle(a, c, d);
        else if (!inside[c]) triangle(a, d, b);
        else triangle(a, c, b);
      }
    }
  }

  const position = Float32Array.from(positions);
  const index = Uint32Array.from(indices);
  const normals = smoothNormals(position, index);
  // Along the edge the two copies of a point share one normal, so no seam shows when lit.
  for (let cell = 0; cell < rim.length; cell++) {
    if (!rim[cell] || frontId[cell] < 0 || backId[cell] < 0) continue;
    const f = frontId[cell] * 3;
    const b = backId[cell] * 3;
    const x = normals[f] + normals[b];
    const y = normals[f + 1] + normals[b + 1];
    const z = normals[f + 2] + normals[b + 2];
    const length = Math.hypot(x, y, z) || 1;
    normals[f] = normals[b] = x / length;
    normals[f + 1] = normals[b + 1] = y / length;
    normals[f + 2] = normals[b + 2] = z / length;
  }

  return {
    positions: position,
    normals,
    uvs: Float32Array.from(uvs),
    indices: index,
    box: { left: left / width, top: top / height, right: (right + 1) / width, bottom: (bottom + 1) / height },
  };
}

/** Normals averaged over the triangles around each point, weighted by their size. */
export function smoothNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3;
    const b = indices[t + 1] * 3;
    const c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const p of [a, b, c]) {
      normals[p] += nx;
      normals[p + 1] += ny;
      normals[p + 2] += nz;
    }
  }
  for (let p = 0; p < normals.length; p += 3) {
    const length = Math.hypot(normals[p], normals[p + 1], normals[p + 2]) || 1;
    normals[p] /= length;
    normals[p + 1] /= length;
    normals[p + 2] /= length;
  }
  return normals;
}
