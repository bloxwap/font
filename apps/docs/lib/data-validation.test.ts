import { FONT_VERSION } from './font-version';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateData } from './data-validation';

const validGlyph = { n: 'a', c: 'Lowercase', s: 'Latin', a: 600, u: 0x61 };
const validLanguages = {
  assetVersion: FONT_VERSION,
  count: 1,
  scripts: [{ script: 'Latin', count: 1, languages: [{ iso: 'en', name: 'English', autonym: 'English', speakers: 1, alphabet: 'a' }] }],
};
const validFamily = {
  assetVersion: FONT_VERSION,
  id: 'sans',
  cssFamily: 'Bloxwap Sans',
  categories: [{ name: 'Lowercase', count: 1 }],
  axes: [{ tag: 'wght', name: 'Weight', min: 100, default: 400, max: 900 }],
  features: [{ tag: 'liga', name: 'Standard Ligatures', chars: 'fi', sequences: ['fi'] }],
  instances: [{ name: 'Regular', coords: { wght: 400 } }],
  locl: [{ otTag: 'ROM', lang: 'ro', script: 'latn' }],
  counts: { glyphs: 10, encoded: 8, features: 1, languages: 1, scripts: 1, instances: 1 },
  coverage: { codepoints: 8, blocks: [], scripts: [] },
  metrics: { upm: 1000, ascender: 800, descender: -200, lineGap: 0, xHeight: 500, capHeight: 700, italicAngle: 0 },
  files: { formats: {}, web: [{ path: 'fonts/BloxwapSans/variable/BloxwapSans[wght].woff2', name: 'Regular', bytes: 1000, variable: true }], zip: null },
  languages: { count: 1, scripts: [{ script: 'Latin', count: 1 }] },
};

test('rejects non-objects, arrays, and wrong assetVersion', () => {
  assert.throws(() => validateData(null as unknown as string, { assetVersion: FONT_VERSION }), /Invalid data path/);
  for (const bad of [null, undefined, 'str', [], { assetVersion: 'stale' }]) {
    assert.throws(() => validateData('/data/index.json', bad), /Invalid data/);
  }
});

test('validates and rejects glyph payloads across all field constraints', () => {
  const validPayload = {
    assetVersion: FONT_VERSION,
    id: 'sans',
    glyphs: [
      { ...validGlyph, alt: [0x61, 0x1f600], v: [{ u: 0x3bc, d: 'Greek small letter mu', c: 'Lowercase', s: 'Greek' }] },
      { n: 'a.ss01', c: 'Lowercase', s: 'Latin', a: 600, u: null },
    ],
  };
  assert.deepEqual(validateData('/data/sans.glyphs.json', validPayload), validPayload);

  const validCompactPayload = {
    assetVersion: FONT_VERSION,
    id: 'sans',
    categories: ['Lowercase', 'Hangul syllables'],
    scripts: ['Latin', 'Hangul'],
    rows: [
      ['a', 0x61, 0, 0, 600, 'Latin small letter a'],
      ['', 0xac00, 1, 1, 920],
      ['a.ss01', null, 0, 0, 600, { d: 'Latin small letter a', t: 'a', f: 'ss01' }],
    ],
  };
  assert.deepEqual(validateData('/data/sans.glyphs.json', validCompactPayload), validCompactPayload);

  const invalidGlyphPayloads = [
    { assetVersion: FONT_VERSION, id: 'sans', categories: [], scripts: [], rows: [], glyphs: [] },
    { assetVersion: FONT_VERSION, id: 'sans', categories: [], scripts: [], rows: [], glyphs: 'bypass' },
    { assetVersion: FONT_VERSION, id: 'sans', categories: ['Lowercase'], scripts: ['Latin'], rows: [['a', 0x61, 9, 0, 600]] },
    { assetVersion: FONT_VERSION, id: 'sans', categories: ['Lowercase'], scripts: ['Latin'], rows: [['a', 0x61, 0, -1, 600]] },
    { assetVersion: FONT_VERSION, id: 'sans', categories: ['Lowercase'], scripts: ['Latin'], rows: [['a', 0xd800, 0, 0, 600]] },
    { assetVersion: FONT_VERSION, id: 'sans', categories: ['Lowercase'], scripts: ['Latin'], rows: [['a', 0x61, 0, 0]] },
    { assetVersion: FONT_VERSION, id: 'sans', categories: ['Lowercase'], scripts: ['Latin'], rows: [['a', 0x61, 0, 0, 600, 123]] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: {} },
    { assetVersion: FONT_VERSION, id: 'mono', glyphs: [] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: [null] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: [{ ...validGlyph, n: 1 }] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: [{ ...validGlyph, c: 1 }] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: [{ ...validGlyph, s: 1 }] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: [{ ...validGlyph, a: Number.NaN }] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: [{ ...validGlyph, u: -1 }] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: [{ ...validGlyph, u: 0xd800 }] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: [{ ...validGlyph, u: 0x110000 }] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: [{ ...validGlyph, u: 1.5 }] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: [{ ...validGlyph, alt: 'bad' }] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: [{ ...validGlyph, alt: [0xdfff] }] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: [{ ...validGlyph, v: 'bad' }] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: [{ ...validGlyph, v: [{ u: 0xd800 }] }] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: [{ ...validGlyph, d: 12345 }] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: [{ ...validGlyph, t: 123 }] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: [{ ...validGlyph, f: 123 }] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: [{ ...validGlyph, v: [{ u: 0x3bc, d: 99 }] }] },
    { assetVersion: FONT_VERSION, id: 'sans', glyphs: new Array(1) },
  ];
  for (const data of invalidGlyphPayloads) {
    assert.throws(() => validateData('/data/sans.glyphs.json', data), /Invalid glyph data/);
  }
});

