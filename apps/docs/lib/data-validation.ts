import { FONT_VERSION } from './font-version';
/** Reject malformed generated artifacts before they enter component state. */
export function validateData(path: string, value: unknown): unknown {
  if (typeof path !== 'string') throw new Error('Invalid data path');
  const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const optStr = (v: unknown): boolean => v === undefined || typeof v === 'string';
  const denseEvery = (v: unknown, pred: (item: unknown) => boolean): boolean => {
    if (!Array.isArray(v)) return false;
    for (let i = 0; i < v.length; i++) {
      if (!(i in v) || !pred(v[i])) return false;
    }
    return true;
  };
  const scalar = (v: unknown) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0x10ffff && !(v >= 0xd800 && v <= 0xdfff);
  const safeWebPath = (v: unknown) =>
    typeof v === 'string' && v.length > 0 && !v.startsWith('/') && !v.includes('\\') && !v.includes(':') && !v.includes('\0')
    && !v.split('/').some((seg) => seg === '' || seg === '.' || seg === '..');
  if (!object(value) || value.assetVersion !== FONT_VERSION) throw new Error(`Invalid data: ${path}`);
  if (path.endsWith('.glyphs.json')) {
    if (
      value.id !== path.split('/').pop()?.replace('.glyphs.json', '')
      || !denseEvery(value.glyphs, (g) =>
        object(g) && typeof g.n === 'string' && typeof g.c === 'string' && typeof g.s === 'string'
        && finite(g.a) && (g.u === null || scalar(g.u)) && optStr(g.d) && optStr(g.t) && optStr(g.f)
        && (g.alt === undefined || denseEvery(g.alt, scalar))
        && (g.v === undefined || denseEvery(g.v, (v) => object(v) && scalar(v.u) && optStr(v.d) && optStr(v.c) && optStr(v.s))))
    ) throw new Error(`Invalid glyph data: ${path}`);
  } else if (path.endsWith('languages.json')) {
    if (
      !denseEvery(value.scripts, (s) =>
        object(s) && typeof s.script === 'string'
        && denseEvery(s.languages, (l) => object(l) && typeof l.iso === 'string' && typeof l.name === 'string'))
    ) throw new Error(`Invalid languages: ${path}`);
  } else if (!path.endsWith('index.json')) {
    if (
      value.id !== path.split('/').pop()?.replace('.json', '')
      || !Array.isArray(value.axes) || !Array.isArray(value.features)
      || !object(value.files) || !Array.isArray(value.files.web)
      || !object(value.metrics) || !finite(value.metrics.upm) || value.metrics.upm <= 0
      || !object(value.languages)
    ) throw new Error(`Invalid family: ${path}`);
    if (
      !denseEvery(value.axes, (a) => object(a) && typeof a.tag === 'string' && finite(a.min) && finite(a.max) && finite(a.default) && a.min <= a.default && a.default <= a.max)
      || !denseEvery(value.features, (f) => object(f) && typeof f.tag === 'string' && typeof f.name === 'string' && typeof f.chars === 'string' && denseEvery(f.sequences, (t) => typeof t === 'string'))
      || !denseEvery(value.instances, (i) => object(i) && typeof i.name === 'string' && object(i.coords) && Object.values(i.coords).every(finite))
      || !denseEvery(value.locl, (l) => object(l) && typeof l.lang === 'string')
      || !finite(value.metrics.ascender) || !finite(value.metrics.descender)
      || !object(value.counts) || !Object.values(value.counts).every((n) => finite(n) && n >= 0)
      || !object(value.coverage)
      || !denseEvery(value.coverage.blocks, (b) => object(b) && typeof b.name === 'string' && finite(b.count))
      || !denseEvery(value.coverage.scripts, (s) => object(s) && typeof s.script === 'string' && finite(s.count))
      || !denseEvery(value.files.web, (w) => object(w) && safeWebPath(w.path) && typeof w.name === 'string' && finite(w.bytes))
    ) throw new Error(`Invalid family fields: ${path}`);
    validateData('languages.json', { ...value.languages, assetVersion: FONT_VERSION });
  } else if (
    !denseEvery(value.catalog, (c) => object(c) && typeof c.id === 'string')
    || !denseEvery(value.families, (f) => object(f) && typeof f.id === 'string')
  ) throw new Error('Invalid index');
  return value;
}
