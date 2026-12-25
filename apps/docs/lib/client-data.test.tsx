import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FONT_VERSION } from './font-version';
import { TESTER_EVENT, decodeGlyphs, decodeLanguages, languagesForFamily, loadFamily, loadGlyphs, loadLanguages, resetClientDataCache, sendToTester, useAsync } from './client-data';

test('client-data loaders validate, cache valid payloads, and clear cache on failure', async () => {
  resetClientDataCache();
  const prevFetch = globalThis.fetch;
  let calls = 0;
  try {
    // Valid languages.json cached across calls.
    globalThis.fetch = (async () => {
      calls++;
      return {
        ok: true,
        json: async () => ({ assetVersion: FONT_VERSION, count: 1, scripts: [{ script: 'Latin', count: 1, languages: [{ iso: 'en', name: 'English' }] }] }),
      } as unknown as Response;
    }) as typeof fetch;

    const first = await loadLanguages();
    const second = await loadLanguages();
    assert.equal(first?.count, 1);
    assert.deepEqual(second, first);
    assert.equal(calls, 1);

    // Valid compact glyphs payload decodes algorithmic uniXXXX names and Hangul/CJK descriptions.
    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => ({
        assetVersion: FONT_VERSION,
        id: 'test-fam',
        categories: ['Lowercase', 'Hangul syllables', 'Ideographs'],
        scripts: ['Latin', 'Hangul', 'Han'],
        rows: [
          ['a', 0x61, 0, 0, 600, 'Latin small letter a'],
          ['', 0xac00, 1, 1, 920],
          ['', 0x4e00, 2, 2, 1000],
        ],
      }),
    }) as unknown as Response) as typeof fetch;
    const glyphs = await loadGlyphs('test-fam');
    assert.equal(glyphs?.length, 3);
    assert.deepEqual(glyphs?.[0], { n: 'a', u: 0x61, c: 'Lowercase', s: 'Latin', a: 600, d: 'Latin small letter a' });
    assert.deepEqual(glyphs?.[1], { n: 'uniAC00', u: 0xac00, c: 'Hangul syllables', s: 'Hangul', a: 920, d: 'Hangul syllable ga' });
    assert.deepEqual(glyphs?.[2], { n: 'uni4E00', u: 0x4e00, c: 'Ideographs', s: 'Han', a: 1000, d: 'Cjk unified ideograph-4e00' });

    // Indexed languages.json decodes family tables and projects per-family lists cleanly.
    const decoded = decodeLanguages({
      count: 2,
      families: ['sans', 'sans-kr'],
      scripts: [
        { script: 'Latin', count: 1, languages: [{ iso: 'eng', name: 'English', autonym: 'English', speakers: 100, alphabet: 'a', family: 0, families: [0, 1] }] },
        { script: 'Hangul', count: 1, languages: [{ iso: 'kor', name: 'Korean', autonym: '한국어', speakers: 80, alphabet: 'ㄱ', family: 1, families: [1] }] },
      ],
    });
    assert.equal(decoded.scripts[0]!.languages[0]!.family, 'sans');
    assert.deepEqual(decoded.scripts[0]!.languages[0]!.families, ['sans', 'sans-kr']);
    const sansOnly = languagesForFamily(decoded, 'sans');
    assert.equal(sansOnly.count, 1);
    assert.deepEqual(sansOnly.scripts.map((s) => s.script), ['Latin']);
    assert.equal(decodeGlyphs({ id: 'legacy', glyphs: [{ n: 'a', u: 0x61, c: 'Lowercase', s: 'Latin', a: 600 }] }).length, 1);
    assert.throws(() => decodeGlyphs({ id: 'mixed', rows: [], glyphs: [] }), /Ambiguous glyph payload/);
    assert.throws(() => decodeGlyphs({ id: 'oob', categories: ['L'], scripts: ['Lat'], rows: [['a', 0x61, 9, 0, 600]] }), /out of bounds/);
    assert.throws(() => decodeLanguages({ count: 1, families: ['sans'], scripts: [{ script: 'Latin', count: 1, languages: [{ iso: 'en', name: 'English', autonym: '', speakers: 0, alphabet: '', family: 9 }] }] }), /out of bounds/);

    // Non-OK response returns null and evicts cache so retry hits fetch again.
    let retryCount = 0;
    globalThis.fetch = (async () => {
      retryCount++;
      return { ok: false } as unknown as Response;
    }) as typeof fetch;
    assert.equal(await loadFamily('missing-fam'), null);
    assert.equal(await loadFamily('missing-fam'), null);
    assert.equal(retryCount, 2);

    // Validation error returns null and evicts cache.
    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => ({ assetVersion: 'wrong' }),
    }) as unknown as Response) as typeof fetch;
    assert.equal(await loadGlyphs('bad-fam'), null);
  } finally {
    globalThis.fetch = prevFetch;
    resetClientDataCache();
  }
});

