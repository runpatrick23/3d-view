import { t, type Key } from './i18n';
import {
  AccessCodeError,
  SHOT_VIEWS,
  createJob,
  fetchModel,
  preparePhoto,
  waitForJob,
  type ShotView,
} from './generate';

/** Where the photographer stands for each photo, as an angle around the person. */
const ANGLES: Record<ShotView, number> = { front: 0, left: 90, back: 180, right: 270 };
const NAMES: Record<ShotView, Key> = {
  front: 'capture.view.front',
  left: 'capture.view.left',
  back: 'capture.view.back',
  right: 'capture.view.right',
};
const CODE_KEY = 'avatar3d.code';

interface Tile {
  root: HTMLLabelElement;
  input: HTMLInputElement;
  photo: HTMLImageElement;
  name: HTMLElement;
  state: HTMLElement;
  remove: HTMLButtonElement;
}

export interface CaptureHost {
  /** Address of the avatar service, or an empty string when none is connected. */
  endpoint: string;
  /** Which finish the visitor is looking at; a figurine needs no colour. */
  finish: () => 'colour' | 'figurine';
  /** Shows a finished avatar in the viewer. */
  showModel: (data: ArrayBuffer) => Promise<void>;
  closed: () => void;
}

/**
 * The "New scan" screen: four guided photos taken with the phone's own camera,
 * then handed to the avatar service.
 */
export class CaptureFlow {
  private readonly tiles = new Map<ShotView, Tile>();
  private readonly photos = new Map<ShotView, File>();
  private readonly urls = new Map<ShotView, string>();
  private readonly status: HTMLElement;
  private readonly count: HTMLElement;
  private readonly create: HTMLButtonElement;
  private readonly share: HTMLButtonElement;
  private readonly track: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly codeRow: HTMLElement;
  private readonly codeInput: HTMLInputElement;
  private message: { key: Key; error: boolean } | null = null;
  private busy: AbortController | null = null;
  private opener: HTMLElement | null = null;

  constructor(private readonly root: HTMLElement, private readonly host: CaptureHost) {
    const find = <T extends HTMLElement>(id: string): T => root.querySelector<T>(`#${id}`) as T;
    this.status = find('capture-status');
    this.count = find('capture-count');
    this.create = find('capture-create');
    this.share = find('capture-share');
    this.track = find('capture-track');
    this.bar = find('capture-bar');
    this.codeRow = find('capture-code');
    this.codeInput = find('capture-code-input');

    const grid = find<HTMLElement>('shots');
    for (const view of SHOT_VIEWS) grid.append(this.buildTile(view));

    find<HTMLButtonElement>('close-capture').addEventListener('click', () => this.close());
    this.create.addEventListener('click', () => void this.submit());
    this.share.addEventListener('click', () => void this.sharePhotos());
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.close();
    });
    this.render();
  }

  open(): void {
    this.opener = document.activeElement as HTMLElement | null;
    this.root.hidden = false;
    this.root.querySelector<HTMLElement>('#close-capture')?.focus();
  }

  close(): void {
    this.busy?.abort();
    this.root.hidden = true;
    this.opener?.focus();
    this.host.closed();
  }

  /** Re-writes the texts this screen builds itself, after a language change. */
  render(): void {
    for (const [view, tile] of this.tiles) {
      const taken = this.photos.has(view);
      tile.name.textContent = t(NAMES[view]);
      tile.state.textContent = taken ? t('capture.retake') : view === 'front' ? t('capture.required') : t('capture.take');
      tile.remove.setAttribute('aria-label', `${t('capture.remove')}: ${t(NAMES[view])}`);
      tile.input.setAttribute('aria-label', `${t(taken ? 'capture.retake' : 'capture.take')}: ${t(NAMES[view])}`);
      tile.root.classList.toggle('has-photo', taken);
      tile.root.classList.toggle('is-required', view === 'front' && !taken);
      tile.photo.hidden = !taken;
      tile.remove.hidden = !taken || this.busy !== null;
    }
    this.count.textContent = t('capture.count', { n: this.photos.size });
    this.create.disabled = !this.photos.has('front') || this.busy !== null;
    const fallback: Key = this.photos.has('front') ? 'capture.ready' : 'capture.needFront';
    this.status.textContent = t(this.message?.key ?? fallback);
    this.status.classList.toggle('is-error', this.message?.error === true);
  }

  private buildTile(view: ShotView): HTMLElement {
    const root = document.createElement('label');
    root.className = 'shot';

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    // Opens the phone's own camera, which focuses and exposes better than a web preview.
    input.setAttribute('capture', 'environment');
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.value = '';
      if (file) this.setPhoto(view, file);
    });

    const plan = document.createElement('span');
    plan.className = 'shot__plan';
    plan.innerHTML = planDiagram(ANGLES[view]);

    const photo = document.createElement('img');
    photo.className = 'shot__photo';
    photo.alt = '';
    photo.hidden = true;

    const angle = document.createElement('span');
    angle.className = 'shot__angle';
    angle.textContent = `${String(ANGLES[view]).padStart(3, '0')}°`;

    const name = document.createElement('span');
    name.className = 'shot__name';
    const state = document.createElement('span');
    state.className = 'shot__state';

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'shot__remove';
    remove.hidden = true;
    remove.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15"/></svg>';
    remove.addEventListener('click', (event) => {
      event.preventDefault();
      this.setPhoto(view, null);
    });

    root.append(input, plan, photo, angle, name, state, remove);
    this.tiles.set(view, { root, input, photo, name, state, remove });
    return root;
  }

  private setPhoto(view: ShotView, file: File | null): void {
    const previous = this.urls.get(view);
    if (previous) URL.revokeObjectURL(previous);
    this.urls.delete(view);
    this.photos.delete(view);
    this.message = null;
    this.share.hidden = true;
    if (file) {
      if (!file.type.startsWith('image/')) {
        this.message = { key: 'capture.badPhoto', error: true };
      } else {
        const url = URL.createObjectURL(file);
        this.photos.set(view, file);
        this.urls.set(view, url);
        this.tiles.get(view)!.photo.src = url;
      }
    }
    this.render();
  }

  private setProgress(fraction: number | null): void {
    this.track.hidden = fraction === null;
    if (fraction !== null) this.bar.style.transform = `scaleX(${Math.min(1, Math.max(0, fraction))})`;
  }

  private say(key: Key, error = false): void {
    this.message = { key, error };
    this.render();
  }

  private async submit(): Promise<void> {
    if (this.busy || !this.photos.has('front')) return;
    const endpoint = this.host.endpoint;
    if (!endpoint) {
      // No avatar service is connected to this build: say so, and offer the photos.
      this.share.hidden = false;
      this.say('capture.offline');
      return;
    }

    const typed = this.codeInput.value.trim();
    if (typed) storeCode(typed);
    const code = typed || storedCode();

    this.busy = new AbortController();
    const signal = this.busy.signal;
    try {
      this.say('capture.preparing');
      this.setProgress(0.04);
      const prepared = new Map<ShotView, Blob>();
      for (const view of SHOT_VIEWS) {
        const file = this.photos.get(view);
        if (file) prepared.set(view, await preparePhoto(file));
      }

      this.say('capture.sending');
      this.setProgress(0.1);
      const id = await createJob(endpoint, prepared, this.host.finish(), code, signal);

      this.say('capture.minutes');
      await waitForJob(endpoint, id, code, (_state, elapsed) => {
        // No true percentage exists, so the bar eases toward full over about four minutes.
        this.setProgress(0.12 + 0.8 * (1 - Math.exp(-elapsed / 90000)));
      }, signal);

      this.say('capture.working');
      this.setProgress(0.95);
      const model = await fetchModel(endpoint, id, code, signal);
      await this.host.showModel(model);
      this.codeRow.hidden = true;
      this.message = null;
      this.busy = null;
      this.setProgress(null);
      this.render();
      this.close();
    } catch (error) {
      this.busy = null;
      this.setProgress(null);
      if (signal.aborted) {
        this.message = null;
        this.render();
      } else if (error instanceof AccessCodeError) {
        this.codeRow.hidden = false;
        this.codeInput.focus();
        this.say('capture.codeAsk', true);
      } else {
        console.error(error);
        this.say('capture.failed', true);
      }
    }
  }

  /** Hands the photo set to another app (mail, files, a chat) with the phone's share sheet. */
  private async sharePhotos(): Promise<void> {
    const files = SHOT_VIEWS.flatMap((view) => {
      const file = this.photos.get(view);
      if (!file) return [];
      const extension = file.name.includes('.') ? file.name.slice(file.name.lastIndexOf('.')) : '.jpg';
      return [new File([file], `${view}${extension}`, { type: file.type })];
    });
    try {
      if (!navigator.canShare?.({ files })) throw new Error('unsupported');
      await navigator.share({ files, title: t('capture.title') });
    } catch (error) {
      if ((error as DOMException)?.name === 'AbortError') return;
      this.say('capture.shareFail', true);
      this.share.hidden = false;
    }
  }
}

