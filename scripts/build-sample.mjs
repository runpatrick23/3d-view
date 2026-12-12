// Builds the stand-in figure that ships with the viewer: a jointed wooden
// lay figure of the kind artists draw from. It is generated here from simple
// shapes, so it carries no third-party licence, and it is replaced by a real
// scan without any change to the app.
//
//   npm run sample
//
// Writes public/avatars/sample-figure.glb and updates public/avatars/index.json.

import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Document, NodeIO } from '@gltf-transform/core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'public/avatars');
const DEG = Math.PI / 180;
const AROUND = 30; // segments around every limb

// ------------------------------------------------------------------ shapes

/** A limb turned on a lathe: [radius, distance below the joint] pairs. */
function limb(profile) {
  const points = profile.map(([radius, down]) => new THREE.Vector2(radius, -down));
  const smooth = new THREE.SplineCurve(points).getPoints(profile.length * 3);
  for (const point of smooth) point.x = Math.max(point.x, 0.0001);
  // The lathe wants its outline drawn upward, or the surface faces inward.
  return new THREE.LatheGeometry(smooth.reverse(), AROUND);
}

/** A turned form with its own height axis, for the chest, hips and head. */
function turned(profile) {
  const points = profile.map(([radius, y]) => new THREE.Vector2(radius, y));
  const smooth = new THREE.SplineCurve(points).getPoints(profile.length * 4);
  for (const point of smooth) point.x = Math.max(point.x, 0.0001);
  return new THREE.LatheGeometry(smooth, AROUND);
}

const ball = (radius) => new THREE.SphereGeometry(radius, AROUND, 16);

// ---------------------------------------------------------------- skeleton

const parts = { wood: [], joint: [] };

function joint(parent, x, y, z, rx = 0, ry = 0, rz = 0) {
  const node = new THREE.Object3D();
  node.position.set(x, y, z);
  node.rotation.set(rx * DEG, ry * DEG, rz * DEG, 'ZXY');
  parent.add(node);
  return node;
}

function attach(node, material, geometry, move = [0, 0, 0], scale = [1, 1, 1], turn = [0, 0, 0]) {
  const mesh = new THREE.Object3D();
  mesh.position.set(...move);
  mesh.scale.set(...scale);
  mesh.rotation.set(turn[0] * DEG, turn[1] * DEG, turn[2] * DEG);
  mesh.userData = { geometry, material };
  node.add(mesh);
}

const figure = new THREE.Object3D();

// Hips. The weight rests on the figure's right leg, so the hips tip and shift.
const hips = joint(figure, 0.012, 0.955, 0, 0, -4, -4);
attach(
  hips,
  'wood',
  turned([
    [0.0, -0.105],
    [0.07, -0.1],
    [0.128, -0.055],
    [0.142, 0.0],
    [0.128, 0.06],
    [0.1, 0.105],
    [0.0, 0.11],
  ]),
  [0, 0, 0],
  [1, 1, 0.74],
);

// Waist ball, then the chest leaning back the other way.
const waist = joint(hips, 0, 0.125, 0, 2, 4, 7);
attach(waist, 'joint', ball(0.082), [0, 0, 0], [1, 0.9, 0.86]);
const chest = joint(waist, 0, 0.03, 0);
attach(
  chest,
  'wood',
  turned([
    [0.0, 0.0],
    [0.085, 0.005],
    [0.118, 0.05],
    [0.158, 0.17],
    [0.172, 0.26],
    [0.15, 0.335],
    [0.085, 0.375],
    [0.0, 0.385],
  ]),
  [0, 0, 0],
  [1, 1, 0.7],
);

// Neck and head, turned a little toward the raised hand.
const neck = joint(chest, 0, 0.375, 0.004, 4, -10, -3);
attach(neck, 'joint', ball(0.046), [0, 0.012, 0]);
attach(neck, 'wood', new THREE.CylinderGeometry(0.034, 0.038, 0.07, AROUND, 1), [0, 0.05, 0]);
const head = joint(neck, 0, 0.085, 0, -3, -8, 4);
attach(
  head,
  'wood',
  turned([
    [0.0, 0.0],
    [0.05, 0.004],
    [0.08, 0.045],
    [0.097, 0.12],
    [0.094, 0.175],
    [0.066, 0.222],
    [0.0, 0.235],
  ]),
  [0, 0, 0.008],
  [0.86, 1, 1.02],
);

