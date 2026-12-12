import { describe, expect, it } from 'vitest';
import { WebIO } from '@gltf-transform/core';
import { writeGlb } from '../src/onphone/glb.ts';
import { cropField, flipRows, personBox } from '../src/onphone/index.ts';
import { paintBack, softenRim, spreadColours } from '../src/onphone/paint.ts';
import { blur, buildRelief, inflate, largestBlob, resample, type Field } from '../src/onphone/relief.ts';

/** A standing oval, soft at the edge, like the cut-out of a person. */
function oval(width: number, height: number, cx = 0.5, cy = 0.5, rx = 0.25, ry = 0.42): Field {
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = ((x + 0.5) / width - cx) / rx;
      const dy = ((y + 0.5) / height - cy) / ry;
      const r = Math.sqrt(dx * dx + dy * dy);
      data[y * width + x] = Math.min(1, Math.max(0, (1 - r) * 12 + 0.5));
    }
  }
  return { data, width, height };
}

function flat(width: number, height: number, value = 0.5): Field {
  return { data: new Float32Array(width * height).fill(value), width, height };
}

describe('the grid tools', () => {
  it('keeps the average when a field is made smaller', () => {
    const source = oval(120, 200);
    const small = resample(source, 30, 50);
    const mean = (field: Field): number => field.data.reduce((sum, value) => sum + value, 0) / field.data.length;
    expect(small.width).toBe(30);
    expect(small.height).toBe(50);
    expect(mean(small)).toBeCloseTo(mean(source), 2);
  });

  it('blurs without gaining or losing much', () => {
    const data = new Float32Array(40 * 40);
    data[20 * 40 + 20] = 100;
    const soft = blur(data, 40, 40, 3);
    expect(soft[20 * 40 + 20]).toBeLessThan(100);
    expect(soft[20 * 40 + 22]).toBeGreaterThan(0);
    expect(soft.reduce((sum, value) => sum + value, 0)).toBeCloseTo(100, 0);
  });

  it('keeps only the biggest shape', () => {
    const inside = new Uint8Array(20 * 10);
    for (let y = 1; y < 9; y++) for (let x = 1; x < 9; x++) inside[y * 20 + x] = 1;
    for (let y = 4; y < 6; y++) for (let x = 14; x < 17; x++) inside[y * 20 + x] = 1;
    const blob = largestBlob(inside, 20, 10);
    expect(blob[5 * 20 + 5]).toBe(1);
    expect(blob[5 * 20 + 15]).toBe(0);
    expect(blob.reduce((sum, value) => sum + value, 0)).toBe(64);
  });

  it('inflates a shape like a balloon: thickest in the middle, nothing outside', () => {
    const size = 41;
    const inside = new Uint8Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (Math.hypot(x - 20, y - 20) < 15) inside[y * size + x] = 1;
    const depth = inflate(inside, size, size, 2.6);
    expect(depth[0]).toBe(0);
    expect(depth[20 * size + 20]).toBeGreaterThan(depth[20 * size + 30]);
    expect(depth[20 * size + 30]).toBeGreaterThan(0);
    expect(depth[20 * size + 20]).toBeCloseTo(depth[20 * size + 20], 5);
    // Left and right halves match.
    expect(depth[20 * size + 12]).toBeCloseTo(depth[20 * size + 28], 3);
  });
});

