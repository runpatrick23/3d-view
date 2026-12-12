import './styles.css';
import { AvatarViewer, type Finish, type ModelStats, type Preset } from './viewer';
import { AngleDial } from './dial';
import { CaptureFlow } from './capture';
import { avatarIdFromSearch, chooseAvatar, parseCatalog, titleOf, type AvatarEntry } from './catalog';
import { parseConfig } from './generate';
import {
  LANGS,
  applyLang,
  formatBytes,
  formatNumber,
  getLang,
  pickLang,
  saveLang,
  savedLang,
  t,
  type Key,
  type Lang,
} from './i18n';

declare const __BUILD__: string;

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** What is on the turntable right now, kept so the texts can be rewritten in another language. */
interface Shown {
  kind: 'catalog' | 'local' | 'new';
  /** True when the figure was built on this device from the visitor's own photo. */
  onPhone?: boolean;
  entry?: AvatarEntry;
  name?: string;
  bytes: number;
  stats: ModelStats;
}

const BASE = new URL('.', document.baseURI).href;
const THEME: Record<Finish, string> = { colour: '#ebe6de', figurine: '#1b1c1f' };
const DEG = Math.PI / 180;

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const root = document.documentElement;
const stage = $('stage');
const bar = $('bar');
const deck = $('deck');
const meta = $('meta');
const edge = $('edge');
const hint = $('hint');
const loader = $('loader');
const loaderValue = $('loader-value');
const loaderBar = $('loader-bar');
const fault = $('fault');
const faultText = $('fault-text');
const faultAction = $<HTMLButtonElement>('fault-action');
const info = $<HTMLDialogElement>('info');
const spinButton = $<HTMLButtonElement>('spin');

let viewer: AvatarViewer | null = null;
let dial: AngleDial | null = null;
let capture: CaptureFlow | null = null;
let shown: Shown | null = null;
let finish: Finish = 'colour';
let hintTimer = 0;
let installEvent: InstallPromptEvent | null = null;
let faultRun: (() => void) | null = null;

applyLang(pickLang(location.search, savedLang(), navigator.languages ?? [navigator.language]));
markLanguage();
$('build').textContent = `Build ${__BUILD__}`;

// ------------------------------------------------------------------ texts

function describe(): void {
  if (!shown) return;
  const title =
    shown.kind === 'catalog' && shown.entry
      ? titleOf(shown.entry, getLang())
      : shown.kind === 'new'
        ? t('meta.new')
        : shown.name ?? t('meta.local');
  const triangles = formatNumber(shown.stats.triangles);
  meta.textContent = title;
  edge.textContent = `Fig. 01 · ${title} · ${triangles} tri · ${formatBytes(shown.bytes)}`;
  $('spec-figure').textContent = title;
  $('spec-triangles').textContent = triangles;
  $('spec-size').textContent = formatBytes(shown.bytes);
  const entry = shown.kind === 'catalog' ? shown.entry : null;
  const note = $('sample-note');
  const noteKey: Key = shown.onPhone ? 'info.phoneNote' : entry?.photo ? 'info.photoNote' : 'info.sampleNote';
  note.dataset.i18n = noteKey;
  note.textContent = t(noteKey);
  note.hidden = !(entry?.sample || entry?.photo || shown.onPhone);
  const credit = $('credit');
  credit.textContent = entry?.credit ?? '';
  credit.hidden = !entry?.credit || !entry.photo;
}

function markLanguage(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-lang]')) {
    button.setAttribute('aria-pressed', String(button.dataset.lang === getLang()));
  }
}

function setLanguage(lang: Lang): void {
  applyLang(lang);
  saveLang(lang);
  markLanguage();
  describe();
  capture?.render();
  if (!hint.hidden) hint.textContent = hintText();
}

function hintText(): string {
  return t(matchMedia('(pointer: coarse)').matches ? 'hint.touch' : 'hint.mouse');
}

// ----------------------------------------------------------------- states

