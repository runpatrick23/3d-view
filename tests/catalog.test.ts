import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { avatarIdFromSearch, chooseAvatar, parseCatalog, titleOf } from '../src/catalog';

const shipped = JSON.parse(readFileSync('public/avatars/index.json', 'utf8'));

describe('the link', () => {
  it('reads a scan id', () => {
    expect(avatarIdFromSearch('?a=visitor-0142')).toBe('visitor-0142');
    expect(avatarIdFromSearch('?lang=es&a=sample')).toBe('sample');
  });

  it('ignores anything that is not a plain id', () => {
    expect(avatarIdFromSearch('')).toBeNull();
    expect(avatarIdFromSearch('?a=../secret')).toBeNull();
    expect(avatarIdFromSearch('?a=https://elsewhere.example/x.glb')).toBeNull();
    expect(avatarIdFromSearch('?a=UPPER')).toBeNull();
  });
});

describe('the catalog', () => {
  it('accepts the catalog that ships with the app', () => {
    const catalog = parseCatalog(shipped);
    const entry = chooseAvatar(catalog, null);
    expect(entry?.id).toBe('person');
    expect(entry?.photo).toBe(true);
    expect(entry?.credit).toContain('Unsplash');
    expect(titleOf(entry!, 'es')).toBe('De una sola foto');
    expect(chooseAvatar(catalog, 'sample')?.sample).toBe(true);
    for (const avatar of catalog.avatars) {
      expect(avatar.bytes, avatar.id).toBe(statSync(`public/avatars/${avatar.file}`).size);
    }
  });

  it('drops entries whose file could point outside the avatars folder', () => {
    const catalog = parseCatalog({
      default: 'bad',
      avatars: [
        { id: 'bad', file: '../index.html' },
        { id: 'worse', file: 'https://elsewhere.example/x.glb' },
        { id: 'good', file: 'team-01.glb', title: { en: 'Team scan' } },
      ],
    });
    expect(catalog.avatars.map((avatar) => avatar.id)).toEqual(['good']);
    expect(catalog.default).toBe('good');
  });

  it('answers null for a link that names no listed scan', () => {
    expect(chooseAvatar(parseCatalog(shipped), 'nobody')).toBeNull();
  });

  it('refuses an empty or broken catalog', () => {
    expect(() => parseCatalog(null)).toThrow();
    expect(() => parseCatalog({ avatars: [] })).toThrow();
    expect(() => parseCatalog({ avatars: 'x' })).toThrow();
  });
});
