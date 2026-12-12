"""Prepares a scan made by an image-to-3D engine for the viewer.

    python3 scripts/prepare-engine-scan.py raw.glb public/avatars/out.glb [--warm-skin]

What it does, and why:
  * keeps one colour picture (as JPEG) and drops the metal/roughness picture:
    a person is not metal, and the second picture triples the download;
  * adds smooth normals, welded across the seams of the colour picture, so the
    figure does not show its seams when lit;
  * with --warm-skin, undoes a cool, desaturated studio grade on bare skin and
    repaints eyes and lips the engine left as pale, colourless patches.

Needs Python 3 with numpy and Pillow. It is not part of the app build.
"""
import base64
import io
import json
import struct
import sys

import numpy as np
from PIL import Image, ImageFilter

LUMA = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
# A tint that turns neutral grey into a natural brown without changing how light it is.
SKIN_TINT = np.array([1.30, 0.95, 0.74], dtype=np.float32)
EYE_COLOUR = np.array([0.105, 0.075, 0.062], dtype=np.float32)
LIP_COLOUR = np.array([0.330, 0.185, 0.170], dtype=np.float32)


def read_glb(path):
    data = open(path, 'rb').read()
    magic, _version, length = struct.unpack('<4sII', data[:12])
    if magic != b'glTF':
        raise SystemExit('Not a binary glTF file.')
    chunks, offset = [], 12
    while offset < length:
        size, _kind = struct.unpack('<I4s', data[offset:offset + 8])
        chunks.append(data[offset + 8:offset + 8 + size])
        offset += 8 + size
    return json.loads(chunks[0]), chunks[1]


def read_accessor(gltf, binary, index):
    accessor = gltf['accessors'][index]
    view = gltf['bufferViews'][accessor['bufferView']]
    kind = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}[accessor['componentType']]
    width = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[accessor['type']]
    start = view.get('byteOffset', 0) + accessor.get('byteOffset', 0)
    if view.get('byteStride', 0) not in (0, np.dtype(kind).itemsize * width):
        raise SystemExit('Interleaved buffers are not handled.')
    return np.frombuffer(binary, dtype=kind, count=accessor['count'] * width, offset=start).reshape(-1, width)


def read_image(gltf, binary, index):
    image = gltf['images'][index]
    if 'uri' in image:
        raw = base64.b64decode(image['uri'].split(',', 1)[1])
    else:
        view = gltf['bufferViews'][image['bufferView']]
        raw = binary[view.get('byteOffset', 0):view.get('byteOffset', 0) + view['byteLength']]
    return Image.open(io.BytesIO(raw)).convert('RGB')


def smooth_normals(positions, triangles):
    """Area-weighted normals, shared by every copy of a point the seams split."""
    _unique, weld = np.unique(positions, axis=0, return_inverse=True)
    weld = weld.reshape(-1)
    a, b, c = (positions[triangles[:, i]] for i in range(3))
    face = np.cross(b - a, c - a)
    summed = np.zeros((weld.max() + 1, 3), dtype=np.float64)
    for corner in range(3):
        np.add.at(summed, weld[triangles[:, corner]], face)
    normals = summed[weld]
    normals /= np.linalg.norm(normals, axis=1, keepdims=True) + 1e-12
    return normals.astype(np.float32)


