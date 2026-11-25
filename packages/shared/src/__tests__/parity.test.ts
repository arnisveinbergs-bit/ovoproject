import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES } from '../config.js';
import { resources } from '../i18n/index.js';

const flatten = (obj: unknown, prefix = ''): string[] =>
  typeof obj === 'object' && obj !== null
    ? Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) => flatten(v, prefix ? `${prefix}.${k}` : k))
    : [prefix];

describe('i18n parity', () => {
  it('every language has identical keys in every namespace', () => {
    const namespaces = new Set(SUPPORTED_LOCALES.flatMap((l) => Object.keys(resources[l])));
    for (const ns of namespaces) {
      const sets = SUPPORTED_LOCALES.map((l) => new Set(flatten((resources[l] as Record<string, unknown>)[ns])));
      const union = new Set(sets.flatMap((s) => [...s]));
      SUPPORTED_LOCALES.forEach((l, i) => {
        const missing = [...union].filter((k) => !sets[i]!.has(k));
        expect(missing, `${l}/${ns} missing`).toEqual([]);
      });
    }
  });

  it('ICU placeholders match the English source', () => {
    // Top-level ICU arguments only ({name} or {name, plural …}); plural bodies differ per language.
    const placeholders = (s: string) => {
      const out: string[] = [];
      let depth = 0;
      for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (ch === '{') {
          depth++;
          if (depth === 1) {
            const m = /^\{\s*(\w+)\s*[,}]/.exec(s.slice(i));
            if (m) out.push(m[1]!);
          }
        } else if (ch === '}') depth--;
      }
      return out.sort();
    };
    const en = resources.en as Record<string, unknown>;
    for (const l of SUPPORTED_LOCALES) {
      const other = resources[l] as Record<string, unknown>;
      for (const ns of Object.keys(en)) {
        const walk = (a: unknown, b: unknown, path: string) => {
          if (typeof a === 'string') {
            expect(placeholders(b as string), `${l}/${ns}.${path}`).toEqual(placeholders(a));
            return;
          }
          for (const [k, v] of Object.entries(a as Record<string, unknown>))
            walk(v, (b as Record<string, unknown>)[k], path ? `${path}.${k}` : k);
        };
        walk(en[ns], other[ns], '');
      }
    }
  });
});
