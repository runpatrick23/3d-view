import { describe, expect, it } from 'vitest';
import { createHandler, type Env } from '../server/src/handler.ts';
import { pickGlb, signedHeaders } from '../server/src/tencent.ts';
import { AccessCodeError, createJob, fetchModel, isServiceUrl, parseConfig, readJob, targetSize, waitForJob } from '../src/generate';

const ORIGIN = 'https://viewer.example';
const ENV: Env = {
  TENCENT_SECRET_ID: 'AKIDEXAMPLEEXAMPLEEXAMPLE',
  TENCENT_SECRET_KEY: 'ExampleSecretKeyForTestsOnly',
  TENCENT_REGION: 'ap-singapore',
  ALLOWED_ORIGINS: ORIGIN,
};

const jpeg = (bytes = 2048): Blob => new Blob([new Uint8Array(bytes).fill(7)], { type: 'image/jpeg' });

/** A stand-in for Tencent Cloud that records what it was sent. */
function fakeTencent(script: { status?: string; files?: unknown[]; error?: { Code: string; Message: string } } = {}) {
  const calls: Array<{ action: string; headers: Headers; body: Record<string, unknown> }> = [];
  const doFetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    if (url.startsWith('https://files.example/')) {
      return new Response(new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]), { headers: { 'content-type': 'application/octet-stream' } });
    }
    const headers = new Headers(init?.headers);
    const action = headers.get('x-tc-action') ?? '';
    calls.push({ action, headers, body: JSON.parse(String(init?.body)) });
    if (script.error) return Response.json({ Response: { Error: script.error, RequestId: 'r' } });
    if (action.startsWith('Submit')) return Response.json({ Response: { JobId: '1375367755519696896', RequestId: 'r' } });
    return Response.json({
      Response: { Status: script.status ?? 'RUN', ErrorCode: '', ErrorMessage: '', ResultFile3Ds: script.files ?? [], RequestId: 'r' },
    });
  }) as typeof fetch;
  return { calls, doFetch };
}

function photoForm(views: string[] = ['front', 'left', 'back', 'right'], finish = 'colour'): FormData {
  const form = new FormData();
  for (const view of views) form.append(view, jpeg(), `${view}.jpg`);
  form.append('finish', finish);
  return form;
}

describe('request signing', () => {
  it("matches the signature Tencent's own SDK produces for the same request", async () => {
    // Reference value computed with tencentcloud-sdk-nodejs-common (Sign.sign3) for these inputs.
    const headers = await signedHeaders({
      secretId: 'AKIDEXAMPLEEXAMPLEEXAMPLE',
      secretKey: 'ExampleSecretKeyForTestsOnly',
      host: 'hunyuan.intl.tencentcloudapi.com',
      action: 'QueryHunyuanTo3DProJob',
      region: 'ap-singapore',
      payload: JSON.stringify({ JobId: '1375367755519696896' }),
      timestamp: 1765500000,
    });
    expect(headers.Authorization).toBe(
      'TC3-HMAC-SHA256 Credential=AKIDEXAMPLEEXAMPLEEXAMPLE/2025-12-12/hunyuan/tc3_request, SignedHeaders=content-type;host, ' +
        'Signature=1e75cf2c6e4040d6a56f734e695c8de15847f827754602a9957550dab1a11cd6',
    );
    expect(headers['X-TC-Version']).toBe('2023-09-01');
  });
});

