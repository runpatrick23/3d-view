/**
 * Talks to the avatar service: the small server in /server that turns a set
 * of photos into a 3D model. The service address comes from config.json.
 */

export type ShotView = 'front' | 'left' | 'back' | 'right';
export const SHOT_VIEWS: ShotView[] = ['front', 'left', 'back', 'right'];

export type JobStatus = 'queued' | 'running' | 'done' | 'failed';

export interface JobState {
  status: JobStatus;
  message?: string;
}

/** Raised when the service wants an access code, or the one given is wrong. */
export class AccessCodeError extends Error {}

export interface AppConfig {
  /** Address of the avatar service. Empty while none is connected. */
  generationEndpoint: string;
}

export function parseConfig(data: unknown): AppConfig {
  const raw = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const endpoint = typeof raw.generationEndpoint === 'string' ? raw.generationEndpoint.trim() : '';
  return { generationEndpoint: isServiceUrl(endpoint) ? endpoint.replace(/\/+$/, '') : '' };
}

/** Only https addresses are accepted, plus http on this computer for development. */
export function isServiceUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

/** Size a photo is reduced to before sending: the long edge capped, never enlarged. */
export function targetSize(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Phone cameras produce 12 to 48 megapixel files. The model needs far less,
 * so each photo is reduced to a 2048 pixel JPEG, upright, before it leaves the phone.
 */
export async function preparePhoto(file: Blob, maxEdge = 2048, maxBytes = 1_600_000): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const size = targetSize(bitmap.width, bitmap.height, maxEdge);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is not available.');
  context.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  const encode = (quality: number): Promise<Blob> =>
    new Promise((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Photo could not be encoded.'))), 'image/jpeg', quality);
    });
  // Step the quality down only if a very detailed photo is still too heavy for the service.
  let blob = await encode(0.88);
  for (const quality of [0.8, 0.7, 0.6]) {
    if (blob.size <= maxBytes) break;
    blob = await encode(quality);
  }
  return blob;
}

function headers(code: string | null): HeadersInit {
  return code ? { authorization: `Bearer ${code}` } : {};
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  if (response.status === 401 || response.status === 403) throw new AccessCodeError('Access code needed.');
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : `Service answered ${response.status}.`);
  return body;
}

/** Sends the photos and returns the job's id. */
export async function createJob(
  endpoint: string,
  photos: Map<ShotView, Blob>,
  finish: 'colour' | 'figurine',
  code: string | null,
  signal?: AbortSignal,
): Promise<string> {
  const form = new FormData();
  for (const [view, blob] of photos) form.append(view, blob, `${view}.jpg`);
  form.append('finish', finish);
  const response = await fetch(`${endpoint}/jobs`, { method: 'POST', body: form, headers: headers(code), signal });
  const body = await readJson(response);
  if (typeof body.id !== 'string' || !body.id) throw new Error('Service did not return a job.');
  return body.id;
}

export async function readJob(endpoint: string, id: string, code: string | null, signal?: AbortSignal): Promise<JobState> {
  const response = await fetch(`${endpoint}/jobs/${encodeURIComponent(id)}`, { headers: headers(code), signal });
  const body = await readJson(response);
  const status = body.status;
  if (status !== 'queued' && status !== 'running' && status !== 'done' && status !== 'failed') {
    throw new Error('Service returned an unknown job state.');
  }
  return { status, message: typeof body.message === 'string' ? body.message : undefined };
}

/** Asks every few seconds until the avatar is ready. Generation takes minutes, not seconds. */
export async function waitForJob(
  endpoint: string,
  id: string,
  code: string | null,
  onState: (state: JobState, elapsedMs: number) => void,
  signal?: AbortSignal,
  everyMs = 4000,
  giveUpAfterMs = 20 * 60 * 1000,
): Promise<void> {
  const started = Date.now();
  for (;;) {
    const state = await readJob(endpoint, id, code, signal);
    onState(state, Date.now() - started);
    if (state.status === 'done') return;
    if (state.status === 'failed') throw new Error(state.message || 'The avatar could not be created.');
    if (Date.now() - started > giveUpAfterMs) throw new Error('The avatar took too long.');
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, everyMs);
      signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(new DOMException('Stopped', 'AbortError'));
      }, { once: true });
    });
  }
}

/** Downloads the finished model through the service, which adds the headers a browser needs. */
export async function fetchModel(endpoint: string, id: string, code: string | null, signal?: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(`${endpoint}/jobs/${encodeURIComponent(id)}/model`, { headers: headers(code), signal });
  if (response.status === 401 || response.status === 403) throw new AccessCodeError('Access code needed.');
  if (!response.ok) throw new Error(`Model download answered ${response.status}.`);
  return response.arrayBuffer();
}
