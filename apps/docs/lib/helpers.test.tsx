import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { coverageHighlights } from './coverage';
import { PRIMARY, familyLanguage, fontStack, instanceName, shortName, weightLadder } from './families';
import { DEFAULT_ON, FEATURE_INFO, enableKnownFeature, featureDescription, featureRank, featureSample } from './features';
import { baseOptions } from './layout.shared';
import { QUICK_ROLL } from './number-flow';
import { RELEASE_TAG } from './release-version';
import { assetUrl, basePath, downloadUrl, fileUrl, productName, publicUrl, repository, siteUrl, stylesheetHref } from './site';
import { homeSocial, socialImagePath, socialImageSegments, socialMetadata } from './social';

test('coverageHighlights formats Hangul, Han, RTL/script companions, and generic scripts while skipping Common', () => {
  const highlights = coverageHighlights({
    coverage: {
      codepoints: 20000,
      blocks: [{ name: 'Hangul Syllables', start: 0xac00, end: 0xd7a3, count: 11172, assigned: 11172 }],
      scripts: [
        { script: 'Hangul', count: 11172 },
        { script: 'Han', count: 6260 },
        { script: 'Arabic', count: 400 },
        { script: 'Hebrew', count: 110 },
        { script: 'Armenian', count: 95 },
        { script: 'Georgian', count: 120 },
        { script: 'Common', count: 500 },
        { script: 'Latin', count: 1083 },
      ],
    },
  });
  assert.deepEqual(highlights, [
    { value: '11,172', label: 'Hangul syllables' },
    { value: '6,260', label: 'hanzi' },
    { value: '400', label: 'Arabic characters' },
    { value: '110', label: 'Hebrew characters' },
    { value: '95', label: 'Armenian characters' },
    { value: '120', label: 'Georgian characters' },
    { value: '1,083', label: 'Latin characters' },
  ]);
  assert.deepEqual(coverageHighlights({ coverage: { codepoints: 0, blocks: [], scripts: [] } }), []);
});

test('families helpers resolve short names, CSS stacks, instance names, and weight ladders', () => {
  assert.deepEqual(PRIMARY, ['sans', 'mono', 'pixel']);
  assert.equal(shortName('Bloxwap Sans KR'), 'Sans KR');
  assert.equal(shortName('Custom'), 'Custom');
  assert.equal(familyLanguage('sans-kr'), 'ko');
  assert.equal(familyLanguage('mono-sc'), 'zh-Hans');
  assert.equal(familyLanguage('sans-jp'), 'ja');
  assert.equal(familyLanguage('sans-arabic'), 'ar');
  assert.equal(familyLanguage('sans-hebrew'), 'he');
  assert.equal(familyLanguage('sans-armenian'), 'hy');
  assert.equal(familyLanguage('sans-georgian'), 'ka');
  assert.equal(familyLanguage('sans'), undefined);

  assert.ok(fontStack('Bloxwap Sans', 'sans').startsWith('"Bloxwap Sans", ui-rounded'));
  assert.ok(fontStack('Bloxwap Sans KR', 'sans').startsWith('"Bloxwap Sans KR", "Bloxwap Sans", ui-rounded'));
  assert.ok(fontStack('Bloxwap Mono JP', 'mono').startsWith('"Bloxwap Mono JP", "Bloxwap Mono", ui-monospace'));
  assert.ok(fontStack('Bloxwap Pixel', 'pixel').startsWith('"Bloxwap Pixel", "Bloxwap Mono"'));
  assert.ok(fontStack('Bloxwap Display', 'display').includes('ui-rounded'));
  for (const protoStyle of ['toString', 'constructor', '__proto__', 'valueOf']) {
    const stack = fontStack('Bloxwap Sans', protoStyle);
    assert.ok(stack.startsWith('"Bloxwap Sans", ui-rounded'), `${protoStyle}: ${stack}`);
    assert.ok(!stack.includes('function') && !stack.includes('[object Object]'), `${protoStyle}: ${stack}`);
  }

  assert.equal(instanceName(undefined, 400), 'Regular');
  assert.equal(instanceName([], 700.2), 'Bold');
  assert.equal(instanceName([{ name: 'SemiBold Italic', coords: { wght: 600 } }], 600), 'SemiBold');
  assert.equal(instanceName([{ name: 'Regular', coords: { wght: 400 } }], 450), '');

  assert.equal(weightLadder(undefined).length, 9);
  assert.deepEqual(
    weightLadder([
      { name: 'Regular', coords: { wght: 400 } },
      { name: 'Rounded', coords: { ROND: 100 } },
      { name: 'Bold', coords: { wght: 700.4 } },
    ]),
    [{ name: 'Regular', weight: 400 }, { name: 'Bold', weight: 700 }],
  );
});