describe('the avatar service', () => {
  it('sends the front photo and the three side views to the engine', async () => {
    const tencent = fakeTencent();
    const handle = createHandler(ENV, { fetch: tencent.doFetch });
    const response = await handle(new Request('https://api.example/jobs', { method: 'POST', body: photoForm(), headers: { origin: ORIGIN } }));
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ id: '1375367755519696896' });
    expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);

    const [call] = tencent.calls;
    expect(call.action).toBe('SubmitHunyuanTo3DProJob');
    expect(call.headers.get('x-tc-region')).toBe('ap-singapore');
    expect(call.headers.get('authorization')).toMatch(/^TC3-HMAC-SHA256 Credential=AKIDEXAMPLEEXAMPLEEXAMPLE\//);
    expect(typeof call.body.ImageBase64).toBe('string');
    expect((call.body.MultiViewImages as Array<{ ViewType: string }>).map((view) => view.ViewType)).toEqual(['left', 'back', 'right']);
    expect(call.body.GenerateType).toBe('Normal');
    expect(call.body.EnablePBR).toBe(true);
    expect(call.body.FaceCount).toBe(300000);
    // The photo arrives intact.
    expect(atob(call.body.ImageBase64 as string).length).toBe(2048);
  });

  it('asks for the bare white model when the figurine finish is chosen', async () => {
    const tencent = fakeTencent();
    const handle = createHandler(ENV, { fetch: tencent.doFetch });
    await handle(new Request('https://api.example/jobs', { method: 'POST', body: photoForm(['front'], 'figurine') }));
    expect(tencent.calls[0].body.GenerateType).toBe('Geometry');
    expect(tencent.calls[0].body.MultiViewImages).toBeUndefined();
  });

  it('can swap the side views and use the rapid edition', async () => {
    const swapped = fakeTencent();
    await createHandler({ ...ENV, HY3D_SWAP_SIDES: '1' }, { fetch: swapped.doFetch })(
      new Request('https://api.example/jobs', { method: 'POST', body: photoForm() }),
    );
    expect((swapped.calls[0].body.MultiViewImages as Array<{ ViewType: string }>).map((view) => view.ViewType)).toEqual(['right', 'back', 'left']);

    const rapid = fakeTencent();
    await createHandler({ ...ENV, HY3D_EDITION: 'rapid' }, { fetch: rapid.doFetch })(
      new Request('https://api.example/jobs', { method: 'POST', body: photoForm() }),
    );
    expect(rapid.calls[0].action).toBe('SubmitHunyuanTo3DRapidJob');
    expect(rapid.calls[0].body.ResultFormat).toBe('GLB');
  });

  it('refuses a request without a front photo, or with something that is not a photo', async () => {
    const handle = createHandler(ENV, { fetch: fakeTencent().doFetch });
    const noFront = await handle(new Request('https://api.example/jobs', { method: 'POST', body: photoForm(['left']) }));
    expect(noFront.status).toBe(400);
    const form = new FormData();
    form.append('front', new Blob(['<svg/>'], { type: 'image/svg+xml' }), 'front.svg');
    expect((await handle(new Request('https://api.example/jobs', { method: 'POST', body: form }))).status).toBe(415);
    const heavy = new FormData();
    heavy.append('front', jpeg(1_800_000), 'front.jpg');
    expect((await handle(new Request('https://api.example/jobs', { method: 'POST', body: heavy }))).status).toBe(413);
  });

  it('reports progress and hands the finished model on', async () => {
    const running = createHandler(ENV, { fetch: fakeTencent({ status: 'RUN' }).doFetch });
    expect(await (await running(new Request('https://api.example/jobs/1375367755519696896'))).json()).toEqual({ status: 'running' });
    expect((await running(new Request('https://api.example/jobs/1375367755519696896/model'))).status).toBe(409);

    const done = createHandler(ENV, {
      fetch: fakeTencent({ status: 'DONE', files: [{ Type: 'OBJ', Url: 'https://files.example/a.zip' }, { Type: 'GLB', Url: 'https://files.example/a.glb' }] }).doFetch,
    });
    expect(await (await done(new Request('https://api.example/jobs/1375367755519696896'))).json()).toEqual({ status: 'done' });
    const model = await done(new Request('https://api.example/jobs/1375367755519696896/model', { headers: { origin: ORIGIN } }));
    expect(model.status).toBe(200);
    expect(model.headers.get('content-type')).toBe('model/gltf-binary');
    expect(model.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(new TextDecoder().decode((await model.arrayBuffer()).slice(0, 4))).toBe('glTF');
  });

  it('says plainly when a job failed or finished without a .glb', async () => {
    const failed = createHandler(ENV, { fetch: fakeTencent({ status: 'FAIL' }).doFetch });
    expect((await (await failed(new Request('https://api.example/jobs/1375367755519696896'))).json()).status).toBe('failed');
    const noGlb = createHandler(ENV, { fetch: fakeTencent({ status: 'DONE', files: [{ Type: 'OBJ', Url: 'https://files.example/a.zip' }] }).doFetch });
    expect((await (await noGlb(new Request('https://api.example/jobs/1375367755519696896'))).json()).status).toBe('failed');
  });

  it('keeps engine errors out of the answer', async () => {
    const handle = createHandler(ENV, { fetch: fakeTencent({ error: { Code: 'AuthFailure.SignatureFailure', Message: 'secret detail' } }).doFetch });
    const response = await handle(new Request('https://api.example/jobs', { method: 'POST', body: photoForm() }));
    expect(response.status).toBe(502);
    expect(JSON.stringify(await response.json())).not.toContain('secret detail');
  });

  it('turns other sites away and asks for the access code when one is set', async () => {
    const handle = createHandler({ ...ENV, ACCESS_CODE: 'park-2027' }, { fetch: fakeTencent().doFetch });
    const stranger = await handle(new Request('https://api.example/jobs/123456', { headers: { origin: 'https://elsewhere.example' } }));
    expect(stranger.status).toBe(403);
    expect(stranger.headers.get('access-control-allow-origin')).toBeNull();
    expect((await handle(new Request('https://api.example/jobs/123456', { headers: { origin: ORIGIN } }))).status).toBe(401);
    const wrong = await handle(new Request('https://api.example/jobs/123456', { headers: { origin: ORIGIN, authorization: 'Bearer park-2026' } }));
    expect(wrong.status).toBe(401);
    const right = await handle(new Request('https://api.example/jobs/123456', { headers: { origin: ORIGIN, authorization: 'Bearer park-2027' } }));
    expect(right.status).toBe(200);
  });

  it('answers preflight checks, unknown paths and odd job ids', async () => {
    const handle = createHandler(ENV, { fetch: fakeTencent().doFetch });
    const preflight = await handle(new Request('https://api.example/jobs', { method: 'OPTIONS', headers: { origin: ORIGIN } }));
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-headers')).toContain('authorization');
    expect((await handle(new Request('https://api.example/nothing'))).status).toBe(404);
    expect((await handle(new Request('https://api.example/jobs/not-a-job'))).status).toBe(404);
  });

  it('says so when no engine is configured', async () => {
    const handle = createHandler({ ALLOWED_ORIGINS: ORIGIN });
    expect((await handle(new Request('https://api.example/jobs', { method: 'POST', body: photoForm() }))).status).toBe(503);
    expect(await (await handle(new Request('https://api.example/health'))).json()).toEqual({ ok: true, engine: null, accessCode: false });
  });

  it('runs the sample engine through its queue, run and done stages', async () => {
    let clock = 1765500000000;
    const handle = createHandler(
      { ENGINE: 'sample', SAMPLE_MODEL_URL: 'https://files.example/sample.glb' },
      { fetch: fakeTencent().doFetch, now: () => clock },
    );
    const { id } = (await (await handle(new Request('https://api.example/jobs', { method: 'POST', body: photoForm(['front']) }))).json()) as { id: string };
    const state = async (): Promise<string> => ((await (await handle(new Request(`https://api.example/jobs/${id}`))).json()) as { status: string }).status;
    expect(await state()).toBe('queued');
    clock += 4000;
    expect(await state()).toBe('running');
    clock += 4000;
    expect(await state()).toBe('done');
  });
});

