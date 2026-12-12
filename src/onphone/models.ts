/**
 * The two AI models that read the photo, run inside this browser.
 *
 * Nothing is sent to a server of ours: the model files come from public file
 * hosts the first time and are then kept by the browser.
 *   - library: Transformers.js, from the jsDelivr CDN
 *   - cut-out model: MODNet (Apache-2.0), finds the person
 *   - depth model: Depth Anything V2 Small (Apache-2.0), estimates how near each part is
 */
import type { Field } from './relief.ts';

const LIBRARY = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
const CUTOUT_MODEL = 'Xenova/modnet';
const DEPTH_MODEL = 'onnx-community/depth-anything-v2-small';

type Device = 'webgpu' | 'wasm';
type Picture = HTMLCanvasElement | OffscreenCanvas;

interface Progress {
  status: string;
  name?: string;
  file?: string;
  loaded?: number;
  total?: number;
}

/* The slice of Transformers.js this file uses. */
interface RawImage {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
  channels: number;
  rgb(): RawImage;
}
interface Tensor {
  data: ArrayLike<number>;
  dims: number[];
}
interface Library {
  pipeline(task: string, model: string, options: Record<string, unknown>): Promise<(image: RawImage) => Promise<unknown>>;
  RawImage: { fromCanvas(canvas: Picture): RawImage };
}

export interface Engine {
  /** Where the depth model runs: on the graphics chip, or on the processor. */
  device: Device;
  /** How much of each pixel is the person, 0 to 1. */
  cutout(picture: Picture): Promise<Field>;
  /** How near each pixel is; bigger is nearer. */
  depth(picture: Picture): Promise<Field>;
}

let waiting: Promise<Engine> | null = null;

/** Loads the models once; later calls reuse them. `progress` gets the downloaded share, 0 to 1. */
export function loadEngine(progress: (fraction: number) => void): Promise<Engine> {
  waiting ??= start(progress).catch((error) => {
    waiting = null;
    throw error;
  });
  return waiting;
}

async function start(progress: (fraction: number) => void): Promise<Engine> {
  const library = (await import(/* @vite-ignore */ LIBRARY)) as Library;
  const preferred = await pickDevice();
  try {
    return await build(library, preferred, progress);
  } catch (error) {
    if (preferred === 'wasm') throw error;
    console.warn('The graphics chip could not run the models, using the processor instead.', error);
    return build(library, 'wasm', progress);
  }
}

async function pickDevice(): Promise<Device> {
  const forced = new URLSearchParams(location.search).get('engine');
  if (forced === 'wasm' || forced === 'webgpu') return forced;
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu;
  if (!gpu) return 'wasm';
  try {
    const adapter = await gpu.requestAdapter();
    // The compact depth file needs half-precision support on the graphics chip.
    return adapter?.features.has('shader-f16') ? 'webgpu' : 'wasm';
  } catch {
    return 'wasm';
  }
}

async function build(library: Library, device: Device, progress: (fraction: number) => void): Promise<Engine> {
  const files = new Map<string, { loaded: number; total: number }>();
  // Rough sizes, so the bar moves evenly before every file has reported its own.
  const expected = device === 'webgpu' ? 32e6 : 40e6;
  const track = (info: Progress): void => {
    if (info.status !== 'progress' || !info.file || !info.total) return;
    files.set(`${info.name}/${info.file}`, { loaded: info.loaded ?? 0, total: info.total });
    let loaded = 0;
    let total = 0;
    for (const file of files.values()) {
      loaded += file.loaded;
      total += file.total;
    }
    progress(Math.min(1, loaded / Math.max(total, expected)));
  };
  // The cut-out model always runs on the processor: on the graphics chip it returned a torn,
  // patchy outline in Chrome (December 2026), and on the processor it takes a second or two.
  // Its half-precision file gives the same outline as the full one at half the download;
  // its 8-bit file does not, so it is not used.
  const cutoutModel = await library.pipeline('background-removal', CUTOUT_MODEL, { device: 'wasm', dtype: 'fp16', progress_callback: track });
  // Depth: the compact file on the graphics chip (19 MB) and the 8-bit file on the processor
  // (27 MB) both agree with the full model to within a fraction of a percent on the test photo.
  const depthModel = await library.pipeline('depth-estimation', DEPTH_MODEL, {
    device,
    dtype: device === 'webgpu' ? 'q4f16' : 'q8',
    progress_callback: track,
  });
  progress(1);

  return {
    device,
    async cutout(picture) {
      const result = (await cutoutModel(library.RawImage.fromCanvas(picture).rgb())) as RawImage | RawImage[];
      const image = Array.isArray(result) ? result[0] : result;
      const data = new Float32Array(image.width * image.height);
      const step = image.channels;
      const from = step === 4 || step === 2 ? step - 1 : 0;
      for (let i = 0; i < data.length; i++) data[i] = image.data[i * step + from] / 255;
      return { data, width: image.width, height: image.height };
    },
    async depth(picture) {
      const result = (await depthModel(library.RawImage.fromCanvas(picture).rgb())) as { predicted_depth: Tensor } | Array<{ predicted_depth: Tensor }>;
      const tensor = (Array.isArray(result) ? result[0] : result).predicted_depth;
      const [height, width] = tensor.dims.slice(-2);
      return { data: Float32Array.from(tensor.data), width, height };
    },
  };
}

/** Forgets the loaded models, so the next call starts over (used after a failed run). */
export function dropEngine(): void {
  waiting = null;
}