test('features helpers rank tags and build descriptions and preview samples', () => {
  assert.ok(DEFAULT_ON.has('liga') && FEATURE_INFO.zero);
  assert.equal(featureRank('ss01'), 0);
  assert.equal(featureRank('kern'), 21);
  assert.equal(featureRank('zzzz'), 99);

  assert.equal(featureDescription('zero', 'Slashed Zero', '0'), FEATURE_INFO.zero!.description);
  assert.equal(featureDescription('ss01', 'Single-storey a', 'aáàâäãåāăąæbcdef'), 'Single-storey a: changes a á à â ä ã å ā ă ą æ b.');
  assert.equal(featureDescription('cv01', 'Alternate 1', ''), 'Alternate 1.');
  assert.equal(featureDescription('custom', 'Custom Feature', 'x'), 'Custom Feature');

  assert.equal(featureSample('zero', '0', []), FEATURE_INFO.zero!.sample);
  assert.equal(featureSample('ss01', 'aáà', []), 'a á à');
  assert.equal(featureSample('salt', 'abc', ['->', '=>']), '-> =>');
  assert.equal(featureSample('salt', 'abcdef', []), 'abcdef');
  assert.equal(featureSample('salt', '', []), '');

  // Prototype keys from untrusted URL query parameters must not match or mutate feature state.
  const baseFeatures = { zero: false, ss01: false };
  for (const protoKey of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    const next = enableKnownFeature(baseFeatures, protoKey);
    assert.strictEqual(next, baseFeatures);
    assert.equal(Object.hasOwn(next, protoKey), false);
    assert.equal(featureDescription(protoKey, 'Fallback', ''), 'Fallback');
    assert.equal(featureSample(protoKey, '', []), '');
  }
  assert.deepEqual(enableKnownFeature(baseFeatures, 'zero'), { zero: true, ss01: false });
});

test('site, social, number-flow, release-version, and layout.shared helpers return consistent URLs and metadata', () => {
  assert.equal(productName, 'Bloxwap Font');
  assert.equal(QUICK_ROLL.duration, 320);
  assert.match(RELEASE_TAG, /^v\d/);
  assert.equal(assetUrl('/data/index.json'), `${basePath}/data/index.json`);
  assert.ok(fileUrl('fonts/BloxwapSans/variable/BloxwapSans[wght].woff2').includes('BloxwapSans%5Bwght%5D.woff2?v='));
  assert.ok(!fileUrl('fonts/BloxwapSans/variable/BloxwapSans[wght].woff2', { version: false }).includes('?v='));
  assert.equal(publicUrl('bloxwap-font.css'), `${siteUrl}${basePath}/bloxwap-font.css`);
  assert.equal(downloadUrl('downloads/BloxwapSans.zip'), `${repository}/releases/download/${RELEASE_TAG}/BloxwapSans.zip`);
  assert.ok(stylesheetHref.includes('/bloxwap-font.css?v='));

  // Lone UTF-16 surrogates are replaced with U+FFFD rather than throwing URIError.
  assert.ok(fileUrl('fonts/\uD800.woff2').includes('%EF%BF%BD.woff2'));
  assert.ok(publicUrl('fonts/\uDC00.woff2').includes('%EF%BF%BD.woff2'));
  assert.ok(downloadUrl('downloads/\uD800.zip').includes('%EF%BF%BD.zip'));
  assert.ok(fileUrl('fonts/\uD83D\uDE00.woff2').includes('%F0%9F%98%80.woff2'));

  assert.deepEqual(socialImageSegments(), ['home.png']);
  assert.deepEqual(socialImageSegments([]), ['docs', 'index.png']);
  assert.deepEqual(socialImageSegments(['families', 'sans']), ['docs', 'families', 'sans.png']);
  assert.equal(socialImagePath(['usage']), '/og/docs/usage.png');

  const homeMeta = socialMetadata({ ...homeSocial, path: '/', imagePath: socialImagePath() });
  assert.equal(homeMeta.openGraph?.title, 'Bloxwap Font — Sans, Mono & Pixel typefaces');
  const pageMeta = socialMetadata({ title: 'Usage', description: 'CSS usage', path: '/docs/usage/', imagePath: socialImagePath(['usage']) });
  assert.equal(pageMeta.openGraph?.title, 'Usage · Bloxwap Font');
  const slashMeta = socialMetadata({ title: 'Slash', description: 'D', path: '//', imagePath: '//og/home.png' });
  assert.ok(String(slashMeta.alternates?.canonical).startsWith(`${siteUrl}/`));
  const schemeMeta = socialMetadata({ title: 'Evil', description: 'D', path: '//evil.com/x', imagePath: '/og/home.png' });
  assert.ok(String(schemeMeta.alternates?.canonical).startsWith(`${siteUrl}/`));

  const layout = baseOptions();
  assert.equal(layout.githubUrl, repository);
  const navHtml = renderToStaticMarkup(<>{layout.nav?.title}</>);
  assert.match(navHtml, /bloxwap-icon-green\.svg/);
  assert.match(navHtml, /Font/);
});