describe('the figure made from one photo', () => {
  const matte = oval(120, 240);
  const mesh = buildRelief(matte, flat(60, 120), { rows: 120 });

  it('stands one unit tall on its feet, front toward the camera', () => {
    let low = Infinity, high = -Infinity, near = -Infinity, far = Infinity;
    for (let i = 0; i < mesh.positions.length; i += 3) {
      low = Math.min(low, mesh.positions[i + 1]);
      high = Math.max(high, mesh.positions[i + 1]);
      near = Math.max(near, mesh.positions[i + 2]);
      far = Math.min(far, mesh.positions[i + 2]);
    }
    expect(low).toBeCloseTo(0, 2);
    expect(high).toBeCloseTo(1, 2);
    expect(near).toBeGreaterThan(0.02);
    expect(far).toBeLessThan(-0.02);
    expect(near - far).toBeLessThan(0.3);
    expect(mesh.indices.length / 3).toBeGreaterThan(2000);
    expect(mesh.normals.length).toBe(mesh.positions.length);
    expect(mesh.uvs.length / 2).toBe(mesh.positions.length / 3);
  });

  it('is closed: the front and the back meet all the way round', () => {
    const key = (i: number): string =>
      `${Math.round(mesh.positions[i * 3] * 1e5)},${Math.round(mesh.positions[i * 3 + 1] * 1e5)},${Math.round(mesh.positions[i * 3 + 2] * 1e5)}`;
    const ids = new Map<string, number>();
    const welded = new Uint32Array(mesh.positions.length / 3);
    for (let i = 0; i < welded.length; i++) {
      const k = key(i);
      if (!ids.has(k)) ids.set(k, ids.size);
      welded[i] = ids.get(k) as number;
    }
    const edges = new Map<string, number>();
    for (let i = 0; i < mesh.indices.length; i += 3) {
      for (let e = 0; e < 3; e++) {
        const a = welded[mesh.indices[i + e]];
        const b = welded[mesh.indices[i + ((e + 1) % 3)]];
        if (a === b) continue;
        const k = a < b ? `${a}:${b}` : `${b}:${a}`;
        edges.set(k, (edges.get(k) ?? 0) + 1);
      }
    }
    let open = 0;
    for (const count of edges.values()) if (count % 2 === 1) open++;
    expect(open).toBe(0);
  });

  it('paints the front from the left half of the picture and the back from the right half', () => {
    let frontPoints = 0, backPoints = 0;
    for (let i = 0; i < mesh.uvs.length; i += 2) {
      const u = mesh.uvs[i];
      const v = mesh.uvs[i + 1];
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThanOrEqual(1);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      if (u < 0.5) frontPoints++;
      else backPoints++;
    }
    expect(frontPoints).toBeGreaterThan(1000);
    expect(Math.abs(frontPoints - backPoints)).toBeLessThan(frontPoints * 0.02);
  });

  it('lets the depth of the photo push parts forward', () => {
    // Something held out in front of the chest: a small patch that is nearer than the rest.
    const nearness = flat(60, 120, 0);
    for (let y = 0; y < 120; y++) for (let x = 0; x < 60; x++) if (Math.hypot(x - 30, y - 50) < 7) nearness.data[y * 60 + x] = 1;
    const bumped = buildRelief(matte, nearness, { rows: 120 });
    const frontAt = (figure: typeof mesh, x: number, y: number): number => {
      let best = Infinity;
      let z = 0;
      for (let i = 0; i < figure.positions.length; i += 3) {
        if (figure.uvs[(i / 3) * 2] >= 0.5) continue;
        const d = Math.hypot(figure.positions[i] - x, figure.positions[i + 1] - y);
        if (d < best) {
          best = d;
          z = figure.positions[i + 2];
        }
      }
      return z;
    };
    // The patch sits at 50 of 120 rows from the top of the picture, which is a little above the middle of the figure.
    const patchY = 1 - (50 / 120 - mesh.box.top) / (mesh.box.bottom - mesh.box.top);
    expect(frontAt(bumped, 0, patchY)).toBeGreaterThan(frontAt(mesh, 0, patchY) + 0.01);
    // Far from the patch the front stays close to where it was.
    expect(Math.abs(frontAt(bumped, 0, 0.15) - frontAt(mesh, 0, 0.15))).toBeLessThan(0.03);
  });

  it('says so when there is nobody in the picture', () => {
    expect(() => buildRelief(flat(40, 80, 0), flat(40, 80))).toThrow();
  });

  it('packs into a .glb the viewer can read', async () => {
    // The smallest JPEG-like payload is enough here; the reader does not decode the picture.
    const picture = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const file = writeGlb(mesh, picture, 'image/jpeg', 'test figure');
    const view = new DataView(file);
    expect(view.getUint32(0, true)).toBe(0x46546c67);
    expect(view.getUint32(4, true)).toBe(2);
    expect(view.getUint32(8, true)).toBe(file.byteLength);
    expect(file.byteLength % 4).toBe(0);

    const doc = await new WebIO().readBinary(new Uint8Array(file));
    const root = doc.getRoot();
    expect(root.listMeshes()).toHaveLength(1);
    expect(root.listMaterials()).toHaveLength(1);
    expect(root.listTextures()).toHaveLength(1);
    expect(root.listTextures()[0].getMimeType()).toBe('image/jpeg');
    const primitive = root.listMeshes()[0].listPrimitives()[0];
    expect(primitive.getAttribute('POSITION')!.getCount()).toBe(mesh.positions.length / 3);
    expect(primitive.getAttribute('NORMAL')!.getCount()).toBe(mesh.positions.length / 3);
    expect(primitive.getAttribute('TEXCOORD_0')!.getCount()).toBe(mesh.positions.length / 3);
    expect(primitive.getIndices()!.getCount()).toBe(mesh.indices.length);
    expect(root.listMaterials()[0].getBaseColorTexture()).not.toBeNull();
  });
});

