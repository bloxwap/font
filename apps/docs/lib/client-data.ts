'use client';

import { validateData } from './data-validation';
import { useEffect, useState } from 'react';
import { assetUrl } from './site';
import type { FamilyData, Glyph, Language, Languages, LanguageScript } from './types';

const cache = new Map<string, Promise<unknown>>();

/** Clear cached JSON fetches (for test isolation). */
export function resetClientDataCache(): void {
  cache.clear();
}

const HANGUL_L = ['g', 'gg', 'n', 'd', 'dd', 'r', 'm', 'b', 'bb', 's', 'ss', '', 'j', 'jj', 'c', 'k', 't', 'p', 'h'] as const;
const HANGUL_V = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'weo', 'we', 'wi', 'yu', 'eu', 'yi', 'i'] as const;
const HANGUL_T = ['', 'g', 'gg', 'gs', 'n', 'nj', 'nh', 'd', 'l', 'lg', 'lm', 'lb', 'ls', 'lt', 'lp', 'lh', 'm', 'b', 'bs', 's', 'ss', 'ng', 'j', 'c', 'k', 't', 'p', 'h'] as const;

function algorithmicDescription(u: number): string | undefined {
  if (u >= 0xac00 && u <= 0xd7a3) {
    const s = u - 0xac00;
    return `Hangul syllable ${HANGUL_L[Math.floor(s / 588)]}${HANGUL_V[Math.floor((s % 588) / 28)]}${HANGUL_T[s % 28]}`;
  }
  if (
    (u >= 0x3400 && u <= 0x4dbf) || (u >= 0x4e00 && u <= 0x9fff)
    || (u >= 0x20000 && u <= 0x2a6df) || (u >= 0x2a700 && u <= 0x2b739)
    || (u >= 0x2b740 && u <= 0x2b81d) || (u >= 0x2b820 && u <= 0x2cea1)
    || (u >= 0x2ceb0 && u <= 0x2ebe0) || (u >= 0x30000 && u <= 0x3134a)
  ) {
    return `Cjk unified ideograph-${u.toString(16).padStart(4, '0')}`;
  }
  return undefined;
}

type GlyphExtra = string | Pick<Glyph, 'd' | 'alt' | 'v' | 't' | 'f'>;
type CompactGlyphRow = [string, number | null, number, number, number] | [string, number | null, number, number, number, GlyphExtra];
interface CompactGlyphPayload {
  id: string;
  categories?: string[];
  scripts?: string[];
  rows?: CompactGlyphRow[];
  glyphs?: Glyph[];
}

interface RawLanguageRow extends Omit<Language, 'family' | 'families'> {
  family?: string | number;
  families?: (string | number)[];
}
interface RawLanguagesPayload {
  count: number;
  families?: string[];
  scripts: { script: string; count: number; languages: RawLanguageRow[] }[];
  skipped?: boolean;
  error?: string;
}

export function decodeGlyphs(payload: CompactGlyphPayload): Glyph[] {
  if (payload.glyphs) return payload.glyphs;
  const categories = payload.categories ?? [];
  const scripts = payload.scripts ?? [];
  return (payload.rows ?? []).map((row) => {
    const [packedN, u, ci, si, a, extra] = row;
    const n = packedN === '' && u !== null ? `uni${u.toString(16).toUpperCase().padStart(4, '0')}` : packedN;
    const glyph: Glyph = { n, u, c: categories[ci]!, s: scripts[si]!, a };
    if (typeof extra === 'string') {
      glyph.d = extra;
    } else if (extra) {
      if (extra.d !== undefined) glyph.d = extra.d;
      if (extra.alt !== undefined) glyph.alt = extra.alt;
      if (extra.v !== undefined) glyph.v = extra.v;
      if (extra.t !== undefined) glyph.t = extra.t;
      if (extra.f !== undefined) glyph.f = extra.f;
    }
    if (u !== null && glyph.d === undefined) {
      const d = algorithmicDescription(u);
      if (d !== undefined) glyph.d = d;
    }
    return glyph;
  });
}

export function decodeLanguages(raw: RawLanguagesPayload): Languages {
  const table = raw.families;
  if (!table) return raw as Languages;
  return {
    count: raw.count,
    ...(raw.skipped !== undefined ? { skipped: raw.skipped } : {}),
    ...(raw.error !== undefined ? { error: raw.error } : {}),
    scripts: raw.scripts.map((sc) => ({
      script: sc.script,
      count: sc.count,
      languages: sc.languages.map(({ family, families, ...rest }): Language => ({
        ...rest,
        ...(family !== undefined ? { family: typeof family === 'number' ? table[family] : family } : {}),
        ...(families !== undefined ? { families: families.map((f) => (typeof f === 'number' ? table[f]! : f)) } : {}),
      })),
    })),
  };
}

/** Project one family's languages out of the unified languages.json catalog. */
export function languagesForFamily(all: Languages, familyId: string): Languages {
  const isos = new Set<string>();
  const scripts: LanguageScript[] = [];
  for (const sc of all.scripts) {
    const languages = sc.languages.filter((l) => l.families?.includes(familyId));
    if (!languages.length) continue;
    for (const l of languages) isos.add(l.iso);
    scripts.push({ script: sc.script, count: languages.length, languages });
  }
  scripts.sort((a, b) => b.count - a.count);
  return { count: isos.size, scripts };
}

function load<T>(path: string, decode?: (raw: unknown) => T): Promise<T | null> {
  if (!cache.has(path)) {
    cache.set(path, fetch(assetUrl(path))
      .then((response) => (response.ok ? response.json() : null))
      .then((value) => {
        if (value === null) return null;
        const validated = validateData(path, value);
        return decode ? decode(validated) : validated;
      }).catch(() => null).then((value) => { if (value === null) cache.delete(path); return value; }));
  }
  return cache.get(path) as Promise<T | null>;
}

export const loadFamily = (id: string) => load<FamilyData>(`/data/${id}.json`);
/** Every language across the collection (public/data/languages.json). */
export const loadLanguages = () => load<Languages>('/data/languages.json', (v) => decodeLanguages(v as RawLanguagesPayload));
export const loadGlyphs = (id: string) => load<Glyph[]>(`/data/${id}.glyphs.json`, (v) => decodeGlyphs(v as CompactGlyphPayload));

/** Fetch-on-demand JSON with a loading state: undefined while loading, null when missing. */
export function useAsync<T>(loader: () => Promise<T | null>, key: string, enabled = true): T | null | undefined {
  const [state, setState] = useState<{ key: string; value: T | null } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    loader().then((value) => { if (live) setState({ key, value }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);
  return state?.key === key ? state.value : undefined;
}

/** Hand text to the type tester: on the home page directly, elsewhere by navigating to it. */
export interface TesterRequest { family?: string; text?: string; lang?: string; feature?: string }
export const TESTER_EVENT = 'bw-tester';

export function sendToTester(request: TesterRequest): void {
  if (document.getElementById('tester')) {
    window.dispatchEvent(new CustomEvent<TesterRequest>(TESTER_EVENT, { detail: request }));
    return;
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(request)) if (value) params.set(key, value);
  // This cross-page handoff deliberately reloads the standalone tester and its query state.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.href = `${assetUrl('/')}?${params}#tester`;
}
