/**
 * The avatar service: a small HTTP API between the web app and the engine
 * that builds the 3D model. It keeps the engine's keys off the phone.
 *
 *   POST /jobs              photos in, job id out
 *   GET  /jobs/:id          how far along the job is
 *   GET  /jobs/:id/model    the finished .glb
 *   GET  /health            whether the service is configured
 *
 * It is written against web standards only (Request, Response, fetch), so the
 * same code runs on Node, Cloudflare Workers, Deno or Bun.
 */

import { EngineError, sampleEngine, type Engine, type Finish, type Photo, type ShotView } from './engine.ts';
import { tencentEngine } from './tencent.ts';

export interface Env {
  /** tencent (default) or sample. */
  ENGINE?: string;
  TENCENT_SECRET_ID?: string;
  TENCENT_SECRET_KEY?: string;
  TENCENT_REGION?: string;
  TENCENT_HOST?: string;
  HY3D_EDITION?: string;
  HY3D_MODEL?: string;
  HY3D_FACE_COUNT?: string;
  HY3D_SWAP_SIDES?: string;
  /** Model the sample engine hands back. */
  SAMPLE_MODEL_URL?: string;
  /** Web addresses allowed to use the service, separated by commas. */
  ALLOWED_ORIGINS?: string;
  /** When set, every call must carry it. Strongly advised on a public address. */
  ACCESS_CODE?: string;
}

export interface Deps {
  fetch: typeof fetch;
  now: () => number;
  engine?: Engine;
}

const VIEWS: ShotView[] = ['front', 'left', 'back', 'right'];
const MAX_PHOTO_BYTES = 1_700_000;
const MAX_BODY_BYTES = 8_000_000;

export function buildEngine(env: Env, deps: Deps): Engine | null {
  if (deps.engine) return deps.engine;
  if ((env.ENGINE ?? 'tencent') === 'sample') {
    return env.SAMPLE_MODEL_URL ? sampleEngine(env.SAMPLE_MODEL_URL, deps.now) : null;
  }
  if (!env.TENCENT_SECRET_ID || !env.TENCENT_SECRET_KEY) return null;
  const faces = Number(env.HY3D_FACE_COUNT);
  return tencentEngine({
    secretId: env.TENCENT_SECRET_ID,
    secretKey: env.TENCENT_SECRET_KEY,
    region: env.TENCENT_REGION || 'ap-singapore',
    host: env.TENCENT_HOST,
    edition: env.HY3D_EDITION === 'rapid' ? 'rapid' : 'pro',
    model: env.HY3D_MODEL,
    faceCount: Number.isFinite(faces) && faces >= 3000 && faces <= 1_500_000 ? Math.round(faces) : undefined,
    swapSides: env.HY3D_SWAP_SIDES === '1' || env.HY3D_SWAP_SIDES === 'true',
    fetch: deps.fetch,
    now: deps.now,
  });
}

function sameText(a: string, b: string): boolean {
  // Compares every character, so the time taken does not reveal where two codes differ.
  let difference = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return difference === 0;
}