function setProgress(fraction: number): void {
  const value = Math.max(0, Math.min(1, fraction));
  loaderValue.textContent = String(Math.round(value * 100)).padStart(2, '0');
  loaderBar.style.transform = `scaleX(${value})`;
}

function showLoader(): void {
  fault.hidden = true;
  loader.hidden = false;
  loader.classList.remove('is-done');
  setProgress(0);
}

function hideLoader(): void {
  setProgress(1);
  loader.classList.add('is-done');
  window.setTimeout(() => {
    if (loader.classList.contains('is-done')) loader.hidden = true;
  }, 520);
}

function showFault(message: Key, action: Key | null, run: (() => void) | null): void {
  loader.hidden = true;
  fault.hidden = false;
  faultText.textContent = t(message);
  faultText.dataset.i18n = message;
  faultAction.hidden = !action;
  if (action) {
    faultAction.textContent = t(action);
    faultAction.dataset.i18n = action;
  }
  faultRun = run;
}

faultAction.addEventListener('click', () => faultRun?.());

function showHint(): void {
  hint.textContent = hintText();
  hint.hidden = false;
  hint.classList.remove('is-leaving');
  window.clearTimeout(hintTimer);
  hintTimer = window.setTimeout(dismissHint, 9000);
}

function dismissHint(): void {
  window.clearTimeout(hintTimer);
  if (hint.hidden) return;
  hint.classList.add('is-leaving');
  window.setTimeout(() => {
    hint.hidden = true;
  }, 650);
}

// ---------------------------------------------------------------- loading

/** Downloads a file and reports how far along it is. */
async function download(url: string, expectedBytes: number | undefined, onProgress: (fraction: number) => void): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const total = Number(response.headers.get('content-length')) || expectedBytes || 0;
  if (!response.body) return response.arrayBuffer();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    // A compressed transfer can deliver more bytes than announced; never show a full bar early.
    onProgress(total ? Math.min(0.97, received / total) : 0.5);
  }
  const data = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return data.buffer;
}

async function openFromLink(): Promise<void> {
  if (!viewer) return;
  showLoader();
  let entry: AvatarEntry | null;
  try {
    const response = await fetch(`${BASE}avatars/index.json`, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`Catalog answered ${response.status}`);
    entry = chooseAvatar(parseCatalog(await response.json()), avatarIdFromSearch(location.search));
  } catch (error) {
    console.error(error);
    showFault('fault.network', 'fault.retry', () => void openFromLink());
    return;
  }
  if (!entry) {
    showFault('fault.missing', 'fault.sample', () => {
      location.href = BASE;
    });
    return;
  }
  try {
    const url = `${BASE}avatars/${entry.file}`;
    const data = await download(url, entry.bytes, (fraction) => setProgress(fraction * 0.9));
    const stats = await viewer.show(data, `${BASE}avatars/`, { frontDeg: entry.frontDeg, upAxis: entry.upAxis });
    shown = { kind: 'catalog', entry, bytes: data.byteLength, stats };
    describe();
    hideLoader();
    showHint();
    keepForOffline(url);
  } catch (error) {
    console.error(error);
    showFault('fault.network', 'fault.retry', () => void openFromLink());
  }
}

async function openBuffer(data: ArrayBuffer, kind: 'local' | 'new', name?: string, onPhone = false): Promise<void> {
  if (!viewer) return;
  const stats = await viewer.show(data, '');
  shown = { kind, name, bytes: data.byteLength, stats, onPhone };
  fault.hidden = true;
  describe();
}

async function openFile(file: File): Promise<void> {
  showLoader();
  setProgress(0.4);
  try {
    await openBuffer(await file.arrayBuffer(), 'local', file.name.replace(/\.(glb|gltf)$/i, ''));
    hideLoader();
  } catch (error) {
    console.error(error);
    loader.hidden = true;
    showFault('fault.file', shown ? null : 'fault.sample', shown ? null : () => void openFromLink());
    if (shown) window.setTimeout(() => (fault.hidden = true), 5000);
  }
}

