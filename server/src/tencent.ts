/**
 * Tencent HY 3D (Hunyuan 3D) through the Tencent Cloud API.
 *
 * Written from the public API reference (API version 2023-09-01):
 *   SubmitHunyuanTo3DProJob / QueryHunyuanTo3DProJob      front photo plus left, back and right views
 *   SubmitHunyuanTo3DRapidJob / QueryHunyuanTo3DRapidJob  one photo, result format chosen by the caller
 *
 * It has not been run against the live service yet: that needs an account and keys.
 */

import { EngineError, toBase64, type Engine, type EngineJob, type Photo } from './engine.ts';

export interface TencentOptions {
  secretId: string;
  secretKey: string;
  /** Tencent Cloud region, for example ap-singapore. */
  region: string;
  host?: string;
  /** pro uses every photo; rapid uses the front photo only and always returns a .glb. */
  edition?: 'pro' | 'rapid';
  /** Model version for the pro edition, for example 3.1. Empty lets the service choose. */
  model?: string;
  /** Target number of faces for the pro edition (3,000 to 1,500,000). */
  faceCount?: number;
  /** Set when the first real run shows the side views mirrored. */
  swapSides?: boolean;
  fetch?: typeof fetch;
  now?: () => number;
}

const VERSION = '2023-09-01';
const encoder = new TextEncoder();

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256(text: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
}

async function hmac(key: ArrayBuffer | Uint8Array<ArrayBuffer>, text: string): Promise<ArrayBuffer> {
  const imported = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', imported, encoder.encode(text));
}

export interface SignInput {
  secretId: string;
  secretKey: string;
  host: string;
  action: string;
  region: string;
  payload: string;
  /** Seconds since 1970. */
  timestamp: number;
}

/** Headers for one signed call, following Tencent Cloud's TC3-HMAC-SHA256 scheme. */
export async function signedHeaders(input: SignInput): Promise<Record<string, string>> {
  const service = input.host.split('.')[0];
  const date = new Date(input.timestamp * 1000).toISOString().slice(0, 10);
  const contentType = 'application/json; charset=utf-8';
  const canonicalRequest = [
    'POST',
    '/',
    '',
    `content-type:${contentType}\nhost:${input.host}\n`,
    'content-type;host',
    await sha256(input.payload),
  ].join('\n');
  const scope = `${date}/${service}/tc3_request`;
  const stringToSign = ['TC3-HMAC-SHA256', String(input.timestamp), scope, await sha256(canonicalRequest)].join('\n');
  const secretDate = await hmac(encoder.encode(`TC3${input.secretKey}`), date);
  const secretService = await hmac(secretDate, service);
  const secretSigning = await hmac(secretService, 'tc3_request');
  const signature = hex(await hmac(secretSigning, stringToSign));
  return {
    Authorization: `TC3-HMAC-SHA256 Credential=${input.secretId}/${scope}, SignedHeaders=content-type;host, Signature=${signature}`,
    'Content-Type': contentType,
    Host: input.host,
    'X-TC-Action': input.action,
    'X-TC-Version': VERSION,
    'X-TC-Timestamp': String(input.timestamp),
    'X-TC-Region': input.region,
  };
}

interface File3D {
  Type?: string;
  Url?: string;
}

/** The .glb among the files a finished job lists, if there is one. */
export function pickGlb(files: File3D[] | undefined): string | undefined {
  const usable = (files ?? []).filter((file) => typeof file.Url === 'string' && file.Url.startsWith('https://'));
  const byType = usable.find((file) => (file.Type ?? '').toUpperCase() === 'GLB');
  const byName = usable.find((file) => /\.glb($|\?)/i.test(file.Url!));
  return (byType ?? byName)?.Url;
}

export function tencentEngine(options: TencentOptions): Engine {
  const host = options.host || 'hunyuan.intl.tencentcloudapi.com';
  const edition = options.edition ?? 'pro';
  const doFetch = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const submitAction = edition === 'pro' ? 'SubmitHunyuanTo3DProJob' : 'SubmitHunyuanTo3DRapidJob';
  const queryAction = edition === 'pro' ? 'QueryHunyuanTo3DProJob' : 'QueryHunyuanTo3DRapidJob';

  async function call(action: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const payload = JSON.stringify(body);
    const headers = await signedHeaders({
      secretId: options.secretId,
      secretKey: options.secretKey,
      host,
      action,
      region: options.region,
      payload,
      timestamp: Math.floor(now() / 1000),
    });
    const response = await doFetch(`https://${host}/`, { method: 'POST', headers, body: payload });
    const parsed = (await response.json().catch(() => null)) as { Response?: Record<string, unknown> } | null;
    const result = parsed?.Response;
    if (!result) throw new EngineError('BadAnswer', `Tencent answered ${response.status} without a result.`);
    const error = result.Error as { Code?: string; Message?: string } | undefined;
    if (error) throw new EngineError(error.Code ?? 'Unknown', error.Message ?? 'Tencent refused the request.');
    return result;
  }

  return {
    name: `tencent-${edition}`,
    validId: (id) => /^\d{6,32}$/.test(id),

    async submit(photos: Photo[], { finish }): Promise<string> {
      const front = photos.find((photo) => photo.view === 'front');
      if (!front) throw new EngineError('NoFront', 'A front photo is required.');
      const figurine = finish === 'figurine';
      let body: Record<string, unknown>;
      if (edition === 'pro') {
        const sides = photos
          .filter((photo) => photo.view !== 'front')
          .map((photo) => {
            let view = photo.view;
            if (options.swapSides && view !== 'back') view = view === 'left' ? 'right' : 'left';
            return { ViewType: view, ViewImageBase64: toBase64(photo.data) };
          });
        body = {
          ImageBase64: toBase64(front.data),
          // A figurine is the bare white model; a colour avatar gets textures and materials.
          GenerateType: figurine ? 'Geometry' : 'Normal',
          EnablePBR: !figurine,
          FaceCount: options.faceCount ?? 300000,
        };
        if (sides.length > 0) body.MultiViewImages = sides;
        if (options.model) body.Model = options.model;
      } else {
        body = { ImageBase64: toBase64(front.data), ResultFormat: 'GLB', EnablePBR: !figurine, EnableGeometry: figurine };
      }
      const result = await call(submitAction, body);
      if (typeof result.JobId !== 'string' || !result.JobId) throw new EngineError('NoJob', 'Tencent returned no job id.');
      return result.JobId;
    },

    async query(id: string): Promise<EngineJob> {
      const result = await call(queryAction, { JobId: id });
      const status = String(result.Status ?? '').toUpperCase();
      if (status === 'WAIT') return { status: 'queued' };
      if (status === 'RUN') return { status: 'running' };
      if (status === 'FAIL') {
        console.error('Tencent job failed', id, result.ErrorCode, result.ErrorMessage);
        return { status: 'failed', message: 'The engine could not build an avatar from these photos.' };
      }
      if (status === 'DONE') {
        const modelUrl = pickGlb(result.ResultFile3Ds as File3D[] | undefined);
        if (!modelUrl) {
          console.error('Tencent job finished without a .glb', id, JSON.stringify(result.ResultFile3Ds));
          return { status: 'failed', message: 'The engine finished but returned no .glb file.' };
        }
        return { status: 'done', modelUrl };
      }
      throw new EngineError('BadStatus', `Tencent returned the unknown status "${status}".`);
    },
  };
}
