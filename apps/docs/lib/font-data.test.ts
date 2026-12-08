import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getCatalog,
  getCatalogEntry,
  getFamily,
  getIndex,
  getMetas,
  getReadyFamilies,
  getTotals,
  readPublic,
  toGlyphFamily,
  toLanguageFamily,
  toMeta,
  toTesterFamilies,
} from './font-data';

test('font-data reads real public/data artifacts and projects metas and widget models', () => {
  const index = getIndex();
  assert.ok(index.catalog.length >= 17);
  assert.equal(getCatalog().length, index.catalog.length);
  assert.equal(getCatalogEntry('sans')?.id, 'sans');
  assert.equal(getCatalogEntry('does-not-exist'), undefined);

  const sans = getFamily('sans');
  assert.ok(sans);
  assert.equal(sans.id, 'sans');
  assert.equal(getFamily('nonexistent-family'), null);

  const ready = getReadyFamilies();
  assert.equal(ready[0]!.id, 'sans');
  assert.equal(ready[1]!.id, 'mono');
  assert.equal(ready[2]!.id, 'pixel');

  const metas = getMetas();
  assert.equal(metas.length, ready.length);
  const sansMeta = toMeta(sans);
  assert.equal(sansMeta.companion, false);

  // Companion families share identical feature/axis/instance references across Flight serialization.
  const testerFamilies = toTesterFamilies(metas);
  assert.equal(testerFamilies.length, metas.length);
  const arabicSans = testerFamilies.find((f) => f.id === 'sans-arabic');
  assert.ok(arabicSans && arabicSans.scripts.length > 0);
  // Also test feature label fallback and missing-wght instance coords.
  const syntheticMeta = {
    ...sansMeta,
    id: 'synthetic',
    companion: true,
    instances: [{ name: 'NoWght', coords: { ROND: 50 } }],
    features: [
      { tag: 'zz01', tables: ['GSUB'], name: 'zz01', label: null, toggle: true, chars: '', sequences: [] },
      { tag: 'zz02', tables: ['GSUB'], name: 'Custom Name', label: null, toggle: true, chars: '', sequences: [] },
    ],
  };
  const [syntheticTester] = toTesterFamilies([syntheticMeta]);
  assert.deepEqual(syntheticTester!.features, [
    { tag: 'zz01', label: '' },
    { tag: 'zz02', label: 'Custom Name' },
  ]);
  assert.deepEqual(syntheticTester!.instances, [{ name: 'NoWght', coords: {} }]);

  const glyphFamilies = metas.map(toGlyphFamily);
  assert.equal(glyphFamilies[0]!.glyphCount, sansMeta.counts.glyphs);
  const langFamily = toLanguageFamily(metas.find((m) => m.id === 'sans-kr')!);
  assert.ok(langFamily.highlights.some((h) => h.label === 'Hangul syllables'));

  const ofl = readPublic('OFL.txt');
  assert.ok(ofl && ofl.includes('SIL OPEN FONT LICENSE'));
  // Second call hits cache.
  assert.equal(readPublic('OFL.txt'), ofl);
  assert.equal(readPublic('definitely-missing-file.txt'), null);

  const totals = getTotals();
  assert.ok(totals.families >= 17);
  assert.ok(totals.characters > 10000);
  assert.ok(totals.version.length > 0);
});