// ------------------------------------------------------------- the viewer

function layout(): void {
  const top = bar.getBoundingClientRect().bottom;
  const deckBox = deck.getBoundingClientRect();
  const bottom = Math.max(0, window.innerHeight - deckBox.top);
  root.style.setProperty('--bar-h', `${Math.round(top)}px`);
  root.style.setProperty('--deck-h', `${Math.round(bottom)}px`);
  if (!viewer) return;
  viewer.resize(stage.clientWidth, stage.clientHeight);
  viewer.setInsets(top, bottom);
}

function setFinish(next: Finish): void {
  finish = next;
  root.dataset.finish = next;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME[next]);
  for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-finish]')) {
    button.setAttribute('aria-pressed', String(button.dataset.finish === next));
  }
  viewer?.setFinish(next);
  // The scale is drawn on a canvas, so it has to pick the new ink colour up itself.
  requestAnimationFrame(() => dial?.refresh());
  window.setTimeout(() => dial?.refresh(), 450);
}

function markPreset(preset: Preset | null): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-preset]')) {
    button.setAttribute('aria-pressed', String(button.dataset.preset === preset));
  }
}

function start(): void {
  if (!AvatarViewer.supported()) {
    showFault('fault.webgl', null, null);
    return;
  }
  try {
    viewer = new AvatarViewer($<HTMLCanvasElement>('scene'));
  } catch (error) {
    console.error(error);
    showFault('fault.webgl', null, null);
    return;
  }

  dial = new AngleDial($('dial'), $<HTMLCanvasElement>('dial-tape'), $('dial-value'));
  dial.onTurn = (radians) => viewer?.rotateBy(radians);
  dial.onStep = (direction) => {
    if (direction === 0) viewer?.goTo('full');
    else viewer?.nudge(direction * 15 * DEG, 1);
  };
  viewer.onAzimuth = (radians) => dial?.set(radians);
  viewer.onPreset = markPreset;
  viewer.onFirstTouch = dismissHint;

  new ResizeObserver(layout).observe(stage);
  new ResizeObserver(layout).observe(deck);
  window.addEventListener('orientationchange', () => window.setTimeout(layout, 250));
  layout();
  void document.fonts?.ready.then(() => {
    layout();
    dial?.refresh();
  });

  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-preset]')) {
    button.addEventListener('click', () => {
      markPreset(button.dataset.preset as Preset);
      viewer?.goTo(button.dataset.preset as Preset);
    });
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-finish]')) {
    button.addEventListener('click', () => setFinish(button.dataset.finish as Finish));
  }
  spinButton.addEventListener('click', () => {
    const on = spinButton.getAttribute('aria-pressed') !== 'true';
    spinButton.setAttribute('aria-pressed', String(on));
    viewer?.setSpin(on);
  });

  // Keyboard: arrows turn, plus and minus zoom, F and C jump to the two views.
  $('scene').tabIndex = 0;
  $('scene').addEventListener('keydown', (event) => {
    if (!viewer) return;
    if (event.key === 'ArrowLeft') viewer.nudge(-15 * DEG, 1);
    else if (event.key === 'ArrowRight') viewer.nudge(15 * DEG, 1);
    else if (event.key === '+' || event.key === '=') viewer.nudge(0, 0.8);
    else if (event.key === '-' || event.key === '_') viewer.nudge(0, 1.25);
    else if (event.key.toLowerCase() === 'f') viewer.goTo('full');
    else if (event.key.toLowerCase() === 'c') viewer.goTo('face');
    else return;
    event.preventDefault();
  });

  wireSheet();
  void wireCapture();
  void openFromLink();
}

// -------------------------------------------------------------- the sheet

