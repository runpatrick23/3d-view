// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Starts the real page script against the real index.html, with the 3D engine
 * replaced by a stand-in. It checks the wiring: every element the code reaches
 * for exists, the sample opens, and the controls do what their labels say.
 */

const calls: string[] = [];

vi.mock('../src/viewer', () => {
  class AvatarViewer {
    onAzimuth: (radians: number) => void = () => {};
    onPreset: (preset: string | null) => void = () => {};
    onFirstTouch: () => void = () => {};
    static supported(): boolean {
      return true;
    }
    async show(data: ArrayBuffer): Promise<{ triangles: number; vertices: number; textures: number }> {
      calls.push(`show:${data.byteLength}`);
      return { triangles: 30744, vertices: 16000, textures: 0 };
    }
    setFinish(finish: string): void {
      calls.push(`finish:${finish}`);
    }
    setSpin(on: boolean): void {
      calls.push(`spin:${on}`);
    }
    goTo(preset: string): void {
      calls.push(`goTo:${preset}`);
    }
    rotateBy(): void {}
    nudge(turn: number, zoom: number): void {
      calls.push(`nudge:${turn.toFixed(3)}:${zoom}`);
    }
    setInsets(): void {}
    resize(): void {}
    invalidate(): void {}
  }
  return { AvatarViewer };
});

const html = readFileSync('index.html', 'utf8');
const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

beforeAll(async () => {
  const body = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? '';
  document.documentElement.setAttribute('data-finish', 'colour');
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, '');

  if (!('ResizeObserver' in globalThis)) {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        disconnect(): void {}
      },
    );
  }
  vi.stubGlobal('__BUILD__', 'test');
  vi.stubGlobal('fetch', async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);
    const file = /\/(avatars\/[\w.-]+|config\.json)$/.exec(url)?.[1];
    if (!file) return new Response('', { status: 404 });
    const data = readFileSync(`public/${file}`);
    const type = file.endsWith('.json') ? 'application/json' : 'model/gltf-binary';
    return new Response(new Uint8Array(data), { status: 200, headers: { 'content-type': type } });
  });

  await import('../src/main');
  await settle();
});

describe('the page', () => {
  it('has every element the code reaches for', () => {
    const sources = ['src/main.ts', 'src/capture.ts'].map((file) => readFileSync(file, 'utf8')).join('\n');
    const ids = new Set<string>();
    for (const match of sources.matchAll(/(?:\$|find)(?:<[^>]+>)?\('([\w-]+)'\)/g)) ids.add(match[1]);
    expect(ids.size).toBeGreaterThan(30);
    for (const id of ids) expect(byId(id), id).not.toBeNull();
  });

  it('opens the sample and describes it', () => {
    expect(calls).toContain('show:1510596');
    expect(byId('fault').hidden).toBe(true);
    expect(byId('loader').classList.contains('is-done')).toBe(true);
    expect(byId('loader-value').textContent).toBe('100');
    expect(byId('meta').textContent?.trim().length).toBeGreaterThan(2);
    expect(byId('spec-triangles').textContent).toBe('30,744');
    expect(byId('edge').textContent).toContain('30,744 tri');
    expect(byId('sample-note').hidden).toBe(false);
    expect(byId('sample-note').textContent).toContain('single photo');
    expect(byId('credit').textContent).toContain('Ben Iwara');
    expect(byId('hint').hidden).toBe(false);
    expect(byId('hint').textContent?.length).toBeGreaterThan(10);
  });

  it('switches finish, view and spin from the deck', () => {
    document.querySelector<HTMLButtonElement>('button[data-finish="figurine"]')?.click();
    expect(document.documentElement.dataset.finish).toBe('figurine');
    expect(calls).toContain('finish:figurine');
    expect(document.querySelector('button[data-finish="figurine"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('button[data-finish="colour"]')?.getAttribute('aria-pressed')).toBe('false');

    document.querySelector<HTMLButtonElement>('[data-preset="face"]')?.click();
    expect(calls).toContain('goTo:face');
    expect(document.querySelector('[data-preset="face"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('[data-preset="full"]')?.getAttribute('aria-pressed')).toBe('false');

    byId('spin').click();
    expect(byId('spin').getAttribute('aria-pressed')).toBe('false');
    expect(calls).toContain('spin:false');

    document.querySelector<HTMLButtonElement>('button[data-finish="colour"]')?.click();
    expect(document.documentElement.dataset.finish).toBe('colour');
  });

  it('rewrites the page in Spanish and back', () => {
    document.querySelector<HTMLButtonElement>('[data-lang="es"]')?.click();
    expect(document.documentElement.lang).toBe('es');
    expect(document.querySelector('[data-i18n="view.face"]')?.textContent).toBe('Rostro');
    expect(document.querySelector('[data-i18n="bar.capture"]')?.textContent).toBe('Escanear');
    expect(byId('scene').getAttribute('aria-label')?.length).toBeGreaterThan(5);
    document.querySelector<HTMLButtonElement>('[data-lang="en"]')?.click();
    expect(document.documentElement.lang).toBe('en');
    expect(document.querySelector('[data-i18n="view.face"]')?.textContent).toBe('Face');
  });

  it('opens the photo step with four guided shots and waits for the front photo', () => {
    expect(byId('capture').hidden).toBe(true);
    byId('open-capture').click();
    expect(byId('capture').hidden).toBe(false);
    const tiles = [...document.querySelectorAll('#shots .shot')];
    expect(tiles).toHaveLength(4);
    expect(tiles.map((tile) => tile.querySelector('.shot__angle')?.textContent)).toEqual(['000°', '090°', '180°', '270°']);
    expect(tiles.map((tile) => tile.querySelector('.shot__name')?.textContent)).toEqual(['Front', 'Left side', 'Back', 'Right side']);
    expect(tiles[0].classList.contains('is-required')).toBe(true);
    for (const tile of tiles) {
      const input = tile.querySelector('input');
      expect(input?.getAttribute('type')).toBe('file');
      expect(input?.getAttribute('accept')).toBe('image/*');
      expect(input?.getAttribute('capture')).toBe('environment');
      expect(tile.querySelector('.shot__plan svg')).not.toBeNull();
    }
    expect(byId<HTMLButtonElement>('capture-create').disabled).toBe(true);
    expect(byId('capture-count').textContent).toBe('0 of 4');
    expect(byId('capture-status').textContent?.length).toBeGreaterThan(5);
    byId('close-capture').click();
    expect(byId('capture').hidden).toBe(true);
  });
});