test('sendToTester dispatches custom event on home page and navigates elsewhere', () => {
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const prevWin = Object.getOwnPropertyDescriptor(globalThis, 'window');
  try {
    const dispatched: CustomEvent[] = [];
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { getElementById: (id: string) => (id === 'tester' ? {} : null) },
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        dispatchEvent: (event: CustomEvent) => { dispatched.push(event); return true; },
        location: { href: '' },
      },
    });
    sendToTester({ family: 'mono', text: '->' });
    assert.equal(dispatched.length, 1);
    assert.equal(dispatched[0]!.type, TESTER_EVENT);
    assert.deepEqual(dispatched[0]!.detail, { family: 'mono', text: '->' });

    // Without #tester, navigates with query params.
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { getElementById: () => null },
    });
    sendToTester({ family: 'pixel', text: 'HI', lang: '' });
    assert.match(globalThis.window.location.href, /\?family=pixel&text=HI#tester$/);
  } finally {
    if (prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else delete (globalThis as Record<string, unknown>).document;
    if (prevWin) Object.defineProperty(globalThis, 'window', prevWin);
    else delete (globalThis as Record<string, unknown>).window;
  }
});

test('useAsync returns undefined during initial SSR render and updates when resolved', async () => {
  function Probe() {
    const value = useAsync(() => Promise.resolve('ready'), 'k');
    return <span>{value === undefined ? 'loading' : value}</span>;
  }
  assert.equal(renderToStaticMarkup(<Probe />), '<span>loading</span>');

  // Exercise client useEffect lifecycle: resolve updates state; cleanup cancels stale resolutions.
  const internals = (React as unknown as {
    __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown };
  }).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const prevH = internals.H;
  let state: unknown = null;
  const cleanups: (() => void)[] = [];
  const setState = (next: unknown) => { state = next; };
  internals.H = {
    useState: (initial: unknown) => [state ?? initial, setState],
    useEffect: (effect: () => (() => void) | void) => {
      const teardown = effect();
      if (teardown) cleanups.push(teardown);
    },
  };
  try {
    let resolveFirst!: (value: string | null) => void;
    const first = useAsync(() => new Promise<string | null>((r) => { resolveFirst = r; }), 'k1');
    assert.equal(first, undefined);
    resolveFirst('loaded');
    await Promise.resolve();
    const afterResolve = useAsync(() => Promise.resolve('loaded'), 'k1');
    assert.equal(afterResolve, 'loaded');

    // Cleanup before resolution prevents stale state overwrite.
    let resolveStale!: (value: string | null) => void;
    useAsync(() => new Promise<string | null>((r) => { resolveStale = r; }), 'k2');
    cleanups.at(-1)?.();
    resolveStale('stale');
    await Promise.resolve();
    assert.deepEqual(state, { key: 'k1', value: 'loaded' });
  } finally {
    internals.H = prevH;
  }
});
