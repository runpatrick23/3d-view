/** Packs a mesh and its colour picture into one binary glTF file, the format the viewer opens. */

export interface GlbMesh {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

export function writeGlb(mesh: GlbMesh, picture: Uint8Array, mime: 'image/jpeg' | 'image/png', name = 'figure'): ArrayBuffer {
  const count = mesh.positions.length / 3;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.positions.length; i++) {
    const axis = i % 3;
    const value = mesh.positions[i];
    if (value < min[axis]) min[axis] = value;
    if (value > max[axis]) max[axis] = value;
  }

  const parts: Uint8Array[] = [];
  const views: Array<{ buffer: 0; byteOffset: number; byteLength: number; target?: number }> = [];
  let length = 0;
  const add = (bytes: Uint8Array, target?: number): number => {
    views.push({ buffer: 0, byteOffset: length, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
    parts.push(bytes);
    length += bytes.byteLength;
    const pad = (4 - (length % 4)) % 4;
    if (pad) {
      parts.push(new Uint8Array(pad));
      length += pad;
    }
    return views.length - 1;
  };
  const raw = (array: Float32Array | Uint32Array): Uint8Array => new Uint8Array(array.buffer, array.byteOffset, array.byteLength);

  const position = add(raw(mesh.positions), 34962);
  const normal = add(raw(mesh.normals), 34962);
  const uv = add(raw(mesh.uvs), 34962);
  const index = add(raw(mesh.indices), 34963);
  const image = add(picture);

  const gltf = {
    asset: { version: '2.0', generator: 'avatar-3d on-phone' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name }],
    meshes: [{ name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ name, pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.9 } }],
    textures: [{ source: 0, sampler: 0 }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
    images: [{ bufferView: image, mimeType: mime }],
    accessors: [
      { bufferView: position, componentType: 5126, count, type: 'VEC3', min, max },
      { bufferView: normal, componentType: 5126, count, type: 'VEC3' },
      { bufferView: uv, componentType: 5126, count, type: 'VEC2' },
      { bufferView: index, componentType: 5125, count: mesh.indices.length, type: 'SCALAR' },
    ],
    bufferViews: views,
    buffers: [{ byteLength: length }],
  };

  let json = new TextEncoder().encode(JSON.stringify(gltf));
  if (json.byteLength % 4) {
    const padded = new Uint8Array(json.byteLength + 4 - (json.byteLength % 4)).fill(0x20);
    padded.set(json);
    json = padded;
  }
  const total = 12 + 8 + json.byteLength + 8 + length;
  const out = new ArrayBuffer(total);
  const view = new DataView(out);
  const bytes = new Uint8Array(out);
  view.setUint32(0, 0x46546c67, true); // "glTF"
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, json.byteLength, true);
  view.setUint32(16, 0x4e4f534a, true); // "JSON"
  bytes.set(json, 20);
  let offset = 20 + json.byteLength;
  view.setUint32(offset, length, true);
  view.setUint32(offset + 4, 0x004e4942, true); // "BIN"
  offset += 8;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}