/** One arm: shoulder ball, upper arm, elbow, forearm, wrist and an open hand. */
function arm(side, shoulder, elbowBend, wrist) {
  const s = joint(chest, side * 0.196, 0.3, 0, ...shoulder);
  attach(s, 'joint', ball(0.056));
  attach(
    s,
    'wood',
    limb([
      [0.036, 0.0],
      [0.047, 0.05],
      [0.045, 0.15],
      [0.036, 0.27],
      [0.03, 0.285],
    ]),
  );
  const e = joint(s, 0, -0.285, 0, ...elbowBend);
  attach(e, 'joint', ball(0.04));
  attach(
    e,
    'wood',
    limb([
      [0.03, 0.0],
      [0.041, 0.045],
      [0.038, 0.12],
      [0.027, 0.245],
      [0.023, 0.255],
    ]),
  );
  const w = joint(e, 0, -0.258, 0, ...wrist);
  attach(w, 'joint', ball(0.027));
  attach(w, 'wood', ball(0.05), [0, -0.078, 0], [0.9, 1.5, 0.42]);
  // Thumb, so the hand reads as a hand from any side.
  attach(w, 'wood', ball(0.02), [side * -0.04, -0.05, 0.004], [0.75, 1.7, 0.7], [0, 0, side * -28]);
}

// The figure's right arm (on the viewer's left) is raised in a wave.
arm(-1, [10, 0, -104], [-8, 0, -80], [0, 24, -6]);
// The left arm hangs, a little away from the body.
arm(1, [6, 0, 13], [-16, 0, 4], [0, -20, 4]);

/** One leg: hip ball, thigh, knee, shin, ankle and foot. */
function leg(side, hip, kneeBend, ankle) {
  const h = joint(hips, side * 0.086, -0.045, 0, ...hip);
  attach(h, 'joint', ball(0.07));
  attach(
    h,
    'wood',
    limb([
      [0.05, 0.0],
      [0.079, 0.06],
      [0.074, 0.18],
      [0.056, 0.36],
      [0.045, 0.4],
    ]),
  );
  const k = joint(h, 0, -0.405, 0, ...kneeBend);
  attach(k, 'joint', ball(0.051));
  attach(
    k,
    'wood',
    limb([
      [0.04, 0.0],
      [0.055, 0.07],
      [0.053, 0.16],
      [0.036, 0.37],
      [0.03, 0.395],
    ]),
  );
  const a = joint(k, 0, -0.4, 0, ...ankle);
  attach(a, 'joint', ball(0.035));
  attach(a, 'wood', new RoundedBoxGeometry(0.096, 0.066, 0.232, 4, 0.03), [0, -0.052, 0.058]);
}

// Standing leg, close to upright under the hips.
leg(-1, [1, -8, 1], [2, 0, 0], [-3, 0, 3]);
// Free leg: set out to the side, knee eased, toes turned out.
leg(1, [-9, 16, 13], [15, 0, 0], [-6, 0, -9]);

// ------------------------------------------------------------ bake to mesh

figure.updateMatrixWorld(true);
figure.traverse((node) => {
  const { geometry, material } = node.userData;
  if (!geometry) return;
  const baked = geometry.clone().applyMatrix4(node.matrixWorld);
  parts[material].push(baked.index ? baked.toNonIndexed() : baked);
});

// Stand the figure on the ground, centred, whatever the pose did.
const bounds = new THREE.Box3();
for (const geometry of [...parts.wood, ...parts.joint]) {
  geometry.computeBoundingBox();
  bounds.union(geometry.boundingBox);
}
const shift = new THREE.Matrix4().makeTranslation(
  -(bounds.min.x + bounds.max.x) / 2,
  -bounds.min.y,
  -(bounds.min.z + bounds.max.z) / 2,
);
const merged = {};
for (const key of Object.keys(parts)) {
  merged[key] = mergeVertices(mergeGeometries(parts[key].map((geometry) => geometry.applyMatrix4(shift))), 1e-5);
  merged[key].computeBoundingBox();
}

// ----------------------------------------------------------------- texture