export function createHandler(env: Env, overrides: Partial<Deps> = {}): (request: Request) => Promise<Response> {
  const deps: Deps = { fetch: overrides.fetch ?? fetch, now: overrides.now ?? Date.now, engine: overrides.engine };
  const engine = buildEngine(env, deps);
  const origins = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  function cors(request: Request): Record<string, string> {
    const origin = request.headers.get('origin');
    const headers: Record<string, string> = { vary: 'Origin' };
    if (origins.includes('*')) headers['access-control-allow-origin'] = '*';
    else if (origin && origins.includes(origin)) headers['access-control-allow-origin'] = origin;
    return headers;
  }

  function json(request: Request, status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors(request) },
    });
  }

  function allowed(request: Request): boolean {
    if (!env.ACCESS_CODE) return true;
    const given = request.headers.get('authorization') ?? '';
    return given.startsWith('Bearer ') && sameText(given.slice(7), env.ACCESS_CODE);
  }

  async function createJob(request: Request): Promise<Response> {
    if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
      return json(request, 413, { error: 'The photos are too large.' });
    }
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return json(request, 400, { error: 'Send the photos as a form.' });
    }
    const photos: Photo[] = [];
    let total = 0;
    for (const view of VIEWS) {
      const file = form.get(view);
      if (!file || typeof file === 'string') continue;
      if (file.type !== 'image/jpeg' && file.type !== 'image/png') {
        return json(request, 415, { error: 'Photos must be JPEG or PNG.' });
      }
      if (file.size > MAX_PHOTO_BYTES) return json(request, 413, { error: 'A photo is too large.' });
      total += file.size;
      photos.push({ view, type: file.type, data: new Uint8Array(await file.arrayBuffer()) });
    }
    if (total > MAX_BODY_BYTES) return json(request, 413, { error: 'The photos are too large.' });
    if (!photos.some((photo) => photo.view === 'front')) return json(request, 400, { error: 'A front photo is required.' });
    const finish: Finish = form.get('finish') === 'figurine' ? 'figurine' : 'colour';
    const id = await engine!.submit(photos, { finish });
    return json(request, 202, { id });
  }

  async function sendModel(request: Request, id: string): Promise<Response> {
    const job = await engine!.query(id);
    if (job.status !== 'done' || !job.modelUrl) return json(request, 409, { error: 'The avatar is not ready.' });
    const address = new URL(job.modelUrl);
    const local = address.hostname === 'localhost' || address.hostname === '127.0.0.1';
    if (address.protocol !== 'https:' && !(local && address.protocol === 'http:')) {
      return json(request, 502, { error: 'The engine returned an unusable address.' });
    }
    const upstream = await deps.fetch(address, { redirect: 'follow' });
    if (!upstream.ok || !upstream.body) return json(request, 502, { error: 'The model could not be fetched.' });
    const headers: Record<string, string> = {
      'content-type': 'model/gltf-binary',
      'cache-control': 'private, max-age=3600',
      ...cors(request),
    };
    const length = upstream.headers.get('content-length');
    if (length && !upstream.headers.get('content-encoding')) headers['content-length'] = length;
    return new Response(upstream.body, { status: 200, headers });
  }

  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...cors(request),
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'authorization, content-type',
          'access-control-max-age': '86400',
        },
      });
    }

    if (path === '/health' && request.method === 'GET') {
      return json(request, 200, { ok: true, engine: engine?.name ?? null, accessCode: Boolean(env.ACCESS_CODE) });
    }

    // A browser on another site may not use the service; other callers need the access code.
    const origin = request.headers.get('origin');
    if (origin && !origins.includes('*') && !origins.includes(origin)) {
      return json(request, 403, { error: 'This site may not use the avatar service.' });
    }
    if (!allowed(request)) return json(request, 401, { error: 'Access code needed.' });
    if (!engine) return json(request, 503, { error: 'The avatar engine is not configured.' });

    try {
      if (path === '/jobs' && request.method === 'POST') return await createJob(request);

      const match = /^\/jobs\/([A-Za-z0-9-]{1,64})(\/model)?$/.exec(path);
      if (match && request.method === 'GET') {
        const id = match[1];
        if (!engine.validId(id)) return json(request, 404, { error: 'No such job.' });
        if (match[2]) return await sendModel(request, id);
        const job = await engine.query(id);
        return json(request, 200, { status: job.status, message: job.message });
      }
      return json(request, 404, { error: 'Not found.' });
    } catch (error) {
      if (error instanceof EngineError) {
        console.error(`engine error ${error.code}: ${error.message}`);
        return json(request, 502, { error: 'The avatar engine refused the request.', code: error.code });
      }
      console.error(error);
      return json(request, 500, { error: 'The avatar service failed.' });
    }
  };
}
