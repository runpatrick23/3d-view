/**
 * An engine turns photos of a person into a 3D model. The service talks to
 * engines only through this interface, so another one (a different provider,
 * or a model run on your own GPU) can be added without touching the rest.
 */

export type ShotView = 'front' | 'left' | 'back' | 'right';
export type Finish = 'colour' | 'figurine';

export interface Photo {
  view: ShotView;
  /** image/jpeg or image/png */
  type: string;
  data: Uint8Array<ArrayBuffer>;
}

export interface EngineJob {
  status: 'queued' | 'running' | 'done' | 'failed';
  /** Shown to the person when the job failed. */
  message?: string;
  /** Where the finished .glb can be fetched by this service. Set when done. */
  modelUrl?: string;
}

export interface Engine {
  readonly name: string;
  /** True when the id has the shape this engine hands out. */
  validId(id: string): boolean;
  submit(photos: Photo[], options: { finish: Finish }): Promise<string>;
  query(id: string): Promise<EngineJob>;
}

/** Raised for problems the person can do nothing about; details go to the log only. */
export class EngineError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function toBase64(data: Uint8Array): string {
  let text = '';
  for (let at = 0; at < data.length; at += 0x8000) {
    text += String.fromCharCode(...data.subarray(at, at + 0x8000));
  }
  return btoa(text);
}

/**
 * A stand-in engine for wiring tests: it waits a few seconds and then hands
 * back one fixed model. It creates nothing from the photos.
 */
export function sampleEngine(modelUrl: string, now: () => number = Date.now): Engine {
  return {
    name: 'sample',
    validId: (id) => /^sample-\d{10,16}$/.test(id),
    async submit() {
      return `sample-${now()}`;
    },
    async query(id) {
      const age = now() - Number(id.slice('sample-'.length));
      if (age < 2500) return { status: 'queued' };
      if (age < 7000) return { status: 'running' };
      return { status: 'done', modelUrl };
    },
  };
}
