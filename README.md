# Avatar 3D

A phone-first viewer for full-body 3D scans. Open a link, turn the figure through 360 degrees,
zoom into the face, and keep it on the home screen like an app. A second screen takes four guided
photos of a person with the phone's camera and turns them into a new avatar.

It is a proof of concept for one question: does a scanned person look good, and feel good to
handle, on a visitor's own phone? There is no account, no branding layer and no tracking.

## What a visitor can do

- Drag to turn, pinch to zoom, double-tap to zoom to a spot, two fingers to move.
- Use the angle dial under the figure to turn it precisely, or let it spin by itself.
- Jump between the full figure and the face.
- Switch between the scan in colour and a one-colour "figurine" finish, which previews how the
  scan would read as a printed statuette.
- Add it to the home screen. Scans that were opened once open again without a connection.
- Read it in English or Spanish.

## Run it

Needs Node 22.18 or newer.

```bash
npm install
npm run dev      # the app, at http://localhost:5173
npm run build    # type check and production build into dist/
npm test         # unit tests
```

To try it on a phone on the same Wi-Fi: `npm run dev -- --host`, then open the address it prints.
The camera step and "Add to home screen" need https, so use a real host for those (see
[docs/deploy.md](docs/deploy.md)).

## Show a real scan

1. Export the scan as a single `.glb` file (see "What makes a scan look good" below).
2. Put it in `public/avatars/`.
3. Add an entry to `public/avatars/index.json`:

   ```json
   { "id": "team-01", "file": "team-01.glb", "title": { "en": "Team scan", "es": "Escaneo del equipo" }, "frontDeg": 0 }
   ```

   `frontDeg` turns the scan so the person faces the viewer at 000°. Set `"default"` to the id
   that should open when the link names no scan.
4. Each scan has its own link: `https://your-site.example/?a=team-01`.

To look at a file without publishing anything, open the info sheet (the "i" button) and choose
"Open a file", or drop a `.glb` on the page. The file stays on the device.

### What makes a scan look good on a phone

| | Target |
|---|---|
| Format | glTF binary (`.glb`), metres, Y up, feet near the origin |
| Size | 5 to 15 MB. Above 25 MB, phones on mobile data wait too long |
| Triangles | 100,000 to 500,000 |
| Textures | One 2K or 4K colour map. A normal map helps the figurine finish |
| Compression | Draco, Meshopt and KTX2 are all supported and decoded on the phone |

The viewer normalises every scan to the same height on the turntable, so scans from different
rigs look consistent side by side.

## Create an avatar from phone photos

"New scan" guides the person holding the phone through four photos: front, left side, back,
right side. Only the front is required. There are two ways the photos become a figure.

### On the phone itself (the default)

With no avatar service connected, the figure is built in the phone's browser. Nothing is
uploaded: the photos never leave the device.

1. A cut-out model finds the person in the front photo.
2. A depth model estimates how near each part of the body is.
3. The app shapes a closed figure from the outline and the depth, and paints it. The front is
   the photo itself, so skin, face and clothes are the person's own. The back comes from the
   back photo when one was taken, and is filled in from the front otherwise.

The two models run with Transformers.js. The library comes from the jsDelivr CDN and the model
files from Hugging Face's file host, about 45 MB on the first run, after which the browser
keeps them. Phones with WebGPU use it; the rest fall back to WebAssembly, which is slower.
Add `?engine=wasm` or `?engine=webgpu` to the link to force one.

What to expect: a figure with real volume that reads well from the front and from three
quarters. It is a relief with two sides rather than a full scan, so a pure side view is
approximate and hidden parts are guessed. "Use a sample photo" tries the step without a camera.

### Through the avatar service

The service in `server/` hands the photos to a full 3D engine, which gives a true 360 degree
model. It holds the API key, so the key never reaches a phone. It is switched off until you
connect it:

1. Set up the service: [server/README.md](server/README.md).
2. Put its address in `public/config.json`:

   ```json
   { "generationEndpoint": "https://avatar-service.your-site.example" }
   ```

With an address set, "Create avatar" sends the photos there instead of building on the phone.

How the pieces fit, the engine that is connected today, and what is still unproven:
[docs/generation.md](docs/generation.md).

## What is in here

```
index.html            the one page
src/main.ts           wires the page together
src/viewer.ts         the 3D stage: lights, turntable, camera, gestures, finishes
src/dial.ts           the angle dial
src/capture.ts        the four guided photos
src/onphone/          builds a figure from a photo in the browser, with no server
src/generate.ts       talks to the avatar service
src/catalog.ts        which scan a link opens
src/i18n.ts           English and Spanish
public/avatars/       scans and their list
public/samples/       the sample photo for trying the photo step
public/config.json    address of the avatar service
server/               the avatar service
scripts/              builds the sample figure and the icons
tests/                unit tests
docs/                 generation, hosting, licences
```

## What has been checked

- Type check, production build and 56 unit tests pass (`npm run build`, `npm test`).
- A test starts the real page script against the real `index.html` with the 3D engine replaced
  by a stand-in: the sample opens, the deck controls, the language switch and the photo step
  all respond as labelled.
- The sample figure loads in the same glTF loader the app uses: 30,744 triangles, 1.83 m tall,
  feet on the ground.
- The service was run locally with its test engine: a job goes from queued to done and hands
  back a valid `.glb`.
- Requests to Tencent are signed exactly as Tencent's own SDK signs them (a test pins the
  signature).
- The on-phone figure code is tested on made-up input: the figure comes out closed, one unit
  tall, with the front and the back painted from their own halves of the colour picture, and
  it packs into a `.glb` the glTF reader accepts.
- The on-phone step was run on the published site in desktop Chrome with the sample photo.
  With the models already downloaded, the figure appears in about 3 seconds on the graphics
  chip and about 5 seconds on the processor alone. From the front and at three quarters it
  looks like the photo, with real volume; from the side it reads as a relief; the back is
  filled in, or taken from the back photo when there is one.
- The published site (<https://runpatrick23.github.io/3d-view/>) was opened in desktop Chrome:
  the sample figure draws and turns on the turntable, and the Face view, the Figurine finish
  and the photo step all respond. The layout was also checked in a 500 pixel wide window.

Not yet done:

- A pass on real phones (iPhone Safari and Android Chrome). So far the published site has only
  been looked at in desktop Chrome.
- A live run against Tencent's API. It needs an API key, and it settles the open points listed
  in `server/README.md`.

## The sample figure

The app ships with one stand-in: a jointed wooden lay figure, generated by
`scripts/build-sample.mjs`. It contains no third-party material. It is there so the viewer has
something to show until the first real scan replaces it.

Licences of everything the app builds on: [docs/licences.md](docs/licences.md).
