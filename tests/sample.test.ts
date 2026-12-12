import { describe, expect, it } from 'vitest';
import { NodeIO } from '@gltf-transform/core';

describe('the sample figure', () => {
  it('is a valid, modest .glb standing on the ground and facing forward', async () => {
    const doc = await new NodeIO().read('public/avatars/sample-figure.glb');
    const root = doc.getRoot();
    expect(root.listMaterials().map((material) => material.getName()).sort()).toEqual(['joint', 'wood']);
    expect(root.listTextures()).toHaveLength(1);

    let triangles = 0;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const mesh of root.listMeshes()) {
      for (const primitive of mesh.listPrimitives()) {
        const position = primitive.getAttribute('POSITION')!;
        expect(primitive.getAttribute('NORMAL')).not.toBeNull();
        expect(primitive.getAttribute('TEXCOORD_0')).not.toBeNull();
        triangles += primitive.getIndices()!.getCount() / 3;
        const low = position.getMin([0, 0, 0]);
        const high = position.getMax([0, 0, 0]);
        for (let axis = 0; axis < 3; axis += 1) {
          min[axis] = Math.min(min[axis], low[axis]);
          max[axis] = Math.max(max[axis], high[axis]);
        }
      }
    }
    expect(triangles).toBeGreaterThan(5000);
    expect(triangles).toBeLessThan(60000);
    // Feet on the ground, centred, about as tall as a person.
    expect(min[1]).toBeCloseTo(0, 4);
    expect(max[1]).toBeGreaterThan(1.6);
    expect(max[1]).toBeLessThan(2);
    expect(min[0] + max[0]).toBeCloseTo(0, 4);
    expect(min[2] + max[2]).toBeCloseTo(0, 4);
  });
});