describe('the app and the service together', () => {
  it('creates a job, waits for it and downloads the model', async () => {
    let status = 'WAIT';
    const tencent = fakeTencent();
    const upstream = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const action = new Headers(init?.headers).get('x-tc-action') ?? '';
      if (action.startsWith('Query')) {
        const files = status === 'DONE' ? [{ Type: 'GLB', Url: 'https://files.example/a.glb' }] : [];
        const answer = Response.json({ Response: { Status: status, ResultFile3Ds: files, RequestId: 'r' } });
        status = status === 'WAIT' ? 'RUN' : 'DONE';
        return answer;
      }
      return tencent.doFetch(input, init);
    }) as typeof fetch;
    const handle = createHandler({ ...ENV, ACCESS_CODE: 'park-2027', ALLOWED_ORIGINS: '*' }, { fetch: upstream });

    const realFetch = globalThis.fetch;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => handle(new Request(input, init))) as typeof fetch;
    try {
      const photos = new Map([['front', jpeg()], ['back', jpeg()]] as const);
      await expect(createJob('https://api.example', new Map(photos), 'colour', null)).rejects.toBeInstanceOf(AccessCodeError);
      const id = await createJob('https://api.example', new Map(photos), 'colour', 'park-2027');
      expect(await readJob('https://api.example', id, 'park-2027')).toEqual({ status: 'queued', message: undefined });
      const seen: string[] = [];
      await waitForJob('https://api.example', id, 'park-2027', (state) => seen.push(state.status), undefined, 1);
      expect(seen).toEqual(['running', 'done']);
      const model = await fetchModel('https://api.example', id, 'park-2027');
      expect(new TextDecoder().decode(model.slice(0, 4))).toBe('glTF');
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('small rules', () => {
  it('picks the .glb among result files', () => {
    expect(pickGlb([{ Type: 'OBJ', Url: 'https://f.example/a.zip' }, { Type: 'glb', Url: 'https://f.example/a' }])).toBe('https://f.example/a');
    expect(pickGlb([{ Type: 'Image', Url: 'https://f.example/model.glb?sign=1' }])).toBe('https://f.example/model.glb?sign=1');
    expect(pickGlb([{ Type: 'GLB', Url: 'http://f.example/a.glb' }])).toBeUndefined();
    expect(pickGlb(undefined)).toBeUndefined();
  });

  it('shrinks large photos and leaves small ones alone', () => {
    expect(targetSize(6000, 8000, 2048)).toEqual({ width: 1536, height: 2048 });
    expect(targetSize(8000, 6000, 2048)).toEqual({ width: 2048, height: 1536 });
    expect(targetSize(800, 600, 2048)).toEqual({ width: 800, height: 600 });
  });

  it('accepts only safe service addresses', () => {
    expect(isServiceUrl('https://api.example')).toBe(true);
    expect(isServiceUrl('http://localhost:8787')).toBe(true);
    expect(isServiceUrl('http://api.example')).toBe(false);
    expect(isServiceUrl('javascript:alert(1)')).toBe(false);
    expect(parseConfig({ generationEndpoint: 'https://api.example/' }).generationEndpoint).toBe('https://api.example');
    expect(parseConfig({ generationEndpoint: 'ftp://x' }).generationEndpoint).toBe('');
    expect(parseConfig(null).generationEndpoint).toBe('');
  });
});
