# Licences

Everything the app ships is open source under a permissive licence, or was made for this project.

| Part | Licence |
|---|---|
| three.js (3D engine, loaders, controls) | MIT |
| Draco decoder (bundled with three.js) | Apache 2.0 |
| Basis Universal transcoder (bundled with three.js) | Apache 2.0 |
| Meshopt decoder (bundled with three.js) | MIT |
| Workbox (offline support) | MIT |
| Archivo typeface | SIL Open Font License 1.1 |
| IBM Plex Mono typeface | SIL Open Font License 1.1 |
| Sample figure, icons, interface | Made for this project |
| Transformers.js (runs the models in the browser, loaded from jsDelivr) | Apache 2.0 |
| ONNX Runtime Web (loaded by Transformers.js from jsDelivr) | MIT |
| MODNet cut-out model (`Xenova/modnet`, loaded from Hugging Face) | Apache 2.0 |
| Depth Anything V2 Small depth model (`onnx-community/depth-anything-v2-small`, loaded from Hugging Face) | Apache 2.0 |
| Sample person (`sample-person-2.glb`) | See below |

Build tools (Vite, TypeScript, Vitest, vite-plugin-pwa, glTF Transform) are MIT or Apache 2.0
and are not part of what visitors download.

Avatars created through Tencent HY 3D are covered by Tencent Cloud's terms for that service,
which the account owner accepts when switching it on.

## The sample person

`public/avatars/sample-person-2.glb` shows a real person, so its sources are written down here.

- **Photo:** "A man stands inside a bright white box" by Ben Iwara (@1hundredimages) on Unsplash,
  used under the Unsplash License (free to use and to modify, also commercially).
- **3D:** made from that one photo on 12 December 2026 with Tencent's Hunyuan3D-2.1 demo on
  Hugging Face. The sides and the back are the engine's estimate.
- **Changes:** `scripts/prepare-engine-scan.py --warm-skin` dropped the metal and roughness
  picture, added smooth normals, undid the photo's cool studio grade on bare skin, and repainted
  the eyes and lips, which the engine had left as pale, colourless patches.

`public/samples/person.jpg` is the same photograph, offered by "Use a sample photo" to try the
photo step without a camera.

The Unsplash License covers the photograph. It does not say the person in it agreed to being
shown as a 3D figure, so treat these files as a stand-in for demonstrations and replace them with a
scan of someone who agreed before the proof is shown widely.

This repository has no licence file of its own, which means all rights are reserved.