def texel_heights(positions, uvs, triangles, size, samples=220, seed=7):
    """For each texel of the colour picture, how high up the figure it sits (0 feet, 1 crown)."""
    rng = np.random.default_rng(seed)
    low, high = positions[:, 1].min(), positions[:, 1].max()
    heights = np.full((size, size), -1.0, dtype=np.float32)
    facing = np.zeros((size, size), dtype=np.float32)
    a, b, c = (positions[triangles[:, i]] for i in range(3))
    face = np.cross(b - a, c - a)
    face /= np.linalg.norm(face, axis=1, keepdims=True) + 1e-12
    step = 4000
    for start in range(0, len(triangles), step):
        tri = triangles[start:start + step]
        r1 = np.sqrt(rng.random((len(tri), samples, 1), dtype=np.float32))
        r2 = rng.random((len(tri), samples, 1), dtype=np.float32)
        w = (1 - r1, r1 * (1 - r2), r1 * r2)
        y = sum(w[i] * positions[tri[:, i], 1][:, None, None] for i in range(3)).reshape(-1)
        t = sum(w[i] * uvs[tri[:, i]][:, None] for i in range(3)).reshape(-1, 2)
        u = np.clip((t[:, 0] % 1.0) * size, 0, size - 1).astype(np.int64)
        v = np.clip((t[:, 1] % 1.0) * size, 0, size - 1).astype(np.int64)
        heights[v, u] = (y - low) / (high - low)
        facing[v, u] = np.repeat(face[start:start + step, 2], samples)
    # Fill the few texels the sampling missed from their neighbours.
    for _ in range(3):
        missing = heights < 0
        if not missing.any():
            break
        best = heights.copy()
        best_facing = facing.copy()
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            shifted = np.roll(heights, (dy, dx), axis=(0, 1))
            take = missing & (shifted >= 0) & (best < 0)
            best[take] = shifted[take]
            best_facing[take] = np.roll(facing, (dy, dx), axis=(0, 1))[take]
        heights, facing = best, best_facing
    return heights, facing


def spread(mask, reach=5):
    """Grow a mask by a few texels and soften its edge, so no pale rim is left around it."""
    picture = Image.fromarray((np.clip(mask, 0, 1) * 255).astype(np.uint8))
    picture = picture.filter(ImageFilter.MaxFilter(reach)).filter(ImageFilter.GaussianBlur(1.2))
    return np.asarray(picture).astype(np.float32) / 255.0


def warm_skin(texture, heights, facing):
    rgb = np.asarray(texture).astype(np.float32) / 255.0
    high = rgb.max(axis=2)
    low = rgb.min(axis=2)
    saturation = np.where(high > 1e-4, (high - low) / np.maximum(high, 1e-4), 0)
    luma = rgb @ LUMA

    def ramp(x, a, b):
        return np.clip((x - a) / (b - a), 0, 1)

    # Bare skin in this kind of studio grade is a dark, nearly neutral grey.
    grey = 1 - ramp(saturation, 0.16, 0.30)
    body = ramp(heights, 0.10, 0.13)  # leaves shoes and socks alone
    skin = grey * body * ramp(luma, 0.07, 0.14) * (1 - ramp(luma, 0.50, 0.62))

    amount = skin[..., None]
    tinted = luma[..., None] * SKIN_TINT
    rgb = rgb * (1 - amount) + tinted * amount

    # Eyes and lips: the engine drew them as pale, colourless patches on the front of the
    # face. Paint the eyes dark and the lips a shade deeper than the skin around them.
    front = grey * ramp(facing, 0.0, 0.35) * ramp(luma, 0.33, 0.42)
    eyes = spread(front * ramp(heights, 0.893, 0.900) * (1 - ramp(heights, 0.925, 0.932)))
    lips = spread(front * ramp(heights, 0.845, 0.853) * (1 - ramp(heights, 0.868, 0.876)))
    # What is left of those pale patches (brow and lid edges) settles to the skin tone.
    rest = spread(grey * ramp(facing, 0.0, 0.35) * ramp(luma, 0.31, 0.37)
                  * ramp(heights, 0.845, 0.853) * (1 - ramp(heights, 0.935, 0.945)), reach=3)
    for mask, colour in ((rest, SKIN_TINT * 0.285), (eyes, EYE_COLOUR), (lips, LIP_COLOUR)):
        mask = mask[..., None]
        rgb = rgb * (1 - mask) + colour * mask
    amount = np.clip(skin + rest + eyes + lips, 0, 1)
    return Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)), float(amount.mean())


