import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { FamilySpecimen, AxesTable, CharacterSets, DownloadTable, FamilyCatalog, FeatureTable, LanguageSupport, WebFiles } from './docs/family-docs';
import { FamilySpecimenClient } from './docs/family-specimen';
import { Downloads } from './home/downloads';
import { Hero } from './home/hero';
import { HeroCode } from './home/hero-code';
import { MonoSpecimen } from './home/mono-specimen';
import { TypeTester } from './home/type-tester';
import { getIndex, getMetas } from '@/lib/font-data';
import type { TesterFamily } from '@/lib/types';

function testerFamily(id: string, scripts: string[]): TesterFamily {
  return {
    id, name: `Bloxwap Sans ${id.slice(5).toUpperCase()}`, style: 'sans', companion: true,
    hasItalic: false, axes: [], instances: [], features: [], languages: [], scripts,
  };
}

test('docs specimens mark native languages and multiline editing', () => {
  for (const [id, language] of [['sans-kr', 'ko'], ['sans-sc', 'zh-Hans'], ['sans-jp', 'ja'], ['sans-arabic', 'ar'], ['sans-hebrew', 'he'], ['sans-armenian', 'hy'], ['sans-georgian', 'ka']] as const) {
    const html = renderToStaticMarkup(<FamilySpecimenClient id={id} name={`Bloxwap ${id}`} style="sans" axes={[]} hasItalic={false} instances={[]} text="sample" />);
    assert.match(html, new RegExp(`lang="${language}"`));
    assert.match(html, /role="textbox" aria-multiline="true"/);
  }
  const japanese = renderToStaticMarkup(<FamilySpecimen id="sans-jp" />);
  assert.match(japanese, /lang="ja"/);
  assert.match(japanese, /あいうえお アイウエオ 日本語/);
});

test('tester uses native default languages and complete tab relationships', () => {
  for (const [id, script, language] of [['sans-kr', 'Hangul', 'ko'], ['sans-sc', 'Han', 'zh-Hans'], ['sans-jp', 'Han', 'ja']] as const) {
    const html = renderToStaticMarkup(<TypeTester families={[testerFamily(id, [script])]} />);
    assert.match(html, new RegExp(`Default \\(${language}\\)`));
    assert.match(html, new RegExp(`lang="${language}"`));
    assert.match(html, /aria-multiline="true"/);
  }
  const html = renderToStaticMarkup(<TypeTester families={[testerFamily('sans-kr', ['Hangul'])]} />);
  for (const view of ['text', 'waterfall', 'weights']) {
    assert.match(html, new RegExp(`id="t-tab-${view}"[^>]*aria-controls="t-view-${view}"`));
    assert.match(html, new RegExp(`id="t-view-${view}" role="tabpanel" aria-labelledby="t-tab-${view}"`));
  }
});

test('hero axis readout is decorative and code regions are named and focusable', () => {
  const hero = renderToStaticMarkup(<Hero version="" zip={null} code={<HeroCode />} statsSlot={null} />);
  assert.doesNotMatch(hero, /<output/);
  assert.match(hero, /<span aria-hidden="true"><span>400<\/span><\/span>/);

  const examples = [
    renderToStaticMarkup(<HeroCode />),
    renderToStaticMarkup(<MonoSpecimen />),
    renderToStaticMarkup(<Downloads families={getMetas()} zip={getIndex().zip} />),
    renderToStaticMarkup(<TypeTester families={[testerFamily('sans-kr', ['Hangul'])]} />),
  ];
  for (const html of examples) {
    assert.doesNotMatch(html, /<pre(?![^>]*role="region")/);
    assert.doesNotMatch(html, /<pre(?![^>]*aria-label="[^"]+")/);
    assert.doesNotMatch(html, /<pre(?![^>]*tabindex="0")/);
  }
});

test('generated tables have named keyboard-scroll regions', () => {
  const tables = [
    renderToStaticMarkup(<AxesTable id="sans" />),
    renderToStaticMarkup(<FeatureTable id="sans" />),
    renderToStaticMarkup(<LanguageSupport />),
    renderToStaticMarkup(<CharacterSets />),
    renderToStaticMarkup(<FamilyCatalog />),
    renderToStaticMarkup(<DownloadTable />),
    renderToStaticMarkup(<WebFiles id="sans" />),
  ];
  for (const html of tables) assert.match(html, /<div class="hig-table-scroll" role="region" aria-label="[^"]+, horizontally scrollable" tabindex="0"><table/);
});