test('validates and rejects languages.json payloads', () => {
  assert.deepEqual(validateData('/data/languages.json', validLanguages), validLanguages);
  const indexedLanguages = {
    assetVersion: FONT_VERSION,
    count: 1,
    families: ['sans', 'mono'],
    scripts: [{ script: 'Latin', count: 1, languages: [{ iso: 'en', name: 'English', family: 0, families: [0, 1] }] }],
  };
  assert.deepEqual(validateData('/data/languages.json', indexedLanguages), indexedLanguages);

  const invalidLanguages = [
    { assetVersion: FONT_VERSION, count: -1, scripts: [] },
    { assetVersion: FONT_VERSION, scripts: 'bad' },
    { assetVersion: FONT_VERSION, scripts: [null] },
    { assetVersion: FONT_VERSION, scripts: [{ script: 1, languages: [] }] },
    { assetVersion: FONT_VERSION, scripts: [{ script: 'Latin', count: -1, languages: [] }] },
    { assetVersion: FONT_VERSION, scripts: [{ script: 'Latin', languages: 'bad' }] },
    { assetVersion: FONT_VERSION, scripts: [{ script: 'Latin', languages: [{ iso: 1, name: 'English' }] }] },
    { assetVersion: FONT_VERSION, scripts: [{ script: 'Latin', languages: [{ iso: 'en', name: 1 }] }] },
    { assetVersion: FONT_VERSION, scripts: [{ script: 'Latin', languages: [{ iso: 'en', name: 'English', autonym: 123 }] }] },
    { assetVersion: FONT_VERSION, scripts: [{ script: 'Latin', languages: [{ iso: 'en', name: 'English', speakers: -5 }] }] },
    { assetVersion: FONT_VERSION, families: [123], scripts: [] },
    { assetVersion: FONT_VERSION, families: ['sans'], scripts: [{ script: 'Latin', languages: [{ iso: 'en', name: 'English', family: 5 }] }] },
    { assetVersion: FONT_VERSION, families: ['sans'], scripts: [{ script: 'Latin', languages: [{ iso: 'en', name: 'English', families: [0, 2] }] }] },
  ];
  for (const data of invalidLanguages) {
    assert.throws(() => validateData('/data/languages.json', data), /Invalid languages/);
  }
  assert.throws(() => validateData('/data/foo-languages.json', validLanguages), /Invalid family:/);
});

