'use client';

import { validateData } from './data-validation';
import { useEffect, useState } from 'react';
import { assetUrl } from './site';
import type { FamilyData, Glyph, Languages } from './types';

const cache = new Map<string, Promise<unknown>>();

/** Clear cached JSON fetches (for test isolation). */
export function resetClientDataCache(): void {
  cache.clear();
}

function load<T>(path: string): Promise<T | null> {
  if (!cache.has(path)) {
    cache.set(path, fetch(assetUrl(path))
      .then((response) => (response.ok ? response.json() : null))
      .then((value) => value === null ? null : validateData(path, value)).catch(() => null).then((value) => { if (value === null) cache.delete(path); return value; }));
  }
  return cache.get(path) as Promise<T | null>;
}

export const loadFamily = (id: string) => load<FamilyData>(`/data/${id}.json`);
/** Every language across the collection (public/data/languages.json). */
export const loadLanguages = () => load<Languages>('/data/languages.json');
export const loadGlyphs = (id: string) => load<{ id: string; glyphs: Glyph[] }>(`/data/${id}.glyphs.json`).then((d) => d?.glyphs ?? null);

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
