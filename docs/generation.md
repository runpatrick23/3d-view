# From phone photos to an avatar

```
phone                        avatar service (server/)            3D engine
-----                        ------------------------            ---------
four guided photos   --->    checks size, type and origin  --->  builds the model
progress             <---    asks the engine for the state <---
finished .glb        <---    passes the file through        <---
```

## On the phone

- Four photos, taken with the phone's own camera app: front (required), left side, back, right side.
  Each one has a small plan drawing that shows where to stand.
- The guidance that matters most for quality: a plain wall, even light, the whole person in
  frame from head to feet, arms slightly away from the body, the same pose in all four.
- Each photo is reduced to at most 2048 px and 1.6 MB before it is sent.
- The person can choose the finish first: colour, or the untextured figurine.

## The engine connected today

Tencent HY 3D, through Tencent Cloud's API. It takes one main image plus optional left, back and
right views and returns a textured model. It is the only one of the five sources reviewed for
this project that can be called today:

| Source | State in December 2026 | Use here |
|---|---|---|
| Tencent Hy3D 3.6 | Released. Web tool, and an API on Tencent Cloud billed in credits | Connected in `server/src/tencent.ts` |
| HeadAnything | Research page. Code announced, not published. Heads only | None yet. A candidate for sharper faces later |
| NVIDIA M2R | Research page. No code or service | None |
| Entity3R | Repository exists, code not yet published | None yet |
| Ai2 Molmo 3 | Open model that understands images. It does not build 3D | Could check photos before they are sent (is the whole person in frame?) |

The API reference used for this build lists model versions 3.0 and 3.1. Whether 3.6 can be chosen
through the API is something the console of a live account will show (`HY3D_MODEL`).

The engine sits behind one small interface (`server/src/engine.ts`), so a second engine can be
added without touching the app.

## What to expect from four photos

Four phone photos give a convincing likeness in shape and clothing. They do not give what a
scanning rig gives: the engine fills in what the photos do not show, so fine facial detail and
the sides between the four views are partly invented. For the visitor product, the realistic
routes to "high end" are more views, a short video orbit, or a dedicated head pass merged with
the body. The capture screen and the service were built so that those can be added.

## Photos of people

When the service is on, the photos leave the phone and go to Tencent Cloud for processing.
Before real visitors use it, three things are worth settling: what visitors are told and agree
to, how long Tencent keeps the photos and models under your contract, and the rules for
photographing children.