describe('the colours of the figure', () => {
  const width = 40;
  const height = 80;
  const matte = oval(width, height).data;
  const photo = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const person = matte[i] > 0.5;
    photo.set(person ? [200, 150, 120, 255] : [0, 255, 0, 255], i * 4);
  }

  it('keeps the person and paints over the room behind them', () => {
    const front = spreadColours(photo, matte, width, height);
    const centre = (40 * width + 20) * 4;
    expect([front[centre], front[centre + 1], front[centre + 2]]).toEqual([200, 150, 120]);
    for (let i = 0; i < width * height; i++) {
      expect(front[i * 4 + 3]).toBe(255);
      // No pure green from the room is left anywhere.
      expect(front[i * 4 + 1]).toBeLessThan(200);
    }
  });

  it('smooths a band along the outline and leaves the middle sharp', () => {
    // Stripes one pixel tall: sharp detail everywhere.
    const striped = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const row = Math.floor(i / width);
      striped.set(row % 2 ? [220, 220, 220, 255] : [60, 60, 60, 255], i * 4);
    }
    const soft = softenRim(striped, matte, width, height);
    const centre = (40 * width + 20) * 4;
    expect(soft[centre]).toBe(striped[centre]);
    // Just inside the left edge of the oval, the stripes are evened out.
    const edge = (40 * width + 11) * 4;
    const below = (41 * width + 11) * 4;
    expect(Math.abs(soft[edge] - soft[below])).toBeLessThan(Math.abs(striped[edge] - striped[below]) * 0.5);
  });

  it('fills in a back that is a little darker than the front', () => {
    const front = spreadColours(photo, matte, width, height);
    const back = paintBack(front, matte, width, height, 6, 74);
    const centre = (40 * width + 20) * 4;
    expect(back[centre + 3]).toBe(255);
    expect(back[centre]).toBeLessThan(front[centre]);
    expect(back[centre]).toBeGreaterThan(front[centre] * 0.8);
  });
});

describe('finding the person in the photo', () => {
  it('boxes the person with a little room and cuts the field to it', () => {
    const matte = oval(200, 300, 0.6, 0.5, 0.15, 0.3);
    const box = personBox(matte);
    expect(box).not.toBeNull();
    if (!box) return;
    expect(box.left).toBeGreaterThan(0.38);
    expect(box.left).toBeLessThan(0.46);
    expect(box.right).toBeGreaterThan(0.74);
    expect(box.right).toBeLessThan(0.82);
    expect(box.top).toBeGreaterThan(0.14);
    expect(box.top).toBeLessThan(0.2);
    expect(box.bottom).toBeGreaterThan(0.8);
    expect(box.bottom).toBeLessThan(0.86);
    const crop = cropField(matte, box);
    expect(crop.width).toBeGreaterThan(60);
    expect(crop.width).toBeLessThan(90);
    expect(crop.height).toBeGreaterThan(180);
    expect(crop.height).toBeLessThan(215);
    expect(crop.data[Math.floor(crop.height / 2) * crop.width + Math.floor(crop.width / 2)]).toBe(1);
  });

  it('finds nobody in an empty picture or a speck', () => {
    expect(personBox(flat(100, 150, 0))).toBeNull();
    expect(personBox(oval(200, 300, 0.5, 0.5, 0.03, 0.04))).toBeNull();
  });

  it('flips a row left to right', () => {
    expect(Array.from(flipRows(new Float32Array([1, 2, 3, 4, 5, 6]), 3, 2))).toEqual([3, 2, 1, 6, 5, 4]);
  });
});