/** Writes an 8-bit RGB PNG without any image library. */
function png(width, height, rgb) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body) >>> 0, body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    rgb.copy(rows, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Pale beech with a quiet grain that runs along each limb. */
function woodTexture(width, height) {
  let seed = 20261211;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const waves = Array.from({ length: 7 }, (_, i) => ({
    cycles: [3, 5, 8, 13, 21, 34, 55][i],
    phase: random() * Math.PI * 2,
    drift: (random() - 0.5) * 3.2,
    weight: [0.9, 0.7, 0.55, 0.42, 0.3, 0.2, 0.12][i],
  }));
  const flecks = new Float32Array(width * height);
  for (let i = 0; i < flecks.length; i += 1) flecks[i] = random() - 0.5;

  const light = [226, 198, 160];
  const dark = [186, 148, 106];
  const rgb = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    const v = y / height;
    for (let x = 0; x < width; x += 1) {
      const u = x / width;
      let grain = 0;
      for (const wave of waves) {
        // Whole cycles around the limb keep the seam invisible.
        grain += wave.weight * Math.sin(u * wave.cycles * Math.PI * 2 + wave.phase + Math.sin(v * Math.PI * 2 + wave.phase) * wave.drift);
      }
      // Short flecks stretched along the limb, as in beech.
      const fleck = flecks[((y >> 4) * 16 * width + x) % flecks.length] * 0.5 + flecks[y * width + x] * 0.22;
      const tone = Math.min(1, Math.max(0, 0.34 + grain * 0.13 + fleck * 0.34));
      const at = (y * width + x) * 3;
      for (let c = 0; c < 3; c += 1) rgb[at + c] = Math.round(light[c] + (dark[c] - light[c]) * tone);
    }
  }
  return png(width, height, rgb);
}

// --------------------------------------------------------------- write glb

const srgb = (hex) => {
  const colour = new THREE.Color(hex);
  return [colour.r, colour.g, colour.b, 1];
};

const doc = new Document();
doc.getRoot().getAsset().generator = 'avatar-3d-viewer sample builder';
doc.getRoot().getAsset().copyright = 'Stand-in figure made for this project. No third-party content.';
const buffer = doc.createBuffer();

const wood = doc
  .createMaterial('wood')
  .setBaseColorTexture(doc.createTexture('grain').setImage(woodTexture(512, 512)).setMimeType('image/png'))
  .setRoughnessFactor(0.58)
  .setMetallicFactor(0);
const jointWood = doc.createMaterial('joint').setBaseColorFactor(srgb(0xb78c5f)).setRoughnessFactor(0.5).setMetallicFactor(0);

function primitive(geometry, material) {
  const count = geometry.attributes.position.count;
  const indices = geometry.index
    ? Uint32Array.from(geometry.index.array)
    : Uint32Array.from({ length: count }, (_, i) => i);
  const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  return doc
    .createPrimitive()
    .setAttribute('POSITION', accessor('VEC3', Float32Array.from(geometry.attributes.position.array)))
    .setAttribute('NORMAL', accessor('VEC3', Float32Array.from(geometry.attributes.normal.array)))
    .setAttribute('TEXCOORD_0', accessor('VEC2', Float32Array.from(geometry.attributes.uv.array)))
    .setIndices(accessor('SCALAR', count > 65535 ? indices : Uint16Array.from(indices)))
    .setMaterial(material);
}

const mesh = doc.createMesh('lay figure').addPrimitive(primitive(merged.wood, wood)).addPrimitive(primitive(merged.joint, jointWood));
doc.createScene('sample').addChild(doc.createNode('lay figure').setMesh(mesh));

const glb = await new NodeIO().writeBinary(doc);
mkdirSync(outDir, { recursive: true });
writeFileSync(resolve(outDir, 'sample-figure.glb'), glb);

// ----------------------------------------------------------------- catalog

const catalogPath = resolve(outDir, 'index.json');
const catalog = existsSync(catalogPath) ? JSON.parse(readFileSync(catalogPath, 'utf8')) : { default: 'sample', avatars: [] };
const entry = {
  id: 'sample',
  file: 'sample-figure.glb',
  title: { en: 'Sample figure', es: 'Figura de muestra' },
  sample: true,
  frontDeg: 0,
  bytes: glb.byteLength,
  credit: 'Stand-in lay figure generated by scripts/build-sample.mjs',
};
catalog.avatars = [entry, ...catalog.avatars.filter((avatar) => avatar.id !== 'sample')];
catalog.default ??= 'sample';
writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`);

const size = new THREE.Box3().union(merged.wood.boundingBox).union(merged.joint.boundingBox).getSize(new THREE.Vector3());
const triangles = (merged.wood.index.count + merged.joint.index.count) / 3;
console.log(
  `sample-figure.glb  ${(glb.byteLength / 1024).toFixed(0)} KB  ${triangles} triangles  ` +
    `${size.x.toFixed(2)} x ${size.y.toFixed(2)} x ${size.z.toFixed(2)} m`,
);
