import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STRINGS, pickLang } from '../src/i18n';

describe('translations', () => {
  it('has the same entries in English and Spanish, none empty', () => {
    expect(Object.keys(STRINGS.es).sort()).toEqual(Object.keys(STRINGS.en).sort());
    for (const lang of ['en', 'es'] as const) {
      for (const [key, value] of Object.entries(STRINGS[lang])) {
        expect(value.trim(), `${lang} ${key}`).not.toBe('');
      }
    }
  });

  it('keeps placeholders in both languages', () => {
    for (const [key, value] of Object.entries(STRINGS.en)) {
      const names = value.match(/\{\w+\}/g) ?? [];
      for (const name of names) expect(STRINGS.es[key as keyof typeof STRINGS.es], key).toContain(name);
    }
  });

  it('covers every text the page and the code ask for', () => {
    const sources = ['index.html', 'src/main.ts', 'src/capture.ts'].map((file) => readFileSync(file, 'utf8')).join('\n');
    const asked = new Set<string>();
    for (const match of sources.matchAll(/data-i18n(?:-label)?="([^"]+)"/g)) asked.add(match[1]);
    for (const match of sources.matchAll(/\bt\('([a-zA-Z.]+)'/g)) asked.add(match[1]);
    for (const match of sources.matchAll(/'((?:capture|fault|meta|info|hint)\.[a-zA-Z.]+)'/g)) asked.add(match[1]);
    expect(asked.size).toBeGreaterThan(40);
    for (const key of asked) expect(STRINGS.en, key).toHaveProperty([key]);
  });
});

describe('choosing the language', () => {
  it('prefers the link, then the saved choice, then the phone', () => {
    expect(pickLang('?lang=es', 'en', ['en-US'])).toBe('es');
    expect(pickLang('', 'es', ['en-US'])).toBe('es');
    expect(pickLang('', null, ['es-AR', 'en'])).toBe('es');
    expect(pickLang('', null, ['fr-FR', 'en-GB'])).toBe('en');
    expect(pickLang('?lang=de', null, ['pt-BR'])).toBe('en');
  });
});
