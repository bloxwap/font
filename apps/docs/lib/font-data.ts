/**
 * Build-time access to the data tools/site_data.py writes into public/data/. Server-only
 * (reads the file system during `next build`), so every number on the site is the number
 * in the fonts that ship with it.
 */
import { validateData } from './data-validation';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { coverageHighlights } from './coverage';
import type { CatalogEntry, FamilyData, FamilyMeta, FamilyOption, FeatureSummary, FontIndex, GlyphFamily, LanguageFamily, TesterFamily, WeightInstance } from './types';

function resolvePublicDir(): string {
  const cwdPublic = join(process.cwd(), 'public');
  if (existsSync(join(cwdPublic, 'data'))) return cwdPublic;
  const workspacePublic = join(process.cwd(), 'apps', 'docs', 'public');
  if (existsSync(join(workspacePublic, 'data'))) return workspacePublic;
  return cwdPublic;
}

const PUBLIC_DIR = resolvePublicDir();
const DATA = join(PUBLIC_DIR, 'data');
const cache = new Map<string, unknown>();

function containedFile(dir: string, name: string): string | null {
  if (!name || name.includes('\0')) return null;
  const root = resolve(dir);
  const target = resolve(root, name);
  if (!target.startsWith(root + sep)) return null;
  try {
    return statSync(target).isFile() ? target : null;
  } catch {
    return null;
  }
}

function readJson<T>(name: string): T | null {
  if (cache.has(name)) return cache.get(name) as T | null;
  const path = containedFile(DATA, name);
  const value = path ? (validateData(name, JSON.parse(readFileSync(path, 'utf8'))) as T) : null;
  cache.set(name, value);
  return value;
}

const EMPTY_INDEX: FontIndex = { generated: '', catalog: [], families: [], zip: null };

export function getIndex(): FontIndex {
  return readJson<FontIndex>('index.json') ?? EMPTY_INDEX;
}

export function getCatalog(): CatalogEntry[] { return getIndex().catalog; }

export function getCatalogEntry(id: string): CatalogEntry | undefined {
  return getCatalog().find((entry) => entry.id === id);
}

/** Full data for a family the website can render (data JSON and web fonts present), else null. */
export function getFamily(id: string): FamilyData | null {
  const entry = getCatalogEntry(id);
  if (entry && !entry.web) return null;
  const data = readJson<FamilyData>(`${id}.json`);
  return data && data.web !== false ? data : null;
}

const ORDER = ['sans', 'mono', 'pixel'];
const rank = (id: string) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);

/** Families the website can render: Sans, Mono, Pixel, then companions in catalog order. */
export function getReadyFamilies(): FamilyData[] {
  return getCatalog()
    .map((entry) => getFamily(entry.id))
    .filter((f): f is FamilyData => f !== null)
    .sort((a, b) => rank(a.id) - rank(b.id));
}

/** Server-side metadata shared by cards, downloads and the widget projections below. */
export function toMeta(data: FamilyData): FamilyMeta {
  return {
    id: data.id, name: data.cssFamily, ps: data.fileStem, style: data.style,
    companion: !['sans', 'mono', 'pixel'].includes(data.id), blurb: data.blurb, version: data.version,
    hasItalic: data.hasItalic, metrics: data.metrics, axes: data.axes, instances: data.instances,
    features: data.features.filter((f) => f.toggle), locl: data.locl, counts: data.counts,
    coverage: { ...data.coverage, blocks: data.coverage.blocks.filter((b) => b.count >= 16) },
    files: data.files,
  };
}

export function getMetas(): FamilyMeta[] { return getReadyFamilies().map(toMeta); }

function familyOption(meta: FamilyMeta): FamilyOption {
  return { id: meta.id, name: meta.name, style: meta.style, companion: meta.companion };
}

const instanceListCache = new Map<string, WeightInstance[]>();

function weightInstances(meta: FamilyMeta): WeightInstance[] {
  const list = meta.instances.map((i): WeightInstance => ({ name: i.name, coords: i.coords.wght == null ? {} : { wght: i.coords.wght } }));
  const key = JSON.stringify(list);
  let shared = instanceListCache.get(key);
  if (!shared) {
    shared = list;
    instanceListCache.set(key, shared);
  }
  return shared;
}

const testerAxisCache = new Map<string, { tag: string; min: number; default: number; max: number }[]>();
const glyphAxisCache = new Map<string, { tag: string; min: number; max: number }[]>();

export function toTesterFamilies(metas: FamilyMeta[]): TesterFamily[] {
  // Companion families share feature, instance, and axis lists. Shared references let Flight send each list once.
  const featureLists = new Map<string, FeatureSummary[]>();
  return metas.map((meta) => {
    const features = meta.features.map(({ tag, name, label }) => ({ tag, label: label || (name !== tag ? name : '') }));
    const key = JSON.stringify(features);
    if (!featureLists.has(key)) featureLists.set(key, features);
    const axes = meta.axes.map(({ tag, min, default: value, max }) => ({ tag, min, default: value, max }));
    const axesKey = JSON.stringify(axes);
    let sharedAxes = testerAxisCache.get(axesKey);
    if (!sharedAxes) { sharedAxes = axes; testerAxisCache.set(axesKey, sharedAxes); }
    return {
      ...familyOption(meta), hasItalic: meta.hasItalic,
      axes: sharedAxes,
      instances: weightInstances(meta), features: featureLists.get(key)!,
      languages: [...new Set(meta.locl.map((l) => l.lang))],
      scripts: meta.companion ? meta.coverage.scripts.map((s) => s.script) : [],
    };
  });
}

export function toGlyphFamily(meta: FamilyMeta): GlyphFamily {
  const { upm, ascender, descender, xHeight, capHeight } = meta.metrics;
  const axes = meta.axes.map(({ tag, min, max }) => ({ tag, min, max }));
  const axesKey = JSON.stringify(axes);
  let sharedAxes = glyphAxisCache.get(axesKey);
  if (!sharedAxes) { sharedAxes = axes; glyphAxisCache.set(axesKey, sharedAxes); }
  return {
    ...familyOption(meta), glyphCount: meta.counts.glyphs,
    axes: sharedAxes,
    instances: weightInstances(meta), metrics: { upm, ascender, descender, xHeight, capHeight },
  };
}

export function toLanguageFamily(meta: FamilyMeta): LanguageFamily {
  return { ...familyOption(meta), highlights: coverageHighlights(meta) };
}

const publicCache = new Map<string, string | null>();

/** Read a file from public/ (OFL.txt, bloxwap-font.css) at build time. */
export function readPublic(name: string): string | null {
  if (publicCache.has(name)) return publicCache.get(name)!;
  const path = containedFile(PUBLIC_DIR, name);
  const value = path ? readFileSync(path, 'utf8') : null;
  publicCache.set(name, value);
  return value;
}

/** Headline numbers for the whole collection (de-duplicated across families by site_data.py). */
export function getTotals() {
  const t = getIndex().totals;
  return {
    families: t?.families ?? getReadyFamilies().length,
    scripts: t?.scripts ?? [],
    characters: t?.characters ?? 0,
    languages: t?.languages ?? 0,
    languagesNote: t?.languagesNote ?? '',
    staticFonts: t?.staticFonts ?? 0,
    variableFonts: t?.variableFonts ?? 0,
    version: getFamily('sans')?.version ?? '',
  };
}