test('validates and rejects family JSON payloads', () => {
  assert.deepEqual(validateData('/data/sans.json', validFamily), validFamily);

  const invalidTopLevel = [
    { ...validFamily, id: 'mono' },
    { ...validFamily, axes: 'bad' },
    { ...validFamily, features: 'bad' },
    { ...validFamily, files: null },
    { ...validFamily, files: { web: 'bad' } },
    { ...validFamily, metrics: null },
    { ...validFamily, metrics: { ...validFamily.metrics, upm: 0 } },
    { ...validFamily, metrics: { ...validFamily.metrics, upm: Number.POSITIVE_INFINITY } },
    { ...validFamily, metrics: { ...validFamily.metrics, upm: '1000' } },
    { ...validFamily, metrics: { ...validFamily.metrics, upm: true } },
    { ...validFamily, languages: null },
  ];
  for (const data of invalidTopLevel) {
    assert.throws(() => validateData('/data/sans.json', data), /Invalid family:/);
  }

  const sparse = new Array(1);
  const invalidFields = [
    { ...validFamily, cssFamily: 123 },
    { ...validFamily, categories: 'bad' },
    { ...validFamily, files: { ...validFamily.files, formats: 'bad' } },
    { ...validFamily, files: { ...validFamily.files, zip: { path: '../escape.zip', bytes: 10 } } },
    { ...validFamily, axes: [{ tag: 'wght', min: 500, default: 400, max: 900 }] },
    { ...validFamily, axes: [{ tag: 'wght', min: 100, default: 950, max: 900 }] },
    { ...validFamily, features: [{ tag: 'liga', name: 'Ligatures', chars: 'fi', sequences: [123] }] },
    { ...validFamily, instances: 'bad' },
    { ...validFamily, instances: [{ name: 'Regular', coords: { wght: Number.POSITIVE_INFINITY } }] },
    { ...validFamily, locl: undefined },
    { ...validFamily, locl: [null] },
    { ...validFamily, locl: [{ lang: 42 }] },
    { ...validFamily, metrics: { ...validFamily.metrics, ascender: Number.NaN } },
    { ...validFamily, metrics: { ...validFamily.metrics, descender: Number.NEGATIVE_INFINITY } },
    { ...validFamily, counts: { glyphs: -1 } },
    { ...validFamily, coverage: { blocks: 'bad', scripts: [] } },
    { ...validFamily, coverage: { blocks: [null], scripts: [] } },
    { ...validFamily, coverage: { blocks: sparse, scripts: [] } },
    { ...validFamily, coverage: { blocks: [], scripts: [null] } },
    { ...validFamily, files: { ...validFamily.files, web: [{ path: '/abs.woff2', name: 'x', bytes: 1 }] } },
    { ...validFamily, files: { ...validFamily.files, web: [{ path: '../escape.woff2', name: 'x', bytes: 1 }] } },
    { ...validFamily, files: { ...validFamily.files, web: [{ path: '..\\..\\etc\\passwd', name: 'x', bytes: 1 }] } },
    { ...validFamily, files: { ...validFamily.files, web: [{ path: 'https://evil.com/x.woff2', name: 'x', bytes: 1 }] } },
    { ...validFamily, files: { ...validFamily.files, web: [{ path: 'fonts/a.woff2', name: 'x', bytes: Number.NaN }] } },
  ];
  for (const data of invalidFields) {
    assert.throws(() => validateData('/data/sans.json', data), /Invalid family fields/);
  }

  // Nested languages object must also pass languages.json validation.
  assert.throws(
    () => validateData('/data/sans.json', { ...validFamily, languages: { scripts: 'bad' } }),
    /Invalid languages/,
  );
});

test('validates and rejects index.json payloads', () => {
  const validIndex = { assetVersion: FONT_VERSION, catalog: [{ id: 'sans' }], families: [{ id: 'sans' }] };
  assert.deepEqual(validateData('/data/index.json', validIndex), validIndex);
  assert.throws(() => validateData('/data/index.json', { assetVersion: FONT_VERSION, catalog: null, families: [] }), /Invalid index/);
  assert.throws(() => validateData('/data/index.json', { assetVersion: FONT_VERSION, catalog: [], families: null }), /Invalid index/);
  assert.throws(() => validateData('/data/index.json', { assetVersion: FONT_VERSION, catalog: [null], families: [] }), /Invalid index/);
  assert.throws(() => validateData('/data/index.json', { assetVersion: FONT_VERSION, catalog: [], families: [null] }), /Invalid index/);
  assert.throws(() => validateData('/data/index.json', { assetVersion: FONT_VERSION, catalog: new Array(1), families: [] }), /Invalid index/);
});