def write_glb(path, positions, normals, uvs, triangles, jpeg, name):
    indices = triangles.astype(np.uint16 if len(positions) < 65536 else np.uint32).reshape(-1)
    parts, views = [], []

    def add(raw, target=None):
        offset = sum(len(p) for p in parts)
        view = {'buffer': 0, 'byteOffset': offset, 'byteLength': len(raw)}
        if target:
            view['target'] = target
        views.append(view)
        parts.append(raw + b'\x00' * (-len(raw) % 4))
        return len(views) - 1

    v_pos = add(positions.astype('<f4').tobytes(), 34962)
    v_nor = add(normals.astype('<f4').tobytes(), 34962)
    v_uv = add(uvs.astype('<f4').tobytes(), 34962)
    v_idx = add(indices.tobytes(), 34963)
    v_img = add(jpeg)
    gltf = {
        'asset': {'version': '2.0', 'generator': 'avatar3d prepare-engine-scan'},
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': [{'mesh': 0, 'name': name}],
        'meshes': [{'name': name, 'primitives': [{
            'attributes': {'POSITION': 0, 'NORMAL': 1, 'TEXCOORD_0': 2}, 'indices': 3, 'material': 0}]}],
        'materials': [{'name': 'scan', 'pbrMetallicRoughness': {
            'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': 0.86}}],
        'textures': [{'sampler': 0, 'source': 0}],
        'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}],
        'images': [{'bufferView': v_img, 'mimeType': 'image/jpeg'}],
        'accessors': [
            {'bufferView': v_pos, 'componentType': 5126, 'count': len(positions), 'type': 'VEC3',
             'min': positions.min(0).tolist(), 'max': positions.max(0).tolist()},
            {'bufferView': v_nor, 'componentType': 5126, 'count': len(normals), 'type': 'VEC3'},
            {'bufferView': v_uv, 'componentType': 5126, 'count': len(uvs), 'type': 'VEC2'},
            {'bufferView': v_idx, 'componentType': 5123 if indices.dtype == np.uint16 else 5125,
             'count': len(indices), 'type': 'SCALAR'},
        ],
        'bufferViews': views,
        'buffers': [{'byteLength': sum(len(p) for p in parts)}],
    }
    text = json.dumps(gltf, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    binary = b''.join(parts)
    total = 12 + 8 + len(text) + 8 + len(binary)
    with open(path, 'wb') as out:
        out.write(struct.pack('<4sII', b'glTF', 2, total))
        out.write(struct.pack('<I4s', len(text), b'JSON'))
        out.write(text)
        out.write(struct.pack('<I4s', len(binary), b'BIN\x00'))
        out.write(binary)
    return total


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if len(args) != 2:
        raise SystemExit(__doc__)
    source, target = args
    gltf, binary = read_glb(source)
    primitive = gltf['meshes'][0]['primitives'][0]
    positions = read_accessor(gltf, binary, primitive['attributes']['POSITION']).astype(np.float32)
    uvs = read_accessor(gltf, binary, primitive['attributes']['TEXCOORD_0']).astype(np.float32)
    triangles = read_accessor(gltf, binary, primitive['indices']).astype(np.int64).reshape(-1, 3)
    material = gltf['materials'][primitive['material']]['pbrMetallicRoughness']
    texture = read_image(gltf, binary, gltf['textures'][material['baseColorTexture']['index']]['source'])

    if '--warm-skin' in sys.argv:
        heights, facing = texel_heights(positions, uvs, triangles, texture.size[0])
        texture, share = warm_skin(texture, heights, facing)
        print(f'skin correction touched {share:.1%} of the colour picture')

    packed = io.BytesIO()
    texture.save(packed, 'JPEG', quality=88, optimize=True, subsampling=1)
    total = write_glb(target, positions, smooth_normals(positions, triangles), uvs, triangles,
                      packed.getvalue(), 'scan')
    print(f'{target}: {total} bytes, {len(positions)} points, {len(triangles)} triangles, '
          f'colour picture {texture.size[0]}x{texture.size[1]} ({len(packed.getvalue())} bytes)')


if __name__ == '__main__':
    main()