function wireSheet(): void {
  $('open-info').addEventListener('click', () => info.showModal());
  $('close-info').addEventListener('click', () => info.close());
  info.addEventListener('click', (event) => {
    if (event.target === info) info.close();
  });

  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-lang]')) {
    button.addEventListener('click', () => {
      const lang = button.dataset.lang as Lang;
      if (LANGS.includes(lang)) setLanguage(lang);
    });
  }

  const file = $<HTMLInputElement>('file');
  file.addEventListener('change', () => {
    const chosen = file.files?.[0];
    file.value = '';
    if (!chosen) return;
    info.close();
    void openFile(chosen);
  });

  // On a computer a scan can also be dropped onto the page.
  window.addEventListener('dragover', (event) => event.preventDefault());
  window.addEventListener('drop', (event) => {
    event.preventDefault();
    const dropped = event.dataTransfer?.files?.[0];
    if (dropped && /\.(glb|gltf)$/i.test(dropped.name)) void openFile(dropped);
  });

  const share = $<HTMLButtonElement>('share');
  share.addEventListener('click', async () => {
    const url = location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title: t('app.title'), url });
        return;
      } catch (error) {
        // Closing the share sheet is a choice; anything else falls back to copying.
        if ((error as DOMException).name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      share.textContent = t('info.shared');
      window.setTimeout(() => (share.textContent = t('info.share')), 2200);
    } catch {
      // The browser refused both; the address bar still has the link.
    }
  });

  // Installing: Android offers a prompt; on iPhone it is a manual step.
  const apple = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  $('install-ios').hidden = android || standalone;
  $('install-android').hidden = apple || standalone;
  $('install-done').hidden = !standalone;
  const install = $<HTMLButtonElement>('install');
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installEvent = event as InstallPromptEvent;
    install.hidden = false;
  });
  install.addEventListener('click', async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    await installEvent.userChoice;
    installEvent = null;
    install.hidden = true;
  });
  window.addEventListener('appinstalled', () => {
    install.hidden = true;
    $('install-ios').hidden = true;
    $('install-android').hidden = true;
    $('install-done').hidden = false;
  });
}

// ------------------------------------------------------------- new scans

async function wireCapture(): Promise<void> {
  let endpoint = '';
  try {
    const response = await fetch(`${BASE}config.json`, { cache: 'no-cache' });
    if (response.ok) endpoint = parseConfig(await response.json()).generationEndpoint;
  } catch {
    // Without a config file the photo step still works; it just cannot build the avatar.
  }
  capture = new CaptureFlow($('capture'), {
    endpoint,
    finish: () => finish,
    showModel: (data, onPhone) => openBuffer(data, 'new', undefined, onPhone),
    closed: () => viewer?.invalidate(),
  });
  $('open-capture').addEventListener('click', () => capture?.open());
}

// ---------------------------------------------------------------- offline

/**
 * The service worker keeps the app and every scan that was opened, so a scan
 * opens again without a connection. On a first visit the worker starts after
 * the scan was already downloaded, so it is asked for once more here.
 */
function keepForOffline(url: string): void {
  const workers = serviceWorkers();
  if (!workers || workers.controller) return;
  const warm = (): void => {
    for (const address of [url, `${BASE}avatars/index.json`, `${BASE}config.json`]) {
      void fetch(address).catch(() => undefined);
    }
  };
  void workers.ready
    .then(() => {
      if (workers.controller) warm();
      else workers.addEventListener('controllerchange', warm, { once: true });
    })
    .catch(() => undefined);
}

/** Service workers, or null where the browser or an embedding page does not allow them. */
function serviceWorkers(): ServiceWorkerContainer | null {
  try {
    return 'serviceWorker' in navigator ? navigator.serviceWorker : null;
  } catch {
    return null;
  }
}

if (import.meta.env.PROD) {
  window.addEventListener('load', () => {
    serviceWorkers()
      ?.register(`${BASE}sw.js`, { scope: BASE })
      .catch(() => {
        // Some embedded previews do not allow service workers; the viewer works without one.
      });
  });
}

start();