function storedCode(): string | null {
  try {
    return sessionStorage.getItem(CODE_KEY);
  } catch {
    return null;
  }
}

function storeCode(code: string): void {
  try {
    sessionStorage.setItem(CODE_KEY, code);
  } catch {
    // Without storage the code is asked for again next time.
  }
}

/**
 * A plan seen from above: the person in the middle, facing the bottom of the
 * drawing, and the phone on the ring at the angle for this photo.
 */
export function planDiagram(angleDeg: number): string {
  const radians = (angleDeg * Math.PI) / 180;
  // 0° is in front of the person (bottom of the drawing); 90° is at the person's left.
  const x = 50 + Math.sin(radians) * 36;
  const y = 50 + Math.cos(radians) * 36;
  const ticks: string[] = [];
  for (let mark = 0; mark < 360; mark += 15) {
    const a = (mark * Math.PI) / 180;
    const inner = mark % 90 === 0 ? 39 : 41.5;
    ticks.push(
      `M${(50 + Math.sin(a) * inner).toFixed(1)} ${(50 + Math.cos(a) * inner).toFixed(1)}L${(50 + Math.sin(a) * 44).toFixed(1)} ${(50 + Math.cos(a) * 44).toFixed(1)}`,
    );
  }
  const turn = -angleDeg;
  return (
    '<svg viewBox="0 0 100 100" aria-hidden="true">' +
    '<circle cx="50" cy="50" r="36" opacity=".5"/>' +
    `<path d="${ticks.join('')}" opacity=".55"/>` +
    // Shoulders, head and a nose that shows which way the person faces.
    '<ellipse class="body" cx="50" cy="50" rx="11" ry="5.2"/>' +
    '<circle class="body" cx="50" cy="50.6" r="4.4"/>' +
    '<path class="body" d="M48.4 54.2L50 57.4L51.6 54.2z"/>' +
    `<path class="sight" d="M${x.toFixed(1)} ${y.toFixed(1)}L50 50"/>` +
    `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn})">` +
    '<rect class="cam" x="-4" y="-2" width="8" height="4.6" rx=".6"/>' +
    '</g>' +
    '</svg>'
  );
}
