# Avatar service

Takes the photos from the app, asks a 3D engine to build the avatar, and hands the finished
`.glb` back. It exists so that the engine's API key stays on a server and never reaches a phone.

```
POST /jobs            photos (front, left, back, right) and finish  ->  { "id": "…" }
GET  /jobs/:id        ->  { "status": "queued" | "running" | "done" | "failed" }
GET  /jobs/:id/model  ->  the .glb
GET  /health          ->  { "ok": true, "engine": "tencent", "accessCode": true }
```

The service keeps nothing: no photos, no models, no list of jobs. The engine keeps a finished
model for about a day, and the app downloads it straight away.

## Try it without an engine

```bash
cp server/.env.example server/.env      # set ENGINE=sample
npm run server                          # http://localhost:8787
npm run dev                             # the app, in a second terminal
```

Set `"generationEndpoint": "http://localhost:8787"` in `public/config.json`. "Create avatar"
now runs the whole flow and hands back the sample figure after a few seconds.

## Connect Tencent HY 3D

These steps belong to the account owner:

1. A Tencent Cloud (international) account, with its identity check completed.
2. In the console, open Tencent HY 3D, accept its terms and switch the service on.
3. Create an API key (a SecretId and a SecretKey).
4. Put both in `server/.env` (local) or in the host's secret store (deployed). Never in the
   app, in `public/config.json`, or in the repository.

Then set `ENGINE=tencent` and start the service.

### Settings

| Name | Meaning |
|---|---|
| `ENGINE` | `tencent`, or `sample` for a wiring test |
| `TENCENT_SECRET_ID`, `TENCENT_SECRET_KEY` | The API key |
| `TENCENT_REGION` | Region the requests are sent to. `ap-singapore` by default; use the region the console shows for HY 3D |
| `HY3D_EDITION` | `pro` sends every photo. `rapid` sends the front photo only |
| `HY3D_MODEL` | Model version for `pro`, for example `3.1`. Empty lets Tencent choose |
| `HY3D_FACE_COUNT` | Triangles in the finished model. 300000 by default |
| `HY3D_SWAP_SIDES` | `1` swaps the left and right photos (see below) |
| `ALLOWED_ORIGINS` | Web addresses that may use the service, separated by commas |
| `ACCESS_CODE` | If set, the app asks for this code before it creates an avatar |

Set `ACCESS_CODE` before the app is reachable by anyone outside the team. Every avatar costs
credits on the Tencent account, and without a code anyone with the link can spend them.

### What the first live run has to settle

The connection was built from Tencent's API reference and tested against a stand-in. Three
things can only be confirmed with a real key:

- **Which file comes back.** The app needs a `.glb`. If the `pro` edition returns another
  format, the job reports that clearly; `HY3D_EDITION=rapid` asks for a `.glb` by name, at
  the cost of using the front photo only.
- **Left and right.** The app labels the photos by the person's own left and right. If the
  first avatar has its sides mirrored, set `HY3D_SWAP_SIDES=1`.
- **Region and model version.** Use the values the console shows for the account.

## Put it on a server

Any host that runs Node 22.18 or newer: `npm run server`, with the settings above as
environment variables.

Cloudflare Workers: copy `server/wrangler.example.toml` to `server/wrangler.toml`, store the
keys with `npx wrangler secret put …`, then `npx wrangler deploy` from `server/`.

## Another engine

`src/engine.ts` defines what an engine has to do: accept the photos and return a job id, and
answer what state a job is in. `src/tencent.ts` is one implementation. A second one (a
self-hosted model, or another vendor) is a new file and one line in `buildEngine`.
