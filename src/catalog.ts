import type { Lang } from './i18n';

export interface AvatarEntry {
  id: string;
  /** File name inside the avatars folder. */
  file: string;
  title: Partial<Record<Lang, string>>;
  /** True for the stand-in figure that ships with the viewer. */
  sample?: boolean;
  /** True when an image-to-3D engine made the figure from a photo, so parts of it are estimated. */
  photo?: boolean;
  /** Degrees to turn the scan so it faces the camera at 0°. */
  frontDeg?: number;
  upAxis?: 'y' | 'z';
  bytes?: number;
  credit?: string;
}

export interface Catalog {
  default: string;
  avatars: AvatarEntry[];
}

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.(glb|gltf)$/;

/** Reads the id from a link such as ?a=visitor-0142. Anything unexpected is ignored. */
export function avatarIdFromSearch(search: string): string | null {
  const id = new URLSearchParams(search).get('a');
  return id && ID.test(id) ? id : null;
}

/** Checks the catalog file and drops entries that are not safe to load. */
export function parseCatalog(data: unknown): Catalog {
  if (!data || typeof data !== 'object') throw new Error('Catalog is not an object.');
  const raw = data as { default?: unknown; avatars?: unknown };
  if (!Array.isArray(raw.avatars)) throw new Error('Catalog has no avatars list.');
  const avatars: AvatarEntry[] = [];
  for (const item of raw.avatars as Array<Record<string, unknown>>) {
    if (!item || typeof item.id !== 'string' || !ID.test(item.id)) continue;
    if (typeof item.file !== 'string' || !FILE.test(item.file)) continue;
    avatars.push({
      id: item.id,
      file: item.file,
      title: typeof item.title === 'object' && item.title ? (item.title as AvatarEntry['title']) : {},
      sample: item.sample === true,
      photo: item.photo === true,
      frontDeg: typeof item.frontDeg === 'number' ? item.frontDeg : 0,
      upAxis: item.upAxis === 'z' ? 'z' : 'y',
      bytes: typeof item.bytes === 'number' && item.bytes > 0 ? item.bytes : undefined,
      credit: typeof item.credit === 'string' ? item.credit : undefined,
    });
  }
  if (avatars.length === 0) throw new Error('Catalog lists no usable avatars.');
  const fallback = typeof raw.default === 'string' && avatars.some((a) => a.id === raw.default) ? raw.default : avatars[0].id;
  return { default: fallback, avatars };
}

/** The entry a link asks for; null when the link names a scan that is not listed. */
export function chooseAvatar(catalog: Catalog, requested: string | null): AvatarEntry | null {
  const id = requested ?? catalog.default;
  return catalog.avatars.find((avatar) => avatar.id === id) ?? null;
}

export function titleOf(entry: AvatarEntry, lang: Lang): string {
  return entry.title[lang] ?? entry.title.en ?? entry.id;
}
